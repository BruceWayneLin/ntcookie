// Every screen of the site, taken from the release and from this checkout at the same moment, from the same database,
// and compared pixel by pixel. Nothing is stored: the release itself is the reference.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { ADMIN } from './smoke.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }; // Chrome's own name on purpose: the site does not count visits from a headless browser, so the statistics stay still
const DESK = { viewport: { width: 1440, height: 900 } };
const tab = (name) => async (page) => { await page.locator(`#tabs button[data-t="${name}"]`).evaluate((b) => b.click()); await page.waitForTimeout(300); };
const openAll = async (page) => { await tab('settings')(page); await page.locator('section.acc .acc-h').first().waitFor(); for (const h of await page.locator('section.acc:not(.open) .acc-h').elementHandles()) await h.evaluate((b) => b.click()); };

// name: [page, what to do there, who is looking]. Each one is taken on a phone and on a desktop.
const screens = ({ basket, date, no, token, jar }) => ({
  home: ['index.html'], 'home-redirect': ['home.html'], shop: ['shop.html'], 'shop-search': [`shop.html?q=${encodeURIComponent('可麗露')}`],
  meringue: ['meringue.html'], 'meringue-product': ['meringue.html', (p) => p.locator(`.pcard[data-id="${jar}"]`).click()], 'meringue-bags': ['meringue-bags.html'],
  canele: ['canele.html'], cookies: ['cookies.html'], 'cookies-group': ['cookies.html?g=character'], 'cookies-series': ['cookies.html?s=toystory'],
  category: ['category.html'], event: ['event.html'], reserve: ['reserve.html'], contact: ['contact.html'],
  custom: ['custom.html'], 'custom-topup': ['custom.html#topup'], 'custom-form': ['custom.html', null, 'member'],
  'cart-empty': ['cart.html'], cart: ['cart.html', null, { 'ntc-cart-v1': basket }], 'cart-filled-in': ['cart.html', async (p) => { await p.locator('#arrival summary').click(); await p.locator('#submit').click(); }, { 'ntc-cart-v1': basket, 'ntc-date': date, 'ntc-contact': { name: '測試客人', phone: '0912345678', address: '台北市測試路 1 號' } }],
  orders: ['orders.html'], 'orders-member': ['orders.html', null, 'member'], order: [`order.html?no=${no}&t=${token}`],
  'admin-orders': ['admin.html', null, 'admin'], 'admin-order': ['admin.html', (p) => p.locator(`.ord[data-no="${no}"]`).click(), 'admin'],
  ...Object.fromEntries(['inq', 'products', 'mkt', 'events', 'statement', 'site', 'settings'].map((t) => [`admin-${t}`, ['admin.html', tab(t), 'admin']])),
  'admin-settings-open': ['admin.html', openAll, 'admin'], 'admin-no-login': ['admin.html'],
});

export async function take({ browser, site, seen }, name, [path, act, who], device, devKey) {
  const context = await browser.newContext({ ...device, locale: 'zh-TW', timezoneId: 'Asia/Taipei', reducedMotion: 'reduce' });
  try {
    if (typeof who === 'string') await context.addInitScript(([key, user]) => { localStorage.setItem('ntc-devkey', key); localStorage.setItem('ntc-devuser', user); }, [devKey, who === 'admin' ? ADMIN : 'Uqa-alice|Alice']);
    else if (who) await context.addInitScript((kept) => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, JSON.stringify(v)); }, who);
    const page = await context.newPage(); page.setDefaultTimeout(15_000); seen?.watch(page, () => name); const net = network(page);
    await page.goto(site + path); await settle(page, net);
    if (act) { await act(page); await settle(page, net); }
    return PNG.sync.read(await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', timeout: 30_000 }));
  } finally { await context.close(); }
}
// The page's own requests. Playwright's 'networkidle' comes once per page load: after a click it has already come and waits
// for nothing, so on a busy Mac an admin tab was taken with its spinner still up (12-29, admin-mkt: 1440×900 against 1440×3995).
function network(page) {
  const open = new Set(); let last = Date.now();
  const end = (q) => { open.delete(q); last = Date.now(); };
  page.on('request', (q) => { open.add(q); last = Date.now(); }); page.on('requestfinished', end); page.on('requestfailed', end);
  // nothing open for `ms` in a row; a request still open after `cap` is a page that never finishes loading, and says which
  return async (ms = 500, cap = 30_000) => {
    for (const t0 = Date.now(); open.size || Date.now() - last < ms; await new Promise((ok) => setTimeout(ok, 50))) {
      if (Date.now() - t0 > cap) throw new Error(`still loading after ${cap / 1000} s: ${[...open].map((q) => q.url()).slice(0, 3).join(' ')}`);
    }
  };
}
// Data in, every picture loaded and drawn, no loading cover, nothing moving.
async function settle(page, quiet) {
  await quiet();
  await page.evaluate(async () => {
    const y = scrollY; for (let to = 0; to < document.documentElement.scrollHeight; to += innerHeight) { scrollTo(0, to); await new Promise((ok) => setTimeout(ok, 30)); }
    scrollTo(0, y);
  });
  await quiet();
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].filter((i) => i.currentSrc).map((i) => i.decode().catch(() => {}))); });
  // The site's loading cover (css/app.css: html::before while .page-opening/.vchk/.liffgo or a spinner in main; .loading-cover from NTC.loading) is gone,
  // and the page has stopped growing.
  await page.waitForFunction(() => {
    const busy = getComputedStyle(document.documentElement, '::before').content !== 'none' || !!document.querySelector('.loading-cover.show');
    const now = busy ? 'busy' : document.documentElement.scrollHeight + '|' + document.body.innerText.length; const same = !busy && window.__gateLast === now; window.__gateLast = now; return same;
  }, null, { polling: 250, timeout: 30_000 });
  await quiet();
}

function difference(a, b) {
  const width = Math.max(a.width, b.width); const height = Math.max(a.height, b.height);
  const fit = (x) => { if (x.width === width && x.height === height) return x; const y = new PNG({ width, height }); PNG.bitblt(x, y, 0, 0, x.width, x.height, 0, 0); return y; };
  // 0.1 (pixelmatch's default) passes a colour change under about 10% per pixel. Lower is noise: on 12-22, two identical builds
  // differed by up to 14/255 in anti-aliasing (order-phone: 4 pixels flagged at 0.02/0.03) and in the resampled hero photo (shop/event-phone: 367 at 0.02).
  const diff = new PNG({ width, height }); const n = pixelmatch(fit(a).data, fit(b).data, diff.data, width, height, { threshold: 0.1 });
  const size = a.width === b.width && a.height === b.height ? '' : `size ${a.width}×${a.height} → ${b.width}×${b.height}, `;
  return n || size ? { text: `${size}${n} pixels`, diff, big: !!size || n > 5000 } : null; // the logo noise has never been over 400 pixels
}

export async function compareScreens({ before, after, devKey, kept, pages, dir, stopping = () => false }) {
  mkdirSync(dir); const all = Object.entries(screens(kept)); const jobs = [];
  for (const [name, spec] of all) for (const [size, device] of [['phone', PHONE], ['desktop', DESK]]) jobs.push({ name: `${name}-${size}`, spec, device });
  const results = pages.filter((p) => !all.some(([, [path]]) => path.split(/[?#]/)[0] === p)).map((p) => ({ name: p, error: 'this page has no screen yet: add it to the list in server/qa/gate/screens.mjs' }));
  const worker = async () => {
    // a stopped gate starts no more screens and compares none: each would open pages in a closing Chrome and hold up the cleanup
    for (let job = jobs.shift(); job && !stopping(); job = jobs.shift()) {
      try {
        let last;
        // A difference has to be there three times. The last time each side gets a Chrome of its own that has drawn nothing else:
        // a Chrome draws a scaled-down picture (the header logo) a little differently depending on what it drew before.
        for (let round = 0; round < 3; round++) {
          const fresh = round === 2 && await Promise.allSettled([before.open(), after.open()]).then((r) => {
            if (r.every((x) => x.value)) return r.map((x) => x.value);
            for (const x of r) x.value?.close(); throw r.find((x) => x.reason).reason;
          });
          const side = (s, i) => (fresh ? { ...s, browser: fresh[i] } : s);
          const [a, b] = await Promise.all([take(side(before, 0), job.name, job.spec, job.device, devKey), take(side(after, 1), job.name, job.spec, job.device, devKey)])
            .finally(() => fresh && Promise.all(fresh.map((x) => x.close())));
          if (stopping()) break;
          last = difference(a, b); if (!last) break;
          for (const [kind, png] of [['before', a], ['after', b], ['diff', last.diff]]) writeFileSync(join(dir, `${job.name}.${kind}.png`), PNG.sync.write(png));
          if (round === 1 && last.big) break; // too big to be that noise: no need for the third time
        }
        results.push({ name: job.name, changed: last?.text });
      } catch (e) { results.push({ name: job.name, error: e.message.split('\n').slice(0, 4).join(' | ') }); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return results.sort((a, b) => a.name.localeCompare(b.name));
}
