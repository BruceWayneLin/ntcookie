// node server/seed-topup.mjs <table>
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const table = process.argv[2];
if (!table) throw new Error('Usage: node server/seed-topup.mjs <table>');
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-northeast-1' }));
const id = 'custom-topup';
await ddb.send(new UpdateCommand({
  TableName: table,
  Key: { pk: 'PRODUCT', sk: id },
  UpdateExpression: `SET #name = :name, photo = :photo, #id = if_not_exists(#id, :id),
    #category = if_not_exists(#category, :category), #price = if_not_exists(#price, :price),
    #unit = if_not_exists(#unit, :unit), #sort = if_not_exists(#sort, :sort),
    #active = if_not_exists(#active, :active), soldOut = if_not_exists(soldOut, :soldOut),
    createdAt = if_not_exists(createdAt, :createdAt)`,
  ExpressionAttributeNames: { '#name': 'name', '#id': 'id', '#category': 'category', '#price': 'price',
    '#unit': 'unit', '#sort': 'sort', '#active': 'active' },
  ExpressionAttributeValues: {
    ':name': '1元賣場・差多少補多少～請勿直接下單‼️', ':photo': 'assets/topup-banner.jpg',
    ':id': id, ':category': 'topup', ':price': 1, ':unit': '單位', ':sort': 10,
    ':active': true, ':soldOut': false, ':createdAt': new Date().toISOString(),
  },
}));
console.log('seeded', id);
