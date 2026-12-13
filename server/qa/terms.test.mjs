// Offline regression: the real Lambda (in-memory DynamoDB, mocked LINE Pay) and
// the actual inline page functions (minimal DOM fixtures, no payment/network writes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

Object.assign(process.env, {
  DEV_KEY: 'fixture', OWNER_LINE_IDS: '', LINE_MESSAGING_TOKEN: '',
  SITE_URL: 'https://shop.example.test/', API_URL: 'https://api.example.test',
  LINEPAY_CHANNEL_ID: 'fixture', LINEPAY_CHANNEL_SECRET: 'fixture',
  ECPAY_MERCHANT_ID: 'fixture', ECPAY_HASH_KEY: 'fixture', ECPAY_HASH_IV: 'fixture',
  LINEPAY_ENV: 'sandbox', ECPAY_ENV: 'sandbox',
});
const { handler } = await import('../index.mjs');
const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const cart = read('cart.html'), order = read('order.html'), admin = read('admin.html');
const terms = [
  '《訂單取消與退款須知》',
  '本店甜點採接單客製化商品，需提前備料及安排製作。',
  '訂單進入製作程序後，除依法得解除契約之情形外，恕不接受因個人因素取消、變更訂單或退款。',
  '易於腐敗、保存期限較短及客製化商品，依法不適用七日猶豫期。',
  '若商品有瑕疵、品項錯誤或其他依法應退款之情形，將依相關法規辦理。',
  '我已閱讀並同意上述須知。',
];
const missing = '請先閱讀並勾選同意訂單取消與退款須知';
const making = '訂單已進入製作程序，除依法得解除契約之情形外，恕不接受因個人因素取消、變更訂單或退款。如有特殊情況，請聯繫客服協助處理。';
const shipped = '訂單已出貨，如有任何問題，請聯繫客服協助處理。';
const statuses = { pending: '待付款', reported: '已匯款（待確認）', paid: '已付款', making: '製作中', shipped: '已出貨', done: '已完成', cancelled: '已取消' };
const methods = ['transfer', 'ecpay', 'linepay'];
const contact = { name: 'Fixture', phone: '0912345678', address: '台北市' };
const date = new Date(Date.now() + 18 * 86400e3).toISOString().slice(0, 10);
const item = { type: 'product', productId: 'meringue', qty: 1 };
const request = async (url, method = 'GET', body, user) => {
  const [rawPath, rawQueryString] = url.split('?');
  const r = await handler({ rawPath, rawQueryString, requestContext: { http: { method } },
    headers: { 'content-type': 'application/json', ...(user ? { 'x-dev-key': 'fixture', 'x-dev-user': user } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.statusCode, ...JSON.parse(r.body) };
};

test('terms settings persist plain text, enforce limits, and survive cached admin saves', async t => {
  let settings = { pk: 'SETTINGS', sk: 'main', homeSlides: { version: 2, slides: [] }, admins: [{ sub: 'owner' }] };
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input }) => {
    if (input.Key?.pk === 'SETTINGS') return { Item: structuredClone(settings) };
    if (input.Item?.pk === 'SETTINGS') settings = structuredClone(input.Item);
    if (input.ExpressionAttributeValues?.[':p'] === 'PRODUCT') return { Items: [] };
    return {};
  });
  const check = async (expected) => {
    for (const path of ['/catalog', '/admin/settings']) {
      const r = await request(path, 'GET', undefined, path.startsWith('/admin') ? 'owner' : undefined);
      assert.equal(r.status, 200, JSON.stringify(r));
      assert.deepEqual(r.settings.terms, expected);
    }
  };
  const save = async body => {
    const r = await request('/admin/settings', 'PUT', body, 'owner');
    assert.equal(r.status, 200, JSON.stringify(r));
    return r.settings.terms;
  };
  const empty = { title: '', body: '', agree: '' };
  await check(empty);
  const custom = { title: '<script>alert(1)</script>', body: '第一段\n\n第二段 <script>', agree: '同意 <script>' };
  assert.deepEqual(await save({ terms: { title: ' ' + custom.title + ' ', body: ' ' + custom.body.replaceAll('\n', '\r\n') + ' ', agree: custom.agree, ignored: true } }), custom);
  assert.deepEqual(settings.terms, custom);
  await check(custom);
  assert.deepEqual(await save({ notice: 'old admin' }), custom);
  await check(custom);
  const long = { title: 'a'.repeat(60), body: 'b'.repeat(2000), agree: 'c'.repeat(100) };
  assert.deepEqual(await save({ terms: Object.fromEntries(Object.entries(long).map(([k, v]) => [k, v + 'extra'])) }), long);
  assert.deepEqual(await save({ terms: { title: ' ', body: '\r\n ', agree: '\t' } }), empty);
  await check(empty);
});

test('all payment paths record only a literal true, using server time; legacy callers and public privacy', async t => {
  const settings = { pk: 'SETTINGS', sk: 'main', homeSlides: { version: 2, slides: [] }, testMode: false, pauseOrders: false,
    bank: { account: 'fixture' }, admins: [{ sub: 'owner' }] };
  const products = [{ id: 'meringue', active: true, category: 'meringue', name: '馬林糖', price: 300, photo: 'assets/favicon.png' },
    { id: 'topup', active: true, category: 'topup', name: '補差額', price: 1 }];
  const db = new Map();
  let seq = 0;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input: i }) => {
    if (i.Item) { db.set(i.Item.pk + '|' + i.Item.sk, structuredClone(i.Item)); return {}; }
    if (i.Key?.pk === 'COUNTER') return { Attributes: { n: ++seq } };
    if (i.Key?.pk === 'DATE' && i.UpdateExpression) return {};
    if (i.Key?.pk === 'SETTINGS') return { Item: structuredClone(settings) };
    if (i.Key) {
      const key = i.Key.pk + '|' + i.Key.sk, row = db.get(key);
      if (i.UpdateExpression) {
        for (const [, k, v] of i.UpdateExpression.matchAll(/(#f\d+) = (:v\d+)/g)) row[i.ExpressionAttributeNames[k]] = structuredClone(i.ExpressionAttributeValues[v]);
        if (i.ExpressionAttributeValues[':h']) row.history.push(...i.ExpressionAttributeValues[':h']);
        return { Attributes: structuredClone(row) };
      }
      return { Item: structuredClone(row) };
    }
    const p = i.ExpressionAttributeValues[':p'];
    if (p === 'PRODUCT') return { Items: products };
    return { Items: [...db.values()].filter(x => x.pk === p || x.gsi1pk === p).map(x => structuredClone(x)) };
  });
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(String(url), /^https:\/\/sandbox-api-pay\.line\.me\/v3\/payments\/request$/);
    return new Response(JSON.stringify({ returnCode: '0000', info: { transactionId: 'fixture', paymentUrl: { web: 'https://pay.example.test/' } } }));
  });
  const cases = [
    ...methods.map(payment => ({ payment, termsAgreed: true })),
    { payment: 'transfer', termsAgreed: true, items: [{ ...item, productId: 'topup', qty: 50 }], date: '', topupShip: 'paid' },
    ...methods.map(payment => ({ payment })), // cached pages, including card/LINE Pay
    { payment: 'transfer', termsAgreed: false }, { payment: 'transfer', termsAgreed: 'true' },
    { payment: 'transfer', termsAgreed: 1 },
  ];
  const created = [];
  for (const [i, body] of cases.entries()) {
    const user = [0, 4].includes(i) ? undefined : i === 1 ? 'owner' : 'buyer';
    const before = Date.now();
    const r = await request('/orders', 'POST', { items: [item], date, contact, termsAgreedAt: 'forged', ...body }, user);
    assert.equal(r.status, 200, JSON.stringify(r));
    assert.equal(r.next.type, { transfer: 'order', ecpay: 'form', linepay: 'redirect' }[body.payment]);
    const row = db.get('ORDER|' + r.orderNo);
    assert.equal(row.user?.sub, user);
    assert.equal(!!row.byShop, user === 'owner');
    if (body.termsAgreed === true) {
      assert.equal(row.termsAgreedAt, row.createdAt, 'server timestamp stored');
      assert.ok(Date.parse(row.termsAgreedAt) >= before && Date.parse(row.termsAgreedAt) <= Date.now());
    } else assert.equal(Object.hasOwn(row, 'termsAgreedAt'), false, 'no consent invented');
    assert.equal(Object.hasOwn(r, 'termsAgreedAt'), false);
    const publicView = await request('/orders/' + r.orderNo + '?t=' + r.token);
    assert.equal(publicView.status, 200);
    assert.equal(Object.hasOwn(publicView.order, 'termsAgreedAt'), false);
    created.push(row);
  }
  const me = await request('/me', 'GET', undefined, 'buyer');
  assert.equal(me.orders.length, cases.length - 3);
  assert.ok(me.orders.every(o => !Object.hasOwn(o, 'termsAgreedAt')));
  const list = await request('/admin/orders', 'GET', undefined, 'owner');
  assert.equal(list.status, 200);
  for (const row of created) assert.equal(list.orders.find(o => o.orderNo === row.orderNo).termsAgreedAt, row.termsAgreedAt);
  // Subsequent status and payment updates preserve the recorded evidence.
  const first = created[0], originalTimestamp = first.termsAgreedAt;
  for (const status of ['making', 'shipped', 'done', 'cancelled']) {
    const change = await request('/admin/orders/' + first.orderNo, 'PATCH', { status, ...(status === 'making' ? { markPaid: true } : {}) }, 'owner');
    assert.equal(change.status, 200, JSON.stringify(change));
    assert.equal(change.order.termsAgreedAt, originalTimestamp);
    assert.equal(change.order.status, status);
  }
});

const fn = (src, name) => {
  const match = src.match(new RegExp('^  (?:async )?function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}', 'm'));
  assert.ok(match, name);
  return match[0];
};
const load = (src, names, globals) => runInNewContext(names.map(name => fn(src, name)).join('\n') + '\n({' + names.join(',') + '})', globals);
const shared = { NTC: {} };
const appSource = read('js/app.js');
runInNewContext(appSource.match(/^  NTC\.esc = .*;$/m)[0] + '\n' +
  appSource.match(/^  NTC\.orderTerms = [\s\S]*?^  \}\);$/m)[0], shared);
const { esc, orderTerms } = shared.NTC;
const copies = {
  copyAttrs: (key, label) => 'data-edit="' + key + '" data-edit-label="' + label + '"',
  copyHtml: (_key, _label, text) => esc(text), inlineCopy: (_key, _label, text) => esc(text),
  copyParts: () => (parts, ...v) => parts.map((p, i) => p + (v[i] ?? '')).join(''),
  setCopy: (el, key, label, value) => { el.textContent = value; }, orderOffer: () => '', priceHtml: String,
  originalSubtotal: () => 300, orderShippingOfferHtml: () => '', fmtDate: String, chatUrl: text => 'https://line.example.test/?text=' + encodeURIComponent(text),
};
class Input {
  constructor(value = '') { this.value = value; this.attributes = {}; }
  setAttribute(k, v) { this.attributes[k] = v; }
  removeAttribute(k) { delete this.attributes[k]; }
  focus() { this.focused = true; }
  scrollIntoView() { this.scrolled = true; }
}
function checkout(method, needsDelivery, { valid = true, total = 300, reject = false } = {}) {
  const fields = Object.fromEntries(['f-name', 'f-phone', 'f-addr', 'f-note', 'arrival', 'order-note', 'terms-agreed', 'terms-agreed-error',
    'items-error', 'arrival-error', 'f-name-error', 'f-phone-error', 'f-addr-error', 'formErr', 'submit', 'items-heading', 'arrival summary',
    'checkout-form input[value="ecpay"]'].map(id => [id, new Input()]));
  fields['f-name'].value = contact.name; fields['f-phone'].value = contact.phone;
  fields['f-addr'].value = contact.address; fields['f-note'].value = 'draft';
  const calls = [], persisted = [], forwards = [];
  const pc = { valid, total, needsDelivery, lines: [{ it: item, name: '馬林糖', qty: 1, subtotal: total }] };
  const form = { contact: {}, payment: method, date };
  const loc = { href: 'https://shop.example.test/cart.html' };
  const gatewayForm = { appendChild: el => forwards.push(el), submit: () => forwards.push('submitted') };
  const next = method === 'ecpay' ? { type: 'form', action: 'https://pay.example.test/card', fields: { amount: total } }
    : method === 'linepay' ? { type: 'redirect', url: 'https://pay.example.test/line' }
      : { type: 'order', url: 'https://shop.example.test/order.html' };
  const globals = {
    $: selector => fields[selector.slice(1)], HTMLInputElement: Input, itemErrorKeys: new Map(),
    form, pc, sending: false, pays: method ? [[method]] : [], dates: { ok: d => d === date }, S: {},
    location: loc, money: String, localStorage: { getItem: () => null, setItem: (k, v) => persisted.push([k, JSON.parse(v)]) },
    document: { createElement: tag => tag === 'form' ? gatewayForm : {}, body: { appendChild: () => {} } },
    NTC: { ...copies, cardMinimumError: n => n < 30 ? 'minimum' : '', cart: { items: () => [item], clear: () => forwards.push('clear') },
      date: { set: () => {} }, loading: () => {}, track: () => {}, inLine: () => false,
      api: async (path, args) => { calls.push({ path, ...args }); if (reject) throw Error('offline'); return { orderNo: 'NT1', token: 't', total, next }; } },
  };
  const f = load(cart, ['keep', 'persist', 'clearError', 'fail', 'checkForm', 'chatOrder', 'submit'], globals);
  return { ...f, fields, form, calls, persisted, forwards, loc, pc, gatewayForm };
}

test('checkout has one source of terms, label, required unticked input and inline error above submit', () => {
  const expected = { title: terms[0], body: terms.slice(1, -1).join('\n\n'), agree: terms.at(-1) };
  for (const value of [undefined, {}, { title: ' ', body: '\n\n', agree: '\t' }]) {
    assert.deepEqual({ ...orderTerms(value) }, expected);
  }
  assert.deepEqual({ ...orderTerms({ body: '自訂' }) }, { ...expected, body: '自訂' });
  const block = cart.match(/<section[^>]*class="checkout-section checkout-terms"[\s\S]*?<\/section>/)?.[0];
  assert.ok(block, 'terms section');
  assert.ok(cart.indexOf(block) < cart.indexOf('<div class="checkout-dock">'));
  const input = block.match(/<input[^>]*id="terms-agreed"[^>]*>/)?.[0];
  assert.match(input || '', /type="checkbox"/);
  assert.match(input, /\brequired\b/);
  assert.doesNotMatch(input, /\bchecked\b/);
  assert.match(input, /aria-describedby="terms-agreed-error"/);
  assert.match(block, /<label[^>]*for="terms-agreed"/);
  assert.doesNotMatch(block, /data-edit=/);
  assert.match(cart, /\.checkout-terms label\s*\{[^}]*min-height:\s*44px/);
});

test('admin settings panel displays the terms safely, saves changes and resets via the existing save button', async () => {
  const tiers = [{ upTo: 99, fee: 100 }];
  const custom = { title: '<script> & "標題"', body: '第一段\n\n<script>', agree: '同意 "文字"' };
  const settings = {
    terms: custom, bank: {}, canele: { modes: [] }, closedWeekdays: [], blockedDates: [],
    shipping: { frozen: { tiers }, ambient: { tiers } }, cookie: { shipping: { tiers } }, payments: {},
  };
  const nodes = new Map(), saves = [], dirty = [];
  const $ = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', checkValidity: () => true, addEventListener: () => {} });
    return nodes.get(selector);
  };
  const app = { querySelectorAll: () => [] };
  const { renderSettings } = load(admin, ['renderSettings'], {
    $, app, settings, esc, URL, location: { href: 'https://shop.example.test/admin.html' },
    NTC_CONFIG: {}, NOTE_TOPICS: [], ready: {}, MutationObserver: class { observe() {} },
    setDirty: v => dirty.push(v), foldSettings: () => {}, renderShopBar: () => {}, uploadBanner: () => {},
    NTC: {
      orderTerms, orderNotes: (rows) => rows, frozenStyles: () => [], inlineCopy: copies.inlineCopy, shopNotes: () => [],
      mountLogoSettings: () => ({ pending: () => false }), mountHomeSlidesSettings: () => ({ value: () => undefined }),
      loading: () => {}, toast: () => {},
      api: async (path, args) => {
        if (path === '/catalog') return { settings };
        if (path === '/admin/requests') return { requests: [] };
        assert.equal(path, '/admin/settings'); assert.equal(args.method, 'PUT'); saves.push(args.body);
        return { settings: { ...settings, terms: args.body.terms } };
      },
    },
  });
  renderSettings();
  assert.match(app.innerHTML, /購物須知<\/h2>[\s\S]*訂單取消與退款須知<\/h2>/);
  assert.ok(app.innerHTML.includes('id="s-terms-title" maxlength="60" value="' + esc(custom.title) + '"'));
  assert.ok(app.innerHTML.includes('id="s-terms-body" maxlength="2000" rows="10">' + esc(custom.body) + '</textarea>'));
  assert.ok(app.innerHTML.includes('id="s-terms-agree" maxlength="100" value="' + esc(custom.agree) + '"'));
  assert.doesNotMatch(app.innerHTML, /<script>/);
  for (const [k, v] of Object.entries(custom)) $('#s-terms-' + k).value = v;
  await $('#s-save').onclick();
  assert.deepEqual({ ...saves[0].terms }, custom);
  $('#s-terms-title').value = ' ';
  await $('#s-save').onclick();
  assert.deepEqual({ ...saves[1].terms }, { ...custom, title: '' });
  $('#s-terms-reset').onclick();
  for (const [k, v] of Object.entries(orderTerms())) assert.equal($('#s-terms-' + k).value, v);
  assert.equal(dirty.at(-1), true);
  assert.equal(saves.length, 2, 'reset waits for settings save');
  await $('#s-save').onclick();
  assert.deepEqual({ ...saves[2].terms }, { title: '', body: '', agree: '' });
});

test('checkout render keeps draft fields and renders consent only for an active nonempty cart', () => {
  const controls = {};
  const app = { classList: { toggle: () => {} } };
  const form = { contact, payment: 'transfer', date, note: 'draft-note', noteOpen: true, dateOpen: true };
  const S = { canele: { modes: [] }, pauseOrders: false };
  let items = [item], pc = { valid: true, total: 300, subtotal: 300, originalSubtotal: 300, needsDelivery: true, shipping: { fee: 0, parts: [] }, lines: [{
    it: item, idx: 0, name: '馬林糖', qty: 1, price: 300,
  }] };
  const pays = [['transfer', '銀行轉帳', '匯款']];
  const checkoutForm = { addEventListener: (type, fn) => { controls[type] = fn; } };
  const globals = {
    app, form, S, pays, me: null, dateLabel: '希望到貨日期', dateText: () => date, dates: { ok: () => true },
    $: selector => ({ '#checkout-form': checkoutForm }[selector]), esc, money: String, orderMoney: String,
    cat: { byId: {} }, itemName: l => l.name, itemDetail: () => '', error: id => '<p id="' + id + '-error" hidden></p>',
    wireLines: () => {}, sending: false, clearError: () => {}, NTC: {
      ...copies, orderTerms, cart: { items: () => items }, priceCart: () => pc, cardMinimumError: () => '', calendar: () => {},
    },
  };
  const { render } = load(cart, ['render'], globals);
  for (const delivery of [true, false]) {
    pc.needsDelivery = delivery; render();
    assert.ok(app.innerHTML.includes('id="terms-agreed"'));
    for (const text of terms) assert.ok(app.innerHTML.includes(text), text);
    assert.match(app.innerHTML, /id="f-name"[^>]*value="Fixture"/);
    assert.match(app.innerHTML, /id="f-note"[^>]*>draft-note<\/textarea>/);
    assert.equal(app.innerHTML.includes('id="arrival"'), delivery);
    assert.match(app.innerHTML, /id="order-note"[^>]* open/);
    assert.doesNotMatch(app.innerHTML.match(/<input id="terms-agreed"[^>]*>/)[0], /\bchecked\b/);
    assert.equal(typeof checkoutForm.onsubmit, 'function');
  }
  const custom = { title: '<script> & "標題"', body: ' 第一段\n續行\n \n\n第二段 <script> & \n ', agree: '同意 <script> & "' };
  S.terms = custom; render();
  const block = app.innerHTML.match(/<section[^>]*class="checkout-section checkout-terms"[\s\S]*?<\/section>/)[0];
  assert.ok(block.includes('<h2 id="terms-heading">' + esc(custom.title) + '</h2>'));
  assert.ok(block.includes('<p>第一段\n續行</p><p>第二段 &lt;script&gt; &amp;</p>'));
  assert.ok(block.includes('<span>' + esc(custom.agree) + '</span>'));
  assert.doesNotMatch(block, /<script>|data-edit=/);
  S.terms = { title: ' ', body: ' ', agree: ' ' }; render();
  for (const text of terms) assert.ok(app.innerHTML.includes(text), text);
  pays.length = 0; render();
  assert.ok(app.innerHTML.includes('id="chatOrder"'));
  assert.ok(app.innerHTML.includes('id="terms-agreed"'));
  S.pauseOrders = true; render();
  assert.ok(app.innerHTML.includes('目前暫停線上接單'));
  assert.doesNotMatch(app.innerHTML, /id="terms-agreed"/);
  items = []; render();
  assert.ok(app.innerHTML.includes('購物車是空的'));
  assert.doesNotMatch(app.innerHTML, /id="terms-agreed"/);
});

test('actual checkout functions block all payment methods and the LINE quote without consent; drafts and validation still work', async () => {
  for (const method of [...methods, '']) for (const delivery of [true, false]) {
    const c = checkout(method, delivery);
    const go = () => method ? c.submit(c.pc) : c.chatOrder(c.pc, 0, c.pc.total);
    await go();
    assert.equal(c.calls.length, 0, method);
    assert.equal(c.loc.href, 'https://shop.example.test/cart.html');
    assert.equal(c.fields['terms-agreed-error'].textContent, missing);
    assert.equal(c.fields['terms-agreed-error'].hidden, false);
    assert.ok(c.fields['terms-agreed'].focused && c.fields['terms-agreed'].scrolled);
    assert.equal(c.form.note, 'draft');
    c.fields['terms-agreed'].checked = true; c.clearError('terms-agreed');
    await go();
    assert.equal(c.fields['terms-agreed-error'].hidden, true);
    if (method) {
      assert.equal(c.calls[0].path, '/orders');
      assert.equal(c.calls[0].body.termsAgreed, true);
      assert.equal(c.calls[0].body.payment, method);
      assert.equal(c.calls[0].body.note, 'draft');
      assert.equal(c.calls[0].body.date, delivery ? date : '');
      assert.equal(c.fields['terms-agreed'].checked, false, 'successful order clears consent');
      assert.ok(c.forwards.includes('clear'));
      if (method === 'ecpay') {
        assert.equal(c.gatewayForm.action, 'https://pay.example.test/card');
        assert.equal(c.gatewayForm.method, 'POST');
        assert.ok(c.forwards.includes('submitted'));
      } else if (method === 'linepay') assert.equal(c.loc.href, 'https://pay.example.test/line');
      else assert.equal(c.loc.href, 'order.html&new=1');
    } else assert.match(c.loc.href, /^https:\/\/line\.example\.test/);
    assert.deepEqual(c.persisted.find(([k]) => k === 'ntc-contact')[1], contact);
  }
  const c = checkout('ecpay', true, { total: 20 });
  c.fields['terms-agreed'].checked = true;
  assert.equal(c.checkForm(c.pc), false, 'card minimum still enforced');
  c.fields['f-name'].value = '';
  assert.equal(c.checkForm(c.pc), false, 'contact validation still enforced');
  assert.ok(c.fields['f-name'].focused);
  const failed = checkout('transfer', true, { reject: true });
  failed.fields['terms-agreed'].checked = true;
  await failed.submit(failed.pc);
  assert.equal(failed.fields['submit'].disabled, false);
  assert.equal(failed.fields['terms-agreed'].checked, true, 'failed request does not lose draft/consent');
});

test('public order page uses the correct status notice and existing contact link only when applicable', () => {
  for (const status of [...Object.keys(statuses), 'refunded']) for (const refunded of [false, true]) {
    const o = { orderNo: 'NT1', createdAt: date, status, statusLabel: statuses[status], payment: { status: refunded ? 'refunded' : 'paid', refunded: refunded ? 300 : 0 }, lines: [], contact };
    const app = { querySelectorAll: () => [] };
    load(order, ['render'], {
      o, q: new URLSearchParams(), pay: '', app, $: () => null, esc, money: String, NTC: copies,
      copyNoBtn: () => '', payBlock: () => '', wireCopy: () => {},
    }).render();
    assert.equal(app.innerHTML.includes(making), status === 'making' && !refunded);
    assert.equal(app.innerHTML.includes(shipped), status === 'shipped' && !refunded);
    if (['making', 'shipped'].includes(status) && !refunded) assert.match(app.innerHTML, /href="https:\/\/line\.example\.test\/\?text=[^"]+"[^>]*>聯絡客服/);
    assert.doesNotMatch(app.innerHTML, /termsAgreedAt/);
  }
});

test('admin detail, cancellation and card refund handlers: warn once, decline without writes, accept normally', async () => {
  for (const [status, label] of Object.entries(statuses)) for (const pending of [false, true]) {
    const termsAgreedAt = pending ? undefined : '2026-01-01T12:00:00.000Z';
    const o = { orderNo: 'NT1', status, statusLabel: label, total: 300, payment: { method: 'ecpay', status: 'paid' },
      lines: [], contact, createdAt: date, termsAgreedAt };
    const d = { refunded: 0, remaining: 300, available: true, warnings: [], records: [], refunds: [], canRefund: true,
      pending: pending ? { amount: 300, id: 'pending-id' } : null };
    const refundNodes = Object.fromEntries(['[data-reload]', '[data-refund]', '[data-error]', '[data-amount]'].map(k => [k, new Input()]));
    refundNodes['[data-amount]'].value = '300';
    const content = { hasChildNodes: () => false, querySelector: k => refundNodes[k] };
    const card = { open: true, querySelector: () => content };
    const choices = Object.keys(statuses).map(k => ({ dataset: { k }, classList: { toggle: () => {} }, setAttribute: () => {} }));
    const nodes = { '.card-block': card, '#o-msg': new Input(), '#o-note': new Input(), '#o-save': {}, '#o-copy': {} };
    const el = { isConnected: true, querySelector: k => nodes[k], querySelectorAll: k => k === '#o-status button' ? choices : [] };
    let html, accept = false;
    const calls = [], messages = [], errors = [];
    const globals = {
      esc, money: String, statuses, orders: [o], PAY: { ecpay: '信用卡' }, canDeleteReal: false,
      orderPill: x => x.statusLabel, statusKey: k => k, paymentLabel: () => '已付款', renderOrders: () => {},
      confirm: msg => { messages.push(msg); return accept; }, crypto: { randomUUID: () => 'new-id' },
      NTC: { ...copies, sheet: text => { html = text; return { el, close: () => {} }; },
        loading: () => {}, toast: msg => errors.push(msg), mkt: { reset: () => {} },
        api: async (path, args) => { calls.push({ path, ...args }); return args ? { order: o } : { detail: d, canRefund: true }; } },
    };
    const { openOrder } = load(admin, ['refundTermsWarning', 'wireCardDetails', 'openOrder'], globals);
    openOrder(o);
    assert.equal(html.includes('已同意退款須知'), !!termsAgreedAt);
    if (termsAgreedAt) assert.ok(html.includes(new Date(termsAgreedAt).toLocaleString('zh-TW', { hour12: false })));
    const protectedStatus = ['making', 'shipped', 'done'].includes(status);
    const checkPrompt = action => {
      assert.equal(messages.length, 1, 'exactly one dialog');
      assert.ok(messages[0].includes('NT1'));
      const warning = '這筆訂單已在' + label + '，依退款須知不接受因個人因素取消。確定仍要' + action + '嗎？（瑕疵、品項錯誤等情形仍應依法退款）';
      assert.equal(messages[0].includes(warning), protectedStatus);
      assert.equal((messages[0].match(/？/g) || []).length, 1, 'one question');
      if (action === '退款') assert.ok(messages[0].includes('300'));
      messages.length = 0;
    };
    if (status !== 'cancelled') {
      choices.find(x => x.dataset.k === 'cancelled').onclick();
      await nodes['#o-save'].onclick(); checkPrompt('取消'); assert.equal(calls.length, 0);
      accept = true; await nodes['#o-save'].onclick(); checkPrompt('取消');
      assert.equal(calls.length, 1); assert.equal(calls[0].method, 'PATCH'); assert.equal(calls[0].body.status, 'cancelled');
      calls.length = 0; accept = false;
    }
    card.ontoggle(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 1, 'card detail loaded');
    assert.match(content.innerHTML, /data-refund/);
    await refundNodes['[data-refund]'].onclick(); checkPrompt('退款'); assert.equal(calls.length, 1);
    accept = true; await refundNodes['[data-refund]'].onclick(); checkPrompt('退款');
    assert.equal(calls.length, 2); assert.equal(calls[1].path, '/admin/ecpay/NT1/refund');
    assert.equal(calls[1].method, 'POST'); assert.equal(calls[1].body.amount, 300);
    assert.equal(calls[1].body.id, pending ? 'pending-id' : 'new-id');
    assert.equal(refundNodes['[data-error]'].textContent, '正在核對綠界，請稍候…');
    assert.deepEqual(errors, status === 'cancelled' ? ['退款已完成'] : ['已儲存', '退款已完成']);
  }
});

test('the shop notes popup shows the same terms between custom and fraud, escaped', () => {
  const src = read('js/app.js');
  assert.match(src, /\['custom'[^\n]*\n[^\n]*\n\s*\['terms', [^\n]*asHtml \? NTC\.esc\(terms\.body\)[^\n]*\n\s*\['fraud'/);
});
