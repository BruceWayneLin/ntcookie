// N.T Cookie × N.T Canelé — 訂單／商品／付款 API（AWS Lambda Function URL, Node 22）
// 資料：DynamoDB 單一資料表（pk/sk + gsi1）。金流：LINE Pay v3、綠界全方位金流、銀行轉帳。
// 會員：LIFF ID token（LINE Login channel）驗證後綁定 userId。
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';

const env = process.env;
// deploy.sh places this shared storefront helper beside the Lambda entry point.
const { default: eventOffer } = await import(env.LAMBDA_TASK_ROOT ? './event-offer.js' : '../js/event-offer.js');
const TABLE = env.TABLE || 'ntcookie';
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
const SITE_URL = (env.SITE_URL || 'https://brucewaynelin.github.io/ntcookie/').replace(/\/?$/, '/');
const SITE_ORIGINS = (env.SITE_ORIGINS || 'https://brucewaynelin.github.io').split(',').map((s) => s.trim()).filter(Boolean);
const API_URL = (env.API_URL || '').replace(/\/$/, '');

// ---------------------------------------------------------------- helpers
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const json = (status, body, headers = {}) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  body: JSON.stringify(body),
});
const text = (status, body, headers = {}) => ({ statusCode: status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers }, body });
const redirect = (url) => ({ statusCode: 302, headers: { location: url, 'cache-control': 'no-store' }, body: '' });

// Taiwan time (UTC+8, no DST)
const twNow = () => new Date(Date.now() + 8 * 3600e3);
const twDate = (d = twNow()) => d.toISOString().slice(0, 10);
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (ymd) => new Date(ymd + 'T00:00:00Z').getUTCDay();
const rand = (n = 16) => crypto.randomBytes(n).toString('base64url');
const randAlnum = (n) => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const b = crypto.randomBytes(n); for (let i = 0; i < n; i++) s += a[b[i] % a.length]; return s; };
const int = (v, d = 0) => (Number.isFinite(+v) ? Math.round(+v) : d);
const str = (v, max = 200) => { const s = String(v ?? '').trim(); return s.length <= max ? s : Array.from(s).slice(0, max).join(''); }; // never splits an emoji
// 客人的備註不限字數（12-13 店主）；LINE 一則訊息最多 5000 字，通知裡太長就截斷，全文在後台訂單裡。
const NOTE_MAX = 5000;
const lineNote = (s, max = 1000) => (Array.from(s).length > max ? Array.from(s).slice(0, max).join('') + '…（備註太長，全文請看後台訂單）' : s);

function parseBody(event) {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  const ct = (event.headers?.['content-type'] || '').toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  try { return JSON.parse(raw); } catch { throw bad('資料格式錯誤'); }
}

// returnBase: the site page the customer came from (so local preview / LIFF both come back to themselves)
function siteBase(candidate) {
  const c = String(candidate || '');
  if (c && SITE_ORIGINS.some((o) => c === o || c.startsWith(o + '/'))) return c.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  return SITE_URL;
}

// ---------------------------------------------------------------- data
// 後台的請求一律讀「最新的」資料（11-23 l）：剛存完馬上再讀，如果讀到的是前一刻的舊資料，就會把舊的當成現在的再存回去（改好的東西又變回去）。客人那邊照舊。
let STRONG = false;
const get = async (pk, sk) => (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk }, ConsistentRead: STRONG }))).Item;
// 會改「設定」的後台請求一次只跑一個：設定是整份讀出來、改完整份寫回去，兩個同時跑的話，後寫的會把先寫的蓋掉（剛新增的系列不見）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function lockSettings() {
  const id = crypto.randomBytes(9).toString('hex');
  for (let i = 0; i < 70; i++) {
    try {
      await ddb.send(new PutCommand({ TableName: TABLE, Item: { pk: 'LOCK', sk: 'settings', id, until: Date.now() + 25000 },
        ConditionExpression: 'attribute_not_exists(pk) OR #u < :now', ExpressionAttributeNames: { '#u': 'until' }, ExpressionAttributeValues: { ':now': Date.now() } }));
      return id;
    } catch (e) { if (e.name !== 'ConditionalCheckFailedException') throw e; await sleep(70 + Math.random() * 60); }
  }
  throw new HttpError(503, '系統忙碌中，請再按一次');
}
const unlockSettings = (id) => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk: 'LOCK', sk: 'settings' }, ConditionExpression: '#i = :i', ExpressionAttributeNames: { '#i': 'id' }, ExpressionAttributeValues: { ':i': id } })).catch(() => {});
const SETTINGS_WRITES = /^\/admin\/(settings|cookie-series|cookie-trash|categories|tiles|site|site-records|banners|requests|events)(\/|$)/;
const putRaw = (item) => ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
// every settings save also keeps the admins' rich menu in step (see syncAdminMenus)
const put = async (item) => { const r = await putRaw(item); if (item.pk === 'SETTINGS') await syncAdminMenus(item).catch(() => {}); return r; };
// 管理員專用圖文選單（多一顆「店家後台」）：是管理員就掛上，被移除就拿掉。一般客人永遠是預設選單，看不到後台按鈕。
// menuSubs 記錄目前掛著管理員選單的 LINE 帳號；只有名單有變動時才會呼叫 LINE。
async function syncAdminMenus(s) {
  const menu = env.ADMIN_RICHMENU_ID; if (!menu || !env.LINE_MESSAGING_TOKEN) return;
  const real = (id) => /^U[0-9a-f]{32}$/.test(id || '');
  const want = [...new Set([...OWNER_IDS, ...(s.admins || []).map((a) => a.sub)])].filter(real);
  const have = (s.menuSubs || []).filter(real);
  const add = want.filter((x) => !have.includes(x)); const drop = have.filter((x) => !want.includes(x));
  if (!add.length && !drop.length) return;
  const H = { authorization: `Bearer ${env.LINE_MESSAGING_TOKEN}` };
  await Promise.all([...add.map((id) => fetch(`https://api.line.me/v2/bot/user/${id}/richmenu/${menu}`, { method: 'POST', headers: H })),
    ...drop.map((id) => fetch(`https://api.line.me/v2/bot/user/${id}/richmenu`, { method: 'DELETE', headers: H }))]);
  await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: 'SETTINGS', sk: 'main' }, UpdateExpression: 'SET menuSubs = :m', ExpressionAttributeValues: { ':m': want } }));
  console.log(JSON.stringify({ adminMenu: { added: add.length, removed: drop.length } }));
}
const del = (pk, sk) => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk, sk } }));
async function queryAll(params, limit = 2000) {
  const out = []; let ExclusiveStartKey;
  do {
    const r = await ddb.send(new QueryCommand({ TableName: TABLE, ConsistentRead: STRONG && !params.IndexName, ...params, ExclusiveStartKey }));
    out.push(...(r.Items || [])); ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey && out.length < limit);
  return out;
}

const DEFAULT_SETTINGS = {
  leadDays: 14, // 最早可預約：今天 + N 天（店家：接單後最快兩週出貨）
  shippingReminderDays: 14, // 店家 LINE 出貨提醒：從客人希望到貨日往前算
  maxDays: 60, // 最晚可預約：今天 + N 天
  maxOrdersPerDay: 0, // 0 = 不限
  closedWeekdays: [], // 0 = 星期日
  blockedDates: [],
  dateLabel: '希望到貨日期',
  dateNote: '接單後最快兩週出貨；急件請先用 LINE 詢問（需加收急件費 $300～500）。',
  // 運費：可麗露只能冷凍宅配，依「每件包裹的盒數」計費，一件最多 maxPerParcel 盒，超過就拆成多件；馬林糖走常溫
  shipping: {
    frozen: { label: '黑貓冷凍宅配', tiers: [{ upTo: 1, fee: 175 }, { upTo: 4, fee: 250 }, { upTo: 9, fee: 290 }], maxPerParcel: 9 },
    // 馬林糖一口酥（常溫）：依整張訂單的罐數分級（店主 11-19：罐數不多 $130，超過一個尺寸 $170）。幾罐換級由店主在後台設定。
    ambient: { label: '黑貓常溫宅配', tiers: [{ upTo: 3, fee: 130 }, { upTo: 999, fee: 170 }] },
  },
  freeShippingOver: 0, // 0 = 不免運
  freeShipBoxes: 0, // 平常：同一張訂單（同一個地址）滿幾盒免運；0＝不免運。活動有自己的「滿幾盒免運」時，活動商品照活動算，其他款式照這個算
  freeShipSkip: [], // 不算進上面那個盒數的款式（分類 id）；新開的款式自動算進去
  payments: { linepay: true, ecpay: true, transfer: true },
  bank: { name: '', code: '', account: '', holder: '' },
  transferDays: 2, // 轉帳期限（天）
  canele: {
    assortedPrice: 800,
    singleMinBoxes: 1,
    modes: [
      { id: '3x2', flavors: 3, each: 2, minBoxes: 3 },
      { id: '6x1', flavors: 6, each: 1, minBoxes: 6 },
    ],
  },
  // 造型餅乾：依系列單片選購；最少片數、運費級距、系列都由店家在後台設定
  cookie: {
    minPieces: 6,
    shipping: { label: '黑貓宅配（造型餅乾）', tiers: [{ upTo: 8, fee: 130 }, { upTo: 999, fee: 170 }], mixMin: 170 }, // mixMin：餅乾＋馬林糖同一箱的最低運費
    // 分類（店主自己新增／改名／排序）。character、birthday 是首頁那兩張大卡片連過去的分類
    groups: [{ id: 'character', name: '卡通・收涎' }, { id: 'birthday', name: '慶生・抓週' }],
    series: [], // { id, name, desc, lines: [說明], photo（封面）, photos: [照片], groups: [分類 id], sort }
  },
  notice: '',
  // 購物須知（商店頁）：每一則平常照上面的設定自動寫好；店主可以改寫（over）、隱藏（off）、自己加（extra）
  shopNotes: { over: {}, off: [], extra: [] },
  terms: { title: '', body: '', agree: '' },
  pauseOrders: true, // 暫停接單：客人只能看、不能下單（管理員照樣能測）
  testMode: true, // 測試模式：只有管理員能線上結帳；客人看到「用 LINE 傳訂單給店家」
  admins: [],
  homeSlides: { version: 2, slides: [{ id: 'legacy-original', type: 'image', image: 'assets/v2/03-homepage/home-hero.webp', alt: '原本首頁圖片', enabled: true, linkType: 'none', link: '', start: '', end: '' }] },
};

async function getSettings() {
  let s = await get('SETTINGS', 'main');
  if (s && s.homeSlides?.version !== 2) {
    const homeSlides = eventOffer.migrateHome({ ...s, events: cleanEvents(s.events) }, twDate());
    // One atomic field update; a concurrent migration/save must never resurrect a deleted slide.
    try {
      const result = await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: 'SETTINGS', sk: 'main' },
        UpdateExpression: 'SET homeSlides = :home', ConditionExpression: 'attribute_not_exists(homeSlides.version) OR homeSlides.version <> :v',
        ExpressionAttributeValues: { ':home': homeSlides, ':v': 2 }, ReturnValues: 'ALL_NEW' }));
      s = result.Attributes || { ...s, homeSlides };
    } catch (e) {
      if (e.name !== 'ConditionalCheckFailedException') throw e;
      s = (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: 'SETTINGS', sk: 'main' }, ConsistentRead: true }))).Item;
    }
  }
  if (s) {
    return {
      ...DEFAULT_SETTINGS, ...s, canele: { ...DEFAULT_SETTINGS.canele, ...(s.canele || {}) },
      cookie: { ...DEFAULT_SETTINGS.cookie, ...(s.cookie || {}), shipping: { ...DEFAULT_SETTINGS.cookie.shipping, ...(s.cookie?.shipping || {}) } },
      shipping: { frozen: { ...DEFAULT_SETTINGS.shipping.frozen, ...(s.shipping?.frozen || {}) }, ambient: { ...DEFAULT_SETTINGS.shipping.ambient, ...(s.shipping?.ambient || {}) } },
    };
  }
  const fresh = { pk: 'SETTINGS', sk: 'main', ...DEFAULT_SETTINGS, adminInvite: randAlnum(10) };
  await ddb.send(new PutCommand({ TableName: TABLE, Item: fresh, ConditionExpression: 'attribute_not_exists(pk)' })).catch(() => {});
  return (await get('SETTINGS', 'main')) || fresh;
}

// 造型餅乾系列沒有自己的開關（SK 11-19）：系列裡只要有一款餅乾「上架」，客人就看得到這個系列；一款都沒上架＝客人看不到。
// 管理員看得到全部系列（預覽、下測試單用）；回傳的 active＝這個系列現在客人看不看得到。
const seriesOf = (s) => [...(s.cookie?.series || [])].sort((a, b) => (a.sort ?? 999) - (b.sort ?? 999));
const trashOf = (s) => (Array.isArray(s.cookie?.trash) ? s.cookie.trash : []).filter((x) => x && x.id); // 刪掉的系列（最多留 20 個，新的在前面）
const cleanGroups = (list) => { const ids = new Set(); return (Array.isArray(list) ? list : []).slice(0, 12).map((g) => ({ id: str(g?.id, 20).toLowerCase().replace(/[^a-z0-9-]/g, ''), name: str(g?.name, 12) }))
  .filter((g) => g.id && g.name && !ids.has(g.id) && ids.add(g.id)); };
const cookieGroups = (s) => { const g = cleanGroups(s.cookie?.groups); return g.length ? g : DEFAULT_SETTINGS.cookie.groups; };
const IMG_URL = /^(https:\/\/[^\s"'<>]+|assets\/[\w./-]+)$/; // an uploaded photo (/img/…) or one of the site's own pictures
// 自訂商品分類：店主在後台自己開的商品線（例如「馬林糖大包裝」）。裡面是簡單商品（照片、名稱、價格），前台各自有一頁（category.html?c=id）
const BUILT_IN = ['canele', 'meringue', 'cookie', 'topup'];
const cleanCats = (list) => { const ids = new Set(); return (Array.isArray(list) ? list : []).slice(0, 12).map((c, i) => { const photo = str(c?.photo, 300); return {
  id: str(c?.id, 20).toLowerCase().replace(/[^a-z0-9-]/g, ''), name: str(c?.name, 16), unit: str(c?.unit, 4) || '個', temp: c?.temp === 'frozen' ? 'frozen' : 'ambient',
  intro: multiline(c?.intro, 200), photo: IMG_URL.test(photo) ? photo : '', sort: int(c?.sort, (i + 1) * 10) }; })
  .filter((c) => c.id && c.name && !BUILT_IN.includes(c.id) && !ids.has(c.id) && ids.add(c.id)).sort((a, b) => a.sort - b.sort); };
const catsOf = (s) => cleanCats(s.categories);
// 馬林糖兩種包裝（單位「罐」＝jar、「包」＝bag）在頁面上的名稱、後面的小字、再下面一行：店主可以改。沒設定過就用原本的字
const DEFAULT_PACKS = { jar: { name: '小罐裝', note: '約 30 顆', extra: '' }, bag: { name: '大包裝', note: '至少 50 顆', extra: '' } };
const cleanPacks = (p) => Object.fromEntries(['jar', 'bag'].map((k) => { const x = p?.[k]; const d = DEFAULT_PACKS[k];
  return [k, { name: str(x?.name, 10) || d.name, note: x?.note === undefined ? d.note : str(x.note, 16), extra: x?.extra === undefined ? d.extra : str(x.extra, 20) }]; }));
// 商店頁每個分類那張橫幅（店主自己換的圖）：key＝canele、meringue、custom（客製）、g-<造型餅乾風格 id>。沒有的就用網站原本的圖
// Homepage banners are stored separately from category banners and the site editor.
const HOME_PAGES = /^(?:index|home|shop|category|cookies|canele|meringue|meringue-bags|custom|contact|reserve|cart|orders|event)\.html$/;
const HOME_LINK_TYPES = ['none', 'category', 'product', 'event', 'page', 'custom'];
function safeHomeLink(link) {
  if (link === '') return true;
  if (typeof link !== 'string' || link.length > 600 || /[\s"'<>\\\x00-\x1f\x7f]/.test(link) || link.startsWith('//')) return false;
  try {
    const base = new URL(SITE_URL);
    const liff = new URL(ADMIN_URL);
    const rawPath = link.split(/[?#]/)[0];
    if (/%|(?:^|\/)\.\.(?:\/|$)/.test(rawPath)) return false;
    const url = new URL(link, base);
    // Relative storefront paths inherit the configured preview site's origin,
    // which is HTTP in local QA. Absolute destinations still require HTTPS.
    const isRelative = !/^[a-z][a-z0-9+.-]*:/i.test(link);
    const localRelative = isRelative && base.protocol === 'http:' && url.origin === base.origin;
    if ((!localRelative && url.protocol !== 'https:') || url.username || url.password) return false;
    const liffBase = liff.origin === 'https://liff.line.me' ? liff.pathname.replace(/[^/]*$/, '') : '';
    if ((url.origin === base.origin && url.pathname === base.pathname.slice(0, -1)) ||
        (liffBase && url.origin === liff.origin && url.pathname === liffBase.slice(0, -1))) {
      url.pathname += '/';
    }
    const prefix = url.origin === base.origin && url.pathname.startsWith(base.pathname) ? base.pathname
      : liffBase && url.origin === liff.origin && url.pathname.startsWith(liffBase) ? liffBase : null;
    if (prefix === null || (url.pathname.slice(prefix.length) && !HOME_PAGES.test(url.pathname.slice(prefix.length)))) return false;
    // Public storefront destinations only; don't allow admin/QA or LIFF forwarding controls.
    return [...url.searchParams.keys()].every(k => ['q', 'c', 'g', 's', 'search', 'product', 'event', '_v', 'utm_source', 'utm_campaign'].includes(k));
  } catch { return false; }
}
const validHomeDate = value => value === '' || (typeof value === 'string' && !value.startsWith('0000-') && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value);
function validateHomeSlides(value, events) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 2 ||
      !Array.isArray(value.slides) || value.slides.length > 10) throw bad('首頁輪播最多 10 張，請確認設定');
  const ids = new Set(), eventIds = new Set(cleanEvents(events).map(e => e.id));
  const slides = value.slides.map((row, i) => {
    const fail = () => { throw bad(`首頁輪播第 ${i + 1} 張的圖片、連結、活動或日期不正確`); };
    if (!row || typeof row !== 'object' || Array.isArray(row)) return fail();
    const { id, type, eventId, image, display, alt = '', link = '', linkType = link ? 'custom' : 'none', enabled = true, start = '', end = '' } = row;
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id) || ids.has(id) ||
        !['image', 'event'].includes(type) || (type === 'event' && !eventIds.has(eventId)) ||
        (display !== undefined && (type !== 'event' || !['auto', 'full', 'poster'].includes(display))) ||
        typeof image !== 'string' || image.length > 300 || /[\\\x00-\x1f\x7f]/.test(image) || (!image ? type !== 'event' : !IMG_URL.test(image)) ||
        typeof alt !== 'string' || alt.length > 100 || !safeHomeLink(link) || !HOME_LINK_TYPES.includes(linkType) ||
        (linkType === 'none') !== (link === '') || typeof enabled !== 'boolean' ||
        (linkType === 'event' && ![...eventIds].some(id => link === eventOffer.eventLink(id))) ||
        !validHomeDate(start) || !validHomeDate(end) || (start && end && start > end)) return fail();
    if (image.startsWith('assets/')) {
      if (image.split('/').some(part => !part || part === '.' || part === '..')) return fail();
    } else if (image) {
      try { const u = new URL(image); if (u.username || u.password) return fail(); } catch { return fail(); }
    }
    ids.add(id);
    return { id, type, ...(type === 'event' ? { eventId, ...(display === undefined ? {} : { display }) } : {}), image, alt: alt.trim(), link, linkType, enabled, start, end };
  });
  return { version: 2, slides };
}
function publicHomeSlides(s) {
  const home = s.homeSlides, day = twDate(), event = activeEvent(s, day);
  return { version: 2, slides: (home?.slides || []).filter(row => row.enabled !== false &&
    (!row.start || row.start <= day) && (!row.end || row.end >= day) &&
    (row.type !== 'event' || row.eventId === event?.id)) };
}
const cleanBanners = (b) => Object.fromEntries(Object.entries(b && typeof b === 'object' && !Array.isArray(b) ? b : {})
  .filter(([k, v]) => /^[a-z0-9-]{1,26}$/.test(k) && typeof v === 'string' && v.length <= 300 && IMG_URL.test(v)).slice(0, 40));
// 節慶活動（12-06）：店主排好一年的活動（情人節、父親節、聖誕節…）。打開＋今天在活動期間內＝網站換成那個主題、換上活動橫幅、指定商品打折。
// 同一天有兩個活動都開著：排在前面的那個算數。pct＝打幾折的百分比（90＝9 折），0＝不打折。日期都是台灣日期，起訖兩天都算。
const EVENT_THEMES = ['lunar-new-year', 'valentine', 'white-day', 'mothers-day', 'dragon-boat', 'fathers-day', 'mid-autumn', 'halloween', 'christmas', 'new-year', 'anniversary', 'sale'];
const YMD = /^\d{4}-\d{2}-\d{2}$/;
// 活動的外觀（12-07）：裝飾、橫條、海報放哪裡、主色。店主每個活動自己選，沒選的用主題預設
const EVENT_DECOR = ['tree', 'snow', 'lights', 'garland', 'bells', 'gifts', 'hearts', 'petals', 'candy', 'carnation', 'moustache', 'tie', 'lanterns', 'firecrackers', 'zongzi', 'dragonboat', 'moon', 'rabbit', 'pumpkins', 'bats', 'fireworks', 'confetti', 'stars', 'balloons', 'tags', 'ribbon'];
const POSTER_SPOTS = ['page', 'home', 'category'];
// 每個節日沒特別選過裝飾時用的預設（跟 js/event-theme.js 的 defaults 一樣）；店主勾掉全部＝存成 []，就真的不要裝飾
const THEME_DECOR = { 'lunar-new-year': ['lanterns', 'firecrackers', 'stars'], valentine: ['hearts', 'petals', 'ribbon'], 'white-day': ['candy', 'ribbon', 'hearts'],
  'mothers-day': ['carnation', 'petals', 'ribbon'], 'dragon-boat': ['zongzi', 'dragonboat'], 'fathers-day': ['moustache', 'tie'], 'mid-autumn': ['moon', 'rabbit', 'stars'],
  halloween: ['pumpkins', 'bats', 'stars'], christmas: ['tree', 'snow', 'lights', 'garland'], 'new-year': ['fireworks', 'stars', 'confetti'],
  anniversary: ['balloons', 'confetti', 'gifts'], sale: ['tags', 'ribbon'] };
const PAGE_LINK = /^(?![a-z][a-z0-9+.-]*:|\/\/|\/)[a-z0-9-]+\.html(\?[a-z0-9=&_-]{0,80})?$/i; // 只能連到自己網站的頁面
const cleanDesign = (d, legacyPoster, theme) => { d = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  const posters = (Array.isArray(d.posters) ? d.posters : []).map((x) => ({ image: str(x?.image, 300), title: str(x?.title, 30), link: PAGE_LINK.test(str(x?.link, 120)) ? str(x.link, 120) : '' }))
    .filter((x) => IMG_URL.test(x.image)).slice(0, 6);
  if (!posters.length && legacyPoster) posters.push({ image: legacyPoster, title: '', link: '' });
  return {
    decorations: [...new Set((Array.isArray(d.decorations) ? d.decorations : THEME_DECOR[theme] || THEME_DECOR.sale).filter((x) => EVENT_DECOR.includes(x)))].slice(0, 12),
    intensity: d.intensity === 'light' ? 'light' : 'normal',
    ribbon: d.ribbon !== false, ribbonText: str(d.ribbonText, 60),
    posters, posterSpots: [...new Set((Array.isArray(d.posterSpots) ? d.posterSpots : ['page', 'category']).filter((x) => POSTER_SPOTS.includes(x)))],
    accent: /^#[0-9a-f]{6}$/i.test(d.accent || '') ? d.accent.toLowerCase() : '',
  }; };
// Optional overrides rather than snapshots: old events and untouched fields
// keep following the event name, dates, eligibility and product count.
function validateShopTab(value, byId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('商店頁活動分類設定不正確');
  const tab = {};
  for (const key of Object.keys(value)) {
    if (!['enabled', 'name', 'subtitle', 'productIds', 'layout', 'assortedPosition'].includes(key)) throw bad('商店頁活動分類設定不正確');
  }
  if ('enabled' in value) {
    if (typeof value.enabled !== 'boolean') throw bad('商店頁活動分類開關不正確');
    tab.enabled = value.enabled;
  }
  for (const [key, limit, label] of [['name', 16, '分類名稱'], ['subtitle', 60, '副標題']]) {
    if (!(key in value)) continue;
    const v = value[key];
    if (typeof v !== 'string' || v.length > limit || /[\r\n]/.test(v) || !v.trim()) throw bad(`商店頁活動${label}請填 1～${limit} 字（單行）`);
    tab[key] = v.trim();
  }
  if ('layout' in value) {
    if (!['large', 'grid'].includes(value.layout)) throw bad('商店頁活動版型不正確');
    tab.layout = value.layout;
  }
  if ('productIds' in value) {
    const ids = value.productIds;
    if (!Array.isArray(ids) || ids.length > 300 || ids.some(id => typeof id !== 'string' || !id || id.length > 40) || new Set(ids).size !== ids.length) throw bad('商店頁活動商品需為不重複的商品代號（最多 300 項）');
    if (byId && ids.some(id => !byId.has(id) || byId.get(id).category === 'topup')) throw bad('商店頁活動商品不存在或不可選，請移除');
    tab.productIds = ids;
  }
  // The configurable assorted canelé box is not a PRODUCT record. Store its
  // position separately so every actual product id is still validated.
  if ('assortedPosition' in value) {
    if (!tab.productIds || !Number.isInteger(value.assortedPosition) || value.assortedPosition < 0 || value.assortedPosition > tab.productIds.length) throw bad('綜合口味禮盒位置不正確');
    tab.assortedPosition = value.assortedPosition;
  }
  return tab;
}
const cleanShopTab = value => {
  try { return validateShopTab(value); } catch { return {}; }
};
const cleanEvents = (list) => { const ids = new Set(); return (Array.isArray(list) ? list : []).slice(0, 30).map((e) => {
  const pct = int(e?.pct); const scope = e?.scope === 'some' ? 'some' : 'all';
  return {
    id: str(e?.id, 24).toLowerCase().replace(/[^a-z0-9-]/g, ''), name: str(e?.name, 16), theme: EVENT_THEMES.includes(e?.theme) ? e.theme : 'sale',
    enabled: !!e?.enabled, start: YMD.test(e?.start) ? e.start : '', end: YMD.test(e?.end) ? e.end : '',
    pct: pct >= 10 && pct <= 99 ? pct : 0, scope,
    cats: scope === 'some' ? [...new Set((Array.isArray(e?.cats) ? e.cats : []).map((c) => str(c, 20)).filter(Boolean))].slice(0, 40) : [],
    productIds: scope === 'some' ? [...new Set((Array.isArray(e?.productIds) ? e.productIds : []).map((c) => str(c, 40)).filter(Boolean))].slice(0, 300) : [],
    note: str(e?.note, 60), banners: cleanBanners(e?.banners),
    freeShipQty: Math.min(99, Math.max(0, int(e?.freeShipQty))), // 活動商品同一張訂單（同一個地址）滿幾盒免運；0＝不免運
    poster: typeof e?.poster === 'string' && e.poster.length <= 300 && IMG_URL.test(e.poster) ? e.poster : '', // 活動海報（整張照原圖顯示，不裁切）
    prices: Object.fromEntries(Object.entries(e?.prices && typeof e.prices === 'object' && !Array.isArray(e.prices) ? e.prices : {})
      .map(([k, v]) => [str(k, 40), int(v)]).filter(([k, v]) => k && v > 0 && v <= 999999).slice(0, 300)), // 指定商品的活動價（例：850 → 780），比折數優先
    shopTab: cleanShopTab(e?.shopTab),
    design: cleanDesign(e?.design, typeof e?.poster === 'string' && e.poster.length <= 300 && IMG_URL.test(e.poster) ? e.poster : '', EVENT_THEMES.includes(e?.theme) ? e.theme : 'sale'),
  }; }).filter((e) => e.id && e.name && !ids.has(e.id) && ids.add(e.id)); };
const checkEvents = (list) => { for (const e of list) {
  if (!e.start || !e.end) throw bad(`「${e.name}」請填活動期間`);
  if (e.end < e.start) throw bad(`「${e.name}」結束日不能早於開始日`);
  if (e.scope === 'some' && e.pct && !e.cats.length && !e.productIds.length) throw bad(`「${e.name}」請選要打折的分類或商品`);
  if (e.scope === 'some' && e.freeShipQty && !e.cats.length && !e.productIds.length && !Object.keys(e.prices).length) throw bad(`「${e.name}」請選要算免運的分類或商品`);
  if (!e.pct && !Object.keys(e.prices).length && !e.freeShipQty && e.scope === 'some') throw bad(`「${e.name}」請填折數、活動價或滿幾盒免運`);
} return list; };
// 今天（台灣日期）正在進行的活動，沒有就 null
const activeEvent = (s, today = twDate()) => cleanEvents(s?.events).find((e) => e.enabled && e.start && e.end && e.start <= today && today <= e.end) || null;
// 這個分類／商品在活動裡有沒有打折（補差額永遠不打折）
// 指定商品活動價只在比原價低的時候算數（店主後來把原價調得比活動價低，就不用活動價，免得變成「漲價」）
const fixedOf = (ev, productId, price) => (productId && ev.prices[productId] && (price == null || ev.prices[productId] < int(price)) ? ev.prices[productId] : 0);
const eventCovers = (ev, category, productId, price) => !!(ev && category !== 'topup' && (fixedOf(ev, productId, price) || (ev.pct && (ev.scope === 'all' || ev.cats.includes(category) || (productId && ev.productIds.includes(productId))))));
// 活動商品（有活動價、或在活動範圍內）算「滿幾盒免運」的盒數；補差額不算
const eventShipCounts = (ev, category, productId) => !!(ev && ev.freeShipQty && category !== 'topup' && ((productId && ev.prices[productId]) || ev.scope === 'all' || ev.cats.includes(category) || (productId && ev.productIds.includes(productId))));
const eventPrice = (price, ev, productId) => fixedOf(ev, productId, price) || Math.max(1, Math.round(int(price) * ev.pct / 100));
// 給客人看的商品：活動期間的價錢已經是折後價，listPrice＝原價（頁面畫刪除線用）
const eventProduct = (p, ev) => { if (!eventCovers(ev, p.category, p.id, p.price)) return p;
  const q = { ...p, listPrice: int(p.price), price: eventPrice(p.price, ev, p.id) };
  if (p.cardPrice != null && p.cardPrice !== '' && eventCovers(ev, p.category, p.id, p.cardPrice)) { q.cardListPrice = int(p.cardPrice); q.cardPrice = eventPrice(p.cardPrice, ev, p.id); }
  return q; };
// 商店頁的每一格分類（11-23 j）：店主排的順序、隱藏、內建分類的名稱、名稱下面的小字。key＝canele、meringue、custom、g-<造型餅乾分類 id>、c-<其他商品分類 id>
const TILE_KEY = /^(canele|meringue|custom|g-[a-z0-9-]{1,20}|c-[a-z0-9-]{1,20})$/;
const cleanTile = (t) => { const o = {};
  if (t && t.sort !== undefined && t.sort !== null && t.sort !== '') o.sort = int(t.sort, 999);
  if (t && t.hidden) o.hidden = true;
  if (t && str(t.name, 16)) o.name = str(t.name, 16);
  if (t && Array.isArray(t.sub)) o.sub = t.sub.map((l) => str(l, 12)).filter(Boolean).slice(0, 2);
  return o; };
const cleanTiles = (m) => Object.fromEntries(Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {})
  .filter(([k]) => TILE_KEY.test(k)).map(([k, v]) => [k, cleanTile(v)]).filter(([, v]) => Object.keys(v).length).slice(0, 80));
// 網站上的字、圖、連結（11-23 k）：店主在網頁上直接改（編輯模式）。key＝<頁>.<位置>，例如 shop.title、home.hero；t＝text／img／link；l、p＝後台列表顯示的「哪一頁・哪裡」
const SITE_KEY = /^(?:[a-z0-9-]{1,20}\.[a-z0-9-]{1,30}|cookie-field\.[a-z]{1,2}-[A-Za-z0-9-]{1,40})$/;
const SITE_LINK = /^(https?:\/\/[^\s"'<>]+|[a-z0-9-]+\.html(\?[^\s"'<>]*)?(#[\w-]*)?|line(:[^\n]{0,200})?)$/;
const siteVal = (t, v) => (t === 'text' ? String(v ?? '').replace(/\r\n?/g, '\n').replace(/\s+$/, '').slice(0, 800) : str(v, 400));
const cleanSite = (m) => Object.fromEntries(Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {})
  .filter(([k, x]) => SITE_KEY.test(k) && x && typeof x === 'object' && typeof x.v === 'string')
  .map(([k, x]) => { const t = ['text', 'img', 'link'].includes(x.t) ? x.t : 'text'; return [k, { t, v: siteVal(t, x.v), l: str(x.l, 40), p: str(x.p, 30) }]; })
  .filter(([, x]) => x.v.trim() && (x.t === 'img' ? IMG_URL.test(x.v) : x.t === 'link' ? SITE_LINK.test(x.v) : true)));
const catIds = (s) => new Set([...BUILT_IN, ...catsOf(s).map((c) => c.id)]);
const cleanSeries = (x, i, groupIds) => {
  const photos = [...new Set((Array.isArray(x.photos) ? x.photos : []).map((u) => str(u, 300)).filter((u) => IMG_URL.test(u)))].slice(0, 9);
  const photo = str(x.photo, 300);
  return {
    id: str(x.id, 30).toLowerCase().replace(/[^a-z0-9-]/g, ''), name: str(x.name, 30),
    desc: multiline(x.desc, 1000),
    lines: (Array.isArray(x.lines) ? x.lines : []).map((l) => str(l, 40)).filter(Boolean).slice(0, 3),
    photo: photos[0] || (IMG_URL.test(photo) ? photo : ''), photos,
    groups: [...new Set((Array.isArray(x.groups) ? x.groups : []).filter((g) => groupIds.has(g)))],
    keywords: str(x.keywords, 200) || undefined, // 11-29 搜尋關鍵字（客人在商店頁搜尋時也比對這些字）
    single: x.single ? true : undefined, // 一片就可以訂（例如巨型匾額）：購物車裡有這個系列，就不用湊滿最少片數
    sort: int(x.sort, (i + 1) * 10),
  };
};
// one cookie (the 選項 of a series), shared by PUT /admin/products/:id and PUT /admin/cookie-series/:id
function cleanProduct(b, old, settings) {
  const id = str(b.id ?? old.id, 40).replace(/[^a-z0-9-]/gi, '');
  if (!id) throw bad('商品代號不正確');
  const p = { ...old, ...pick(b, PRODUCT_FIELDS), pk: 'PRODUCT', sk: id, id };
  if (!catIds(settings).has(p.category)) throw bad('分類不正確');
  if (p.category === 'cookie') {
    if (!(settings.cookie?.series || []).some((x) => x.id === p.series)) throw bad('請選擇這片餅乾屬於哪個系列');
    p.textLabel = str(p.textLabel, 30) || undefined; p.textMax = p.textLabel ? Math.min(40, Math.max(1, int(p.textMax, 12))) : undefined;
    p.textOptional = p.textLabel ? !!p.textOptional : undefined; // 選填：客人可以不填（不填就照圖上的字）
    p.unit = str(p.unit, 4) || '片';
  } else { delete p.series; delete p.textLabel; delete p.textMax; delete p.textOptional; }
  p.name = str(p.name, 40); if (!p.name) throw bad('請填商品名稱');
  p.price = int(p.price); if (!(p.price > 0)) throw bad(`「${p.name}」請填價格`);
  if (p.category === 'topup' && p.price !== 1) throw bad('補差額每單位固定 NT$1');
  p.photo = str(p.photo, 300) || undefined;
  // 照片檔的指紋（12-02：同一個系列不能放一樣的照片，後台用來比對）；換了照片卻沒給新的指紋就清掉，免得比錯
  p.photoSrc = /^[0-9a-f]{64}$/.test(String(b.photoSrc ?? '')) ? b.photoSrc : p.photo === old.photo && /^[0-9a-f]{64}$/.test(String(old.photoSrc ?? '')) ? old.photoSrc : undefined;
  p.keywords = str(p.keywords, 200) || undefined; // 11-29 搜尋關鍵字
  p.active = !!p.active; p.soldOut = !!p.soldOut; p.sort = int(p.sort, 999);
  p.updatedAt = new Date().toISOString();
  return p;
}
function visibleSeries(s, products, admin = false) {
  const live = new Set(products.filter((p) => p.category === 'cookie' && p.active).map((p) => p.series));
  return seriesOf(s).filter((x) => admin || live.has(x.id)).map((x) => ({ ...x, active: live.has(x.id) }));
}
const linepayReady = () => !!(env.LINEPAY_CHANNEL_ID && env.LINEPAY_CHANNEL_SECRET);
const ecpayReady = () => !!(env.ECPAY_MERCHANT_ID && env.ECPAY_HASH_KEY && env.ECPAY_HASH_IV);

const isAdminOf = (s, u) => !!(u && (u.shopAdmin || OWNER_IDS.has(u.sub) || (s.admins || []).some((a) => a.sub === u.sub)));
function publicSettings(s, admin = false, products = null, ev = activeEvent(s)) {
  const caneleEv = eventCovers(ev, 'canele') && s.canele?.assortedPrice != null;
  const bankReady = !!(s.bank?.account);
  const open = !s.testMode || admin; // while testing, only admins can pay online
  return {
    testMode: !!s.testMode,
    pauseOrders: !!(s.pauseOrders && !admin),
    leadDays: s.leadDays, maxDays: s.maxDays, closedWeekdays: s.closedWeekdays, blockedDates: s.blockedDates,
    maxOrdersPerDay: s.maxOrdersPerDay, dateLabel: s.dateLabel, dateNote: s.dateNote || '',
    shipping: { ...s.shipping, ambient: { label: s.shipping.ambient.label, tiers: ambientTiers(s), fee: ambientTiers(s)[0].fee } }, freeShippingOver: s.freeShippingOver, freeShipBoxes: int(s.freeShipBoxes), freeShipSkip: s.freeShipSkip || [], // fee: for pages still cached from before the tiers
    shippingOptions: [], // older cached pages still read this
    topupShipping: TOPUP_SHIP,
    payments: {
      linepay: !!(open && s.payments?.linepay && linepayReady()),
      ecpay: !!(open && s.payments?.ecpay && ecpayReady()),
      transfer: !!(open && s.payments?.transfer && bankReady),
    },
    canele: caneleEv ? { ...s.canele, assortedPrice: eventPrice(s.canele.assortedPrice, ev), assortedListPrice: int(s.canele.assortedPrice) } : s.canele, notice: s.notice, shopNotes: cleanNotes(s.shopNotes), terms: cleanTerms(s.terms), today: twDate(),
    cookie: { minPieces: s.cookie.minPieces, shipping: s.cookie.shipping, groups: cookieGroups(s), series: products ? visibleSeries(s, products, admin) : [] },
    categories: catsOf(s), // 店主自己開的商品分類
    packs: cleanPacks(s.packs), // 馬林糖兩種包裝在頁面上的名稱
    banners: { ...cleanBanners(s.banners), ...(ev ? ev.banners : {}) }, // 商店頁的橫幅（店主換過的那幾張；活動期間換成活動橫幅）
    event: ev ? { id: ev.id, name: ev.name, theme: ev.theme, pct: ev.pct, start: ev.start, end: ev.end, note: ev.note, freeShipQty: ev.freeShipQty, scope: ev.scope, cats: ev.cats, productIds: ev.productIds, prices: ev.prices, shopTab: ev.shopTab, banners: ev.banners, poster: ev.design.posters[0]?.image || ev.poster || '', design: ev.design } : null, // 正在進行的節慶活動：網站主題、折扣
    homeSlides: publicHomeSlides(s),
    tiles: cleanTiles(s.tiles), // 商店頁每一格分類的順序、隱藏、名稱（11-23 j）
    site: Object.fromEntries(Object.entries(cleanSite(s.site)).map(([k, x]) => [k, x.v])), // 店主在網頁上改過的字、圖、連結（11-23 k）
    preview: admin ? { closed: !!s.pauseOrders, testMode: !!s.testMode } : undefined, // 店家登入時：客人實際看到的狀態
  };
}

const PRODUCT_FIELDS = ['id', 'category', 'name', 'price', 'unit', 'photo', 'card', 'cardName', 'cardPrice', 'cardKind', 'icon', 'desc', 'active', 'soldOut', 'sort', 'series', 'textLabel', 'textMax', 'textOptional', 'keywords', 'photoSrc'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const listProducts = async () => (await queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'PRODUCT' } }))
  .map((p) => pick(p, PRODUCT_FIELDS)).sort((a, b) => (a.sort ?? 999) - (b.sort ?? 999) || a.id.localeCompare(b.id));

// Use the same visible products, prices and assortment for the shop and its share cards.
function catalogView(settings, products, admin, ev) {
  const seriesIds = new Set(seriesOf(settings).map(x => x.id));
  const cats = catIds(settings);
  return {
    products: products.filter(p => (p.active || (admin && p.category === 'cookie')) &&
      (p.category !== 'cookie' || seriesIds.has(p.series)) && cats.has(p.category)).map(p => eventProduct(p, ev)),
    settings: publicSettings(settings, admin, products, ev),
  };
}

function shareUrl(ev, tags, destination) {
  const revision = crypto.createHash('sha256').update(JSON.stringify({ tags, destination })).digest('hex').slice(0, 12);
  return API_URL + '/share/event/' + ev.id + '?v=' + revision;
}

function eventShareCard(settings, products, ev) {
  const base = ADMIN_URL.startsWith('https://liff.line.me/') ? ADMIN_URL : SITE_URL;
  const catalog = catalogView(settings, products, false, ev);
  const offer = eventOffer.describe(ev, catalog.settings, catalog.products);
  const destination = new URL(offer.href, base).href;
  const money = value => 'NT$' + value.toLocaleString('en-US');
  const description = offer.price != null ? money(offer.listPrice) + ' → ' + money(offer.price)
    : ev.note || (ev.pct ? (ev.pct % 10 ? ev.pct : ev.pct / 10) + ' 折' : ev.start + ' – ' + ev.end);
  let image = new URL('assets/v2/03-homepage/home-hero.webp', SITE_URL).href;
  if (offer.image) {
    try { image = new URL(offer.image, SITE_URL).href; } catch { /* use the site's safe fallback art */ }
  }
  const tags = { type: 'website', title: offer.title, description, image };
  return { destination, tags: { ...tags, url: shareUrl(ev, tags, destination) } };
}

// Other admin mutations only need the active id to show the share button.
// Settings reads and event saves include a link computed from the current
// public catalog. The button fetches a fresh settings read before copying.
function activeShare(settings, products) {
  const ev = activeEvent(settings);
  if (!ev || !API_URL) return null;
  return products ? { id: ev.id, url: eventShareCard(settings, products, ev).tags.url } : { id: ev.id };
}

async function shareEvent(id) {
  const settings = await getSettings();
  const ev = activeEvent(settings);
  const base = ADMIN_URL.startsWith('https://liff.line.me/') ? ADMIN_URL : SITE_URL;
  if (!ev || ev.id !== id) return redirect(new URL('shop.html', base).href);
  const { tags, destination } = eventShareCard(settings, await listProducts(), ev);
  const escape = value => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const meta = Object.entries(tags).map(([key, value]) => `<meta property="og:${key}" content="${escape(value)}">`).join('\n');
  // A 200 HTML response lets LINE read the card. Only a visitor's browser follows the LIFF link.
  return text(200, `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(tags.title)}</title>
${meta}
</head><body><a id="product" href="${escape(destination)}">${escape(tags.title)}・選購商品</a>
<script>window.addEventListener('load', () => location.replace(document.getElementById('product').href))</script></body></html>`,
    { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
}

// A storefront edit changes the shared record and keeps its first value for the Website tab.
const RECORD_LIMITS = { product: { name: 40, desc: 300 }, category: { name: 16, intro: 200 },
  event: { name: 16, title: 30 }, group: { name: 12 }, series: { name: 30, desc: 1000, lines: 122 } };
const recordConflict = () => new HttpError(409, '資料已更新，請重新整理後再試');
async function siteRecord(settings, kind, id, field, image) {
  if (!Object.hasOwn(RECORD_LIMITS, kind) || !Object.hasOwn(RECORD_LIMITS[kind], field)) throw bad('位置代號不正確');
  if (kind === 'product') return get('PRODUCT', id);
  if (kind === 'event') {
    const event = (settings.events || []).find(e => e.id === id);
    if (field === 'name' || !event) return event;
    if (!event.design?.posters?.length && event.poster) {
      event.design = { ...event.design, posters: [{ image: event.poster, title: '', link: '' }] };
    }
    return event.design?.posters?.find(p => p.image === image);
  }
  const rows = kind === 'category' ? settings.categories : kind === 'group' ? settings.cookie.groups : settings.cookie.series;
  return (rows || []).find(row => row.id === id);
}
async function writeSiteRecord(settings, kind, id, field, body) {
  const history = settings.siteRecords || {};
  const image = field === 'title' ? str(body.image, 300) : '';
  const key = [kind, id, field, ...(image ? [crypto.createHash('sha256').update(image).digest('hex')] : [])].join('.');
  const previous = history[key];
  const row = await siteRecord(settings, kind, id, field, image);
  const before = field === 'lines' ? (row?.lines || []).join('\n') : row?.[field] ?? '';
  if (body.reset) {
    if (!previous) return { settings: adminView(settings) }; // a retried reset
    if (previous.v !== body.expected) throw recordConflict();
    if (!row || before !== previous.v) {
      const siteRecords = { ...history };
      delete siteRecords[key];
      const next = { ...settings, siteRecords };
      await put(next);
      return { settings: adminView(next), superseded: true };
    }
  } else {
    if (!row || body.expected !== before) throw recordConflict();
    if (kind === 'event') {
      const active = activeEvent(settings);
      if (active?.id !== id || (image && active.design.posters[0]?.image !== image)) throw recordConflict();
    }
  }
  const input = body.reset ? previous.original : String(body.value ?? '').trim();
  const lines = field === 'lines' ? input.split('\n').map(line => line.trim()).filter(Boolean) : null;
  const value = lines ? lines.join('\n') : input;
  if (!body.reset && (value.length > RECORD_LIMITS[kind][field] || (field === 'name' && !value))) throw bad('文字長度不正確');
  if (kind === 'category' && field === 'name' && settings.categories.some(c => c.id !== id && c.name === value)) throw bad('分類名稱已經存在');
  if (lines && (lines.length > 3 || lines.some(line => line.length > 40))) throw bad('最多三行，每行最多 40 個字');
  const original = previous?.v === before ? previous.original : before;
  const siteRecords = { ...history };
  if (value === original) delete siteRecords[key];
  else siteRecords[key] = { kind, id, field, image, original, v: value, p: str(body.p, 30), l: str(body.l, 80) };
  const next = { ...settings, siteRecords };
  if (kind === 'product') {
    // The product and its undo information must either both change or both stay as they were.
    const exists = row[field] !== undefined;
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { Update: { TableName: TABLE, Key: { pk: 'PRODUCT', sk: id }, UpdateExpression: 'SET #f = :v, updatedAt = :now',
          ConditionExpression: 'attribute_exists(pk) AND ' + (exists ? '#f = :old' : 'attribute_not_exists(#f)'),
          ExpressionAttributeNames: { '#f': field }, ExpressionAttributeValues: { ':v': value, ':now': new Date().toISOString(), ...(exists ? { ':old': row[field] } : {}) } } },
        { Put: { TableName: TABLE, Item: next } },
      ] }));
    } catch (e) { if (e.CancellationReasons?.some(r => r.Code === 'ConditionalCheckFailed')) throw recordConflict(); throw e; }
  } else {
    row[field] = lines || value;
    await put(next);
  }
  return { settings: adminView(next) };
}

// ---------------------------------------------------------------- 店家密碼登入（不靠 LINE 也進得了後台）
// 密碼只存雜湊；登入成功發一張簽章過的通行證（60 天），改密碼後舊通行證全部失效。
const hashPass = (pass, salt = rand(12)) => `${salt}:${crypto.scryptSync(String(pass), salt, 32).toString('base64url')}`;
function checkPass(pass, stored) {
  if (!stored || typeof pass !== 'string') return false;
  const [salt, h] = stored.split(':'); const a = Buffer.from(h || '', 'base64url'); const b = crypto.scryptSync(pass, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sessionSig = (body, s) => crypto.createHmac('sha256', s.sessionSecret).update(body).digest('base64url');
function signSession(s) {
  const body = Buffer.from(JSON.stringify({ v: s.passVersion || 1, exp: Date.now() + 60 * 864e5 })).toString('base64url');
  return `adm.${body}.${sessionSig(body, s)}`;
}
function readSession(tok, s) {
  const [, body, sig] = String(tok).split('.');
  if (!body || !sig || !s.sessionSecret || !s.adminPass) return false;
  const good = sessionSig(body, s);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() && p.v === (s.passVersion || 1); } catch { return false; }
}
const SHOP_ADMIN = { sub: 'shop-admin', name: '店家', picture: '', shopAdmin: true };
// 負責人手機：寫死在伺服器設定（OWNER_PHONE），後台刪不掉；任何 LINE 帳號輸入這個號碼都會成為「負責人」等級的管理員
const OWNER_PHONE = String(env.OWNER_PHONE || '').replace(/\D/g, '');
// 最大管理員：寫死的 LINE 帳號 ID（OWNER_LINE_IDS，逗號分隔），永遠是負責人、後台刪不掉
const OWNER_IDS = new Set(String(env.OWNER_LINE_IDS || '').split(',').map((x) => x.trim()).filter(Boolean));
const ADMIN_URL = env.ADMIN_URL || 'https://liff.line.me/2012677349-KI6PM6Pz/admin.html';
const adminLink = (no) => `${ADMIN_URL}?order=${no}`;
const isOwnerOf = (s, u) => !!(u && (OWNER_IDS.has(u.sub) || (s.admins || []).some((a) => a.sub === u.sub && a.owner)));
const adminView = (s, products) => ({ ...s, eventShare: activeShare(s, products), pk: undefined, sk: undefined, adminPass: undefined, sessionSecret: undefined, menuSubs: undefined, hasAdminPass: !!s.adminPass,
  admins: [...(s.admins || []).map((a) => (OWNER_IDS.has(a.sub) ? { ...a, owner: true, fixed: true } : a)),
    ...[...OWNER_IDS].filter((id) => !(s.admins || []).some((a) => a.sub === id)).map((id) => ({ sub: id, name: '負責人（還沒登入過）', owner: true, fixed: true }))],
  adminPhones: [...(OWNER_PHONE ? [{ phone: OWNER_PHONE, label: '負責人', owner: true }] : []), ...(s.adminPhones || []).filter((p) => p.phone !== OWNER_PHONE)] });

// ---------------------------------------------------------------- auth (LIFF ID token)
const tokenCache = new Map();
async function getUser(event) {
  const h = event.headers || {};
  if (env.DEV_KEY && h['x-dev-key'] === env.DEV_KEY && h['x-dev-user']) { // test-only impersonation (dev function)
    const [sub, name] = decodeURIComponent(h['x-dev-user']).split('|');
    return { sub, name: name || 'Dev', picture: '' };
  }
  const m = /^Bearer\s+(.+)$/i.exec(h.authorization || '');
  if (!m) return null;
  const tok = m[1];
  if (tok.startsWith('adm.')) {
    if (env.ALLOW_PASSCODE === '1' && readSession(tok, await getSettings())) return SHOP_ADMIN;
    throw new HttpError(401, '請用管理員的 LINE 帳號登入');
  }
  const hit = tokenCache.get(tok);
  if (hit && hit.exp * 1000 > Date.now()) return hit.user;
  if (!env.LINE_LOGIN_CHANNEL_ID) return null;
  if (tok.startsWith('lat.')) { // LINE access token (used when LINE's browser gives the page no ID token): ask LINE who this is
    const at = tok.slice(4);
    const v = await fetch('https://api.line.me/oauth2/v2.1/verify?access_token=' + encodeURIComponent(at));
    const vj = v.ok ? await v.json() : null;
    if (!vj || String(vj.client_id) !== String(env.LINE_LOGIN_CHANNEL_ID) || !(vj.expires_in > 0)) throw new HttpError(401, 'LINE 登入已過期，請重新開啟頁面');
    const p = await fetch('https://api.line.me/v2/profile', { headers: { authorization: 'Bearer ' + at } });
    if (!p.ok) throw new HttpError(401, 'LINE 登入已過期，請重新開啟頁面');
    const pj = await p.json();
    const user = { sub: pj.userId, name: pj.displayName || '', picture: pj.pictureUrl || '' };
    tokenCache.set(tok, { exp: Math.floor(Date.now() / 1000) + Math.min(vj.expires_in, 3600), user });
    return user;
  }
  const r = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: tok, client_id: env.LINE_LOGIN_CHANNEL_ID }),
  });
  if (!r.ok) throw new HttpError(401, 'LINE 登入已過期，請重新開啟頁面');
  const v = await r.json();
  const user = { sub: v.sub, name: v.name || '', picture: v.picture || '' };
  tokenCache.set(tok, { exp: v.exp, user });
  return user;
}
async function requireUser(event) { const u = await getUser(event); if (!u) throw new HttpError(401, '請先用 LINE 登入'); return u; }
async function requireAdmin(event) {
  const u = await requireUser(event);
  const s = await getSettings();
  if (!isAdminOf(s, u)) throw new HttpError(403, '這個 LINE 帳號不是管理員');
  return { user: u, settings: s };
}

// ---------------------------------------------------------------- 購物須知
const NOTE_KEYS = ['date', 'cookie', 'canele', 'meringue', 'frozen-shipping', 'pay', 'custom', 'terms', 'fraud']; // same as js/app.js NTC.shopNotes
const multiline = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max); // like str(), but keeps the line breaks
const cleanNotes = (n, was) => {
  const clean = {
  over: Object.fromEntries(NOTE_KEYS.map((k) => [k, multiline(n?.over?.[k], 400)]).filter(([, v]) => v)),
  off: NOTE_KEYS.filter((k) => Array.isArray(n?.off) && n.off.includes(k)),
  extra: (Array.isArray(n?.extra) ? n.extra : []).map((x) => ({ title: str(x?.title, 20), text: multiline(x?.text, 400) })).filter((x) => x.title || x.text).slice(0, 10),
  };
  // An admin page opened before these existed does not send them: keep what is saved.
  const titles = Object.fromEntries(NOTE_KEYS.map((k) => [k, str((n?.titles ?? was?.titles)?.[k], 20)]).filter(([, v]) => v));
  const order = [...new Set([n?.order ?? was?.order].flat())].filter((k) => NOTE_KEYS.includes(k) || /^x\d$/.test(k));
  if (was && !n?.titles) for (const k of ['frozen-shipping', 'terms']) {
    if (was.over?.[k]) clean.over[k] = multiline(was.over[k], 400);
    if (was.off?.includes(k) && !clean.off.includes(k)) clean.off.push(k);
  }
  if (Object.keys(titles).length) clean.titles = titles;
  if (order.length) clean.order = order;
  return clean;
};

const cleanTerms = (t) => ({
  title: str(t?.title, 60),
  body: multiline(t?.body, 2000),
  agree: str(t?.agree, 100),
});

// ---------------------------------------------------------------- pricing
const cleanTiers = (t) => [...(Array.isArray(t) ? t : [])].map((x) => ({ upTo: int(x.upTo), fee: Math.max(0, int(x.fee)) })).filter((x) => x.upTo > 0).sort((a, b) => a.upTo - b.upTo);
const tierFee = (tiers, n) => (tiers.find((t) => n <= t.upTo) || tiers[tiers.length - 1] || { fee: 0 }).fee;
// 馬林糖運費級距；很舊的設定只有單一 fee 時當成一級
const ambientTiers = (s) => { const a = s.shipping?.ambient || {}; const t = cleanTiers(a.tiers); return t.length ? t : [{ upTo: 999, fee: int(a.fee) }]; };
const TEMP = { canele: 'frozen', meringue: 'ambient', cookie: 'cookie' };
// keep in sync with NTC.shipping in js/app.js
function calcShipping(lines, subtotal, settings, eventFree = null, allBoxes = 0) {
  const sh = settings.shipping; const parts = [];
  const boxes = lines.filter((l) => l.temp === 'frozen').reduce((a, l) => a + l.qty, 0);
  if (boxes) {
    const tiers = [...(sh.frozen.tiers || [])].map((t) => ({ upTo: int(t.upTo), fee: int(t.fee) })).filter((t) => t.upTo > 0).sort((a, b) => a.upTo - b.upTo);
    const max = Math.max(1, int(sh.frozen.maxPerParcel) || (tiers.length ? tiers[tiers.length - 1].upTo : boxes));
    const feeFor = (n) => (tiers.find((t) => n <= t.upTo) || tiers[tiers.length - 1] || { fee: 0 }).fee;
    let left = boxes; let fee = 0; let parcels = 0;
    while (left > 0) { const n = Math.min(left, max); fee += feeFor(n); left -= n; parcels++; }
    parts.push({ kind: 'frozen', label: sh.frozen.label, units: boxes, parcels, fee });
  }
  const jars = lines.filter((l) => l.temp === 'ambient').reduce((a, l) => a + l.qty, 0);
  const pieces = lines.filter((l) => l.temp === 'cookie').reduce((a, l) => a + l.qty, 0);
  if (pieces) { // 造型餅乾：依片數級距；同一單的馬林糖跟餅乾裝同一箱常溫寄（運費取兩者較高的）
    const cs = settings.cookie?.shipping || DEFAULT_SETTINGS.cookie.shipping;
    const tiers = [...(cs.tiers || [])].map((t) => ({ upTo: int(t.upTo), fee: int(t.fee) })).filter((t) => t.upTo > 0).sort((a, b) => a.upTo - b.upTo);
    const fee = (tiers.find((t) => pieces <= t.upTo) || tiers[tiers.length - 1] || { fee: 0 }).fee;
    // 餅乾＋馬林糖裝同一箱：取餅乾級距、馬林糖級距較高的，但不低於「同箱最低運費」（店主：「跟餅乾一起訂，那一定是 170」；12-13 級距拉到 250，混裝不再一律最高級）
    const mix = () => Math.max(fee, tierFee(ambientTiers(settings), jars), int(cs.mixMin ?? DEFAULT_SETTINGS.cookie.shipping.mixMin));
    parts.push(jars ? { kind: 'cookie', label: `${cs.label}（含${lines.some((l) => l.temp === 'ambient' && l.line) ? '常溫商品' : '馬林糖'}）`, units: pieces, parcels: 1, fee: mix() } : { kind: 'cookie', label: cs.label, units: pieces, parcels: 1, fee });
  } else if (jars) parts.push({ kind: 'ambient', label: sh.ambient.label, units: jars, parcels: 1, fee: tierFee(ambientTiers(settings), jars) });
  const freeOver = int(settings.freeShippingOver);
  if (freeOver > 0 && subtotal >= freeOver) parts.forEach((p) => { p.fee = 0; });
  const free = eventFree && eventFree.qty > 0 && eventFree.boxes >= eventFree.qty && parts.length ? { name: eventFree.name, qty: eventFree.qty } : undefined; // parts 一定有冷凍（算進來的盒數都是冷凍）
  // 只有冷凍（可麗露）那一件免運；餅乾、馬林糖是常溫，另外寄，照原本運費（店主 12-07：「餅乾跟馬林糖不能跟可麗露算一起」）
  const freeFrozen = () => parts.forEach((p) => { if (p.kind === 'frozen') p.fee = 0; });
  if (free) freeFrozen(); // 節慶活動：冷凍活動商品同一張訂單（同一個地址）滿 N 盒
  // 平常：店主勾選的冷凍盒裝款式（allBoxes，不含已照活動算的）同一張訂單滿 N 盒，冷凍那一件免運
  const allQty = Math.min(99, Math.max(0, int(settings.freeShipBoxes)));
  const boxFree = !free && allQty > 0 && allBoxes >= allQty && parts.some((p) => p.kind === 'frozen') ? { qty: allQty } : undefined;
  if (boxFree) freeFrozen();
  return { label: parts.map((p) => p.label + (p.parcels > 1 ? `（${p.parcels} 件）` : '')).join('＋'), fee: parts.reduce((a, p) => a + p.fee, 0), parts, eventFree: free, boxFree };
}
// 一元專區（補差額）的配送選項：客人在購物車必選一項，運費加在一般運費之上（店主 12-13）。cart.html 從 /catalog 的 topupShipping 讀這份
const TOPUP_SHIP = [
  { id: 'paid', label: '補差額 / 已付運費專用', fee: 0 },
  { id: 'b8', label: '黑貓常溫宅配 (1～8片)', fee: 130 },
  { id: 'b90', label: '黑貓常溫宅配 (9片以上 / 90cm)', fee: 170 },
  { id: 'b120', label: '黑貓常溫宅配 (大型箱 / 120cm)', fee: 210 },
  { id: 'b150', label: '黑貓常溫宅配 (特大型箱 / 150cm)', fee: 250 },
];
function priceOrder(reqItems, products, settings, { admin = false, topupShip } = {}) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const usable = (p) => p && !p.soldOut && (p.active || (admin && p.category === 'cookie')); // admins can test-order 未上架 cookies
  if (!Array.isArray(reqItems) || !reqItems.length) throw bad('購物車是空的');
  if (reqItems.length > 40) throw bad('品項太多');
  const lines = [];
  let topupQty = 0;
  const ev = activeEvent(settings);
  for (const it of reqItems) {
    const p = it?.type === 'product' ? byId.get(it.productId) : null;
    const topup = p?.category === 'topup';
    const qty = topup ? it.qty : int(it?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > (topup ? 99999 : 200)) throw bad('數量不正確');
    if (it.type === 'product') {
      if (!usable(p)) throw bad(`「${p?.name || '商品'}」目前無法訂購，請從購物車移除`);
      if (topup) {
        topupQty += qty;
        if (topupQty > 99999) throw bad('補差額數量最多 99999 單位');
        lines.push({ type: 'product', productId: p.id, name: p.name, unit: '單位', price: 1, qty, temp: 'none', line: 'topup', photo: p.photo });
      } else if (p.category === 'cookie') {
        const se = seriesOf(settings).find((x) => x.id === p.series);
        if (!se) throw bad(`「${p.name}」目前無法訂購，請從購物車移除`);
        let text = '';
        if (p.textLabel) {
          text = String(it.text ?? '').trim().replace(/\s+/g, ' ');
          if (!text && !p.textOptional) throw bad(`「${p.name}」請填寫${p.textLabel}`);
          if ([...text].length > int(p.textMax, 12)) throw bad(`「${p.name}」的${p.textLabel}最多 ${int(p.textMax, 12)} 個字`);
        }
        lines.push({ type: 'product', productId: p.id, name: p.name, detail: se.name + (text ? `｜${p.textLabel}：${text}` : ''), text: text || undefined, unit: p.unit || '片', price: int(p.price), qty, temp: 'cookie', single: se.single ? true : undefined, photo: p.photo || undefined });
      } else if (p.category === 'canele') {
        const min = int(settings.canele?.singleMinBoxes, 1);
        if (qty < min) throw bad(`單一口味禮盒 ${min} 盒起訂`);
        lines.push({ type: 'product', productId: p.id, name: `${p.name}・單一口味禮盒`, detail: '每盒 6 顆・皆為相同口味', unit: '盒', price: int(p.price), qty, temp: 'frozen', photo: p.photo || p.card || undefined });
      } else {
        lines.push({ type: 'product', productId: p.id, name: p.name, unit: p.unit || '個', price: int(p.price), qty, temp: TEMP[p.category] || catsOf(settings).find((c) => c.id === p.category)?.temp || 'ambient', line: BUILT_IN.includes(p.category) ? undefined : p.category, photo: p.photo || p.card || undefined }); // line＝店主自己開的分類
      }
    } else if (it.type === 'canele-assorted') {
      const mode = (settings.canele?.modes || []).find((m) => m.id === it.mode);
      if (!mode) throw bad('綜合禮盒組合不正確');
      const ids = [...new Set(Array.isArray(it.flavors) ? it.flavors : [])];
      if (ids.length !== mode.flavors) throw bad(`綜合禮盒要選 ${mode.flavors} 種口味`);
      const fl = ids.map((id) => byId.get(id));
      if (fl.some((p) => !usable(p) || p.category !== 'canele')) throw bad('綜合禮盒裡有口味目前無法訂購');
      if (qty < mode.minBoxes) throw bad(`任選 ${mode.flavors} 種口味的綜合禮盒 ${mode.minBoxes} 盒起訂`);
      lines.push({
        type: 'canele-assorted', mode: mode.id, flavors: ids,
        name: `綜合口味禮盒（任選 ${mode.flavors} 種）`, detail: fl.map((p) => p.name).join('、') + `｜每種 ${mode.each} 顆`,
        unit: '盒', price: int(settings.canele.assortedPrice), qty, temp: 'frozen',
        photos: fl.map((p) => p.photo || p.card).filter(Boolean), // 綜合禮盒：每一種口味一張小圖
      });
    } else throw bad('購物車資料不正確');
  }
  const pieces = lines.filter((l) => l.temp === 'cookie').reduce((a, l) => a + l.qty, 0);
  const minPieces = int(settings.cookie?.minPieces, 1);
  if (pieces && pieces < minPieces && !lines.some((l) => l.single)) throw bad(`造型餅乾 ${minPieces} 片起訂（目前 ${pieces} 片），可以跨系列搭配`);
  for (const l of lines) { // 節慶活動打折：記下原價，訂單上看得到
    const cat = l.type === 'canele-assorted' ? 'canele' : byId.get(l.productId)?.category;
    if (eventCovers(ev, cat, l.type === 'canele-assorted' ? null : l.productId, l.price)) { l.listPrice = l.price; l.price = eventPrice(l.price, ev, l.type === 'canele-assorted' ? null : l.productId); }
    delete l.single; l.subtotal = l.price * l.qty; }
  const subtotal = lines.reduce((a, l) => a + l.subtotal, 0);
  const deliveryLines = lines.filter((l) => l.temp !== 'none');
  const deliverySubtotal = deliveryLines.reduce((a, l) => a + l.subtotal, 0);
  const catOf = (l) => (l.type === 'canele-assorted' ? 'canele' : byId.get(l.productId)?.category);
  const inEvent = (l) => eventShipCounts(ev, catOf(l), l.type === 'canele-assorted' ? null : l.productId);
  const countBoxes = (test) => deliveryLines.filter((l) => l.unit === '盒' && l.temp === 'frozen' && test(l)).reduce((a, l) => a + l.qty, 0);
  const shipBoxes = countBoxes(inEvent);
  const generalBoxes = countBoxes((l) => !inEvent(l) && !(settings.freeShipSkip || []).includes(catOf(l)));
  const shipping = calcShipping(deliveryLines, deliverySubtotal, settings, ev?.freeShipQty ? { name: ev.name, qty: ev.freeShipQty, boxes: shipBoxes } : null, generalBoxes);
  if (lines.some((l) => l.line === 'topup')) { // 疊加，不吃滿額／滿盒免運
    const opt = TOPUP_SHIP.find((o) => o.id === topupShip);
    if (!opt) throw bad('請選擇一元專區的配送方式（看不到選項的話，請重新整理頁面）');
    shipping.parts.push({ kind: 'topup', label: opt.label, units: 1, parcels: 1, fee: opt.fee });
    shipping.fee += opt.fee;
    shipping.label = shipping.parts.map((p) => p.label + (p.parcels > 1 ? `（${p.parcels} 件）` : '')).join('＋');
    shipping.topup = { ...opt };
  }
  const event = ev && lines.some((l) => l.listPrice) ? { id: ev.id, name: ev.name, pct: ev.pct } : undefined;
  return { lines, subtotal, shipping, needsDelivery: deliveryLines.length > 0, total: subtotal + shipping.fee, event };
}

async function checkDate(date, settings) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw bad(`請選擇${settings.dateLabel || '日期'}`);
  const today = twDate();
  if (date < addDays(today, int(settings.leadDays))) throw bad(`最早只能預約 ${addDays(today, int(settings.leadDays))}`);
  if (date > addDays(today, int(settings.maxDays, 60))) throw bad('日期太遠，請選近一點的日期');
  if ((settings.blockedDates || []).includes(date) || (settings.closedWeekdays || []).includes(weekday(date))) throw bad(`${date} 不接單，請換一天`);
}

async function fullDates(settings) {
  const max = int(settings.maxOrdersPerDay);
  if (!max) return [];
  const today = twDate();
  const rows = await queryAll({
    KeyConditionExpression: 'pk = :p AND sk BETWEEN :a AND :b',
    ExpressionAttributeValues: { ':p': 'DATE', ':a': today, ':b': addDays(today, int(settings.maxDays, 60)) },
  });
  return rows.filter((r) => (r.count || 0) >= max).map((r) => r.sk);
}

async function takeDateSlot(date, settings) {
  const max = int(settings.maxOrdersPerDay);
  const params = {
    TableName: TABLE, Key: { pk: 'DATE', sk: date },
    UpdateExpression: 'ADD #c :one', ExpressionAttributeNames: { '#c': 'count' }, ExpressionAttributeValues: { ':one': 1 },
  };
  if (max) { params.ConditionExpression = 'attribute_not_exists(#c) OR #c < :max'; params.ExpressionAttributeValues[':max'] = max; }
  try { await ddb.send(new UpdateCommand(params)); } catch (e) {
    if (e.name === 'ConditionalCheckFailedException') throw bad(`${date} 已經額滿，請換一天`);
    throw e;
  }
}
const releaseDateSlot = (date) => ddb.send(new UpdateCommand({
  TableName: TABLE, Key: { pk: 'DATE', sk: date }, UpdateExpression: 'ADD #c :m', ExpressionAttributeNames: { '#c': 'count' }, ExpressionAttributeValues: { ':m': -1 },
})).catch(() => {});

async function nextOrderNo() {
  const day = twDate().replace(/-/g, '').slice(2); // yymmdd
  const r = await ddb.send(new UpdateCommand({
    TableName: TABLE, Key: { pk: 'COUNTER', sk: day }, UpdateExpression: 'ADD n :one', ExpressionAttributeValues: { ':one': 1 }, ReturnValues: 'UPDATED_NEW',
  }));
  return `NT${day}${String(r.Attributes.n).padStart(3, '0')}`;
}

// ---------------------------------------------------------------- orders
const STATUS = {
  pending: '待付款', reported: '已匯款（待確認）', paid: '已付款', making: '製作中', shipped: '已出貨', done: '已完成', cancelled: '已取消',
};
const settled = o => ['paid', 'refunded'].includes(o.payment?.status);
const orderStatusLabel = o => o.status === 'paid' && o.payment?.status === 'refunded' ? '已退款' : STATUS[o.status] || o.status;
const paymentReceipt = o => o.payment?.status === 'refunded' ? '已全額退款' : o.payment?.refunded ? `已部分退款 $${o.payment.refunded}` : o.payment?.status === 'paid' ? '已付款 ✓' : '';
const netOrder = o => int(o.total) - int(o.payment?.refunded);
const PAY_LABEL = { linepay: 'LINE Pay', ecpay: '信用卡／Apple Pay', transfer: '銀行轉帳' };
function checkPayment(method, total, pub) {
  if (pub.payments[method] !== true) throw bad('這個付款方式目前不能用');
  if (method === 'ecpay' && total < 30) throw bad('信用卡付款至少需 NT$30，請改用銀行轉帳。');
}
const isTopupOnly = (o) => !!o.lines?.length && o.lines.every((l) => l.temp === 'none');
const noDay = (o) => o.shipping?.topup?.fee ? '宅配・日期另行確認' : '無需配送'; // 一元專區選了付費宅配：要寄，但沒有預約日
const orderDay = (o) => isTopupOnly(o) ? noDay(o) : dayOrNone(o.date);
const orderRecipient = (o, status) => o.user?.sub || o.statusLineId || (status === 'shipped' ? o.shippingLineId : undefined);
const shippingRecipient = (o) => orderRecipient(o, 'shipped');
// Keep shipping-only opt-ins valid when adding permission for all order updates.
const lineLinkCode = (o, shippingOnly) => o.token && crypto.createHmac('sha256', o.token).update((shippingOnly ? 'shipping-line:' : 'status-line:') + o.orderNo).digest('hex').slice(0, 32);

function publicOrder(o, settings) {
  const v = pick(o, ['orderNo', 'createdAt', 'status', 'lines', 'subtotal', 'shipping', 'total', 'date', 'note', 'contact', 'event']);
  v.statusLabel = orderStatusLabel(o);
  v.payment = pick(o.payment || {}, ['method', 'status', 'paidAt', 'refunded', 'last5', 'info', 'deadline']);
  v.payment.label = PAY_LABEL[o.payment?.method] || '';
  if (o.payment?.method === 'transfer' && settings) v.bank = settings.bank;
  v.adminMessage = o.adminMessage || '';
  v.shippingLineLinked = !!shippingRecipient(o);
  if (!v.shippingLineLinked && !['cancelled', 'done'].includes(o.status)) v.shippingLinkCode = lineLinkCode(o, true);
  v.statusLineLinked = !!orderRecipient(o);
  if (!v.statusLineLinked) v.statusLinkCode = lineLinkCode(o, false);
  return v;
}
// 訂單每一項的照片（11-24）：新訂單下單當時就記在訂單上；之前的訂單沒有記，用商品現在的照片補上（商品已經刪掉的就沒有圖）
let photoMap = null; // 這一個請求裡查過一次就夠
async function withPhotos(v) {
  const list = Array.isArray(v) ? v : [v];
  if (!list.some((o) => (o.lines || []).some((l) => (l.type === 'product' && !l.photo) || (l.type === 'canele-assorted' && !l.photos)))) return v;
  photoMap ||= new Map((await listProducts()).map((p) => [p.id, p.photo || p.card || '']));
  for (const o of list) {
    o.lines = (o.lines || []).map((l) => (l.type === 'product' && !l.photo && photoMap.get(l.productId) ? { ...l, photo: photoMap.get(l.productId) }
      : l.type === 'canele-assorted' && !l.photos ? { ...l, photos: (l.flavors || []).map((id) => photoMap.get(id)).filter(Boolean) } : l));
  }
  return v;
}
function adminOrder(o) {
  const history = (o.history || []).map(({ at, note, line }) => ({ at, note, notification: line?.result }));
  const shipping = (o.history || []).findLast(h => h.line?.status === 'shipped')?.line.result;
  const shippingNotification = shipping || (o.shippingNotice && (o.shippingNotice.accepted ? 'accepted' : 'unconfirmed'));
  return { ...publicOrder(o), ...pick(o, ['termsAgreedAt']), byShop: !!o.byShop, token: o.token, user: o.user, payment: o.payment, adminNote: o.adminNote || '', adminMessage: o.adminMessage || '', history,
    shippingNotification, lineUnconfirmed: history.some(h => h.notification === 'unconfirmed') || shippingNotification === 'unconfirmed' };
}

async function loadOrder(no, event, token) {
  const o = await get('ORDER', String(no || ''));
  if (!o) throw new HttpError(404, '找不到這筆訂單');
  if (token && token === o.token) return o;
  const u = await getUser(event).catch(() => null);
  if (u && o.user?.sub === u.sub) return o;
  if (u && isAdminOf(await getSettings(), u)) return o;
  throw new HttpError(403, '沒有權限看這筆訂單');
}

async function setOrder(no, fields, historyNote, previous) {
  const names = {}; const values = {}; const sets = [];
  let condition;
  let line;
  if (previous && (fields.status || fields.payment || fields.date)) {
    names['#s'] = 'status'; values[':previous'] = previous.status;
    condition = '#s = :previous';
    if (fields.payment && previous.payment) { names['#p'] = 'payment'; values[':payment'] = previous.payment; condition += ' AND #p = :payment'; }
    else if (previous.payment?.status) { names['#p'] = 'payment'; values[':payment'] = previous.payment.status; condition += ' AND #p.#s = :payment'; }
    if (previous.date) { names['#d'] = 'date'; values[':date'] = previous.date; condition += ' AND #d = :date'; }
    const changed = fields.status && fields.status !== previous.status;
    const confirmed = fields.payment?.status === 'paid' && previous.payment?.status !== 'paid';
    if (changed || confirmed) {
      const status = fields.status || previous.status;
      line = { key: crypto.randomUUID(), status, paymentOnly: !changed, result: orderRecipient(previous, status) ? 'unconfirmed' : 'unlinked' };
    }
  }
  Object.entries(fields).forEach(([k, v], i) => { names['#f' + i] = k; values[':v' + i] = v; sets.push(`#f${i} = :v${i}`); });
  if (historyNote) { names['#h'] = 'history'; values[':h'] = [{ at: new Date().toISOString(), note: historyNote, line }]; values[':e'] = []; sets.push('#h = list_append(if_not_exists(#h, :e), :h)'); }
  if (!sets.length) return get('ORDER', no);
  const expr = 'SET ' + sets.join(', ');
  const r = await ddb.send(new UpdateCommand({
    TableName: TABLE, Key: { pk: 'ORDER', sk: no }, UpdateExpression: expr, ConditionExpression: condition, ExpressionAttributeNames: names, ExpressionAttributeValues: values, ReturnValues: 'ALL_NEW',
  })).catch(e => { if (e.name === 'ConditionalCheckFailedException') throw new HttpError(409, '訂單已更新，請重新整理後再試'); throw e; });
  const order = r.Attributes;
  if (line) order.notificationResult = await deliverStatusNotice(order, order.history.length - 1).catch(() => 'unconfirmed');
  return order;
}

async function markPaid(o, detail, note, retry = true) {
  if (settled(o)) return o;
  const payment = { ...(o.payment || {}), ...detail, status: 'paid', paidAt: new Date().toISOString() };
  const status = ['pending', 'reported'].includes(o.status) ? 'paid' : o.status;
  let n;
  try { n = await setOrder(o.orderNo, { payment, status }, note, o); }
  catch (e) {
    if (e.status !== 409 || !retry) throw e;
    const fresh = (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: 'ORDER', sk: o.orderNo }, ConsistentRead: true }))).Item;
    if (!fresh) throw e;
    return markPaid(fresh, detail, note, false);
  }
  await notifyAdmins(`💰 已付款 ${o.orderNo}｜$${o.total}｜${PAY_LABEL[payment.method] || ''}｜${o.contact?.name || ''}${o.user?.name && o.user.name !== o.contact?.name ? `（LINE：${o.user.name}）` : ''}\n${adminLink(o.orderNo)}`, paidCard(o, payment)).catch(() => {});
  return n;
}

// optional: LINE Messaging API push (only when the OA has Messaging API enabled and a token is set)
// flex（12-02）：有格子的卡片訊息；LINE 不收（格式有問題）就改送一般文字，通知一定要到
async function pushTo(to, message, flex, retryKey = crypto.randomUUID()) {
  if (!env.LINE_MESSAGING_TOKEN || !to || !/^U[0-9a-f]{32}$/.test(to)) return; // only real LINE user IDs
  const send = (msg) => fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env.LINE_MESSAGING_TOKEN}`, 'X-Line-Retry-Key': retryKey },
    body: JSON.stringify({ to, messages: [msg] }), signal: AbortSignal.timeout(3500),
  });
  const text = { type: 'text', text: message.slice(0, 4900) };
  const first = flex ? { type: 'flex', altText: message.split('\n')[0].slice(0, 300), contents: flex } : text;
  let r = await send(first).catch(() => null);
  if (!r || r.status >= 500) r = await send(first);
  if (flex && r.status === 400) { console.log(JSON.stringify({ flexRejected: r.status, error: (await r.text()).slice(0, 200) })); r = await send(text); }
  // one log line per notification (no message text): to whom (masked), what kind, LINE's answer
  console.log(JSON.stringify({ push: to.slice(0, 5) + '…' + to.slice(-4), kind: message.split('\n')[0].slice(0, 20), status: r.status, error: r.ok ? undefined : (await r.text()).slice(0, 160) }));
  return r.ok || (r.status === 409 && !!r.headers.get('x-line-accepted-request-id'));
}

function buyerStatusMessage(o, status, paymentOnly = false) {
  const note = o.adminMessage;
  const paid = o.payment?.status === 'paid';
  const headline = status === 'paid' && o.payment?.status === 'refunded' ? '這筆訂單已全額退款' : paymentOnly ? '已確認收到款項（付款成功）' : BUYER_STATUS[status];
  const message = `${headline}｜${o.orderNo}${paid && !paymentOnly && status !== 'paid' ? '\n付款：已確認收到款項' : ''}${note ? '\n店家留言：' + note : ''}${status === 'cancelled' ? '\n有問題可直接在這個聊天室留言。' : ''}`;
  return { message, card: custStatusCard(o, status, note, paid, paymentOnly) };
}

async function deliverStatusNotice(o, index) {
  const line = o.history[index].line;
  const to = orderRecipient(o, line.status);
  if (!to) return 'unlinked';
  if (line.result === 'accepted') return 'accepted';
  const path = `#h[${index}].#l`;
  const params = { TableName: TABLE, Key: { pk: 'ORDER', sk: o.orderNo },
    ExpressionAttributeNames: { '#h': 'history', '#l': 'line', '#k': 'key', '#r': 'result' } };
  // Start LINE's 24-hour retry window on the first attempt, including when guests connect later.
  let attempt;
  try {
    const r = await ddb.send(new UpdateCommand({ ...params,
      UpdateExpression: `SET ${path}.startedAt = if_not_exists(${path}.startedAt, :now), ${path}.#r = :pending`,
      ConditionExpression: `${path}.#k = :key AND ${path}.#r <> :ok`,
      ExpressionAttributeValues: { ':key': line.key, ':now': Date.now(), ':pending': 'unconfirmed', ':ok': 'accepted' }, ReturnValues: 'ALL_NEW' }));
    attempt = r.Attributes.history[index].line;
  } catch (e) {
    if (e.name !== 'ConditionalCheckFailedException') throw e;
    const fresh = (await ddb.send(new GetCommand({ TableName: TABLE, Key: params.Key, ConsistentRead: true }))).Item?.history?.[index]?.line;
    line.result = fresh?.key === line.key && fresh.result === 'accepted' ? 'accepted' : 'unconfirmed';
    return line.result;
  }
  line.result = 'unconfirmed';
  if (Date.now() - attempt.startedAt >= 24 * 3600e3) return line.result;
  const { message, card } = line.status === 'refunded'
    ? { message: `訂單 ${o.orderNo} 已辦理信用卡退款 $${line.amount}，累計退款 $${line.total}。實際入帳時間依發卡銀行作業為準。` }
    : buyerStatusMessage(o, line.status, line.paymentOnly);
  if (await pushTo(to, message, card, line.key)) {
    await ddb.send(new UpdateCommand({ ...params, UpdateExpression: `SET ${path}.#r = :ok`, ConditionExpression: `${path}.#k = :key`,
      ExpressionAttributeValues: { ':ok': 'accepted', ':key': line.key } }));
    line.result = 'accepted';
  }
  return line.result;
}

// Orders already shipped before transition-specific receipts were introduced.
async function sendShippingNotice(o) {
  if (!shippingRecipient(o)) return 'unlinked';
  if (o.shippingNotice?.accepted) return 'accepted';
  if (!env.LINE_MESSAGING_TOKEN) return 'unconfirmed';
  // Both the admin save and a guest connecting LINE can reach here. Share one LINE retry key per shipment.
  const key = { pk: 'ORDER', sk: o.orderNo };
  const { Attributes: current } = await ddb.send(new UpdateCommand({
    TableName: TABLE, Key: key, UpdateExpression: 'SET shippingNotice = if_not_exists(shippingNotice, :attempt)',
    ConditionExpression: '#s = :shipped', ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':shipped': 'shipped', ':attempt': { key: crypto.randomUUID(), at: Date.now() } }, ReturnValues: 'ALL_NEW',
  }));
  const attempt = current.shippingNotice;
  if (attempt.accepted) return 'accepted';
  if (Date.now() - attempt.at >= 24 * 3600e3) return 'unconfirmed'; // LINE forgets retry keys after 24 hours
  const note = current.adminMessage;
  const paid = current.payment?.status === 'paid';
  const message = `📦 您的訂單已出貨｜${current.orderNo}${paid ? '\n付款：已確認收到款項' : ''}${note ? '\n店家留言：' + note : ''}`;
  const accepted = await pushTo(shippingRecipient(current), message, custStatusCard(current, 'shipped', note, paid), attempt.key);
  if (!accepted) return 'unconfirmed';
  await ddb.send(new UpdateCommand({ TableName: TABLE, Key: key, UpdateExpression: 'SET shippingNotice.accepted = :yes',
    ConditionExpression: 'shippingNotice.#k = :key', ExpressionAttributeNames: { '#k': 'key' }, ExpressionAttributeValues: { ':yes': true, ':key': attempt.key } }));
  return 'accepted';
}
async function notifyAdmins(message, flex) {
  if (!env.LINE_MESSAGING_TOKEN) return;
  const s = await getSettings();
  const ids = new Set([...OWNER_IDS, ...(s.admins || []).map((a) => a.sub)]);
  await Promise.all([...ids].map((id) => pushTo(id, message, flex).catch(() => {})));
}

// ---------------------------------------------------------------- LINE 官方帳號自動回覆（Messaging API webhook）
// 客人在聊天室傳訂單編號 → 自動回目前狀態；傳「訂單／查詢／進度」→ 回這個 LINE 帳號最近的訂單。其他訊息不回（留給店家聊天）。
async function lineReply(replyToken, textMsg, flex) {
  if (!env.LINE_MESSAGING_TOKEN || !replyToken) return;
  const send = (msgs) => fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env.LINE_MESSAGING_TOKEN}` },
    body: JSON.stringify({ replyToken, messages: msgs }),
  });
  const text = { type: 'text', text: textMsg.slice(0, 4900) };
  let r = null;
  try { r = await send(flex ? [{ type: 'flex', altText: textMsg.split('\n')[0].slice(0, 300), contents: flex.contents }, ...(flex.after ? [{ type: 'text', text: flex.after }] : [])] : [text]); } catch (e) { if (!flex) throw e; }
  if (flex && !r?.ok) { const r2 = await send([text]).catch(() => null); console.log(JSON.stringify({ replyFlexRejected: r?.status || 'network', error: r ? (await r.text()).slice(0, 200) : undefined, textRetry: r2?.status || 'network' })); } // 卡片被退（還沒用掉回覆權）就改回文字
}
const carousel = (cards) => { const c = cards.filter(Boolean); return c.length === 1 ? c[0] : { type: 'carousel', contents: c }; };
const twDay = (ymd) => { const d = new Date(ymd + 'T00:00:00Z'); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${'日一二三四五六'[d.getUTCDay()]}）`; };
function payLine(o) {
  if (o.payment?.refunded) return '付款：' + paymentReceipt(o);
  if (o.status === 'cancelled') return '';
  if (o.payment?.status === 'paid') return '付款：已確認收到 ✓';
  if (o.status === 'reported') return `付款：已收到您的匯款回報（末五碼 ${o.payment.last5}），店家確認中`;
  if (o.payment?.method === 'transfer') return `付款：請匯款 $${o.total}，再到訂單頁回報帳號末五碼`;
  return '付款：尚未完成';
}
function statusText(o, mine) {
  if (!mine) return `📦 ${o.orderNo}
目前狀態：${orderStatusLabel(o)}`; // not this LINE account's order: status only, no personal details
  return [`📦 ${o.orderNo}`, `目前狀態：${orderStatusLabel(o)}`, payLine(o), `希望到貨：${orderDay(o)}`, `合計：$${o.total}`, o.adminMessage ? `店家留言：${o.adminMessage}` : ''].filter(Boolean).join('\n');
}
async function subscribeToOrder(ev, no, code, shippingOnly) {
  const uid = ev.source?.userId;
  if (ev.source?.type !== 'user' || !/^U[0-9a-f]{32}$/.test(uid || '')) return;
  const o = (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: 'ORDER', sk: no }, ConsistentRead: true }))).Item;
  const invalid = '無法開啟這筆訂單的通知。請回到訂單頁，再按「用 LINE 接收訂單通知」。';
  if (!o || lineLinkCode(o, shippingOnly) !== code) return lineReply(ev.replyToken, invalid);
  let current;
  try {
    const res = await ddb.send(new UpdateCommand({
      TableName: TABLE, Key: { pk: 'ORDER', sk: no }, UpdateExpression: 'SET #subscriber = :uid',
      ConditionExpression: '#t = :token AND attribute_not_exists(#u.#sub) AND (attribute_not_exists(shippingLineId) OR shippingLineId = :uid) AND (attribute_not_exists(statusLineId) OR statusLineId = :uid)',
      ExpressionAttributeNames: { '#t': 'token', '#u': 'user', '#sub': 'sub', '#subscriber': shippingOnly ? 'shippingLineId' : 'statusLineId' },
      ExpressionAttributeValues: { ':token': o.token, ':uid': uid }, ReturnValues: 'ALL_NEW',
    }));
    current = res.Attributes;
  } catch (e) {
    if (e.name !== 'ConditionalCheckFailedException') throw e;
    return lineReply(ev.replyToken, invalid);
  }
  const index = (current.history || []).findLastIndex(h => h.line && !h.line.paymentOnly &&
    (h.line.status === current.status || (!shippingOnly && h.line.status === 'refunded')));
  if (index >= 0 && (!shippingOnly || current.status === 'shipped')) {
    if (await deliverStatusNotice(current, index).catch(() => 'unconfirmed') === 'accepted') return;
    return lineReply(ev.replyToken, `訂單 ${no} 目前為「${STATUS[current.status]}」，請回到訂單頁查看明細。`);
  }
  if (current.status === 'shipped') {
    if (current.shippingNotice?.accepted || await sendShippingNotice(current).catch(() => 'unconfirmed') === 'accepted') return;
    return lineReply(ev.replyToken, `LINE 尚未確認訂單 ${no} 的出貨通知。請回到訂單頁查看配送資訊。`);
  }
  if (shippingOnly) return lineReply(ev.replyToken, `已開啟訂單 ${no} 的出貨通知。出貨時，我們會在這個聊天室通知您。請將本帳號加入好友，以便收到通知。`);
  const { message, card } = buyerStatusMessage(current, current.status);
  await lineReply(ev.replyToken, `已開啟 LINE 訂單通知\n${message}`, { contents: card });
}
async function lineWebhook(event) {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  const sig = String(event.headers?.['x-line-signature'] || '');
  const good = crypto.createHmac('sha256', env.LINE_MESSAGING_SECRET || 'unset').update(raw).digest('base64');
  if (!env.LINE_MESSAGING_SECRET || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return text(401, 'bad signature');
  let body; try { body = JSON.parse(raw || '{}'); } catch { return text(400, 'bad body'); }
  for (const ev of body.events || []) {
    try {
      if (ev.type !== 'message' || ev.message?.type !== 'text' || !ev.replyToken) continue;
      const msg = String(ev.message.text || ''); const uid = ev.source?.userId;
      const subscribe = /^開啟(出貨|訂單)通知\s+(NT\d{9,})\s+([a-f0-9]{32})$/.exec(msg.trim());
      if (subscribe) {
        try { await subscribeToOrder(ev, subscribe[2], subscribe[3], subscribe[1] === '出貨'); }
        catch (e) { console.error('shipping subscription', e.name); return text(503, 'try again'); }
        continue;
      }
      const nos = [...new Set(msg.toUpperCase().replace(/\s/g, '').match(/NT\d{9}/g) || [])].slice(0, 3);
      if (nos.length) {
        const parts = [];
        const asAdmin = isAdminOf(await getSettings(), uid ? { sub: uid } : null);
        for (const no of nos) {
          const o = await get('ORDER', no);
          parts.push(!o ? `📦 ${no}\n找不到這筆訂單，請確認編號是否正確` : asAdmin ? `${statusText(o, true)}\n客人：${o.contact?.name || ''} ${o.contact?.phone || ''}\n後台：${adminLink(o.orderNo)}` : statusText(o, !!uid && o.user?.sub === uid));
        }
        if (!asAdmin) parts.push(`完整明細：官網「我的訂單」輸入訂單編號＋手機\n${SITE_URL}orders.html\n（有其他問題直接留言，店家看到會盡快回覆 ♡）`);
        const os = await Promise.all(nos.map((no) => get('ORDER', no)));
        const cards = os.map((o) => lookupCard(o, { mine: !!o && !!uid && o.user?.sub === uid, admin: asAdmin }));
        await lineReply(ev.replyToken, parts.join('\n\n'), cards.some(Boolean) && cards.every(Boolean) ? { contents: carousel(cards), after: asAdmin ? '' : '完整明細：官網「我的訂單」輸入訂單編號＋手機（有其他問題直接留言，店家看到會盡快回覆 ♡）' } : undefined);
      } else if (/訂單|查詢|進度|出貨了嗎|寄出/.test(msg)) {
        const mine = uid ? await queryAll({ IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': `USER#${uid}` }, ScanIndexForward: false }) : [];
        const recent = mine.filter((o) => o.status !== 'cancelled').slice(0, 3);
        await lineReply(ev.replyToken, recent.length
          ? `您最近的訂單：\n\n${recent.map((o) => statusText(o, true)).join('\n\n')}\n\n完整明細：${SITE_URL}orders.html`
          : `想查訂單進度，請直接傳「訂單編號」給我們（例如 NT261118006），會自動回覆目前狀態 ♡\n也可以到官網「我的訂單」用訂單編號＋手機查詢：\n${SITE_URL}orders.html`, recent.length ? { contents: carousel(recent.map((o) => lookupCard(o, { mine: true }))) } : undefined);
      }
    } catch (e) { console.error('webhook event', e.message); }
  }
  return text(200, 'OK');
}

// 新訂單的 LINE 訊息（12-02 店主：要整齊、好讀）：上面是誰、哪天、怎麼付；中間商品照種類／系列分組；下面是金額
const SEP = '━━━━━━━━━━━━';
function orderSummaryText(o, { title = '🧾 新訂單' } = {}) {
  const $ = (n) => '$' + Number(n || 0).toLocaleString('en-US');
  const paid = paymentReceipt(o) || (o.payment?.method === 'transfer' ? '待匯款' : '待付款');
  const out = [`${title} ${o.orderNo}`, SEP, `📅 到貨　${orderDay(o)}`, `👤 收件　${o.contact?.name || ''}`, `📞 電話　${o.contact?.phone || ''}`, `💳 付款　${PAY_LABEL[o.payment?.method] || ''}・${paid}`, SEP];
  const lines = o.lines || [];
  const item = (l, name = l.name) => `　・${name} ×${l.qty}`;
  const extra = (t) => (t ? [`　　└ ${t}`] : []);
  // 造型餅乾：照系列分組（系列名在 detail 的「｜」前面，客人填的字在後面）
  const cookies = lines.filter((l) => l.temp === 'cookie');
  if (cookies.length) {
    out.push(`🍪 造型餅乾　共 ${cookies.reduce((a, l) => a + l.qty, 0)} 片`);
    const groups = new Map();
    for (const l of cookies) { const [se, ...rest] = String(l.detail || '').split('｜'); if (!groups.has(se)) groups.set(se, []); groups.get(se).push([l, rest.join('｜')]); }
    for (const [se, ls] of groups) { out.push('', `▍${se || '其他'}`); for (const [l, t] of ls) out.push(item(l), ...extra(t)); }
  }
  const block = (head, ls, fmt) => { if (!ls.length) return; if (cookies.length || out[out.length - 1] !== SEP) out.push(''); out.push(head); for (const l of ls) out.push(...fmt(l)); };
  block('🍮 可麗露', lines.filter((l) => l.temp === 'frozen' && !l.line), (l) => (l.type === 'canele-assorted'
    ? [item(l, l.name.replace(/（任選 (\d) 種）/, '・任選$1種')) + ' 盒', ...extra(String(l.detail || '').replace('｜', '・'))] : [item(l, l.name.replace('・單一口味禮盒', '')) + ' 盒']));
  block('🍬 馬林糖', lines.filter((l) => l.temp !== 'cookie' && l.temp !== 'frozen' && !l.line), (l) => [item(l) + ` ${l.unit || ''}`.trimEnd()]);
  block('🧁 其他', lines.filter((l) => l.line), (l) => [item(l) + ` ${l.unit || ''}`.trimEnd()]);
  if (out[out.length - 1] !== SEP) out.push(SEP);
  out.push(`商品　${$(o.subtotal)}`, `運費　${$(o.shipping?.fee)}`, ...(o.shipping?.topup ? [`　含一元專區配送：${o.shipping.topup.label} ${$(o.shipping.topup.fee)}`] : []), `合計　${$(o.total)}`);
  if (o.note) out.push('', `📝 備註：${lineNote(o.note)}`);
  return out.join('\n');
}
// 卡片上的字全部大一級（12-02 店主：字太小）。沒寫大小的字原本是 sm
const BIGGER = { xxs: 'xs', xs: 'sm', sm: 'md', md: 'lg', lg: 'xl', xl: 'xxl', xxl: '3xl', '3xl': '4xl' };
const bigger = (n) => { if (!n || typeof n !== 'object') return n; if (Array.isArray(n)) return n.map(bigger);
  const o = Object.fromEntries(Object.entries(n).map(([k, v]) => [k, typeof v === 'object' ? bigger(v) : v]));
  if (o.type === 'text') o.size = BIGGER[o.size || 'md'] || o.size; return o; };
// 簡單的格子卡片（付款通知用）：標題列＋「項目｜內容」一列一列＋說明＋按鈕
// 卡片上的字不能長按複製（LINE 的限制）：放一顆「複製文字」，按一下整段文字進剪貼簿（12-02 店主：要能複製）
const copyBtn = (text, label = '📋 複製文字') => ({ type: 'button', style: 'secondary', height: 'sm', margin: 'sm', action: { type: 'clipboard', label, clipboardText: String(text || '').slice(0, 1000) } });
function infoCard({ title, sub, color = '#7a4128', rows = [], note, button, hero, extra = [], copy }) {
  const T = (text, x = {}) => ({ type: 'text', text: String(text ?? '') || ' ', size: 'sm', color: '#3b2216', wrap: true, ...x });
  return bigger({
    type: 'bubble', size: 'giga',
    header: { type: 'box', layout: 'vertical', backgroundColor: color, paddingAll: '16px', contents: [T(title, { color: '#ffffff', size: 'md', weight: 'bold' }), ...(sub ? [T(sub, { color: '#ffffff', size: 'xl', weight: 'bold' })] : [])] },
    ...(hero && /^https:\/\//.test(hero) ? { hero: { type: 'image', url: hero, size: 'full', aspectRatio: '4:3', aspectMode: 'cover' } } : {}),
    body: { type: 'box', layout: 'vertical', paddingAll: '16px', spacing: 'md', contents: [
      ...rows.filter(Boolean).map(([label, value, x = {}]) => ({ type: 'box', layout: 'horizontal', spacing: 'md', contents: [T(label, { color: '#9a7b6c', flex: 3 }), T(value, { flex: 6, weight: 'bold', ...x })] })),
      ...extra,
      ...(note ? [{ type: 'separator', margin: 'lg', color: '#ead7cc' }, T(note, { margin: 'lg', color: '#6e4a39' })] : []),
    ] },
    ...(button || copy ? { footer: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [...(button ? [{ type: 'button', style: 'primary', color, height: 'sm', action: { type: 'uri', label: button.label, uri: button.uri } }] : []), ...(copy ? [copyBtn(copy)] : [])] } } : {}),
  });
}
const telAction = (phone) => (String(phone || '').replace(/\D/g, '').length >= 8 ? { action: { type: 'uri', label: 'call', uri: `tel:${String(phone).replace(/[^\d+]/g, '')}` } } : {});
// 付款通知的卡片（markPaid、客人回報已轉帳用）
const paidCard = (o, payment) => infoCard({ title: '💰 已付款', sub: o.orderNo, color: '#3f7d4e', button: { label: '打開後台看這筆', uri: adminLink(o.orderNo) },
    rows: [['金額', `$${Number(o.total || 0).toLocaleString('en-US')}`, { size: 'lg', color: '#3f7d4e' }], ['付款方式', PAY_LABEL[payment.method] || ''], ['客人', `${o.contact?.name || ''}${o.user?.name && o.user.name !== o.contact?.name ? `（LINE：${o.user.name}）` : ''}` || '（未填）'],
      ['電話', o.contact?.phone || '', { color: '#7a4128', ...telAction(o.contact?.phone) }], ['到貨', orderDay(o)]] });
const transferCard = (o, who, last5) => infoCard({ title: '🏦 客人回報已轉帳', sub: o.orderNo, color: '#b45309', button: { label: '確認收款（打開後台）', uri: adminLink(o.orderNo) },
          rows: [['金額', `$${Number(o.total || 0).toLocaleString('en-US')}`, { size: 'lg', color: '#b45309' }], ['帳號末五碼', last5, { size: 'lg' }], ['客人', who || '（未填）'], ['電話', o.contact?.phone || '', { color: '#7a4128', ...telAction(o.contact?.phone) }]],
          note: '請到網銀確認錢已入帳，再到後台按「確認已收到款項」。' });
// 12-02 其他通知也都是卡片（店主：全部改成格子）
const money$ = (n) => '$' + Number(n || 0).toLocaleString('en-US');
const dayOrNone = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? twDay(d) : '（未定）');
const contactCard = ({ name, reply, message }) => infoCard({ title: '💌 網站「聯絡我們」新留言', color: '#94563a', copy: `稱呼：${name || '（未填）'}\n聯絡方式：${reply}\n\n${message}`,
  rows: [['稱呼', name || '（未填）'], ['聯絡方式', reply, { color: '#7a4128', ...telAction(/^[0-9+\-() ]+$/.test(reply) ? reply : '') }]], note: message });
const inquiryCard = (q) => infoCard({ title: '🎨 客製詢問', sub: q.no, color: '#94563a', copy: inquirySummary(q), // 不放照片：客人上傳的常是 webp，LINE 卡片顯示不出來；按鈕打開後台看照片
 
  rows: [['用途', q.purpose], q.date ? ['希望收到', dayOrNone(q.date)] : null, q.qty ? ['數量', `約 ${q.qty} 片`] : null,
    ['客人', `${q.contact?.name || ''}${q.user?.name ? `（LINE：${q.user.name}）` : ''}`], ['電話', q.contact?.phone || '', { color: '#7a4128', ...telAction(q.contact?.phone) }],
    q.text ? ['餅乾上的字', q.text] : null, ['參考照片', `${(q.photos || []).length} 張`]],
  note: `圖案：${String(q.design || '').slice(0, 300)}`, button: { label: '打開後台看照片', uri: `${ADMIN_URL}?inq=${q.no}` } });
// 給客人的：付款成功、狀態更新、取消（按鈕連到他自己的訂單頁）
const custButton = (o) => (o.token ? { label: '查看我的訂單', uri: orderPage(SITE_URL, o) } : undefined);
const custPaidCard = (o) => infoCard({ title: '✅ 付款成功', sub: o.orderNo, color: '#3f7d4e', button: custButton(o),
  rows: [['金額', money$(o.total), { color: '#3f7d4e' }], ['到貨日', orderDay(o)]], note: isTopupOnly(o) ? '已收到您的補差額，謝謝您 ♡' : '我們已確認收到款項，會依預約日期為您製作 ♡' });
const BUYER_STATUS = { pending: '您的訂單待付款', reported: '已收到匯款回報，待店家確認', paid: '已確認收到款項（付款成功）', making: '您的訂單製作中', shipped: '您的訂單已出貨', done: '您的訂單已完成', cancelled: '您的訂單已由店家取消' };
const custStatusCard = (o, status, note, paymentConfirmed = false, paymentOnly = false) => {
  const shipped = status === 'shipped';
  const button = !o.user?.sub ? { label: '查詢訂單', uri: SITE_URL + 'orders.html' } : custButton(o);
  return infoCard({ title: shipped && !paymentOnly ? '📦 N.T Cookie 出貨通知' : 'N.T Cookie 訂單通知', sub: status === 'paid' && o.payment?.status === 'refunded' ? '這筆訂單已全額退款' : paymentOnly ? BUYER_STATUS.paid : BUYER_STATUS[status], color: '#7a4128', button,
    rows: [['訂單編號', o.orderNo], paymentOnly ? ['目前狀態', STATUS[status]] : null,
      (paymentOnly || status === 'paid') && o.total != null ? ['訂單金額', money$(o.total)] : null,
      paymentConfirmed && status !== 'paid' && !paymentOnly ? ['付款', '已確認收到款項'] : null, ['希望到貨日', orderDay(o)], note ? ['店家留言', note] : null],
    note: status === 'cancelled' ? '如有任何問題，請直接在這個聊天室留言。' : undefined });
};
const custCancelCard = (o, note) => infoCard({ title: '訂單已取消', sub: o.orderNo, color: '#8a6d62',
  rows: [note ? ['店家說明', note] : null], note: '很抱歉，這筆訂單已由店家取消。有任何問題，直接在這個聊天室留言就可以了 ♡' });
// 聊天室查訂單的自動回覆：一筆一張卡（最多 3 張，左右滑）
const lookupCard = (o, { mine, admin }) => (!o ? null : infoCard({ title: '📦 訂單查詢', sub: o.orderNo, color: '#7a4128',
  rows: [['目前狀態', orderStatusLabel(o), { color: '#7a4128' }], ...(mine || admin ? [['付款', payLine(o).replace(/^付款：/, '') || '—'], ['到貨日', orderDay(o)], ['合計', money$(o.total)],
    o.adminMessage ? ['店家留言', o.adminMessage] : null] : []), ...(admin ? [['客人', o.contact?.name || ''], ['電話', o.contact?.phone || '', { color: '#7a4128', ...telAction(o.contact?.phone) }]] : [])],
  button: admin ? { label: '打開後台看這筆', uri: adminLink(o.orderNo) } : mine && o.token ? custButton(o) : { label: '查看完整明細', uri: `${SITE_URL}orders.html` } }));
// 每天的出貨提醒（給負責人）
function digestTitles(target, onTime, late, days) {
  const span = days === 14 ? '兩週' : `${days} 天`;
  return { due: `${days === 0 ? '今天' : span + '後'} ${twDay(target)} 要收到包裹：${onTime.length} 件`,
    late: `新進來、${span}內就要收到：${late.length} 件` };
}
function digestCard(today, target, onTime, late, titles = digestTitles(target, onTime, late, DEFAULT_SETTINGS.shippingReminderDays)) {
  const T = (text, x = {}) => ({ type: 'text', text: String(text ?? '') || ' ', size: 'sm', color: '#3b2216', wrap: true, ...x });
  const one = (o, withDate) => { const paid = o.payment?.status === 'paid'; const st = paymentReceipt(o) || (o.status === 'reported' ? '匯款待確認' : '還沒付款');
    return { type: 'box', layout: 'vertical', margin: 'md', paddingAll: '10px', backgroundColor: '#fbf3ee', cornerRadius: '8px', action: { type: 'uri', label: 'open', uri: adminLink(o.orderNo) }, contents: [
      { type: 'box', layout: 'horizontal', contents: [T(o.orderNo, { weight: 'bold', flex: 5 }), T(o.contact?.name || '', { flex: 4, align: 'end' })] },
      ...(withDate ? [T(`📅 ${dayOrNone(o.date)}`, { size: 'xs', color: '#7a4128', margin: 'xs' })] : []),
      T((o.lines || []).map((l) => `${l.name}×${l.qty}`).join('、').slice(0, 90), { size: 'xs', color: '#6e4a39', margin: 'xs' }),
      { type: 'box', layout: 'horizontal', margin: 'xs', contents: [T(money$(o.total), { weight: 'bold' }), T(st, { align: 'end', weight: 'bold', color: paid ? '#3f7d4e' : '#b45309' })] }] }; };
  const sec = (title, list, withDate) => (list.length ? [T(title, { weight: 'bold', color: '#7a4128', margin: 'lg' }), ...list.slice(0, 15).map((o) => one(o, withDate)), ...(list.length > 15 ? [T(`還有 ${list.length - 15} 件，請到後台看`, { size: 'xs', color: '#9a7b6c', margin: 'sm' })] : [])] : []);
  return bigger({ type: 'bubble', size: 'giga',
    header: { type: 'box', layout: 'vertical', backgroundColor: '#7a4128', paddingAll: '16px', contents: [T('🔔 出貨提醒', { color: '#ffffff', size: 'md', weight: 'bold' }), T(`${twDay(today)}`, { color: '#ffffff', size: 'xs' })] },
    body: { type: 'box', layout: 'vertical', paddingAll: '16px', contents: [...sec(titles.due, onTime, false), ...sec(titles.late, late, true)] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [{ type: 'button', style: 'primary', color: '#7a4128', height: 'sm', action: { type: 'uri', label: '打開後台', uri: ADMIN_URL } }] } });
}
// 「複製訂單文字」的精簡版（12-03 店主：只要訂單編號、收件資料、每個系列幾片；其他點後台看，不然筆記太大張）
function copyText(o) {
  const paid = paymentReceipt(o) || (o.payment?.method === 'transfer' ? '待匯款' : '待付款');
  const SEPc = '━━━━━━━━━━━━';
  const out = [`🧾 訂單 ${o.orderNo}`, SEPc, `📅 到貨　${orderDay(o)}`, `👤 收件　${o.contact?.name || ''}`, `📞 電話　${o.contact?.phone || ''}`, `💳 付款　${PAY_LABEL[o.payment?.method] || ''}・${paid}`, SEPc];
  const lines = o.lines || []; const sum = (ls) => ls.reduce((a, l) => a + int(l.qty), 0);
  const cookies = lines.filter((l) => l.temp === 'cookie');
  if (cookies.length) {
    const by = new Map(); for (const l of cookies) { const se = String(l.detail || '').split('｜')[0] || '其他'; by.set(se, (by.get(se) || 0) + int(l.qty)); }
    out.push(`🍪 造型餅乾　共 ${sum(cookies)} 片`, '', ...[...by].map(([se, n]) => `▍${se} x ${n}`));
  }
  const block = (head, unit, ls, nameOf) => { if (!ls.length) return; if (out[out.length - 1] !== SEPc) out.push(''); const by = new Map(); for (const l of ls) by.set(nameOf(l), (by.get(nameOf(l)) || 0) + int(l.qty));
    out.push(`${head}　共 ${sum(ls)} ${unit}`, '', ...[...by].map(([n, q]) => `▍${n} x ${q}`)); };
  block('🍮 可麗露', '盒', lines.filter((l) => l.temp === 'frozen' && !l.line), (l) => (l.type === 'canele-assorted' ? l.name.replace(/（任選 (\d) 種）/, '・任選$1種') : l.name.replace('・單一口味禮盒', '')));
  block('🍬 馬林糖', '件', lines.filter((l) => l.temp !== 'cookie' && l.temp !== 'frozen' && !l.line), (l) => `${l.name}${l.unit ? `（${l.unit}）` : ''}`);
  block('🧁 其他', '件', lines.filter((l) => l.line), (l) => `${l.name}${l.unit ? `（${l.unit}）` : ''}`);
  out.push(SEPc);
  return out.join('\n');
}
// 貼到筆記用的收件資料（12-02 店主自己筆記的寫法：日期、收件人、手機、地址，一項一行）
const shipBlock = (o) => { const d = /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? new Date(o.date + 'T00:00:00Z') : null;
  return [d ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${'日一二三四五六'[d.getUTCDay()]}）` : isTopupOnly(o) ? noDay(o) : '到貨日未定', '收件人', o.contact?.name || '', '手機', o.contact?.phone || '', ...(o.contact?.address ? ['地址', o.contact.address] : [])].join('\n'); };
// 同一張訂單的「格子」版（LINE Flex 卡片）：給店家的通知用。客人自己傳的那則照舊是文字（orderSummaryText）
function orderFlex(o, { title = '新訂單' } = {}) {
  const $ = (n) => '$' + Number(n || 0).toLocaleString('en-US');
  const BROWN = '#7a4128'; const INK = '#3b2216'; const GRAY = '#9a7b6c'; const LINE = '#ead7cc';
  const T = (text, x = {}) => ({ type: 'text', text: String(text ?? '') || ' ', size: 'sm', color: INK, wrap: true, ...x });
  const row = (label, value, x = {}) => ({ type: 'box', layout: 'horizontal', spacing: 'md', contents: [T(label, { color: GRAY, flex: 2 }), T(value, { flex: 6, weight: 'bold', ...x })] });
  const paid = o.payment?.status === 'paid';
  const payText = `${PAY_LABEL[o.payment?.method] || ''}・${paymentReceipt(o) || (o.payment?.method === 'transfer' ? '待匯款' : '待付款')}`;
  const date = orderDay(o);
  const sep = { type: 'separator', margin: 'lg', color: LINE };
  const itemRow = (name, qty, amount, sub) => ({ isItem: true, type: 'box', layout: 'vertical', margin: 'sm', contents: [
    { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [T(name, { flex: 6, weight: 'bold' }), T(`×${qty}`, { flex: 2, align: 'end', color: INK, weight: 'bold' }), T($(amount), { flex: 4, align: 'end', color: INK, weight: 'bold' })] },
    ...(sub ? [T(`└ ${sub}`, { size: 'sm', color: BROWN, margin: 'xs', weight: 'bold' })] : [])] });
  const head = (text) => T(text, { weight: 'bold', color: BROWN, margin: 'lg', size: 'md' });
  const lines = o.lines || []; const items = [];
  // 品項之間一條很淡的細線（12-02 店主：淡淡的線比較好讀；LINE 卡片不能畫虛線）
  const addItem = (row) => { if (items.length && items[items.length - 1].isItem) items.push({ type: 'separator', margin: 'sm', color: '#f3e7df' }); items.push(row); };
  const amt = (l) => int(l.subtotal, int(l.price) * int(l.qty));
  const cookies = lines.filter((l) => l.temp === 'cookie');
  if (cookies.length) {
    items.push(T(`🍪 造型餅乾　共 ${cookies.reduce((a, l) => a + l.qty, 0)} 片`, { weight: 'bold', margin: 'lg', size: 'lg' }));
    const groups = new Map(); for (const l of cookies) { const [se, ...rest] = String(l.detail || '').split('｜'); if (!groups.has(se)) groups.set(se, []); groups.get(se).push([l, rest.join('｜')]); }
    for (const [se, ls] of groups) { items.push(head(`▍${se || '其他'}`)); for (const [l, t] of ls) addItem(itemRow(l.name, l.qty, amt(l), t)); }
  }
  const block = (title2, ls, nameOf, subOf) => { if (!ls.length) return; items.push(T(title2, { weight: 'bold', margin: 'lg', size: 'lg' })); for (const l of ls) addItem(itemRow(nameOf(l), l.qty, amt(l), subOf(l))); };
  block('🍮 可麗露', lines.filter((l) => l.temp === 'frozen' && !l.line), (l) => (l.type === 'canele-assorted' ? l.name.replace(/（任選 (\d) 種）/, '・任選$1種') : l.name.replace('・單一口味禮盒', '')) + '（盒）',
    (l) => (l.type === 'canele-assorted' ? String(l.detail || '').replace('｜', '・') : ''));
  block('🍬 馬林糖', lines.filter((l) => l.temp !== 'cookie' && l.temp !== 'frozen' && !l.line), (l) => `${l.name}${l.unit ? `（${l.unit}）` : ''}`, () => '');
  block('🧁 其他', lines.filter((l) => l.line), (l) => `${l.name}${l.unit ? `（${l.unit}）` : ''}`, () => '');
  const total = (label, v, big) => ({ type: 'box', layout: 'horizontal', margin: big ? 'md' : 'sm', contents: [T(label, { color: big ? INK : GRAY, weight: big ? 'bold' : 'regular', size: big ? 'md' : 'sm' }), T(v, { align: 'end', weight: 'bold', size: big ? 'lg' : 'sm', color: big ? BROWN : INK })] });
  return bigger({
    type: 'bubble', size: 'giga',
    header: { type: 'box', layout: 'vertical', backgroundColor: BROWN, paddingAll: '16px', contents: [
      T(`🧾 ${title}`, { color: '#ffffff', size: 'lg', weight: 'bold' }), T(o.orderNo, { color: '#ffffff', size: 'xl', weight: 'bold' })] },
    body: { type: 'box', layout: 'vertical', paddingAll: '16px', contents: [
      { type: 'box', layout: 'vertical', spacing: 'sm', contents: [row('到貨', date), row('收件', o.contact?.name || ''),
        { ...row('電話', o.contact?.phone || '', { color: BROWN, decoration: 'underline' }), ...(String(o.contact?.phone || '').replace(/\D/g, '').length >= 8 ? { action: { type: 'uri', label: 'call', uri: `tel:${String(o.contact.phone).replace(/[^\d+]/g, '')}` } } : {}) },
        ...(o.contact?.address ? [{ ...row('地址', o.contact.address), action: { type: 'clipboard', label: 'copy', clipboardText: String(o.contact.address).slice(0, 1000) } }] : []), // 點一下地址就複製
        row('付款', payText, { color: paid ? '#3f7d4e' : '#b45309' })] },
      sep, { type: 'box', layout: 'horizontal', margin: 'lg', contents: [T('品項', { flex: 6, size: 'xs', color: GRAY }), T('數量', { flex: 2, size: 'xs', color: GRAY, align: 'end' }), T('小計', { flex: 4, size: 'xs', color: GRAY, align: 'end' })] },
      ...items.map(({ isItem, ...x }) => x),
      sep, total('商品', $(o.subtotal)), total('運費', $(o.shipping?.fee)), ...(o.shipping?.topup ? [T(`含一元專區配送：${o.shipping.topup.label} ${$(o.shipping.topup.fee)}`, { size: 'xs', color: GRAY, align: 'end', wrap: true })] : []), total('合計', $(o.total), true),
      ...(o.note ? [sep, { type: 'box', layout: 'vertical', margin: 'lg', backgroundColor: '#fbf3ee', cornerRadius: '8px', paddingAll: '10px', contents: [T('📝 備註', { size: 'xs', color: GRAY }), T(lineNote(o.note, 400), { margin: 'xs' })] }] : []),
    ] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [{ type: 'button', style: 'primary', color: BROWN, height: 'sm', action: { type: 'uri', label: '打開後台看這筆', uri: adminLink(o.orderNo) } },
      copyBtn(((b) => `${copyText(o).slice(0, 1000 - b.length - 1)}\n${b}`)(shipBlock(o)), '📋 複製訂單文字')] }, // 精簡版＋收件資料；太長就剪前面，收件資料一定完整
  });
}

async function createOrder(event) {
  const b = parseBody(event);
  const viewer = await getUser(event).catch(() => null);
  const user = viewer && !viewer.shopAdmin ? viewer : null; // the LINE member this order belongs to (none for guests / 店家密碼)
  const [settings, products] = await Promise.all([getSettings(), listProducts()]);
  const priced = priceOrder(b.items, products, settings, { admin: isAdminOf(settings, viewer), topupShip: b.topupShip });
  const date = priced.needsDelivery ? b.date : '';
  if (priced.needsDelivery) await checkDate(date, settings);
  const contact = { name: str(b.contact?.name, 40), phone: str(b.contact?.phone, 20), address: str(b.contact?.address, 160) };
  if (!contact.name) throw bad('請填收件人姓名');
  if (!/^[0-9+\-() ]{8,20}$/.test(contact.phone)) throw bad('請填正確的手機號碼');
  if ((priced.needsDelivery || priced.shipping.topup?.fee) && !contact.address) throw bad('請填收件地址');
  const method = b.payment;
  const pub = publicSettings(settings, isAdminOf(settings, viewer));
  if (pub.pauseOrders) throw bad('目前暫停接單，敬請期待 ♡');
  checkPayment(method, priced.total, pub);
  if (priced.needsDelivery) await takeDateSlot(date, settings);
  const orderNo = await nextOrderNo();
  const now = new Date().toISOString();
  const o = {
    pk: 'ORDER', sk: orderNo, orderNo, token: rand(18), createdAt: now, status: 'pending',
    ...(b.termsAgreed === true ? { termsAgreedAt: now } : {}),
    lines: priced.lines, subtotal: priced.subtotal, shipping: priced.shipping, total: priced.total, event: priced.event,
    date, note: str(b.note, NOTE_MAX), contact,
    payment: { method, status: 'unpaid', deadline: method === 'transfer' ? addDays(twDate(), int(settings.transferDays, 2)) : undefined },
    byShop: isAdminOf(settings, viewer) ? true : undefined, // 店家自己下的單（測試用），後台可以刪
    user: user ? { sub: user.sub, name: user.name, picture: user.picture } : undefined,
    gsi1pk: user ? `USER#${user.sub}` : undefined, gsi1sk: user ? now : undefined,
    history: [{ at: now, note: `建立訂單（${PAY_LABEL[method]}）` }],
  };
  await put(o);
  if (user) await put({ pk: 'USER', sk: user.sub, ...contact, lineName: user.name, picture: user.picture, updatedAt: now });
  await notifyAdmins(`${orderSummaryText(o)}\n\n👉 後台看這筆\n${adminLink(o.orderNo)}`, orderFlex(o)).catch(() => {});
  const next = await startPayment(o, b.returnBase, b.inLine);
  return json(200, { orderNo, token: o.token, total: o.total, next, summary: orderSummaryText(o) });
}

// ---------------------------------------------------------------- payments
const orderPage = (base, o, extra = '') => `${base}order.html?no=${o.orderNo}&t=${o.token}${extra}`;

async function startPayment(o, returnBase, inLine) {
  const base = siteBase(returnBase);
  const method = o.payment.method;
  if (method === 'transfer') return { type: 'order', url: orderPage(base, o) };
  if (method === 'linepay') return linepayRequest(o, base, inLine);
  if (method === 'ecpay') return ecpayForm(o, base);
  throw bad('付款方式不正確');
}

// --- LINE Pay Online API v3
const LP_HOST = () => (env.LINEPAY_ENV === 'production' ? 'https://api-pay.line.me' : 'https://sandbox-api-pay.line.me');
async function linepayCall(uri, bodyObj) {
  const body = JSON.stringify(bodyObj);
  const nonce = crypto.randomUUID();
  const sig = crypto.createHmac('sha256', env.LINEPAY_CHANNEL_SECRET).update(env.LINEPAY_CHANNEL_SECRET + uri + body + nonce).digest('base64');
  const r = await fetch(LP_HOST() + uri, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-LINE-ChannelId': env.LINEPAY_CHANNEL_ID, 'X-LINE-Authorization-Nonce': nonce, 'X-LINE-Authorization': sig },
    body,
  });
  const raw = await r.text();
  // transactionId is a 19-digit number: keep it as a string before JSON.parse rounds it
  return JSON.parse(raw.replace(/"transactionId"\s*:\s*(\d+)/g, '"transactionId":"$1"'));
}
async function linepayRequest(o, base, inLine) {
  const products = o.lines.map((l) => ({ name: l.name.slice(0, 100), quantity: l.qty, price: l.price }));
  if (o.shipping.fee) products.push({ name: '運費', quantity: 1, price: o.shipping.fee });
  const back = `${API_URL}/pay/linepay`;
  const q = `no=${o.orderNo}&t=${o.token}&b=${encodeURIComponent(base)}`;
  const res = await linepayCall('/v3/payments/request', {
    amount: o.total, currency: 'TWD', orderId: `${o.orderNo}-${randAlnum(4)}`,
    packages: [{ id: o.orderNo, amount: o.total, name: 'N.T Cookie × N.T Canelé', products }],
    redirectUrls: { confirmUrl: `${back}/confirm?${q}`, cancelUrl: `${back}/cancel?${q}` },
    options: { display: { locale: 'zh_TW' } },
  });
  if (res.returnCode !== '0000') throw new HttpError(502, `LINE Pay 暫時無法使用（${res.returnCode} ${res.returnMessage || ''}）`);
  await setOrder(o.orderNo, { payment: { ...o.payment, transactionId: res.info.transactionId } }, 'LINE Pay 付款請求', o);
  return { type: 'redirect', url: inLine && res.info.paymentUrl.app ? res.info.paymentUrl.app : res.info.paymentUrl.web, web: res.info.paymentUrl.web };
}
async function linepayConfirm(event) {
  const q = new URLSearchParams(event.rawQueryString || '');
  const base = siteBase(q.get('b'));
  const o = await get('ORDER', q.get('no') || '');
  if (!o || o.token !== q.get('t')) return redirect(`${base}index.html`);
  if (settled(o)) return redirect(orderPage(base, o));
  const tid = q.get('transactionId');
  if (!tid || tid !== String(o.payment?.transactionId)) return redirect(orderPage(base, o, '&pay=fail'));
  const res = await linepayCall(`/v3/payments/${tid}/confirm`, { amount: o.total, currency: 'TWD' });
  if (res.returnCode === '0000' || res.returnCode === '1172') { // 1172 = already confirmed
    await markPaid(o, { method: 'linepay', transactionId: tid }, 'LINE Pay 付款成功');
    return redirect(orderPage(base, o, '&pay=ok'));
  }
  await setOrder(o.orderNo, {}, `LINE Pay 付款失敗 ${res.returnCode} ${res.returnMessage || ''}`).catch(() => {});
  return redirect(orderPage(base, o, '&pay=fail'));
}
async function linepayCancel(event) {
  const q = new URLSearchParams(event.rawQueryString || '');
  const base = siteBase(q.get('b'));
  const o = await get('ORDER', q.get('no') || '');
  if (!o || o.token !== q.get('t')) return redirect(`${base}index.html`);
  return redirect(orderPage(base, o, '&pay=cancel'));
}

// --- 綠界 ECPay 全方位金流 (AioCheckOut V5)
const EC_HOST = () => (env.ECPAY_ENV === 'production' ? 'https://payment.ecpay.com.tw' : 'https://payment-stage.ecpay.com.tw');
function ecpayEncode(s) {
  // .NET HttpUtility.UrlEncode + lowercase, the way ECPay computes CheckMacValue
  return encodeURIComponent(s).replace(/%20/g, '+').replace(/'/g, '%27').replace(/~/g, '%7e').toLowerCase();
}
function ecpayMac(params) {
  const keys = Object.keys(params).filter((k) => k !== 'CheckMacValue').sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  const raw = `HashKey=${env.ECPAY_HASH_KEY}&` + keys.map((k) => `${k}=${params[k]}`).join('&') + `&HashIV=${env.ECPAY_HASH_IV}`;
  return crypto.createHash('sha256').update(ecpayEncode(raw)).digest('hex').toUpperCase();
}
const ecpayTradeDate = () => twNow().toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');
async function ecpayForm(o, base) {
  const tradeNo = `${o.orderNo}${randAlnum(4)}`; // ≤20 chars, unique per attempt
  const itemName = o.lines.map((l) => `${l.name.replace(/[#&]/g, ' ')} x${l.qty}`).concat(o.shipping.fee ? [`運費 x1`] : []).join('#').slice(0, 380);
  const params = {
    MerchantID: env.ECPAY_MERCHANT_ID, MerchantTradeNo: tradeNo, MerchantTradeDate: ecpayTradeDate(), PaymentType: 'aio',
    TotalAmount: String(o.total), TradeDesc: 'N.T Cookie order', ItemName: itemName,
    ReturnURL: `${API_URL}/pay/ecpay/notify`, ChoosePayment: 'Credit', EncryptType: '1', // 綠界只開通信用卡（2026-12-05）
    ClientBackURL: orderPage(base, o),
    OrderResultURL: `${API_URL}/pay/ecpay/result?b=${encodeURIComponent(base)}`,
    PaymentInfoURL: `${API_URL}/pay/ecpay/info`,
    ClientRedirectURL: `${API_URL}/pay/ecpay/result?b=${encodeURIComponent(base)}`, // ATM／超商取號後（瀏覽器 POST）
    CustomField1: o.orderNo, ExpireDate: '3', NeedExtraPaidInfo: 'Y',
  };
  params.CheckMacValue = ecpayMac(params);
  await setOrder(o.orderNo, { payment: { ...o.payment, tradeNos: [...(o.payment.tradeNos || []), tradeNo] } }, '綠界付款頁', o);
  return { type: 'form', action: `${EC_HOST()}/Cashier/AioCheckOut/V5`, fields: params };
}
function ecpayVerify(p) { return p.CheckMacValue && ecpayMac(p) === String(p.CheckMacValue).toUpperCase(); }
async function ecpayNotify(event) {
  const p = parseBody(event);
  if (!ecpayVerify(p)) return text(400, '0|CheckMacValue error');
  const o = await get('ORDER', p.CustomField1 || '');
  if (!o) return text(200, '1|OK');
  if (String(p.RtnCode) === '1' && int(p.TradeAmt) === o.total) {
    await markPaid(o, { method: 'ecpay', tradeNo: p.TradeNo, merchantTradeNo: p.MerchantTradeNo, type: p.PaymentType, ...ecCardFields(p), simulated: p.SimulatePaid === '1' }, `綠界付款成功（${p.PaymentType}）`);
  } else {
    await setOrder(o.orderNo, {}, `綠界通知 RtnCode=${p.RtnCode} ${p.RtnMsg || ''}`);
  }
  return text(200, '1|OK');
}
const isTakeNumber = (p) => ['2', '10100073'].includes(String(p.RtnCode));
async function saveTakeNumber(o, p) {
  if (!o || settled(o) || !isTakeNumber(p) || o.payment?.info?.ref === p.MerchantTradeNo) return;
  const info = p.vAccount
    ? { kind: 'atm', bankCode: p.BankCode, account: p.vAccount, expire: p.ExpireDate, ref: p.MerchantTradeNo }
    : { kind: 'cvs', code: p.PaymentNo, expire: p.ExpireDate, ref: p.MerchantTradeNo };
  await setOrder(o.orderNo, { payment: { ...o.payment, info } }, `綠界取號（${p.PaymentType}）`, o);
}
async function ecpayInfo(event) { // ATM／超商代碼 取號結果（server to server）
  const p = parseBody(event);
  if (!ecpayVerify(p)) return text(400, '0|CheckMacValue error');
  await saveTakeNumber(await get('ORDER', p.CustomField1 || ''), p);
  return text(200, '1|OK');
}
async function ecpayResult(event) { // browser comes back here (form POST) after paying by card
  const p = parseBody(event);
  const base = siteBase(new URLSearchParams(event.rawQueryString || '').get('b'));
  const o = await get('ORDER', p.CustomField1 || '');
  if (!o) return redirect(`${base}index.html`);
  if (ecpayVerify(p) && String(p.RtnCode) === '1' && int(p.TradeAmt) === o.total) {
    await markPaid(o, { method: 'ecpay', tradeNo: p.TradeNo, merchantTradeNo: p.MerchantTradeNo, type: p.PaymentType, ...ecCardFields(p), simulated: p.SimulatePaid === '1' }, `綠界付款成功（${p.PaymentType}）`);
    return redirect(orderPage(base, o, '&pay=ok'));
  }
  if (ecpayVerify(p) && isTakeNumber(p)) { await saveTakeNumber(o, p); return redirect(orderPage(base, o, '&pay=number')); }
  return redirect(orderPage(base, o, String(p.RtnCode) === '1' ? '' : '&pay=fail'));
}

// ECPay AIO: developers.ecpay.com.tw/2890, /2894 and /2885.
const EC_VENDOR = () => env.ECPAY_ENV === 'production' ? 'https://vendor.ecpay.com.tw' : 'https://vendor-stage.ecpay.com.tw';
function ecMessage(msg) {
  const reason = { error_nopay: '查無此筆信用卡授權', error_Stop: '商家已停用或不存在',
    error_overDate: '已超過關帳期限，請聯絡綠界客服', error: '資料檢核失敗' }[msg];
  return reason ? `${reason}（${msg}）` : str(msg, 200);
}
const ecError = msg => new HttpError(502, '綠界：' + ecMessage(msg));
async function ecPost(path, fields, host = EC_HOST()) {
  if (!ecpayReady()) throw new HttpError(503, '尚未設定綠界金流');
  const params = { MerchantID: env.ECPAY_MERCHANT_ID, ...fields };
  params.CheckMacValue = ecpayMac(params);
  try {
    const res = await fetch(host + path, { method: 'POST', body: new URLSearchParams(params), redirect: 'error', signal: AbortSignal.timeout(4500) });
    if (!res.ok) throw ecError(`服務回應 HTTP ${res.status}`);
    const bytes = await res.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim(); }
    catch { return new TextDecoder('big5').decode(bytes).trim(); }
  } catch (e) { if (e instanceof HttpError) throw e; throw ecError('連線中斷或逾時'); }
}
function ecCardFields(p) {
  return Object.fromEntries(Object.entries({
    card4: /^\d{4}$/.test(p.card4no) && p.card4no, card6: /^\d{6}$/.test(p.card6no) && p.card6no,
    authCode: /^[\da-z]{1,6}$/i.test(p.auth_code || '') && p.auth_code,
    creditId: /^\d+$/.test(p.gwsr) && Number(p.gwsr) > 0 && String(p.gwsr),
    authorized: Number.isSafeInteger(+p.amount) && +p.amount > 0 && +p.amount,
    fullOnly: +p.stage > 1 || +p.red_de_amt > 0,
  }).filter(([,v]) => v));
}
const ecSameTrade = (v, p) => v.MerchantID === env.ECPAY_MERCHANT_ID && v.MerchantTradeNo === p.merchantTradeNo && v.TradeNo === p.tradeNo;
const ecRefundableStatus = ['已授權', '操作取消', '要關帳', '已關帳'];
function cardOrder(o) {
  if (!o) throw new HttpError(404, '找不到訂單');
  if (o.payment?.method !== 'ecpay' || (o.payment.type && !/^Credit_/i.test(o.payment.type))) throw bad('這筆訂單不是綠界信用卡交易');
  if (!settled(o)) throw bad('這筆訂單尚未付款');
}
async function cardDetail(o) {
  const p = o.payment;
  const d = { ...pick(p, ['tradeNo', 'merchantTradeNo', 'card4', 'card6', 'authCode', 'authorized', 'creditId', 'fullOnly']),
    status: '', refunded: p.refunded || 0, refunds: p.refunds || [], records: [], available: false, warnings: [] };
  if (p.refundPending) d.pending = pick(p.refundPending, ['id', 'amount', 'action', 'at']);
  try {
    if (!p.tradeNo || !p.merchantTradeNo) throw bad('訂單缺少綠界交易編號');
    const raw = await ecPost('/Cashier/QueryTradeInfo/V5', { MerchantTradeNo: p.merchantTradeNo, TimeStamp: Math.floor(Date.now() / 1000) });
    const q = Object.fromEntries(new URLSearchParams(raw));
    if (!q.CheckMacValue) throw ecError(q.RtnMsg || (raw.startsWith('0|') ? raw.slice(2) : '查無交易資料'));
    if (!ecpayVerify(q) || !ecSameTrade(q, p) || Number(q.TradeAmt) !== o.total) throw ecError('訂單資料或檢查碼不符');
    Object.assign(d, ecCardFields(q), { tradeAmount: Number(q.TradeAmt) });
    d.unionPay = /UnionPay/i.test(q.PaymentType);
    d.status = ({ '0': '未付款', '1': '已付款', '10200095': '交易失敗' })[q.TradeStatus] || '交易狀態不明';
    if (q.TradeStatus !== '1' || !/^Credit_/i.test(q.PaymentType || '') || p.simulated) throw bad('綠界尚未確認信用卡實際付款');
    if (!env.ECPAY_CREDIT_CHECK_CODE) throw bad('尚未設定商家檢查碼，無法查詢關帳及退刷紀錄');
    // Older checkouts used NeedExtraPaidInfo=N. The V2 statement also carries the authorization ID.
    if (!d.creditId && q.PaymentDate) {
      const day = q.PaymentDate.slice(0, 10).replaceAll('/', '-');
      const media = await ecMedia(day, day, '1');
      const row = media.find(r => r['廠商訂單編號'] === p.merchantTradeNo && r['綠界訂單編號'] === p.tradeNo);
      if (row) Object.assign(d, ecCardFields({ gwsr: row['信用卡授權單號'], card4no: row['信用卡卡號末4碼'] }));
    }
    if (!d.creditId) throw bad('缺少信用卡授權單號，無法查詢關帳明細');
    const rawCredit = await ecPost('/CreditDetail/QueryTrade/V2', { CreditRefundId: d.creditId, CreditAmount: o.total, CreditCheckCode: env.ECPAY_CREDIT_CHECK_CODE });
    let result;
    try { result = JSON.parse(rawCredit); } catch { throw ecError('信用卡明細格式錯誤'); }
    const v = result.RtnValue;
    if (!v || result.RtnMsg) throw ecError(result.RtnMsg || '查無信用卡授權明細');
    if (Number(v.TradeID) !== Number(d.creditId) || Number(v.amount) !== o.total || !Array.isArray(v.close_data ?? [])) throw ecError('信用卡授權資料不符');
    d.authorized = Number(v.amount);
    d.records = (v.close_data || []).map(r => ({ at: r.datetime, status: r.status, amount: Number(r.amount), no: r.sno }));
    if (d.records.some(r => !Number.isSafeInteger(r.amount) || !['要關帳','已關帳','已取消','操作取消'].includes(r.status))) throw ecError('關帳明細含有未知狀態或金額');
    d.status = v.status === '已取消' ? v.status : d.records.findLast(r => r.amount > 0)?.status || v.status;
    d.gatewayRefunded = d.status === '已取消' ? o.total : -d.records.filter(r => r.amount < 0 && ['要關帳','已關帳'].includes(r.status)).reduce((n,r) => n + r.amount, 0);
    d.refunded = Math.max(d.refunded, d.gatewayRefunded);
    d.available = true;
  } catch (e) { d.warnings.push(e instanceof HttpError ? e.message : '綠界明細查詢失敗'); }
  d.remaining = Math.max(0, o.total - d.refunded);
  d.canRefund = d.available && ecRefundableStatus.includes(d.status) && d.remaining > 0 && !d.pending;
  return d;
}
function refundAction(d, amount, total) {
  if (!ecRefundableStatus.includes(d.status)) throw bad('目前的綠界交易狀態無法退款');
  const full = amount === total;
  if (!full && d.fullOnly) throw bad('分期或紅利折抵交易僅能全額退款');
  if (['已授權', '操作取消'].includes(d.status)) {
    if (!full) throw bad('目前只可全額放棄授權；部分退款請在綠界晚間關帳後再辦理');
    return 'N';
  }
  if (full && d.status === '要關帳' && d.unionPay) throw bad('銀聯卡不能取消關帳，請在已關帳後退刷');
  return d.status === '要關帳' && full ? 'E' : 'R';
}
// Compare the entire payment map on every transition, also across Lambda instances.
// A timeout leaves the attempted action recorded. Never repeat an ambiguous debit.
async function writeCardPayment(o, payment, note, line) {
  const params = { TableName: TABLE, Key: { pk: 'ORDER', sk: o.orderNo }, ConditionExpression: '#p = :old',
    UpdateExpression: 'SET #p = :new', ExpressionAttributeNames: { '#p': 'payment' },
    ExpressionAttributeValues: { ':old': o.payment, ':new': payment }, ReturnValues: 'ALL_NEW' };
  if (note) {
    params.UpdateExpression += ', #h = list_append(if_not_exists(#h, :empty), :entry)';
    params.ExpressionAttributeNames['#h'] = 'history';
    Object.assign(params.ExpressionAttributeValues, { ':empty': [], ':entry': [{ at: new Date().toISOString(), note, line }] });
  }
  try { return (await ddb.send(new UpdateCommand(params))).Attributes; }
  catch (e) { if (e.name === 'ConditionalCheckFailedException') throw new HttpError(409, '退款資料已更新，請重新載入明細'); throw e; }
}
const REFUND_NAMES = { E: '取消關帳', N: '放棄授權', R: '退刷' };
async function finishRefund(o) {
  const { refundPending: op, ...p } = o.payment;
  const at = new Date().toISOString();
  const refunded = op.before + op.amount;
  const action = op.cancelledClose ? 'E+N' : op.action;
  const entry = { at, amount: op.amount, action, by: op.by, id: op.id };
  const line = { key: crypto.randomUUID(), status: 'refunded', amount: op.amount, total: refunded, result: orderRecipient(o) ? 'unconfirmed' : 'unlinked' };
  const n = await writeCardPayment(o, { ...p, refunded, status: refunded === o.total ? 'refunded' : 'paid', refunds: [...(p.refunds || []), entry] },
    `綠界${REFUND_NAMES[op.action]} $${op.amount}（累計退款 $${refunded}）`, line);
  n.notificationResult = await deliverStatusNotice(n, n.history.length - 1).catch(() => 'unconfirmed');
  return n;
}
async function sendRefund(o) {
  const p = o.payment, op = p.refundPending;
  let raw;
  try { raw = await ecPost('/CreditDetail/DoAction', { MerchantTradeNo: p.merchantTradeNo, TradeNo: p.tradeNo, Action: op.action, TotalAmount: op.amount }); }
  catch (e) { throw new HttpError(502, e.message + '。退款結果待確認，請稍後查核上次退款'); }
  const result = Object.fromEntries(new URLSearchParams(raw));
  if (!ecSameTrade(result, p) || !/^\d+$/.test(result.RtnCode || '')) throw ecError('退款回應無法核對，請重新查核明細');
  if (result.RtnCode !== '1') {
    const { refundPending, ...rest } = p;
    await writeCardPayment(o, rest, `綠界${REFUND_NAMES[op.action]}未成功：${str(result.RtnMsg)}`);
    throw ecError(`${REFUND_NAMES[op.action]}未成功（${ecMessage(result.RtnMsg || result.RtnCode)}）`);
  }
  return op.action === 'E' ? abandonAfterCancel(o) : finishRefund(o);
}
async function abandonAfterCancel(o) {
  const op = { ...o.payment.refundPending, action: 'N', cancelledClose: true, at: new Date().toISOString() };
  const n = await writeCardPayment(o, { ...o.payment, refundPending: op }, '綠界已取消關帳，繼續放棄授權');
  return sendRefund(n);
}
async function refundCard(o, b, by) {
  cardOrder(o);
  const p = o.payment;
  if (!b || !Number.isSafeInteger(b.amount) || b.amount <= 0) throw bad('退款金額須為正整數');
  if (typeof b.id !== 'string' || !/^[a-zA-Z0-9-]{16,64}$/.test(b.id)) throw bad('退款識別碼錯誤');
  const done = p.refunds?.find(r => r.id === b.id);
  if (done) { if (done.amount !== b.amount) throw bad('同一退款識別碼的金額不一致'); return o; }
  const op = p.refundPending;
  if (op && (op.id !== b.id || op.amount !== b.amount || Date.now() - Date.parse(op.at) < 30000)) throw new HttpError(409, '已有退款處理中，請稍後重新查核');
  if (!op && (p.status === 'refunded' || b.amount > o.total - (p.refunded || 0))) throw bad('超過剩餘可退金額');
  const d = await cardDetail(o);
  if (!d.available) throw new HttpError(409, d.warnings.join('；'));
  if (op) {
    if (op.action === 'E' && ['操作取消', '已授權'].includes(d.status)) return abandonAfterCancel(o);
    if ((op.action === 'N' && d.status === '已取消') || (op.action === 'R' && d.gatewayRefunded === op.before + op.amount)) return finishRefund(o);
    throw new HttpError(409, '綠界尚未確認上一次操作，請核對明細或聯絡綠界客服。退款已鎖定以防重複扣款');
  }
  if (d.refunded !== b.expectedRefunded) throw new HttpError(409, '可退餘額已變動，請重新載入明細');
  if (b.amount > d.remaining) throw bad('超過剩餘可退金額');
  if (d.gatewayRefunded < d.refunded) throw new HttpError(409, '綠界尚未更新前次退刷，請稍後再試');
  const action = refundAction(d, b.amount, o.total);
  const hhmm = twNow().toISOString().slice(11, 16);
  if (hhmm >= '20:15' && hhmm <= '20:30') throw bad('綠界每日關帳中，請在 20:31 後再試');
  const pending = { id: b.id, amount: b.amount, action, by, before: d.refunded, at: new Date().toISOString() };
  return sendRefund(await writeCardPayment(o, { ...p, creditId: d.creditId, refundPending: pending }));
}

// The merchant CSV uses payment dates. The funding CSV has no payout-date column:
// request a single appropriation date (enter) to identify each bank posting.
function ecCsv(raw, key, required) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') { cell += '"'; i++; }
      else if (quoted || !cell || cell === '=') quoted = !quoted;
      else cell += c;
    } else if (!quoted && c === ',') { row.push(cell); cell = ''; }
    else if (!quoted && (c === '\r' || c === '\n')) {
      if (c === '\r' && raw[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw ecError('對帳檔的引號未結束');
  row.push(cell); rows.push(row);
  const clean = s => s.trim().replace(/^="([^"]*)"$/, '$1').replace(/^=(?=[\da-z]+$)/i, '').replace(/^'|'$/g, '');
  const header = rows.shift().map(clean);
  if (![key, ...required].every(k => header.includes(k))) throw ecError(raw.startsWith('0|') ? raw.slice(2) : '對帳檔欄位不完整');
  const records = [];
  for (const cells of rows) {
    if (!cells.some(c => c.trim())) continue;
    const values = cells.map(clean);
    if (values.some(v => /^(每日小計|合計|小計)/.test(v))) continue;
    const r = Object.fromEntries(header.map((k, i) => [k, values[i] || '']));
    if (!r[key] && values.some(v => /(每日小計|合計|小計)(\s*[:：]|$)/.test(v))) continue;
    if (!r[key]) throw ecError(r['備註'] || r['廠商備註'] || '對帳檔含有無法辨識的紀錄');
    records.push(r);
  }
  return records;
}
async function ecMedia(start, end, format = '0') {
  const raw = await ecPost('/PaymentMedia/TradeNoAio', { DateType: '2', BeginDate: start, EndDate: end, PaymentType: '01',
    PaymentStatus: '1', MediaFormated: format, CharSet: '2' }, EC_VENDOR());
  return format === '0' ? ecCsv(raw, '特店訂單編號', ['綠界交易序號', '交易金額', '付款日期', '撥款狀態', '撥款日期', '應收款項(淨額)'])
    : ecCsv(raw, '廠商訂單編號', ['綠界訂單編號', '信用卡授權單號']);
}
function csvMoney(v) {
  if (!v || /^[-—]$/.test(v)) return null;
  const n = v.replaceAll(',', '');
  if (!/^-?\d+(\.\d+)?$/.test(n) || !Number.isFinite(+n)) throw ecError('對帳檔金額格式錯誤');
  return +n;
}
async function ecFunding(start, end) {
  const raw = await ecPost('/CreditDetail/FundingReconDetail', { PayDateType: 'enter', StartDate: start, EndDate: end, CharSet: '2' });
  return ecCsv(raw, '訂單編號', ['交易金額', '撥款金額']).map(r => ({ ref: r['訂單編號'], creditId: r['授權單號'], closeNo: r['關帳單號'],
    date: r['交易日期']?.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'), amount: csvMoney(r['交易金額']), net: csvMoney(r['撥款金額']),
    payoutDate: start === end ? start : r['撥款日期'] || '' }));
}
const feeFromNet = (amount, net) => amount == null || net == null ? null : Math.round((amount - net) * 100) / 100;
async function ecStatement(q) {
  const start = q.get('start'), end = q.get('end');
  const valid = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && addDays(d, 0) === d;
  if (!valid(start) || !valid(end) || end < start || end > twDate() || end > addDays(start, 30)) throw bad('請選擇今天以前、最多 31 天的有效日期範圍');
  const warnings = [], deadline = Date.now() + 10000;
  const [media, funding, orders] = await Promise.all([
    ecMedia(start, end).catch(e => { warnings.push('付款檔：' + e.message); return null; }),
    ecFunding(start, end).catch(e => { warnings.push('撥款檔：' + e.message); return null; }),
    queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'ORDER' },
      ProjectionExpression: 'orderNo, #p, #t', ExpressionAttributeNames: { '#p': 'payment', '#t': 'total' } }, Infinity),
  ]);
  const payoutDates = new Map();
  for (const row of media || []) {
    if (!row['撥款日期']) continue;
    payoutDates.set(row['特店訂單編號'], row['撥款日期']); payoutDates.set(row['綠界交易序號'], row['撥款日期']);
  }
  for (const f of funding || []) if (f.amount > 0 && !f.payoutDate) f.payoutDate = payoutDates.get(f.ref) || '';
  const undated = new Map((funding || []).filter(f => !f.payoutDate && f.closeNo).map(f => [f.ref + '/' + f.closeNo, f]));
  if (undated.size) {
    let next = start;
    async function datePostings() {
      while (next <= end && undated.size && Date.now() < deadline) {
        const day = next; next = addDays(day, 1);
        try {
          for (const entry of await ecFunding(day, day)) {
            const key = entry.ref + '/' + entry.closeNo, f = undated.get(key);
            if (f && f.amount === entry.amount) { f.payoutDate = day; undated.delete(key); }
          }
        } catch { /* The range file still confirms the amount. Leave unverified dates blank. */ }
      }
    }
    await Promise.all(Array.from({ length: 4 }, datePostings));
  }
  if ((funding || []).some(f => !f.payoutDate)) warnings.push('部分款項的確切撥款日尚未確認，請縮短查詢範圍');
  const byRef = new Map(), byCredit = new Map(), byOrder = new Map();
  for (const o of orders) {
    byOrder.set(o.orderNo, o);
    for (const id of [o.payment?.merchantTradeNo, o.payment?.tradeNo, ...(o.payment?.tradeNos || [])]) if (id) byRef.set(id, o);
    if (o.payment?.creditId) byCredit.set(String(Number(o.payment.creditId)), o);
  }
  const match = id => byRef.get(id) || byOrder.get(id?.match(/^(NT\d{9,})(?:[A-Z0-9]{4})$/)?.[1]) || byOrder.get(id);
  const seen = new Set(), matchedOrders = new Set(), rows = [], mediaRefs = new Map();
  for (const r of media || []) {
    const ref = r['特店訂單編號'], trade = r['綠界交易序號'];
    const o = match(ref); seen.add(ref); if (trade) seen.add(trade); if (o) matchedOrders.add(o.orderNo);
    const amount = csvMoney(r['交易金額']), net = csvMoney(r['應收款項(淨額)']);
    if (amount == null) throw ecError('付款檔缺少交易金額');
    const fees = ['通路費', '交易服務費金額', '交易處理費'].map(k => csvMoney(r[k])).filter(n => n != null);
    const fee = net != null ? feeFromNet(amount, net) : fees.length ? Math.round(fees.reduce((a,b) => a + b, 0) * 100) / 100 : null;
    const row = { orderNo: o?.orderNo, ref, trade, kind: '付款', date: r['付款日期'].replaceAll('/', '-'), amount, fee,
      net, payoutDate: r['撥款日期'], payoutStatus: ({ '0': '未撥款', '1': '已撥款' })[r['撥款狀態']] || r['撥款狀態'] };
    rows.push(row); mediaRefs.set(ref, row); mediaRefs.set(trade, row);
  }
  for (const f of funding || []) {
    const payment = mediaRefs.get(f.ref);
    const o = match(f.ref) || byCredit.get(String(Number(f.creditId)));
    const amount = f.amount;
    if (amount == null) throw ecError('撥款檔缺少交易金額');
    if (amount < 0) rows.push({ orderNo: o?.orderNo || payment?.orderNo, ref: o?.payment?.merchantTradeNo || payment?.ref || f.ref,
      trade: o?.payment?.tradeNo || payment?.trade, kind: '退款', date: f.payoutDate, amount, net: f.net, fee: feeFromNet(amount, f.net),
      payoutDate: f.payoutDate, payoutStatus: '已扣款' });
    else {
      const row = payment || mediaRefs.get(o?.payment?.merchantTradeNo);
      if (row) {
        if (f.payoutDate) row.payoutDate = f.payoutDate;
        row.payoutStatus = '已撥款';
      } else if (f.date >= start && f.date <= end) {
        rows.push({ orderNo: o?.orderNo, ref: o?.payment?.merchantTradeNo || f.ref, trade: o?.payment?.tradeNo, kind: '付款（撥款檔）',
          date: f.date, amount, fee: feeFromNet(amount, f.net), net: f.net, payoutDate: f.payoutDate, payoutStatus: '已撥款' });
      }
    }
  }
  const missing = media && orders.filter(o => o.payment?.method === 'ecpay' && settled(o) && (!o.payment.type || /^Credit_/.test(o.payment.type)) &&
    o.payment.paidAt && twDayOf(o.payment.paidAt) >= start && twDayOf(o.payment.paidAt) <= end &&
    !seen.has(o.payment.merchantTradeNo) && !seen.has(o.payment.tradeNo) &&
    (o.payment.merchantTradeNo || o.payment.tradeNo || !matchedOrders.has(o.orderNo))).map(o => ({ orderNo: o.orderNo, amount: o.total }));
  rows.sort((a,b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
  const total = key => (!media && !funding) || rows.some(r => r[key] == null) ? null : Math.round(rows.reduce((n,r) => n + r[key], 0) * 100) / 100;
  return { start, end, rows, missing, warnings, complete: !!media && !!funding && !warnings.length, totals: { amount: total('amount'), fee: total('fee'), net: total('net') } };
}

// ---------------------------------------------------------------- images (admin uploads, stored in the table)
async function putImage(b) {
  const m = /^data:(image\/(webp|jpeg|png));base64,(.+)$/.exec(b.dataUrl || '');
  if (!m) throw bad('圖片格式不支援');
  const data = m[3];
  if (data.length > IMG_MAX) throw bad('圖片太大（請小於 2 MB）');
  const id = rand(12); const at = new Date().toISOString();
  // 一筆資料最多 400 KB：大的圖（像店主的活動海報原圖）切成幾段存，第一段記總共幾段（12-06）
  const chunks = []; for (let i = 0; i < data.length; i += IMG_CHUNK) chunks.push(data.slice(i, i + IMG_CHUNK));
  for (let i = chunks.length - 1; i >= 1; i--) await putRaw({ pk: 'IMG', sk: `${id}#${i}`, data: chunks[i], createdAt: at }); // 後面幾段先存，第一段最後存：存到一半失敗也不會有缺段的圖
  await put({ pk: 'IMG', sk: id, type: m[1], data: chunks[0], parts: chunks.length > 1 ? chunks.length : undefined, createdAt: at });
  return `${API_URL}/img/${id}`;
}
const IMG_CHUNK = 350000, IMG_MAX = 2800000;
async function getImage(id) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return text(404, 'not found');
  const it = await get('IMG', id);
  if (!it) return text(404, 'not found');
  let body = it.data;
  if (it.parts > 1) { const rest = await Promise.all(Array.from({ length: it.parts - 1 }, (_, i) => get('IMG', `${id}#${i + 1}`)));
    if (rest.some((x) => !x)) return text(404, 'not found'); body += rest.map((x) => x.data).join(''); }
  return { statusCode: 200, headers: { 'content-type': it.type, 'cache-control': 'public, max-age=31536000, immutable' }, body, isBase64Encoded: true };
}
const delImage = async (id) => { const it = await get('IMG', id); for (let i = 1; i < (it?.parts || 1); i++) await del('IMG', `${id}#${i}`); await del('IMG', id); };

// ---------------------------------------------------------------- 聯絡我們表單（11-30）：客人留言 → 存起來、LINE 通知店家、寄一封信到店家信箱（CONTACT_EMAIL，用 Amazon SES）
async function sendContactMail({ name, reply, message, at }) {
  const to = String(env.CONTACT_EMAIL || '').trim(); if (!to) return false;
  const { SESv2Client, SendEmailCommand } = await import('@aws-sdk/client-sesv2');
  const ses = new SESv2Client({ region: env.SES_REGION || 'ap-northeast-1' });
  const isMail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reply);
  const text = `網站「聯絡我們」有新留言\n\n稱呼：${name || '（未填）'}\n聯絡方式：${reply}\n時間：${new Date(at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}\n\n${message}\n\n——\n${isMail ? '直接按「回覆」就會回信給客人。' : '請用客人留的聯絡方式回覆。'}`;
  await ses.send(new SendEmailCommand({
    FromEmailAddress: `N.T Cookie 網站 <${to}>`, Destination: { ToAddresses: [to] }, ...(isMail ? { ReplyToAddresses: [reply] } : {}),
    Content: { Simple: { Subject: { Data: `【網站留言】${name || '客人'}：${message.replace(/\s+/g, ' ').slice(0, 30)}`, Charset: 'UTF-8' }, Body: { Text: { Data: text, Charset: 'UTF-8' } } } },
  }));
  return true;
}
async function createContact(event) {
  const b = parseBody(event);
  if (str(b.hp, 100)) return json(200, { ok: true }); // 機器人才會填的隱藏欄位：假裝成功，什麼都不做
  const one = (v, n) => str(v, n).replace(/[\r\n\t]+/g, ' ').trim(); // 稱呼、聯絡方式只要一行（也不會跑進信件標題換行）
  const name = one(b.name, 40); const reply = one(b.reply, 80); const message = multiline(b.message, 1000).trim();
  if (!reply) throw bad('請留下回覆您的方式（手機、Email 或 LINE ID）');
  if (message.length < 2) throw bad('請寫下想詢問的內容');
  const ip = event.requestContext?.http?.sourceIp || 'unknown'; const now = Date.now();
  const rl = (await get('CONTACTRATE', ip)) || { count: 0, since: 0 }; const fresh = now - (rl.since || 0) > 864e5;
  if (!fresh && rl.count >= 5) throw new HttpError(429, '今天已經留言很多次了，請改用 LINE 聯絡我們');
  await put({ pk: 'CONTACTRATE', sk: ip, count: fresh ? 1 : rl.count + 1, since: fresh ? now : rl.since });
  const at = new Date(now).toISOString();
  await put({ pk: 'CONTACT', sk: `${at}#${rand(4)}`, name, reply, message, at });
  // 全店每天最多通知 30 則（LINE＋Email）：就算有人換很多網路一直灌，也不會把 LINE 的推播額度用光（訂單、匯款通知要用）；超過的照樣存起來
  const day = twDate(); const g = (await get('CONTACTDAY', day)) || { count: 0 }; await put({ pk: 'CONTACTDAY', sk: day, count: g.count + 1 });
  if (g.count < 30) {
    await notifyAdmins(`💌 網站「聯絡我們」有新留言\n稱呼：${name || '（未填）'}\n聯絡方式：${reply}\n\n${message}`, contactCard({ name, reply, message })).catch(() => {});
    try { await sendContactMail({ name, reply, message, at }); } catch (e) { console.log(JSON.stringify({ contactMail: 'failed', err: String(e && e.message || e).slice(0, 200) })); }
  }
  return json(200, { ok: true });
}

// ---------------------------------------------------------------- 行銷：瀏覽紀錄（11-30）
// 每一頁打開時，前台送一個很小的「來過」紀錄：匿名的瀏覽 id（sid，30 分鐘沒動就換新的）＋訪客 id（vid，留在這支手機）＋哪一頁。
// 不記名字、電話、IP。店家自己的手機（登入過後台）不送。一天一個分區：VISIT#日期 / sid，裡面是這次依序看了哪些頁。
// v2（11-30）：也記看了哪個系列／分類（items）、加入購物車的商品（carts）、搜尋的字和找到幾個（searches）、廣告連結的活動名稱（camp＝utm_campaign）。
const TRACK_PAGES = { index: '首頁', shop: '線上商店', canele: '可麗露', meringue: '馬林糖', 'meringue-bags': '馬林糖大包裝', cookies: '造型餅乾', category: '其他分類',
  custom: '客製專區', reserve: '預約（選日期）', cart: '購物車・結帳', order: '訂單頁', orders: '我的訂單', contact: '聯絡我們' };
const PRODUCT_PAGES = ['canele', 'meringue', 'meringue-bags', 'cookies', 'category', 'custom'];
const TRACK_EVENTS = ['cart', 'order', 'view', 'search']; // 加入購物車、送出訂單、打開一個系列、搜尋
const TRACK_SRC = ['line', 'ig', 'fb', 'google', 'threads', 'other', 'direct'];
const VISIT_DAY_CAP = 20000; // 一天最多記這麼多次（有人亂灌也不會一直寫）
const VISIT_IP_CAP = 1500; // 同一個 IP 一天最多
const ITEM_RE = /^[sgc]:[a-z0-9-]{1,40}$/; // s:系列、g:造型餅乾分類、c:其他商品分類
async function trackVisit(event) {
  const raw = parseBody(event); const b = raw && typeof raw === 'object' ? raw : {};
  const sid = str(b.sid, 24); const vid = str(b.vid, 24);
  const okId = (x) => /^[A-Za-z0-9_-]{8,24}$/.test(x);
  const nothing = { statusCode: 204, body: '' };
  if (!okId(sid) || (vid && !okId(vid))) return nothing;
  const page = TRACK_PAGES[b.page] ? b.page : null; const ev = TRACK_EVENTS.includes(b.ev) ? b.ev : null;
  if (!page && !ev) return nothing;
  const item = ITEM_RE.test(String(b.item || '')) ? b.item : null;
  const product = ev === 'cart' ? str(b.item, 40).replace(/[^a-z0-9-]/gi, '') : '';
  const q = ev === 'search' ? str(b.q, 30).replace(/[\r\n\t]+/g, ' ') : '';
  if (ev === 'view' && !item) return nothing;
  if (ev === 'search' && (!q || /\d{6,}|^NT\d/i.test(q.replace(/[\s-]/g, '')))) return nothing; // 電話、訂單編號不記
  const today = twDate(); const day = b.day === addDays(today, -1) ? b.day : today; // 半夜跨日的那一次逛，留在開始的那一天
  const ip = event.requestContext?.http?.sourceIp || 'unknown';
  const per = await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: 'VISITIP', sk: `${today}#${ip}` }, UpdateExpression: 'ADD n :one SET #t = :ttl', ExpressionAttributeNames: { '#t': 'ttl' },
    ExpressionAttributeValues: { ':one': 1, ':ttl': Math.floor(Date.now() / 1000) + 3 * 86400 }, ReturnValues: 'UPDATED_NEW' }));
  if (per.Attributes.n > VISIT_IP_CAP) { // 同一個網路一天最多記這麼多次（亂灌的人也灌不滿全店的上限）；台灣的手機網路很多人共用一個 IP，所以給得寬
    if (per.Attributes.n === VISIT_IP_CAP + 1) console.log(JSON.stringify({ visitIpCap: today }));
    return nothing;
  }
  const cap = await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: 'VISITDAY', sk: today }, UpdateExpression: 'ADD n :one', ExpressionAttributeValues: { ':one': 1 }, ReturnValues: 'UPDATED_NEW' }));
  if (cap.Attributes.n > VISIT_DAY_CAP) return nothing;
  const ua = event.headers?.['user-agent'] || '';
  const dev = / Line\//i.test(ua) ? 'line' : /iPhone|iPad|Android|Mobile/.test(ua) ? 'mobile' : 'desktop';
  const now = new Date().toISOString();
  const names = { '#n': 'n', '#f': 'firstAt', '#l': 'lastAt', '#s': 'src', '#d': 'dev', '#v': 'vid', '#nv': 'newVisitor', '#t': 'ttl' };
  const values = { ':one': 1, ':now': now, ':src': TRACK_SRC.includes(b.src) ? b.src : 'direct', ':dev': dev, ':vid': vid || sid, ':nv': !!b.nv, ':ttl': Math.floor(Date.now() / 1000) + 400 * 86400, ':max': 80, ':e': [] };
  const sets = ['#f = if_not_exists(#f, :now)', '#l = :now', '#s = if_not_exists(#s, :src)', '#d = if_not_exists(#d, :dev)', '#v = if_not_exists(#v, :vid)', '#nv = if_not_exists(#nv, :nv)', '#t = :ttl'];
  const append = (attr, val) => { const k = attr.slice(0, 3); names['#' + k] = attr; values[':' + k] = [val]; sets.push(`#${k} = list_append(if_not_exists(#${k}, :e), :${k})`); };
  if (page) append('pages', page);
  if (item) append('items', item);
  if (product) append('carts', product);
  if (q) append('searches', { q, n: Math.max(0, Math.min(999, int(b.n))) });
  const camp = str(b.camp, 40).replace(/[^\p{L}\p{N} _.-]/gu, '');
  if (camp) { names['#c'] = 'camp'; values[':camp'] = camp; sets.push('#c = if_not_exists(#c, :camp)'); }
  if (ev === 'cart' || ev === 'order') { names['#ev'] = ev; values[':true'] = true; sets.push('#ev = :true'); }
  if (!page && !item && !product && !q && !(ev === 'cart' || ev === 'order')) return nothing;
  delete values[':e']; if (sets.some((x) => x.includes(':e)'))) values[':e'] = [];
  try {
    await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: `VISIT#${day}`, sk: sid }, UpdateExpression: `SET ${sets.join(', ')} ADD #n :one`,
      ...(ev === 'order' ? {} : { ConditionExpression: 'attribute_not_exists(#n) OR #n < :max' }), ExpressionAttributeNames: names, ExpressionAttributeValues: ev === 'order' ? (({ ':max': _, ...v }) => v)(values) : values })); // 下單一定要記到（挑很久的人也算）
  } catch (e) { if (e.name !== 'ConditionalCheckFailedException') throw e; }
  return nothing;
}

// 後台「行銷」：某個月（台灣時間）的來客、在哪一頁離開、成交、熱賣商品、客人、搜尋。month＝YYYY-MM，預設這個月
const twMs = (iso) => Date.parse(iso) + 8 * 3600e3;
const twMonthOf = (iso) => new Date(twMs(iso)).toISOString().slice(0, 7);
const twDayOf = (iso) => new Date(twMs(iso)).toISOString().slice(0, 10);
const monthDays = (ym) => { const out = []; const today = twDate(); for (let d = `${ym}-01`; d.startsWith(ym) && d <= today; d = addDays(d, 1)) out.push(d); return out; };
const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const LINE_KIND = (l) => (l.temp === 'cookie' ? '造型餅乾' : l.temp === 'frozen' ? '可麗露' : l.line ? '其他' : '馬林糖');
const buyerOf = (o) => String(o.contact?.phone || '').replace(/\D/g, '').slice(-9) || (o.user?.sub ? 'u:' + o.user.sub : '');
function salesOf(orders, ym, until = '9999') { // until＝只算到這一天（跟上個月「同期」比）
  const mine = orders.filter((o) => !o.byShop && o.createdAt && twMonthOf(o.createdAt) === ym && twDayOf(o.createdAt) <= until);
  const live = mine.filter((o) => o.status !== 'cancelled');
  const paid = live.filter((o) => o.payment?.status === 'paid');
  const unpaid = live.filter(o => !settled(o));
  const sum = l => l.reduce((a, o) => a + netOrder(o), 0);
  return { orders: mine.length, live: live.length, liveAmount: sum(live), paid: paid.length, paidAmount: sum(paid), unpaid: unpaid.length, unpaidAmount: sum(unpaid), refunded: mine.filter(o => o.payment?.refunded).length,
    cancelled: mine.length - live.length, avg: paid.length ? Math.round(sum(paid) / paid.length) : 0, buyers: new Set(live.map(buyerOf).filter(Boolean)).size, list: live, paidList: paid };
}
function productRank(orders) {
  const m = new Map(); const series = new Map(); const kinds = {}; const pay = {};
  const add = (key, name, k, qty, amount, unit, photo) => { const x = m.get(key) || { name, kind: k, qty: 0, amount: 0, orders: 0, unit, photo }; x.qty += qty; x.amount += amount; x.orders += 1; if (!x.photo && photo) x.photo = photo; m.set(key, x); };
  for (const o of orders) {
    const pm = o.payment?.method || 'other'; (pay[pm] ||= { n: 0, amount: 0 }); pay[pm].n++; pay[pm].amount += netOrder(o);
    for (const l of o.lines || []) {
      const amount = int(l.subtotal, int(l.price) * int(l.qty)); const k = LINE_KIND(l);
      (kinds[k] ||= { qty: 0, amount: 0 }); kinds[k].amount += amount; kinds[k].qty += l.qty;
      if (l.type === 'canele-assorted') add(`a|${l.mode}`, l.name, '可麗露', l.qty, amount, l.unit || '盒', (l.photos || [])[0]);
      else add(`p|${l.productId}`, l.name, k, l.qty, amount, l.unit, l.photo);
      if (l.temp === 'cookie') { const sn = String(l.detail || '').split('｜')[0] || '造型餅乾'; const x = series.get(sn) || { name: sn, qty: 0, amount: 0 }; x.qty += l.qty; x.amount += amount; series.set(sn, x); }
    }
  }
  const byQty = (a, b) => b.qty - a.qty || b.amount - a.amount;
  return { products: [...m.values()].sort(byQty).slice(0, 15), series: [...series.values()].sort(byQty), kinds, pay };
}
async function visitsOf(days) {
  const per = await Promise.all(days.map((d) => queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': `VISIT#${d}` } })));
  return per.map((l, i) => l.filter((v) => (v.pages || []).length).map((v) => ({ ...v, day: days[i] }))); // 只有事件、沒有頁面的不算一次來逛
}
function trafficOf(visits) {
  const count = (f) => visits.reduce((acc, v) => { const k = f(v); if (k) acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  const vids = new Set(visits.map((v) => v.vid || v.sk)); const newVids = new Set(visits.filter((v) => v.newVisitor).map((v) => v.vid || v.sk));
  return { visits: visits.length, visitors: vids.size, newVisitors: newVids.size, pageviews: visits.reduce((a, v) => a + v.pages.length, 0),
    bounce: visits.length ? visits.filter((v) => v.pages.length === 1).length / visits.length : 0, ordered: visits.filter((v) => v.order).length,
    sources: count((v) => v.src || 'direct'), devices: count((v) => v.dev), entries: count((v) => v.pages[0]) };
}
// 一個維度（來源、裝置、活動）每一種：來逛幾次、幾次加購、幾次下單
const breakdown = (visits, f) => { const m = {}; for (const v of visits) { const k = f(v); if (!k) continue; const x = (m[k] ||= { visits: 0, cart: 0, order: 0 }); x.visits++; if (v.cart) x.cart++; if (v.order) x.order++; } return Object.entries(m).map(([id, x]) => ({ id, ...x })).sort((a, b) => b.visits - a.visits); };
const strip = ({ list, paidList, ...rest }) => rest;
async function marketingStats(ym) {
  const days = monthDays(ym); const pm = prevMonth(ym); const pdays = monthDays(pm);
  const [orders, allOrders, settings, products, perDay, prevPerDay] = await Promise.all([
    // 訂單編號＝NT＋下單日（台灣時間 yymmdd）＋流水號：只查上個月和這個月的（訂單再多也不會被 queryAll 的 2000 筆上限截掉）
    queryAll({ KeyConditionExpression: 'pk = :p AND sk BETWEEN :a AND :b', ExpressionAttributeValues: { ':p': 'ORDER', ':a': `NT${pm.slice(2).replace('-', '')}`, ':b': `NT${ym.slice(2).replace('-', '')}99~` } }),
    // 這個月以前的客人（看誰是回頭客）：只拿電話、LINE、時間
    queryAll({ KeyConditionExpression: 'pk = :p AND sk < :a', ExpressionAttributeValues: { ':p': 'ORDER', ':a': `NT${ym.slice(2).replace('-', '')}` }, ProjectionExpression: 'contact, #u, createdAt, byShop, #s', ExpressionAttributeNames: { '#u': 'user', '#s': 'status' }, ScanIndexForward: false }),
    getSettings(), listProducts(), visitsOf(days), visitsOf(pdays),
  ]);
  const visits = perDay.flat(); const prevVisits = prevPerDay.flat();
  const T = trafficOf(visits); const PT = trafficOf(prevVisits);
  const pages = {}; // 每一頁：看過的次數、有幾次瀏覽看過、有幾次是在這頁離開
  for (const v of visits) {
    v.pages.forEach((p) => { (pages[p] ||= { views: 0, visits: 0, exits: 0 }).views++; });
    new Set(v.pages).forEach((p) => pages[p].visits++);
    pages[v.pages[v.pages.length - 1]].exits++;
  }
  const seen = (v, l) => v.pages.some((p) => l.includes(p));
  const funnelOf = (vs) => [
    { key: 'visit', label: '來逛網站', n: vs.length },
    { key: 'product', label: '看商品頁', n: vs.filter((v) => seen(v, PRODUCT_PAGES)).length },
    { key: 'cart', label: '加入購物車', n: vs.filter((v) => v.cart).length },
    { key: 'checkout', label: '打開購物車', n: vs.filter((v) => seen(v, ['cart'])).length },
    { key: 'order', label: '送出訂單', n: vs.filter((v) => v.order).length },
  ];
  const funnel = funnelOf(visits);
  const sales = salesOf(orders, ym); const before = salesOf(orders, pm);
  // 這個月還沒過完：跟上個月的同一段日子比（1 號到今天的日期），比較公平
  const partial = ym === twDate().slice(0, 7); const sameN = Math.min(days.length, pdays.length);
  const sameUntil = partial ? pdays[sameN - 1] || `${pm}-00` : '9999';
  const lastSame = { sales: strip(salesOf(orders, pm, sameUntil)), traffic: trafficOf(prevPerDay.slice(0, partial ? sameN : pdays.length).flat()), days: partial ? sameN : pdays.length, partial };
  lastSame.conversion = lastSame.traffic.visits ? lastSame.traffic.ordered / lastSame.traffic.visits : 0;
  const daily = days.map((d, i) => { const os = sales.list.filter((o) => twDayOf(o.createdAt) === d);
    return { day: d, visits: perDay[i].length, orders: os.length, amount: os.reduce((a, o) => a + netOrder(o), 0), paid: os.filter(o => o.payment?.status === 'paid').reduce((a, o) => a + netOrder(o), 0) }; });
  // 幾點、星期幾最多人來逛（台灣時間）：發 IG、LINE 推播挑這個時間
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const v of visits) { const t = new Date(twMs(v.firstAt || v.lastAt)); heat[t.getUTCDay()][t.getUTCHours()]++; }
  // 造型餅乾系列：幾次打開看 → 幾次加購 → 賣幾片
  const seriesName = new Map(seriesOf(settings).map((x) => [x.id, x.name])); const prodSeries = new Map(products.filter((p) => p.category === 'cookie').map((p) => [p.id, p.series]));
  const rank = productRank(sales.list.filter(o => o.payment?.status !== 'refunded')); const soldBy = new Map(rank.series.map((x) => [x.name, x]));
  const interest = new Map(); const bump = (sid, k) => { if (!seriesName.has(sid)) return; const x = interest.get(sid) || { id: sid, name: seriesName.get(sid), views: 0, carts: 0 }; x[k]++; interest.set(sid, x); };
  for (const v of visits) {
    new Set((v.items || []).filter((x) => x.startsWith('s:')).map((x) => x.slice(2))).forEach((sid) => bump(sid, 'views'));
    new Set((v.carts || []).map((p) => prodSeries.get(p)).filter(Boolean)).forEach((sid) => bump(sid, 'carts'));
  }
  for (const x of rank.series) { const sid = [...seriesName].find(([, n]) => n === x.name)?.[0]; if (sid && !interest.has(sid)) interest.set(sid, { id: sid, name: x.name, views: 0, carts: 0 }); }
  const seriesFunnel = [...interest.values()].map((x) => ({ ...x, sold: soldBy.get(x.name)?.qty || 0, amount: soldBy.get(x.name)?.amount || 0 })).sort((a, b) => b.views - a.views || b.sold - a.sold).slice(0, 20);
  // 搜尋：大家找什麼、哪些字找不到東西
  const sm = new Map();
  for (const v of visits) { const mine = new Map(); for (const x of v.searches || []) { const k = String(x.q || '').trim().toLowerCase(); if (k) mine.set(k, x); } // 同一次逛，同一個字只算一次（打字過程中的會被下一個蓋掉）
    for (const [k, x] of mine) { const y = sm.get(k) || { q: x.q, n: 0, found: x.n }; y.n++; y.found = x.n; sm.set(k, y); } }
  const searches = [...sm.values()].filter((x) => [...x.q].length >= 1).sort((a, b) => b.n - a.n).slice(0, 30);
  // 客人：這個月下單的人裡，第一次買的、回頭客；買最多的
  const earlier = new Set(allOrders.filter((o) => !o.byShop && o.status !== 'cancelled').map(buyerOf).filter(Boolean));
  orders.filter((o) => !o.byShop && o.status !== 'cancelled' && o.createdAt && twMonthOf(o.createdAt) < ym).forEach((o) => earlier.add(buyerOf(o)));
  const buyers = new Map();
  for (const o of sales.list) { const k = buyerOf(o); if (!k) continue; const x = buyers.get(k) || { name: o.contact?.name || o.user?.name || '', orders: 0, amount: 0, returning: earlier.has(k) }; x.orders++; x.amount += netOrder(o); buyers.set(k, x); }
  const bl = [...buyers.values()];
  const customers = { buyers: bl.length, returning: bl.filter((x) => x.returning).length, repeatThisMonth: bl.filter((x) => x.orders > 1).length,
    top: bl.sort((a, b) => b.amount - a.amount).slice(0, 5).map((x) => ({ name: x.name, orders: x.orders, amount: x.amount, returning: x.returning })) };
  return {
    month: ym, days: days.length, pageNames: TRACK_PAGES,
    traffic: T, lastTraffic: PT, lastFunnel: funnelOf(prevVisits),
    pages: Object.entries(pages).map(([id, x]) => ({ id, name: TRACK_PAGES[id] || id, ...x, exitRate: x.visits ? x.exits / x.visits : 0 })).sort((a, b) => b.exits - a.exits),
    funnel, sales: strip(sales), lastMonth: strip(before), lastSame, rank: { ...rank, series: rank.series.slice(0, 10) }, daily, heat,
    sources: breakdown(visits, (v) => v.src || 'direct'), devices: breakdown(visits, (v) => v.dev), campaigns: breakdown(visits, (v) => v.camp),
    seriesFunnel, searches, customers,
    conversion: visits.length ? funnel[4].n / visits.length : 0, lastConversion: prevVisits.length ? PT.ordered / prevVisits.length : 0,
  };
}

// ---------------------------------------------------------------- 客製詢問：客人留言＋上傳參考照片 → 店家在 LINE 跟客人討論價格
const INQ_STATUS = { new: '新詢問', talking: '討論中', quoted: '已報價', confirmed: '已成立', declined: '不接單' };
const PURPOSES = ['收涎', '慶生', '抓週', '婚禮小物', '其他'];
const inqView = (q) => ({ ...q, pk: undefined, sk: undefined });
function inquirySummary(q) {
  return `🎨 客製詢問 ${q.no}\n用途：${q.purpose}${q.date ? `｜希望 ${q.date} 收到` : ''}${q.qty ? `｜約 ${q.qty} 片` : ''}\n圖案：${q.design.slice(0, 300)}${q.text ? `\n餅乾上的字：${q.text}` : ''}\n參考照片 ${q.photos.length} 張\n${q.contact.name} ${q.contact.phone}（LINE：${q.user.name || ''}）`;
}
async function createInquiry(event) {
  const u = await requireUser(event);
  if (u.shopAdmin) throw bad('請用 LINE 帳號送出');
  const b = parseBody(event);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '';
  if (date && date < twDate()) throw bad('日期不能是過去的日子');
  const design = str(b.design, 1000); if (!design) throw bad('請描述想要的圖案或主題');
  const contact = { name: str(b.name, 40), phone: str(b.phone, 20) };
  if (!contact.name) throw bad('請填聯絡人姓名');
  if (!/^[0-9+\-() ]{8,20}$/.test(contact.phone)) throw bad('請填正確的手機號碼');
  const photos = Array.isArray(b.photos) ? b.photos : [];
  if (photos.length > 5) throw bad('參考照片最多 5 張');
  for (const d of photos) if (!/^data:image\/(webp|jpeg|png);base64,/.test(d || '') || d.length > 380100) throw bad('照片格式不支援或太大');
  const rl = (await get('INQRATE', u.sub)) || { count: 0, since: 0 }; const now = Date.now(); const fresh = now - (rl.since || 0) > 864e5;
  if (!fresh && rl.count >= 6) throw new HttpError(429, '今天送出太多次了，請直接在 LINE 聊天室跟我們聊 ♡');
  await put({ pk: 'INQRATE', sk: u.sub, count: fresh ? 1 : rl.count + 1, since: fresh ? now : rl.since });
  const urls = []; for (const d of photos) urls.push(await putImage({ dataUrl: d }));
  const day = twDate().replace(/-/g, '').slice(2);
  const c = await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: 'COUNTER', sk: 'Q' + day }, UpdateExpression: 'ADD n :one', ExpressionAttributeValues: { ':one': 1 }, ReturnValues: 'UPDATED_NEW' }));
  const no = `Q${day}${String(c.Attributes.n).padStart(3, '0')}`; const at = new Date().toISOString();
  const q = {
    pk: 'INQUIRY', sk: no, no, createdAt: at, status: 'new', purpose: PURPOSES.includes(b.purpose) ? b.purpose : '其他', date,
    qty: Math.max(0, Math.min(9999, int(b.qty))), design, text: str(b.text, 200), contact, photos: urls,
    user: { sub: u.sub, name: u.name, picture: u.picture }, history: [{ at, note: '客人送出客製詢問' }],
  };
  await put(q);
  const old = (await get('USER', u.sub)) || {};
  await put({ ...old, pk: 'USER', sk: u.sub, name: contact.name, phone: contact.phone, lineName: u.name, picture: u.picture, updatedAt: at });
  await notifyAdmins(`${inquirySummary(q)}\n\n後台看照片：${ADMIN_URL}?inq=${no}`, inquiryCard(q)).catch(() => {});
  return json(200, { no, summary: inquirySummary(q).replace('🎨 客製詢問', '您好，我送出了客製詢問') });
}

// 每天台灣時間早上 9 點通知負責人。提醒期間內才成立的訂單也會補提醒，每筆一次。
async function dailyDigest() {
  if (!env.LINE_MESSAGING_TOKEN || !OWNER_IDS.size) return { sent: false, reason: 'not configured' };
  const { shippingReminderDays } = await getSettings();
  const today = twDate(); const target = addDays(today, shippingReminderDays);
  const all = await queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'ORDER' } });
  const live = all.filter((o) => !o.byShop && !o.remindedAt && o.status !== 'cancelled' && o.date >= today && o.date <= target)
    .sort((a, b) => a.date.localeCompare(b.date) || a.orderNo.localeCompare(b.orderNo));
  if (!live.length) return { sent: false, reason: 'nothing to remind' };
  const onTime = live.filter((o) => o.date === target); const late = live.filter((o) => o.date < target);
  const titles = digestTitles(target, onTime, late, shippingReminderDays);
  const n = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];
  const item = (o, i, withDate) => {
    const paid = paymentReceipt(o) || (o.status === 'reported' ? '⚠️ 匯款待確認' : '⚠️ 還沒付款');
    return [`${n[i] || `(${i + 1})`} ${o.orderNo}　${o.contact?.name || ''}${withDate ? `　📅 ${twDay(o.date)}` : ''}`, `　${o.lines.map((l) => `${l.name}×${l.qty}`).join('、').slice(0, 90)}`, `　$${o.total}｜${paid}`, ''];
  };
  const lines = ['🔔 出貨提醒', ''];
  if (onTime.length) { lines.push(titles.due, ''); onTime.forEach((o, i) => lines.push(...item(o, i, false))); }
  if (late.length) { lines.push(titles.late, ''); late.forEach((o, i) => lines.push(...item(o, i, true))); }
  lines.push(`後台：${ADMIN_URL}`);
  const card = digestCard(today, target, onTime, late, titles);
  await Promise.all([...OWNER_IDS].map((id) => pushTo(id, lines.join('\n'), card)));
  const at = new Date().toISOString();
  await Promise.all(live.map((o) => setOrder(o.orderNo, { remindedAt: at }).catch(() => {})));
  return { sent: true, orders: live.length };
}

// ---------------------------------------------------------------- router
export { orderSummaryText, orderFlex, paidCard, transferCard, contactCard, inquiryCard, custPaidCard, custStatusCard, custCancelCard, lookupCard, digestCard, carousel, notifyAdmins, adminLink }; // 本機工具用（例如重發通知）；Lambda 只用 handler
export async function handler(event) {
  if (event?.source === 'ntcookie.daily') { const r = await dailyDigest(); console.log(JSON.stringify({ daily: r })); return r; }
  const res = await route(event);
  try { // big JSON answers (the catalog is about 120 KB) go out gzipped: a Function URL does not compress by itself
    if (typeof res.body === 'string' && res.body.length > 2000 && !res.isBase64Encoded && /json/.test(res.headers?.['content-type'] || '') && /\bgzip\b/.test((event.headers || {})['accept-encoding'] || '')) {
      res.body = gzipSync(res.body).toString('base64'); res.isBase64Encoded = true; res.headers = { ...res.headers, 'content-encoding': 'gzip', vary: 'accept-encoding' };
    }
  } catch (e) { /* send it as it is */ }
  try {
    const h = event.headers || {}; const ua = h['user-agent'] || '';
    console.log(JSON.stringify({ m: event.requestContext?.http?.method, p: (event.rawPath || '').replace(/NT\d+/, 'NT…').replace(/\/img\/.+/, '/img/…'), s: res.statusCode,
      auth: h['x-dev-key'] ? 'dev' : /^Bearer adm\./i.test(h.authorization || '') ? 'pass' : /^Bearer lat\./i.test(h.authorization || '') ? 'line-at' : h.authorization ? 'line' : 'none',
      diag: h['x-ntc-diag'] ? String(h['x-ntc-diag']).slice(0, 60) : undefined,
      via: / Line\//.test(ua) ? 'LINE' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mozilla/.test(ua) ? 'desktop' : 'other' }));
  } catch (e) { /* logging must never break a request */ }
  return res;
}
async function route(event) {
  const method = event.requestContext?.http?.method || 'GET';
  const path = (event.rawPath || '/').replace(/\/+$/, '') || '/';
  const seg = path.split('/').filter(Boolean);
  STRONG = seg[0] === 'admin' || (method === 'GET' && seg[0] === 'share' && seg[1] === 'event'); photoMap = null;
  let lock = null;
  try {
    // ---- public
    if (method === 'POST' && path === '/line/webhook') return await lineWebhook(event);
    if (method === 'GET' && /^\/share\/event\/[a-z0-9-]{1,24}$/.test(path)) return await shareEvent(seg[2]);
    if (method === 'GET' && path === '/catalog') {
      const [settings, products, viewer] = await Promise.all([getSettings(), listProducts(), getUser(event).catch(() => null)]);
      return json(200, {
        ...catalogView(settings, products, isAdminOf(settings, viewer), activeEvent(settings)),
        fullDates: await fullDates(settings),
      }, { 'cache-control': 'no-cache' });
    }
    if (method === 'GET' && seg[0] === 'img' && seg[1]) return getImage(seg[1]);
    if (method === 'POST' && path === '/orders') return await createOrder(event);
    if (method === 'POST' && path === '/inquiries') return await createInquiry(event);
    if (method === 'POST' && path === '/contact') return await createContact(event);
    if (method === 'POST' && path === '/t') return await trackVisit(event); // 行銷：瀏覽紀錄
    if (method === 'POST' && path === '/orders/lookup') { // 查詢訂單：訂單編號＋下單時填的手機
      const b = parseBody(event);
      const ip = event.requestContext?.http?.sourceIp || 'unknown';
      const rec = (await get('LOOKUPFAIL', ip)) || { count: 0, until: 0 };
      if (rec.until > Date.now()) throw new HttpError(429, '查詢太多次，請 15 分鐘後再試，或直接用 LINE 問我們');
      const digits = (v) => String(v ?? '').replace(/\D/g, '');
      const o = await get('ORDER', str(b.no, 20).toUpperCase().replace(/\s/g, ''));
      if (!o || digits(o.contact?.phone).length < 8 || digits(o.contact.phone) !== digits(b.phone)) {
        const count = (rec.count || 0) + 1;
        await put({ pk: 'LOOKUPFAIL', sk: ip, count: count >= 10 ? 0 : count, until: count >= 10 ? Date.now() + 15 * 60e3 : 0 });
        throw new HttpError(404, '找不到這筆訂單，請確認訂單編號和手機號碼');
      }
      return json(200, { no: o.orderNo, t: o.token, total: o.total });
    }
    if (seg[0] === 'orders' && seg[1]) {
      const q = new URLSearchParams(event.rawQueryString || '');
      if (method === 'GET' && seg.length === 2) {
        const o = await loadOrder(seg[1], event, q.get('t'));
        return json(200, { order: await withPhotos(publicOrder(o, await getSettings())) });
      }
      const b = parseBody(event);
      if (method === 'POST' && seg[2] === 'transfer') {
        const o = await loadOrder(seg[1], event, b.t);
        const last5 = String(b.last5 ?? '').trim();
        if (!/^\d{5}$/.test(last5)) throw bad('請填帳號末五碼（5 個數字）');
        if (settled(o) || o.status === 'cancelled') throw bad('這筆訂單不需要再回報匯款');
        const fields = { payment: { ...o.payment, last5, reportedAt: new Date().toISOString() } };
        if (o.status === 'pending') fields.status = 'reported'; // customer says the money is sent; the shop still confirms it arrived
        const n = await setOrder(o.orderNo, fields, `客人回報已匯款，末五碼 ${last5}`, o);
        const who = `${o.contact?.name || ''}${o.user?.name && o.user.name !== o.contact?.name ? `（LINE：${o.user.name}）` : ''}`;
        await notifyAdmins(`🏦 客人回報已轉帳\n訂單：${o.orderNo}\n客人：${who || '（未填）'}　${o.contact?.phone || ''}\n金額：$${o.total}\n帳號末五碼：${last5}\n\n請到網銀確認入帳後，在後台按「確認已收到款項」：\n${adminLink(o.orderNo)}`, transferCard(o, who, last5)).catch(() => {});
        return json(200, { order: await withPhotos(publicOrder(n, await getSettings())) });
      }
      if (method === 'POST' && seg[2] === 'pay') { // retry / switch payment
        const o = await loadOrder(seg[1], event, b.t);
        if (settled(o) || o.status === 'cancelled') throw bad('這筆訂單不需要付款');
        const settings = await getSettings();
        const m = b.method || o.payment.method;
        const viewer = await getUser(event).catch(() => null);
        checkPayment(m, o.total, publicSettings(settings, isAdminOf(settings, viewer)));
        const payment = { ...o.payment, method: m, deadline: m === 'transfer' ? addDays(twDate(), int(settings.transferDays, 2)) : o.payment.deadline };
        const n = await setOrder(o.orderNo, { payment }, m !== o.payment.method ? `改用 ${PAY_LABEL[m]} 付款` : '重新付款', o);
        return json(200, { next: await startPayment(n, b.returnBase, b.inLine) });
      }
    }
    if (method === 'GET' && path === '/me') {
      const u = await requireUser(event);
      if (u.shopAdmin) return json(200, { user: u, contact: null, orders: [], isAdmin: true });
      const [contact, orders, settings] = await Promise.all([
        get('USER', u.sub),
        queryAll({ IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': `USER#${u.sub}` }, ScanIndexForward: false }),
        getSettings(),
      ]);
      return json(200, {
        user: u,
        contact: contact ? pick(contact, ['name', 'phone', 'address']) : null,
        orders: orders.slice(0, 50).map((o) => publicOrder(o)),
        isAdmin: isAdminOf(settings, u),
      });
    }
    if (seg[0] === 'pay') {
      if (method === 'GET' && path === '/pay/linepay/confirm') return await linepayConfirm(event);
      if (method === 'GET' && path === '/pay/linepay/cancel') return await linepayCancel(event);
      if (method === 'POST' && path === '/pay/ecpay/notify') return await ecpayNotify(event);
      if (method === 'POST' && path === '/pay/ecpay/info') return await ecpayInfo(event);
      if (method === 'POST' && path === '/pay/ecpay/result') return await ecpayResult(event);
    }

    // ---- admin
    if (seg[0] === 'admin') {
      if (method === 'POST' && path === '/admin/claim') {
        const u = await requireUser(event);
        const b = parseBody(event);
        const s = await getSettings();
        if (!b.invite || b.invite !== s.adminInvite) throw new HttpError(403, '邀請碼不正確或已失效');
        if (u.shopAdmin) throw bad('邀請連結要用 LINE 帳號打開：請在手機 LINE 裡點這個連結');
        if (!u.shopAdmin && !(s.admins || []).some((a) => a.sub === u.sub)) { // a passcode session is already admin: nothing to add
          const admins = [...(s.admins || []), { sub: u.sub, name: u.name, picture: u.picture, addedAt: new Date().toISOString() }];
          await put({ ...s, pk: 'SETTINGS', sk: 'main', admins });
        }
        return json(200, { ok: true });
      }
      if (method === 'POST' && path === '/admin/bind-phone') { // 用手機號碼綁定：號碼要先被設定成「管理員手機」，每個號碼只能綁一個 LINE 帳號
        const u = await requireUser(event);
        if (u.shopAdmin) throw bad('請在 LINE 裡打開後台再綁定');
        const s = await getSettings();
        if (isAdminOf(s, u)) return json(200, { admin: true });
        const key = `${u.sub}`; const rec = (await get('BINDFAIL', key)) || { count: 0, until: 0 };
        if (rec.until > Date.now()) throw new HttpError(429, '輸入錯太多次，請 30 分鐘後再試');
        const digits = String(parseBody(event).phone ?? '').replace(/\D/g, '');
        if (OWNER_PHONE && digits === OWNER_PHONE) {
          const now0 = new Date().toISOString();
          await put({ ...s, pk: 'SETTINGS', sk: 'main', admins: [...(s.admins || []).filter((a) => a.sub !== u.sub), { sub: u.sub, name: u.name, picture: u.picture, addedAt: now0, via: 'owner-phone', owner: true }] });
          if (rec.count) await del('BINDFAIL', key);
          return json(200, { ok: true, name: u.name, owner: true });
        }
        const entry = digits.length >= 8 && (s.adminPhones || []).find((p) => p.phone === digits && !p.boundSub);
        if (!entry) {
          const count = (rec.count || 0) + 1;
          await put({ pk: 'BINDFAIL', sk: key, count: count >= 5 ? 0 : count, until: count >= 5 ? Date.now() + 30 * 60e3 : 0 });
          throw new HttpError(403, '這個手機號碼沒有被設定成管理員，或已經綁定過了');
        }
        const now = new Date().toISOString();
        const adminPhones = s.adminPhones.map((p) => (p === entry ? { ...p, boundSub: u.sub, boundName: u.name, boundAt: now } : p));
        await put({ ...s, pk: 'SETTINGS', sk: 'main', adminPhones, admins: [...(s.admins || []), { sub: u.sub, name: u.name, picture: u.picture, addedAt: now, via: 'phone' }] });
        if (rec.count) await del('BINDFAIL', key);
        return json(200, { ok: true, name: u.name });
      }
      if (method === 'POST' && path === '/admin/request') { // a LINE member who isn't an admin asks to become one
        const u = await requireUser(event);
        if (u.shopAdmin) return json(200, { admin: true });
        const s = await getSettings();
        if (isAdminOf(s, u)) return json(200, { admin: true });
        await put({ pk: 'ADMINREQ', sk: u.sub, name: u.name, picture: u.picture, at: new Date().toISOString() });
        return json(200, { pending: true });
      }
      if (method === 'POST' && path === '/admin/bind-line') { // 綁定：已用店家密碼登入的人，把自己的 LINE 帳號加成管理員（之後在 LINE 打開後台自動認得）
        const u = await requireUser(event);
        if (u.shopAdmin) throw bad('請在 LINE 裡打開後台再綁定');
        const s = await getSettings();
        if (!readSession(parseBody(event).adminToken, s)) throw new HttpError(403, '請先用店家密碼登入');
        if (!(s.admins || []).some((a) => a.sub === u.sub)) {
          await put({ ...s, pk: 'SETTINGS', sk: 'main', admins: [...(s.admins || []), { sub: u.sub, name: u.name, picture: u.picture, addedAt: new Date().toISOString(), via: 'passcode' }] });
        }
        return json(200, { ok: true, name: u.name });
      }
      if (method === 'POST' && path === '/admin/login') {
        const b = parseBody(event);
        const s = await getSettings();
        if (env.ALLOW_PASSCODE !== '1' || !s.adminPass) throw new HttpError(403, '後台只能用管理員的 LINE 帳號登入');
        const ip = event.requestContext?.http?.sourceIp || 'unknown';
        const rec = (await get('LOGINFAIL', ip)) || { count: 0, until: 0 };
        if (rec.until > Date.now()) throw new HttpError(429, '嘗試太多次，請 15 分鐘後再試');
        if (!checkPass(b.pass, s.adminPass)) {
          const count = (rec.count || 0) + 1;
          await put({ pk: 'LOGINFAIL', sk: ip, count: count >= 8 ? 0 : count, until: count >= 8 ? Date.now() + 15 * 60e3 : 0 });
          throw new HttpError(403, '密碼不正確');
        }
        if (rec.count) await del('LOGINFAIL', ip);
        return json(200, { token: signSession(s) });
      }
      let { settings, user: me } = await requireAdmin(event); // eslint-disable-line prefer-const
      if (method !== 'GET' && SETTINGS_WRITES.test(path)) { lock = await lockSettings(); settings = await getSettings(); } // 排到了：從最新的設定開始改
      if (OWNER_IDS.has(me.sub)) {
        const cur = (settings.admins || []).find((a) => a.sub === me.sub);
        if (!cur || cur.name !== me.name || cur.picture !== me.picture) {
          settings.admins = [...(settings.admins || []).filter((a) => a.sub !== me.sub), { sub: me.sub, name: me.name, picture: me.picture, addedAt: cur?.addedAt || new Date().toISOString(), owner: true, via: 'fixed' }];
          await put({ ...settings, pk: 'SETTINGS', sk: 'main' });
        }
      }
      if (seg[1] === 'ecpay' && seg[2]) {
        if (path === '/admin/ecpay/statement' && method === 'GET') return json(200, await ecStatement(new URLSearchParams(event.rawQueryString)));
        if (seg.length === 4 && seg[3] === 'refund' && method === 'POST') {
          if (!OWNER_IDS.has(me.sub)) throw new HttpError(403, '只有最大管理員可以辦理退款');
          const n = await refundCard(await get('ORDER', seg[2]), parseBody(event), me.sub);
          return json(200, { order: await withPhotos(adminOrder(n)), notification: n.notificationResult });
        }
        if (seg.length === 3 && method === 'GET') {
          const o = await get('ORDER', seg[2]); cardOrder(o);
          const detail = await cardDetail(o);
          if (detail.available && !o.payment.creditId && !o.payment.refundPending) {
            // Cache the verified legacy authorization ID: TradeNoAio permits only one download per minute.
            const card = pick(detail, ['creditId', 'card4', 'card6', 'authCode', 'authorized', 'fullOnly']);
            try { await writeCardPayment(o, { ...o.payment, ...card }); } catch (e) { if (e.status !== 409) throw e; }
          }
          return json(200, { detail, canRefund: OWNER_IDS.has(me.sub) });
        }
      }
      if (method === 'GET' && path === '/admin/orders') {
        const q = new URLSearchParams(event.rawQueryString || '');
        let orders = await queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'ORDER' }, ScanIndexForward: false });
        const status = q.get('status');
        if (status) orders = orders.filter(o => status === 'refunded' ? o.payment?.status === 'refunded' : o.status === status && !(status === 'paid' && o.payment?.status === 'refunded'));
        return json(200, { orders: await withPhotos(orders.map(adminOrder)), statuses: STATUS, canDeleteReal: OWNER_IDS.has(me.sub) });
      }
      if (method === 'PATCH' && seg[1] === 'orders' && seg[2]) {
        const o = await get('ORDER', seg[2]);
        if (!o) throw new HttpError(404, '找不到訂單');
        const b = parseBody(event);
        const fields = {}; const notes = [];
        // money first: an unpaid order only moves to 已付款 / 製作中 / 已出貨 / 已完成 when the shop explicitly confirms the payment arrived
        const AFTER_PAY = ['paid', 'making', 'shipped', 'done'];
        if (AFTER_PAY.includes(b.status) && b.status !== o.status && !settled(o) && !b.markPaid) {
          throw bad('這筆還沒確認收款。請先到網銀確認錢已入帳，再按「確認已收到款項」。');
        }
        if (b.status && Object.hasOwn(STATUS, b.status) && b.status !== o.status) {
          fields.status = b.status; notes.push(`狀態 → ${STATUS[b.status]}`);
        }
        if (o.payment?.status === 'refunded' && (b.markPaid || (b.status === 'paid' && b.status !== o.status))) throw bad('已退款的訂單不能重新確認收款');
        if (b.markPaid && !settled(o)) {
          fields.payment = { ...o.payment, status: 'paid', paidAt: new Date().toISOString(), confirmedBy: 'admin' };
          if (['pending', 'reported'].includes(fields.status || o.status)) fields.status = 'paid';
          notes.push('管理員確認已收款');
        }
        if (b.adminNote !== undefined) fields.adminNote = str(b.adminNote, 1000);
        if (b.adminMessage !== undefined) { fields.adminMessage = str(b.adminMessage, 500); notes.push('更新給客人的訊息'); }
        if (b.date && isTopupOnly(o)) throw bad('純補差額訂單無需配送日期');
        if (b.date && b.date !== o.date && /^\d{4}-\d{2}-\d{2}$/.test(b.date)) { fields.date = b.date; notes.push(`日期 ${o.date} → ${b.date}`); }
        const n = Object.keys(fields).length ? await setOrder(o.orderNo, fields, notes.join('；') || null, o) : o;
        if (fields.status || fields.date) {
          const from = o.status !== 'cancelled' && o.date;
          const to = n.status !== 'cancelled' && n.date;
          if (from !== to) {
            if (to) await takeDateSlot(to, { ...settings, maxOrdersPerDay: 0 });
            if (from) await releaseDateSlot(from);
          }
        }
        return json(200, { order: await withPhotos(adminOrder(n)), statusNotification: n.notificationResult,
          shippingNotification: fields.status === 'shipped' ? n.notificationResult : undefined });
      }
      if (method === 'DELETE' && seg[1] === 'orders' && seg[2]) {
        // 店家測試單：管理員可以刪。客人的真實訂單：只有最大管理員（OWNER_LINE_IDS）能刪，而且要已取消、從沒付過款
        const o = await get('ORDER', seg[2]);
        if (!o) throw new HttpError(404, '找不到訂單');
        if (!o.byShop) {
          if (!OWNER_IDS.has(me.sub)) throw new HttpError(403, '客人的訂單只有最大管理員可以刪除；請改成「已取消」');
          if (o.status !== 'cancelled') throw bad('要先把訂單改成「已取消」才能刪除');
          if (settled(o)) throw bad('這筆訂單收過款，不能刪除（保留付款紀錄）');
        }
        if (o.payment?.refundPending) throw bad('退款處理中，不能刪除訂單');
        await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk: 'ORDER', sk: o.orderNo },
          ConditionExpression: '#s = :s AND ' + (o.payment ? '#p = :p' : 'attribute_not_exists(#p)'),
          ExpressionAttributeNames: { '#s': 'status', '#p': 'payment' }, ExpressionAttributeValues: { ':s': o.status, ':p': o.payment },
        })).catch(e => { if (e.name === 'ConditionalCheckFailedException') throw new HttpError(409, '訂單已更新，請重新整理'); throw e; });
        if (o.date && o.status !== 'cancelled') await releaseDateSlot(o.date);
        return json(200, { ok: true });
      }
      if (method === 'GET' && path === '/admin/stats') { // 行銷
        const m = new URLSearchParams(event.rawQueryString || '').get('month') || '';
        const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m <= twDate().slice(0, 7) ? m : twDate().slice(0, 7);
        return json(200, await marketingStats(ym));
      }
      if (method === 'GET' && path === '/admin/inquiries') {
        const all = await queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'INQUIRY' }, ScanIndexForward: false, ConsistentRead: true }); // a request sent seconds ago must be there when the owner taps the LINE alert
        return json(200, { inquiries: all.slice(0, 300).map(inqView), statuses: INQ_STATUS });
      }
      if (seg[1] === 'inquiries' && seg[2] && ['PATCH', 'DELETE'].includes(method)) {
        const q = await get('INQUIRY', seg[2]);
        if (!q) throw new HttpError(404, '找不到這筆客製詢問');
        if (method === 'DELETE') { for (const u of q.photos || []) { const id = String(u).split('/img/')[1]; if (id) await delImage(id); } await del('INQUIRY', q.no); return json(200, { ok: true }); }
        const b = parseBody(event); const at = new Date().toISOString();
        if (b.status !== undefined) {
          if (!INQ_STATUS[b.status]) throw bad('狀態不正確');
          if (b.status !== q.status) { q.history = [...(q.history || []), { at, note: `${INQ_STATUS[q.status]} → ${INQ_STATUS[b.status]}（${me.name || '店家'}）` }]; q.status = b.status; }
        }
        if (b.adminNote !== undefined) q.adminNote = str(b.adminNote, 1000);
        if (b.quote !== undefined) q.quote = Math.max(0, int(b.quote));
        q.updatedAt = at; await put(q);
        return json(200, { inquiry: inqView(q) });
      }
      if (method === 'GET' && path === '/admin/requests') {
        const reqs = await queryAll({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'ADMINREQ' } });
        return json(200, { requests: reqs.map((r) => ({ sub: r.sk, name: r.name, picture: r.picture, at: r.at })) });
      }
      if (method === 'POST' && seg[1] === 'requests' && seg[2] && ['approve', 'reject'].includes(seg[3])) {
        const r = await get('ADMINREQ', seg[2]);
        if (!r) throw new HttpError(404, '找不到這個申請');
        if (seg[3] === 'approve' && !(settings.admins || []).some((a) => a.sub === r.sk)) {
          await put({ ...settings, pk: 'SETTINGS', sk: 'main', admins: [...(settings.admins || []), { sub: r.sk, name: r.name, picture: r.picture, addedAt: new Date().toISOString(), via: 'request' }] });
        }
        await del('ADMINREQ', r.sk);
        return json(200, { ok: true });
      }
      if (method === 'GET' && path === '/admin/products') return json(200, { products: await listProducts() });
      // 自訂商品分類：新增、改名、改單位／運送方式／介紹／封面、排順序（一次改一個，不會蓋到別人剛加的）
      if (method === 'PUT' && seg[1] === 'categories' && seg[2]) {
        const b = parseBody(event); const id = seg[2].toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20);
        if (!id || BUILT_IN.includes(id)) throw bad('分類代號不正確');
        const cats = catsOf(settings); const i = cats.findIndex((c) => c.id === id);
        const one = cleanCats([{ ...(i >= 0 ? cats[i] : { sort: Math.max(0, ...cats.map((c) => c.sort)) + 10 }), ...pick(b, ['name', 'unit', 'temp', 'intro', 'photo', 'sort']), id }])[0];
        if (!one) throw bad('請填分類名稱');
        if (cats.some((c) => c.id !== id && c.name === one.name)) throw bad(`已經有「${one.name}」這個分類了`);
        if (i < 0 && cats.length >= 12) throw bad('最多 12 個自訂分類');
        if (i >= 0) cats[i] = one; else cats.push(one);
        const next = { ...settings, categories: cats.sort((x, y) => x.sort - y.sort), pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { category: one, settings: adminView(next) });
      }
      if (method === 'PUT' && seg[1] === 'site-records' && seg.length === 5) {
        return json(200, await writeSiteRecord(settings, seg[2], seg[3], seg[4], parseBody(event)));
      }
      // 網站上的一個地方（11-23 k）：改字／換圖／改連結；value 空的＝用回網站原本的
      if (method === 'PUT' && seg[1] === 'site' && seg[2]) {
        const raw = decodeURIComponent(seg[2]);
        const key = raw.startsWith('cookie-field.') ? raw : raw.toLowerCase(); if (!SITE_KEY.test(key)) throw bad('位置代號不正確');
        const b = parseBody(event); const t = ['text', 'img', 'link'].includes(b.t) ? b.t : 'text'; const v = siteVal(t, b.value);
        const site = cleanSite(settings.site);
        if (!v.trim()) delete site[key];
        else {
          if (t === 'img' && !IMG_URL.test(v)) throw bad('照片網址不正確');
          if (t === 'link' && !SITE_LINK.test(v)) throw bad('連結要是 https:// 開頭的網址，或網站裡的一頁');
          site[key] = { t, v, l: str(b.l, 40), p: str(b.p, 30) };
        }
        const next = { ...settings, site, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next) });
      }
      // 商店頁的分類（11-23 j）：一次排好全部的順序 {order: [key…]}
      if (method === 'PUT' && seg[1] === 'tiles' && !seg[2]) {
        const order = parseBody(event).order; if (!Array.isArray(order)) throw bad('順序不正確');
        const tiles = cleanTiles(settings.tiles);
        order.filter((k) => typeof k === 'string' && TILE_KEY.test(k)).slice(0, 80).forEach((k, i) => { tiles[k] = { ...(tiles[k] || {}), sort: (i + 1) * 10 }; });
        const next = { ...settings, tiles: cleanTiles(tiles), pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next) });
      }
      // 一格分類：隱藏／顯示、名稱（內建的可麗露、馬林糖、客製）、名稱下面的小字。sub: null＝用回原本的小字；name: ''＝用回原本的名稱
      if (method === 'PUT' && seg[1] === 'tiles' && seg[2]) {
        const key = seg[2].toLowerCase(); if (!TILE_KEY.test(key)) throw bad('分類代號不正確');
        const b = parseBody(event); const tiles = cleanTiles(settings.tiles); const t = { ...(tiles[key] || {}) };
        if (b.hidden !== undefined) { if (b.hidden) t.hidden = true; else delete t.hidden; }
        if (b.name !== undefined) { if (str(b.name, 16)) t.name = str(b.name, 16); else delete t.name; }
        if (b.sub !== undefined) { if (Array.isArray(b.sub)) t.sub = b.sub; else delete t.sub; }
        const one = cleanTile(t); if (Object.keys(one).length) tiles[key] = one; else delete tiles[key];
        const next = { ...settings, tiles: cleanTiles(tiles), pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next) });
      }
      // 節慶活動（12-06）：整份活動清單一次存（順序＝同一天重疊時的優先順序）
      if (method === 'PUT' && seg[1] === 'events' && !seg[2]) {
        const raw = parseBody(event).events;
        const byId = new Map((await listProducts()).map((p) => [p.id, p]));
        // Validate raw input before the legacy normalizer can discard bad values.
        if (Array.isArray(raw)) for (const e of raw) {
          if (e && Object.hasOwn(e, 'shopTab')) validateShopTab(e.shopTab, byId);
        }
        const events = checkEvents(cleanEvents(raw));
        for (const e of events) for (const [id, v] of Object.entries(e.prices)) { const p = byId.get(id);
          if (!p) throw bad(`「${e.name}」的活動價商品已經不存在，請移除`);
          if (v >= int(p.price)) throw bad(`「${e.name}」：「${p.name}」的活動價 ${v} 要比原價 ${int(p.price)} 低`); }
        const eventIds = new Set(events.map(e => e.id));
        const homeSlides = { version: 2, slides: settings.homeSlides.slides
          .filter(row => row.type !== 'event' || eventIds.has(row.eventId))
          .map(row => row.linkType === 'event' && !events.some(e => row.link === eventOffer.eventLink(e.id))
            ? { ...row, linkType: 'none', link: '' } : row) };
        // Only new event IDs get a slide; an owner's deleted row stays deleted.
        const previousIds = new Set(cleanEvents(settings.events).map(e => e.id));
        const slideIds = new Set(homeSlides.slides.map(row => row.id));
        let note;
        for (const e of events) {
          const link = eventOffer.eventLink(e.id);
          if (previousIds.has(e.id) || homeSlides.slides.some(row => row.eventId === e.id || row.link === link)) continue;
          if (homeSlides.slides.length >= 10) {
            note = '首頁輪播已滿 10 張，新活動沒有加入輪播';
            break;
          }
          const base = 'event-' + e.id;
          let id = base, n = 1;
          while (slideIds.has(id)) id = base + '-' + n++;
          slideIds.add(id);
          homeSlides.slides.push({ id, type: 'event', eventId: e.id, image: '', alt: '',
            enabled: true, linkType: 'event', link, start: '', end: '' });
        }
        const next = { ...settings, events, homeSlides, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next, [...byId.values()]), active: activeEvent(next)?.id || null, ...(note ? { note } : {}) });
      }
      // 商店頁上一個分類的橫幅換成店主自己的圖；photo 空的＝用回網站原本的圖。一次改一張
      if (method === 'PUT' && seg[1] === 'banners' && seg[2]) {
        const key = seg[2].toLowerCase(); if (!/^[a-z0-9-]{1,26}$/.test(key)) throw bad('橫幅代號不正確');
        const photo = str(parseBody(event).photo, 300); if (photo && !IMG_URL.test(photo)) throw bad('照片網址不正確');
        const banners = cleanBanners(settings.banners); if (photo) banners[key] = photo; else delete banners[key];
        if (Object.keys(banners).length > 40) throw bad('橫幅太多了，先把用不到的拿掉');
        const next = { ...settings, banners, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next) });
      }
      // 刪掉一個自訂分類，裡面的商品一起刪（訂單上已經記下品名和價格，不受影響）
      if (method === 'DELETE' && seg[1] === 'categories' && seg[2]) {
        const id = seg[2].toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20); const cats = catsOf(settings);
        if (BUILT_IN.includes(id)) throw bad('這個分類不能刪');
        if (cats.some((c) => c.id === id)) {
          for (const p of (await listProducts()).filter((x) => x.category === id)) await del('PRODUCT', p.id);
          const next = { ...settings, categories: cats.filter((c) => c.id !== id), pk: 'SETTINGS', sk: 'main' };
          await put(next);
          return json(200, { settings: adminView(next), products: await listProducts() });
        }
        return json(200, { settings: adminView(settings), products: await listProducts() });
      }
      if (method === 'PUT' && seg[1] === 'products' && seg[2]) {
        const b = parseBody(event);
        const id = seg[2].replace(/[^a-z0-9-]/gi, '').slice(0, 40);
        if (!id) throw bad('商品代號不正確');
        const p = cleanProduct({ ...b, id }, (await get('PRODUCT', id)) || {}, settings);
        await put(p);
        return json(200, { product: pick(p, PRODUCT_FIELDS) });
      }
      // 編輯一個造型餅乾系列（像蝦皮的「編輯商品」）：系列的名稱、照片、描述、分類，加上它所有的選項（每一片），一次存好
      if (method === 'PUT' && seg[1] === 'cookie-series' && seg[2]) {
        const b = parseBody(event);
        const sid = seg[2].toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
        if (!sid) throw bad('系列代號不正確');
        const groupIds = new Set(cookieGroups(settings).map((g) => g.id));
        const list = seriesOf(settings);
        const at = list.findIndex((x) => x.id === sid);
        const se = cleanSeries({ ...(at >= 0 ? list[at] : {}), ...(b.series || {}), id: sid }, at >= 0 ? at : list.length, groupIds);
        if (!se.name) throw bad('請填商品名稱');
        if (at < 0 && list.length >= 80) throw bad('系列太多了（最多 80 個）');
        const series = at >= 0 ? list.map((x) => (x.id === sid ? se : x)) : [...list, { ...se, sort: b.series?.sort !== undefined ? se.sort : Math.max(0, ...list.map((x) => x.sort || 0)) + 10 }];
        const next = { ...settings, cookie: { ...settings.cookie, series }, pk: 'SETTINGS', sk: 'main' };
        const items = (Array.isArray(b.products) ? b.products : []).slice(0, 80);
        const olds = await Promise.all(items.map((x) => get('PRODUCT', str(x.id, 40).replace(/[^a-z0-9-]/gi, '')).then((o) => o || {})));
        const clean = items.map((x, i) => {
          if (olds[i].id && olds[i].category !== 'cookie') throw bad('商品代號重複');
          return cleanProduct({ ...x, category: 'cookie', series: sid, sort: x.sort ?? (i + 1) * 10 }, olds[i], next);
        });
        if (new Set(clean.map((p) => p.id)).size !== clean.length) throw bad('選項代號重複');
        const remove = (Array.isArray(b.remove) ? b.remove : []).map((x) => str(x, 40)).filter((x) => x && !clean.some((p) => p.id === x));
        const gone = (await Promise.all(remove.map((x) => get('PRODUCT', x)))).filter((p) => p && p.category === 'cookie' && p.series === sid);
        await put(next);
        for (let i = 0; i < clean.length; i += 10) await Promise.all(clean.slice(i, i + 10).map((p) => put(p)));
        for (const p of gone) await del('PRODUCT', p.id);
        return json(200, { settings: adminView(next), products: await listProducts() });
      }
      // 刪除一個系列（11-23 l）：不是真的丟掉，先放進 trash；裡面的餅乾原封不動（還掛在這個系列的代號上），按「復原」整個系列就跟原本一模一樣回來
      if (method === 'DELETE' && seg[1] === 'cookie-series' && seg[2]) {
        const gone = (settings.cookie.series || []).find((x) => x.id === seg[2]);
        const next = { ...settings, cookie: { ...settings.cookie, series: (settings.cookie.series || []).filter((x) => x.id !== seg[2]), trash: gone ? [{ ...gone, deletedAt: new Date().toISOString() }, ...trashOf(settings).filter((x) => x.id !== gone.id)].slice(0, 20) : trashOf(settings) }, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next), products: await listProducts() });
      }
      if (method === 'POST' && seg[1] === 'cookie-series' && seg[2] && seg[3] === 'restore') {
        const back = trashOf(settings).find((x) => x.id === seg[2]);
        if (!back) throw bad('找不到這個刪掉的商品，可能已經復原了');
        const list = seriesOf(settings);
        if (list.some((x) => x.id === back.id)) throw bad('這個商品已經在列表裡了');
        if (list.length >= 80) throw bad('系列太多了（最多 80 個）');
        const groupIds = new Set(cookieGroups(settings).map((g) => g.id));
        const { deletedAt, ...same } = back; // 跟刪掉之前一模一樣放回去；只有已經不存在的分類會拿掉
        const next = { ...settings, cookie: { ...settings.cookie, series: [...list, { ...same, groups: (same.groups || []).filter((g) => groupIds.has(g)) }], trash: trashOf(settings).filter((x) => x.id !== back.id) }, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next), products: await listProducts() });
      }
      // 沒有系列的餅乾（系列被刪掉了）一次全部搬進這個系列，排在原本的後面；照片、名稱、價格、上架都不變
      if (method === 'POST' && seg[1] === 'cookie-series' && seg[2] && seg[3] === 'adopt') {
        const to = seg[2]; const from = str(parseBody(event).from, 40);
        if (!seriesOf(settings).some((x) => x.id === to)) throw bad('找不到要搬進去的商品');
        if (!from || from === to || seriesOf(settings).some((x) => x.id === from)) throw bad('這些餅乾的商品還在，不用搬');
        const all = await listProducts(); const moving = all.filter((p) => p.category === 'cookie' && p.series === from);
        const sort = Math.max(0, ...all.filter((p) => p.category === 'cookie' && p.series === to).map((p) => p.sort || 0)); const at = new Date().toISOString();
        for (let i = 0; i < moving.length; i += 10) await Promise.all(moving.slice(i, i + 10).map((p, k) => ddb.send(new UpdateCommand({ TableName: TABLE, Key: { pk: 'PRODUCT', sk: p.id },
          UpdateExpression: 'SET series = :to, #s = :sort, updatedAt = :at', ConditionExpression: 'series = :from', ExpressionAttributeNames: { '#s': 'sort' },
          ExpressionAttributeValues: { ':to': to, ':from': from, ':sort': sort + (i + k + 1) * 10, ':at': at } })).catch((e) => { if (e.name !== 'ConditionalCheckFailedException') throw e; })));
        const next = { ...settings, cookie: { ...settings.cookie, trash: trashOf(settings).filter((x) => x.id !== from) }, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next), products: await listProducts(), moved: moving.length });
      }
      // 真的丟掉一個刪掉的系列：連同還掛在它上面的餅乾（搬走的不算）。這一步找不回來
      if (method === 'DELETE' && seg[1] === 'cookie-trash' && seg[2]) {
        const id = seg[2];
        if (seriesOf(settings).some((x) => x.id === id)) throw bad('這個商品還在列表裡，不能丟');
        const dead = (await listProducts()).filter((p) => p.category === 'cookie' && p.series === id);
        for (const p of dead) await del('PRODUCT', p.id);
        const next = { ...settings, cookie: { ...settings.cookie, trash: trashOf(settings).filter((x) => x.id !== id) }, pk: 'SETTINGS', sk: 'main' };
        await put(next);
        return json(200, { settings: adminView(next), products: await listProducts(), removed: dead.length });
      }
      if (method === 'DELETE' && seg[1] === 'products' && seg[2]) { await del('PRODUCT', seg[2]); return json(200, { ok: true }); }
      if (method === 'POST' && path === '/admin/images') return json(200, { url: await putImage(parseBody(event)) });
      if (method === 'GET' && path === '/admin/settings') {
        const products = activeShare(settings) ? await listProducts() : undefined;
        return json(200, { settings: adminView(settings, products), ready: { linepay: linepayReady(), ecpay: ecpayReady(), linepayEnv: env.LINEPAY_ENV || 'sandbox', ecpayEnv: env.ECPAY_ENV || 'stage', messaging: !!env.LINE_MESSAGING_TOKEN } });
      }
      if (method === 'PUT' && path === '/admin/settings') {
        const b = parseBody(event);
        const keys = ['leadDays', 'maxDays', 'maxOrdersPerDay', 'closedWeekdays', 'blockedDates', 'dateLabel', 'dateNote', 'shipping', 'freeShippingOver', 'freeShipBoxes', 'payments', 'bank', 'transferDays', 'canele', 'notice', 'shopNotes', 'terms', 'testMode', 'pauseOrders', 'cookie'];
        const next = { ...settings, ...pick(b, keys), pk: 'SETTINGS', sk: 'main' };
        if ('homeSlides' in b) next.homeSlides = validateHomeSlides(b.homeSlides, settings.events);
        if (Array.isArray(b.freeShipSkip)) next.freeShipSkip = [...new Set(b.freeShipSkip.map((x) => str(x, 20)).filter(Boolean))].slice(0, 40);
        if ('freeShipBoxes' in b) next.freeShipBoxes = Math.min(99, Math.max(0, int(b.freeShipBoxes)));
        // 店主還開著舊的後台頁（不知道 freeShipSkip）：存別的設定時，不要把新設定的免運盒數蓋回 0
        if (b.shopNotes !== undefined && b.freeShipSkip === undefined && !int(b.freeShipBoxes)) next.freeShipBoxes = settings.freeShipBoxes;
        if (b.shippingReminderDays !== undefined) {
          if (!Number.isInteger(b.shippingReminderDays) || b.shippingReminderDays < 0 || b.shippingReminderDays > 365) throw bad('出貨提醒天數請填 0 到 365 的整數');
          next.shippingReminderDays = b.shippingReminderDays;
        }
        if (b.shopNotes !== undefined) next.shopNotes = cleanNotes(b.shopNotes, settings.shopNotes);
        if (b.terms !== undefined) next.terms = cleanTerms(b.terms);
        if (b.packs !== undefined) next.packs = cleanPacks(b.packs);
        if (b.shipping) {
          const f = b.shipping.frozen || {}; const a = b.shipping.ambient || {};
          const tiers = (Array.isArray(f.tiers) ? f.tiers : []).map((t) => ({ upTo: int(t.upTo), fee: Math.max(0, int(t.fee)) })).filter((t) => t.upTo > 0).sort((x, y) => x.upTo - y.upTo);
          if (!tiers.length) throw bad('冷凍運費至少要有一個級距');
          next.shipping = {
            frozen: { label: str(f.label, 30) || DEFAULT_SETTINGS.shipping.frozen.label, tiers, maxPerParcel: Math.max(1, int(f.maxPerParcel) || tiers[tiers.length - 1].upTo) },
            // 馬林糖：級距。還開著舊版後台的人只會送單一 fee：那不是他改的，維持現有級距
            ambient: { label: str(a.label, 30) || DEFAULT_SETTINGS.shipping.ambient.label, tiers: cleanTiers(a.tiers).length ? cleanTiers(a.tiers) : ambientTiers(settings) },
          };
        }
        if (b.cookie) {
          const c = b.cookie; const cs = c.shipping || settings.cookie.shipping;
          const tiers = (Array.isArray(cs.tiers) ? cs.tiers : []).map((t) => ({ upTo: int(t.upTo), fee: Math.max(0, int(t.fee)) })).filter((t) => t.upTo > 0).sort((x, y) => x.upTo - y.upTo);
          if (!tiers.length) throw bad('餅乾運費至少要有一個級距');
          const groups = c.groups !== undefined ? cleanGroups(c.groups) : cookieGroups(settings);
          if (!groups.length) throw bad('至少要有一個分類');
          const groupIds = new Set(groups.map((g) => g.id));
          const ids = new Set();
          let series = (Array.isArray(c.series) ? c.series : settings.cookie.series).slice(0, 80).map((x, i) => cleanSeries(x, i, groupIds));
          if (Array.isArray(c.series)) { // 這裡只排順序、不刪系列（刪除只有「刪除」那顆按鈕）：還開著舊頁面的手機送來的清單會少幾個，少的照樣留著
            const sent = new Set(series.map((x) => x.id)); const gone = seriesOf(settings).filter((x) => !sent.has(x.id));
            if (gone.length) series = [...series, ...gone.map((x, i) => cleanSeries(x, series.length + i, groupIds))];
            const binned = new Set(trashOf(settings).map((x) => x.id)); series = series.filter((x) => !binned.has(x.id)); // 也不會把剛刪掉（在回收區）的又加回來
          }
          for (const x of series) { if (!x.id || !x.name) throw bad('每個系列都要有名稱'); if (ids.has(x.id)) throw bad('系列代號重複'); ids.add(x.id); }
          next.cookie = { minPieces: Math.min(200, Math.max(1, int(c.minPieces ?? settings.cookie.minPieces, 1))), shipping: { label: str(cs.label, 30) || DEFAULT_SETTINGS.cookie.shipping.label, tiers, mixMin: Math.max(0, int(cs.mixMin ?? settings.cookie.shipping.mixMin ?? DEFAULT_SETTINGS.cookie.shipping.mixMin)) }, groups, series, trash: trashOf(settings) };
        }
        let token;
        if (b.newAdminPass !== undefined && env.ALLOW_PASSCODE !== '1') throw bad('後台只能用 LINE 帳號登入，沒有店家密碼');
        if (b.newAdminPass !== undefined) { // set / change the 店家密碼: every older session stops working
          const np = String(b.newAdminPass);
          if (np.length < 6 || np.length > 40) throw bad('店家密碼要 6 個字以上');
          next.adminPass = hashPass(np); next.passVersion = (settings.passVersion || 1) + 1;
          if (!next.sessionSecret) next.sessionSecret = rand(32);
          token = signSession(next);
        }
        if (Array.isArray(b.addAdminPhones)) {
          const list = [...(settings.adminPhones || [])];
          for (const x of b.addAdminPhones) {
            const d = String(x.phone ?? '').replace(/\D/g, '');
            if (d.length < 8 || d.length > 15) throw bad('手機號碼格式不正確');
            if (!list.some((p) => p.phone === d)) list.push({ phone: d, label: str(x.label, 20), addedAt: new Date().toISOString() });
          }
          next.adminPhones = list;
        }
        if (Array.isArray(b.addAdminPhones) && b.addAdminPhones.some((x) => String(x.phone ?? '').replace(/\D/g, '') === OWNER_PHONE)) next.adminPhones = (next.adminPhones || []).filter((p) => p.phone !== OWNER_PHONE);
        if (Array.isArray(b.removeAdminPhones)) next.adminPhones = (next.adminPhones || settings.adminPhones || []).filter((p) => !b.removeAdminPhones.includes(p.phone));
        if (b.rotateInvite) next.adminInvite = randAlnum(10);
        if (Array.isArray(b.removeAdmins)) {
          if (b.removeAdmins.some((id) => OWNER_IDS.has(id))) throw new HttpError(403, '最大管理員是固定的，不能移除');
          const owner = isOwnerOf(settings, me);
          if (!owner && (next.admins || []).some((a) => a.owner && b.removeAdmins.includes(a.sub))) throw new HttpError(403, '負責人只能由負責人自己移除');
          next.admins = (next.admins || []).filter((a) => !b.removeAdmins.includes(a.sub));
        }
        await put(next);
        return json(200, { settings: adminView(next), token });
      }
    }
    if (method === 'GET' && path === '/') return json(200, { ok: true, service: 'ntcookie-api' });
    return json(404, { error: 'not found' });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: '系統忙碌中，請稍後再試' });
  } finally { if (lock) await unlockSettings(lock); }
}
