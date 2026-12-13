// Offline regression: cookie + meringue in one box (owner 2026-12-13). Fee = the higher of the cookie tier
// and the meringue tier, never below cookie.shipping.mixMin (owner: 「跟餅乾一起訂，那一定是 170」), instead of
// always the top cookie tier (which became 250 once the tiers went up to 250).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

Object.assign(process.env, {
  DEV_KEY: 'fixture', OWNER_LINE_IDS: '', LINE_MESSAGING_TOKEN: '',
  SITE_URL: 'https://shop.example.test/', API_URL: 'https://api.example.test',
  LINEPAY_CHANNEL_ID: 'fixture', LINEPAY_CHANNEL_SECRET: 'fixture',
  ECPAY_MERCHANT_ID: 'fixture', ECPAY_HASH_KEY: 'fixture', ECPAY_HASH_IV: 'fixture',
  LINEPAY_ENV: 'sandbox', ECPAY_ENV: 'sandbox',
});
const { handler } = await import('../index.mjs');
const read = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const contact = { name: 'Fixture', phone: '0912345678', address: '台北市' };
const date = new Date(Date.now() + 40 * 86400e3).toISOString().slice(0, 10);
const request = async (url, method = 'GET', body) => {
  const [rawPath, rawQueryString] = url.split('?');
  const r = await handler({ rawPath, rawQueryString, requestContext: { http: { method } }, headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.statusCode, ...JSON.parse(r.body) };
};

test('cookie + meringue box: higher of both tiers, floor mixMin', async (t) => {
  const settings = { pk: 'SETTINGS', sk: 'main', homeSlides: { version: 2, slides: [] }, testMode: false, pauseOrders: false, bank: { account: 'fixture' }, admins: [],
    shipping: { ambient: { label: '黑貓常溫宅配', tiers: [{ upTo: 3, fee: 130 }, { upTo: 8, fee: 170 }, { upTo: 18, fee: 210 }, { upTo: 999, fee: 250 }] } },
    cookie: { minPieces: 1, series: [{ id: 's1', name: 'S1' }],
      shipping: { label: '黑貓宅配（造型餅乾）', tiers: [{ upTo: 8, fee: 130 }, { upTo: 20, fee: 170 }, { upTo: 40, fee: 210 }, { upTo: 999, fee: 250 }], mixMin: 170 } } };
  const products = [{ id: 'meringue', active: true, category: 'meringue', name: '馬林糖', price: 300 },
    { id: 'ck', active: true, category: 'cookie', series: 's1', name: '餅乾', price: 50 }];
  const db = new Map(); let seq = 0;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input: i }) => {
    if (i.Item) { db.set(i.Item.pk + '|' + i.Item.sk, structuredClone(i.Item)); return {}; }
    if (i.Key?.pk === 'COUNTER') return { Attributes: { n: ++seq } };
    if (i.Key?.pk === 'DATE' && i.UpdateExpression) return {};
    if (i.Key?.pk === 'SETTINGS') return { Item: structuredClone(settings) };
    if (i.Key) return { Item: structuredClone(db.get(i.Key.pk + '|' + i.Key.sk)) };
    if (i.ExpressionAttributeValues?.[':p'] === 'PRODUCT') return { Items: products };
    return { Items: [] };
  });
  const fee = async (pieces, jars) => {
    const items = [pieces && { type: 'product', productId: 'ck', qty: pieces }, jars && { type: 'product', productId: 'meringue', qty: jars }].filter(Boolean);
    const r = await request('/orders', 'POST', { items, date, contact, payment: 'transfer', termsAgreed: true });
    assert.equal(r.status, 200, JSON.stringify(r));
    return db.get('ORDER|' + r.orderNo).shipping.fee;
  };
  assert.equal(await fee(5, 1), 170, 'small mixed box: mixMin floor');
  assert.equal(await fee(25, 1), 210, 'cookie tier wins');
  assert.equal(await fee(5, 10), 210, 'meringue tier wins');
  assert.equal(await fee(50, 2), 250, 'top tier only when the count needs it');
  assert.equal(await fee(30, 0), 210, 'cookies alone unchanged');
  assert.equal(await fee(0, 20), 250, 'meringue alone unchanged');
  settings.cookie.shipping.mixMin = 0;
  assert.equal(await fee(5, 1), 130, 'owner can lower the floor');
  delete settings.cookie.shipping.mixMin;
  assert.equal(await fee(5, 1), 170, 'old settings without mixMin keep 170');

  // client mirrors the server; admin edits and saves the floor; shop note no longer quotes the top tier
  const app = read('js/app.js'); const admin = read('admin.html');
  assert.match(app, /cs\.mixMin \?\? 170/); assert.doesNotMatch(app, /Math\.max\(fee, \.\.\.tiers\.map/);
  assert.match(app, /S\.cookie\.shipping\.mixMin \?\? 170/);
  assert.match(admin, /id="s-cmix"/);
  // 後台「運費」: one section, order 造型餅乾 → 可麗露 → 馬林糖, each with an editable customer-facing name (owner 12-13)
  const sec = admin.slice(admin.indexOf('<h2>運費</h2>'), admin.indexOf('<h2>可麗露滿盒免運</h2>'));
  const at = ['id="s-clabel"', 'id="s-ctiers"', 'id="s-cmix"', 'id="s-flabel"', 'id="s-tiers"', 'id="s-alabel"', 'id="s-atiers"'].map((x) => sec.indexOf(x));
  assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), 'shipping order: cookie, canelé, meringue ' + at);
  assert.match(admin, /frozen: \{ label: \$\('#s-flabel'\)/); assert.match(admin, /ambient: \{ label: \$\('#s-alabel'\)/); assert.match(admin, /mixMin: \(\(v\) => .*\$\('#s-cmix'\)/);
});
