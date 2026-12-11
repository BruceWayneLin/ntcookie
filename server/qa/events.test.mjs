// 節慶活動：主題、橫幅、期間內打折（12-06）。只在 QA 資料表跑，跑完把活動清單還原。
//   TABLE=ntcookie-qa AWS_REGION=ap-northeast-1 node qa/events.test.mjs
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const TableName = process.env.TABLE;
if (!TableName?.endsWith('-qa')) throw Error('Use a QA table');
Object.assign(process.env, { DEV_KEY: 'qa-local' });
const { handler } = await import('../index.mjs');
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ADMIN = 'Uqa-admin|QA';
let pass = 0, fail = 0;
const int0 = (v) => Number.isInteger(+v) ? +v : 0;
const ok = (name, cond, got) => { if (cond) pass++; else { fail++; console.log('  ✗', name, JSON.stringify(got)?.slice(0, 300)); } };
const api = (method, path, body, user) => handler({ requestContext: { http: { method, sourceIp: '127.0.0.8' } }, rawPath: path.split('?')[0], rawQueryString: path.split('?')[1] || '', headers: { 'content-type': 'application/json', ...(user ? { 'x-dev-key': 'qa-local', 'x-dev-user': encodeURIComponent(user) } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then((r) => ({ status: r.statusCode, json: (() => { try { return JSON.parse(r.body); } catch { return r.body; } })() }));
const ymd = (n) => { const d = new Date(Date.now() + 8 * 3600e3); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const before = (await db.send(new GetCommand({ TableName, Key: { pk: 'SETTINGS', sk: 'main' } }))).Item;
const saved = before?.events;
const savedHome = before?.homeSlides;
try {
  await api('PUT', '/admin/settings', { pauseOrders: false, testMode: false, payments: { linepay: false, ecpay: false, transfer: true }, bank: { name: 'QA', code: '999', account: '111', holder: 'QA' } }, ADMIN);
  await api('PUT', '/admin/events', { events: [] }, ADMIN); // start with no events (restored at the end)
  let c = await api('GET', '/catalog');
  const prods = c.json.products; const mer = prods.find((p) => p.category === 'meringue' && !p.soldOut); const can = prods.find((p) => p.category === 'canele' && !p.soldOut);
  ok('QA catalog has a meringue and a canelé to test with', mer && can, prods.map((p) => p.id));
  const base = { mer: mer.price, can: can.price, assorted: c.json.settings.canele.assortedPrice };
  ok('no event → event null, no listPrice', c.json.settings.event === null && !prods.some((p) => p.listPrice), c.json.settings.event);

  // validation
  let r = await api('PUT', '/admin/events', { events: [{ id: 'x', name: '壞', enabled: true, start: ymd(3), end: ymd(1), pct: 90 }] }, ADMIN);
  ok('end before start → 400', r.status === 400 && /結束日/.test(r.json.error), r);
  r = await api('PUT', '/admin/events', { events: [{ id: 'x', name: '壞', enabled: true, start: '', end: ymd(1), pct: 90 }] }, ADMIN);
  ok('missing dates → 400', r.status === 400 && /活動期間/.test(r.json.error), r);
  r = await api('PUT', '/admin/events', { events: [{ id: 'x', name: '壞', enabled: true, start: ymd(0), end: ymd(1), pct: 90, scope: 'some' }] }, ADMIN);
  ok('some-scope with nothing picked → 400', r.status === 400 && /分類或商品/.test(r.json.error), r);
  r = await api('PUT', '/admin/events', { events: [] });
  ok('customers cannot save events', r.status === 401 || r.status === 403, r.status);

  // whole-shop 9 折, active today, with a banner; a later overlapping one must lose
  r = await api('PUT', '/admin/events', { events: [
    { id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(-1), end: ymd(0), pct: 90, scope: 'all', note: '聖誕快樂', banners: { canele: 'assets/banner.webp' } },
    { id: 'val', name: '情人節', theme: 'valentine', enabled: true, start: ymd(0), end: ymd(5), pct: 50 },
  ] }, ADMIN);
  ok('save → active is the first matching event', r.status === 200 && r.json.active === 'xmas', r.json?.active ?? r);
  c = await api('GET', '/catalog');
  const ev = c.json.settings.event; const m2 = c.json.products.find((p) => p.id === mer.id);
  ok('catalog event: christmas theme + note + pct', ev?.theme === 'christmas' && ev.note === '聖誕快樂' && ev.pct === 90, ev);
  ok('product shows 9 折 price + listPrice', m2.listPrice === base.mer && m2.price === Math.round(base.mer * 0.9), m2);
  ok('assorted canelé discounted too', c.json.settings.canele.assortedPrice === Math.round(base.assorted * 0.9) && c.json.settings.canele.assortedListPrice === base.assorted, c.json.settings.canele);
  ok('event banner overrides the shop banner', c.json.settings.banners.canele === 'assets/banner.webp', c.json.settings.banners);
  const top = c.json.products.find((p) => p.category === 'topup');
  ok('top-up never discounted', !top || (top.price === 1 && !top.listPrice), top);

  const contact = { name: 'QA', phone: '0912345678', address: '台北市' };
  r = await api('POST', '/orders', { items: [{ type: 'product', productId: mer.id, qty: 2 }], date: ymd(12), contact, payment: 'transfer' });
  const o = (await api('GET', `/orders/${r.json.orderNo}?t=${r.json.token}`)).json.order;
  const line = (o.lines || [])[0];
  ok('order line charged event price, remembers list price', r.status === 200 && line?.price === Math.round(base.mer * 0.9) && line.listPrice === base.mer && line.subtotal === line.price * 2 && o.event?.id === 'xmas' && o.event.pct === 90, o);

  // scope = some: only canelé
  r = await api('PUT', '/admin/events', { events: [{ id: 'mom', name: '母親節', theme: 'mothers-day', enabled: true, start: ymd(0), end: ymd(0), pct: 85, scope: 'some', cats: ['canele'] }] }, ADMIN);
  c = await api('GET', '/catalog');
  ok('some-scope: canelé 85 折, meringue full price', c.json.products.find((p) => p.id === can.id).price === Math.round(base.can * 0.85) && c.json.products.find((p) => p.id === mer.id).price === base.mer && !c.json.products.find((p) => p.id === mer.id).listPrice, c.json.products.map((p) => [p.id, p.price, p.listPrice]));

  // fixed event price on one product (850 → 780 style) + poster; others untouched
  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(1), pct: 0, scope: 'some', prices: { [can.id]: base.can - 70 }, poster: 'assets/banner.webp' }] }, ADMIN);
  c = await api('GET', '/catalog');
  const cf = c.json.products.find((p) => p.id === can.id);
  ok('fixed event price wins, list price kept, others full price', r.status === 200 && cf.price === base.can - 70 && cf.listPrice === base.can && c.json.products.find((p) => p.id === mer.id).price === base.mer && c.json.settings.canele.assortedPrice === base.assorted, [r.json?.error, cf]);
  ok('poster exposed on the event', c.json.settings.event?.poster === 'assets/banner.webp', c.json.settings.event);
  r = await api('POST', '/orders', { items: [{ type: 'product', productId: can.id, qty: 1 }], date: ymd(12), contact, payment: 'transfer' });
  const of = (await api('GET', `/orders/${r.json.orderNo}?t=${r.json.token}`)).json.order;
  ok('order charges the fixed event price', of?.lines[0].price === base.can - 70 && of.lines[0].listPrice === base.can && of.event?.id === 'xmas', of);
  r = await api('PUT', '/admin/events', { events: [{ id: 'z', name: '空', enabled: true, start: ymd(0), end: ymd(0), pct: 0, scope: 'some' }] }, ADMIN);
  ok('some-scope with no 折數 and no 活動價 → 400', r.status === 400, r);

  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', enabled: true, start: ymd(0), end: ymd(1), scope: 'some', prices: { [can.id]: base.can } }] }, ADMIN);
  ok('fixed price not below list price → 400', r.status === 400 && /要比原價/.test(r.json.error), r);
  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', enabled: true, start: ymd(0), end: ymd(1), scope: 'some', prices: { 'no-such-product': 5 } }] }, ADMIN);
  ok('fixed price for a missing product → 400', r.status === 400 && /不存在/.test(r.json.error), r);

  // the owner's 338 KB poster uploads whole (split across items) and comes back byte-identical
  const fs = await import('node:fs');
  const raw = fs.readFileSync(new URL('../../assets/events/xmas-2026-canele.jpg', import.meta.url));
  r = await api('POST', '/admin/images', { dataUrl: 'data:image/jpeg;base64,' + raw.toString('base64') }, ADMIN);
  const imgId = r.json?.url?.split('/img/')[1];
  const back = imgId && await handler({ requestContext: { http: { method: 'GET', sourceIp: '127.0.0.8' } }, rawPath: '/img/' + imgId, rawQueryString: '', headers: {} });
  ok('big poster upload round-trips byte-identical', r.status === 200 && back?.statusCode === 200 && Buffer.from(back.body, 'base64').equals(raw), [r.status, r.json?.error, back?.statusCode]);
  if (imgId) { await db.send(new (await import('@aws-sdk/lib-dynamodb')).DeleteCommand({ TableName, Key: { pk: 'IMG', sk: imgId } })); for (let i = 1; i < 3; i++) await db.send(new (await import('@aws-sdk/lib-dynamodb')).DeleteCommand({ TableName, Key: { pk: 'IMG', sk: `${imgId}#${i}` } })); }
  // theme-only event: theme on, nothing discounted
  r = await api('PUT', '/admin/events', { events: [{ id: 'val', name: '情人節', theme: 'valentine', enabled: true, start: ymd(0), end: ymd(0), pct: 0 }] }, ADMIN);
  c = await api('GET', '/catalog');
  ok('theme-only event: theme on, no listPrice anywhere', c.json.settings.event?.theme === 'valentine' && !c.json.products.some((p) => p.listPrice != null || p.cardListPrice != null) && c.json.settings.canele.assortedListPrice == null, c.json.settings.event);

  // design: decorations, posters, spots, accent; bad values dropped; legacy poster becomes posters[0]
  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(0), pct: 0, poster: 'assets/banner.webp',
    design: { decorations: ['tree', 'snow', 'evil', 'tree'], intensity: 'light', ribbon: false, ribbonText: '聖誕快樂', posterSpots: ['page', 'nowhere'], accent: '#B3262A',
      posters: [{ image: 'assets/banner.webp', title: '六入', link: 'category.html?c=xmas' }, { image: 'javascript:alert(1)' }, { image: 'assets/banner.png', link: 'https://evil.example/x.html' }] } }] }, ADMIN);
  c = await api('GET', '/catalog'); const dz = c.json.settings.event?.design;
  ok('design cleaned and exposed', r.status === 200 && JSON.stringify(dz) === JSON.stringify({ decorations: ['tree', 'snow'], intensity: 'light', ribbon: false, ribbonText: '聖誕快樂',
    posters: [{ image: 'assets/banner.webp', title: '六入', link: 'category.html?c=xmas' }, { image: 'assets/banner.png', title: '', link: '' }], posterSpots: ['page'], accent: '#b3262a' }), dz);
  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(0), poster: 'assets/banner.webp' }] }, ADMIN);
  c = await api('GET', '/catalog'); const dl = c.json.settings.event?.design;
  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(0), design: { decorations: [] } }] }, ADMIN);
  c = await api('GET', '/catalog');
  ok('owner unticking every decoration stays empty', c.json.settings.event?.design.decorations.length === 0, c.json.settings.event?.design);
  r = await api('PUT', '/admin/events', { events: [{ id: 'xmas', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(0), poster: 'assets/banner.webp' }] }, ADMIN);
  c = await api('GET', '/catalog');
  ok('legacy poster → posters[0], default spots page+category, ribbon on, christmas default decorations', dl?.decorations.join() === 'tree,snow,lights,garland' && dl?.posters[0]?.image === 'assets/banner.webp' && dl.posterSpots.join() === 'page,category' && dl.ribbon === true && c.json.settings.event.poster === 'assets/banner.webp', dl);

  // 滿 N 盒免運（同一張訂單＝同一個地址）：只算活動商品的盒數
  r = await api('PUT', '/admin/events', { events: [{ id: 'xm', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(3), pct: 0, scope: 'some', productIds: [can.id], prices: { [can.id]: Math.max(1, can.listPrice || can.price) - 1 }, freeShipQty: 6 }] }, ADMIN);
  ok('freeShipQty saved and public', r.status === 200 && (await api('GET', '/catalog')).json.settings.event?.freeShipQty === 6, r.json);
  const shipOrder = async (items) => { const x = await api('POST', '/orders', { items, date: ymd(12), contact, payment: 'transfer' }); return x.status === 200 ? (await api('GET', `/orders/${x.json.orderNo}?t=${x.json.token}`)).json.order : x.json; };
  let so = await shipOrder([{ type: 'product', productId: can.id, qty: 5 }]);
  ok('5 event boxes → normal shipping', so.shipping?.fee > 0 && !so.shipping.eventFree, so.shipping);
  so = await shipOrder([{ type: 'product', productId: can.id, qty: 6 }, { type: 'product', productId: mer.id, qty: 1 }]);
  ok('6 event boxes + meringue → frozen parcel free, meringue still pays', so.shipping.eventFree?.qty === 6 && so.shipping.parts.find((p) => p.kind === 'frozen')?.fee === 0 && so.shipping.parts.find((p) => p.kind !== 'frozen')?.fee > 0 && so.shipping.fee === so.shipping.parts.find((p) => p.kind !== 'frozen').fee, so.shipping);
  so = await shipOrder([{ type: 'product', productId: can.id, qty: 5 }, { type: 'product', productId: mer.id, qty: 3 }]);
  ok('non-event items do not count toward the 6', so.shipping?.fee > 0 && !so.shipping.eventFree, so.shipping);
  r = await api('PUT', '/admin/events', { events: [{ id: 'xm', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(3), pct: 0, scope: 'some', productIds: [can.id], prices: { [can.id]: Math.max(1, can.listPrice || can.price) - 1 }, freeShipQty: 0 }] }, ADMIN);
  ok('freeShipQty 0 saved', r.status === 200, r.json);
  so = await shipOrder([{ type: 'product', productId: can.id, qty: 6 }]);
  r = await api('PUT', '/admin/events', { events: [{ id: 'xm', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(3), pct: 0, scope: 'some', productIds: [can.id], freeShipQty: 6 }] }, ADMIN);
  ok('free-shipping-only event (no discount) can be saved', r.status === 200, r.json);
  r = await api('PUT', '/admin/events', { events: [{ id: 'xm', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(3), pct: 0, scope: 'some', freeShipQty: 6 }] }, ADMIN);
  ok('free shipping with scope some and nothing picked → 400', r.status === 400 && /免運/.test(r.json.error), r.json);
  ok('freeShipQty 0 → no free shipping', so.shipping?.fee > 0 && !so.shipping.eventFree, so.shipping);

  // 平常的「滿 N 盒免運」（任何盒裝商品）；活動有自己的設定時以活動為準
  const { settings: before } = (await api('GET', '/admin/settings', null, ADMIN)).json;
  try {
    r = await api('PUT', '/admin/settings', { freeShipBoxes: 4 }, ADMIN);
    ok('freeShipBoxes saved', r.status === 200, r.json);
    await api('PUT', '/admin/settings', { freeShipBoxes: 0, shopNotes: before?.shopNotes || {} }, ADMIN);
    ok('an admin page opened before this release does not switch it off', (await api('GET', '/catalog')).json.settings.freeShipBoxes === 4);
    await api('PUT', '/admin/settings', { freeShipBoxes: 0, freeShipSkip: [], shopNotes: before?.shopNotes || {} }, ADMIN);
    ok('the current admin page can switch it off', (await api('GET', '/catalog')).json.settings.freeShipBoxes === 0);
    await api('PUT', '/admin/settings', { freeShipBoxes: 4 }, ADMIN);
    await api('PUT', '/admin/events', { events: [] }, ADMIN);
    so = await shipOrder([{ type: 'product', productId: can.id, qty: 3 }]);
    ok('all-year: 3 boxes < 4 → normal shipping', so.shipping?.fee > 0 && !so.shipping.boxFree, so.shipping);
    so = await shipOrder([{ type: 'product', productId: can.id, qty: 4 }, { type: 'product', productId: mer.id, qty: 1 }]);
    ok('all-year: 4 boxes + meringue → frozen free, meringue pays', so.shipping.boxFree?.qty === 4 && so.shipping.parts.find((p) => p.kind === 'frozen')?.fee === 0 && so.shipping.parts.find((p) => p.kind !== 'frozen')?.fee > 0, so.shipping);
    so = await shipOrder([{ type: 'product', productId: can.id, qty: 4 }]);
    ok('all-year: 4 boxes alone → shipping 0', so.shipping?.fee === 0 && so.total === so.subtotal, so.shipping);
    await api('PUT', '/admin/events', { events: [{ id: 'xm', name: '聖誕節', theme: 'christmas', enabled: true, start: ymd(0), end: ymd(3), pct: 0, scope: 'some', productIds: [can.id], freeShipQty: 6 }] }, ADMIN);
    so = await shipOrder([{ type: 'product', productId: can.id, qty: 4 }]);
    ok('event with its own rule wins: 4 boxes not free during a 6-box event', so.shipping?.fee > 0 && !so.shipping.boxFree && !so.shipping.eventFree, so.shipping);
    const other = (await api('GET', '/catalog')).json.products.find((p) => p.category === 'canele' && p.id !== can.id && p.active && !p.soldOut);
    so = await shipOrder([{ type: 'product', productId: other.id, qty: 4 }]);
    ok('other canelé styles get the everyday rule during a 6-box event', so.shipping?.fee === 0 && so.shipping.boxFree?.qty === 4, so.shipping);
    so = await shipOrder([{ type: 'product', productId: other.id, qty: 3 }, { type: 'product', productId: can.id, qty: 3 }]);
    ok('event boxes do not top up the everyday rule', so.shipping?.fee > 0 && !so.shipping.boxFree, so.shipping);
    await api('PUT', '/admin/settings', { freeShipSkip: ['canele'] }, ADMIN);
    so = await shipOrder([{ type: 'product', productId: other.id, qty: 4 }]);
    ok('a style the owner unticked does not count', so.shipping?.fee > 0 && !so.shipping.boxFree, so.shipping);
  } finally { await api('PUT', '/admin/settings', { freeShipBoxes: int0(before?.freeShipBoxes), freeShipSkip: before?.freeShipSkip || [] }, ADMIN); }

  // off or out of range → nothing
  r = await api('PUT', '/admin/events', { events: [{ id: 'mom', name: '母親節', theme: 'mothers-day', enabled: false, start: ymd(0), end: ymd(0), pct: 85 }, { id: 'later', name: '父親節', theme: 'fathers-day', enabled: true, start: ymd(2), end: ymd(4), pct: 80 }] }, ADMIN);
  c = await api('GET', '/catalog');
  ok('disabled / future events → no theme, full prices', r.json.active === null && c.json.settings.event === null && c.json.products.find((p) => p.id === mer.id).price === base.mer, [r.json.active, c.json.settings.event]);
  r = await api('POST', '/orders', { items: [{ type: 'product', productId: mer.id, qty: 1 }], date: ymd(12), contact, payment: 'transfer' });
  const o2 = (await api('GET', `/orders/${r.json.orderNo}?t=${r.json.token}`)).json.order;
  ok('order outside event: full price, no event', o2.subtotal === base.mer && !o2.lines[0].listPrice && !o2.event, o2);
} finally {
  // Event deletion also removes its carousel bindings. Restore both fields,
  // including absence on a pre-migration settings record.
  const fields = [['events', ':e', saved], ['homeSlides', ':h', savedHome]];
  const sets = fields.filter(([, , value]) => value !== undefined);
  const removes = fields.filter(([, , value]) => value === undefined);
  const expression = [sets.length ? 'SET ' + sets.map(([field, key]) => field + ' = ' + key).join(', ') : '',
    removes.length ? 'REMOVE ' + removes.map(([field]) => field).join(', ') : ''].filter(Boolean).join(' ');
  await db.send(new UpdateCommand({ TableName, Key: { pk: 'SETTINGS', sk: 'main' }, UpdateExpression: expression,
    ...(sets.length ? { ExpressionAttributeValues: Object.fromEntries(sets.map(([, key, value]) => [key, value])) } : {}) }));
}
console.log(`\nevents: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
