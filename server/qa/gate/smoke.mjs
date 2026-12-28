// The core loop, by finger and mouse on the real pages: a customer shops, orders and reports the transfer; the owner sees
// the order, ships it and changes a price; the customer sees both. Returns what the screens need: the basket, the date and the order.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { DESK, PHONE } from './browser.mjs';

export const ADMIN = 'Uqa-admin|QA店長';
// ECPay's public test shop, from their documentation. The gate plays ECPay's side with it (see "card checkout").
export const ECPAY_TEST = { ECPAY_ENV: 'stage', ECPAY_MERCHANT_ID: '3002607', ECPAY_HASH_KEY: 'pwFHCqoQZGmho4w6', ECPAY_HASH_IV: 'EkRm7iFT261dpevs' };
// CheckMacValue as ECPay's documentation computes it (developers.ecpay.com.tw/2902): sorted fields, .NET URL-encoding, SHA-256.
const ecpayMac = (fields) => {
  const keys = Object.keys(fields).filter((k) => k !== 'CheckMacValue').sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  const raw = `HashKey=${ECPAY_TEST.ECPAY_HASH_KEY}&${keys.map((k) => `${k}=${fields[k]}`).join('&')}&HashIV=${ECPAY_TEST.ECPAY_HASH_IV}`;
  return createHash('sha256').update(encodeURIComponent(raw).replace(/%20/g, '+').replace(/'/g, '%27').replace(/~/g, '%7e').toLowerCase()).digest('hex').toUpperCase();
};
const COOKIES = 'toystory'; // the seeded cookies start switched off; this series is switched on for the gate
const money = (text) => Number(String(text).replace(/[^\d]/g, ''));

// The owner's side over HTTP. `openForBusiness` sets the shop the way the live one is: taking orders, transfer and card on, one cookie series on sale.
async function ownerApi(browser, api, devKey) {
  const office = await browser.newContext({ ignoreHTTPSErrors: true, extraHTTPHeaders: { 'x-dev-key': devKey, 'x-dev-user': encodeURIComponent(ADMIN) } });
  const call = async (path, method = 'GET', data) => {
    const r = await office.request.fetch(api + path, { method, data }); const body = await r.json().catch(() => ({}));
    if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body).slice(0, 200)}`); return body;
  };
  return { call, close: () => office.close() };
}
export async function openForBusiness({ browser, api, devKey }) {
  const { call, close } = await ownerApi(browser, api, devKey);
  await call('/admin/settings', 'PUT', { pauseOrders: false, testMode: false, payments: { transfer: true, ecpay: true, linepay: false }, bank: { name: '測試銀行（000）', account: '000-111-222-333', holder: '測試戶名' } });
  for (const p of (await call('/admin/products')).products.filter((x) => x.series === COOKIES)) await call(`/admin/products/${p.id}`, 'PUT', { ...p, active: true });
  await close();
}

export async function smoke({ browser, site, api, devKey, seen, ok, shots }) {
  const { call, close } = await ownerApi(browser, api, devKey);
  const goods = (await call('/admin/products')).products; const minimum = (await call('/catalog')).settings.cookie.minPieces;
  const cookie = goods.find((p) => p.series === COOKIES); const jar = goods.find((p) => p.category === 'meringue' && p.unit !== '包' && !p.soldOut);

  const customer = await browser.newContext(PHONE); let where = 'home';
  const owner = await browser.newContext(DESK);
  const page = await customer.newPage(); const desk = await owner.newPage();
  seen.watch(page, () => `customer, ${where}`); seen.watch(desk, () => `owner, ${where}`);
  desk.on('dialog', (d) => d.accept()); page.on('dialog', (d) => d.accept());
  for (const p of [page, desk]) p.setDefaultTimeout(15_000);
  const basket = () => page.evaluate(() => NTC.cart.items());
  const at = (p) => new URL(p.url()).pathname.slice(1);
  const step = async (name, job) => { where = name; await job(); };

  try {
    await step('home', async () => {
      await page.goto(site);
      await page.locator('[data-link="store"]').first().waitFor();
      ok('the home page opens', (await page.title()).includes('N.T Cookie'));
      await page.locator('form.home-search input[name=q]').fill(jar.name.slice(0, 2)); await page.locator('form.home-search input[name=q]').press('Enter');
      await page.waitForURL(/shop\.html/);
      await page.getByText(jar.name).first().waitFor();
      ok('searching from the home page finds a product', true);
    });

    await step('meringue', async () => {
      await page.goto(`${site}meringue.html`);
      await page.locator(`.pcard[data-id="${jar.id}"]`).click();
      await page.locator('.sheet .add, .btn.block.add').first().click();
      await page.waitForFunction(() => NTC.cart.items().length === 1);
      ok('a jar of meringue goes into the basket', (await basket())[0].productId === jar.id, await basket());
    });

    await step('canele', async () => {
      await page.goto(`${site}canele.html`);
      const button = page.locator('[data-add]').first(); const id = await button.getAttribute('data-add');
      await button.click(); const add = page.locator('dialog[open] .cm-primary.add');
      await Promise.race([add.waitFor(), page.waitForFunction(() => NTC.cart.items().length === 2)]).catch(() => {});
      if (await add.isVisible()) await add.click(); // asks for the number of boxes when there is a minimum
      await page.waitForFunction(() => NTC.cart.items().length === 2);
      ok('a box of canelé goes into the basket', (await basket()).some((i) => i.productId === id), await basket());
    });

    await step('cookies', async () => {
      await page.goto(`${site}cookies.html?s=${COOKIES}`);
      const card = page.locator(`.ckd-card[data-id="${cookie.id}"]`); const plus = card.locator('.st button').last();
      await plus.waitFor();
      for (let i = 0; i < minimum; i++) await plus.click();
      await page.locator('#add').click();
      const words = page.locator('form #ok, #ok'); // some cookies ask for a name to write on them
      await Promise.race([words.waitFor(), page.waitForFunction(() => NTC.cart.items().length >= 3)]).catch(() => {});
      if (await words.count() && await words.first().isVisible()) { for (const x of await page.locator('.sheet input[type=text], .sheet input:not([type])').all()) await x.fill('小安'); await words.first().click(); }
      await page.waitForFunction(() => NTC.cart.items().length >= 3);
      const pieces = (await basket()).filter((i) => i.productId === cookie.id).reduce((a, i) => a + i.qty, 0);
      ok(`${minimum} cookies go into the basket`, pieces === minimum, await basket());
    });

    let expected; const total = async () => money(await page.locator('.checkout-total strong').innerText());
    await step('basket', async () => {
      await page.goto(`${site}cart.html`);
      await page.locator('#submit').waitFor();
      ok('the basket lists all three', await page.locator('.line-item').count() === 3, await page.locator('.line-item').count());
      const jarLine = page.locator('.line-item', { hasText: jar.name }); const before = await total();
      await jarLine.locator('.stepper button').last().click();
      await page.waitForFunction((was) => Number(document.querySelector('.checkout-total strong').innerText.replace(/\D/g, '')) > was, before);
      ok('one jar more costs at least one jar more', (await total()) - before >= jar.price, `${before} → ${await total()}`);
      await jarLine.locator('.stepper button').first().click();
      await page.waitForFunction((was) => Number(document.querySelector('.checkout-total strong').innerText.replace(/\D/g, '')) === was, before);
      await page.locator('.line-item').nth(1).locator('.rm').click();
      await page.waitForFunction(() => document.querySelectorAll('.line-item').length === 2);
      ok('taking one out lowers the total', (await total()) < before, `${before} → ${await total()}`);
    });

    await step('checkout', async () => {
      const sent = []; page.on('request', (q) => { if (q.method() === 'POST' && /\/orders$/.test(q.url())) sent.push(q.url()); });
      await page.locator('#submit').click();
      await page.locator('#arrival-error:not([hidden])').waitFor();
      ok('an empty form is stopped with a message and nothing is sent', sent.length === 0, sent);
      let day = page.locator('#cal [data-d]:not(:disabled)').first();
      if (!await day.count()) { await page.locator('#cal [data-nav="1"]').click(); day = page.locator('#cal [data-d]:not(:disabled)').first(); }
      const date = await day.getAttribute('data-d'); await day.click();
      await page.locator('#f-name').fill('測試客人'); await page.locator('#f-phone').fill('0912'); await page.locator('#f-addr').fill('台北市測試路 1 號');
      await page.locator('input[name=payment][value=transfer]').check();
      await page.locator('#submit').click();
      await page.locator('#f-phone-error:not([hidden])').waitFor();
      ok('a short phone number is refused', sent.length === 0, sent);
      await page.locator('#f-phone').fill('0912345678');
      await page.locator('#order-note summary').click(); await page.locator('#f-note').fill('麻煩附提袋');
      await page.locator('#submit').click();
      await page.locator('#terms-agreed-error:not([hidden])').waitFor();
      ok('the order terms must be ticked', sent.length === 0, sent);
      await page.locator('#terms-agreed').check(); expected = { total: await total(), date, basket: await basket() };
      await page.locator('#submit').click();
      await page.waitForURL(/order\.html/);
    });

    let orderUrl; let no; let token;
    await step('order page', async () => {
      await page.locator('#last5').waitFor(); const url = new URL(page.url()); no = url.searchParams.get('no'); token = url.searchParams.get('t'); orderUrl = `${site}order.html?no=${no}&t=${token}`;
      const text = await page.locator('#app').innerText();
      ok('the order page shows the number and the same total as the basket', text.includes(no) && money(await page.locator('.grand').innerText()) === expected.total, { no, total: await page.locator('.grand').innerText(), expected: expected.total });
      ok('it shows the bank account to pay to', text.includes('000-111-222-333'));
      ok('the basket is empty afterwards', (await basket()).length === 0, await basket());
      await page.locator('#last5').fill('12'); await page.locator('#sendLast5').click();
      ok('two digits are not accepted as the last five', await page.locator('#last5').isVisible());
      await page.locator('#last5').fill('54321'); await page.locator('#sendLast5').click();
      await page.getByText('54321').first().waitFor();
      ok('the last five digits are reported', true);
    });

    await step('order lookup', async () => {
      const other = await browser.newContext(PHONE); const p = await other.newPage(); p.setDefaultTimeout(15_000); // another phone: no saved orders
      seen.watch(p, () => `customer, ${where}`);
      await p.goto(`${site}orders.html`);
      await p.locator('#lk-no').fill(no); await p.locator('#lk-phone').fill('0900000000'); await p.locator('#lookup button').click();
      await p.locator('#lk-err:not([hidden])').waitFor(); seen.expect('/orders/lookup');
      ok('the wrong phone number finds nothing', at(p) === 'orders.html');
      await p.locator('#lk-phone').fill('0912345678'); await p.locator('#lookup button').click();
      await p.waitForURL(/order\.html/); await p.getByText(no).first().waitFor();
      ok('order number and phone open the order on another phone', true); await other.close();
    });

    await step('admin orders', async () => {
      await desk.goto(`${site}admin.html?devkey=${devKey}&devuser=${encodeURIComponent(ADMIN)}`);
      const row = desk.locator(`.ord[data-no="${no}"]`); await row.waitFor(); const text = await row.innerText();
      ok('the owner sees the order with its name and total', text.includes('測試客人') && text.replace(/,/g, '').includes(String(expected.total)), text.replace(/\s+/g, ' '));
      await row.click(); await desk.locator('#o-status').waitFor();
      ok('the sheet shows the last five digits', (await desk.locator('body').innerText()).includes('54321'));
      await desk.locator('#o-status button[data-k="shipped"]').click(); await desk.locator('#o-msg').fill('已出貨，單號 1234-5678');
      const saved = desk.waitForResponse((r) => r.request().method() !== 'GET' && r.request().method() !== 'OPTIONS' && r.url().includes(`/admin/orders/${no}`));
      await desk.locator('#o-save').click(); const r = await saved;
      ok('the owner marks it shipped with a message', r.ok(), r.status());
    });

    await step('order page after shipping', async () => {
      await page.goto(orderUrl); await page.locator('.status-pill').waitFor();
      ok('the customer sees it was shipped, and the message', await page.locator('.status-pill').innerText() === '已出貨' && (await page.locator('#app').innerText()).includes('單號 1234-5678'), await page.locator('.status-pill').innerText());
    });

    await step('admin price', async () => {
      await desk.goto(`${site}admin.html`); await desk.locator('#tabs button[data-t="products"]').click();
      await desk.locator('.category-picker').waitFor();
      if (!await desk.locator(`.prod[data-id="${jar.id}"]`).count()) { const picker = desk.locator('.category-picker'); if (await picker.getAttribute('open') === null) await picker.locator('summary').click(); await desk.locator('[data-tile="meringue"]').click(); }
      await desk.locator(`.prod[data-id="${jar.id}"] .edit`).first().click();
      await desk.locator('#e-price').fill(String(jar.price + 7)); await desk.locator('#e-save').click();
      await desk.locator('#e-save').waitFor({ state: 'detached' });
      const now = (await call('/catalog')).products.find((p) => p.id === jar.id);
      ok('the owner changes a price', now.price === jar.price + 7, now.price);
    });
    await step('price in the shop', async () => {
      await page.goto(`${site}meringue.html`); await page.locator(`.pcard[data-id="${jar.id}"]`).click();
      const text = await page.locator('.sheet .price').first().innerText();
      ok('the customer sees the new price', text.replace(/,/g, '').includes(String(jar.price + 7)), text);
      await call(`/admin/products/${jar.id}`, 'PUT', jar); // back to the design's price
    });

    await step('custom request', async () => {
      await page.goto(`${site}custom.html?devkey=${devKey}&devuser=${encodeURIComponent('Uqa-alice|Alice')}`); // this page wants a LINE login
      await page.locator('#design').fill('一隻戴帽子的貓'); await page.locator('#name').fill('測試客人'); await page.locator('#phone').fill('0912345678');
      await page.locator('#send').click(); await page.getByText('已收到').first().waitFor();
      ok('a custom request is received', true);
      await desk.goto(`${site}admin.html`); await desk.locator('#tabs button[data-t="inq"]').click(); await desk.getByText('一隻戴帽子的貓').first().waitFor();
      ok('the owner sees the request', true);
    });

    await step('card checkout', async () => {
      // The customer pays a second order by card. ECPay's page is played here: the gate reads the signed form the shop sends
      // it, tells the API the card was paid (server to server, signed like ECPay) and sends the customer back, as ECPay does.
      await page.goto(`${site}meringue.html`); await page.locator(`.pcard[data-id="${jar.id}"]`).click();
      await page.locator('.sheet .add, .btn.block.add').first().click(); await page.waitForFunction(() => NTC.cart.items().length === 1);
      await page.goto(`${site}cart.html`); await page.locator('#submit').waitFor();
      if (!await page.evaluate(() => NTC.date.get())) { await page.locator('#arrival summary').click(); await page.locator('#cal [data-d]:not(:disabled)').first().click(); }
      if (!await page.locator('#f-name').inputValue()) { await page.locator('#f-name').fill('測試客人'); await page.locator('#f-phone').fill('0912345678'); await page.locator('#f-addr').fill('台北市測試路 1 號'); }
      await page.locator('input[name=payment][value=ecpay]').check(); await page.locator('#terms-agreed').check();
      const cardTotal = await total(); let sent; let told;
      const ecpay = await browser.newContext({ ignoreHTTPSErrors: true }); // ECPay's own server, calling the shop back
      await page.route(/^https:\/\/payment-stage\.ecpay\.com\.tw\//, async (route) => {
        const q = route.request(); if (q.method() !== 'POST' || !q.url().endsWith('/Cashier/AioCheckOut/V5')) return route.fulfill({ status: 204 });
        sent = Object.fromEntries(new URLSearchParams(q.postData() || ''));
        const paid = { MerchantID: sent.MerchantID, MerchantTradeNo: sent.MerchantTradeNo, StoreID: '', RtnCode: '1', RtnMsg: '交易成功', TradeNo: '2412221200000001', TradeAmt: sent.TotalAmount,
          PaymentDate: sent.MerchantTradeDate, PaymentType: 'Credit_CreditCard', PaymentTypeChargeFee: '0', TradeDate: sent.MerchantTradeDate, SimulatePaid: '0',
          CustomField1: sent.CustomField1, CustomField2: '', CustomField3: '', CustomField4: '', card4no: '2222', card6no: '431195', auth_code: '777777', gwsr: '12345' };
        paid.CheckMacValue = ecpayMac(paid);
        told = await (await ecpay.request.post(sent.ReturnURL, { form: paid })).text();
        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><meta charset="utf-8"><script>const f = document.createElement('form'); f.method = 'post'; f.action = ${JSON.stringify(sent.OrderResultURL)};
          for (const [k, v] of Object.entries(${JSON.stringify(paid)})) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); }
          document.documentElement.append(f); f.submit();</script>` });
      });
      try {
        await page.locator('#submit').click();
        await page.waitForURL(/order\.html\?.*pay=ok/);
      } finally { await page.unroute(/^https:\/\/payment-stage\.ecpay\.com\.tw\//); await ecpay.close(); }
      ok('the card order goes to ECPay with the basket total, the test shop and a valid signature', sent && sent.MerchantID === ECPAY_TEST.ECPAY_MERCHANT_ID && sent.TotalAmount === String(cardTotal) && sent.ChoosePayment === 'Credit' && sent.CheckMacValue === ecpayMac(sent) && sent.ReturnURL.startsWith(api),
        sent && { MerchantID: sent.MerchantID, TotalAmount: sent.TotalAmount, cardTotal, ChoosePayment: sent.ChoosePayment, ReturnURL: sent.ReturnURL, signed: sent.CheckMacValue === ecpayMac(sent) });
      ok('the shop accepts ECPay\'s signed "paid" call', told === '1|OK', told);
      await page.locator('#app').getByText('已付款').first().waitFor().catch(() => {}); // the page draws after it loads the order
      const text = await page.locator('#app').innerText();
      ok('back from ECPay, the customer sees the order paid', text.includes('付款成功') && text.includes('已付款') && text.includes(sent.CustomField1), text.replace(/\s+/g, ' ').slice(0, 300));
      ok('the basket is empty after paying by card', (await basket()).length === 0, await basket());
    });
    return { basket: expected.basket, date: expected.date, no, token, jar: jar.id };
  } catch (e) {
    e.message = `at "${where}": ${e.message}`;
    const left = where.startsWith('admin') ? desk : page; await left.screenshot({ path: join(shots, 'smoke-stopped.png') }).catch(() => {});
    throw e;
  } finally { await customer.close(); await owner.close(); await close(); }
}
