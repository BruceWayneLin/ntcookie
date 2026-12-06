// 共用同一套節慶圖案、預設與版位，後台小樣與商店的選項一致。
(() => {
  const names = {
    'lunar-new-year': '春節', valentine: '情人節', 'white-day': '白色情人節',
    'mothers-day': '母親節', 'dragon-boat': '端午節', 'fathers-day': '父親節',
    'mid-autumn': '中秋節', halloween: '萬聖節', christmas: '聖誕節',
    'new-year': '跨年／新年', anniversary: '週年慶', sale: '特賣／自訂',
  };
  const motifs = {
    tree: '聖誕樹', snow: '雪花', lights: '燈串', garland: '冬青枝', bells: '鈴鐺', gifts: '禮物',
    hearts: '愛心', petals: '花瓣', candy: '糖果', carnation: '康乃馨', moustache: '鬍子', tie: '領帶',
    lanterns: '燈籠', firecrackers: '鞭炮', zongzi: '粽子', dragonboat: '龍舟', moon: '月亮',
    rabbit: '玉兔', pumpkins: '南瓜', bats: '蝙蝠', fireworks: '煙火', confetti: '彩紙',
    stars: '星星', balloons: '氣球', tags: '吊牌', ribbon: '蝴蝶結',
  };
  const defaults = {
    'lunar-new-year': ['lanterns', 'firecrackers', 'stars'], valentine: ['hearts', 'petals', 'ribbon'],
    'white-day': ['candy', 'ribbon', 'hearts'], 'mothers-day': ['carnation', 'petals', 'ribbon'],
    'dragon-boat': ['zongzi', 'dragonboat'], 'fathers-day': ['moustache', 'tie'],
    'mid-autumn': ['moon', 'rabbit', 'stars'], halloween: ['pumpkins', 'bats', 'stars'],
    christmas: ['tree', 'snow', 'lights', 'garland'], 'new-year': ['fireworks', 'stars', 'confetti'],
    anniversary: ['balloons', 'confetti', 'gifts'], sale: ['tags', 'ribbon'],
  };
  const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const storefront = !location.pathname.endsWith('/admin.html');
  const requested = new URLSearchParams(location.search).get('eventPreview');
  const previewTheme = Object.hasOwn(names, requested) ? requested : '';
  const pageLink = /^[a-z0-9-]+\.html(?:\?[a-z0-9=&_-]{0,80})?$/i;
  function designOf(ev) {
    const d = ev.design || {};
    const posters = (d.posters || []).filter(p => p?.image).slice(0, 6);
    if (!posters.length && ev.poster) posters.push({ image: ev.poster, title: '', link: '' });
    return {
      decorations: [...new Set(d.decorations ?? defaults[ev.theme] ?? defaults.sale)].filter(id => Object.hasOwn(motifs, id)).slice(0, 12),
      intensity: d.intensity === 'light' ? 'light' : 'normal',
      ribbon: d.ribbon !== false, ribbonText: d.ribbonText || '',
      posters: posters.map(p => ({ image: p.image, title: p.title || '', link: pageLink.test(p.link) ? p.link : '' })),
      posterSpots: [...(d.posterSpots ?? ['page', 'category'])],
      accent: /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : '',
    };
  }
  function icon(id) {
    return Object.hasOwn(motifs, id) ? '<svg aria-hidden="true" focusable="false" viewBox="0 0 64 64"><use href="assets/holiday-motifs.svg#' + id + '"></use></svg>' : '';
  }
  function artwork(ev, wideMoustache = false) {
    const d = designOf(ev);
    // Re-checking a decoration appends its id. Father's Day keeps its
    // signature illustration in the large slot regardless of checkbox order.
    const whiskers = d.decorations.indexOf('moustache');
    if (ev.theme === 'fathers-day' && whiskers > 0) {
      d.decorations.unshift(...d.decorations.splice(whiskers, 1));
    }
    const layer = document.createElement('div');
    layer.className = 'holiday-art';
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.intensity = d.intensity;
    layer.style.setProperty('--count', d.decorations.length);
    layer.innerHTML = d.decorations.map((id, i) => {
      const drawing = wideMoustache && id === 'moustache'
        ? '<svg viewBox="1 21 62 26" preserveAspectRatio="none" focusable="false"><use href="assets/holiday-motifs.svg#moustache" width="64" height="64"></use></svg>'
        : icon(id);
      return '<i class="holiday-motif" data-motif="' + id + '" style="--n:' + i + '">' + drawing + '</i>';
    }).join('');
    const falling = d.decorations.filter(id => ['snow', 'petals', 'confetti', 'stars'].includes(id));
    if (falling.length) {
      for (let i = 0; i < (d.intensity === 'light' ? 4 : 10); i++) {
        const fleck = document.createElement('i');
        fleck.className = 'holiday-fleck';
        fleck.style.setProperty('--n', i);
        fleck.innerHTML = icon(falling[i % falling.length]);
        layer.append(fleck);
      }
    }
    return layer;
  }
  function ribbonLabel(ev) {
    return ev.design.ribbonText || (ev.name + (ev.pct ? '・' + NTC.discountText(ev.pct) : ''));
  }
  let placementObserver;
  let stopWatchingScroll;
  // The owner can rename the brand, and each toolbar has different controls.
  // Fit the two overlays into the gaps left by the actual label and buttons.
  function fitHeader(header, title, hasMoustache) {
    const back = title.previousElementSibling;
    const action = title.nextElementSibling;
    const entry = header.querySelector('.holiday-narrow');
    const kicker = header.matches('.store-header') && document.querySelector('.store-kicker');
    const fit = () => {
      const frame = header.getBoundingClientRect();
      const label = title.getBoundingClientRect();
      const start = back.getBoundingClientRect().right - frame.left + 3;
      const end = action.getBoundingClientRect().left - frame.left - 3;
      const before = { left: start, right: label.left - frame.left - 3 };
      const after = { left: label.right - frame.left + 3, right: end };
      const middle = (left, right) => (left + right) / 2;
      const set = (key, value) => header.style.setProperty('--' + key, value + 'px');
      let badge = after, art = before;
      if (after.right - after.left < 48 && before.right - before.left > after.right - after.left) {
        badge = before; art = after;
      }
      const above = badge.right - badge.left < 42;
      const badgeHeight = above ? Math.max(0, label.top - frame.top - 2) : Math.min(44, frame.height);
      set('entry-x', above ? middle(start, end) : middle(badge.left, badge.right));
      set('entry-y', above ? badgeHeight / 2 : frame.height / 2);
      set('entry-width', above ? end - start : badge.right - badge.left);
      set('entry-height', badgeHeight);
      header.classList.toggle('holiday-tight', above);
      // A wrapped custom brand can fill even the top margin. Use the space
      // before the intro's kicker when it has room for a legible link.
      if (entry && kicker) {
        let host = header;
        if (above) {
          const text = document.createRange();
          text.selectNodeContents(kicker);
          const rule = parseFloat(getComputedStyle(kicker, '::before').width) || 0;
          const gap = parseFloat(getComputedStyle(kicker).columnGap) || 0;
          const intro = kicker.parentElement.getBoundingClientRect();
          const width = text.getBoundingClientRect().left - intro.left - rule - gap - 3;
          if (width >= 40) {
            host = kicker.parentElement;
            entry.style.setProperty('--intro-width', width + 'px');
            const height = kicker.getBoundingClientRect().bottom - intro.top + 2;
            entry.style.setProperty('--intro-height', height + 'px');
            set('kicker-end-space', Math.max(0, frame.right - text.getBoundingClientRect().right - 5));
            set('kicker-height', height);
          }
        }
        if (host !== entry.parentElement) host.append(entry);
      }

      let top = 2, bottom = frame.height - 2;
      if (hasMoustache || art.right - art.left < 36) {
        art = { left: start, right: end };
        if (!above && entry) {
          if (badge === after) art.right = badge.left - 2;
          else art.left = badge.right + 2;
        }
        top = label.bottom - frame.top + 2;
      }
      set('art-x', art.left);
      set('art-width', Math.max(0, art.right - art.left));
      set('art-y', top);
      set('art-height', Math.max(0, bottom - top));
    };
    fit();
    placementObserver = new ResizeObserver(fit);
    [header, title, back, action, kicker].filter(Boolean).forEach(el => placementObserver.observe(el));
    if (header.matches('.topbar')) {
      // The toolbar sticks while product thumbnails and order details pass underneath.
      const scrolled = () => header.classList.toggle('holiday-stuck', window.scrollY > 0);
      scrolled();
      window.addEventListener('scroll', scrolled, { passive: true });
      stopWatchingScroll = () => window.removeEventListener('scroll', scrolled);
    }
  }
  // A fixed checkout bar can cross a divider as the customer scrolls or
  // changes quantities. Show the band again as soon as it clears checkout.
  function watchCart(band, bar) {
    const fit = () => {
      const a = band.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      const covered = a.height > 0 && b.height > 0 && a.bottom > b.top && a.top < b.bottom
        && a.right > b.left && a.left < b.right && getComputedStyle(bar).visibility === 'visible';
      band.classList.toggle('holiday-under-cart', covered);
    };
    const resize = new ResizeObserver(fit);
    [bar, band, document.body].forEach(el => resize.observe(el));
    fit();
    window.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    bar.addEventListener('transitionend', fit);
    return () => {
      resize.disconnect();
      window.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
      bar.removeEventListener('transitionend', fit);
    };
  }
  // These pages open with a full-bleed photograph, sometimes supplied by the
  // owner. Anchor the mobile artwork to a sibling outside that photograph.
  function photoPageDivider(host) {
    const band = document.createElement('div');
    band.className = 'holiday-divider';
    band.dataset.seasonLayer = '';
    if (host.matches('.home')) {
      const gap = host.querySelector('.home-search + .gap');
      const place = () => {
        const target = gap.getBoundingClientRect().height >= 24 ? gap : host;
        if (band.parentElement !== target) target.append(band);
      };
      place();
      placementObserver = new ResizeObserver(place);
      placementObserver.observe(gap);
    } else if (host.closest('.cm')) {
      const grid = document.querySelector('.cm-grid');
      const place = () => {
        const spareCell = grid.lastElementChild?.matches('.cm-card:nth-child(odd)');
        const target = spareCell ? grid.parentElement : host;
        if (band.parentElement !== target) target.append(band);
      };
      place();
      placementObserver = new MutationObserver(place);
      placementObserver.observe(grid, { childList: true });
    } else {
      host.append(band);
    }
    const bar = document.querySelector('.cm-bar, .ckd-bar, .cartbar');
    if (bar) stopWatchingScroll = watchCart(band, bar);
    return band;
  }
  function render({ settings }) {
    if (!storefront) return;
    const root = document.documentElement;
    placementObserver?.disconnect();
    stopWatchingScroll?.();
    stopWatchingScroll = undefined;
    document.querySelectorAll('[data-season-layer]').forEach(el => el.remove());
    const preview = settings.preview && previewTheme;
    const ev = preview ? { theme: preview, name: names[preview] + '主題預覽' } : settings.event;
    if (!ev) {
      delete root.dataset.event;
      root.style.removeProperty('--holiday-accent');
      return;
    }
    const design = designOf(ev);
    root.dataset.event = ev.theme;
    root.style.setProperty('--holiday-accent', design.accent || 'var(--trim)');
    const append = (host, el) => {
      el.dataset.seasonLayer = '';
      host.append(el);
    };
    const art = artwork(ev);
    art.classList.add('holiday-edges');
    append(document.body, art);

    const photoPage = document.querySelector('.home, .product-footer, main.ckd, .ckd-body > main.ck');
    const header = !document.querySelector('.event-page') && document.querySelector('.store-header, .topbar');
    const thumb = photoPage?.matches('.home') && design.posterSpots.includes('home') && design.posters[0];
    if ((photoPage || header) && (design.decorations.length || design.ribbon || thumb)) {
      const host = photoPage ? photoPageDivider(photoPage) : header;
      if (header) header.classList.add('holiday-anchor');
      const stamp = artwork(ev, true);
      stamp.classList.add(photoPage ? 'holiday-divider-art' : 'holiday-header-art');
      append(host, stamp);
      if (design.ribbon || thumb) {
        const entry = document.createElement('div');
        entry.className = 'holiday-entry holiday-narrow';
        if (thumb) {
          const photoLink = document.createElement('a');
          photoLink.href = thumb.link || 'event.html';
          const img = new Image();
          img.src = NTC.asset(thumb.image);
          img.alt = thumb.title || ev.name + '海報';
          photoLink.append(img);
          if (!design.ribbon) {
            const caption = document.createElement('span');
            caption.textContent = img.alt + ' ›';
            photoLink.append(caption);
          }
          entry.append(photoLink);
        }
        if (design.ribbon) {
          const link = document.createElement('a');
          link.className = 'event-ribbon';
          link.href = 'event.html';
          const caption = document.createElement('span');
          caption.textContent = ribbonLabel({ ...ev, design }) + ' ›';
          link.append(caption);
          link.setAttribute('aria-label', link.textContent + '・查看活動');
          link.title = link.textContent;
          entry.append(link);
        }
        const wide = entry.cloneNode(true);
        wide.className = 'holiday-entry holiday-wide';
        append(document.body, wide);
        append(host, entry);
      }
      const title = header?.querySelector('.store-brand, :scope.topbar > h1');
      if (title) fitHeader(header, title, design.decorations.includes('moustache'));
    }
    // 包含上傳到 /img/ 的海報；後續才開啟的商品視窗也沿用同一張原圖。
    if (design.posters.length) {
      const css = document.createElement('style');
      const sources = design.posters.map(p => 'img[src="' + CSS.escape(NTC.asset(p.image)) + '"]');
      const posterImages = ':is(' + sources.join(',') + ')';
      css.textContent = posterImages + '{object-fit:contain!important;object-position:center!important;filter:none!important}'
        + '.bag-card-photo ' + posterImages + '{width:100%;max-width:100%}';
      append(document.head, css);
    }
  }

  // 有連到分類的海報優先。未指定分類的海報配對已使用同一張圖的分類，或第一個優惠商品的分類。
  function categoryPosters(settings, products, tiles) {
    const map = new Map();
    if (!settings.event) return map;
    const design = designOf(settings.event);
    if (!design.posterSpots.includes('category')) return map;
    const linked = new Set();
    for (const p of design.posters) {
      const tile = tiles.find(t => t.href === p.link || (p.link === 'meringue-bags.html' && t.key === 'meringue'));
      if (tile) {
        linked.add(p);
        if (!map.has(tile.key)) map.set(tile.key, p);
      }
    }
    const discounted = products.filter(p => p.listPrice != null);
    const series = settings.cookie?.series || [];
    for (const p of design.posters) {
      if (linked.has(p)) continue;
      const available = tiles.filter(t => !map.has(t.key));
      const tile = available.find(t => t.banner === p.image || t.cover === p.image)
        || available.find(t => discounted.some(item => t.kind === 'cookie'
          ? series.some(s => s.id === item.series && s.groups?.includes(t.id))
          : item.category === (t.id || t.key)))
        || available[0];
      if (tile) map.set(tile.key, p);
    }
    return map;
  }
  // A storefront restored by LINE/Safari keeps the old catalog promise. After a
  // successful local admin save, reopen that catalog together with its prices.
  const revisionKey = 'ntc-event-revision';
  function savedEvents() {
    try { localStorage.setItem(revisionKey, String(Date.now())); } catch { /* private browsing */ }
  }
  if (storefront) {
    try {
      const revision = localStorage.getItem(revisionKey);
      const refreshIfStale = () => {
        const browsing = document.querySelector('.home, .store-collections, .event-page, #cat-grid');
        const editing = document.activeElement?.matches('input, textarea, select') || document.querySelector('dialog[open], .sheet');
        if (browsing && !editing && document.visibilityState === 'visible' && localStorage.getItem(revisionKey) !== revision) location.reload();
      };
      window.addEventListener('pageshow', refreshIfStale);
      document.addEventListener('visibilitychange', refreshIfStale);
      window.addEventListener('storage', e => { if (e.key === revisionKey) refreshIfStale(); });
    } catch { /* the next navigation still fetches the current catalog */ }
  }
  window.NTCEventTheme = { names, motifs, defaults, today, previewTheme, storefront, pageLink, designOf, icon, artwork, ribbonLabel, render, categoryPosters, savedEvents };
})();
