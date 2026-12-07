// 2026 聖誕活動（12-06 店主的海報）：開「聖誕限定」分類＋「聖誕限定・六入禮盒」（原價 850），聖誕活動 12/06–12/25 活動價 780。
// 走正式的後台 API（同樣的檢查、同樣的設定鎖），在本機用 handler 跑，不改 Lambda 的環境變數。可以重複跑，結果一樣。
//   AWS_REGION=ap-northeast-1 node seed-xmas-2026.mjs ntcookie-qa      （先在 QA）
//   AWS_REGION=ap-northeast-1 node seed-xmas-2026.mjs ntcookie-dev     （正式網站用的資料表）
const TABLE = process.argv[2];
if (!/^ntcookie-(qa|dev)$/.test(TABLE || '')) { console.error('usage: node seed-xmas-2026.mjs ntcookie-qa|ntcookie-dev'); process.exit(2); }
const SCRIPT = 'U' + 'f'.repeat(32); // 只在這個行程裡當作負責人，不寫進資料
Object.assign(process.env, { TABLE, DEV_KEY: 'seed-' + Math.random().toString(36).slice(2), OWNER_LINE_IDS: SCRIPT });
delete process.env.ADMIN_RICHMENU_ID; delete process.env.LINE_MESSAGING_TOKEN; // 不碰 LINE 選單
const { handler } = await import('./index.mjs');
const api = async (method, path, body) => {
  const r = await handler({ requestContext: { http: { method, sourceIp: '127.0.0.7' } }, rawPath: path, rawQueryString: '',
    headers: { 'content-type': 'application/json', 'x-dev-key': process.env.DEV_KEY, 'x-dev-user': encodeURIComponent(SCRIPT + '|seed') }, body: body ? JSON.stringify(body) : undefined });
  const json = JSON.parse(r.body); if (r.statusCode !== 200) throw Error(`${method} ${path} → ${r.statusCode} ${json.error}`); return json;
};
const POSTER = 'assets/events/xmas-2026-canele.jpg';
const FLAVORS = '經典原味 ×2、杜拜巧克力 ×2、焦糖海鹽 ×2'; // 12-07 店主新海報：經典原味（原本寫成榛果巧克力）

await api('PUT', '/admin/categories/xmas', { name: '聖誕限定', unit: '盒', temp: 'frozen', intro: `聖誕限定・六入可麗露禮盒\n${FLAVORS}`, photo: POSTER });
await api('PUT', '/admin/products/xmas-canele-box', { category: 'xmas', name: '聖誕限定・六入禮盒', price: 850, unit: '盒', photo: POSTER,
  desc: `每盒 6 顆：${FLAVORS}`, active: true, soldOut: false, sort: 10, keywords: '聖誕 聖誕節 可麗露 禮盒 杜拜巧克力 原味 焦糖' });
const { settings } = await api('GET', '/admin/settings');
const xmas = { id: 'xmas-2026', name: '聖誕節', theme: 'christmas', enabled: true, start: '2026-12-06', end: '2026-12-25', pct: 0, scope: 'some',
  prices: { 'xmas-canele-box': 780 }, freeShipQty: 6, poster: POSTER, note: '聖誕限定・六入禮盒 原價 NT$850 → 聖誕優惠價 NT$780', banners: { 'c-xmas': POSTER } };
const events = [xmas, ...(settings.events || []).filter((e) => e.id !== xmas.id)];
const r = await api('PUT', '/admin/events', { events });
const cat = await api('GET', '/catalog');
const p = cat.products.find((x) => x.id === 'xmas-canele-box');
console.log(JSON.stringify({ table: TABLE, active: r.active, event: cat.settings.event?.name, price: p?.price, listPrice: p?.listPrice }));
