// 後台 → 設定 → 網站 Logo：店主自己換全站的 logo（存在 site['brand.logo']，各頁的 .nt-logo 會跟著換）
(() => {
  const KEY = 'brand.logo';
  const ORIGINAL = document.querySelector('.brand .nt-logo').getAttribute('src');
  const urlOf = (settings) => (settings && settings.site && settings.site[KEY] && settings.site[KEY].v) || '';
  // the admin page's own header logo
  NTC.paintLogo = (settings) => {
    const img = document.querySelector('.brand .nt-logo'); const want = urlOf(settings) ? NTC.asset(urlOf(settings)) : ORIGINAL;
    if (img.getAttribute('src') !== want) img.src = want;
  };
  const load = (file) => new Promise((ok, ko) => {
    const i = new Image(); const u = URL.createObjectURL(file);
    i.onload = () => { URL.revokeObjectURL(u); ok(i); };
    i.onerror = () => { URL.revokeObjectURL(u); ko(new Error('這張圖讀不到，請換一張 JPG、PNG 或 WebP')); };
    i.src = u;
  });
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  // 四個角都是白的、不透明的＝白底的圖
  const whitePaper = (d, w, h) => [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]].every(([x, y]) => {
    const k = (Math.max(0, y) * w + Math.max(0, x)) * 4; return d[k + 3] > 250 && Math.min(d[k], d[k + 1], d[k + 2]) > 238;
  });
  // file → { dataUrl, white }：去白底（white 圖且 clear）、裁掉四周空白、縮到 900 寬，存成透明 PNG
  async function prepare(file, clear) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('請選 JPG、PNG 或 WebP 格式');
    if (file.size > 10000000) throw new Error('圖片太大，請選 10 MB 以下的');
    const img = await load(file);
    const s = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvas(img.naturalWidth * s, img.naturalHeight * s); const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, c.width, c.height);
    const data = x.getImageData(0, 0, c.width, c.height); const d = data.data;
    const white = whitePaper(d, c.width, c.height);
    let l = c.width, t = c.height, r = -1, b = -1;
    for (let k = 0; k < d.length; k += 4) {
      if (white && clear) {
        const a = Math.max(0, Math.min(1, (243 - Math.min(d[k], d[k + 1], d[k + 2])) / 120)); // 白紙→透明，顏色越深越不透明
        if (a > 0) for (let j = 0; j < 3; j++) d[k + j] = Math.max(0, Math.min(255, (d[k + j] - (1 - a) * 255) / a));
        d[k + 3] = Math.round(a * d[k + 3]); // 圖裡本來就透明的地方維持透明
      }
      const seen = white && !clear ? Math.min(d[k], d[k + 1], d[k + 2]) < 238 : d[k + 3] > 24;
      if (seen) { const p = k / 4; const px = p % c.width; const py = (p - px) / c.width; if (px < l) l = px; if (px > r) r = px; if (py < t) t = py; if (py > b) b = py; }
    }
    if (r < 0) throw new Error('這張圖是空白的，請換一張');
    x.putImageData(data, 0, 0);
    const pad = 4; l = Math.max(0, l - pad); t = Math.max(0, t - pad); r = Math.min(c.width - 1, r + pad); b = Math.min(c.height - 1, b + pad);
    const w = r - l + 1, h = b - t + 1;
    for (const max of [900, 720, 560, 420, 300]) {
      const z = Math.min(1, max / w, max / h); const o = canvas(w * z, h * z); const y = o.getContext('2d');
      y.imageSmoothingQuality = 'high'; y.drawImage(c, l, t, w, h, 0, 0, o.width, o.height);
      const dataUrl = o.toDataURL('image/png'); if (dataUrl.length < 370000) return { dataUrl, white };
    }
    throw new Error('圖片太複雜，請換一張簡單一點的');
  }

  NTC.mountLogoSettings = (host, { settings, saved }) => {
    let file = null; let pending = ''; let busy = false;
    const draw = () => {
      const own = urlOf(settings);
      host.innerHTML = `
        <p class="note" style="margin:0 0 10px">換了之後，線上商店、分類、預約、聯絡我們、馬林糖和後台最上面的 Logo 會一起換。建議用橫的圖（大約 2.5：1），JPG、PNG、WebP 都可以。</p>
        <div class="lg-pv"><img alt="Logo 預覽" src="${NTC.esc(own ? NTC.asset(own) : ORIGINAL)}"></div>
        <p class="note lg-wait" hidden>新的 Logo 還沒存：上面是客人會看到的樣子，確定 OK 再按「確定更新」。</p>
        <label class="tg lg-clear" hidden><b>自動去掉白底</b><span class="sp"></span><input type="checkbox" checked></label>
        <div class="lg-acts"><button type="button" class="btn small lg-ok" hidden>確定更新</button>
          <label class="btn small lg-pick"><span>換 Logo</span><input type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
          <button type="button" class="btn ghost small lg-undo" hidden>不要這張</button>
          ${own ? '<button type="button" class="btn ghost small lg-back">用回原本的 Logo</button>' : ''}</div>`;
      const q = (s) => host.querySelector(s); const pv = q('.lg-pv img'); const box = q('.lg-clear input');
      const work = async (text, fn) => { if (busy) return; busy = true; NTC.loading(true, text);
        try { await fn(); } catch (e) { NTC.toast(e.message || '沒有成功，請再試一次', 3500); } finally { busy = false; NTC.loading(false); } };
      const show = async () => {
        const got = await prepare(file, box.checked); pending = got.dataUrl; pv.src = pending;
        q('.lg-clear').hidden = !got.white; q('.lg-wait').hidden = q('.lg-ok').hidden = q('.lg-undo').hidden = false;
        q('.lg-pick').classList.add('ghost'); q('.lg-pick span').textContent = '再換一張'; const bk = q('.lg-back'); if (bk) bk.hidden = true;
      };
      const put = async (value, msg) => {
        const next = (await NTC.api('/admin/site/' + KEY, { method: 'PUT', body: { t: 'img', value, l: '網站 Logo', p: '全站' } })).settings;
        settings = next; saved(next); NTC.paintLogo(next); file = null; pending = ''; draw(); NTC.toast(msg, 3000);
      };
      q('.lg-pick input').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        work('處理圖片…', async () => { const was = file; file = f; try { await show(); } catch (err) { file = was; throw err; } }); };
      box.onchange = () => { if (file) work('處理圖片…', async () => { try { await show(); } catch (e) { box.checked = !box.checked; throw e; } }); };
      q('.lg-undo').onclick = () => { file = null; pending = ''; draw(); };
      q('.lg-ok').onclick = () => work('儲存中…', async () => { if (!pending) return;
        const { url } = await NTC.api('/admin/images', { method: 'POST', body: { dataUrl: pending } }); await put(url, 'Logo 換好了，客人現在就看得到'); });
      if (q('.lg-back')) q('.lg-back').onclick = () => { if (confirm('要用回原本的 Logo 嗎？')) work('儲存中…', () => put('', '用回原本的 Logo 了')); };
    };
    draw();
    return { pending: () => !!pending };
  };
})();
