// Self-test: a screen is taken only once the page is ready, however slow this Mac is at that moment.
//   node qa/gate/selftest-settle.mjs        all cases, about 20 seconds (run from server/, Node 22; tools/gate.sh --selftest runs it first)
// Each case is a small page built on the site's own css/app.css that is slow in one way a busy Mac makes the real pages slow.
// The screen is taken by the gate's own take() (screens.mjs), and the case FAILS if the picture shows the page before it was ready:
//   tab     a click puts a spinner up and the data comes 1.5 s later (admin.html's tabs: 12-29 admin-mkt was taken with its spinner)
//   lazy    a picture with loading="lazy" far down the page that takes 1.5 s to arrive
//   cover   the loading cover (html.page-opening) that js/app.js takes down 650 ms after load, here 1.5 s late
//   logo    the shop header's scaled-down logo, alone and with 40 photos below it, must be drawn the same both times
//           (browser.mjs has Chrome draw pictures on the CPU: on the GPU the two differed, 12-30 shop-phone 64 pixels)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { constants as osConstants } from 'node:os';
import { PNG } from 'pngjs';
import { openChrome } from './browser.mjs';
import { take } from './screens.mjs';

const root = resolve(import.meta.dirname, '../../..');
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const SLOW = 1500;
const RED = [220, 20, 20];
const later = (ms) => new Promise((ok) => setTimeout(ok, ms));
const page = (body, script = '') => `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/css/app.css"><style>body{margin:0;background:#fff} .row{height:100px;background:rgb(${RED})}</style></head>
<body>${body}<script>${script}</script></body></html>`;
const LOGO = '<p class="store-brand"><img class="nt-logo" src="/assets/v2/brand/nt-cookie-logo.webp" width="900" height="365" alt=""></p>';
const photos = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? photos(join(dir, e.name)) : /\.webp$/.test(e.name) ? [join(dir, e.name)] : []));
const BIG = photos('assets').map((f) => [statSync(join(root, f)).size, f]).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1)).slice(0, 40).map(([, f]) => f);
const shop = (body) => `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/css/themes.css"><link rel="stylesheet" href="/css/storefront.css"></head><body><main>${body}</main></body></html>`;
const PAGES = {
  'logo.html': shop(LOGO),
  'logo-photos.html': shop(LOGO + BIG.map((f) => `<img src="/${f}" alt="" style="display:block;width:180px">`).join('')),
  'tab.html': page('<button id="tab">tab</button><main id="app"><p>first view</p></main>', `
    document.getElementById('tab').onclick = async () => {
      const app = document.getElementById('app'); app.innerHTML = '<div class="spinner"></div>';
      const rows = await (await fetch('/slow/rows')).json();
      app.innerHTML = rows.map(() => '<div class="row"></div>').join('');
    };`),
  'lazy.html': page('<main><div style="height:3000px"></div><img id="pic" loading="lazy" src="/slow/red.png" width="390" height="200" style="display:block"></main>'),
  'cover.html': page('<main><div class="row"></div></main>', `
    document.documentElement.classList.add('page-opening');
    requestAnimationFrame(() => setTimeout(() => document.documentElement.classList.remove('page-opening'), ${SLOW}));`),
};
const red = new PNG({ width: 390, height: 200 }); for (let i = 0; i < red.data.length; i += 4) red.data.set([...RED, 255], i);
const redPng = PNG.sync.write(red);

const srv = createServer(async (q, r) => {
  const path = q.url.split('?')[0];
  if (path === '/slow/rows') { await later(SLOW); r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify(Array(40).fill(1))); }
  if (path === '/slow/red.png') { await later(SLOW); r.writeHead(200, { 'content-type': 'image/png' }); return r.end(redPng); }
  const name = path.slice(1);
  if (PAGES[name]) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(PAGES[name]); }
  if (/^(css|assets)\/[\w./-]+$/.test(name) && !name.includes('..')) {
    const body = await readFile(join(root, name)).catch(() => null);
    if (body) { r.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : name.endsWith('.webp') ? 'image/webp' : 'application/octet-stream' }); return r.end(body); }
  }
  r.writeHead(404); r.end();
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const site = `http://127.0.0.1:${srv.address().port}/`;

const at = (png, x, y) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3)];
const isRed = (c) => c.every((v, i) => Math.abs(v - RED[i]) < 8);
const differ = (a, b, rows) => { let n = 0; for (let i = 0; i < a.width * rows * 4; i += 4) n += a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]; return n; };
const CASES = {
  tab: { spec: ['tab.html', (p) => p.locator('#tab').click()], check: (png) => (png.height >= 4000 && isRed(at(png, 195, png.height - 50)) ? '' : `taken before the data came: ${png.width}×${png.height}, bottom ${at(png, 195, png.height - 50)}`) },
  lazy: { spec: ['lazy.html'], check: (png) => (isRed(at(png, 195, png.height - 100)) ? '' : `the lazy picture was not there yet: ${at(png, 195, png.height - 100)} at the bottom of ${png.width}×${png.height}`) },
  cover: { spec: ['cover.html'], check: (png) => (isRed(at(png, 195, 50)) ? '' : `the loading cover was still up: ${at(png, 195, 50)} where the page is red`) },
  logo: { run: async (shot) => { const alone = await shot(['logo.html']); const n = differ(alone, await shot(['logo-photos.html']), 60); return n ? `the logo was drawn two ways: ${n} pixels differ in the top 60 rows` : ''; } },
};

// Stopped from outside (Ctrl-C, kill, a closed terminal): close Chrome and the server first, as run.mjs does, then FAIL with 128 + the signal.
// A Chrome still starting is ended by Playwright's exit hook.
let browser; let closing;
const close = () => (closing ||= Promise.allSettled([browser?.close(), new Promise((ok) => { srv.close(ok); srv.closeAllConnections(); })]));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { if (closing) return; console.log(`\nFAIL · stopped by ${signal}`); close().finally(() => process.exit(128 + osConstants.signals[signal])); });
browser = await openChrome(srv.address().port);
let ok = true;
try {
  const results = await Promise.all(Object.entries(CASES).map(async ([name, c]) => {
    const shot = (spec) => take({ browser, site }, name, spec, PHONE, 'selftest');
    try { return [name, c.run ? await c.run(shot) : c.check(await shot(c.spec))]; } catch (e) { return [name, `stopped: ${e.message.split('\n')[0]}`]; }
  }));
  if (closing) await new Promise(() => {}); // the signal handler says FAIL and exits
  for (const [name, why] of results) { console.log(`${why ? '✗' : '✓'} ${name}${why ? `: ${why}` : ''}`); ok &&= !why; }
} finally { await close(); }
console.log(ok ? `\nPASS · ${Object.keys(CASES).length} settle cases` : '\nFAIL · a screen can be taken before its page is ready, or drawn two ways');
process.exit(ok ? 0 : 1);
