// 節慶日期取自香港天文台公曆與農曆對照表。日期一律用台灣日曆。
(() => {
  const { esc, addDays } = NTC;
  const { names, today } = NTCEventTheme;
  const lunar = {
    'lunar-new-year': { 2026: '02-17', 2027: '02-06', 2028: '01-26' },
    'dragon-boat': { 2026: '06-19', 2027: '06-09', 2028: '05-28' },
    'mid-autumn': { 2026: '09-25', 2027: '09-15', 2028: '10-03' },
  };
  const fixed = { valentine: '02-14', 'white-day': '03-14', 'fathers-day': '08-08', halloween: '10-31', christmas: '12-25', 'new-year': '01-01' };
  function preset(theme) {
    const now = today();
    const holiday = year => {
      if (theme === 'mothers-day') {
        const first = new Date(Date.UTC(year, 4, 1)).getUTCDay();
        return addDays(year + '-05-01', (7 - first) % 7 + 7);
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
      start = end ? addDays(end, -13) : '';
    }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), byte => byte.toString(16).padStart(2, '0')).join('');
    return { id: 'e-' + id, name: names[theme], theme, start, end, enabled: false,
      pct: 0, scope: 'all', cats: [], productIds: [], note: '', banners: {} };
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
    if (!ev.name.trim()) return ['name', '請填活動名稱'];
    if (!ev.start || !ev.end) return [ev.start ? 'end' : 'start', '請填活動期間'];
    if (ev.end < ev.start) return ['end', '結束日不能早於開始日'];
    if (input && !ev.pct) return ['fold', '折數請填 1～9 或 10～99，留白為不打折'];
    if (ev.scope === 'some' && !ev.cats.length && !ev.productIds.length) return ['scope', '請選要打折的分類或商品'];
    if (ev.scope === 'some' && ev.productIds.length > 300) return ['scope', '每個活動最多可選 300 項商品，也可以直接勾選分類'];
    return null;
  }

  NTC.renderEvents = (app, { settings, products, upload, setDirty, saved }) => {
    const events = JSON.parse(JSON.stringify(settings.events || []));
    const categories = [{ id: 'canele', name: '可麗露' }, { id: 'meringue', name: '馬林糖' }, { id: 'cookie', name: '造型餅乾' }, ...(settings.categories || [])];
    const tiles = new Map(NTC.shopTiles(settings, products).map(tile => [tile.key, tile]));
    const bannerKeys = new Map([...tiles].map(([key, tile]) => [key, tile.name]));
    const series = new Map((settings.cookie?.series || []).map(s => [s.id, s.name]));
    const byCategory = new Map(categories.map(c => [c.id, products.filter(p => p.category === c.id)]));
    bannerKeys.set('page-canele', '可麗露頁首');
    bannerKeys.set('page-meringue', '馬林糖頁首');
    for (const key of Object.keys(settings.banners || {})) if (!bannerKeys.has(key)) bannerKeys.set(key, key);
    const themes = Object.entries(names);
    app.innerHTML = `<section class="panel event-intro"><h2>節慶活動</h2>
      <p class="note">開啟活動後，商店會依台灣日期換上主題。日期重疊時，排在前面的活動優先。</p>
      <div class="event-add"><label>活動範本<select name="preset">${options(themes, 'christmas')}</select></label>
      <button type="button" class="btn ghost small" data-add>＋ 新增活動</button></div></section>
      <form class="event-editor" novalidate><div class="event-list"></div>
      <div class="event-save"><span role="status"></span><button type="submit" class="btn small" disabled>儲存活動</button></div></form>`;
    const form = app.querySelector('.event-editor');
    const list = form.querySelector('.event-list');
    const submit = form.querySelector('[type="submit"]');
    const changed = yes => {
      setDirty(yes);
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
    list.addEventListener('toggle', e => {
      const group = e.target;
      if (!group.open || !group.hasAttribute('data-category')) return;
      const box = group.querySelector('.event-checks');
      if (box.childElementCount) return;
      const ev = events.find(item => item.id === group.closest('.event-card').dataset.id);
      const rows = byCategory.get(group.dataset.category).map(p => ({
        id: p.id, name: series.has(p.series) ? series.get(p.series) + '・' + p.name : p.name,
      }));
      box.innerHTML = checkboxes('productIds', rows, ev.productIds);
    }, true);
    function bannerControls(card, ev) {
      const key = card.querySelector('[name="bannerKey"]').value;
      const own = ev.banners[key];
      const tile = tiles.get(key);
      const photo = own || settings.banners?.[key] || tile?.banner;
      card.querySelector('.event-photo').innerHTML = `${photo ? `<img src="${esc(NTC.asset(photo))}" alt="目前的橫幅">` : ''}
        <span>${own ? '使用活動橫幅' : '沿用平常的橫幅'}</span>
        <label class="event-upload btn ghost small">選擇照片<input type="file" accept="image/*" name="photo"></label>
        ${own ? '<button type="button" class="btn ghost small" data-clear>移除活動橫幅</button>' : ''}`;
    }
    function updateSummary(card, ev) {
      card.querySelector('summary strong').textContent = ev.name || '未命名活動';
      const badge = card.querySelector('.event-status');
      badge.textContent = status(ev);
      badge.dataset.active = String(badge.textContent === '進行中');
      card.querySelector('.event-dates').textContent = [ev.start, ev.end].filter(Boolean).join(' ～ ');
      card.querySelector('.event-swatch').dataset.event = ev.theme;
      card.querySelector('[data-preview]').href = 'shop.html?eventPreview=' + encodeURIComponent(ev.theme);
      card.querySelector('output').textContent = '原價 1000 → 活動價 ' + (ev.pct ? ev.pct * 10 : 1000);
    }
    function createCard(ev) {
      const card = document.createElement('details');
      card.className = 'panel event-card';
      card.dataset.id = ev.id;
      const keys = new Map(bannerKeys);
      for (const key of Object.keys(ev.banners)) if (!keys.has(key)) keys.set(key, key);
      card.innerHTML = `<summary><i class="event-swatch" aria-hidden="true"></i><span><strong></strong><small class="event-dates"></small><small class="event-priority" hidden></small></span><b class="event-status"></b></summary>
        <div class="event-fields">
          <label class="event-toggle"><input type="checkbox" name="enabled" role="switch"${ev.enabled ? ' checked' : ''}>開啟活動</label>
          <label>活動名稱<input name="name" value="${esc(ev.name)}" maxlength="16" required></label>
          <div class="event-pair"><label>商店主題<select name="theme">${options(themes, ev.theme)}</select></label>
          <a class="btn ghost small" data-preview target="_blank" rel="noopener">預覽主題 ↗</a></div>
          <div class="event-pair"><label>開始日期<input type="date" name="start" value="${esc(ev.start)}" required></label>
          <label>結束日期<input type="date" name="end" value="${esc(ev.end)}" required></label></div>
          <label>活動標語<input name="note" maxlength="60" value="${esc(ev.note)}" placeholder="顯示在商店上方，可留白"></label>
          <div class="event-pair"><label>優惠折數（例：9、85）<input name="fold" inputmode="numeric" value="${fold(ev.pct)}" placeholder="留白不打折" aria-label="優惠折數，例如 9 或 85"></label><output></output></div>
          <label>優惠商品<select name="scope">${options([['all', '全部商品（補差額除外）'], ['some', '指定分類或商品']], ev.scope)}</select></label>
          <div class="event-scope"${ev.scope === 'some' ? '' : ' hidden'}>${ev.scope === 'some' ? scopeChoices(ev) : ''}</div>
          <details class="event-banners"><summary>活動橫幅</summary><label>橫幅位置<select name="bannerKey">${options([...keys], Object.keys(ev.banners)[0])}</select></label><div class="event-photo"></div></details>
          <div class="event-actions"><button type="button" data-move="-1">↑ 上移</button><button type="button" data-move="1">↓ 下移</button><button type="button" data-delete>刪除活動</button></div>
        </div>`;
      updateSummary(card, ev);
      bannerControls(card, ev);
      return card;
    }
    function showPriority() {
      const first = events.find(ev => status(ev) === '進行中');
      [...list.querySelectorAll('.event-card')].forEach((card, i) => {
        const hint = card.querySelector('.event-priority');
        const covered = first && events[i] !== first && status(events[i]) === '進行中';
        hint.hidden = !covered;
        hint.textContent = covered ? `目前優先套用「${first.name}」` : '';
      });
    }
    function updateList() {
      list.querySelector('.event-empty')?.remove();
      if (!events.length) list.innerHTML = '<p class="event-empty">還沒有活動。選一個範本，就可以開始安排。</p>';
      [...list.querySelectorAll('.event-card')].forEach((card, i) => {
        card.querySelector('[data-move="-1"]').disabled = i === 0;
        card.querySelector('[data-move="1"]').disabled = i === events.length - 1;
      });
      app.querySelector('[data-add]').disabled = events.length >= 30;
      showPriority();
    }
    events.forEach(ev => list.append(createCard(ev)));
    if (list.firstElementChild) list.firstElementChild.open = true;
    updateList();
    app.querySelector('[data-add]').onclick = () => {
      const ev = preset(app.querySelector('[name="preset"]').value);
      events.push(ev);
      const card = createCard(ev);
      list.append(card);
      card.open = true;
      updateList();
      changed(true);
      card.querySelector('[name="name"]').focus();
    };
    const fields = new Set(['name', 'fold', 'theme', 'enabled', 'start', 'end', 'note', 'scope']);
    form.oninput = e => {
      const input = e.target;
      const card = input.closest('.event-card');
      if (!card || (!fields.has(input.name) && !input.dataset.pick)) return;
      const ev = events.find(item => item.id === card.dataset.id);
      if (input.dataset.pick) {
        const field = input.dataset.pick;
        ev[field] = ev[field].filter(id => id !== input.value);
        if (input.checked) ev[field].push(input.value);
      } else if (input.name === 'fold') ev.pct = percent(input.value);
      else ev[input.name] = input.type === 'checkbox' ? input.checked : input.value;
      if (input.name === 'scope') {
        const choices = card.querySelector('.event-scope');
        choices.hidden = ev.scope === 'all';
        if (!choices.hidden && !choices.childElementCount) choices.innerHTML = scopeChoices(ev);
      }
      updateSummary(card, ev);
      if (['name', 'enabled', 'start', 'end'].includes(input.name)) showPriority();
      changed(true);
    };
    form.onchange = async e => {
      const input = e.target;
      const card = input.closest('.event-card');
      if (!card) return;
      const ev = events.find(item => item.id === card.dataset.id);
      if (input.name === 'bannerKey') return bannerControls(card, ev);
      if (input.name !== 'photo' || !input.files.length) return;
      const key = card.querySelector('[name="bannerKey"]').value;
      app.inert = true;
      NTC.loading(true, '上傳橫幅…');
      try {
        const url = await upload(input.files[0]);
        if (card.isConnected) { ev.banners[key] = url; bannerControls(card, ev); changed(true); }
      } catch (err) { input.value = ''; NTC.toast(err.message || '照片上傳失敗，請再試一次', 3500); }
      finally { app.inert = false; NTC.loading(false); }
    };
    form.onclick = e => {
      const button = e.target.closest('button[type="button"]');
      if (!button) return;
      const card = button.closest('.event-card');
      const i = events.findIndex(item => item.id === card.dataset.id);
      const ev = events[i];
      if (button.hasAttribute('data-clear')) {
        delete ev.banners[card.querySelector('[name="bannerKey"]').value];
        bannerControls(card, ev);
      } else if (button.hasAttribute('data-delete')) {
        if (!confirm(`確定刪除「${ev.name}」嗎？儲存後會移除這個活動。`)) return;
        events.splice(i, 1);
        card.remove();
      } else if (button.dataset.move) {
        const next = i + Number(button.dataset.move);
        if (next < 0 || next >= events.length) return;
        [events[i], events[next]] = [events[next], ev];
        const neighbor = list.children[next];
        if (next < i) neighbor.before(card); else neighbor.after(card);
      }
      updateList();
      changed(true);
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      for (const [i, ev] of events.entries()) {
        const card = list.children[i];
        const error = validationError(ev, card.querySelector('[name="fold"]').value);
        if (error) {
          card.open = true;
          card.querySelector(`[name="${error[0]}"]`).focus();
          NTC.toast(error[1], 3500);
          return;
        }
      }
      submit.disabled = true;
      app.inert = true;
      NTC.loading(true, '儲存活動中…');
      try {
        const r = await NTC.api('/admin/events', { method: 'PUT', body: { events } });
        saved(r.settings);
        if (form.isConnected) { changed(false); NTC.toast('活動已儲存'); }
      } catch (err) { submit.disabled = false; NTC.toast(err.message, 3500); }
      finally { app.inert = false; NTC.loading(false); }
    };
  };
})();
