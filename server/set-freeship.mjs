// 設定某個活動「活動商品同一張訂單滿 N 盒免運」：node set-freeship.mjs ntcookie-qa|ntcookie-dev <eventId> <N>
// 走正式的後台 API（同樣的檢查、同樣的設定鎖），只改這個活動的 freeShipQty。
const [TABLE, ID, N] = process.argv.slice(2);
if (!/^ntcookie-(qa|dev)$/.test(TABLE || '') || !ID || !/^\d+$/.test(N || '')) { console.error('usage: node set-freeship.mjs ntcookie-qa|ntcookie-dev <eventId> <N>'); process.exit(2); }
const SCRIPT = 'U' + 'f'.repeat(32);
Object.assign(process.env, { TABLE, DEV_KEY: 'fs-' + Math.random().toString(36).slice(2), OWNER_LINE_IDS: SCRIPT });
delete process.env.ADMIN_RICHMENU_ID; delete process.env.LINE_MESSAGING_TOKEN;
const { handler } = await import('./index.mjs');
const api = async (method, path, body) => {
  const r = await handler({ requestContext: { http: { method, sourceIp: '127.0.0.7' } }, rawPath: path, rawQueryString: '',
    headers: { 'content-type': 'application/json', 'x-dev-key': process.env.DEV_KEY, 'x-dev-user': encodeURIComponent(SCRIPT + '|freeship') }, body: body ? JSON.stringify(body) : undefined });
  const json = JSON.parse(r.body); if (r.statusCode !== 200) throw Error(`${method} ${path} → ${r.statusCode} ${json.error}`); return json;
};
const { settings } = await api('GET', '/admin/settings');
const events = settings.events || [];
if (!events.some((e) => e.id === ID)) throw Error(`no event ${ID}`);
await api('PUT', '/admin/events', { events: events.map((e) => (e.id === ID ? { ...e, freeShipQty: Number(N) } : e)) });
const cat = await api('GET', '/catalog');
console.log(JSON.stringify({ table: TABLE, event: cat.settings.event?.id, freeShipQty: cat.settings.event?.freeShipQty }));
