/* 11-30：搜尋所有商品（線上商店頁的搜尋框、首頁右上角的放大鏡共用）。
   只搜客人看得到的：上架的商品、店家沒有隱藏的分類格子。
   造型餅乾像蝦皮一樣：一個系列＝一筆結果（價格區間、幾款）；系列裡任何一片符合，也只出現那個系列，並寫出是哪幾片。 */
(function () {
  const norm = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');

  // c = NTC.catalog() 的結果；shown = NTC.shopTiles(...).filter(NTC.tileShown)
  function index(c, shown) {
    const keys = new Set(shown.map((t) => t.key)); const S = c.settings; const P = c.products.filter((p) => p.active);
    const series = (S.cookie && S.cookie.series || []).filter((s) => (s.groups || []).some((g) => keys.has(`g-${g}`)));
    const cats = new Map((S.categories || []).map((x) => [x.id, x]));
    const gName = new Map(((S.cookie && S.cookie.groups) || []).map((g) => [g.id, g.name]));
    const sKw = (s) => [(s.groups || []).map((g) => gName.get(g) || '').join(' '), s.keywords || '', (s.lines || []).join(' '), s.desc || ''].join(' '); // 分類名（卡通・收涎…）、店主的關鍵字、小字、描述
    const rows = [];
    for (const s of series) {
      const ps = P.filter((p) => p.category === 'cookie' && p.series === s.id); if (!ps.length) continue;
      const originals = ps.some(p => p.listPrice != null) ? ps.map(p => p.listPrice ?? p.price) : [];
      const prices = ps.map((p) => +p.price || 0).filter(Boolean);
      rows.push({ name: s.name, sub: `造型餅乾・${ps.length} 款`, photo: (s.photos && s.photos[0]) || s.photo || (ps.find((p) => p.photo) || {}).photo,
        oldLo: originals.length ? Math.min(...originals) : null, oldHi: originals.length ? Math.max(...originals) : null,
        href: `cookies.html?s=${encodeURIComponent(s.id)}`, kw: sKw(s), lo: prices.length ? Math.min(...prices) : 0, hi: prices.length ? Math.max(...prices) : 0,
        soldOut: ps.every((p) => p.soldOut), pieces: ps.map((p) => ({ name: p.name, h: norm(`${p.name} ${p.keywords || ''} ${p.desc || ''}`) })) });
    }
    for (const p of P) {
      let sub = ''; let href = '';
      if (p.category === 'cookie') continue; // 在上面的系列裡
      else if (p.category === 'canele') { if (!keys.has('canele')) continue; sub = '可麗露・單一口味禮盒'; href = 'canele.html'; }
      else if (p.category === 'meringue') { if (!keys.has('meringue')) continue; const bag = p.unit === '包'; sub = `馬林糖一口酥・${bag ? '大包裝' : '小罐'}`; href = bag ? 'meringue-bags.html' : 'meringue.html'; }
      else if (p.category === 'topup') { if (!keys.has('custom') || p.id !== 'custom-topup') continue; sub = '客製專區・一元專區・補差額'; href = 'custom.html#topup'; }
      else { const k = cats.get(p.category); if (!k || !keys.has(`c-${k.id}`)) continue; sub = k.name; href = `category.html?c=${encodeURIComponent(k.id)}`; }
      rows.push({ name: p.name, sub, photo: p.photo || p.card, lo: p.price, hi: p.price, oldLo: p.listPrice, oldHi: p.listPrice, soldOut: p.soldOut, href, kw: `${p.keywords || ''} ${p.desc || ''}` });
    }
    rows.forEach((r) => { r.n = norm(r.name); r.h = norm(`${r.name} ${r.sub} ${r.kw || ''}`); });
    return rows;
  }

  function find(rows, q) {
    const terms = String(q || '').trim().split(/\s+/).map(norm).filter(Boolean); if (!terms.length) return [];
    const hits = [];
    for (const r of rows) {
      if (terms.every((t) => r.h.includes(t))) { hits.push({ r, got: [], score: r.n.startsWith(terms[0]) ? 0 : r.n.includes(terms[0]) ? 1 : 3 }); continue; }
      if (r.pieces) { const got = r.pieces.filter((p) => terms.every((t) => p.h.includes(t) || r.h.includes(t))); if (got.length) hits.push({ r, got, score: 2 }); }
    }
    return hits.sort((a, b) => a.score - b.score || b.got.length - a.got.length);
  }

  // 結果的 HTML（樣式在 css/storefront.css 的 .store-results）
  // 行銷：客人停下來 1.5 秒沒再打字，才記這個搜尋字和找到幾個（打字過程中的字不算）
  let logTimer = 0;
  const logSoon = (q, n) => { clearTimeout(logTimer); logTimer = setTimeout(() => { if (NTC.track && String(q).trim()) NTC.track('search', { q: String(q).trim().slice(0, 30), n }); }, 1500); };
  function html(hits, q, emptyHint) {
    const e = NTC.esc; logSoon(q, hits.length);
    if (!hits.length) return `<p class="sr-empty">找不到「${e(q)}」<br>${e(emptyHint || '換個字試試')}</p>`;
    const MAX = 60;
    const range = (lo, hi) => lo === hi ? NTC.money(lo) : `${NTC.money(lo)} – ${NTC.money(hi)}`;
    const price = r => {
      if (!r.lo) return '';
      if (r.lo === r.hi && r.oldLo === r.oldHi) return NTC.priceHtml(r.lo, r.oldLo);
      const original = r.oldLo == null ? '' : `<del class="list-price"><span class="sr-only">原價</span>${range(r.oldLo, r.oldHi)}</del>`;
      return original + range(r.lo, r.hi);
    };
    return `<p class="sr-count" role="status">找到 ${hits.length} 個商品</p><ul>${hits.slice(0, MAX).map(({ r, got }) => `<li><a href="${e(r.href)}">${r.photo ? `<img src="${e(NTC.asset(r.photo))}" alt="" loading="lazy">` : '<span class="sr-ph"></span>'}<span class="sr-t"><b>${e(r.name)}</b><small>${e(r.sub)}${r.soldOut ? '・<span class="sr-so">售完</span>' : ''}</small>${got.length ? `<small class="sr-got">有：${e(got.slice(0, 4).map((p) => p.name).join('、'))}${got.length > 4 ? ` 等 ${got.length} 款` : ''}</small>` : ''}${price(r) ? `<span class="sr-pr">${price(r)}</span>` : ''}</span></a></li>`).join('')}</ul>${hits.length > MAX ? `<p class="sr-more">先列出前 ${MAX} 個，多打幾個字可以找得更準</p>` : ''}`;
  }

  window.NTC.search = { index, find, html };
})();
