// node server/seed-topup.mjs <table>
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const table = process.argv[2];
if (!table) throw new Error('Usage: node server/seed-topup.mjs <table>');
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-northeast-1' }));
const id = 'custom-topup';
try {
  await ddb.send(new PutCommand({
    TableName: table, ConditionExpression: 'attribute_not_exists(pk)',
    Item: { pk: 'PRODUCT', sk: id, id, category: 'topup', name: '補差額', price: 1, unit: '單位',
      photo: 'assets/topup.svg', sort: 10, active: true, soldOut: false, createdAt: new Date().toISOString() },
  }));
  console.log('added', id);
} catch (e) {
  if (e.name !== 'ConditionalCheckFailedException') throw e;
  console.log('exists', id);
}
