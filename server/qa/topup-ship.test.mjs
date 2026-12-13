// Offline regression: 一元專區 shipping options (owner 2026-12-13). The customer must pick one;
// the fee stacks on the normal shipping, is never waived, and the server prices it itself.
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
const OPTIONS = [['paid', '補差額 / 已付運費專用', 0], ['b8', '黑貓常溫宅配 (1～8片)', 130], ['b90', '黑貓常溫宅配 (9片以上 / 90cm)', 170],
  ['b120', '黑貓常溫宅配 (大型箱 / 120cm)', 210], ['b150', '黑貓常溫宅配 (特大型箱 / 150cm)', 250]];
const contact = { name: 'Fixture', phone: '0912345678', address: '台北市' };
const date = new Date(Date.now() + 18 * 86400e3).toISOString().slice(0, 10);
const topup = { type: 'product', productId: 'topup', qty: 50 };
const jar = { type: 'product', productId: 'meringue', qty: 1 };
const request = async (url, method = 'GET', body) => {
  const [rawPath, rawQueryString] = url.split('?');
  const r = await handler({ rawPath, rawQueryString, requestContext: { http: { method } }, headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.statusCode, ...JSON.parse(r.body) };
};

test('topup shipping: required choice, stacked fee, never waived, server-priced', async (t) => {
  const settings = { pk: 'SETTINGS', sk: 'main', homeSlides: { version: 2, slides: [] }, testMode: false, pauseOrders: false, bank: { account: 'fixture' }, admins: [] };
  const products = [{ id: 'meringue', active: true, category: 'meringue', name: '馬林糖', price: 300 },
    { id: 'topup', active: true, category: 'topup', name: '補差額', price: 1 }];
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
  const order = (body) => request('/orders', 'POST', { items: [topup], date: '', contact, payment: 'transfer', termsAgreed: true, ...body });
  const saved = (r) => db.get('ORDER|' + r.orderNo);

  const cat = await request('/catalog');
  assert.deepEqual(cat.settings.topupShipping.map((o) => [o.id, o.label, o.fee]), OPTIONS, 'catalog lists the owner options');

  for (const topupShip of [undefined, '', 'nope', 'shipping', { id: 'b8' }]) {
    const r = await order({ topupShip });
    assert.equal(r.status, 400, JSON.stringify(topupShip)); assert.match(r.error, /配送方式/);
  }
  for (const [id, label, fee] of OPTIONS) {
    const r = await order({ topupShip: id, total: 1, shipping: { fee: 0 } });
    assert.equal(r.status, 200, JSON.stringify(r));
    const o = saved(r);
    assert.equal(o.total, 50 + fee, id); assert.equal(o.shipping.fee, fee);
    assert.deepEqual(o.shipping.topup, { id, label, fee });
    assert.deepEqual(o.shipping.parts.map((p) => p.kind), ['topup']);
    assert.ok(r.summary.includes(label), 'LINE summary names the option');
    assert.equal(o.date, '', 'no delivery slot for a topup-only order');
    assert.ok(r.summary.includes(fee ? '宅配・日期另行確認' : '無需配送'), 'a paid parcel is not shown as no-delivery');
  }
  const noAddr = { ...contact, address: '' };
  assert.match((await order({ topupShip: 'b8', contact: noAddr })).error, /地址/, 'a paid parcel needs an address');
  assert.equal((await order({ topupShip: 'paid', contact: noAddr })).status, 200, '$0 option needs no address');

  // stacks on top of the normal shipping of the rest of the cart
  const plain = await request('/orders', 'POST', { items: [jar], date, contact, payment: 'transfer', termsAgreed: true });
  const base = saved(plain).shipping.fee;
  assert.ok(base > 0);
  let r = await order({ items: [jar, topup], date, topupShip: 'b120' });
  let o = saved(r);
  assert.equal(o.shipping.fee, base + 210); assert.equal(o.total, 300 + 50 + base + 210);
  assert.deepEqual(o.shipping.parts.map((p) => [p.kind, p.fee]), [['ambient', base], ['topup', 210]]);
  // free-shipping-over waives the normal fee only, never the topup option
  settings.freeShippingOver = 100;
  r = await order({ items: [jar, topup], date, topupShip: 'b90' }); o = saved(r);
  assert.equal(o.shipping.fee, 170); assert.equal(o.total, 300 + 50 + 170);
  delete settings.freeShippingOver;
  // no topup in the cart: a stray option is ignored
  r = await request('/orders', 'POST', { items: [jar], date, contact, payment: 'transfer', termsAgreed: true, topupShip: 'b150' });
  o = saved(r); assert.equal(o.shipping.fee, base); assert.equal(o.shipping.topup, undefined);
});

test('cart, order and admin pages show and send the topup option', () => {
  const cart = read('cart.html'), app = read('js/app.js'), page = read('order.html');
  assert.match(cart, /name="topup-ship"/);
  assert.match(cart, /topupShip: form\.topupShip/);
  assert.match(cart, /pc\.topupShipMissing\) fail\('請選擇一元專區的配送方式'/);
  assert.match(app, /NTC\.priceCart = \(items, cat, topupShip\)/);
  assert.match(app, /eventFree \|\| boxFree \|\| shipping\.topup/, 'order + admin list each shipping part');
  assert.match(page, /needsDelivery \|\| o\.shipping\?\.topup/);
  assert.match(cart, /part\.kind !== 'topup'\)\.length > 1/, 'the topup option is not a frozen/ambient split');
  assert.match(cart, /const agreed = \$\('#terms-agreed'\)\.checked; render\(\); \$\('#terms-agreed'\)\.checked = agreed;/, 'changing the option keeps consent');
  const admin = read('admin.html');
  assert.equal((admin.match(/宅配・日期另行確認/g) || []).length, 2, 'admin shows a paid topup parcel as shipping');
});
