// 節慶日期取自香港天文台公曆與農曆對照表。日期一律用台灣日曆。
(() => {
  const { esc, addDays } = NTC;
  const { names, motifs, defaults, designOf, icon, artwork, pageLink, today } = NTCEventTheme;
  const lunar = {
    'lunar-new-year': { 2026: '02-17', 2027: '02-06', 2028: '01-26' },
    'dragon-boat': { 2026: '06-19', 2027: '06-09', 2028: '05-28' },
    'mid-autumn': { 2026: '09-25', 2027: '09-15', 2028: '10-03' },
  };
  const fixed = { valentine: '02-14', 'white-day': '03-14', 'fathers-day': '08-08', halloween: '10-31', christmas: '12-25', 'new-year': '01-01' };
  const christmasPoster = 'assets/events/xmas-2026-canele.jpg';
  function preset(theme) {
    const now = today();
    const holiday = year => {
      if (theme === 'mothers-day') {
        const first = new Date(Date.UTC(year, 4, 1)).getUTCDay();
        return addDays(year + '-05-01', (7 - first) % 7 + 7);
      }
      // Use the device's Chinese calendar when the printed calendar ends.
      if (lunar[theme] && !lunar[theme][year]) {
        const target = { 'lunar-new-year': '1/1', 'dragon-boat': '5/5', 'mid-autumn': '8/15' }[theme];
        const calendar = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' });
        for (let day = Date.UTC(year, 0, 1); day < Date.UTC(year + 1, 0, 1); day += 86400000) {
          const parts = Object.fromEntries(calendar.formatToParts(day).map(p => [p.type, p.value]));
          if (parts.month + '/' + parts.day === target) return new Date(day).toISOString().slice(0, 10);
        }
      }
      const date = fixed[theme] || lunar[theme]?.[year];
      return date ? year + '-' + date : '';
    };
    let end, start;
    if (theme === 'anniversary' || theme === 'sale') {
      start = now;
      end = addDays(start, 13);
    } else {
      const year = Number(now.slice(0, 4));
      end = holiday(year);
      if (end < now) end = holiday(year + 1);
      start = end ? addDays(end, theme === 'christmas' ? -24 : -13) : '';
    }
    return { id: 'holiday-' + theme, name: names[theme], theme, start, end, enabled: false,
      pct: 0, freeShipQty: 0, scope: 'all', cats: [], productIds: [], note: '', banners: {}, prices: {}, poster: '' };
  }
  const fold = pct => pct ? String(pct % 10 === 0 ? pct / 10 : pct) : '';
  const percent = text => /^[1-9]\d?$/.test(text) ? Number(text) * (text.length === 1 ? 10 : 1) : 0;
  const options = (entries, value) => entries.map(([key, name]) =>
    `<option value="${esc(key)}"${key === value ? ' selected' : ''}>${esc(name)}</option>`).join('');
  function status(ev) {
    if (!ev.enabled) return '關閉中';
    if (!ev.start || !ev.end || ev.end < ev.start) return '待填日期';
    const day = today();
    return day < ev.start ? '即將開始' : day > ev.end ? '已結束' : '進行中';
  }

  function validationError(ev, input) {
    if (!ev.name?.trim()) return ['name', '請填活動名稱'];
    if (!ev.start || !ev.end) return [ev.start ? 'end' : 'start', '請填活動期間'];
    if (ev.end < ev.start) return ['end', '結束日不能早於開始日'];
    if (input && !ev.pct) return ['fold', '折數請填 1～9 或 10～99，留白為不打折'];
    if (ev.scope === 'some' && ev.pct && !ev.cats.length && !ev.productIds.length) return ['scope', '請選要打折的分類或商品'];
    if (ev.scope === 'some' && ev.freeShipQty && !ev.cats.length && !ev.productIds.length && !Object.keys(ev.prices).length) return ['scope', '請選適用冷凍免運的可麗露分類或商品'];
    if (ev.scope === 'some' && !ev.pct && !Object.keys(ev.prices).length && !ev.freeShipQty) return ['scope', '請填折數、活動價或可麗露冷凍免運盒數'];
    if (ev.scope === 'some' && ev.productIds.length > 300) return ['scope', '每個活動最多可選 300 項商品，也可以直接勾選分類'];
    return null;
  }

  NTC.renderEvents = (app, { settings, products, upload, setDirty, saved }) => {
    let eventShare = settings.eventShare;
    const events = JSON.parse(JSON.stringify(settings.events || []));
    const holidays = new Map();
    const custom = new Set(events);
    // Known IDs survive renaming, a theme change, and priority changes.
    for (const theme of Object.keys(names)) {
      const liveChristmas = theme === 'christmas' && events.find(e => e.id === 'xmas-2026');
      const ev = liveChristmas || events.find(e => e.id === 'holiday-' + theme);
      if (ev) { holidays.set(theme, ev); custom.delete(ev); }
    }
    for (const theme of Object.keys(names)) {
      if (holidays.has(theme)) continue;
      const match = [...custom].find(e => e.theme === theme && !e.id.startsWith('custom-'));
      const ev = match || preset(theme);
      holidays.set(theme, ev);
      if (match) custom.delete(match); else events.push(ev);
    }
    const needsPresets = events.length !== (settings.events || []).length || events.some(ev => !ev.design);
    for (const ev of events) {
      ev.design = designOf(ev);
      ev.banners ??= {};
      ev.prices ??= {};
      ev.productIds ??= [];
      ev.cats ??= [];
      ev.shopTab ??= {};
    }
    const categories = [{ id: 'canele', name: '可麗露' }, { id: 'meringue', name: '馬林糖' }, { id: 'cookie', name: '造型餅乾' }, ...(settings.categories || [])];
    const tiles = new Map(NTC.shopTiles(settings, products).map(tile => [tile.key, tile]));
    const bannerKeys = new Map([...tiles].map(([key, tile]) => [key, tile.name]));
    const series = new Map((settings.cookie?.series || []).map(s => [s.id, s.name]));
    const productById = new Map(products.map(p => [p.id, p]));
    const productName = p => series.has(p.series) ? series.get(p.series) + '・' + p.name : p.name;
    const byCategory = new Map(categories.map(c => [c.id, products.filter(p => p.category === c.id)]));
    bannerKeys.set('page-canele', '可麗露頁首');
    bannerKeys.set('page-meringue', '馬林糖頁首');
    for (const key of Object.keys(settings.banners || {})) if (!bannerKeys.has(key)) bannerKeys.set(key, key);
    const themes = Object.entries(names);
    app.innerHTML = `<section class="event-intro" aria-label="活動排程">
      <p>選擇節日，開啟後依台灣日期上線。期間重疊時，優先順序最前的活動會顯示在商店。</p></section>
      <form class="event-editor" novalidate><h2 class="event-list-title">節日排程</h2><div class="event-list"></div>
      <section class="event-custom"><div><h3>自訂活動</h3><button type="button" class="btn ghost small" data-add>＋ 新增自訂活動</button></div><div class="event-extras"></div></section>
      <div class="event-save"><span role="status"></span><button type="submit" class="btn small" disabled>儲存活動</button></div></form>`;
    const form = app.querySelector('.event-editor');
    const list = form.querySelector('.event-list');
    const extras = form.querySelector('.event-extras');
    const cards = new Map();
    const submit = form.querySelector('[type="submit"]');
    const changed = yes => {
      setDirty(yes);
      for (const button of form.querySelectorAll('[data-share-event]')) {
        button.hidden = yes || button.closest('.event-card').dataset.id !== eventShare?.id;
      }
      submit.disabled = !yes;
      form.querySelector('[role="status"]').textContent = yes ? '有變更尚未儲存' : '';
    };
    const checkboxes = (field, rows, selected) => rows.map(r => `<label><input type="checkbox" data-pick="${field}" value="${esc(r.id)}"${selected.includes(r.id) ? ' checked' : ''}>${esc(r.name)}</label>`).join('');
    function scopeChoices(ev) {
      const groups = categories.map(c => {
        const rows = byCategory.get(c.id);
        return rows.length ? `<details data-category="${esc(c.id)}"><summary>${esc(c.name)}（${rows.length}）</summary><div class="event-checks"></div></details>` : '';
      }).join('');
      return `<fieldset><legend>分類</legend><div class="event-checks">${checkboxes('cats', categories, ev.cats)}</div></fieldset>
        <fieldset><legend>個別商品</legend>${groups}</fieldset>`;
    }
    // 一個分類可能有數百片餅乾，展開時再畫；同名的款式以系列辨認。
    form.addEventListener('toggle', e => {
      const group = e.target;
      if (!group.open) return;
      const card = group.closest('.event-card');
      if (!card) return;
      const ev = events.find(item => item.id === card.dataset.id);
      if (group.classList.contains('event-shop-tab')) return renderTabProducts(card, ev);
      if (group.classList.contains('event-prices')) return priceChoices(card, ev);
      if (!group.hasAttribute('data-category')) return;
      const box = group.querySelector('.event-checks');
      if (box.childElementCount) return;
      const rows = byCategory.get(group.dataset.category).map(p => ({
        id: p.id, name: productName(p),
      }));
      box.innerHTML = checkboxes('productIds', rows, ev.productIds);
    }, true);
    // The assorted box has no product id in the database. Represent it only
    // in the editor; persistence keeps actual product IDs and its position.
    const assortedKey = '@assorted';
    const orderedTabIds = tab => {
      const ids = [...tab.productIds];
      if (Number.isInteger(tab.assortedPosition)) ids.splice(tab.assortedPosition, 0, assortedKey);
      return ids;
    };
    function writeTabOrder(tab, ids) {
      tab.productIds = ids.filter(id => id !== assortedKey);
      const position = ids.indexOf(assortedKey);
      if (position < 0) delete tab.assortedPosition;
      else tab.assortedPosition = position;
    }
    const shopTabFields = new Set(['tabEnabled', 'tabName', 'tabSubtitle', 'tabLayout', 'tabMode']);
    function renderTabProducts(card, ev) {
      const section = card.querySelector('.event-shop-tab');
      const tab = ev.shopTab ||= {};
      const manual = Array.isArray(tab.productIds);
      const eligible = NTCEventOffer.tabProducts(settings, products, ev, true);
      const assorted = NTCEventOffer.tabAssorted(settings, products, ev, true);
      const count = eligible.length + Number(!!assorted);
      section.querySelector('[name="tabName"]').placeholder = ev.name || '活動';
      section.querySelector('[name="tabSubtitle"]').placeholder = NTCEventOffer.tabSubtitle({ ...ev, shopTab: {} });
      section.querySelector('[name="tabLayout"] option[value=""]').textContent = '自動（' + (count <= 2 ? '大卡片' : '雙欄') + '）';
      section.querySelector('.event-tab-count').textContent = manual
        ? `已選 ${orderedTabIds(tab).length} 項・由上往下依序顯示`
        : `自動帶入 ${count} 項優惠適用商品，隨優惠設定更新。`;
      const list = section.querySelector('.event-tab-products');
      const ids = manual ? orderedTabIds(tab) : eligible.slice(0, 5).map(p => p.id);
      list.innerHTML = ids.map((id, i) => {
        const p = productById.get(id);
        const name = id === assortedKey ? '綜合口味禮盒' : p ? productName(p) : '已移除商品（' + id + '）';
        return `<li data-tab-product="${esc(id)}"><span>${esc(name)}${p && !p.active ? ' <small>未上架</small>' : ''}</span>${manual ? `<div class="event-tab-actions">
          <button type="button" data-tab-move="-1" aria-label="上移 ${esc(name)}"${i === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" data-tab-move="1" aria-label="下移 ${esc(name)}"${i === ids.length - 1 ? ' disabled' : ''}>↓</button>
          <button type="button" data-tab-remove aria-label="移除 ${esc(name)}">移除</button></div>` : ''}</li>`;
      }).join('') + (!manual && assorted ? '<li>綜合口味禮盒</li>' : '');
      if (!manual && eligible.length > 5) list.insertAdjacentHTML('beforeend', `<li class="note">另有 ${eligible.length - 5} 項商品</li>`);
      if (!ids.length && !assorted) list.innerHTML = '<li class="note">目前沒有商品</li>';
      const picker = section.querySelector('[name="tabProduct"]');
      picker.closest('label').hidden = !manual;
      const choices = manual && tab.productIds.length < 300 ? products.filter(p => p.active && p.category !== 'topup' && !tab.productIds.includes(p.id)) : [];
      const addAssorted = manual && !ids.includes(assortedKey) && settings.canele?.assortedPrice != null && products.some(p => p.category === 'canele' && p.active);
      const entries = [...(addAssorted ? [[assortedKey, '綜合口味禮盒']] : []), ...choices.map(p => [p.id, productName(p)])];
      picker.innerHTML = options([['', entries.length ? '選擇商品以加入' : '沒有其他可選商品（最多 300 項）'], ...entries], '');
      picker.disabled = !entries.length;
    }
    function tabEdit(card, ev, input) {
      const tab = ev.shopTab ||= {};
      if (input.name === 'tabEnabled') tab.enabled = input.checked;
      else if (input.name === 'tabMode') {
        if (input.value === 'auto') { delete tab.productIds; delete tab.assortedPosition; }
        else if (!Array.isArray(tab.productIds)) {
          const eligible = NTCEventOffer.tabProducts(settings, products, ev, true);
          const assorted = NTCEventOffer.tabAssorted(settings, products, ev, true);
          writeTabOrder(tab, [...eligible.slice(0, 300).map(p => p.id), ...(assorted ? [assortedKey] : [])]);
          if (eligible.length > 300) NTC.toast('自訂商品最多 300 項，已帶入前 300 項');
        }
      } else {
        const key = { tabName: 'name', tabSubtitle: 'subtitle', tabLayout: 'layout' }[input.name];
        if (input.value.trim()) tab[key] = input.value;
        else delete tab[key];
      }
      // Keep the caret and keyboard focus while typing into the text inputs.
      if (input.name === 'tabMode' || input.name === 'tabLayout') renderTabProducts(card, ev);
      changed(true);
    }
    function priceChoices(card, ev) {
      const picker = card.querySelector('[name="priceProduct"]');
      const full = Object.keys(ev.prices).length >= 300;
      const available = full ? [] : products.filter(p => p.category !== 'topup' && !Object.hasOwn(ev.prices, p.id) && p.price > 1);
      const prompt = full ? '每個活動最多 300 項' : available.length ? '選擇商品以新增活動價' : '沒有其他可選商品';
      picker.innerHTML = options([['', prompt], ...available.map(p => [p.id, productName(p) + '（原價 ' + NTC.money(p.price) + '）'])], '');
      picker.disabled = !available.length;
    }
    function validatePrice(input, p) {
      const price = Number(input.value);
      let message = '';
      if (!/^\d+$/.test(input.value) || price < 1 || price > 999999) message = '請填 1～999999 的整數活動價';
      else if (!p) message = '這項商品已移除，請移除這筆活動價';
      else if (price >= p.price) message = '活動價要低於原價 ' + NTC.money(p.price);
      input.setCustomValidity(message);
      input.setAttribute('aria-invalid', String(!!message));
      input.closest('.event-price-row').querySelector('.event-price-error').textContent = message;
    }
    function addPriceRow(card, ev, id) {
      const p = productById.get(id);
      const row = document.createElement('div');
      row.className = 'event-price-row';
      row.dataset.product = id;
      const name = p ? productName(p) : '已移除的商品（' + id + '）';
      const errorId = 'price-error-' + ev.id + '-' + encodeURIComponent(id);
      row.innerHTML = `<strong>${esc(name)}</strong>
        <button type="button" data-remove-price aria-label="移除${esc(name)}的活動價">移除</button>
        <div class="event-price-amount"><span>${p ? '原價 ' + NTC.money(p.price) : '原價不明'} →</span>
        <label>活動價<input name="fixedPrice" inputmode="numeric" value="${esc(ev.prices[id])}" aria-label="${esc(name)}活動價" aria-describedby="${esc(errorId)}"></label></div>
        <small class="event-price-error" id="${esc(errorId)}" aria-live="polite"></small>`;
      card.querySelector('.event-price-rows').append(row);
      const input = row.querySelector('input');
      validatePrice(input, p);
      return input;
    }
    function posterControls(card, ev) {
      const posters = ev.design.posters;
      card.querySelector('.event-poster-controls').innerHTML = posters.map((p, i) => `
        <fieldset class="poster-item" data-poster="${i}"><legend>海報 ${i + 1}</legend>
          <img class="event-poster-preview" src="${esc(NTC.asset(p.image))}" alt="海報 ${i + 1} 預覽">
          <label>標題（選填）<input name="posterTitle" maxlength="30" value="${esc(p.title)}"></label>
          <label>顯示分類（選填）<input name="posterLink" list="event-links" autocapitalize="off" spellcheck="false" maxlength="120" value="${esc(p.link)}" placeholder="category.html?c=xmas"></label>
          <div class="event-photo"><label class="event-upload btn ghost small">更換圖片<input type="file" accept="image/jpeg,image/png,image/webp" name="poster"></label>
          ${i ? '<button type="button" data-first-poster>移至第一張</button>' : ''}
          <button type="button" data-remove-poster>移除海報</button></div></fieldset>`).join('') + (posters.length < 6 ? `
          <div class="event-photo"><label class="event-upload btn ghost small">＋ 上傳海報<input type="file" accept="image/jpeg,image/png,image/webp" name="poster"></label>
          ${ev.theme === 'christmas' && !posters.some(p => p.image === christmasPoster) ? '<button type="button" data-christmas-poster>使用聖誕海報</button>' : ''}</div>` : '');
    }
    function bannerControls(card, ev) {
      const key = card.querySelector('[name="bannerKey"]').value;
      const own = ev.banners[key];
      const tile = tiles.get(key);
      const photo = own || settings.banners?.[key] || tile?.banner;
      card.querySelector('.event-banners .event-photo').innerHTML = `${photo ? `<img src="${esc(NTC.asset(photo))}" alt="目前的橫幅">` : ''}
        <span>${own ? '使用活動橫幅' : '沿用平常的橫幅'}</span>
        <label class="event-upload btn ghost small">選擇照片<input type="file" accept="image/jpeg,image/png,image/webp" name="photo"></label>
        ${own ? '<button type="button" class="btn ghost small" data-clear>移除活動橫幅</button>' : ''}`;
    }
    function updateSummary(card, ev) {
      const holiday = card.dataset.holiday;
      const name = ev.name || '未命名活動';
      card.querySelector('.event-row strong').textContent = holiday ? names[holiday] : name;
      const subtitle = holiday && name !== names[holiday] ? name + '・' : '';
      card.querySelector('.event-dates').textContent = subtitle + [ev.start, ev.end].filter(Boolean).map(d => d.replace(/-/g, '/')).join(' – ');
      const badge = card.querySelector('.event-status');
      badge.textContent = status(ev);
      badge.dataset.active = String(badge.textContent === '進行中');
      card.querySelector('output').textContent = ev.pct ? '原價 1,000 → 活動價 ' + NTC.money(ev.pct * 10) : '';
      card.querySelector('.event-toggle input').setAttribute('aria-label', '開啟' + (names[holiday] || name));
    }
    function preview(card, ev) {
      const stage = card.querySelector('.event-mini');
      stage.dataset.event = ev.theme;
      stage.style.setProperty('--holiday-accent', ev.design.accent || 'var(--trim)');
      const accent = card.querySelector('[name="accent"]');
      accent.value = ev.design.accent || getComputedStyle(stage).getPropertyValue('--trim').trim() || '#b99265';
      card.querySelector('[data-clear-accent]').disabled = !ev.design.accent;
      const art = artwork(ev);
      art.classList.add('event-composition');
      stage.replaceChildren(art);
      const title = document.createElement('strong');
      title.textContent = ev.name || names[ev.theme];
      stage.append(title);
      card.querySelector('[data-preview-theme]').href = 'shop.html?eventPreview=' + encodeURIComponent(ev.theme);
      card.querySelector('.holiday-icon').innerHTML = icon(defaults[ev.theme]?.[0] || 'tags');
    }
    function setOpen(card, open) {
      if (open) {
        const other = form.querySelector('.event-row [aria-expanded=true]')?.closest('.event-card');
        if (other && other !== card) setOpen(other, false);
      }
      card.querySelector('[data-edit-event]').setAttribute('aria-expanded', String(open));
      card.querySelector('.event-fields').hidden = !open;
      if (open) preview(card, events.find(ev => ev.id === card.dataset.id));
    }
    const designChecks = (field, entries, selected) => checkboxes(field, entries.map(([id, name]) => ({ id, name })), selected);
    const spots = [['home', '首頁活動橫幅'], ['category', '分類橫幅']];
    function createCard(ev, holiday = '') {
      const card = document.createElement('article');
      card.className = 'event-card';
      card.dataset.id = ev.id;
      card.dataset.holiday = holiday;
      cards.set(ev.id, card);
      const keys = new Map(bannerKeys);
      for (const key of Object.keys(ev.banners)) if (!keys.has(key)) keys.set(key, key);
      const d = ev.design;
      const showScope = ev.scope === 'some' && (ev.pct || ev.freeShipQty);
      card.innerHTML = `<div class="event-row">
        <button type="button" data-edit-event aria-expanded="false" aria-controls="fields-${esc(ev.id)}"><i class="holiday-icon" aria-hidden="true"></i><span><strong></strong><small class="event-dates"></small></span></button>
        <span class="event-status"></span><label class="event-toggle"><input type="checkbox" role="switch" name="enabled"${ev.enabled ? ' checked' : ''}></label></div>
        <div class="event-fields" id="fields-${esc(ev.id)}" hidden>
          <details class="event-section" open><summary>基本設定</summary>
          <label>活動名稱<input name="name" value="${esc(ev.name)}" maxlength="16" required></label>
          <div class="event-pair event-period"><label>開始日期<input type="date" name="start" value="${esc(ev.start)}" required></label>
          <label>結束日期<input type="date" name="end" value="${esc(ev.end)}" required></label></div>
          <label>活動說明<input name="note" maxlength="60" value="${esc(ev.note)}" placeholder="顯示於首頁活動橫幅"></label>
          <label>優先順序<select name="priority"></select></label><p class="event-priority note"></p>
          <button type="button" class="btn ghost small" data-share-event${ev.id === eventShare?.id ? '' : ' hidden'}>複製活動分享連結</button></details>
          <details class="event-section"><summary>外觀裝飾</summary>
          <label>商店主題<select name="theme">${options(themes, ev.theme)}</select></label>
          <div class="event-mini event-swatch" aria-label="裝飾預覽"></div>
          <a data-preview-theme target="_blank" rel="noopener">在商店預覽主題範本 ↗</a>
          <fieldset><legend>裝飾（最多 12 種）</legend><div class="event-checks">${designChecks('decorations', Object.entries(motifs), d.decorations)}</div>
          <button type="button" data-reset-design>套用主題預設裝飾</button></fieldset>
          <label>裝飾濃度<select name="intensity">${options([['normal','標準'], ['light','輕柔']], d.intensity)}</select></label>
          <div class="event-color"><label>點綴色<input type="color" name="accent" value="${esc(d.accent || '#b99265')}"></label>
          <button type="button" data-clear-accent>用回主題色</button></div>
</details>
          <details class="event-section event-poster"><summary>海報</summary>
          <p class="note">最多 6 張，每張限 2 MB 的 JPG、PNG 或 WebP 原圖。</p>
          <fieldset><legend>顯示位置</legend><div class="event-checks">${designChecks('posterSpots', spots, d.posterSpots)}</div></fieldset>
          <p class="note">活動期間首頁主圖會連到活動商品。勾選首頁時使用第一張海報。橫圖建議約 3:1（946 × 307 或更大），會自動填滿首頁及商店橫幅；也可到「設定 › 首頁輪播」指定顯示方式。可指定要顯示海報的分類，留白會自動配對。</p>
          <div class="event-poster-controls"></div>
          <details class="event-banners"><summary>個別橫幅設定</summary><label>橫幅位置<select name="bannerKey">${options([...keys], Object.keys(ev.banners)[0])}</select></label><div class="event-photo"></div></details></details>
          <details class="event-section"><summary>優惠</summary>
          <div class="event-pair"><label>優惠折數<input name="fold" inputmode="numeric" value="${fold(ev.pct)}" placeholder="例：9、85"></label><output></output></div>
          <label>適用範圍<select name="scope">${options([['all', '全部商品（補差額除外）'], ['some', '指定分類或商品']], ev.scope)}</select></label>
          <div class="event-scope"${showScope ? '' : ' hidden'}>${showScope ? scopeChoices(ev) : ''}</div>
          <details class="event-prices"${Object.keys(ev.prices).length ? ' open' : ''}><summary>指定商品活動價</summary>
            <p class="note">商品若也有折數，會以這裡的活動價為準。</p>
            <label>新增商品<select name="priceProduct"></select></label><div class="event-price-rows"></div></details>
          <label class="event-free-ship">${NTC.inlineCopy('admin.event-frozen-boxes', '活動冷凍免運盒數', '冷凍可麗露同一張訂單滿')} <input name="freeShipQty" inputmode="numeric" pattern="[0-9]{1,2}" value="${esc(ev.freeShipQty ?? 0)}"> ${NTC.inlineCopy('admin.event-box-unit', '免運盒數單位', '盒免運')}<small>${NTC.inlineCopy('admin.event-ambient-fee', '活動免運說明', '（餅乾、馬林糖常溫另計；0＝不免運）')}</small></label></details>
          <details class="event-section event-shop-tab"><summary>商店頁活動分類</summary>
          <div class="event-tab-setting"><div><strong>顯示活動分類</strong><p class="note">活動期間在商店頁顯示獨立分頁。</p></div><label class="event-toggle"><input type="checkbox" role="switch" name="tabEnabled" aria-label="顯示活動分類"${ev.shopTab?.enabled !== false ? ' checked' : ''}></label></div>
          <div class="event-tab-pair"><label>分類名稱<input name="tabName" maxlength="16" value="${esc(ev.shopTab?.name || '')}"></label>
          <label>副標題／日期<input name="tabSubtitle" maxlength="60" value="${esc(ev.shopTab?.subtitle || '')}"></label></div>
          <p class="note">留白會自動沿用活動名稱及活動期間。</p>
          <div class="event-tab-pair"><label>商品版型<select name="tabLayout">${options([['', '自動'], ['large', '大卡片（單欄）'], ['grid', '雙欄']], ev.shopTab?.layout || '')}</select></label>
          <label>顯示商品<select name="tabMode">${options([['auto', '自動・優惠適用商品'], ['manual', '自訂商品與排序']], Array.isArray(ev.shopTab?.productIds) ? 'manual' : 'auto')}</select></label></div>
          <p class="event-tab-count note"></p><ol class="event-tab-products"></ol>
          <label hidden>新增商品<select name="tabProduct"></select></label>
          <p class="note">自訂商品只影響分頁顯示，不會變更優惠價格。</p></details>
          ${holiday ? '' : '<button type="button" data-delete>刪除自訂活動</button>'}</div>`;
      updateSummary(card, ev);
      preview(card, ev);
      bannerControls(card, ev);
      for (const id of Object.keys(ev.prices)) addPriceRow(card, ev, id);
      posterControls(card, ev);
      return card;
    }
    function showPriority() {
      const first = events.find(ev => status(ev) === '進行中');
      for (const ev of events) {
        const hint = cards.get(ev.id).querySelector('.event-priority');
        hint.textContent = first && ev !== first && status(ev) === '進行中' ? `目前優先套用「${first.name}」` : '';
      }
    }
    function updateList() {
      const ranks = events.map((ev, i) => [String(i), '第 ' + (i + 1) + ' 順位']);
      events.forEach((ev, i) => { cards.get(ev.id).querySelector('[name="priority"]').innerHTML = options(ranks, String(i)); });
      app.querySelector('[data-add]').disabled = events.length >= 30;
      showPriority();
    }
    for (const theme of Object.keys(names)) list.append(createCard(holidays.get(theme), theme));
    for (const ev of custom) extras.append(createCard(ev));
    const links = document.createElement('datalist');
    links.id = 'event-links';
    links.innerHTML = options([...tiles.values()].map(t => [t.href,t.name]));
    form.append(links);
    updateList();
    if (needsPresets) {
      submit.disabled = false;
      form.querySelector('[role="status"]').textContent = '節慶預設待儲存';
    }
    app.querySelector('[data-add]').onclick = () => {
      const ev = preset('sale');
      ev.id = 'custom-' + Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2, '0')).join('');
      ev.design = designOf(ev);
      events.push(ev);
      const card = createCard(ev);
      extras.append(card);
      setOpen(card, true);
      updateList();
      changed(true);
      card.querySelector('[name="name"]').focus();
    };
    const fields = new Set(['name', 'fold', 'theme', 'enabled', 'start', 'end', 'note', 'scope']);
    const designFields = new Set(['intensity', 'ribbon', 'ribbonText', 'accent']);
    function edit(e) {
      const input = e.target;
      const card = input.closest('.event-card');
      if (card && input.name === 'fixedPrice') {
        const id = input.closest('.event-price-row').dataset.product;
        const ev = events.find(item => item.id === card.dataset.id);
        validatePrice(input, productById.get(id));
        ev.prices[id] = input.validity.valid ? Number(input.value) : input.value;
        if (card.querySelector('.event-shop-tab').open) renderTabProducts(card, ev);
        changed(true);
        return;
      }
      if (!card) return;
      const ev = events.find(item => item.id === card.dataset.id);
      if (shopTabFields.has(input.name)) return tabEdit(card, ev, input);
      const d = ev.design;
      const value = input.type === 'checkbox' ? input.checked : input.value;
      if (input.dataset.pick) {
        const field = input.dataset.pick;
        const owner = ['decorations', 'posterSpots'].includes(field) ? d : ev;
        if (owner[field].includes(input.value) === input.checked) return;
        if (field === 'decorations' && input.checked && d.decorations.length >= 12) {
          input.checked = false;
          NTC.toast('最多可選 12 種裝飾');
          return;
        }
        if (input.checked) owner[field].push(input.value);
        if (!input.checked) owner[field] = owner[field].filter(id => id !== input.value);
      } else if (input.name === 'posterTitle' || input.name === 'posterLink') {
        const p = d.posters[Number(input.closest('[data-poster]').dataset.poster)];
        p[input.name === 'posterTitle' ? 'title' : 'link'] = value;
      } else if (designFields.has(input.name)) {
        if (d[input.name] === value) return;
        d[input.name] = value;
      } else if (input.name === 'priority') {
        if (events.indexOf(ev) === Number(value)) return;
        events.splice(events.indexOf(ev), 1);
        events.splice(Number(value), 0, ev);
        updateList();
      } else if (input.name === 'fold') ev.pct = percent(value);
      else if (input.name === 'freeShipQty') ev.freeShipQty = Number(value);
      else if (fields.has(input.name)) {
        if (ev[input.name] === value) return;
        ev[input.name] = value;
      }
      else return;
      if (input.name === 'enabled' && value) setOpen(card, true);
      if (input.name === 'theme') {
        d.decorations = [...defaults[value]];
        card.querySelectorAll('[data-pick="decorations"]').forEach(c => { c.checked = d.decorations.includes(c.value); });
      }
      if (['scope', 'fold', 'freeShipQty'].includes(input.name)) {
        const choices = card.querySelector('.event-scope');
        choices.hidden = !(ev.pct || ev.freeShipQty) || ev.scope === 'all';
        if (!choices.hidden && !choices.childElementCount) choices.innerHTML = scopeChoices(ev);
      }
      updateSummary(card, ev);
      if (input.name === 'theme') posterControls(card, ev);
      if (designFields.has(input.name) || input.dataset.pick === 'decorations' || ['name', 'fold', 'theme'].includes(input.name)) preview(card, ev);
      if (['name', 'enabled', 'start', 'end'].includes(input.name)) showPriority();
      if (card.querySelector('.event-shop-tab').open) renderTabProducts(card, ev);
      changed(true);
    }
    form.oninput = edit;
    form.onchange = async e => {
      const input = e.target;
      const card = input.closest('.event-card');
      if (!card) return;
      const ev = events.find(item => item.id === card.dataset.id);
      if (input.name === 'tabProduct' && input.value) {
        const tab = ev.shopTab;
        const ids = orderedTabIds(tab);
        if (!ids.includes(input.value) && (input.value === assortedKey || tab.productIds.length < 300)) writeTabOrder(tab, [...ids, input.value]);
        renderTabProducts(card, ev);
        changed(true);
        return;
      }
      if (input.name === 'priceProduct' && input.value) {
        const id = input.value;
        ev.prices[id] = '';
        addPriceRow(card, ev, id).focus();
        priceChoices(card, ev);
        changed(true);
        return;
      }
      if (input.name === 'bannerKey') return bannerControls(card, ev);
      // iPhone Safari 的日期、下拉選單有時只送 change、不送 input：一樣當成有改（12-07 店主改結束日期存不了）
      if (input.type !== 'file') return edit(e);
      const poster = input.name === 'poster';
      if ((!poster && input.name !== 'photo') || !input.files.length) return;
      const key = card.querySelector('[name="bannerKey"]').value;
      app.inert = true;
      NTC.loading(true, poster ? '上傳海報…' : '上傳橫幅…');
      try {
        const url = await upload(input.files[0]);
        if (!card.isConnected) return;
        if (poster) {
          const row = input.closest('[data-poster]');
          if (row) ev.design.posters[Number(row.dataset.poster)].image = url;
          else ev.design.posters.push({ image: url, title: '', link: '' });
          posterControls(card, ev);
        }
        else { ev.banners[key] = url; bannerControls(card, ev); }
        changed(true);
      } catch (err) { input.value = ''; NTC.toast(err.message || '照片上傳失敗，請再試一次', 3500); }
      finally { app.inert = false; NTC.loading(false); }
    };
    form.onclick = async e => {
      const button = e.target.closest('button[type="button"]');
      if (!button) return;
      const card = button.closest('.event-card');
      if (!card) return;
      if (button.hasAttribute('data-edit-event')) return setOpen(card, button.getAttribute('aria-expanded') === 'false');
      const i = events.findIndex(item => item.id === card.dataset.id);
      const ev = events[i];
      if (button.hasAttribute('data-share-event') && ev.id === eventShare?.id) {
        button.disabled = true;
        try {
          // The event itself may be unchanged while a product price or its
          // availability has changed. Never copy the link captured at render.
          const fresh = (await NTC.api('/admin/settings')).settings.eventShare;
          if (!form.isConnected || button.hidden) return;
          if (fresh?.id !== ev.id || !fresh.url) {
            button.hidden = true;
            NTC.toast('活動已變更，請更新頁面後再試一次', 3500);
            return;
          }
          if (await NTC.copyText(fresh.url)) NTC.toast('已複製活動分享連結');
          else prompt('複製活動分享連結', fresh.url);
        } catch (err) { NTC.toast(err.message, 3500); }
        finally { button.disabled = false; }
        return;
      }
      if (button.hasAttribute('data-tab-remove') || button.hasAttribute('data-tab-move')) {
        const tab = ev.shopTab;
        const ids = orderedTabIds(tab);
        const id = button.closest('[data-tab-product]').dataset.tabProduct;
        const index = ids.indexOf(id);
        if (button.hasAttribute('data-tab-remove')) ids.splice(index, 1);
        else {
          const to = index + Number(button.dataset.tabMove);
          if (to >= 0 && to < ids.length) [ids[index], ids[to]] = [ids[to], ids[index]];
        }
        writeTabOrder(tab, ids);
        renderTabProducts(card, ev);
        const row = [...card.querySelectorAll('[data-tab-product]')].find(r => r.dataset.tabProduct === id);
        (row?.querySelector('button:not(:disabled)') || card.querySelector('[name="tabProduct"]'))?.focus();
        changed(true);
        return;
      }
      if (button.hasAttribute('data-remove-price')) {
        const row = button.closest('.event-price-row');
        delete ev.prices[row.dataset.product];
        row.remove();
        priceChoices(card, ev);
        if (card.querySelector('.event-shop-tab').open) renderTabProducts(card, ev);
        card.querySelector('[name="priceProduct"]').focus();
      } else if (button.hasAttribute('data-clear-accent')) {
        ev.design.accent = '';
        preview(card, ev);
      } else if (button.hasAttribute('data-reset-design')) {
        ev.design.decorations = [...defaults[ev.theme]];
        card.querySelectorAll('[data-pick="decorations"]').forEach(c => { c.checked = ev.design.decorations.includes(c.value); });
        preview(card, ev);
      } else if (button.hasAttribute('data-first-poster')) {
        const index = Number(button.closest('[data-poster]').dataset.poster);
        ev.design.posters.unshift(ev.design.posters.splice(index, 1)[0]);
        posterControls(card, ev);
      } else if (button.hasAttribute('data-remove-poster') || button.hasAttribute('data-christmas-poster')) {
        if (button.hasAttribute('data-remove-poster')) ev.design.posters.splice(Number(button.closest('[data-poster]').dataset.poster), 1);
        else ev.design.posters.push({ image: christmasPoster, title: '', link: '' });
        posterControls(card, ev);
      } else if (button.hasAttribute('data-clear')) {
        delete ev.banners[card.querySelector('[name="bannerKey"]').value];
        bannerControls(card, ev);
      } else if (button.hasAttribute('data-delete')) {
        if (!confirm(`確定刪除「${ev.name}」嗎？儲存後會移除活動及綁定的首頁輪播圖片。`)) return;
        events.splice(i, 1);
        card.remove();
        cards.delete(ev.id);
      } else return;
      updateList();
      changed(true);
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      if (events.length > 30) { NTC.toast('最多可儲存 30 個活動，請先移除多餘的自訂活動。', 3500); return; }
      for (const ev of events) {
        const card = cards.get(ev.id);
        const error = validationError(ev, card.querySelector('[name="fold"]').value);
        let invalid = card.querySelector('[name="fixedPrice"]:invalid, [name="freeShipQty"]:invalid');
        let message = invalid?.name === 'freeShipQty' ? '免運盒數請填 0～99 的整數' : invalid?.validationMessage;
        if (!invalid && error) { invalid = card.querySelector(`[name="${error[0]}"]`); message = error[1]; }
        if (!invalid && ev.shopTab?.productIds?.some(id => !productById.has(id) || productById.get(id).category === 'topup')) {
          invalid = card.querySelector('[name="tabMode"]');
          message = '商店頁活動分類含已移除或不可選商品，請先移除該商品';
        }
        if (!invalid) {
          invalid = [...card.querySelectorAll('[name="posterLink"]')].find(el => el.value && !pageLink.test(el.value));
          if (invalid) message = '請選站內頁面，或輸入如 category.html?c=xmas 的相對連結';
        }
        if (invalid) {
          setOpen(card, true);
          for (let parent = invalid.parentElement; parent !== card; parent = parent.parentElement) {
            if (parent.tagName === 'DETAILS') parent.open = true;
          }
          invalid.focus(); NTC.toast(message, 3500); return;
        }
        ev.poster = ev.design.posters[0]?.image || '';
      }
      submit.disabled = true;
      app.inert = true;
      NTC.loading(true, '儲存活動中…');
      try {
        const r = await NTC.api('/admin/events', { method: 'PUT', body: { events } });
        eventShare = r.settings.eventShare;
        saved(r.settings);
        NTCEventTheme.savedEvents();
        if (form.isConnected) changed(false);
        if (r.note) NTC.toast(r.note, 4500);
        else if (form.isConnected) NTC.toast('活動已儲存');
      } catch (err) { submit.disabled = false; NTC.toast(err.message, 3500); }
      finally { app.inert = false; NTC.loading(false); }
    };
  };
})();
