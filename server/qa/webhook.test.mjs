// Local test of the LINE webhook (auto-replies) and push notifications against the QA table, with LINE's API mocked.
//   TABLE=ntcookie-qa AWS_REGION=ap-northeast-1 node qa/webhook.test.mjs
import crypto from 'node:crypto';
process.env.LINE_MESSAGING_SECRET = 'qa-webhook-secret'; process.env.LINE_MESSAGING_TOKEN = 'qa-token';
process.env.DEV_KEY = 'qa-local'; process.env.OWNER_LINE_IDS = 'U' + 'b'.repeat(32); process.env.SITE_URL = 'https://brucewaynelin.github.io/ntcookie/';
if (!/-qa$/.test(process.env.TABLE || '')) { console.error('refusing: TABLE must be a -qa table'); process.exit(2); }
const sent = []; const realFetch = globalThis.fetch; let rejectFlex = false;
globalThis.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('https://api.line.me/v2/bot/message/')) { const body = JSON.parse(opts.body); sent.push({ kind: String(url).split('/').pop(), body });
    // 卡片（flex）：把卡片上所有的字和連結攤成一段文字放在 .text，下面的檢查照樣比對內容；.flex 標記這則是卡片
    const flat = (n, out = []) => { if (Array.isArray(n)) n.forEach((x) => flat(x, out)); else if (n && typeof n === 'object') { if (n.type === 'text' && n.text) out.push(n.text); if (n.uri) out.push(n.uri); Object.values(n).forEach((v) => typeof v === 'object' && flat(v, out)); } return out; };
    const fm = body.messages.find((x) => x.type === 'flex'); if (fm) { body.messages[0] = { ...fm, flex: true, text: [fm.altText, ...flat(fm.contents), ...body.messages.filter((x) => x.type === 'text').map((x) => x.text)].join('\n') }; }
    if (rejectFlex && body.messages[0].type === 'flex') return new Response('{"message":"bad flex"}', { status: 400 }); return new Response('{}', { status: 200 }); }
  return realFetch(url, opts);
};
const { handler } = await import('../index.mjs');
let pass = 0, fail = 0; const ok = (n, c, g) => { if (c) pass++; else { fail++; console.log('  ✗', n, JSON.stringify(g)?.slice(0, 300)); } };
const CAROL = 'U' + 'c'.repeat(32), DAN = 'U' + 'd'.repeat(32);
const api = (method, path, body, user) => handler({ requestContext: { http: { method, sourceIp: '127.0.0.9' } }, rawPath: path, rawQueryString: '', headers: { 'content-type': 'application/json', ...(user ? { 'x-dev-key': 'qa-local', 'x-dev-user': encodeURIComponent(user) } : {}) }, body: body ? JSON.stringify(body) : undefined }).then((r) => ({ status: r.statusCode, json: (() => { try { return JSON.parse(r.body); } catch { return r.body; } })() }));
const hook = (events, secret = 'qa-webhook-secret') => { const raw = JSON.stringify({ destination: 'x', events }); const sig = crypto.createHmac('sha256', secret).update(raw).digest('base64'); return handler({ requestContext: { http: { method: 'POST' } }, rawPath: '/line/webhook', headers: { 'x-line-signature': sig, 'content-type': 'application/json' }, body: raw }); };
const msg = (text, uid) => ({ type: 'message', replyToken: 'rt-' + Math.random(), source: { type: 'user', userId: uid }, message: { type: 'text', text } });
const ymd = (n) => { const d = new Date(Date.now() + 8 * 3600e3); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

await api('PUT', '/admin/settings', { pauseOrders: false, testMode: false, leadDays: 5, payments: { linepay: false, ecpay: false, transfer: true }, bank: { name: 'QA', code: '999', account: '111', holder: 'QA' } }, 'Uqa-admin|QA');
sent.length = 0;
const o = (await api('POST', '/orders', { items: [{ type: 'product', productId: 'meringue-butter', qty: 2 }], date: ymd(10), contact: { name: '卡蘿', phone: '0912345678', address: '台北市' }, note: '', payment: 'transfer' }, CAROL + '|Carol')).json;
ok('order placed by a LINE member', !!o.orderNo, o);
ok('new order → LINE push to the fixed admin (not to fake test IDs)', sent.some((m) => m.kind === 'push' && m.body.to === process.env.OWNER_LINE_IDS && m.body.messages[0].type === 'flex' && /新訂單/.test(m.body.messages[0].altText)) && sent.every((m) => /^U[0-9a-f]{32}$/.test(m.body.to)), sent.map((m) => m.body.to));
ok('new-order alert links straight to that order in the admin', sent.some((m) => m.kind === 'push' && JSON.stringify(m.body.messages[0].contents || {}).includes(`admin.html?order=${o.orderNo}`)), sent.map((m) => (m.body.messages[0].text || m.body.messages[0].altText || "").slice(-80)));
{ const fl = sent.find((m) => m.body.messages[0].type === 'flex').body.messages[0].contents; const js = JSON.stringify(fl);
  ok('flex card has order no, phone, total and items', js.includes(o.orderNo) && js.includes('0912345678') && js.includes('tel:0912345678') && /\$\d/.test(js) && js.includes('×2'), js.slice(0, 300)); }
rejectFlex = true; sent.length = 0;
const oT = (await api('POST', '/orders', { items: [{ type: 'product', productId: 'meringue-butter', qty: 1 }], date: ymd(10), contact: { name: '卡蘿', phone: '0912345678', address: '台北市' }, note: '', payment: 'transfer' }, CAROL + '|Carol')).json;
ok('LINE rejects the card → plain text still arrives', sent.some((m) => m.body.messages[0].type === 'text' && /新訂單/.test(m.body.messages[0].text) && m.body.messages[0].text.includes(oT.orderNo)), sent.map((m) => m.body.messages[0].type));
rejectFlex = false;

let r = await hook([msg('hi', CAROL)], 'wrong-secret'); ok('bad signature → 401, nothing sent', r.statusCode === 401, r.statusCode);
r = await hook([]); ok('LINE "Verify" (empty events) → 200', r.statusCode === 200, r.statusCode);
sent.length = 0; await hook([msg(`您好，我想詢問訂單 ${o.orderNo.toLowerCase()}`, CAROL)]);
const reply1 = sent.find((m) => m.kind === 'reply')?.body.messages[0].text || '';
ok('owner asks with the order number → full status reply (status, payment, date, total)', reply1.includes(o.orderNo) && /待付款/.test(reply1) && /請匯款 \$910/.test(reply1) && /合計\n\$910/.test(reply1) && !!sent.find((m) => m.kind === 'reply')?.body.messages[0].flex, reply1);
sent.length = 0; await hook([msg(o.orderNo, DAN)]);
const reply2 = sent.find((m) => m.kind === 'reply')?.body.messages[0].text || '';
ok('someone else asking about that number → status only, no amount/date/name', /待付款/.test(reply2) && !/\$930|卡蘿|台北/.test(reply2), reply2);
sent.length = 0; await hook([msg(o.orderNo, process.env.OWNER_LINE_IDS)]);
const ra = sent.find((m) => m.kind === 'reply')?.body.messages[0].text || '';
ok('an admin sending an order number gets full details + customer + admin link (not the customer page)', ra.includes(`admin.html?order=${o.orderNo}`) && /卡蘿/.test(ra) && !/orders\.html/.test(ra), ra);
sent.length = 0; await hook([msg('我的訂單進度？', CAROL)]);
const reply3 = sent.find((m) => m.kind === 'reply')?.body.messages[0].text || '';
ok('「訂單進度」 from the member → lists their recent orders', reply3.includes(o.orderNo) && /最近的訂單/.test(reply3), reply3);
sent.length = 0; await hook([msg('查詢訂單', DAN)]);
ok('「查詢訂單」 from someone with no orders → how-to message', /請直接傳「訂單編號」/.test(sent[0]?.body.messages[0].text || ''), sent);
sent.length = 0; await hook([msg('請問可麗露可以冷藏嗎', CAROL)]);
ok('ordinary chat messages get no auto-reply (the shop answers)', sent.length === 0, sent);
sent.length = 0; await hook([msg('NT000000999', CAROL)]);
ok('unknown order number → "找不到"', /找不到這筆訂單/.test(sent[0]?.body.messages[0].text || ''), sent);
sent.length = 0; await hook([{ type: 'follow', replyToken: 'x', source: { userId: CAROL } }, { type: 'message', replyToken: 'y', source: { userId: CAROL }, message: { type: 'sticker' } }]);
ok('follow / sticker events are ignored', sent.length === 0, sent);

sent.length = 0; await api('POST', `/orders/${o.orderNo}/transfer`, { t: o.token, last5: '13579' });
const trm = sent.find((m) => m.kind === 'push' && /回報已轉帳/.test(m.body.messages[0].altText || m.body.messages[0].text || ''))?.body.messages[0];
ok('transfer report is a card (flex)', trm?.type === 'flex', trm?.type);
const tr = trm ? (trm.text || JSON.stringify(trm.contents)) : '';
ok('customer reports transfer → admins get a LINE push with the customer name (+ LINE name), phone, amount, digits, order link', /卡蘿（LINE：Carol）/.test(tr) && /0912345678/.test(tr) && /\$910/.test(tr) && /13579/.test(tr) && tr.includes(`admin.html?order=${o.orderNo}`), tr);
sent.length = 0; await api('PATCH', `/admin/orders/${o.orderNo}`, { markPaid: true }, 'Uqa-admin|QA');
ok('shop confirms payment → customer gets 已付款 push', sent.some((m) => m.kind === 'push' && m.body.to === CAROL && /付款成功/.test(m.body.messages[0].text)), sent.map((m) => [m.body.to.slice(0, 5), m.body.messages[0].text || m.body.messages[0].altText]));
sent.length = 0; await api('PATCH', `/admin/orders/${o.orderNo}`, { status: 'shipped', adminMessage: '黑貓 1234-5678' }, 'Uqa-admin|QA');
ok('status → 已出貨 → customer gets a push', sent.some((m) => m.kind === 'push' && m.body.to === CAROL && /已出貨/.test(m.body.messages[0].text)), sent.map((m) => m.body.messages[0].text));
sent.length = 0; await hook([msg(o.orderNo, CAROL)]);
ok('after shipping, the auto-reply shows 已出貨 + the shop message', /已出貨/.test(sent[0]?.body.messages[0].text || '') && /黑貓 1234-5678/.test(sent[0]?.body.messages[0].text || ''), sent[0]?.body.messages[0].text);
const o2 = (await api('POST', '/orders', { items: [{ type: 'product', productId: 'meringue-butter', qty: 1 }], date: ymd(10), contact: { name: '卡蘿', phone: '0912345678', address: '台北市' }, note: '', payment: 'transfer' }, CAROL + '|Carol')).json;
sent.length = 0; await api('PATCH', `/admin/orders/${o2.orderNo}`, { status: 'cancelled', adminMessage: '那天檔期滿了' }, 'Uqa-admin|QA');
const cx = sent.find((m) => m.kind === 'push' && m.body.to === CAROL)?.body.messages[0].text || '';
ok('shop cancels → the LINE customer is told, with the reason and 請聯絡客服', /已由店家取消/.test(cx) && cx.includes(o2.orderNo) && /那天檔期滿了/.test(cx) && /聊天室留言/.test(cx), cx);
const guest = (await api('POST', '/orders', { items: [{ type: 'product', productId: 'meringue-butter', qty: 1 }], date: ymd(10), contact: { name: 'G', phone: '0912000000', address: 'x' }, note: '', payment: 'transfer' })).json;
sent.length = 0; await api('PATCH', `/admin/orders/${guest.orderNo}`, { status: 'cancelled' }, 'Uqa-admin|QA');
ok('guest order (no LINE account) → no customer push attempted', !sent.some((m) => m.body.to !== process.env.OWNER_LINE_IDS), sent.map((m) => m.body.to));
// ---- daily morning reminder: orders customers receive in two weeks (each order reminded exactly once)
const Q = (n, name) => api('POST', '/orders', { items: [{ type: 'product', productId: 'meringue-butter', qty: 1 }], date: ymd(n), contact: { name, phone: '0912345678', address: 'x' }, note: '', payment: 'transfer' }, 'Uqa-dg' + n + name + '|DG');
await api('PUT', '/admin/settings', { leadDays: 0 }, 'Uqa-admin|QA');
for (const x of (await api('GET', '/admin/orders', undefined, 'Uqa-admin|QA')).json.orders) await api('PATCH', `/admin/orders/${x.orderNo}`, { status: 'cancelled' }, 'Uqa-admin|QA');
const w1 = (await Q(14, '兩週客甲')).json, w2 = (await Q(14, '兩週客乙')).json, late = (await Q(9, '晚進客')).json, far = (await Q(15, '太遠客')).json;
const tst = (await api('POST', '/orders', { items: [{ type: 'product', productId: 'meringue-butter', qty: 1 }], date: ymd(14), contact: { name: '測試單', phone: '0912345678', address: 'x' }, payment: 'transfer' }, 'Uqa-admin|QA')).json;
await api('PATCH', `/admin/orders/${w1.orderNo}`, { markPaid: true }, 'Uqa-admin|QA');
sent.length = 0; let dr = await handler({ source: 'ntcookie.daily' });
const dg = sent.filter((m) => m.kind === 'push'); const dt = dg[0]?.body.messages[0].text || '';
ok('morning reminder: one message, only to the fixed admin', dg.length === 1 && dg[0].body.to === process.env.OWNER_LINE_IDS && dr.sent, [dg.length, dr]);
ok('daily reminder card: 兩週後 … 要收到包裹：2 件, both orders, paid/unpaid', /兩週後 .* 要收到包裹：2 件/.test(dt) && dt.includes(w1.orderNo) && dt.includes(w2.orderNo) && /已付款 ✓/.test(dt) && /還沒付款/.test(dt), dt);
ok('an order that came in too late for its 2-week mark is caught under 新進來 with its date', /新進來、兩週內就要收到：1 件/.test(dt) && dt.includes(late.orderNo) && /📅/.test(dt), dt);
ok('leaves out orders more than 2 weeks away and shop test orders', !dt.includes(far.orderNo) && !dt.includes(tst.orderNo), dt);
sent.length = 0; dr = await handler({ source: 'ntcookie.daily' });
ok('next morning: already-reminded orders are not repeated → nothing sent', !dr.sent && sent.length === 0, [dr, sent.length]);
const nw = (await Q(10, '隔天才下單')).json; sent.length = 0; dr = await handler({ source: 'ntcookie.daily' });
ok('an order placed after this morning\'s reminder is caught the following morning', dr.sent && (sent[0]?.body.messages[0].text || '').includes(nw.orderNo) && !(sent[0]?.body.messages[0].text || '').includes(w1.orderNo), sent[0]?.body.messages[0].text);
const saveReminder = (days) => api('PUT', '/admin/settings', { shippingReminderDays: days }, 'Uqa-admin|QA');
sent.length = 0;
const saved = await saveReminder(2);
ok('the shop can save a two-day reminder without sending a message', saved.json.settings?.shippingReminderDays === 2 && !sent.length, saved.status);
for (const invalid of [-1, 366, 1.5, null]) {
  const response = await saveReminder(invalid);
  ok('invalid reminder days are rejected', response.status === 400, invalid);
}
const savedSettings = (await api('GET', '/admin/settings', undefined, 'Uqa-admin|QA')).json.settings;
ok('the reminder is separate from checkout lead time and persists after reload', savedSettings.shippingReminderDays === 2 && savedSettings.leadDays === 0, savedSettings.shippingReminderDays);
const due = (await Q(2, '兩天後到貨')).json, sooner = (await Q(1, '明天到貨')).json, later = (await Q(3, '三天後到貨')).json;
sent.length = 0; rejectFlex = true;
dr = await handler({ source: 'ntcookie.daily' }); rejectFlex = false;
const reminders = sent.map(m => m.body.messages[0]);
ok('both card and fallback text use the saved two-day window', dr.orders === 2 && reminders.length === 2 && reminders.every(m =>
  /2 天後/.test(m.text) && /2 天內/.test(m.text) && m.text.includes(due.orderNo) && m.text.includes(sooner.orderNo) && !m.text.includes(later.orderNo)), dr);
await saveReminder(0);
const today = (await Q(0, '當天到貨')).json;
sent.length = 0; dr = await handler({ source: 'ntcookie.daily' });
ok('zero days reminds on the delivery date', dr.orders === 1 && /今天/.test(sent[0]?.body.messages[0].text) && sent[0].body.messages[0].text.includes(today.orderNo), dr);
await api('PUT', '/admin/settings', { leadDays: 5, shippingReminderDays: 14 }, 'Uqa-admin|QA');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
