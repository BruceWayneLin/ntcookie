// TABLE=ntcookie-qa AWS_REGION=ap-northeast-1 node --test qa/shipping-line.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, DeleteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

const TableName = process.env.TABLE;
if (!TableName?.endsWith('-qa')) throw Error('Use a QA table');
Object.assign(process.env, { DEV_KEY: 'local-test', LINE_MESSAGING_TOKEN: 'mock', LINE_MESSAGING_SECRET: 'mock' });
const { handler } = await import('../index.mjs');
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const customer = 'U' + 'a'.repeat(32);

for (const scenario of ['linked at checkout', 'guest connects before shipping', 'guest connects after shipping', 'LINE rejects the shipment']) {
  test(scenario, async (t) => {
    const orderNo = 'NT00' + crypto.randomInt(1e12);
    const Key = { pk: 'ORDER', sk: orderNo };
    const token = crypto.randomUUID();
    const guest = scenario.startsWith('guest');
    const early = scenario === 'guest connects before shipping';
    await db.send(new PutCommand({ TableName, ConditionExpression: 'attribute_not_exists(pk)', Item: {
      ...Key, orderNo, token, status: 'reported', lines: [], total: 100, contact: {}, date: '2030-01-01',
      payment: { status: 'unpaid', method: 'transfer' }, ...(guest ? {} : { user: { sub: customer } }),
    } }));
    t.after(() => db.send(new DeleteCommand({ TableName, Key, ConditionExpression: '#t = :t', ExpressionAttributeNames: { '#t': 'token' }, ExpressionAttributeValues: { ':t': token } })));
    const accepted = new Map();
    const attempts = [];
    let refuseCard = early;
    t.mock.method(globalThis, 'fetch', async (url, req) => {
      if (url === 'https://api.line.me/v2/bot/message/reply') return new Response('{}');
      assert.equal(url, 'https://api.line.me/v2/bot/message/push');
      const key = req.headers['X-Line-Retry-Key'];
      assert.ok(key);
      const body = JSON.parse(req.body);
      attempts.push(body);
      if (scenario === 'LINE rejects the shipment') return new Response('{}', { status: 403 });
      if (refuseCard && body.messages[0].type === 'flex') { refuseCard = false; return new Response('{}', { status: 400 }); }
      if (accepted.has(key)) return new Response('{}', { status: 409, headers: { 'x-line-accepted-request-id': 'test' } });
      accepted.set(key, body);
      if (!guest) throw Error('response lost after acceptance');
      return new Response('{}');
    });
    const call = async (method, path, body, headers = {}, rawQueryString = '') => {
      const r = await handler({ requestContext: { http: { method } }, rawPath: path, rawQueryString, headers,
        body: body && JSON.stringify(body) });
      assert.equal(r.statusCode, 200, r.body);
      return path === '/line/webhook' ? r.body : JSON.parse(r.body);
    };
    const admin = { 'x-dev-key': 'local-test', 'x-dev-user': 'Uqa-admin' };
    const ship = () => call('PATCH', '/admin/orders/' + orderNo, { status: 'shipped', markPaid: true, adminMessage: '黑貓查詢碼 12345', adminNote: 'private' }, admin);
    const detail = async () => (await call('GET', '/orders/' + orderNo, undefined, {}, 't=' + token)).order;
    const hook = (code, userId = customer, type = 'user') => {
      const data = { events: [{ type: 'message', replyToken: 'test', source: { type, userId },
        message: { type: 'text', text: '開啟出貨通知 ' + orderNo + ' ' + code } }] };
      const sig = crypto.createHmac('sha256', 'mock').update(JSON.stringify(data)).digest('base64');
      return call('POST', '/line/webhook', data, { 'x-line-signature': sig });
    };
    const code = (await detail()).shippingLinkCode;
    if (guest) {
      assert.match(code, /^[0-9a-f]{32}$/);
      assert.notEqual(code, token);
      await hook('0'.repeat(32));
      await hook(code, customer, 'group');
      assert.equal((await detail()).shippingLineLinked, false);
      if (early) {
        await hook(code);
        await hook(code, 'U' + 'b'.repeat(32)); // another account cannot take over
        assert.equal((await detail()).shippingLineLinked, true);
      }
    } else assert.equal(code, undefined);
    const result = await ship();
    if (scenario === 'LINE rejects the shipment') {
      assert.equal(result.shippingNotification, 'unconfirmed');
      assert.equal(result.order.status, 'shipped');
      const noteEdit = await call('PATCH', '/admin/orders/' + orderNo, { adminNote: 'private note' }, admin);
      assert.equal(noteEdit.order.shippingNotification, 'unconfirmed');
      assert.equal(attempts.length, 1);
      return;
    }
    if (guest && !early) {
      assert.equal(result.shippingNotification, 'unlinked');
      assert.equal(attempts.length, 0);
      await Promise.all([hook(code), hook(code)]);
    } else assert.equal(result.shippingNotification, 'accepted');
    await ship();
    if (guest) await hook(code);
    assert.equal(accepted.size, 1);
    const attemptsBeforeNote = attempts.length;
    const noteEdit = await call('PATCH', '/admin/orders/' + orderNo, { adminNote: 'revised internal note' }, admin);
    assert.equal(noteEdit.order.shippingNotification, 'accepted');
    assert.equal(noteEdit.shippingNotification, undefined);
    assert.equal(attempts.length, attemptsBeforeNote);
    const [body] = accepted.values();
    assert.equal(body.to, customer);
    assert.equal(body.messages.length, 1);
    const content = JSON.stringify(body.messages[0]);
    for (const part of [orderNo, '您的訂單已出貨', '已確認收到款項', '黑貓查詢碼 12345']) assert.ok(content.includes(part), part);
    assert.ok(!content.includes('private'));
    if (guest) assert.ok(!content.includes(token));
    assert.equal(body.messages[0].type, early ? 'text' : 'flex');
  });
}
