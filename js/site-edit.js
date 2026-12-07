/* 11-23 k: 編輯模式 — the owner changes the words, pictures and links of the site on the page itself.
   Opened from the admin (網站 → 編輯這一頁, which adds ?edit=1); stays on while she moves between pages; 「完成」 turns it off.
   Everything with data-edit (words), data-edit-img (a picture), data-edit-href (where a button goes) or data-edit-ban (a page's big
   picture, kept with the shop banners) gets a dashed frame; a tap opens a small sheet. Only a shop admin can save (the server checks). */
(function () {
  if (window.__ntcSiteEdit) return; window.__ntcSiteEdit = true;
  const { esc } = NTC;
  const FLAG = 'ntc-site-edit';
  const EDITABLE = '[data-edit-record], [data-edit], [data-edit-img], [data-edit-href], [data-edit-ban]';
  const FILE = location.pathname.split('/').pop() || 'index.html';
  const PAGE = { 'index.html': '首頁', 'shop.html': '線上商店', 'canele.html': '可麗露', 'meringue.html': '馬林糖', 'meringue-bags.html': '馬林糖', 'custom.html': '客製專區', 'reserve.html': '預約／訂購', 'category.html': '分類頁', 'cookies.html': '造型餅乾', 'contact.html': '聯絡我們', 'cart.html': '購物車', 'orders.html': '我的訂單', 'order.html': '訂單明細' }[FILE]
    || (document.title.split('｜')[0] || '').trim() || FILE; // the page's name in admin → 網站 → 改過的地方
  let site = {}; // key → { t, v, l, p } as the admin sees it
  const css = document.createElement('style');
  css.textContent = `
    html.se-on [data-edit], html.se-on [data-edit-img], html.se-on [data-edit-href], html.se-on [data-edit-ban] { outline: 2px dashed rgba(200, 86, 44, .95) !important; outline-offset: 2px; cursor: pointer; }
    html.se-on [data-edit], html.se-on [data-edit-img], html.se-on [data-edit-href], html.se-on [data-edit-ban] { scroll-margin-bottom: 90px; } /* never stops under the bar */
    html.se-on [data-edit-own] { outline-style: solid !important; outline-color: rgba(47, 122, 67, .95) !important; }
    html.se-on a[data-edit-href].hot { background: rgba(255, 255, 255, .22); }
    html.se-on [data-edit-record] { outline: 2px dashed #246b9a !important; outline-offset: 2px; cursor: pointer; }
    html.se-on [data-edit-empty][hidden], html.se-on .se-baked-name[hidden] { display: block !important; }
    html.se-on [data-edit-empty]:empty::before { content: attr(data-edit-label) ' ＋'; }
    html.se-on .se-baked-name { position: absolute; bottom: 0; inset-inline: 0; background: white; color: #47382f; }
    /* Keep both the storefront footer and the checkout caption reachable above the editor toolbar. */
    html.se-on :is(.cartbar.show,.cm-bar,.ckd-bar,.checkout-dock) { position: relative; inset: auto; transform: none; margin-inline: auto; }
    html.se-on :is([data-edit],[data-edit-record]) { pointer-events: auto; }
    html.se-on nt-copy, html.se-on :is(.cat-nm,.nm,.bag-flavor,.holiday-copy strong)[data-edit-record] { display: inline-block; min-height: 44px; min-width: 44px; align-content: center; }
    html.se-on .toast.show[data-edit] { pointer-events: auto; }
    html.se-on [data-edit], html.se-on [data-edit-record] { touch-action: manipulation; }
    html.se-on :is(button, a)[data-edit], html.se-on [data-edit-empty], .se-sheet button { min-height: 44px; }
    .se-sheet { box-sizing: border-box; max-width: 100%; overflow-wrap: anywhere; }
    .se-sheet [hidden] { display: none !important; }
    html.se-on body { padding-bottom: calc(64px + env(safe-area-inset-bottom, 0px)) !important; }
    .se-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 45; /* above the page, under the sheets (50) and the toast */ display: flex; align-items: center; gap: 8px; padding: 9px 12px calc(9px + env(safe-area-inset-bottom, 0px));
      background: #3b2116; color: #fff; font: 600 13px/1.35 system-ui, -apple-system, "PingFang TC", sans-serif; box-shadow: 0 -4px 16px rgba(0, 0, 0, .25); }
    .se-bar b { flex: none; padding: 4px 8px; border-radius: 8px; background: #c8562c; font-weight: 800; }
    .se-bar span { flex: 1; min-width: 0; }
    .se-bar a, .se-bar button { flex: none; min-height: 44px; padding: 0 12px; border: 0; border-radius: 10px; background: #fff; color: #3b2116; font: 800 14px system-ui, -apple-system, "PingFang TC", sans-serif; text-decoration: none; display: inline-flex; align-items: center; cursor: pointer; }
    .se-bar a { background: transparent; color: #fff; border: 1.5px solid rgba(255, 255, 255, .55); }
    .se-sheet .se-pv { display: block; width: 100%; max-height: 220px; object-fit: contain; margin: 0 0 12px; border-radius: 12px; background: #f3e3d8; }
    .se-sheet textarea { width: 100%; min-height: 96px; box-sizing: border-box; padding: 10px 12px; border: 1.5px solid #e3cdbf; border-radius: 12px; font: 500 16px/1.6 var(--sans, system-ui); }
    .se-sheet select, .se-sheet input[type=url] { width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1.5px solid #e3cdbf; border-radius: 12px; font: 500 16px var(--sans, system-ui); background: #fff; }
    .se-sheet .se-where { margin: -4px 0 12px; font: 600 12.5px/1.5 var(--sans, system-ui); color: #8a6f62; }
    .se-sheet .btn { margin-top: 10px; }`;
  document.head.appendChild(css);
  document.documentElement.classList.add('se-on');
  const bar = document.createElement('div'); bar.className = 'se-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', '編輯模式');
  bar.innerHTML = '<b>編輯模式</b><span>點虛線改字。藍框會更新共用資料，綠框是改過的地方。</span><a href="admin.html?tab=site">後台</a><button type="button">完成</button>';
  document.body.appendChild(bar);
  const stop = (go) => { try { sessionStorage.removeItem(FLAG); } catch (e) { /* */ } if (go) { const u = new URL(location.href); u.searchParams.delete('edit'); location.replace(u.href); } };
  bar.querySelector('button').onclick = () => stop(true);

  // only a shop admin: anyone else gets the page back as it was
  // (only a real 「not an admin」 turns the edit mode off: a request cut short by moving to the next page, or a bad connection, just skips this page)
  let leaving = false; window.addEventListener('pagehide', () => { leaving = true; }); window.addEventListener('beforeunload', () => { leaving = true; });
  const ready = NTC.api('/admin/settings').then((r) => { site = r.settings.site || {}; return true; }).catch((e) => {
    if (leaving) return false;
    const notAdmin = !!(e && (e.status === 401 || e.status === 403));
    if (notAdmin) stop(false);
    bar.remove(); css.remove(); document.documentElement.classList.remove('se-on');
    NTC.toast(notAdmin ? '編輯模式要先用店家的 LINE 帳號登入後台' : '連線不穩，這一頁先不能編輯，重新整理再試一次', 4200); return false; });

  const publicMap = () => Object.fromEntries(Object.entries(site).map(([k, x]) => [k, x.v]));
  const labelOf = (el) => el.dataset.editLabel || '這個地方';
  const shrink = async (file, max = 1600) => {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('這張照片讀不到，請換一張')); i.src = URL.createObjectURL(file); });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.86, 0.76, 0.64, 0.52]) { const d = c.toDataURL('image/webp', q); if (d.startsWith('data:image/webp') && d.length < 370000) return d; const j = c.toDataURL('image/jpeg', q); if (j.length < 370000) return j; }
    throw new Error('照片太大，請換一張');
  };
  const save = async (key, t, value, el) => {
    const r = await NTC.api(`/admin/site/${encodeURIComponent(key)}`, { method: 'PUT', body: { t, value, l: el ? labelOf(el) : '', p: PAGE } });
    site = r.settings.site || {}; NTC.applySite(publicMap());
  };
  const sheet = (html) => { const s = NTC.sheet(html, { page: true }); s.el.classList.add('se-sheet'); return s; }; // 一整頁，不是蓋在上面的一層：iPhone 鍵盤收起來之後，蓋在上面那一層會點不準

  // Close a native modal while the editor is open. Its top layer otherwise makes
  // the full-page editor inert on iOS. Reopen it with the form state intact.
  function textSheet(el, html) {
    const dialog = el.closest('dialog[open]');
    if (dialog) {
      // Some storefront dialogs remove themselves in their close listener.
      dialog.addEventListener('close', e => e.stopImmediatePropagation(), { once: true, capture: true });
      dialog.close();
    }
    const editor = sheet(html);
    const close = () => { editor.close(); if (dialog?.isConnected && !dialog.open) dialog.showModal(); };
    editor.el.querySelector('.close').onclick = () => { if (dialog?.isConnected && !dialog.open) dialog.showModal(); };
    return { el: editor.el, close };
  }

  let passthrough;
  function editText(el) {
    const key = el.dataset.edit; const own = !!site[key];
    const control = el.closest('a,button,summary,input,textarea,label');
    const { el: sh, close } = textSheet(el, `<h2>改字</h2><p class="se-where">${esc(labelOf(el))}</p>
      <textarea id="se-v" aria-label="文字內容" maxlength="800">${esc(own ? site[key].v : NTC.copyValue(el).trim())}</textarea>
      <p class="note" style="margin:6px 0 0">要換行就直接按換行。改好按「儲存」，客人馬上看得到。</p>
      <button type="button" class="btn block" id="se-ok">儲存</button>${own ? '<button type="button" class="btn ghost block" id="se-back">用回原本的字</button>' : ''}
      ${control && !control.disabled ? '<button type="button" class="btn ghost block" id="se-use">使用這個按鈕或欄位</button>' : ''}`);
    const ta = sh.querySelector('#se-v');
    const commit = async value => {
      if (sh.querySelector('#se-ok').disabled) return;
      if (key === 'contact.email' && value && !/^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(value)) return NTC.toast('請填有效的客服信箱');
      sh.querySelector('#se-ok').disabled = true;
      NTC.loading(true, '儲存中…');
      try { await save(key, 'text', value, el); close(); NTC.toast(value ? '改好了，客人現在就看得到' : '用回原本的字了'); }
      catch (e) { NTC.toast(e.message, 3500); }
      finally { NTC.loading(false); sh.querySelector('#se-ok').disabled = false; }
    };
    sh.querySelector('#se-ok').onclick = () => ta.value.trim() ? commit(ta.value.trimEnd()) : NTC.toast('不能空白；要用回原本的字，按「用回原本的字」');
    const back = sh.querySelector('#se-back'); if (back) back.onclick = () => commit('');
    const use = sh.querySelector('#se-use'); if (use) use.onclick = () => {
      close(); passthrough = control;
      try { control.focus(); control.click(); } finally { passthrough = null; }
    };
  }

  async function readRecord(kind, id) {
    const missing = () => { throw new Error('資料已更新，請重新整理後再試'); };
    if (kind === 'product') {
      const { products } = await NTC.api('/admin/products');
      const row = products.find(p => p.id === id) || missing();
      return { row, put: patch => NTC.api('/admin/products/' + encodeURIComponent(id), { method: 'PUT', body: { ...row, ...patch } }) };
    }
    const { settings } = await NTC.api('/admin/settings');
    if (kind === 'event') {
      const { events = [] } = settings;
      const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      const event = events.find(e => e.enabled && e.start <= today && today <= e.end);
      if (event?.id !== id) missing();
      const posters = event.design?.posters?.length ? event.design.posters : event.poster ? [{ image: event.poster, title: '', link: '' }] : [];
      const row = posters[0] || event;
      return { row, put: patch => {
        const edited = posters.length ? { ...event, design: { ...event.design, posters: [{ ...row, ...patch }, ...posters.slice(1)] } } : { ...event, ...patch };
        return NTC.api('/admin/events', { method: 'PUT', body: { events: events.map(e => e.id === id ? edited : e) } });
      } };
    }
    if (kind === 'group') {
      const groups = settings.cookie.groups;
      const row = groups.find(g => g.id === id) || missing();
      return { row, put: patch => NTC.api('/admin/settings', { method: 'PUT', body: {
        cookie: { groups: groups.map(g => g.id === id ? { ...g, ...patch } : g) },
      } }) };
    }
    const series = kind === 'series';
    const row = (series ? settings.cookie.series : settings.categories).find(x => x.id === id) || missing();
    const url = (series ? '/admin/cookie-series/' : '/admin/categories/') + encodeURIComponent(id);
    return { row, put: patch => NTC.api(url, { method: 'PUT', body: series ? { series: patch } : patch }) };
  }

  async function editRecord(el, field = el.dataset.field) {
    const { editRecord: kind, recordId: id } = el.dataset;
    const initial = (await readRecord(kind, id)).row;
    const readValue = row => field === 'lines' ? (row.lines || []).join('\n') : row[field] ?? '';
    const value = readValue(initial);
    const description = field === 'desc' || field === 'intro' || field === 'lines';
    const label = kind === 'product' && description ? '商品資料・商品說明' : labelOf(el);
    const limits = { product: { name: 40, desc: 300 }, series: { name: 30, desc: 1000, lines: 122 }, group: { name: 12 }, category: { name: 16, intro: 200 }, event: { name: 16, title: 30 } };
    const limit = limits[kind][field];
    const { el: sh, close } = textSheet(el, `<h2>${esc(label)}</h2><p class="se-where">儲存後，所有使用這筆資料的頁面都會更新。</p>
      <textarea id="se-v" aria-label="${esc(label)}" ${limit ? `maxlength="${limit}"` : ''}>${esc(value || (field === 'title' ? el.textContent : ''))}</textarea>
      <button type="button" id="se-ok" class="btn block">儲存</button>
      ${kind === 'product' && field === 'name' ? '<button type="button" id="se-desc" class="btn ghost block">編輯商品說明</button>' : ''}`);
    const other = sh.querySelector('#se-desc');
    if (other) other.onclick = () => { close(); editRecord(el, 'desc').catch(e => NTC.toast(e.message)); };
    const ok = sh.querySelector('#se-ok');
    ok.onclick = async () => {
      const next = sh.querySelector('#se-v').value.trim();
      if (!next && !description && field !== 'title') return NTC.toast('請填寫名稱');
      ok.disabled = true; NTC.loading(true, '儲存中…');
      try {
        const current = await readRecord(kind, id);
        if (readValue(current.row) !== value || current.row.image !== initial.image) throw new Error('資料已更新，請重新開啟再改');
        const lines = field === 'lines' ? next.split('\n').filter(Boolean) : null;
        if (lines && (lines.length > 3 || lines.some(line => line.length > 40))) throw new Error('最多三行，每行最多 40 個字');
        await current.put({ [field]: lines || next }); location.reload();
      } catch (e) { NTC.toast(e.message, 3500); ok.disabled = false; }
      finally { NTC.loading(false); }
    };
  }

  // a picture: her own (data-edit-img, kept with the site's words) or a page's big picture (data-edit-ban, kept with the shop banners)
  function editImage(el, ban) {
    const key = ban ? el.dataset.editBan : el.dataset.editImg;
    const img = ban ? (el.querySelector('img.cm-own') || el.querySelector('img')) : el;
    const own = ban ? !!(NTC.catalogBanners || {})[key] : !!site[key];
    const now = img && img.currentSrc ? img.currentSrc : img ? img.src : '';
    const { el: sh, close } = sheet(`<h2>換圖</h2><p class="se-where">${esc(labelOf(el))}</p>
      ${now ? `<img class="se-pv" src="${esc(now)}" alt="">` : ''}
      <p class="note" style="margin:0">${esc(el.dataset.editHint || '圖上的字是圖的一部分：換成你的圖之後，要的字請寫在圖上。')}</p>
      <p class="note" id="se-wait" hidden style="margin:10px 0 0;color:#9a4f08;font-weight:700">新的圖還沒存：上面是換上去的樣子，確定 OK 再按「確定更新」，客人才看得到。</p>
      <button type="button" class="btn block" id="se-ok" hidden>確定更新</button>
      <label class="btn block" id="se-pick">${own ? '換一張' : '換成自己的圖'}<input type="file" accept="image/*" hidden></label>
      <button type="button" class="btn ghost block" id="se-undo" hidden>不要這張，換回剛剛的</button>${own ? '<button type="button" class="btn ghost block" id="se-back">用回原本的圖</button>' : ''}`);
    // 換了圖先放在這裡給她看，按「確定更新」才存（店主 11-26：要跟商品照片一樣，不要一換就上線）
    let pending = ''; const pv0 = now;
    const box = (ban ? el : img || el).getBoundingClientRect(); // 網頁上那個框的形狀：預覽照這個形狀裁，看到的就是客人看到的
    const frame = (p) => { if (box.width > 20 && box.height > 20) { p.style.aspectRatio = `${box.width} / ${box.height}`; p.style.objectFit = 'cover'; p.style.maxHeight = 'none'; } return p; };
    const pvEl = () => { let p = sh.querySelector('.se-pv'); if (!p) { p = document.createElement('img'); p.className = 'se-pv'; p.alt = ''; sh.querySelector('.se-where').after(p); } return frame(p); };
    { const p0 = sh.querySelector('.se-pv'); if (p0) frame(p0); }
    const mark = () => { const w = !!pending; sh.querySelector('#se-wait').hidden = !w; sh.querySelector('#se-ok').hidden = !w; sh.querySelector('#se-undo').hidden = !w;
      const pk = sh.querySelector('#se-pick'); pk.firstChild.textContent = w ? '再換一張' : own ? '換一張' : '換成自己的圖'; pk.classList.toggle('ghost', w);
      const bk = sh.querySelector('#se-back'); if (bk) bk.hidden = w; };
    sh.querySelector('.close').addEventListener('click', (e) => { if (pending && !confirm('新的圖還沒存，確定離開？（按「取消」留下來，再按「確定更新」）')) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    sh.querySelector('#se-undo').onclick = () => { pending = ''; if (pv0) pvEl().src = pv0; else { const p = sh.querySelector('.se-pv'); if (p) p.remove(); } mark(); };
    sh.querySelector('#se-ok').onclick = async () => { if (!pending) return; NTC.loading(true, '儲存中…');
      try { const u = pending; await done(u, '更新好了，客人現在就看得到'); pending = ''; } catch (err) { NTC.toast(err.message || '沒有存成功，請再按一次「確定更新」', 3500); } finally { NTC.loading(false); } };
    const done = async (value, msg) => {
      if (ban) { const r = await NTC.api(`/admin/banners/${key}`, { method: 'PUT', body: { photo: value } }); try { localStorage.setItem('ntc-banners', JSON.stringify(r.settings.banners || {})); } catch (e) { /* */ } close(); NTC.toast(msg, 2000); setTimeout(() => location.reload(), 700); return; }
      await save(key, 'img', value, el); close(); NTC.toast(msg, 2600);
    };
    sh.querySelector('#se-pick input').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      NTC.loading(true, '上傳照片…');
      try { const dataUrl = await shrink(f); pending = (await NTC.api('/admin/images', { method: 'POST', body: { dataUrl } })).url; pvEl().src = dataUrl; mark(); sh.querySelector('.se-pv').scrollIntoView({ block: 'center' });
        NTC.toast('圖放上來了，還沒存：看過 OK 按「確定更新」', 3600); }
      catch (err) { NTC.toast(err.message || '照片上傳失敗，請再試一次', 3500); } finally { NTC.loading(false); } };
    const back = sh.querySelector('#se-back'); if (back) back.onclick = async () => { NTC.loading(true, '儲存中…'); try { await done('', '用回原本的圖了'); } catch (e) { NTC.toast(e.message, 3500); } finally { NTC.loading(false); } };
  }

  // where a button goes: a page of the shop (every category she has), LINE, or any https:// address
  async function editLink(el) {
    const key = el.dataset.editHref; const cur = site[key] ? site[key].v : el.dataset.href0 || el.getAttribute('href') || '';
    let tiles = []; try { const c = await NTC.catalog(); tiles = NTC.shopTiles(c.settings, c.products).filter(NTC.tileShown); } catch (e) { /* the fixed pages are enough */ }
    const pages = [['shop.html', '線上商店'], ...tiles.map((t) => [t.href, NTC.tileLabel(t)]), ['reserve.html', '預約／訂購（選日期）'], ['orders.html', '我的訂單'], ['cart.html', '購物車'], ['index.html', '首頁'], ['line', 'LINE 聊天（聯絡我們）']];
    const curPage = pages.find(([u]) => u === cur || NTC.linkHref(u) === cur);
    const block = el.closest('.blk'); const blockImg = block && block.querySelector('[data-edit-img]');
    const { el: sh, close } = sheet(`<h2>這個按鈕連到哪裡</h2><p class="se-where">${esc(labelOf(el))}</p>
      <select id="se-to">${pages.map(([u, n]) => `<option value="${esc(u)}" ${curPage && curPage[0] === u ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="__url" ${curPage ? '' : 'selected'}>其他網址（https://…）</option></select>
      <div id="se-urlbox" ${curPage ? 'hidden' : ''} style="margin-top:10px"><input type="url" id="se-url" inputmode="url" placeholder="https://www.instagram.com/…" value="${esc(curPage ? '' : cur)}"></div>
      <button type="button" class="btn block" id="se-ok">儲存</button>${site[key] ? '<button type="button" class="btn ghost block" id="se-back">用回原本的連結</button>' : ''}
      ${blockImg ? '<button type="button" class="btn ghost block" id="se-img">換這一整塊的圖</button>' : ''}`);
    const to = sh.querySelector('#se-to'); const box = sh.querySelector('#se-urlbox');
    to.onchange = () => { box.hidden = to.value !== '__url'; if (!box.hidden) sh.querySelector('#se-url').focus(); };
    sh.querySelector('#se-ok').onclick = async () => {
      let v = to.value; if (v === '__url') { v = sh.querySelector('#se-url').value.trim(); if (!/^https?:\/\/\S+$/.test(v)) return NTC.toast('網址要用 https:// 開頭'); }
      NTC.loading(true, '儲存中…'); try { await save(key, 'link', v, el); close(); NTC.toast('改好了，客人點這裡就會到新的地方', 2800); } catch (e) { NTC.toast(e.message, 3500); } finally { NTC.loading(false); } };
    const back = sh.querySelector('#se-back'); if (back) back.onclick = async () => { NTC.loading(true, '儲存中…'); try { await save(key, 'link', '', el); close(); NTC.toast('用回原本的連結了', 2400); } catch (e) { NTC.toast(e.message, 3500); } finally { NTC.loading(false); } };
    const im = sh.querySelector('#se-img'); if (im) im.onclick = () => { close(); setTimeout(() => editImage(blockImg, false), 280); };
  }

  // Capture before storefront click handlers, including handlers on the same button.
  // CSS cursor:pointer makes ordinary text a tap target in the LINE webview.
  let opening = false;
  const handleTap = async e => {
    if (!document.documentElement.classList.contains('se-on') || passthrough || e.target.closest('.se-sheet,.se-bar')) return;
    const ctl = e.target.closest('a,button,input,select,textarea,label,summary');
    const el = e.target.closest(EDITABLE) || (ctl === e.target && ctl.querySelector('nt-copy[data-edit]'));
    if (!el) return;
    if (ctl && ctl !== el && el.contains(ctl)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (opening) return;
    opening = true;
    try {
      if (!(await ready) || !el.isConnected) return;
      if (el.hasAttribute('data-edit-record')) await editRecord(el);
      else if (el.hasAttribute('data-edit-href')) await editLink(el);
      else if (el.hasAttribute('data-edit-ban')) editImage(el, true);
      else if (el.hasAttribute('data-edit-img')) editImage(el, false);
      else editText(el);
    } catch (err) { NTC.toast(err.message, 3500); }
    finally { opening = false; }
  };
  document.addEventListener('click', handleTap, true);
  // Disabled purchase buttons still expose their copy without activating the purchase.
  document.addEventListener('pointerup', e => {
    if (e.target.closest('button:disabled')) handleTap(e);
  }, true);
  NTC.catalog().then((c) => { NTC.catalogBanners = c.settings.banners || {}; }).catch(() => {});
})();
