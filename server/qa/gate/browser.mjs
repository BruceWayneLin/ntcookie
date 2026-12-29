// The Mac's own Chrome, without a window, that cannot leave this Mac: every host name on the internet is the local API.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');
export const CHROME = process.env.GATE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const chromeFlags = (apiPort) => [`--host-resolver-rules=MAP * 127.0.0.1:${apiPort}, EXCLUDE localhost, EXCLUDE 127.0.0.1`, '--ignore-certificate-errors'];
// No signal handling of Playwright's own: on Ctrl-C it would end the gate halfway through its cleanup (run.mjs stops everything, Chrome included).
// Playwright's exit hook still kills a Chrome that is left and deletes its profile when the gate exits.
// Pictures are drawn by the CPU, not the GPU: the GPU drew the shop header's scaled-down logo one of two ways depending on what else the page
// held (alone: one drawing; with 40 photos below it: another), so the same header could differ by 64 pixels between before and after
// (12-30, shop-phone). The CPU draws it the same way every time; selftest-settle.mjs's logo case holds this.
export const openChrome = (apiPort) => chromium.launch({ executablePath: CHROME, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
  args: [...chromeFlags(apiPort), '--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--disable-gpu-rasterization'] });

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
export const PHONE = { viewport: { width: 390, height: 844 }, userAgent: IPHONE, isMobile: true, hasTouch: true, locale: 'zh-TW', timezoneId: 'Asia/Taipei' };
export const DESK = { viewport: { width: 1440, height: 900 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei' };

// Everything a person would see in red in Chrome's console and network tabs. `expect` crosses off an answer the check asked for.
export class Console {
  list = [];
  watch(page, label) {
    const add = (what, extra = {}) => this.list.push({ text: `${label()}: ${what}`, ...extra });
    page.on('pageerror', (e) => add(`page error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') add(`console: ${m.text()}`, { url: m.location().url }); });
    page.on('requestfailed', (q) => { const why = q.failure()?.errorText; if (why !== 'net::ERR_ABORTED') add(`request failed: ${q.method()} ${q.url()} ${why}`, { url: q.url() }); }); // ABORTED: the page was left while loading
    page.on('response', (r) => { if (r.status() >= 400) add(`HTTP ${r.status()}: ${r.request().method()} ${r.url()}`, { url: r.url() }); });
  }
  expect(part) { const n = this.list.length; this.list = this.list.filter((x) => !x.url?.includes(part)); return n - this.list.length; }
}
