// Settings draft: uploads keep the original bytes, publication happens only on 儲存設定.
(() => {
  const types = [['none', '無'], ['category', '分類'], ['product', '商品'], ['event', '活動頁'], ['page', '網站內頁'], ['custom', '自訂網址']];
  const pages = [['index.html', '首頁'], ['shop.html', '線上商店'], ['custom.html', '客製專區'], ['contact.html', '聯絡我們'], ['reserve.html', '預約訂購'], ['cart.html', '購物車'], ['orders.html', '我的訂單']];
  const originalArt = 'assets/v2/03-homepage/home-hero.webp';
  NTC.mountHomeSlidesSettings = (host, { settings, upload, markDirty, publicCatalog }) => {
    const esc = NTC.esc, asset = NTC.asset;
    const draft = { version: 2, slides: NTCEventOffer.migrateHome(settings, NTCEventTheme.today()).slides.map(s => ({ ...s })) };
    const opened = new Set();
    let changed = false, uploading = false, products = null, loadingProducts = false;
    const day = NTCEventTheme.today();
    const events = settings.events || [];
    const event = events.find(e => e.enabled && e.start && e.end && e.start <= day && day <= e.end);
    const eventOf = b => events.find(e => e.id === b.eventId);
    let catalog;
    const image = (url, alt = '') => url ? '<img alt="' + esc(alt) + '" src="' + esc(asset(url)) + '">' : '';
    const displays = [['auto', '自動（依圖片比例）'], ['full', '整張圖片'], ['poster', '海報＋文字']];
    function paintArt(el, b) {
      const ev = b.type === 'event' && eventOf(b);
      if (!ev) {
        el.innerHTML = image(b.image) || '<span>活動</span>';
        return;
      }
      const activeCatalog = catalog?.settings.event?.id === ev.id ? catalog : null;
      const hero = NTCEventTheme.homeHero(ev, activeCatalog?.settings || settings, activeCatalog?.products || []);
      const card = NTCHomeCarousel.eventCard(hero, true, b, true);
      card.classList.add('event-swatch');
      card.dataset.event = hero.theme;
      el.replaceChildren(card);
    }
    function paintRowArt(row, b) {
      row.querySelectorAll('.hs-thumb, .hs-slide-preview').forEach(el => paintArt(el, b));
    }
    host.innerHTML = `
      <p class="note home-slide-note">自由編排首頁圖片，最多 10 張。建議 946 × 307 橫圖（JPG、PNG、WebP，2 MB 以下）。</p>
      <div class="hs-preview-label"><b>今日播放順序</b><span class="note">台灣時間</span></div>
      <ol class="hs-preview" aria-label="今天的播放順序"></ol>
      <div class="hs-rows"></div>
      <button type="button" class="btn ghost small hs-add" aria-expanded="false">＋ 新增</button>
      <div class="hs-add-options" hidden>
        <label class="btn ghost small" tabindex="0" role="button">上傳圖片<input type="file" accept="image/jpeg,image/png,image/webp" data-add-image hidden></label>
        <button type="button" class="btn ghost small" data-add-event ${events.length ? '' : 'disabled'}>活動</button>
        <div class="hs-event-picker" hidden><label class="field"><span>選擇活動</span><select data-new-event><option value="">請選擇</option>${events.map(e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><button type="button" class="btn small" data-confirm-event>新增活動</button></div>
      </div>
      <p class="note">所有變更儲存後生效。活動圖片僅在活動期間播放；日期可留空，起訖含當天。若沒有播放中的圖片，會顯示原本首頁圖片。</p>`;
    const rows = host.querySelector('.hs-rows'), preview = host.querySelector('.hs-preview');
    const add = host.querySelector('.hs-add');
    function dirty() { changed = true; markDirty(true); }
    function status(b) {
      if (!b.enabled) return '已隱藏';
      if (b.start && b.start > day) return '尚未開始';
      if (b.end && b.end < day) return '已結束';
      if (b.type === 'event' && b.eventId !== event?.id) return '活動未進行';
      return '顯示中';
    }
    function paintPreview() {
      const live = draft.slides.filter(b => status(b) === '顯示中').map(b => ({ row: b, label: label(b, draft.slides.indexOf(b)) }));
      const fallback = settings.site?.['home.hero'];
      if (!live.length) live.push({ row: { image: (typeof fallback === 'string' ? fallback : fallback?.v) || originalArt }, label: '預設圖片（不列入輪播）' });
      preview.innerHTML = live.map((x, i) => `<li><div class="hs-preview-art"></div><small>${i + 1}. ${esc(x.label)}</small></li>`).join('');
      live.forEach((x, i) => paintArt(preview.children[i].firstElementChild, x.row));
      const summary = host.closest('.acc')?.querySelector('.acc-h small');
      if (summary) summary.textContent = `${draft.slides.length} 張圖片`;
    }
    function choices(type) {
      if (type === 'category') return NTC.shopTiles(settings, products || []).filter(t => !t.hidden).map(t => [t.href, NTC.tileLabel(t)]);
      if (type === 'product') {
        const visible = new Set(NTC.shopTiles(settings, products || []).filter(NTC.tileShown).map(t => t.key));
        const shown = p => p.category === 'cookie'
          ? settings.cookie?.series?.find(s => s.id === p.series)?.groups?.some(g => visible.has('g-' + g))
          : visible.has(p.category) || visible.has('c-' + p.category);
        return (products || []).filter(p => p.active && p.category !== 'topup' && shown(p))
          .map(p => ['shop.html?product=' + encodeURIComponent(p.id), p.name]);
      }
      if (type === 'page') return pages;
      if (type === 'event') return events.map(e => [NTCEventOffer.eventLink(e.id), e.name + (e.id === event?.id ? '（進行中）' : '')]);
      return [];
    }
    function targetHTML(b) {
      if (b.linkType === 'none') return '';
      if (b.linkType === 'custom') return `<label class="field"><span>自訂網址（本站或 LIFF）</span><input data-field="link" maxlength="600" placeholder="例如：category.html?c=xmas" value="${esc(b.link || '')}"></label>`;
      const list = choices(b.linkType);
      const extra = b.link && !list.some(([link]) => link === b.link) ? [[b.link, '已選的連結（' + b.link + '）']] : [];
      const hint = b.linkType === 'product' && !products ? loadingProducts ? '商品載入中…' : '商品尚未載入' : '選擇連結';
      return `<label class="field"><span>連結到</span><select data-field="link"><option value="">${hint}</option>${[...extra, ...list].map(([link, label]) => `<option value="${esc(link)}"${link === b.link ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label>${b.linkType === 'product' && !products && !loadingProducts ? '<button type="button" class="btn ghost small" data-action="retry">重新載入商品</button>' : ''}${b.linkType === 'event' ? '<p class="note">活動進行時前往活動商品，其他日期前往線上商店。</p>' : ''}`;
    }
    function label(b, i) { return b.alt || eventOf(b)?.name || '橫幅 ' + (i + 1); }
    function paintRows() {
      rows.innerHTML = draft.slides.map((b, i) => `
        <details class="hs-row" data-id="${esc(b.id)}"${opened.has(b.id) ? ' open' : ''}>
          <summary><span class="hs-grip" aria-label="拖曳排序" title="拖曳排序">⠿</span><span class="hs-thumb" aria-hidden="true"></span><span class="hs-title"><b>${i + 1}. ${esc(label(b, i))}</b><small>${status(b)}</small></span><i class="chev"></i></summary>
          <div class="hs-fields">
            ${b.type === 'event' ? '<div class="hs-slide-preview" aria-label="橫幅預覽"></div>' : ''}
            <div class="hs-actions"><label class="btn ghost small" tabindex="0" role="button">${b.type === 'event' && !b.image ? '上傳專用圖片' : '更換圖片'}<input type="file" accept="image/jpeg,image/png,image/webp" data-replace hidden></label>
              ${b.type === 'event' && b.image ? '<button type="button" class="btn ghost small" data-action="auto-image">使用活動圖片</button>' : ''}
              <button type="button" class="btn ghost small" data-action="up" aria-label="向上移動${esc(label(b, i))}" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn ghost small" data-action="down" aria-label="向下移動${esc(label(b, i))}" ${i === draft.slides.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="btn ghost small hs-delete" data-action="delete">刪除</button>
            </div>
            ${b.type === 'event' ? `<label class="field"><span>顯示方式</span><select data-field="display">${displays.map(([value, name]) => `<option value="${value}"${(b.display || 'auto') === value ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
            <p class="note hs-display-note">自動：專用圖片或寬高比 2:1 以上的活動海報會填滿橫幅；其他海報會搭配活動文字。建議使用約 3:1 的橫圖，避免裁切。</p>
            <label class="field"><span>綁定活動</span><select data-field="eventId">${events.map(e => `<option value="${esc(e.id)}"${e.id === b.eventId ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>` : ''}
            <label class="tg hs-toggle"><span>顯示這張橫幅</span><span class="sp"></span><input type="checkbox" data-field="enabled" ${b.enabled ? 'checked' : ''}></label>
            <label class="field"><span>圖片說明（選填，方便辨識與無障礙閱讀）</span><input data-field="alt" maxlength="100" value="${esc(b.alt || '')}" placeholder="例如：夏日禮盒"></label>
            <label class="field"><span>點擊後前往</span><select data-field="linkType">${types.map(([type, name]) => `<option value="${type}"${(b.linkType || 'none') === type ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
            <div class="hs-target">${targetHTML(b)}</div>
            <div class="grid2 hs-dates"><label class="field"><span>開始日期（選填）</span><input type="date" data-field="start" value="${esc(b.start || '')}"></label><label class="field"><span>結束日期（選填）</span><input type="date" data-field="end" value="${esc(b.end || '')}"></label></div>
          </div>
        </details>`).join('');
      rows.querySelectorAll('details').forEach((detail, i) => {
        paintRowArt(detail, draft.slides[i]);
        detail.addEventListener('toggle', () => {
          if (detail.open) opened.add(detail.dataset.id); else opened.delete(detail.dataset.id);
        });
      });
      add.disabled = draft.slides.length >= 10;
      if (add.disabled) { host.querySelector('.hs-add-options').hidden = true; add.setAttribute('aria-expanded', 'false'); }
      paintPreview();
    }
    async function loadProducts() {
      if (loadingProducts || products) return;
      loadingProducts = true;
      try { products = (await NTC.api('/admin/products')).products; }
      catch { /* retry in the product selector */ }
      finally {
        loadingProducts = false;
        if (!host.isConnected) return;
        rows.querySelectorAll('.hs-row').forEach(el => {
          const banner = draft.slides.find(b => b.id === el.dataset.id);
          if (banner?.linkType === 'product') el.querySelector('.hs-target').innerHTML = targetHTML(banner);
        });
      }
    }
    async function uploadFile(file, banner) {
      if (!file || uploading || (!banner && draft.slides.length >= 10)) return;
      uploading = true; NTC.loading(true, '上傳原圖…');
      try {
        const url = await upload(file);
        if (!host.isConnected) return;
        if (banner) banner.image = url;
        else {
          banner = newRow({ image: url });
          draft.slides.push(banner);
        }
        closeAdd(); opened.add(banner.id); dirty(); paintRows();
        NTC.toast('圖片已加入，儲存設定後生效');
      } catch (error) { NTC.toast(error.message || '圖片上傳失敗'); }
      finally { uploading = false; NTC.loading(false); }
    }
    host.addEventListener('keydown', e => {
      const button = e.target.closest('label[role="button"]');
      if (button && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault(); button.querySelector('input[type="file"]').click();
      }
    });
    const options = host.querySelector('.hs-add-options'), picker = host.querySelector('.hs-event-picker');
    const newRow = fields => ({ id: 'h-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9), type: 'image', image: '', alt: '', link: '', linkType: 'none', enabled: true, start: '', end: '', ...fields });
    function closeAdd() { options.hidden = true; picker.hidden = true; add.setAttribute('aria-expanded', 'false'); }
    add.onclick = () => { if (!options.hidden) closeAdd(); else { options.hidden = false; add.setAttribute('aria-expanded', 'true'); } };
    host.querySelector('[data-add-image]').onchange = e => { const file = e.target.files[0]; e.target.value = ''; uploadFile(file); };
    host.querySelector('[data-add-event]').onclick = () => { picker.hidden = false; };
    host.querySelector('[data-confirm-event]').onclick = () => {
      const eventId = host.querySelector('[data-new-event]').value;
      if (!eventId || draft.slides.length >= 10) return NTC.toast('請選擇活動');
      const row = newRow({ type: 'event', eventId, linkType: 'event', link: NTCEventOffer.eventLink(eventId) });
      draft.slides.push(row); opened.add(row.id); closeAdd(); dirty(); paintRows();
    };
    function fieldChanged(e) {
      const input = e.target, row = input.closest('.hs-row');
      if (!row || !input.dataset.field) return;
      const b = draft.slides.find(b => b.id === row.dataset.id), key = input.dataset.field;
      const oldEvent = b.eventId;
      b[key] = input.type === 'checkbox' ? input.checked : input.value;
      if (key === 'eventId') {
        if (b.linkType === 'event' && b.link === NTCEventOffer.eventLink(oldEvent)) b.link = NTCEventOffer.eventLink(b.eventId);
        dirty(); paintRows(); return;
      }
      if (key === 'linkType') {
        b.link = b.linkType === 'event' && b.eventId ? NTCEventOffer.eventLink(b.eventId) : '';
        if (b.linkType === 'product') loadProducts();
        row.querySelector('.hs-target').innerHTML = targetHTML(b);
      }
      row.querySelector('.hs-title b').textContent = (draft.slides.indexOf(b) + 1) + '. ' + label(b, draft.slides.indexOf(b));
      row.querySelector('.hs-title small').textContent = status(b);
      if (key === 'display') paintRowArt(row, b);
      dirty(); paintPreview();
    }
    rows.addEventListener('input', e => { if (e.target.matches('input:not([type=file]):not([type=checkbox])')) fieldChanged(e); });
    rows.addEventListener('change', e => {
      if (e.target.matches('[data-replace]')) {
        const file = e.target.files[0]; e.target.value = ''; uploadFile(file, draft.slides.find(b => b.id === e.target.closest('.hs-row').dataset.id));
      } else fieldChanged(e);
    });
    rows.addEventListener('click', e => {
      const btn = e.target.closest('[data-action]'); if (!btn) return;
      const i = draft.slides.findIndex(b => b.id === btn.closest('.hs-row').dataset.id);
      if (btn.dataset.action === 'retry') { loadProducts(); return; }
      if (btn.dataset.action === 'auto-image') { draft.slides[i].image = ''; dirty(); paintRows(); return; }
      if (btn.dataset.action === 'delete') {
        if (!confirm('確定刪除這張首頁橫幅？儲存設定後生效。')) return;
        opened.delete(draft.slides[i].id); draft.slides.splice(i, 1);
      } else {
        const next = i + (btn.dataset.action === 'up' ? -1 : 1);
        if (next < 0 || next >= draft.slides.length) return;
        [draft.slides[i], draft.slides[next]] = [draft.slides[next], draft.slides[i]];
      }
      dirty(); paintRows();
    });
    // A dedicated grip keeps taps/vertical scrolling on the rest of the row natural.
    let drag;
    rows.addEventListener('pointerdown', e => {
      const grip = e.target.closest('.hs-grip');
      if (!grip || e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const row = grip.closest('.hs-row');
      drag = { id: row.dataset.id, target: row.dataset.id, grip, pointerId: e.pointerId };
      row.classList.add('hs-dragging');
    });
    rows.addEventListener('pointermove', e => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.hs-row');
      rows.querySelectorAll('.hs-drop').forEach(el => el.classList.remove('hs-drop'));
      if (target && rows.contains(target)) { drag.target = target.dataset.id; target.classList.add('hs-drop'); }
      if (e.clientY < 55) window.scrollBy(0, -18);
      if (e.clientY > innerHeight - 65) window.scrollBy(0, 18);
    });
    const endDrag = e => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const { id, target } = drag; drag = null;
      rows.querySelectorAll('.hs-drop, .hs-dragging').forEach(el => el.classList.remove('hs-drop', 'hs-dragging'));
      if (e.type !== 'pointerup' || id === target) return;
      const from = draft.slides.findIndex(b => b.id === id), to = draft.slides.findIndex(b => b.id === target);
      const [row] = draft.slides.splice(from, 1); draft.slides.splice(to, 0, row);
      dirty(); paintRows();
    };
    rows.addEventListener('pointerup', endDrag);
    rows.addEventListener('pointercancel', endDrag);
    rows.addEventListener('click', e => { if (e.target.closest('.hs-grip')) e.preventDefault(); });
    paintRows();
    publicCatalog?.then(c => {
      catalog = c;
      if (!host.isConnected) return;
      rows.querySelectorAll('.hs-row').forEach((row, i) => paintRowArt(row, draft.slides[i]));
      paintPreview();
    }).catch(() => { /* Arrangement and uploads still work without live offer prices. */ });
    if (draft.slides.some(b => b.linkType === 'product')) loadProducts();
    return {
      value() {
        if (uploading) throw Error('請等圖片上傳完成');
        if (!changed) return undefined;
        for (const [i, b] of draft.slides.entries()) {
          if (b.type === 'event' && !eventOf(b)) throw Error(`第 ${i + 1} 張橫幅：請選擇活動`);
          if (b.start && b.end && b.start > b.end) throw Error(`第 ${i + 1} 張橫幅：結束日期不能早於開始日期`);
          if (b.linkType !== 'none' && !b.link.trim()) throw Error(`第 ${i + 1} 張橫幅：請選擇或填寫連結`);
          b.link = b.link.trim();
        }
        return draft;
      },
    };
  };
})();
