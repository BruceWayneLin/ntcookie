// 頁首：logo 置中、左右各一顆一樣高的按鈕、購物車在下面的結帳列；預約頁換日期時結帳列跟著換。
// node server/qa/header.browser.mjs [網址]（讀線上商品，不會送出任何東西）
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.argv[2] || 'http://localhost:8971/';
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--disable-web-security'] });
for (const w of [320, 390, 1440]) for (const f of ['shop', 'category', 'contact', 'reserve', 'meringue', 'meringue-bags']) {
  const c = await b.newContext({ viewport: { width: w, height: 844 } }); const p = await c.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(`${base}${f}.html`); await p.waitForTimeout(3000);
  const r = await p.evaluate(() => { const h = document.querySelector('.store-header,.meringue-toolbar'); const l = h.querySelector('.nt-logo').getBoundingClientRect(); const t = h.getBoundingClientRect(); const bt = [...h.querySelectorAll('a,button')].map((x) => x.getBoundingClientRect()).filter((x) => x.width);
    return { off: Math.abs(l.left + l.width / 2 - t.left - t.width / 2), hs: bt.map((x) => Math.round(x.height)), n: bt.length, touch: bt.some((x) => x.left < l.right && x.right > l.left), over: document.documentElement.scrollWidth > innerWidth }; });
  assert.ok(r.off < 1, `${w} ${f} logo centred`); assert.deepEqual(r.hs, Array(r.n).fill(44), `${w} ${f} buttons`); assert.equal(r.touch, false); assert.equal(r.over, false); assert.deepEqual(errs, [], f);
  if (w === 390 && (f === 'reserve' || f === 'meringue')) {
    await p.evaluate(async () => { const x = (await NTC.catalog()).products.find((q) => q.category === 'meringue' && !q.soldOut); NTC.cart.add({ productId: x.id, qty: 1, opts: {} }); });
    await p.waitForSelector('.cartbar.show'); assert.equal(await p.locator('.cartbar a').getAttribute('href'), 'cart.html');
    if (f === 'reserve') { const pick = async (i) => { await p.locator('#app .days button:not(:disabled)').nth(i).click(); await p.waitForTimeout(500); return p.locator('.cartbar .sum').innerText(); };
      const one = await pick(0); const two = await pick(1); const want = await p.evaluate(() => NTC.date.get().slice(5).replace('-', '/')); assert.ok(two.includes(want) && one !== two, 'bar follows the chosen date: ' + two); }
  }
  await c.close();
}
console.log('PASS header'); await b.close();
