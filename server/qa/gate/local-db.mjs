// A DynamoDB on localhost, in memory, for the gate: dynalite plus the two things it lacks
// (TransactWriteItems, and comparing whole maps and lists in a condition).
//   const db = await startDb(); … db.url …; await db.close();
import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
const require = createRequire(import.meta.url);
const engineDb = require('dynalite/db');

// dynalite compares maps and lists by reference, so `payment = :payment` is never true. DynamoDB compares what is in them.
const { checkConditional } = engineDb;
const whole = (v) => v?.M || v?.L;
function settleWholeValues(expr, item) {
  if (['and', 'or', 'not'].includes(expr.type)) return { ...expr, args: expr.args.map((x) => settleWholeValues(x, item)) };
  if (expr.type !== '=' && expr.type !== '<>') return expr;
  const [a, b] = expr.args.map((x) => (Array.isArray(x) ? engineDb.mapPath(x, item) : x));
  return whole(a) && whole(b) ? { ...expr, args: [{ S: 'same' }, { S: isDeepStrictEqual(a, b) ? 'same' : 'different' }] } : expr;
}
engineDb.checkConditional = (data, item) => checkConditional(
  data._condition ? { ...data, _condition: { ...data._condition, expression: settleWholeValues(data._condition.expression, item || {}) } } : data, item);
const dynalite = require('dynalite');

const listen = (srv) => new Promise((ok, no) => { srv.once('error', no); srv.listen(0, '127.0.0.1', () => ok(srv.address().port)); });
const readBody = async (stream) => { const parts = []; for await (const p of stream) parts.push(p); return Buffer.concat(parts); };

export async function startDb() {
  const engine = dynalite({ createTableMs: 0, deleteTableMs: 0, updateTableMs: 0 });
  const enginePort = await listen(engine);
  const forward = (headers, body) => new Promise((ok, no) => {
    const q = request({ host: '127.0.0.1', port: enginePort, method: 'POST', path: '/', headers: { ...headers, host: `127.0.0.1:${enginePort}`, 'content-length': body.length } },
      async (r) => { try { ok({ status: r.statusCode, headers: r.headers, body: await readBody(r) }); } catch (e) { no(e); } });
    q.on('error', no); q.end(body);
  });

  // One request at a time, so a transaction is all-or-nothing for everybody else too.
  let last = Promise.resolve();
  const oneByOne = (job) => { const run = last.then(job, job); last = run.catch(() => {}); return run; };

  async function transact(headers, body) {
    const call = async (op, input) => {
      const r = await forward({ ...headers, 'x-amz-target': 'DynamoDB_20120810.' + op }, Buffer.from(JSON.stringify(input)));
      return { status: r.status, json: JSON.parse(r.body.toString() || '{}') };
    };
    const answer = (status, json) => ({ status, headers: { 'content-type': 'application/x-amz-json-1.0' }, body: Buffer.from(JSON.stringify(json)) });
    const fail = (type, message, extra = {}) => answer(400, { __type: 'com.amazonaws.dynamodb.v20120810#' + type, message, ...extra });
    const steps = [];
    for (const entry of JSON.parse(body.toString()).TransactItems || []) {
      const [kind] = Object.keys(entry); const input = entry[kind];
      if (!['Put', 'Update', 'Delete'].includes(kind)) return fail('ValidationException', `the gate's local database does not know ${kind} in a transaction: add it to qa/gate/local-db.mjs`);
      const Key = input.Key || { pk: input.Item.pk, sk: input.Item.sk };
      steps.push({ kind, input, Key, before: (await call('GetItem', { TableName: input.TableName, Key, ConsistentRead: true })).json.Item });
    }
    const reasons = steps.map(() => ({ Code: 'None' }));
    for (const [i, s] of steps.entries()) {
      const r = await call(s.kind + 'Item', s.input);
      if (r.status === 200) { s.done = true; continue; }
      for (const d of steps.filter((x) => x.done)) { // put every row back as it was
        const { TableName } = d.input;
        await (d.before ? call('PutItem', { TableName, Item: d.before }) : call('DeleteItem', { TableName, Key: d.Key }));
      }
      if (!/ConditionalCheckFailed/.test(r.json.__type)) return fail('ValidationException', r.json.message || r.json.Message || 'transaction failed');
      reasons[i] = { Code: 'ConditionalCheckFailed', Message: 'The conditional request failed' };
      return fail('TransactionCanceledException', `Transaction cancelled, please refer cancellation reasons for specific reasons [${reasons.map((x) => x.Code).join(', ')}]`, { CancellationReasons: reasons });
    }
    return answer(200, {});
  }

  const front = createServer(async (q, r) => {
    try {
      const body = await readBody(q);
      const isTransaction = /\.TransactWriteItems$/.test(q.headers['x-amz-target'] || '');
      const a = await oneByOne(() => (isTransaction ? transact(q.headers, body) : forward(q.headers, body)));
      r.writeHead(a.status, a.headers); r.end(a.body);
    } catch (e) { r.writeHead(500); r.end(String(e)); }
  });
  const port = await listen(front);
  const closing = (srv) => new Promise((ok) => { srv.close(ok); srv.closeAllConnections?.(); });
  return { url: `http://127.0.0.1:${port}`, close: async () => { await closing(front); await closing(engine); } };
}

// Same keys and index as the table on AWS.
export async function createTable(url, TableName) {
  const { DynamoDBClient, CreateTableCommand, DescribeTableCommand } = await import('@aws-sdk/client-dynamodb');
  const client = new DynamoDBClient({ endpoint: url, region: 'ap-northeast-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  const key = (pk, sk) => [{ AttributeName: pk, KeyType: 'HASH' }, { AttributeName: sk, KeyType: 'RANGE' }];
  await client.send(new CreateTableCommand({ TableName, BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: ['pk', 'sk', 'gsi1pk', 'gsi1sk'].map((AttributeName) => ({ AttributeName, AttributeType: 'S' })), KeySchema: key('pk', 'sk'),
    GlobalSecondaryIndexes: [{ IndexName: 'gsi1', KeySchema: key('gsi1pk', 'gsi1sk'), Projection: { ProjectionType: 'ALL' } }] }));
  while ((await client.send(new DescribeTableCommand({ TableName }))).Table.TableStatus !== 'ACTIVE') await new Promise((ok) => setTimeout(ok, 50));
  client.destroy();
}
