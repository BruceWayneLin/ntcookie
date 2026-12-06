// 在第一屏繪出前套用上次的活動配色。預覽只在目錄確認是店家後才顯示。
(() => {
  const names = {
    'lunar-new-year': '春節', valentine: '情人節', 'white-day': '白色情人節',
    'mothers-day': '母親節', 'dragon-boat': '端午節', 'fathers-day': '父親節',
    'mid-autumn': '中秋節', halloween: '萬聖節', christmas: '聖誕節',
    'new-year': '跨年／新年', anniversary: '週年慶', sale: '自訂特賣',
  };
  const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const storefront = !location.pathname.endsWith('/admin.html');
  const requested = new URLSearchParams(location.search).get('eventPreview');
  const previewTheme = Object.hasOwn(names, requested) ? requested : '';
  const key = 'ntc-event-theme';
  function apply(theme) {
    if (Object.hasOwn(names, theme)) document.documentElement.dataset.event = theme;
    else delete document.documentElement.dataset.event;
  }
  if (storefront) {
    try {
      const last = JSON.parse(localStorage.getItem(key));
      if (last && last.start <= today() && today() <= last.end) apply(last.theme);
    } catch (e) { /* 這支裝置不能記住配色 */ }
  }
  function render({ settings, products }) {
    if (!storefront) return;
    const event = settings.event;
    const preview = settings.preview && previewTheme;
    try {
      if (event) localStorage.setItem(key, JSON.stringify({ theme: event.theme, start: event.start, end: event.end }));
      else localStorage.removeItem(key);
    } catch (e) { /* 私密瀏覽 */ }
    apply(preview || event?.theme);
    const poster = document.querySelector('.event-poster-image');
    if (poster) {
      poster.hidden = !event?.poster;
      if (event?.poster) {
        poster.alt = event.name;
        poster.src = NTC.asset(event.poster);
      } else {
        poster.removeAttribute('src');
        poster.alt = '';
      }
    }
    let ribbon = document.querySelector('.event-ribbon');
    if (!event && !preview) { ribbon?.remove(); return; }
    if (!ribbon) {
      ribbon = document.createElement('aside');
      ribbon.className = 'event-ribbon';
      ribbon.setAttribute('aria-label', '節慶活動');
      document.body.prepend(ribbon);
    }
    ribbon.replaceChildren();
    const part = (tag, text) => {
      const el = document.createElement(tag);
      el.textContent = text;
      ribbon.append(el);
    };
    if (preview) part('strong', names[preview] + '主題預覽');
    if (!event) return;
    // 只換主題、沒有任何商品打折的活動：只寫活動名稱，不寫「優惠」
    const discounted = !!event.pct || (products || []).some(p => p.listPrice != null) || settings.canele?.assortedListPrice != null;
    part('strong', event.pct || !discounted ? event.name : event.name + '限定優惠');
    if (event.note) part('span', event.note);
    if (event.pct) {
      // 公開目錄沒有 scope，以實際回傳的商品與綜合禮盒原價判斷。
      const eligible = products.filter(p => p.category !== 'topup' && p.active !== false);
      const assorted = settings.canele;
      const usesPercent = (price, listPrice) => listPrice != null && price === Math.max(1, Math.round(listPrice * event.pct / 100));
      const all = event.scope !== 'some' && eligible.length > 0 && eligible.every(p => usesPercent(p.price, p.listPrice))
        && (!eligible.some(p => p.category === 'canele') || assorted?.assortedPrice == null || usesPercent(assorted.assortedPrice, assorted.assortedListPrice));
      part('b', (all ? '全館 ' : '指定商品 ') + NTC.discountText(event.pct));
    }
    part('span', '活動至 ' + event.end.slice(5).replace('-', '/'));
  }
  window.NTCEventTheme = { names, today, previewTheme, render, storefront };
})();
