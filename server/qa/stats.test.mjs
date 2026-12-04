// 行銷報表（11-30）：瀏覽紀錄 /t 與 /admin/stats。只跑 QA。
//   node qa/stats.test.mjs <apiUrl> <devKey>
const [API, DEVKEY] = process.argv.slice(2);
if (!/-qa|localhost|wvlfrj/.test(API) && !process.env.FORCE) { console.error('refusing: not a QA api'); process.exit(2); }
let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) pass++; else { fail++; console.log('  ✗', name, got !== undefined ? JSON.stringify(got).slice(0, 300) : ''); } };
const t = (body, ua = 'Mozilla/5.0 (iPhone) Safari') => fetch(API + '/t', { method: 'POST', headers: { 'content-type': 'text/plain', 'user-agent': ua }, body: JSON.stringify(body) });
const stats = async (q = '', user = 'Uqa-admin|QA店長') => { const r = await fetch(API + '/admin/stats' + q, { headers: user ? { 'x-dev-key': DEVKEY, 'x-dev-user': encodeURIComponent(user) } : {} }); return { status: r.status, json: await r.json().catch(() => null) }; };
const id = () => 'qa' + Math.random().toString(36).slice(2, 12).padEnd(10, 'x');

const before = (await stats()).json;
ok('stats 200 for admin', before && before.funnel?.length === 5, before);
const sid = id(), vid = id();
for (const page of ['index', 'shop', 'cookies']) ok(`track ${page} → 204`, (await t({ sid, vid, nv: true, src: 'ig', page })).status === 204);
ok('track cart event → 204', (await t({ sid, vid, ev: 'cart' })).status === 204);
ok('bad sid ignored', (await t({ sid: 'no!', page: 'index' })).status === 204);
ok('unknown page ignored', (await t({ sid: id(), page: 'evil' })).status === 204);
const lone = id(); await t({ sid: lone, ev: 'cart' }); // an event with no page view is not a visit
const after = (await stats()).json;
ok('one more visit', after.traffic.visits === before.traffic.visits + 1, [before.traffic.visits, after.traffic.visits]);
ok('one more pageview ×3', after.traffic.pageviews === before.traffic.pageviews + 3);
ok('funnel: product +1, cart +1', after.funnel[1].n === before.funnel[1].n + 1 && after.funnel[2].n === before.funnel[2].n + 1, after.funnel);
ok('ig source counted', (after.traffic.sources.ig || 0) === (before.traffic.sources.ig || 0) + 1);
const ex = (s, p) => (s.pages.find((x) => x.id === p) || { exits: 0 }).exits;
ok('exit on cookies', ex(after, 'cookies') === ex(before, 'cookies') + 1);
ok('sales numbers present', typeof after.sales.paidAmount === 'number' && Array.isArray(after.rank.products));
const ao = await fetch(API + '/admin/orders', { headers: { 'x-dev-key': DEVKEY, 'x-dev-user': encodeURIComponent('Uqa-admin|QA店長') } }).then((r) => r.json());
const twm = (iso) => new Date(Date.parse(iso) + 8 * 3600e3).toISOString().slice(0, 7);
const mine = ao.orders.filter((o) => twm(o.createdAt) === after.month);
ok('sales = this month\'s customer orders only (no 店家測試單)', after.sales.orders === mine.filter((o) => !o.byShop).length, [after.sales.orders, mine.length, mine.filter((o) => o.byShop).length]);
ok('paid amount matches', after.sales.paidAmount === mine.filter((o) => !o.byShop && o.status !== 'cancelled' && o.payment?.status === 'paid').reduce((a, o) => a + o.total - (o.payment.refunded || 0), 0));
ok('null body → 204', (await fetch(API + '/t', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'null' })).status === 204);
const s2 = id(); await t({ sid: s2, page: 'cart' }); await t({ sid: s2, ev: 'order' });
const after2 = (await stats()).json;
ok('order event counted in funnel', after2.funnel[4].n === after.funnel[4].n + 1, after2.funnel);
ok('conversion uses funnel', Math.abs(after2.conversion - after2.funnel[4].n / after2.traffic.visits) < 1e-9);
ok('daily visits add up to the headline', after2.daily.reduce((a, d) => a + d.visits, 0) === after2.traffic.visits);
ok('stats without login → 401', (await stats('', null)).status === 401);
ok('stats as non-admin → 403', (await stats('', 'Uqa-bob|Bob')).status === 403);
ok('future month falls back to this month', (await stats('?month=2099-01')).json.month === after.month);
const prev = (await stats('?month=2026-10')).json; ok('earlier month', prev.month === '2026-10' && prev.traffic.visits === 0, prev.month);
// v2：搜尋、活動、系列、熱度、同期比較
const v1 = (await stats()).json; const n1 = (q) => v1.searches.find((x) => x.q === q)?.n || 0;
const s3 = id(); await t({ sid: s3, vid: id(), nv: true, src: 'fb', camp: 'qa-xmas', page: 'shop' });
await t({ sid: s3, ev: 'search', q: 'qa獨角獸', n: 0 }); await t({ sid: s3, ev: 'search', q: 'qa獨角獸', n: 0 }); await t({ sid: s3, ev: 'search', q: 'qa可麗露', n: 3 });
ok('view without item ignored', (await t({ sid: s3, ev: 'view' })).status === 204);
await t({ sid: s3, ev: 'view', item: 's:qa-series' }); await t({ sid: s3, ev: 'cart', item: 'meringue-butter' });
const v2 = (await stats()).json;
const sq = (q) => v2.searches.find((x) => x.q === q);
ok('search counted once per visit', sq('qa獨角獸')?.n === n1('qa獨角獸') + 1 && sq('qa獨角獸').found === 0, v2.searches);
ok('search with results', sq('qa可麗露')?.found === 3);
ok('campaign row', v2.campaigns.some((c) => c.id === 'qa-xmas' && c.visits >= 1 && c.cart >= 1), v2.campaigns);
ok('fb source row with cart', v2.sources.some((x) => x.id === 'fb' && x.cart >= 1));
ok('heatmap sums to visits', v2.heat.flat().reduce((a, b) => a + b, 0) === v2.traffic.visits);
ok('same-period comparison present', v2.lastSame && typeof v2.lastSame.sales.paidAmount === 'number' && v2.lastSame.days >= 1, v2.lastSame);
ok('customers block', typeof v2.customers.buyers === 'number' && v2.customers.returning <= v2.customers.buyers);
ok('kinds/pay breakdown', v2.rank.kinds && v2.rank.pay);
ok('bad search too long trimmed', (await t({ sid: s3, ev: 'search', q: 'x'.repeat(200), n: 1 })).status === 204);
// 下單不受每次 80 筆的上限影響；電話／訂單編號的搜尋不記
const s4 = id(); for (let i = 0; i < 85; i++) await t({ sid: s4, page: i % 2 ? 'cookies' : 'shop' });
const before4 = (await stats()).json.funnel[4].n; await t({ sid: s4, ev: 'order' });
ok('order counted after session cap', (await stats()).json.funnel[4].n === before4 + 1);
await t({ sid: s4, ev: 'search', q: '0912 345 678', n: 0 }); await t({ sid: s4, ev: 'search', q: 'NT261130001', n: 0 });
const v5 = (await stats()).json; ok('phone / order-number searches not stored', !v5.searches.some((x) => /0912|NT2611/.test(x.q)), v5.searches);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
