// 商店頁某一格分類隱藏／顯示（走後台同一支 API；店主在後台也能自己切回來）。
//   AWS_REGION=ap-northeast-1 node hide-tile.mjs ntcookie-qa c-xmas hide|show
const [TABLE, KEY, MODE] = process.argv.slice(2);
if (!/^ntcookie-(qa|dev)$/.test(TABLE || '') || !KEY || !['hide', 'show'].includes(MODE)) { console.error('usage: node hide-tile.mjs ntcookie-qa|ntcookie-dev <tileKey> hide|show'); process.exit(2); }
const SCRIPT = 'U' + 'f'.repeat(32);
Object.assign(process.env, { TABLE, DEV_KEY: 'tile-' + Math.random().toString(36).slice(2), OWNER_LINE_IDS: SCRIPT });
delete process.env.ADMIN_RICHMENU_ID; delete process.env.LINE_MESSAGING_TOKEN;
const { handler } = await import('./index.mjs');
const r = await handler({ requestContext: { http: { method: 'PUT', sourceIp: '127.0.0.7' } }, rawPath: `/admin/tiles/${KEY}`, rawQueryString: '',
  headers: { 'content-type': 'application/json', 'x-dev-key': process.env.DEV_KEY, 'x-dev-user': encodeURIComponent(SCRIPT + '|tile') }, body: JSON.stringify({ hidden: MODE === 'hide' }) });
console.log(r.statusCode, JSON.stringify(JSON.parse(r.body).settings?.tiles?.[KEY] ?? null));
