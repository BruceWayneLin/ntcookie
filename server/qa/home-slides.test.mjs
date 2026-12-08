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
const row = { id: 'banner-one', image: 'assets/v2/03-homepage/home-hero.webp', alt: '夏日禮盒', link: 'category.html?c=gift', linkType: 'category', enabled: true, start: '', end: '' };
const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const put = homeSlides => request('/admin/settings', 'PUT', { homeSlides }, admin);
const read = async (path, headers = {}) => {
  const res = await request(path, 'GET', undefined, headers);
  assert.equal(res.statusCode, 200, res.body); return JSON.parse(res.body).settings;
};
function fixture(t) {
  let settings = { pk: 'SETTINGS', sk: 'main', admins: [{ sub: 'owner' }], notice: 'keep me', categories: [{ id: 'gift', name: '禮盒' }] };
  let writes = 0;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input }) => {
    if (input.Key?.pk === 'SETTINGS') return { Item: structuredClone(settings) };
    if (input.Item?.pk === 'SETTINGS') { settings = structuredClone(input.Item); writes++; }
    if (input.ExpressionAttributeValues?.[':p'] === 'PRODUCT') return { Items: [] };
    return {};
  });
  return { get writes() { return writes; } };
}

test('old settings default to the original; save order, edit metadata and hide original; expose only currently visible banners', async t => {
  fixture(t);
  assert.deepEqual((await read('/catalog')).homeSlides, { showOriginal: true, slides: [] });
  const slides = [
    { ...row, id: 'second', link: 'https://liff.line.me/test-shop/shop.html?product=abc', linkType: 'product', image: 'https://api.example.test/img/abc' },
    { ...row, start: day, end: day },
    { ...row, id: 'hidden', enabled: false },
    { ...row, id: 'scheduled', start: '2099-01-01' },
    { ...row, id: 'expired', end: '2000-01-01' },
  ];
  const config = { showOriginal: false, slides };
  const res = await put(config);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, config);
  assert.deepEqual((await read('/catalog')).homeSlides, { showOriginal: false, slides: slides.slice(0, 2) });
  assert.equal((await read('/admin/settings', admin)).notice, 'keep me');
  assert.equal((await request('/admin/settings', 'PUT', { notice: 'unrelated save' }, admin)).statusCode, 200);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, config);
  assert.equal((await put({ showOriginal: true, slides: [] })).statusCode, 200);
  assert.deepEqual((await read('/catalog')).homeSlides, { showOriginal: true, slides: [] });
});

test('allows relative storefront, exact site and same LIFF app URLs, including Unicode search and no link', async t => {
  fixture(t);
  const links = ['', 'shop.html?q=%E7%A6%AE%E7%9B%92', './category.html?c=gift', '/store/custom.html#topup',
    'https://shop.example.test/store/index.html', 'https://liff.line.me/test-shop/shop.html?event=xmas'];
  const slides = links.map((link, i) => ({ ...row, id: 'slide-' + i, link, linkType: link ? 'custom' : 'none' }));
  const res = await put({ showOriginal: true, slides });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual((await read('/catalog')).homeSlides.slides, slides);
});

test('rejects unsafe links, malformed images, invalid calendar dates, overflow and non-boolean flags atomically', async t => {
  const state = fixture(t);
  const valid = { showOriginal: true, slides: [row] };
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
    ...invalidRows.map(r => ({ showOriginal: true, slides: [r] })),
    null, [], { showOriginal: 'false', slides: [] }, { showOriginal: true, slides: [row, row] },
    { showOriginal: true, slides: Array.from({ length: 9 }, (_, i) => ({ ...row, id: 's-' + i })) },
  ]) {
    const res = await put(invalid);
    assert.equal(res.statusCode, 400, JSON.stringify(invalid) + ': ' + res.body);
  }
  assert.equal(state.writes, 1);
  assert.deepEqual((await read('/admin/settings', admin)).homeSlides, valid);
  const unauthorized = await request('/admin/settings', 'PUT', { homeSlides: { showOriginal: false, slides: [] } });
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
      headers: admin, body: JSON.stringify({ homeSlides: { showOriginal: true, slides: [{ ...row, link }] } }),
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
