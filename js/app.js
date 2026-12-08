/* N.T Cookie × N.T Canelé — shared shop code: LINE login (LIFF), API, cart, sheets, calendar */
(function () {
  const CFG = window.NTC_CONFIG || {};

  // Each section shares the same fluted outline. Stacking the tapered sections
  // in perspective lets the pastry turn upright, with a stationary shadow.
  function caneleIllustration() {
    const ring = (petal) => Array.from({ length: 10 }, (_, i) =>
      `<use href="#${petal}" transform="rotate(${36 * i})"/>`).join('');
    const crust = Array.from({ length: 49 }, (_, i) => {
      const t = i / 48;
      const radius = 1.13 - .2 * t + .035 * Math.sin(Math.PI * t)
        - .036 * Math.pow(1 - t, 18) - .03 * Math.pow(t, 15);
      return `<g transform="translate(90 ${110 - 62 * t}) scale(${radius} ${radius * .5})"><use class="pastry-turn" href="#turn-crust"/></g>`;
    }).join('');
    return `<svg class="portrait-pastry" viewBox="0 0 180 160" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="turn-caramel" x1="0" y1=".25" x2=".98" y2=".75" gradientUnits="objectBoundingBox">
          <stop stop-color="#3d1c12"/><stop offset=".24" stop-color="#75371e"/>
          <stop offset=".49" stop-color="#b36b37"/><stop offset=".66" stop-color="#9f5028"/>
          <stop offset="1" stop-color="#492116"/>
        </linearGradient>
        <radialGradient id="turn-honey" cx=".42" cy=".81" r=".77">
          <stop stop-color="#dfa260"/><stop offset=".47" stop-color="#b76a34"/>
          <stop offset=".81" stop-color="#904a26"/><stop offset="1" stop-color="#70391f"/>
        </radialGradient>
        <radialGradient id="turn-well" cx=".52" cy=".76" r=".72">
          <stop stop-color="#a25e34"/><stop offset=".57" stop-color="#824224"/><stop offset="1" stop-color="#522819"/>
        </radialGradient>
        <radialGradient id="turn-shadow">
          <stop stop-color="#73452e" stop-opacity=".23"/><stop offset="1" stop-color="#73452e" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="turn-glaze" x1="0" y1=".3" x2="1" y2=".62">
          <stop stop-color="#462010" stop-opacity=".3"/><stop offset=".31" stop-color="#ffc98b" stop-opacity=".18"/>
          <stop offset=".58" stop-color="#92421b" stop-opacity=".02"/><stop offset=".88" stop-color="#421c10" stop-opacity=".43"/>
          <stop offset="1" stop-color="#773f23" stop-opacity=".2"/>
        </linearGradient>
        <rect id="turn-light" width="124" height="122" fill="url(#turn-glaze)"/>
        <filter id="turn-finish" filterUnits="userSpaceOnUse" x="28" y="21" width="124" height="122">
          <feImage href="#turn-light" x="28" y="21" width="124" height="122"/>
          <feComposite in2="SourceGraphic" operator="atop" result="glazed"/>
          <feTurbulence type="fractalNoise" baseFrequency=".29 .42" numOctaves="3"/>
          <feColorMatrix values="0 0 0 0 .20  0 0 0 0 .075  0 0 0 0 .025  .55 0 0 0 -.22"/>
          <feComposite in2="SourceGraphic" operator="in"/>
          <feBlend in2="glazed" mode="multiply"/>
        </filter>
        <path id="turn-lobe" d="M0 0 L-14 42.9 C-9.8 44.2 -10.2 52 -2 53.5 C8.5 55.4 8.7 45.4 14 42.9 Z"/>
        <g id="turn-crust" fill="url(#turn-caramel)">
          <circle r="45" fill="#69331f"/>${ring('turn-lobe')}
        </g>
        <g id="turn-petal">
          <use href="#turn-lobe" fill="url(#turn-honey)"/>
          <path d="M-6 47 Q-4 51 .7 50.6 M3.5 49.7 L5 48.2" fill="none" stroke="#f3c18b" stroke-opacity=".72" stroke-linecap="round" stroke-width="1.25"/>
          <path d="M-8 42 Q-6.6 36 -4.8 32 M4 28 l1.3 -2.6" fill="none" stroke="#864825" stroke-opacity=".56" stroke-linecap="round" stroke-width="1.1"/>
          <path d="M-3.6 39l.4 -.6 M1.2 44h.4 M3.7 33.1l.6 -.8" stroke="#713721" stroke-opacity=".65" stroke-width="1.5" stroke-linecap="round"/>
        </g>
        <g id="turn-crown">
          <circle r="45" fill="#93512e"/>${ring('turn-petal')}
          <path d="M-15 -4 Q-14 -13 -6 -12 Q0 -17 7 -12 Q16 -12 16 -4 Q21 3 13 8 Q10 15 2 13 Q-6 17 -11 10 Q-20 8 -15 -4Z" fill="url(#turn-well)"/>
          <path d="M-13 8 Q-9 15 -3 13 M5 13 Q10 13 12 9" fill="none" stroke="#e2a469" stroke-width="1.5" stroke-linecap="round"/>
        </g>
      </defs>
      <ellipse cx="92" cy="142" rx="59" ry="8" fill="url(#turn-shadow)"/>
      <g filter="url(#turn-finish)">
        ${crust}
        <g transform="translate(90 48) scale(.9 .45)"><use class="pastry-turn" href="#turn-crown"/></g>
      </g>
    </svg>`;
  }

  const sideways = matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
  let portraitNotice;
  let portraitScrollY = sideways.matches ? null : scrollY;
  if (matchMedia('(pointer: coarse)').matches) {
    // A wide layout can be shorter than the old scroll offset (e.g. admin order rows).
    window.addEventListener('scroll', () => {
      // WebKit may dispatch the resize-induced scroll before the media query updates.
      if (innerWidth <= innerHeight && !portraitNotice?.open) portraitScrollY = scrollY;
    }, { passive: true });
  }
  function syncOrientation() {
    // Exclude short tablet/laptop windows and portrait phones with the keyboard up.
    const shortSide = Math.min(screen.width, screen.height);
    if (!sideways.matches || shortSide > 500 || innerWidth <= shortSide) {
      if (portraitNotice?.open) {
        portraitNotice.close();
        if (portraitScrollY !== null) window.scrollTo({ top: portraitScrollY, behavior: 'instant' });
      }
      return;
    }
    if (!portraitNotice) {
      portraitNotice = document.createElement('dialog');
      portraitNotice.className = 'portrait-notice';
      portraitNotice.setAttribute('aria-labelledby', 'portrait-instruction');
      portraitNotice.innerHTML = `${caneleIllustration()}
        <p id="portrait-instruction">請將手機轉為直式瀏覽</p>
        <svg class="portrait-hint" viewBox="0 0 32 30" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="16" y="6" width="11" height="19" rx="2.8"/><path d="M20 21.8h3 M4.5 16.5a9 9 0 0 1 7.9-9.2 M9 4.8l3.5 2.5-2.6 3.6"/>
        </svg>`;
      portraitNotice.addEventListener('cancel', event => event.preventDefault());
      portraitNotice.addEventListener('click', event => event.stopPropagation());
      // After Tab, WebKit can target the document body even with a modal open.
      window.addEventListener('keydown', event => {
        if (portraitNotice.open) event.stopPropagation();
      }, true);
      document.body.append(portraitNotice);
    }
    if (!portraitNotice.open) portraitNotice.showModal();
  }
  sideways.addEventListener('change', syncOrientation);
  screen.orientation?.addEventListener('change', syncOrientation);
  syncOrientation();

  // Keep the loading backdrop visible briefly on fast page loads.
  let openingTimer;
  function showPageOpening() {
    const root = document.documentElement;
    root.classList.add('page-opening');
    clearTimeout(openingTimer);
    requestAnimationFrame(() => {
      openingTimer = setTimeout(() => root.classList.remove('page-opening'), 650);
    });
  }
  showPageOpening();
  window.addEventListener('pageshow', (event) => { if (event.persisted) showPageOpening(); });

  // Stale-page guard: LINE's browser can keep an old copy of a page for ~10 minutes after an update.
  // Every page load asks the server for the current version (a ~300-byte file); if this copy is older, reload it once
  // under a fresh URL. The reload is remembered per page + version, so it can never loop.
  // A copy that may have come from that cache is kept invisible until the check is done (the `vchk` class set by the
  // little script in each page's <head>), so customers never see the old page flash first.
  // Links inside the site always ask for the newest copy (a `_v` in the URL the browser has not cached), so moving
  // between pages never shows an old one.
  const show = () => document.documentElement.classList.remove('vchk');
  let latestV = (CFG.version || '').replace(/\s+/g, '');
  function checkVersion() {
    fetch('js/config.js?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((t) => {
      const latest = (/version:\s*'([^']+)'/.exec(t) || [])[1];
      if (!latest || latest === CFG.version) return show();
      latestV = latest.replace(/\s+/g, '');
      const key = latest + '|' + location.pathname;
      try { if (sessionStorage.getItem('ntc-vreload') === key) return show(); sessionStorage.setItem('ntc-vreload', key); } catch (e) { return show(); }
      const u = new URL(location.href); u.searchParams.set('_v', latestV);
      location.replace(u.toString());
    }).catch(show);
  }
  checkVersion();
  if (location.pathname.endsWith('/shop.html')) {
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) checkVersion();
    });
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const raw = a.getAttribute('href') || ''; if (!raw || raw[0] === '#') return;
    let u; try { u = new URL(raw, location.href); } catch (x) { return; }
    if (u.origin !== location.origin || !/\.html$/.test(u.pathname) || !latestV) return;
    u.searchParams.set('_v', latestV); a.href = u.toString(); // the browser then follows the updated link as usual
  });
  const NTC_CONFIG_LIFF = () => !!CFG.liffId;
  const NTC = (window.NTC = {});
  const $ = (s, el = document) => el.querySelector(s);
  NTC.$ = $;
  NTC.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  NTC.money = (n) => '$' + Number(n || 0).toLocaleString('en-US');
  const discountNumber = pct => pct % 10 === 0 ? pct / 10 : pct;
  NTC.discountText = pct => discountNumber(pct) + ' 折';
  NTC.priceHtml = (price, listPrice, qty = 1, prefix = '') => {
    const amount = value => prefix + NTC.money(value * qty);
    return (listPrice == null ? '' : `<del class="list-price"><span class="sr-only" data-edit="price.original" data-edit-label="原價">原價</span>${amount(listPrice)}</del><span class="sr-only" data-edit="price.offer" data-edit-label="活動價">活動價</span>`) + amount(price);
  };
  NTC.originalSubtotal = lines => lines?.some(l => l.listPrice != null)
    ? lines.reduce((sum, l) => sum + (l.listPrice ?? l.price) * l.qty, 0) : undefined;
  NTC.rememberOrderPricing = order => {
    const pricing = { total: order.total, subtotal: order.subtotal, originalSubtotal: NTC.originalSubtotal(order.lines), event: order.event || null };
    try {
      const list = JSON.parse(localStorage.getItem('ntc-orders') || '[]');
      const entry = list.find(o => o.no === order.orderNo);
      if (entry) {
        Object.assign(entry, pricing);
        localStorage.setItem('ntc-orders', JSON.stringify(list));
      }
    } catch (e) { /* 私密瀏覽仍可顯示這次取得的優惠 */ }
    return pricing;
  };
  NTC.orderOffer = order => {
    const original = order.originalSubtotal ?? NTC.originalSubtotal(order.lines);
    const savings = original == null ? 0 : original - order.subtotal;
    const event = order.event;
    if (!event && !(savings > 0)) return '';
    const label = event ? NTC.esc(event.name) + (event.pct ? NTC.copyParts('order.discount')`優惠（${discountNumber(event.pct)} 折）` : NTC.inlineCopy('price.offer', '活動價', '活動價')) : NTC.inlineCopy('order.offer', '活動優惠', '活動優惠');
    return `<span class="event-offer">${label}${savings > 0 ? NTC.copyParts('order.savings')`・已省 ${NTC.money(savings)}` : ''}</span>`;
  };
  NTC.eventFreeShippingHtml = ({ name, qty }) => NTC.inlineCopy('delivery.free', '免運', '免運')
    + NTC.copyParts('delivery.event-threshold')`（${name}滿 ${qty} 盒）`;
  NTC.orderShippingOfferHtml = (shipping) => {
    const { eventFree, boxFree, parts } = shipping;
    const rows = (eventFree || boxFree) && parts?.length ? parts : [shipping];
    return rows.map((part) => {
      const parcels = part.parcels > 1 ? NTC.copyParts('cart.parcels')`（${part.parcels} 件）` : '';
      const label = NTC.inlineCopy('order.shipping', '運費標籤', '運費') + (part.label ? `（${NTC.esc(part.label)}${parcels}）` : '');
      let amount = part.fee === 0 ? NTC.inlineCopy('delivery.free', '免運', '免運') : NTC.money(part.fee); // 0 元一律顯示免運（滿多少免運、0 元級距也是）
      if (part.kind === 'frozen' && part.fee === 0) {
        if (eventFree) amount = NTC.eventFreeShippingHtml(eventFree);
        else if (boxFree) amount = NTC.inlineCopy('delivery.free', '免運', '免運') + NTC.copyParts('delivery.box-threshold')`（滿 ${boxFree.qty} 盒）`;
      }
      return `<div class="row"><span>${label}</span><span class="sp"></span><span>${amount}</span></div>`;
    }).join('');
  };
  // 11-23 h: copy, with a fallback for in-app browsers that block the clipboard API
  NTC.copyText = async (v) => {
    try { await navigator.clipboard.writeText(v); return true; } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea'); ta.value = v; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:0;top:0;opacity:0;font-size:16px';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, v.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove(); return ok;
  };
  NTC.HOME = CFG.home || 'index.html';
  document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('a[href="index.html"]').forEach((a) => a.setAttribute('href', NTC.HOME)));
  NTC.asset = (u) => (!u ? '' : /^https?:|^data:/.test(u) ? u : (CFG.base || '') + u);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const sess = { // tester flags live on this device so they survive LINE opening each link in a new tab
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };

  // test-only: ?devkey=…&devuser=Uxxx|名字 (only honoured by the dev API)
  const qs = new URLSearchParams(location.search);
  if (qs.get('devkey')) sess.set('ntc-devkey', qs.get('devkey'));
  if (qs.get('devuser')) sess.set('ntc-devuser', qs.get('devuser'));
  if (qs.get('api')) sess.set('ntc-api', qs.get('api'));
  const API = sess.get('ntc-api') || CFG.api;
  NTC.apiBase = API;

  // ---------------- toast / loading
  let toastEl, toastTimer;
  function showToast(ms) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
    return toastEl;
  }
  NTC.toast = (msg, ms = 2200, copyKey) => {
    NTC.setCopy(showToast(ms), copyKey, '提示訊息・' + msg.slice(0, 25), msg);
  };
  NTC.toastHtml = (html, ms = 2200) => {
    const el = showToast(ms);
    NTC.setCopy(el, null, '', '');
    el.innerHTML = html;
  };
  let coverEl;
  NTC.loading = (on, msg = '處理中…', copyKey) => {
    if (!coverEl) { coverEl = document.createElement('div'); coverEl.className = 'loading-cover'; coverEl.innerHTML = '<div class="spinner"></div><div class="m"></div>'; document.body.appendChild(coverEl); }
    if (on) NTC.setCopy(coverEl.querySelector('.m'), copyKey || (msg === '處理中…' ? 'common.processing' : null), '處理進度・' + msg, msg);
    coverEl.classList.toggle('show', !!on);
  };

  // ---------------- LINE (LIFF)
  let liffP = null;
  NTC.liff = () => (liffP ||= (async () => {
    if (!CFG.liffId) return null;
    if (window.__liffGo) return new Promise(() => {}); // this page is only LINE's doorway to another page: index.html's own early init is already taking us there
    if (!window.liff) {
      await new Promise((ok) => { const s = document.createElement('script'); s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js'; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
    }
    if (!window.liff) return null;
    try { await window.liff.init({ liffId: CFG.liffId }); return window.liff; } catch (e) { console.warn('liff.init', e); return null; }
  })());
  NTC.inLine = () => !!(window.liff && window.liff.isInClient && window.liff.isInClient());
  NTC.inLineApp = () => NTC.inLine() || / Line\//i.test(navigator.userAgent); // LINE's own browser (LIFF or a link tapped in a chat)
  NTC.isAdminHere = () => { try { return localStorage.getItem('ntc-is-admin') === '1'; } catch (e) { return false; } };
  NTC.markAdmin = (yes) => { try { yes ? localStorage.setItem('ntc-is-admin', '1') : localStorage.removeItem('ntc-is-admin'); } catch (e) { /* ignore */ } };
  NTC.isDev = () => !!(sess.get('ntc-devkey') && sess.get('ntc-devuser'));
  // 行銷（11-30）：每打開一頁，送一個匿名的「來過」給後台的行銷報表（哪一頁、從哪裡來）。不送名字、電話；店家自己的手機、機器人不送。
  // sid＝這一次逛（30 分鐘沒動就算新的一次），vid＝這支手機（看新客／回頭客）。
  // NTC.track(ev, extra)：cart（item＝商品 id）、order（value＝金額、no＝訂單編號）、view（item＝s:系列）、search（q、n＝找到幾個）
  // 資料只存在自己的後台（店主 11-30：不用 Google Analytics）
  NTC.track = (() => {
    const FILE = ((location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '')) || 'index';
    const QS = new URLSearchParams(location.search);
    const skip = () => FILE === 'admin' || FILE === 'home' || window.__liffGo || NTC.isAdminHere() || NTC.isDev() || /bot|crawl|spider|slurp|HeadlessChrome|Lighthouse/i.test(navigator.userAgent);
    const rid = () => { const a = new Uint8Array(12); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => (a[i] = Math.random() * 256)); return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[b & 63]).join(''); };
    function source() {
      const u = (QS.get('utm_source') || '').toLowerCase(); const ua = navigator.userAgent;
      let ref = ''; try { const r = new URL(document.referrer); if (r.origin !== location.origin) ref = r.hostname; } catch (e) { /* no referrer */ }
      const s = u + ' ' + ref;
      if (/ Line\//i.test(ua) || u === 'line' || /(^|\.)line\.(me|naver\.jp)$/.test(ref)) return 'line';
      if (/Instagram/.test(ua) || /instagram|\big\b/.test(s)) return 'ig';
      if (/FBAN|FBAV/.test(ua) || /facebook|\bfb\b/.test(s)) return 'fb';
      if (/threads/.test(s)) return 'threads';
      if (/google/.test(s)) return 'google';
      return u || ref ? 'other' : 'direct';
    }
    const privateQ = (q) => /\d{6,}|^\s*NT\d/i.test(String(q || '').replace(/[\s-]/g, '')); // 搜尋框裡打的是電話、訂單編號：不記
    function send(extra) {
      if (skip() || (extra.ev === 'search' && privateQ(extra.q))) return;
      let v = store.get('ntc-visit', null); const now = Date.now(); let vid = store.get('ntc-vid', ''); let nv = false;
      if (!vid) { vid = rid(); nv = true; store.set('ntc-vid', vid); }
      // 加入購物車、下單：算在正在逛的這一次（就算挑很久超過 30 分鐘）；只有打開新的一頁才會開始新的一次
      const fresh = !v || !v.sid || (extra.page && now - (v.at || 0) > 30 * 60e3);
      if (fresh) v = { sid: rid(), day: new Date(now + 8 * 3600e3).toISOString().slice(0, 10) };
      if (extra.page && !fresh && v.last === extra.page + (extra.item || '') && now - (v.at || 0) < 4000) return; // 同一頁剛剛才送過（例如換新版自動重新整理）
      v.at = now; if (extra.page) v.last = extra.page + (extra.item || ''); store.set('ntc-visit', v);
      const camp = fresh ? (QS.get('utm_campaign') || '').slice(0, 40) : '';
      const body = JSON.stringify({ sid: v.sid, day: v.day, vid, nv: nv || undefined, src: fresh ? source() : undefined, camp: camp || undefined, ...extra });
      try { if (navigator.sendBeacon && navigator.sendBeacon(API + '/t', new Blob([body], { type: 'text/plain' }))) return; } catch (e) { /* fall back */ }
      try { fetch(API + '/t', { method: 'POST', body, keepalive: true, headers: { 'content-type': 'text/plain' } }).catch(() => {}); } catch (e) { /* never matters */ }
    }
    const pageItem = FILE === 'cookies' && QS.get('s') ? 's:' + QS.get('s') : FILE === 'cookies' && QS.get('g') ? 'g:' + QS.get('g') : FILE === 'category' && QS.get('c') ? 'c:' + QS.get('c') : '';
    try { send({ page: FILE, item: /^[sgc]:[a-z0-9-]{1,40}$/.test(pageItem) ? pageItem : undefined }); } catch (e) { /* tracking must never break the page */ }
    return (ev, x = {}) => { try { if (skip()) return; send({ ev, item: x.item, q: x.q, n: x.n }); } catch (e) { /* ignore */ } };
  })();
  // a LINE login only counts while its ID token is still valid (LINE's token lasts about an hour outside the LINE app)
  NTC.idToken = async () => {
    const l = await NTC.liff(); if (!l || !l.isLoggedIn()) return null;
    const t = l.getIDToken(); const d = l.getDecodedIDToken();
    if (t && d && d.exp * 1000 > Date.now() + 60e3) return t;
    const at = l.getAccessToken(); // LINE's own browser sometimes gives no ID token: the access token still identifies the user
    if (at) return 'lat.' + at;
    try { l.logout(); } catch (e) { /* ignore */ }
    return null;
  };
  // tiny, token-free note sent with API calls so login problems show up in the server log
  NTC.diag = () => { const l = window.liff; if (!l || !l.isLoggedIn) return 'noliff'; try { return `in=${l.isInClient() ? 1 : 0};li=${l.isLoggedIn() ? 1 : 0};id=${l.getIDToken() ? 1 : 0};at=${l.getAccessToken() ? 1 : 0};ua=${/ Line\//i.test(navigator.userAgent) ? 'line' : 'other'}`; } catch (e) { return 'err'; } };
  NTC.loggedIn = async () => (NTC.isDev() ? true : !!(await NTC.idToken()));
  NTC.lineProfile = async () => {
    if (NTC.isDev()) { const [sub, name] = sess.get('ntc-devuser').split('|'); return { sub, name: name || '測試', picture: '' }; }
    const l = await NTC.liff(); if (!l || !l.isLoggedIn()) return null;
    const t = l.getDecodedIDToken(); if (t) return { sub: t.sub, name: t.name, picture: t.picture };
    try { const p = await l.getProfile(); return { sub: p.userId, name: p.displayName, picture: p.pictureUrl || '' }; } catch (e) { return null; }
  };
  NTC.login = async () => {
    const l = await NTC.liff();
    if (!l) { NTC.toast('LINE 登入暫時無法使用，請稍後再試', 2200, 'account.login-error'); return; }
    l.login({ redirectUri: location.href.split('#')[0] });
  };
  NTC.logout = async () => { const l = await NTC.liff(); if (l && l.isLoggedIn()) l.logout(); NTC.markAdmin(false); };
  NTC.chatUrl = (text) => 'https://line.me/R/oaMessage/' + encodeURIComponent(CFG.lineId || '@ntcookie') + '/' + (text ? '?' + encodeURIComponent(text) : '');
  NTC.open = (url, external) => {
    if (window.liff && NTC.inLine() && (external || /^https?:/.test(url) && !url.startsWith(location.origin))) { window.liff.openWindow({ url, external: !!external }); return; }
    location.href = url;
  };

  // ---------------- API
  // 店家密碼登入：通行證存在這支裝置，後台頁優先用它；其他頁沒有 LINE 登入時才用（讓店家關店時也能自己測試下單）
  NTC.adminToken = () => sess.get('ntc-admin') || '';
  NTC.setAdminToken = (t) => { try { t ? localStorage.setItem('ntc-admin', t) : localStorage.removeItem('ntc-admin'); } catch (e) { /* ignore */ } };
  const networkMessages = {
    'common.network-error': '網路連線不穩，請再試一次',
    'common.timeout': '連線太久沒有回應。請重新整理看看剛剛的有沒有存好，再試一次',
    'common.busy': '系統忙碌中，請稍後再試',
  };
  const networkKeys = new Map(Object.entries(networkMessages).map(([key, text]) => [text, key]));
  NTC.errorHtml = message => networkKeys.has(message) ? NTC.inlineCopy(networkKeys.get(message), '連線提示', message) : NTC.esc(message);
  NTC.api = async (path, { method = 'GET', body, asLine = false } = {}) => {
    const h = {};
    if (body !== undefined) h['content-type'] = 'application/json';
    if (NTC_CONFIG_LIFF()) h['x-ntc-diag'] = NTC.diag();
    const adm = NTC.adminToken();
    if (NTC.isDev()) { h['x-dev-key'] = sess.get('ntc-devkey'); h['x-dev-user'] = encodeURIComponent(sess.get('ntc-devuser')); }
    else if (adm && (NTC.preferAdmin || (path.startsWith('/admin/') && NTC.editRequested()) || (path === '/catalog' && window.NTCEventTheme?.previewTheme)) && !asLine) h.authorization = 'Bearer ' + adm;
    else { const t = await NTC.idToken().catch(() => null); if (t) h.authorization = 'Bearer ' + t; else if (adm) h.authorization = 'Bearer ' + adm; }
    // A phone's network often drops an idle connection without telling anyone: the request goes out and no answer ever comes.
    // Reading (GET): give up on that connection after 8 s and ask once more on a new one. Writing: stop after 45 s and say so (never sent twice).
    const send = async (ms) => {
      const ac = typeof AbortController === 'function' ? new AbortController() : null; const timer = ac ? setTimeout(() => ac.abort(), ms) : 0;
      try { return await fetch(API + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ac ? ac.signal : undefined }); }
      finally { clearTimeout(timer); }
    };
    let r;
    // 綠界限流，對帳檔每分鐘只能下載一次。
    const gatewayRead = method === 'GET' && path.startsWith('/admin/ecpay/');
    try { r = await send(gatewayRead ? 22000 : method === 'GET' ? 8000 : 45000); }
    catch (e) {
      if (gatewayRead) throw new Error('綠界查詢未完成，請稍後再試');
      if (method !== 'GET') throw new Error(e && e.name === 'AbortError' ? networkMessages['common.timeout'] : networkMessages['common.network-error']);
      try { r = await send(15000); } catch (e2) { throw new Error(networkMessages['common.network-error']); }
    }
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && adm && h.authorization === 'Bearer ' + adm) NTC.setAdminToken(''); // passcode session expired or the passcode changed
    if (!r.ok) { const e = new Error(data.error || networkMessages['common.busy']); e.status = r.status; throw e; }
    return data;
  };
  let catP = null;
  NTC.catalog = () => (catP ||= NTC.api('/catalog').then(c => {
    if (window.NTCEventTheme?.storefront) NTC.applySite(c.settings.site || {});
    c.byId = Object.fromEntries(c.products.map(p => [p.id, p]));
    window.NTCEventTheme?.render(c);
    return c;
  }).catch(e => {
    catP = null;
    window.NTCEventTheme?.catalogFailed();
    throw e;
  })); // a failed load is not remembered: the next call asks again

  // ---------------- cart (kept in this browser)
  const CK = 'ntc-cart-v1';
  const keyOf = (i) => i.type === 'canele-assorted' ? `a|${i.mode}|${[...i.flavors].sort().join(',')}` : `p|${i.productId}|${i.text || ''}`;
  NTC.cart = {
    items: () => store.get(CK, []),
    save(items) { store.set(CK, items); NTC.refreshCart(); },
    add(item) {
      const items = this.items(); const k = keyOf(item); const ex = items.find((i) => keyOf(i) === k);
      if (ex) ex.qty += item.qty; else items.push(item);
      this.save(items); NTC.track('cart', { item: item.productId || 'assorted', qty: item.qty });
    },
    setQty(idx, q, max = 200) { const items = this.items(); if (!items[idx]) return; items[idx].qty = Math.max(1, Math.min(max, q)); this.save(items); },
    remove(idx) { const items = this.items(); items.splice(idx, 1); this.save(items); },
    clear() { this.save([]); },
    qtyOf(productId) { return this.items().filter((i) => i.type === 'product' && i.productId === productId).reduce((a, i) => a + i.qty, 0); },
  };
  NTC.date = { get: () => store.get('ntc-date', ''), set: (v) => store.set('ntc-date', v || '') };
  NTC.topupMax = 99999;
  NTC.cardMinimumError = (total) => total < 30 ? NTC.copyParts('cart.card-min')`信用卡付款至少需 ${'NT' + NTC.money(30)}，請改用銀行轉帳。` : '';

  // Box-count rules and shipping fees — keep in sync with calcShipping in server/index.mjs.
  const boxThreshold = s => s.event?.freeShipQty || !Number.isFinite(+s.freeShipBoxes)
    ? 0 : Math.min(99, Math.max(0, Math.round(+s.freeShipBoxes)));
  NTC.boxShippingNote = (s, asHtml = true) => {
    const qty = boxThreshold(s);
    if (!qty) return '';
    const rule = asHtml ? NTC.copyParts('delivery.frozen-box-rule') : String.raw;
    return rule`可麗露（冷凍）滿 ${qty} 盒免運；餅乾、馬林糖另計。`;
  };
  NTC.shipping = (lines, subtotal, s) => {
    const sh = s.shipping; const parts = [];
    if (!sh) return { fee: 0, parts, label: '' };
    const boxes = lines.filter((l) => l.temp === 'frozen').reduce((a, l) => a + l.qty, 0);
    if (boxes) {
      const tiers = [...(sh.frozen.tiers || [])].sort((a, b) => a.upTo - b.upTo);
      const max = Math.max(1, sh.frozen.maxPerParcel || (tiers.length ? tiers[tiers.length - 1].upTo : boxes));
      const feeFor = (n) => (tiers.find((t) => n <= t.upTo) || tiers[tiers.length - 1] || { fee: 0 }).fee;
      let left = boxes; let fee = 0; let parcels = 0;
      while (left > 0) { const n = Math.min(left, max); fee += feeFor(n); left -= n; parcels++; }
      parts.push({ kind: 'frozen', label: sh.frozen.label, units: boxes, parcels, fee, max });
    }
    const jars = lines.filter((l) => l.temp === 'ambient').reduce((a, l) => a + l.qty, 0);
    const pieces = lines.filter((l) => l.temp === 'cookie').reduce((a, l) => a + l.qty, 0);
    if (pieces && s.cookie) { // 造型餅乾：依片數級距；馬林糖跟餅乾同一箱（運費取較高的）
      const cs = s.cookie.shipping; const tiers = [...(cs.tiers || [])].sort((a, b) => a.upTo - b.upTo);
      const fee = (tiers.find((t) => pieces <= t.upTo) || tiers[tiers.length - 1] || { fee: 0 }).fee;
      // cookies + meringue share one (large) box: the top cookie tier
      parts.push(jars ? { kind: 'cookie', label: `${cs.label}（含${lines.some((l) => l.temp === 'ambient' && l.line) ? '常溫商品' : '馬林糖'}）`, units: pieces, parcels: 1, fee: Math.max(fee, ...tiers.map((t) => t.fee)) } : { kind: 'cookie', label: cs.label, units: pieces, parcels: 1, fee });
    } else if (jars) { // meringue alone: by the number of jars
      const at = [...(sh.ambient.tiers && sh.ambient.tiers.length ? sh.ambient.tiers : [{ upTo: 999, fee: sh.ambient.fee || 0 }])].sort((a, b) => a.upTo - b.upTo);
      parts.push({ kind: 'ambient', label: sh.ambient.label, units: jars, parcels: 1, fee: (at.find((t) => jars <= t.upTo) || at[at.length - 1]).fee });
    }
    const event = s.event;
    const eventBoxes = event?.freeShipQty ? lines.reduce((count, line) => {
      if (line.unit !== '盒' || line.temp !== 'frozen' || line.category === 'topup') return count; // 只算冷凍（可麗露）盒
      const id = line.it?.type === 'product' ? line.it.productId : null;
      // A list price identifies a discounted event item even when /catalog omits the scope.
      const eligible = line.listPrice != null || event.scope === 'all' || event.cats?.includes(line.category)
        || (id && (event.prices?.[id] || event.productIds?.includes(id)));
      return eligible ? count + line.qty : count;
    }, 0) : 0;
    const hasFrozen = parts.some((p) => p.kind === 'frozen');
    const eventFree = event?.freeShipQty > 0 && eventBoxes >= event.freeShipQty && hasFrozen
      ? { name: event.name, qty: event.freeShipQty } : undefined;
    const boxQty = boxThreshold(s);
    const allBoxes = lines.filter(l => l.unit === '盒' && l.temp === 'frozen').reduce((sum, l) => sum + l.qty, 0);
    const boxFree = boxQty > 0 && allBoxes >= boxQty && hasFrozen ? { qty: boxQty } : undefined;
    if (s.freeShippingOver > 0 && subtotal >= s.freeShippingOver) parts.forEach((p) => { p.fee = 0; });
    // 滿 N 盒免運只免冷凍（可麗露）那一件；餅乾、馬林糖常溫另外寄，照原本運費（店主 12-07）— keep in sync with calcShipping
    if (eventFree || boxFree) parts.forEach((p) => { if (p.kind === 'frozen') p.fee = 0; });
    return { fee: parts.reduce((a, p) => a + p.fee, 0), parts, label: parts.map((p) => p.label + (p.parcels > 1 ? `（${p.parcels} 件）` : '')).join('＋'), eventBoxes, eventFree, boxQty, allBoxes, boxFree };
  };

  // price the cart with the live catalog (the server prices it again when the order is placed)
  NTC.priceCart = (items, cat) => {
    const s = cat.settings; const lines = [];
    const issue = key => (parts, ...values) => ({
      error: String.raw({ raw: parts }, ...values), errorHtml: NTC.copyParts(key)(parts, ...values),
    });
    items.forEach((it, idx) => {
      const p = it.type === 'product' ? cat.byId[it.productId] : null;
      if (p?.category === 'topup') {
        const ok = p.active && !p.soldOut;
        const validQty = Number.isInteger(it.qty) && it.qty >= 1 && it.qty <= NTC.topupMax;
        lines.push({ idx, it, ok, temp: 'none', line: 'topup', photo: p.photo, price: 1, unit: '單位', min: 1, name: p.name,
          error: !ok ? '補差額目前無法訂購，請移除' : validQty ? '' : '補差額數量請填 1 至 99999 的整數' });
      } else if (p?.category === 'cookie') {
        const se = (s.cookie?.series || []).find((x) => x.id === p.series);
        lines.push({
          idx, it, ok: !p.soldOut && !!se, temp: 'cookie', single: !!(se && se.single), photo: p.photo || '', price: p.price, listPrice: p.listPrice, unit: p.unit || '片', min: 1,
          name: p.name, detail: (se ? se.name : '') + (p.textLabel && (it.text || !p.textOptional) ? `｜${p.textLabel}：${it.text || '（未填）'}` : ''),
          error: !se ? '這個系列目前沒有開放訂購，請移除' : p.soldOut ? '這片目前售完，請移除' : '',
          ...(se && !p.soldOut && p.textLabel && !p.textOptional && !it.text ? issue('cart.reenter')`請移除後重新加入，並填寫${p.textLabel}` : {}),
        });
      } else if (it.type === 'product') {
        const ok = p && !p.soldOut;
        const isC = p && p.category === 'canele';
        lines.push({
          idx, it, ok, temp: isC || (p && (s.categories || []).find((k) => k.id === p.category)?.temp === 'frozen') ? 'frozen' : 'ambient', photo: p ? (p.photo || p.card) : '', price: p ? p.price : 0, listPrice: p?.listPrice, // 店主自己開的分類可以選冷凍
          line: p && !['canele', 'meringue'].includes(p.category) ? p.category : undefined,
          name: p ? (isC ? `${p.name}・單一口味禮盒` : p.name) : '已下架的商品',
          detail: isC ? '每盒 6 顆・皆為相同口味' : '', unit: isC ? '盒' : p ? (p.unit || '個') : '',
          min: isC ? (s.canele.singleMinBoxes || 1) : 1,
          error: !p ? '這個商品已下架，請移除' : p.soldOut ? '這個商品目前售完，請移除' : '',
        });
      } else {
        const mode = s.canele.modes.find((m) => m.id === it.mode);
        const fl = (it.flavors || []).map((id) => cat.byId[id]);
        const ok = !!mode && fl.every((p) => p && !p.soldOut) && fl.length === mode.flavors;
        lines.push({
          idx, it, ok, temp: 'frozen', photo: fl[0] ? fl[0].photo : '', price: s.canele.assortedPrice, listPrice: s.canele.assortedListPrice, unit: '盒',
          name: mode ? `綜合口味禮盒（任選 ${mode.flavors} 種）` : '綜合口味禮盒',
          detail: fl.map((p) => (p ? p.name : '已下架口味')).join('、') + (mode ? `｜每種 ${mode.each} 顆` : ''),
          min: mode ? mode.minBoxes : 1,
          error: !ok ? '裡面有口味已下架或售完，請移除後重新組合' : '',
        });
      }
    });
    lines.forEach(line => {
      line.category = line.it.type === 'product' ? cat.byId[line.it.productId]?.category : 'canele';
      line.qty = line.it.qty;
      line.subtotal = line.price * line.qty;
      if (!line.error && line.qty < line.min) Object.assign(line, issue('cart.box-min')`這個禮盒 ${line.min} 盒起訂`);
    });
    const ck = lines.filter(l => l.temp === 'cookie'); const pieces = ck.reduce((a, l) => a + l.qty, 0); const minP = s.cookie?.minPieces || 1;
    if (pieces && pieces < minP && !ck.some(l => l.single) && !ck[ck.length - 1].error) {
      Object.assign(ck[ck.length - 1], issue('cart.cookie-min')`造型餅乾 ${minP} 片起訂（可跨系列搭配），目前 ${pieces} 片，還差 ${minP - pieces} 片`);
    }
    const subtotal = lines.reduce((a, l) => a + l.subtotal, 0);
    const deliveryLines = lines.filter((l) => l.temp !== 'none');
    const deliverySubtotal = deliveryLines.reduce((a, l) => a + l.subtotal, 0);
    const shipping = NTC.shipping(deliveryLines.filter((l) => l.ok), deliverySubtotal, s);
    return { lines, subtotal, originalSubtotal: NTC.originalSubtotal(lines), shipping, needsDelivery: deliveryLines.length > 0, total: subtotal + shipping.fee, count: lines.reduce((a, l) => a + l.qty, 0), valid: lines.length > 0 && lines.every((l) => !l.error) };
  };

  const CART_SVG = '<svg viewBox="0 0 24 24"><path d="M3 4h2.2l2.1 10.2a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.2L21 8H6.2"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></svg>';
  NTC.CART_SVG = CART_SVG;
  NTC.refreshCart = async () => {
    const items = NTC.cart.items();
    const n = items.reduce((a, i) => a + i.qty, 0);
    document.querySelectorAll('[data-cart-count]').forEach((b) => { b.textContent = n || ''; b.dataset.n = n; });
    const bar = $('.cartbar');
    if (bar) {
      bar.classList.toggle('show', n > 0);
      document.body.classList.toggle('has-cartbar', n > 0);
      if (n) {
        try {
          const cat = await NTC.catalog(); const pc = NTC.priceCart(items, cat);
          bar.querySelector('.sum').innerHTML = `${NTC.priceHtml(pc.subtotal, pc.originalSubtotal)}<small>${pc.count} ${NTC.inlineCopy('cartbar.items', '購物車件數標籤', '件商品')}${pc.needsDelivery && NTC.date.get() ? '・' + NTC.date.get().slice(5).replace('-', '/') + ' ' + NTC.inlineCopy('cartbar.arrival', '購物車到貨標籤', '到貨') : ''}</small>`;
        } catch (e) { /* offline: keep the count only */ }
      }
    }
    document.dispatchEvent(new CustomEvent('ntc:cart'));
  };
  NTC.mountCartBar = () => {
    const bar = document.createElement('div');
    bar.className = 'cartbar';
    bar.innerHTML = `<a href="cart.html"><span class="ico">${CART_SVG}<span class="badge" data-cart-count></span></span><span class="sum"></span><span class="go" data-edit="cartbar.checkout" data-edit-label="購物車列結帳按鈕">去結帳 ›</span></a>`;
    document.body.appendChild(bar);
    NTC.refreshCart();
  };
  window.addEventListener('storage', (e) => { if (e.key === CK) NTC.refreshCart(); });
  window.addEventListener('pageshow', () => NTC.refreshCart());

  // ---------------- bottom sheet
  // 整頁的單子（後台、編輯模式）：不是蓋在畫面上的一層，而是把畫面換成這一頁；關掉就換回來、捲回原本的位置。
  // iPhone 的 LINE 裡，蓋在上面的一層（position: fixed）在鍵盤收起來之後，畫出來的位置和點得到的位置會差一截：按「儲存」會按到上面的欄位 (11-23)。一般的頁面不會。
  const pageSheet = (html) => {
    const mask = document.createElement('div'); mask.className = 'sheet-mask'; mask.hidden = true; // 整頁沒有遮罩；留一個空的給還在找它的程式
    const el = document.createElement('div'); el.className = 'sheet sheet-page show'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="sheet-back"><button type="button" class="close" aria-label="返回" data-edit="sheet.back" data-edit-label="返回按鈕">‹ 返回</button></div>${html}`;
    const under = [...document.body.children].filter((x) => !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(x.tagName) && !x.matches('.toast, .loading-cover'));
    const y = window.scrollY;
    under.forEach((x) => { x.dataset.under = String((+x.dataset.under || 0) + 1); });
    document.documentElement.classList.add('sheet-on');
    document.body.append(mask, el); window.scrollTo(0, 0);
    let open = true;
    const close = () => {
      if (!open) return; open = false;
      const a = document.activeElement; const typing = !!a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      if (typing) a.blur(); // 鍵盤先收
      under.forEach((x) => { const n = (+x.dataset.under || 1) - 1; if (n > 0) x.dataset.under = String(n); else delete x.dataset.under; });
      mask.remove(); el.remove();
      if (!document.querySelector('.sheet-page')) document.documentElement.classList.remove('sheet-on');
      window.scrollTo(0, y);
      // iPhone：鍵盤收起來的時候畫面會自己再動一下。等它收完，如果她沒有碰畫面、位置卻跑掉了，就對回剛剛的位置（呼叫的人緊接著捲到別處的話，以那個為準）
      if (typing) setTimeout(() => { const want = window.scrollY; let touched = false; const mark = () => { touched = true; };
        window.addEventListener('touchstart', mark, { once: true, passive: true });
        setTimeout(() => { window.removeEventListener('touchstart', mark); if (!touched && !document.querySelector('.sheet-page') && Math.abs(window.scrollY - want) > 2) window.scrollTo(0, want); }, 380); }, 0);
    };
    NTC.applySite(undefined, el.querySelector('.sheet-back .close'));
    el.querySelector('.close').addEventListener('click', close);
    return { el, close };
  };
  NTC.sheet = (html, opts) => {
    if (NTC.sheetPage || (opts && opts.page)) return pageSheet(html);
    const mask = document.createElement('div'); mask.className = 'sheet-mask';
    const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="grab"></div><button class="close" aria-label="關閉">✕</button>${html}`;
    document.body.append(mask, el);
    const prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => { mask.classList.add('show'); el.classList.add('show'); });
    const close = () => {
      mask.classList.remove('show'); el.classList.remove('show'); document.body.style.overflow = prevOverflow;
      setTimeout(() => { mask.remove(); el.remove(); }, 260);
    };
    mask.addEventListener('click', close); el.querySelector('.close').addEventListener('click', close);
    return { el, close };
  };
  NTC.stepper = (el, { value = 1, min = 1, max = 200, onChange }) => {
    el.classList.add('stepper');
    el.innerHTML = '<button type="button" aria-label="減少">−</button><output></output><button type="button" aria-label="增加">＋</button>';
    const [minus, plus] = el.querySelectorAll('button'); const out = el.querySelector('output');
    const api = {
      get value() { return value; },
      set(v, silent) { value = Math.max(min, Math.min(max, v)); out.textContent = value; minus.disabled = value <= min; plus.disabled = value >= max; if (!silent && onChange) onChange(value); },
      setMin(m) { min = m; api.set(Math.max(value, m)); },
    };
    minus.onclick = () => api.set(value - 1); plus.onclick = () => api.set(value + 1);
    api.set(value, true);
    return api;
  };

  // ---------------- calendar (Taiwan dates, YYYY-MM-DD)
  const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  NTC.addDays = addDays;
  NTC.dateRules = (s, fullDates = []) => {
    const min = addDays(s.today, s.leadDays || 0); const max = addDays(s.today, s.maxDays || 60);
    const why = (ymd) => {
      if (ymd < min) return 'early';
      if (ymd > max) return 'late';
      if ((s.blockedDates || []).includes(ymd)) return '公休';
      if ((s.closedWeekdays || []).includes(new Date(ymd + 'T00:00:00Z').getUTCDay())) return '公休';
      if (fullDates.includes(ymd)) return '額滿';
      return '';
    };
    return { min, max, why, ok: (ymd) => !!ymd && !why(ymd) };
  };
  NTC.fmtDate = (ymd) => { if (!ymd) return ''; const d = new Date(ymd + 'T00:00:00Z'); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${'日一二三四五六'[d.getUTCDay()]}）`; };
  // ---------------- 購物須知 (shop page + admin). Each note is written from the shop's settings, so it always matches the rules;
  // in the admin the owner can rewrite a note (shopNotes.over), hide it (off) or add her own (extra). Plain text only.
  NTC.shopNotes = (S, asHtml = false) => {
    // Admin settings use the plain automatic wording. The storefront marks the
    // same captions while leaving delivery dates, tier bounds and fees live.
    const caption = (key, text) => asHtml && text ? NTC.inlineCopy(key, '購物須知・' + text.slice(0, 24), text) : text;
    const note = (key, text) => caption('shop.note-' + key, text);
    const m = NTC.money;
    const tiers = (t, unit, from1 = 1) => {
      const a = [...t].sort((x, y) => x.upTo - y.upTo);
      if (a.length === 1) return note('flat', '一律') + ' ' + m(a[0].fee);
      return a.map((x, i) => {
        const lo = i ? a[i - 1].upTo + 1 : from1;
        const open = i === a.length - 1 && x.upTo >= 99;
        const range = open ? lo : lo >= x.upTo ? x.upTo : lo + '～' + x.upTo;
        return range + ' ' + caption('unit.' + ({ '片': 'piece', '盒': 'box', '罐': 'jar' })[unit], unit)
          + (open ? note('and-up', '以上') : '') + ' ' + m(x.fee);
      }).join('、');
    };
    const amb = S.shipping.ambient.tiers?.length ? S.shipping.ambient.tiers : [{ upTo: 999, fee: S.shipping.ambient.fee || 0 }];
    const pay = [S.payments.transfer && caption('order.pay-transfer', '銀行轉帳'), S.payments.linepay && caption('order.pay-linepay', 'LINE Pay'), S.payments.ecpay && caption('order.pay-ecpay', '信用卡')].filter(Boolean);
    const boxNote = NTC.boxShippingNote(S, asHtml);
    const auto = [
      ['date', '到貨日', note('date-start', '每一份都是接單後手工製作，最早可選') + ' ' + NTC.fmtDate(NTC.dateRules(S).min) + ' ' + note('arrival', '到貨。') + caption('delivery.date-note', S.dateNote || '')],
      ['cookie', '造型餅乾', S.cookie.minPieces + ' ' + note('cookie-min', '片起訂，可跨系列搭配。') + caption('cookies.ship-label', S.cookie.shipping.label) + '：' + tiers(S.cookie.shipping.tiers, '片', S.cookie.minPieces) + '。'],
      ['canele', '可麗露', note('box-size', '每盒 6 顆。') + caption('canele.frozen-label', S.shipping.frozen.label) + '：' + tiers(S.shipping.frozen.tiers, '盒') + note('frozen-limit', '；一件最多') + ' ' + S.shipping.frozen.maxPerParcel + ' ' + note('separate', '盒，會與常溫商品分開寄。')],
      ['meringue', '馬林糖一口酥', caption('delivery.ambient', S.shipping.ambient.label) + '：' + tiers(amb, '罐') + note('combined', '。和造型餅乾一起訂會裝同一箱，運費') + ' ' + m(Math.max(...S.cookie.shipping.tiers.map(t => t.fee))) + '。'],
      ...(boxNote ? [['frozen-shipping', '可麗露冷凍免運優惠', boxNote]] : []),
      ['pay', '付款', pay.length ? pay.join('、') + note('pay-production', '。確認收到款項後開始製作。') : note('pay-line', '下單後會用 LINE 跟您確認付款方式。')],
      ['custom', '客製造型', note('custom', '系列裡沒有的圖案，請到「聊聊客製需求」留言並附參考照片，我們報價後再製作。')],
      ['fraud', '防詐騙提醒', note('fraud', `我們不會打電話或傳訊息要求您操作 ATM、網路銀行、「解除分期付款」，也不會索取信用卡號或簡訊驗證碼。訂單與付款資訊請以本站「我的訂單」和 LINE 官方帳號 ${CFG.lineId || '@ntcookie'} 為準；接到可疑來電請撥 165 反詐騙專線查證。`)],
    ];
    const n = S.shopNotes || {}; const over = n.over || {}; const off = n.off || [];
    return [...auto.map(([key, title, text]) => ({ key, title, auto: text, text: over[key] ? note(key, over[key]) : text, custom: !!over[key], hidden: off.includes(key) })),
      ...(n.extra || []).map((x, i) => ({ key: 'x' + i, title: x.title, text: note('x' + i, x.text), extra: true }))];
  };
  NTC.calendar = (el, { settings, fullDates, value, onChange }) => {
    const rules = NTC.dateRules(settings, fullDates);
    let sel = rules.ok(value) ? value : '';
    let month = (sel || rules.min).slice(0, 7);
    const render = () => {
      const [y, m] = month.split('-').map(Number);
      const first = `${month}-01`; const startDow = new Date(first + 'T00:00:00Z').getUTCDay();
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      let cells = '';
      for (let i = 0; i < startDow; i++) cells += '<span class="pad"></span>';
      for (let d = 1; d <= days; d++) {
        const ymd = `${month}-${String(d).padStart(2, '0')}`; const w = rules.why(ymd);
        const tag = w === '公休' || w === '額滿' ? `<small ${NTC.copyAttrs(w === '公休' ? 'calendar.closed' : 'calendar.full', '預約狀態')}>${w}</small>` : '';
        cells += `<button type="button" data-d="${ymd}" class="${ymd === sel ? 'on' : ''} ${ymd === settings.today ? 'today' : ''}" ${w ? 'disabled' : ''} aria-label="${NTC.fmtDate(ymd)}${w && w.length < 3 ? ' ' + w : ''}">${d}${tag}</button>`;
      }
      const prevOk = month > rules.min.slice(0, 7); const nextOk = month < rules.max.slice(0, 7);
      el.innerHTML = `<div class="cal"><div class="hd"><button type="button" data-nav="-1" ${prevOk ? '' : 'disabled'} aria-label="上個月">‹</button><b>${y} 年 ${m} 月</b><button type="button" data-nav="1" ${nextOk ? '' : 'disabled'} aria-label="下個月">›</button></div>
        <div class="wk">${'日一二三四五六'.split('').map((c) => `<span>${c}</span>`).join('')}</div><div class="days">${cells}</div></div>`;
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.nav) { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + Number(b.dataset.nav), 1)); month = d.toISOString().slice(0, 7); render(); return; }
      if (b.dataset.d) { sel = b.dataset.d; render(); onChange && onChange(sel); }
    });
    render();
    return { get value() { return sel; } };
  };

  // ---------------- image fallback for slices (webp → png)
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && /\.webp$/.test(img.src) && !img.dataset.fb) { img.dataset.fb = 1; img.src = img.src.replace(/\.webp$/, '.png'); }
  }, true);

  // ---------------- 商店頁的分類（11-23 j）：網站原本的六格＋店主自己開的造型餅乾分類、其他商品分類，照她在後台排的順序。
  // 商店頁、☰ 選單、後台都用這一份。key＝g-<造型餅乾分類 id>、meringue、canele、custom、c-<其他商品分類 id>；settings.tiles[key]＝{ sort, hidden, name, sub }
  NTC.TILE0 = { meringue: { name: '馬林糖一口酥', sub: ['送禮小點'] }, canele: { name: 'N.T Canelé', sub: ['可麗露專區'] }, custom: { name: '客製專區', sub: ['寵物・精品', '紀念造型'] } };
  NTC.TILE_ORDER = ['g-character', 'g-birthday', 'meringue', 'canele', 'g-chinese', 'custom']; // 還沒排過的時候：網站原本的順序，新開的排在後面
  NTC.shopTiles = (S, products = []) => {
    S = S || {}; const T = S.tiles || {}; const banners = S.banners || {}; const ck = S.cookie || {}; const series = ck.series || [];
    const liveS = new Set(products.filter((p) => p.category === 'cookie' && p.active).map((p) => p.series));
    const out = [];
    const add = (key, o) => { const t = T[key] || {}; const d = NTC.TILE0[key] || {};
      out.push({ banner: typeof banners[key] === 'string' ? banners[key] : '', ...o, key, name: o.name || t.name || d.name || '', sub: Array.isArray(t.sub) ? t.sub : o.sub || d.sub || [], hidden: !!t.hidden, sort: t.sort, i: out.length }); };
    for (const g of ck.groups || []) { const mine = series.filter((x) => (x.groups || []).includes(g.id) && liveS.has(x.id)); const c = mine.find((x) => x.photo || (x.photos && x.photos[0]));
      add(`g-${g.id}`, { kind: 'cookie', id: g.id, name: g.name, sub: ['造型餅乾'], href: `cookies.html?g=${encodeURIComponent(g.id)}`, collection: 'cookie',
        live: g.id === 'character' || g.id === 'birthday' || mine.length > 0, cover: c ? c.photo || c.photos[0] : '' }); }
    add('meringue', { kind: 'meringue', href: 'meringue.html', collection: 'gift', live: true });
    add('canele', { kind: 'canele', href: 'canele.html', collection: 'canele', live: true });
    add('custom', { kind: 'custom', href: 'custom.html', collection: 'cookie', live: true });
    for (const c of S.categories || []) { const mine = products.filter((p) => p.category === c.id && p.active);
      add(`c-${c.id}`, { kind: 'line', id: c.id, name: c.name, sub: [], href: `category.html?c=${encodeURIComponent(c.id)}`, collection: c.temp === 'frozen' ? 'frozen' : 'gift',
        live: mine.length > 0, banner: banners[`c-${c.id}`] || c.photo || '', cover: (mine.find((p) => p.photo) || {}).photo || '' }); }
    const rank = (t) => (t.sort != null ? t.sort : NTC.TILE_ORDER.includes(t.key) ? (NTC.TILE_ORDER.indexOf(t.key) + 1) * 10 : 100000 + t.i);
    return out.sort((a, b) => rank(a) - rank(b) || a.i - b.i);
  };
  NTC.tileShown = (t) => !t.hidden && t.live; // 客人看不看得到這一格
  NTC.tileLabel = (t) => (t.kind === 'cookie' ? (/餅乾$/.test(t.name) ? t.name : `${t.name}造型餅乾`) : t.kind === 'custom' ? `${t.name}（詢問報價）` : t.kind === 'canele' ? `${t.name} ${t.sub[0] || ''}`.trim() : t.name);

  // ---------------- 網站上的字、圖、連結（11-23 k）：店主在網頁上直接改（後台 → 網站 → 打開那一頁）。
  // data-edit="key"（字）、data-edit-img="key"（圖）、data-edit-href="key"（按鈕連到哪）；沒改過的維持網站原本的。這支手機記住上次的，下次打開直接是新的
  const SITE_IMG = /^(https:\/\/[^\s"'<>]+|assets\/[\w./-]+)$/;
  const SITE_LINK = /^(https?:\/\/[^\s"'<>]+|[a-z0-9-]+\.html(\?[^\s"'<>]*)?(#[\w-]*)?|line(:[^\n]{0,200})?)$/;
  NTC.site = (() => { try { const m = JSON.parse(localStorage.getItem('ntc-site') || '{}'); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } })();
  NTC.linkHref = (v) => (v === 'line' ? NTC.chatUrl('') : v.startsWith('line:') ? NTC.chatUrl(v.slice(5)) : v);
  const siteOrig = new WeakMap();
  // Each marked element owns just its caption. Inputs use their placeholder, so
  // applying a saved caption never touches a customer’s form value.
  NTC.copyAttrs = (key, label) => `data-edit="${NTC.esc(key)}" data-edit-label="${NTC.esc(label)}"`;
  NTC.editRequested = () => {
    try { return qs.get('edit') === '1' || sessionStorage.getItem('ntc-site-edit') === '1'; }
    catch { return qs.get('edit') === '1'; }
  };
  // Adjacent caption and data share one text run in the original designs.
  NTC.inlineCopy = (key, label, fallback) => NTC.editRequested() ? NTC.copyHtml(key, label, fallback) : NTC.esc(NTC.site[key] || fallback);
  NTC.copyHtml = (key, label, fallback) => `<nt-copy ${NTC.copyAttrs(key, label)}>${NTC.esc(fallback)}</nt-copy>`;
  // Keep live values as plain, escaped text. Only the words around them get edit keys.
  NTC.copyParts = key => (parts, ...values) => parts.map((part, i) => {
    const word = part.trim();
    const caption = /[\p{L}]/u.test(word)
      ? part.replace(word, () => NTC.inlineCopy(key + '-' + i, word, word)) : part;
    return caption + (i < values.length ? NTC.esc(values[i]) : '');
  }).join('');
  NTC.titleText = value => value.trimEnd().replace(/(?:♥[\ufe0e\ufe0f]?\s*)+$/u, '').trimEnd();
  NTC.copyValue = el => {
    if (el.hasAttribute('data-edit-placeholder')) return el.placeholder;
    return el.hasAttribute('data-edit-heart') ? NTC.titleText(el.textContent) : el.innerText;
  };
  NTC.setCopy = (el, key, label, fallback) => {
    if (!key && networkKeys.has(fallback)) { key = networkKeys.get(fallback); label = '連線提示'; }
    if (siteOrig.has(el)) el.style.whiteSpace = siteOrig.get(el).wrap;
    siteOrig.delete(el);
    el.removeAttribute('data-edit-own');
    if (!key) {
      delete el.dataset.edit; delete el.dataset.editLabel;
      el.textContent = fallback;
      return;
    }
    el.dataset.edit = key;
    el.dataset.editLabel = label;
    el.textContent = fallback;
    NTC.applySite(undefined, el);
  };
  const recordLabels = { group: '分類資料', product: '商品資料', category: '分類資料', event: '活動', series: '餅乾系列' };
  NTC.recordAttrs = (kind, id, field, label) =>
    `data-edit-record="${kind}" data-record-id="${NTC.esc(id)}" data-field="${field}" data-edit-label="${recordLabels[kind]}・${NTC.esc(label)}"`;
  NTC.markRecord = (el, kind, id, field, label) => Object.assign(el.dataset, {
    editRecord: kind, recordId: id, field, editLabel: recordLabels[kind] + '・' + label,
  });
  NTC.groupTitleHtml = group => {
    const name = NTC.editRequested() ? `<nt-copy ${NTC.recordAttrs('group', group.id, 'name', '分類名稱')}>${NTC.esc(group.name)}</nt-copy>` : NTC.esc(group.name);
    return name + (/餅乾$/.test(group.name) ? '' : NTC.inlineCopy('cookies.group-suffix', '分類名稱後綴', '造型餅乾'));
  };
  NTC.productAttrs = (p, field = 'name') => NTC.recordAttrs('product', p.id, field, field === 'desc' ? '商品說明' : '商品名稱');
  NTC.applySite = (map, root = document) => {
    if (map && typeof map === 'object') { NTC.site = map; try { localStorage.setItem('ntc-site', JSON.stringify(map)); } catch (e) { /* private browsing */ } }
    const m = NTC.site;
    const marked = selector => root.matches?.(selector) ? [root, ...root.querySelectorAll(selector)] : root.querySelectorAll(selector);
    marked('[data-edit]').forEach((el) => {
      const placeholder = el.hasAttribute('data-edit-placeholder');
      if (!siteOrig.has(el)) siteOrig.set(el, { html: el.innerHTML, placeholder: el.placeholder, email: el.dataset.edit === 'contact.email' ? el.textContent : undefined, n: el.style.getPropertyValue('--n'), wrap: el.style.whiteSpace });
      const v = m[el.dataset.edit];
      const o = siteOrig.get(el);
      if (el.dataset.edit === 'contact.email') el.href = 'mailto:' + (v || o.email);
      if (typeof v === 'string' && v.trim()) {
        if (el.getAttribute('data-edit-own') === v) return;
        if (placeholder) el.placeholder = v;
        else if (el.hasAttribute('data-edit-heart')) { const ch = [...NTC.titleText(v).trim()]; const tail = ch.splice(-2).join(''); el.innerHTML = `${NTC.esc(ch.join(''))}<span class="store-title-end">${NTC.esc(tail)}<span class="store-title-heart" aria-hidden="true">♥&#xfe0e;</span></span>`; }
        else el.textContent = v;
        if (o.n) el.style.setProperty('--n', String(Math.max(...v.split('\n').map(l => [...l].length))));
        if (!placeholder) el.style.whiteSpace = 'pre-line';
        el.setAttribute('data-edit-own', v);
      } else if (el.hasAttribute('data-edit-own')) {
        if (placeholder) el.placeholder = o.placeholder;
        else el.innerHTML = o.html;
        if (o.n) el.style.setProperty('--n', o.n);
        el.style.whiteSpace = o.wrap;
        el.removeAttribute('data-edit-own');
      }
    });
    marked('[data-edit-img]').forEach((el) => {
      if (!siteOrig.has(el)) siteOrig.set(el, { src: el.getAttribute('src'), width: el.getAttribute('width'), height: el.getAttribute('height') });
      const v = m[el.dataset.editImg]; const o = siteOrig.get(el);
      if (typeof v === 'string' && SITE_IMG.test(v)) { if (el.getAttribute('data-edit-own') !== v) { if (o.width && o.height) { el.style.aspectRatio = `${o.width} / ${o.height}`; el.style.objectFit = 'cover'; } el.src = NTC.asset(v); el.setAttribute('data-edit-own', v); } } // 換成她的圖：框維持原本那張的形狀，不會突然拉長（店主 11-26）
      else if (el.hasAttribute('data-edit-own')) { el.src = o.src; for (const a of ['width', 'height']) if (o[a]) el.setAttribute(a, o[a]); el.style.aspectRatio = ''; el.style.objectFit = ''; el.removeAttribute('data-edit-own'); }
    });
    marked('[data-edit-href]').forEach((el) => {
      if (!siteOrig.has(el)) siteOrig.set(el, { href: el.getAttribute('href') });
      const v = m[el.dataset.editHref]; const base = el.dataset.href0 || siteOrig.get(el).href;
      if (typeof v === 'string' && SITE_LINK.test(v)) { el.setAttribute('href', NTC.linkHref(v)); el.setAttribute('data-edit-own', v); }
      else if (el.hasAttribute('data-edit-own')) { if (base) el.setAttribute('href', base); el.removeAttribute('data-edit-own'); }
    });
  };
  const siteBoot = () => {
    if (!window.NTCEventTheme?.storefront || window.__liffGo) return;
    NTC.applySite();
    // Cart updates, search results and sheets can be inserted after /catalog resolves.
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType === 1 && node.isConnected) NTC.applySite(undefined, node);
      }
    }).observe(document.body, { childList: true, subtree: true });
    NTC.catalog().catch(() => {});
    // 編輯模式：後台「網站」打開 ?edit=1；換頁也一直開著，按「完成」才關（只有店家帳號存得了）
    try {
      if (/[?&]edit=1(&|$)/.test(location.search)) sessionStorage.setItem('ntc-site-edit', '1');
      if (sessionStorage.getItem('ntc-site-edit') === '1' && !/admin\.html$/.test(location.pathname)) { const s = document.createElement('script'); s.src = 'js/site-edit.js?v=1207t'; document.body.appendChild(s); }
    } catch (e) { /* no session storage: no edit mode */ }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', siteBoot); else siteBoot();

  // ---------------- warm up LINE login on every page (non-blocking)
  NTC.liff();
})();
