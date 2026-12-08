// Settings draft: uploads keep the original bytes, publication happens only on 儲存設定.
(() => {
  const types = [['none', '不連結'], ['category', '商品分類'], ['product', '指定商品'], ['event', '節慶活動'], ['custom', '站內網址']];
  const originalArt = 'assets/v2/03-homepage/home-hero.webp';
  const isShown = (banner, day) => banner.enabled && (!banner.start || banner.start <= day) && (!banner.end || banner.end >= day);
  NTC.mountHomeSlidesSettings = (host, { settings, upload, markDirty }) => {
    const esc = NTC.esc, asset = NTC.asset;
    const initial = settings.homeSlides || { showOriginal: true, slides: [] };
    const draft = { showOriginal: initial.showOriginal !== false, slides: (initial.slides || []).map(s => ({ ...s, linkType: s.linkType || (s.link ? 'custom' : 'none') })) };
    const opened = new Set();
    let changed = false, uploading = false, products = null, loadingProducts = false;
    const day = NTCEventTheme.today();
    const events = settings.events || [];
    const event = events.find(e => e.enabled && e.start && e.end && e.start <= day && day <= e.end);
    const image = (url, alt = '') => url ? '<img alt="' + esc(alt) + '" src="' + esc(asset(url)) + '">' : '';
    host.innerHTML = `
      <p class="note home-slide-note">活動優先，接著照你的順序播放自訂橫幅，最後是原本的首頁圖片。建議使用 946 × 307 的橫圖，JPG、PNG 或 WebP，原圖 2 MB 以下。</p>
      <div class="hs-preview-label"><b>今日輪播預覽</b><span class="note">台灣時間</span></div>
      <ol class="hs-preview" aria-label="今天的播放順序"></ol>
      <div class="hs-rows"></div>
      <label class="btn ghost small hs-add" tabindex="0" role="button">＋ 新增橫幅<input type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
      <label class="tg hs-original"><span>顯示原本的首頁圖片</span><span class="sp"></span><input type="checkbox" class="hs-original-toggle" ${draft.showOriginal ? 'checked' : ''}></label>
      <p class="note">所有變更在「儲存設定」後生效。日期可留空，起訖皆包含當天。全部隱藏時保留簡潔的品牌名稱。</p>`;
    const rows = host.querySelector('.hs-rows'), preview = host.querySelector('.hs-preview');
    const add = host.querySelector('.hs-add');
    function dirty() { changed = true; markDirty(true); }
    function status(b) {
      if (!b.enabled) return '已隱藏';
      if (b.start && b.start > day) return '尚未開始';
      if (b.end && b.end < day) return '已結束';
      return '顯示中';
    }
    function paintPreview() {
      const live = [];
      if (event) {
        const spots = NTCEventTheme.designOf(event).posterSpots;
        const poster = spots.includes('home') ? event.design?.posters?.[0]?.image || event.poster : '';
        live.push({ image: poster || Object.values(event.banners || {})[0], label: event.name, kind: '活動' });
      }
      for (const x of draft.slides.filter(b => isShown(b, day))) live.push({ image: x.image, label: x.alt || '自訂橫幅', kind: '自訂' });
      if (draft.showOriginal) live.push({ image: settings.site?.['home.hero']?.v || (typeof settings.site?.['home.hero'] === 'string' ? settings.site['home.hero'] : originalArt), label: '原本圖片', kind: '原本' });
      preview.innerHTML = live.map((x, i) => `<li><div class="hs-preview-art">${image(x.image) || '<span>活動</span>'}</div><small>${i + 1}. ${esc(x.label)}</small></li>`).join('') || '<li class="note hs-empty">今天沒有顯示中的圖片</li>';
      const summary = host.closest('.acc')?.querySelector('.acc-h small');
      if (summary) summary.textContent = `${draft.slides.length} 張自訂・原本圖片${draft.showOriginal ? '顯示' : '隱藏'}`;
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
      if (type === 'event') return events.map(e => ['shop.html?event=' + encodeURIComponent(e.id), e.name + (e.id === event?.id ? '（進行中）' : '')]);
      return [];
    }
    function targetHTML(b) {
      if (b.linkType === 'none') return '';
      if (b.linkType === 'custom') return `<label class="field"><span>站內網址</span><input data-field="link" maxlength="600" placeholder="例如：category.html?c=xmas" value="${esc(b.link || '')}"></label>`;
      const list = choices(b.linkType);
      const extra = b.link && !list.some(([link]) => link === b.link) ? [[b.link, '已選的連結（' + b.link + '）']] : [];
      const hint = b.linkType === 'product' && !products ? loadingProducts ? '商品載入中…' : '商品尚未載入' : '選擇連結';
      return `<label class="field"><span>連結到</span><select data-field="link"><option value="">${hint}</option>${[...extra, ...list].map(([link, label]) => `<option value="${esc(link)}"${link === b.link ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label>${b.linkType === 'product' && !products && !loadingProducts ? '<button type="button" class="btn ghost small" data-action="retry">重新載入商品</button>' : ''}${b.linkType === 'event' ? '<p class="note">活動進行時前往活動商品，其他日期前往線上商店。</p>' : ''}`;
    }
    function label(b, i) { return b.alt || '橫幅 ' + (i + 1); }
    function paintRows() {
      rows.innerHTML = draft.slides.map((b, i) => `
        <details class="hs-row" data-id="${esc(b.id)}"${opened.has(b.id) ? ' open' : ''}>
          <summary><span class="hs-thumb">${image(b.image)}</span><span class="hs-title"><b>${i + 1}. ${esc(label(b, i))}</b><small>${status(b)}</small></span><i class="chev"></i></summary>
          <div class="hs-fields">
            <div class="hs-actions"><label class="btn ghost small" tabindex="0" role="button">更換圖片<input type="file" accept="image/jpeg,image/png,image/webp" data-replace hidden></label>
              <button type="button" class="btn ghost small" data-action="up" aria-label="向上移動${esc(label(b, i))}" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn ghost small" data-action="down" aria-label="向下移動${esc(label(b, i))}" ${i === draft.slides.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="btn ghost small hs-delete" data-action="delete">刪除</button>
            </div>
            <label class="tg hs-toggle"><span>顯示這張橫幅</span><span class="sp"></span><input type="checkbox" data-field="enabled" ${b.enabled ? 'checked' : ''}></label>
            <label class="field"><span>圖片說明（選填，方便辨識與無障礙閱讀）</span><input data-field="alt" maxlength="100" value="${esc(b.alt || '')}" placeholder="例如：夏日禮盒"></label>
            <label class="field"><span>點擊後前往</span><select data-field="linkType">${types.map(([type, name]) => `<option value="${type}"${(b.linkType || 'none') === type ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
            <div class="hs-target">${targetHTML(b)}</div>
            <div class="grid2 hs-dates"><label class="field"><span>開始日期（選填）</span><input type="date" data-field="start" value="${esc(b.start || '')}"></label><label class="field"><span>結束日期（選填）</span><input type="date" data-field="end" value="${esc(b.end || '')}"></label></div>
          </div>
        </details>`).join('');
      rows.querySelectorAll('details').forEach(detail => detail.addEventListener('toggle', () => {
        if (detail.open) opened.add(detail.dataset.id); else opened.delete(detail.dataset.id);
      }));
      add.hidden = draft.slides.length >= 8;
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
      if (!file || uploading || (!banner && draft.slides.length >= 8)) return;
      uploading = true; NTC.loading(true, '上傳原圖…');
      try {
        const url = await upload(file);
        if (!host.isConnected) return;
        if (banner) banner.image = url;
        else {
          banner = { id: 'h-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9), image: url, alt: '', link: '', linkType: 'none', enabled: true, start: '', end: '' };
          draft.slides.push(banner);
        }
        opened.add(banner.id); dirty(); paintRows();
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
    add.querySelector('input').addEventListener('change', e => { const file = e.target.files[0]; e.target.value = ''; uploadFile(file); });
    host.querySelector('.hs-original-toggle').onchange = e => { draft.showOriginal = e.target.checked; dirty(); paintPreview(); };
    function fieldChanged(e) {
      const input = e.target, row = input.closest('.hs-row');
      if (!row || !input.dataset.field) return;
      const b = draft.slides.find(b => b.id === row.dataset.id), key = input.dataset.field;
      b[key] = input.type === 'checkbox' ? input.checked : input.value;
      if (key === 'linkType') {
        b.link = '';
        if (b.linkType === 'product') loadProducts();
        row.querySelector('.hs-target').innerHTML = targetHTML(b);
      }
      row.querySelector('.hs-title b').textContent = (draft.slides.indexOf(b) + 1) + '. ' + label(b, draft.slides.indexOf(b));
      row.querySelector('.hs-title small').textContent = status(b);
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
    paintRows();
    if (draft.slides.some(b => b.linkType === 'product')) loadProducts();
    return {
      value() {
        if (uploading) throw Error('請等圖片上傳完成');
        if (!changed) return undefined;
        for (const [i, b] of draft.slides.entries()) {
          if (b.start && b.end && b.start > b.end) throw Error(`第 ${i + 1} 張橫幅：結束日期不能早於開始日期`);
          if (b.linkType !== 'none' && !b.link.trim()) throw Error(`第 ${i + 1} 張橫幅：請選擇或填寫連結`);
          b.link = b.link.trim();
        }
        return draft;
      },
    };
  };
})();
