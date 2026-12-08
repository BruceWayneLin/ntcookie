// Offline Lambda tests: exercise authenticated persistence, public filtering and strict rejection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

Object.assign(process.env, {
  SITE_URL: 'https://shop.example.test/store/', ADMIN_URL: 'https://liff.line.me/test-shop/admin.html',
  API_URL: 'https://api.example.test', DEV_KEY: 'fixture', OWNER_LINE_IDS: '',
});
const { handler } = await import('../index.mjs');
const admin = { 'x-dev-key': 'fixture', 'x-dev-user': 'owner', 'content-type': 'application/json' };
const request = (path, method = 'GET', body, headers = {}) => handler({
  rawPath: path, requestContext: { http: { method } }, headers, body: body === undefined ? undefined : JSON.stringify(body),
});
const row = { id: 'banner-one', type: 'image', image: 'assets/v2/03-homepage/home-hero.webp', alt: '夏日禮盒', link: 'category.html?c=gift', linkType: 'category', enabled: true, start: '', end: '' };
const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const put = homeSlides => request('/admin/settings', 'PUT', { homeSlides }, admin);
const read = async (path, headers = {}) => {
  const res = await request(path, 'GET', undefined, headers);
  assert.equal(res.statusCode, 200, res.body); return JSON.parse(res.body).settings;
};
function fixture(t, extra = {}) {
  let settings = { pk: 'SETTINGS', sk: 'main', admins: [{ sub: 'owner' }], notice: 'keep me', categories: [{ id: 'gift', name: '禮盒' }], ...extra };
  let writes = 0;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input }) => {
    if (input.UpdateExpression === 'SET homeSlides = :home') {
      settings.homeSlides = structuredClone(input.ExpressionAttributeValues[':home']); writes++;
      return { Attributes: structuredClone(settings) };
    }
    if (input.Key?.pk === 'SETTINGS') return { Item: structuredClone(settings) };
    if (input.Item?.pk === 'SETTINGS') { settings = structuredClone(input.Item); writes++; }
    if (input.ExpressionAttributeValues?.[':p'] === 'PRODUCT') return { Items: [] };
    return {};
  });
  return { get writes() { return writes; } };
}

test('old settings migrate to one original row; save order, edit metadata and expose only currently visible banners', async t => {
  fixture(t);
  const migrated = (await read('/catalog')).homeSlides;
  assert.equal(migrated.version, 2);
  assert.equal(migrated.slides[0].id, 'legacy-original');
  assert.equal(migrated.slides.length, 1);
  const slides = [
    { ...row, id: 'second', link: 'https://liff.line.me/test-shop/shop.html?product=abc', linkType: 'product', image: 'https://api.example.test/img/abc' },
    { ...row, start: day, end: day },
    { ...row, id: 'hidden', enabled: false },
    { ...row, id: 'scheduled', start: '2099-01-01' },
    { ...row, id: 'expired', end: '2000-01-01' },
  ];
  const config = { version: 2, slides };
  const res = await put(config);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, config);
  assert.deepEqual((await read('/catalog')).homeSlides, { version: 2, slides: slides.slice(0, 2) });
  assert.equal((await read('/admin/settings', admin)).notice, 'keep me');
  assert.equal((await request('/admin/settings', 'PUT', { notice: 'unrelated save' }, admin)).statusCode, 200);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, config);
  assert.equal((await put({ version: 2, slides: [] })).statusCode, 200);
  assert.deepEqual((await read('/catalog')).homeSlides, { version: 2, slides: [] });
});

test('allows relative storefront, exact site and same LIFF app URLs, including Unicode search and no link', async t => {
  fixture(t);
  const links = ['', 'shop.html?q=%E7%A6%AE%E7%9B%92', './category.html?c=gift', '/store/custom.html#topup',
    'https://shop.example.test/store/index.html', 'https://liff.line.me/test-shop/shop.html?event=xmas'];
  const slides = links.map((link, i) => ({ ...row, id: 'slide-' + i, link, linkType: link ? 'custom' : 'none' }));
  const res = await put({ version: 2, slides });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, slides);
});

test('rejects unsafe links, malformed images, invalid calendar dates, overflow and non-boolean flags atomically', async t => {
  const state = fixture(t, { homeSlides: { version: 2, slides: [] } });
  const valid = { version: 2, slides: [row] };
  assert.equal((await put(valid)).statusCode, 200);
  const badLinks = ['javascript:alert(1)', '//evil.test/x', 'https://evil.test/', 'https://shop.example.test.evil.test/store/shop.html',
    'https://shop.example.test/else/shop.html', 'https://liff.line.me/other/shop.html', 'https://shop.example.test@evil.test/store/shop.html',
    '../shop.html', '%2e%2e/shop.html', 'https://shop.example.test/store/admin.html', 'index.html?liff.state=https://evil.test',
    'shop.html?api=https://evil.test', 'https://shop.example.test/store/%2fshop.html', 'https://shop.example.test/store2/shop.html'];
  const invalidRows = [
    ...badLinks.map(link => ({ ...row, link })),
    ...['data:image/png;base64,abc', 'http://example.test/p.png', 'assets/../p.png', 'https://[broken', '', 42].map(image => ({ ...row, image })),
    ...['2026-02-30', '2026-13-01', '2026-2-01', 'tomorrow', 20261208].map(start => ({ ...row, start })),
    { ...row, start: '2026-12-10', end: '2026-12-08' }, { ...row, enabled: 'false' },
    { ...row, id: '' }, { ...row, alt: 'a'.repeat(101) }, { ...row, linkType: 'none' }, { ...row, link: '' }, null,
  ];
  for (const invalid of [
    ...invalidRows.map(r => ({ version: 2, slides: [r] })),
    null, [], { version: '2', slides: [] }, { version: 2, slides: [row, row] },
    { version: 2, slides: Array.from({ length: 11 }, (_, i) => ({ ...row, id: 's-' + i })) },
  ]) {
    const res = await put(invalid);
    assert.equal(res.statusCode, 400, JSON.stringify(invalid) + ': ' + res.body);
  }
  assert.equal(state.writes, 1);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, valid);
  const unauthorized = await request('/admin/settings', 'PUT', { homeSlides: { version: 2, slides: [] } });
  assert.ok([401, 403].includes(unauthorized.statusCode));
});

test('relative storefront links work with the configured HTTP preview site without allowing external HTTP links', async t => {
  fixture(t);
  const previousSite = process.env.SITE_URL;
  process.env.SITE_URL = 'http://127.0.0.1:8765/';
  try {
    const { handler: previewHandler } = await import('../index.mjs?http-preview');
    const save = link => previewHandler({
      rawPath: '/admin/settings', requestContext: { http: { method: 'PUT' } },
      headers: admin, body: JSON.stringify({ homeSlides: { version: 2, slides: [{ ...row, link }] } }),
    });
    for (const link of ['canele.html', 'shop.html?product=abc', '/category.html?c=gift', 'shop.html#notes']) {
      const result = await save(link);
      assert.equal(result.statusCode, 200, result.body);
      assert.equal(JSON.parse(result.body).settings.homeSlides.slides[0].link, link);
    }
    for (const link of ['http://evil.test/shop.html', 'http://127.0.0.1:8765/shop.html', '//evil.test/shop.html', 'admin.html', 'shop.html?api=https://evil.test']) {
      assert.equal((await save(link)).statusCode, 400, link);
    }
  } finally {
    process.env.SITE_URL = previousSite;
  }
});

test('migration preserves owner order, custom original and event rows; empty list never remigrates', async t => {
  const events = [
    { id: 'active', name: '進行中', enabled: true, start: '2000-01-01', end: '2099-01-01', poster: row.image },
    { id: 'future', name: '預定', enabled: true, start: '2099-02-01', end: '2099-03-01', poster: row.image },
    { id: 'past', name: '過去', enabled: true, start: '1999-01-01', end: '1999-02-01' },
  ];
  const legacy = { showOriginal: true, slides: [{ ...row }] };
  const state = fixture(t, { events, homeSlides: legacy, site: { 'home.hero': { t: 'img', v: 'https://photos.example.test/hero.png' } } });
  const first = (await read('/admin/settings', admin)).homeSlides;
  assert.deepEqual(first.slides.map(x => x.id), ['legacy-event-active', 'legacy-event-future', row.id, 'legacy-original']);
  assert.equal(first.slides[0].eventId, 'active');
  assert.equal(first.slides[0].link, 'shop.html?event=active');
  assert.equal(first.slides.at(-1).image, 'https://photos.example.test/hero.png');
  assert.deepEqual((await read('/catalog')).homeSlides.slides.map(x => x.id), ['legacy-event-active', row.id, 'legacy-original']);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, first);
  assert.equal(state.writes, 1);
  const eventRow = first.slides[0];
  assert.equal((await put({ version: 2, slides: [{ ...eventRow, eventId: 'missing' }] })).statusCode, 400);
  assert.equal((await put({ version: 2, slides: [{ ...eventRow, link: 'shop.html?event=missing' }] })).statusCode, 400);
  assert.equal((await put({ version: 2, slides: [{ ...eventRow, link: 'contact.html', linkType: 'page', enabled: false }] })).statusCode, 200);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, []);
  assert.equal((await put({ version: 2, slides: [] })).statusCode, 200);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, []);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides.slides, []);
});

test('ten slides are accepted; a legacy hidden original becomes a hidden row; client migration is idempotent', async t => {
  fixture(t, { homeSlides: { showOriginal: false, slides: [row] } });
  const old = (await read('/admin/settings', admin)).homeSlides.slides;
  assert.deepEqual(old[0], row);
  assert.equal(old[1].id, 'legacy-original');
  assert.equal(old[1].enabled, false);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, [row]);
  const ten = Array.from({ length: 10 }, (_, i) => ({ ...row, id: 's-' + i }));
  assert.equal((await put({ version: 2, slides: ten })).statusCode, 200);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, ten);
  const { default: helper } = await import('../../js/event-offer.js');
  const legacy = { homeSlides: { showOriginal: true, slides: [row] },
    event: { id: 'active', name: '活動', start: '2000-01-01', end: '2099-01-01' },
    site: { 'home.hero': 'assets/custom.webp' } };
  const migrated = helper.migrateHome(legacy, day);
  assert.deepEqual(migrated.slides.map(s => s.id), ['legacy-event-active', row.id, 'legacy-original']);
  assert.equal(migrated.slides.at(-1).image, 'assets/custom.webp');
  assert.deepEqual(helper.migrateHome({ ...legacy, homeSlides: migrated }, day), migrated);
});

test('deleting an event removes its bound rows and clears ordinary event destinations', async t => {
  const event = { id: 'active', name: '活動', enabled: true, start: '2000-01-01', end: '2099-01-01' };
  const eventRow = { ...row, id: 'bound', type: 'event', eventId: event.id, image: '', linkType: 'event', link: 'shop.html?event=active' };
  const ordinary = { ...row, linkType: 'event', link: eventRow.link };
  fixture(t, { events: [event], homeSlides: { version: 2, slides: [eventRow, ordinary] } });
  const r = await request('/admin/events', 'PUT', { events: [] }, admin);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides.slides, [{ ...ordinary, linkType: 'none', link: '' }]);
});

const newEvent = { id: 'new', name: '新活動', enabled: true, start: day, end: day, poster: row.image };
const saveEvents = events => request('/admin/events', 'PUT', { events }, admin);

test('new events append enabled, date-inheriting rows without duplicating existing references', async t => {
  const old = { ...newEvent, id: 'old' };
  const linked = { ...newEvent, id: 'linked' };
  const bound = { ...newEvent, id: 'bound' };
  const collision = { ...row, id: 'event-new' };
  const linkRow = { ...row, linkType: 'event', link: 'shop.html?event=linked' };
  const eventRow = { ...row, id: 'bound-row', type: 'event', eventId: bound.id };
  const initial = [collision, linkRow, eventRow];
  fixture(t, { events: [old], homeSlides: { version: 2, slides: initial } });
  const future = { ...newEvent, id: 'future', start: '2099-01-01', end: '2099-01-02' };
  const res = await saveEvents([newEvent, old, linked, bound, future]);
  assert.equal(res.statusCode, 200, res.body);
  const result = JSON.parse(res.body);
  assert.equal(result.note, undefined);
  const slides = result.settings.homeSlides.slides;
  const expected = { id: 'event-new-1', type: 'event', eventId: 'new', image: '', alt: '',
    enabled: true, linkType: 'event', link: 'shop.html?event=new', start: '', end: '' };
  assert.deepEqual(slides, [...initial, expected, { ...expected, id: 'event-future', eventId: 'future', link: 'shop.html?event=future' }]);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides.slides, slides);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, [collision, linkRow, expected]);
  // The generated rows also pass the normal carousel settings validator.
  assert.equal((await put({ version: 2, slides })).statusCode, 200);
});

test('deleting a new event carousel row stays deleted when events are saved again', async t => {
  fixture(t, { events: [], homeSlides: { version: 2, slides: [row] } });
  assert.equal((await saveEvents([newEvent])).statusCode, 200);
  assert.equal((await read('/admin/settings', admin)).homeSlides.slides.length, 2);
  assert.equal((await put({ version: 2, slides: [row] })).statusCode, 200);
  const res = await saveEvents([{ ...newEvent, name: '更新活動' }]);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(JSON.parse(res.body).note, undefined);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides.slides, [row]);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, [row]);
});

test('full carousel saves new events with a note but leaves all ten rows unchanged', async t => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ ...row, id: 's-' + i }));
  fixture(t, { events: [], homeSlides: { version: 2, slides: ten } });
  const res = await saveEvents([newEvent]);
  assert.equal(res.statusCode, 200, res.body);
  const result = JSON.parse(res.body);
  assert.equal(result.note, '首頁輪播已滿 10 張，新活動沒有加入輪播');
  assert.deepEqual(result.settings.homeSlides.slides, ten);
  assert.equal(result.settings.events[0].id, newEvent.id);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides.slides, ten);
  assert.equal((await put({ version: 2, slides: ten.slice(1) })).statusCode, 200);
  const resave = await saveEvents([newEvent]);
  assert.equal(resave.statusCode, 200);
  assert.equal(JSON.parse(resave.body).note, undefined);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides.slides, ten.slice(1));
});

test('a batch of new events fills only remaining slots in saved order and notes overflow', async t => {
  const nine = Array.from({ length: 9 }, (_, i) => ({ ...row, id: 's-' + i }));
  fixture(t, { events: [], homeSlides: { version: 2, slides: nine } });
  const res = await saveEvents([newEvent, { ...newEvent, id: 'overflow' }]);
  assert.equal(res.statusCode, 200, res.body);
  const result = JSON.parse(res.body);
  assert.equal(result.note, '首頁輪播已滿 10 張，新活動沒有加入輪播');
  assert.deepEqual(result.settings.homeSlides.slides.slice(0, 9), nine);
  assert.equal(result.settings.homeSlides.slides.length, 10);
  assert.equal(result.settings.homeSlides.slides[9].eventId, newEvent.id);
  assert.equal(result.settings.events.length, 2);
});
