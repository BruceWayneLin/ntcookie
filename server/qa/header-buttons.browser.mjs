// Lock-in for docs/BUGS.md 2026-12-12 (header corner buttons see-through / blank) and 2026-12-13 (round header buttons
// at different heights): on every page each round header button is a 44px white circle with a centred 22px icon that
// nothing covers, and sits 10px from the top of the page; the admin's canelé header preview draws its icons inside the circles.
//   node server/qa/header-buttons.browser.mjs [site url]     without a url it serves this checkout itself on 127.0.0.1
// The header needs no data: every request to another address is aborted, so nothing reaches the live API or LINE.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

let srv = null; let base = process.argv[2];
if (!base) {
  srv = createServer(async (q, r) => {
    const name = decodeURIComponent(q.url.split(/[?#]/)[0]).slice(1) || 'index.html';
    const body = name.includes('..') ? null : await readFile(join(root, name)).catch(() => null);
    r.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(name).toLowerCase()] || 'application/octet-stream' }); r.end(body || 'not found');
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${srv.address().port}/`;
}
const site = new URL(base);

// Every page that has round header buttons. The list is checked against the files, so a new page cannot slip past.
const PAGES = ['canele', 'cart', 'category', 'contact', 'cookies', 'custom', 'meringue', 'meringue-bags', 'order', 'orders', 'reserve', 'shop'];
const fail = [];
const withButtons = [];
for (const f of (await readdir(root)).filter((x) => x.endsWith('.html') && x !== 'admin.html')) {
  if ((await readFile(join(root, f), 'utf8')).includes('class="circle-btn')) withButtons.push(f.slice(0, -5));
}
if (withButtons.sort().join() !== [...PAGES].sort().join()) fail.push(`pages with round header buttons are ${withButtons.join(', ')}; this check knows ${PAGES.join(', ')}`);

// The gate hands over its own Chrome (CHROME_PATH) that cannot leave the Mac; on its own this one cannot either.
const own = !process.env.CHROME_PATH;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: own ? [`--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${site.hostname}`] : [] });
const sameSite = (r) => (new URL(r.request().url()).origin === site.origin ? r.continue() : r.abort());
let n = 0;
try {
  for (const w of [390, 1280]) for (const f of PAGES) {
    const phone = w < 600;
    const c = await b.newContext({ viewport: { width: w, height: 844 }, isMobile: phone, hasTouch: phone, locale: 'zh-TW', serviceWorkers: 'block' });
    await c.route('**/*', sameSite);
    const p = await c.newPage();
    await p.goto(`${base}${f}.html`, { waitUntil: 'load' });
    // The page's own loading cover (js/app.js page-opening, about 650 ms, and while main shows a spinner) lies over everything: wait it out.
    await p.waitForFunction(() => !document.documentElement.matches('.page-opening, .vchk, .liffgo') && !document.querySelector('main [aria-busy="true"], main .spinner, .loading-cover.show'), null, { timeout: 8000 })
      .catch(() => fail.push(`${w} ${f}: still behind its loading cover after 8 s`));
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300); await p.evaluate(() => scrollTo(0, 0));
    const { got, bare } = await p.evaluate(() => {
      const shown = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
      const seen = (e) => { let o = 1; for (let x = e; x; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o; }; // opacity multiplies down the tree
      const got = [...document.querySelectorAll('header .circle-btn, .circle-btn.head-back, .circle-btn.head-cart')].filter(shown).map((e) => {
        const r = e.getBoundingClientRect(); const s = getComputedStyle(e); const i = e.querySelector('svg'); const ir = i?.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { name: e.getAttribute('aria-label') || e.id, top: r.top, w: r.width, h: r.height, bg: s.backgroundColor, round: s.borderRadius, opacity: seen(e),
          icon: i ? { w: ir.width, h: ir.height, dx: ir.left + ir.width / 2 - (r.left + r.width / 2), dy: ir.top + ir.height / 2 - (r.top + r.height / 2),
            stroke: getComputedStyle(i).stroke, shapes: i.querySelectorAll('path,circle,line,polyline,rect').length, shown: getComputedStyle(i).visibility !== 'hidden' && seen(i) > 0.99 } : null,
          onTop: !!hit && (hit === e || e.contains(hit)), hit: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + (typeof hit.className === 'string' && hit.className ? '.' + hit.className.trim().split(/\s+/).join('.') : '') : 'nothing' };
      });
      // An icon button in the header without its circle: the 12-12 symptom itself.
      const bare = [...document.querySelectorAll('header a, header button')].filter((e) => shown(e) && e.querySelector('svg') && !e.closest('.circle-btn')).map((e) => e.getAttribute('aria-label') || e.id || e.className);
      return { got, bare };
    });
    if (got.length !== 2) fail.push(`${w} ${f}: ${got.length} round header buttons showing, not 2 (${got.map((x) => x.name).join(', ')})`);
    for (const x of bare) fail.push(`${w} ${f} 「${x}」: an icon button in the header with no white circle`);
    for (const x of got) {
      n++; const at = `${w} ${f} 「${x.name}」`;
      if (Math.abs(x.top - 10) > 0.5) fail.push(`${at}: ${x.top}px from the top, not 10px`);
      if (Math.round(x.w) !== 44 || Math.round(x.h) !== 44 || x.round !== '50%') fail.push(`${at}: ${x.w}×${x.h} radius ${x.round}, not a 44px circle`);
      if (x.bg !== 'rgb(255, 255, 255)') fail.push(`${at}: background ${x.bg}, not white`);
      if (x.opacity < 0.99) fail.push(`${at}: see-through (opacity ${x.opacity})`);
      if (!x.icon || Math.round(x.icon.w) !== 22 || Math.round(x.icon.h) !== 22 || !x.icon.shapes || x.icon.stroke === 'none' || !x.icon.shown) fail.push(`${at}: no 22px icon (${JSON.stringify(x.icon)})`);
      else if (Math.abs(x.icon.dx) > 1 || Math.abs(x.icon.dy) > 1) fail.push(`${at}: icon off centre by ${x.icon.dx},${x.icon.dy}`);
      if (!x.onTop) fail.push(`${at}: covered by ${x.hit}`);
    }
    await c.close();
  }

  // 後台 → 可麗露頁大圖: the preview's white circles carry the same back arrow and cart as the page.
  const admin = await readFile(join(root, 'admin.html'), 'utf8');
  if (!admin.includes('<i class="hb l"></i><i class="hb r"></i>')) fail.push('admin.html no longer draws the canelé preview circles as <i class="hb l"></i><i class="hb r"></i>: update this check');
  const c = await b.newContext({ serviceWorkers: 'block' }); await c.route('**/*', sameSite); const p = await c.newPage();
  await p.goto(`${base}orders.html`, { waitUntil: 'domcontentloaded' }); // any page of the site, for its address
  await p.setContent(`<link rel="stylesheet" href="${base}css/admin.css"><div style="width:390px"><div class="herobox"><img alt=""><i class="hb l"></i><i class="hb r"></i></div></div>`);
  for (const x of await p.evaluate(() => [...document.querySelectorAll('.herobox .hb')].map((e) => {
    const s = getComputedStyle(e); const r = e.getBoundingClientRect(); let o = 1; for (let x = e; x; x = x.parentElement) o *= +getComputedStyle(x).opacity;
    return { side: e.className, bg: s.backgroundColor, img: s.backgroundImage, w: r.width, h: r.height, opacity: o };
  }))) {
    n++;
    if (x.bg !== 'rgb(255, 255, 255)' || !(x.w > 20) || Math.abs(x.w - x.h) > 0.5 || x.opacity < 0.99) fail.push(`admin preview ${x.side}: not a white circle (${x.bg}, ${x.w}×${x.h}, opacity ${x.opacity})`);
    if (!/^url\("data:image\/svg\+xml,.*%3C(path|circle)/.test(x.img)) fail.push(`admin preview ${x.side}: no icon inside the circle (${x.img.slice(0, 60)})`);
  }
  await c.close();
} finally { await b.close(); srv?.close(); }

if (fail.length) { for (const x of fail) console.log('  ✗ ' + x); console.log(`FAIL header-buttons: ${fail.length} problem(s)`); process.exit(1); }
console.log(`PASS header-buttons: ${n} buttons on ${PAGES.length} pages at 390 and 1280, and the admin preview`);
