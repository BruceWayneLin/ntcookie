// Exercise the public Lambda response and the URL returned to the admin without AWS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

Object.assign(process.env, {
  API_URL: 'https://api.example.test', SITE_URL: 'https://shop.example.test/store/',
  ADMIN_URL: 'https://liff.line.me/test-shop/admin.html', DEV_KEY: 'fixture', OWNER_LINE_IDS: '',
});
const { handler } = await import('../index.mjs');
const poster = 'assets/events/xmas-2026-canele.jpg';
const event = {
  id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: '2000-01-01', end: '2099-12-31',
  prices: { gift: 780 }, poster, note: '聖誕限定・六入禮盒 原價 NT$850 → 聖誕優惠價 NT$780',
};
const product = { id: 'gift', active: true, price: 850, category: 'xmas' };
const get = (path, headers = {}) => handler({
  rawPath: path.split('?')[0], rawQueryString: path.split('?')[1],
  requestContext: { http: { method: 'GET' } }, headers,
});
function fixture(t, events, products = [product], { strong = false } = {}) {
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input }) => {
    if (input.UpdateExpression === 'SET homeSlides = :home') return {};
    if (strong) assert.equal(input.ConsistentRead, true, 'share cards must read current settings and products');
    if (input.Key?.pk === 'SETTINGS') return { Item: { events, admins: [{ sub: 'owner' }], categories: [
      { id: 'xmas', name: '聖誕', unit: '盒', temp: 'frozen' },
      { id: 'other', name: '其他', unit: '盒', temp: 'frozen' },
    ] } };
    assert.equal(input.ExpressionAttributeValues[':p'], 'PRODUCT');
    return { Items: products };
  });
}

test('the saved admin link serves the Christmas poster and effective price to an anonymous crawler', async t => {
  fixture(t, [event]);
  const admin = await get('/admin/settings', { 'x-dev-key': 'fixture', 'x-dev-user': 'owner' });
  assert.equal(admin.statusCode, 200);
  const link = new URL(JSON.parse(admin.body).settings.eventShare.url);
  assert.equal(link.origin, process.env.API_URL);
  const card = await get(link.pathname + link.search, { 'user-agent': 'Line-PagePoker' });
  assert.equal(card.statusCode, 200);
  assert.match(card.headers['content-type'], /^text\/html/);
  assert.ok(card.body.includes('property="og:url" content="' + link.href + '"'));
  assert.ok(card.body.includes('property="og:title" content="聖誕限定・六入禮盒"'));
  assert.ok(card.body.includes('property="og:description" content="NT$850 → NT$780"'));
  assert.ok(card.body.includes('property="og:image" content="' + process.env.SITE_URL + poster + '"'));
  assert.ok(card.body.includes('href="https://liff.line.me/test-shop/category.html?c=xmas"'));
});

test('uploaded first poster, escaped title, price changes and hidden products', async t => {
  const image = 'https://photos.example.test/img/one';
  fixture(t, [{ ...event, design: { posters: [{ image, title: 'Gift & "Tea" <限定>' }] },
    prices: { gift: 750, hidden: 10 } }], [product, { ...product, id: 'hidden', active: false }]);
  const { body } = await get('/share/event/xmas');
  assert.ok(body.includes('property="og:title" content="Gift &amp; &quot;Tea&quot; &lt;限定&gt;"'));
  assert.ok(body.includes('property="og:image" content="' + image + '"'));
  assert.ok(body.includes('NT$850 → NT$750'));
});

test('banner-only offers use the event banner and omit a single-product price for multiple offers', async t => {
  fixture(t, [{ ...event, poster: '', note: '', pct: 90, banners: { 'c-xmas': poster } }],
    [product, { ...product, id: 'second' }]);
  const { body } = await get('/share/event/xmas');
  assert.ok(body.includes('property="og:image" content="' + process.env.SITE_URL + poster + '"'));
  assert.ok(body.includes('property="og:description" content="9 折"'));
});

test('a poster-only event opens the product page selected by the owner', async t => {
  fixture(t, [{ ...event, prices: {}, note: '', design: { posters: [{ image: poster, link: 'category.html?c=xmas' }] } }]);
  const { body } = await get('/share/event/xmas');
  assert.ok(body.includes('href="https://liff.line.me/test-shop/category.html?c=xmas"'));
});

test('scoped free-shipping events without a poster link open qualifying products, without fake price cuts', async t => {
  const products = [{ ...product, unit: '盒' }, { ...product, id: 'other', category: 'other', unit: '盒' },
    { ...product, id: 'ambient', category: 'meringue', unit: '盒' }];
  const events = [{ ...event, prices: {}, note: '', freeShipQty: 3, scope: 'some', cats: ['xmas'] }];
  fixture(t, events, products);
  const { body } = await get('/share/event/xmas');
  assert.ok(body.includes('href="https://liff.line.me/test-shop/category.html?c=xmas"'));
  assert.ok(!body.includes('NT$'));
  events[0] = { ...events[0], cats: [], productIds: ['other'] };
  const selected = await get('/share/event/xmas');
  assert.ok(selected.body.includes('href="https://liff.line.me/test-shop/category.html?c=other"'));
  events[0] = { ...events[0], productIds: ['other', 'ambient'], design: { posters: [{ image: poster, link: 'canele.html' }] } };
  const explicit = await get('/share/event/xmas');
  assert.ok(explicit.body.includes('href="https://liff.line.me/test-shop/canele.html"'));
});

test('a fresh admin link changes when catalog prices or visibility change, and matches strongly read OG URL', async t => {
  const products = [{ ...product }];
  fixture(t, [event], products, { strong: true });
  const adminLink = async () => {
    const res = await get('/admin/settings', { 'x-dev-key': 'fixture', 'x-dev-user': 'owner' });
    assert.equal(res.statusCode, 200);
    return JSON.parse(res.body).settings.eventShare.url;
  };
  const first = await adminLink();
  products[0].price = 900;
  const changed = await adminLink();
  assert.notEqual(first, changed);
  assert.equal(changed, await adminLink());
  const card = await get(new URL(changed).pathname + new URL(changed).search);
  assert.ok(card.body.includes('NT$900 → NT$780'));
  assert.ok(card.body.includes('property="og:url" content="' + changed + '"'));
  products[0].active = false;
  const hidden = await adminLink();
  assert.notEqual(changed, hidden);
  const unavailable = await get(new URL(hidden).pathname);
  assert.ok(unavailable.body.includes('href="https://liff.line.me/test-shop/shop.html"'));
  assert.ok(unavailable.body.includes('property="og:url" content="' + hidden + '"'));
});

test('a regex-valid but unparseable poster URL uses fallback art instead of a server error', async t => {
  fixture(t, [{ ...event, design: { posters: [{ image: 'https://[broken', title: 'Gift' }] } }]);
  const res = await get('/share/event/xmas');
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.includes('property="og:image" content="' + process.env.SITE_URL + 'assets/v2/03-homepage/home-hero.webp"'));
});

test('expired, scheduled, disabled, lower priority and unknown links lead to the shop', async t => {
  fixture(t, [{ ...event, id: 'ended', end: '2000-01-02' }, { ...event, id: 'later', start: '2099-01-01' },
    { ...event, id: 'off', enabled: false }, event, { ...event, id: 'second' }]);
  for (const id of ['ended', 'later', 'off', 'second', 'missing']) {
    const res = await get('/share/event/' + id);
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, 'https://liff.line.me/test-shop/shop.html');
  }
});
