// 後台換 Logo：真的瀏覽器＋真的 Lambda 程式，資料庫只在記憶體裡（不碰線上）。
// node server/qa/logo.browser.mjs <白底 logo 圖> [截圖資料夾]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '../..'); const [logo, shots] = process.argv.slice(2);
Object.assign(process.env, { SITE_URL: 'https://shop.example.test/', ADMIN_URL: 'https://shop.example.test/admin.html', API_URL: 'https://api.example.test', DEV_KEY: 'fixture', OWNER_LINE_IDS: '' });
const db = new Map([['SETTINGS|main', { pk: 'SETTINGS', sk: 'main', admins: [{ sub: 'owner', name: 'Owner' }], adminInvite: 'x', notice: 'keep me' }]]);
DynamoDBDocumentClient.prototype.send = async ({ input: i }) => {
  if (i.Item) { db.set(`${i.Item.pk}|${i.Item.sk}`, structuredClone(i.Item)); return {}; }
  if (i.UpdateExpression) { const it = db.get(`${i.Key.pk}|${i.Key.sk}`) || { ...i.Key }; for (const [, k, v] of i.UpdateExpression.matchAll(/([\w#]+) = (:\w+)/g)) it[i.ExpressionAttributeNames?.[k] || k] = structuredClone(i.ExpressionAttributeValues[v]); db.set(`${i.Key.pk}|${i.Key.sk}`, it); return { Attributes: structuredClone(it) }; }
  if (i.Key) { const it = db.get(`${i.Key.pk}|${i.Key.sk}`); return { Item: it && structuredClone(it), Attributes: {} }; }
  const p = i.ExpressionAttributeValues?.[':p']; return { Items: [...db.values()].filter((x) => x.pk === p).map((x) => structuredClone(x)) };
};
const { handler } = await import('../index.mjs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const srv = createServer(async (q, r) => { try { const p = decodeURIComponent(q.url.split('?')[0]); r.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); r.end(await readFile(root + p)); } catch { r.writeHead(404); r.end(); } });
await new Promise((ok) => srv.listen(0, ok)); const base = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const api = async (route) => {
  const q = route.request(); const u = new URL(q.url()); if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const res = await handler({ rawPath: u.pathname, rawQueryString: u.search.slice(1), queryStringParameters: Object.fromEntries(u.searchParams), headers: q.headers(), body: q.postData() ?? undefined, requestContext: { http: { method: q.method(), sourceIp: '127.0.0.1' } } });
  return route.fulfill({ status: res.statusCode, headers: { ...res.headers, ...cors }, body: res.isBase64Encoded ? Buffer.from(res.body, 'base64') : res.body ?? '' });
};
const errs = []; const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.route(/lambda-url\.ap-northeast-1|api\.example\.test/, api);
const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text())); page.on('response', (r) => r.status() >= 400 && errs.push(r.status() + ' ' + r.url()));
page.on('dialog', (d) => d.accept());
const site = () => db.get('SETTINGS|main').site || {};
const openLogo = async () => { await page.goto(base + 'admin.html?devkey=fixture&devuser=owner'); await page.waitForSelector('#tabs button[data-t="settings"]', { state: 'attached' }); await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('#tabs button[data-t="settings"]').click());
  const head = page.locator('section.acc[data-acc="網站 Logo"] .acc-h'); await head.waitFor(); if (!await page.locator('section.acc.open[data-acc="網站 Logo"]').count()) await head.click(); await page.waitForTimeout(400); };
const snap = (n, el) => shots && (el ? page.locator(el).first().screenshot({ path: `${shots}/${n}.png` }) : page.screenshot({ path: `${shots}/${n}.png` }));
const PANEL = 'section.acc[data-acc="網站 Logo"]';
try {
  await openLogo(); await snap('logo-admin-1', PANEL);
  // picking shows a preview only; nothing is saved until 確定更新, and 不要這張 puts it back
  const first = await page.locator('.lg-pv img').getAttribute('src');
  await page.setInputFiles('.lg-pick input', logo); await page.locator('.lg-ok').waitFor(); await snap('logo-admin-2', PANEL);
  assert.equal(site()['brand.logo'], undefined, 'not saved before confirm');
  const corner = await page.evaluate(async () => { const i = document.querySelector('.lg-pv img'); await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return { a: x.getImageData(0, 0, 1, 1).data[3], w: c.width, h: c.height }; });
  assert.equal(corner.a, 0, 'white background removed'); assert.ok(corner.w <= 900, 'resized');
  await page.locator('.lg-clear input').uncheck(); await page.waitForFunction(() => { const i = document.querySelector('.lg-pv img'); const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, 1, 1).data[3] === 255; });
  await page.locator('.lg-undo').click(); assert.equal(await page.locator('.lg-pv img').getAttribute('src'), first);
  // a non-image is refused and changes nothing
  await page.setInputFiles('.lg-pick input', { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }); await page.waitForTimeout(300); assert.ok(await page.locator('.lg-ok').isHidden());
  await page.setInputFiles('.lg-pick input', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('broken') }); await page.waitForTimeout(500); assert.ok(await page.locator('.lg-ok').isHidden());
  // an undecided logo is not a settings change, and 儲存設定 must not throw it away
  await page.setInputFiles('.lg-pick input', logo); await page.locator('.lg-ok').waitFor(); assert.ok(!await page.evaluate(() => document.querySelector('#savebar')), 'not dirty');
  await page.evaluate(() => document.querySelector('#s-save').click()); await page.waitForTimeout(800); assert.ok(await page.locator('.lg-ok').isVisible(), 'preview kept'); await page.locator('.lg-undo').click();
  // save
  await page.setInputFiles('.lg-pick input', logo); await page.locator('.lg-ok').waitFor(); await page.locator('.lg-ok').click(); await page.locator('.lg-back').waitFor();
  const url = site()['brand.logo'].v; assert.match(url, /^https:\/\/api\.example\.test\/img\//); assert.equal(db.get('SETTINGS|main').notice, 'keep me');
  assert.equal(await page.locator('.brand .nt-logo').getAttribute('src'), url, 'admin header changes at once'); assert.equal(await page.locator(PANEL + ' .acc-h small').textContent(), '自己換的圖'); await snap('logo-admin-3');
  // 儲存設定 afterwards must keep the logo
  await page.evaluate(() => document.querySelector('#s-save').click()); await page.waitForTimeout(1200); assert.equal(site()['brand.logo'].v, url, 'kept by 儲存設定');
  // every public page
  for (const f of ['shop', 'category', 'contact', 'reserve', 'meringue', 'meringue-bags']) {
    await page.goto(`${base}${f}.html`); await page.waitForFunction((u) => { const l = [...document.querySelectorAll('.nt-logo')]; return l.length && l.every((i) => i.getAttribute('src') === u && i.complete && i.naturalWidth); }, url, { timeout: 8000 });
    const fit = await page.evaluate(() => ({ over: document.documentElement.scrollWidth > innerWidth, fit: getComputedStyle(document.querySelector('.nt-logo')).objectFit })); assert.deepEqual(fit, { over: false, fit: 'contain' }, f);
    if (f === 'shop') await snap('logo-shop-own');
  }
  // back to the original
  await openLogo(); assert.equal(await page.locator('.brand .nt-logo').getAttribute('src'), url); await page.locator('.lg-back').click(); await page.locator('.lg-back').waitFor({ state: 'detached' });
  assert.equal(site()['brand.logo'], undefined); assert.match(await page.locator('.brand .nt-logo').getAttribute('src'), /nt-cookie-logo\.webp/);
  await page.goto(base + 'shop.html'); await page.waitForTimeout(1500); assert.match(await page.locator('.nt-logo').first().getAttribute('src'), /nt-cookie-logo\.webp/);
  // a customer cannot change it
  const no = await handler({ rawPath: '/admin/site/brand.logo', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: 'img', value: url }), requestContext: { http: { method: 'PUT' } } });
  assert.ok([401, 403].includes(no.statusCode), 'customers refused');
  assert.deepEqual(errs, [], 'console clean');
  console.log('PASS logo console clean');
} catch (e) { await snap('logo-fail'); console.log('FAIL', e.message, [...new Set(errs)].slice(0, 5).join(' | ')); process.exitCode = 1; }
await browser.close(); srv.close();
