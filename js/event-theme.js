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
    // Re-checking a decoration appends its id. Keep the theme's signature first.
    const signature = d.decorations.indexOf(defaults[ev.theme]?.[0]);
    if (signature > 0) {
      d.decorations.unshift(...d.decorations.splice(signature, 1));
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
    if (!storefront && d.decorations.length) layer.append(weather(ev.theme, d));
    return layer;
  }
  // Each effect follows an enabled decoration. Other custom selections get
  // a quiet accent-coloured glow, and an empty selection creates no weather.
  const particles = {
    christmas: ['snow', 'snow'], valentine: ['hearts', 'hearts'], 'white-day': ['candy', 'glint'],
    'mothers-day': ['petals', 'petals'], 'lunar-new-year': ['lanterns', 'lantern-glow'],
    'dragon-boat': ['zongzi', 'leaf'], 'fathers-day': ['moustache', 'glint'],
    'mid-autumn': ['stars', 'stars'], halloween: ['pumpkins', 'ember'],
    'new-year': ['fireworks', 'stars'], anniversary: ['confetti', 'confetti'], sale: ['ribbon', 'confetti'],
  };
  function weather(theme, design) {
    const [motif, effect] = particles[theme] || particles.sale;
    const glyphs = ['snow', 'petals', 'hearts', 'stars', 'confetti'];
    const kind = design.decorations.includes(motif) ? effect : design.decorations.find(id => glyphs.includes(id)) || 'glow';
    const layer = document.createElement('div');
    layer.className = 'holiday-art holiday-weather';
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.particle = kind;
    layer.dataset.intensity = design.intensity;
    for (let i = 0; i < (design.intensity === 'light' ? 7 : 15); i++) {
      const particle = document.createElement('i');
      particle.className = 'holiday-fleck';
      particle.style.setProperty('--x', (3 + (i * 37) % 94) + '%');
      const period = 12 + i % 7;
      particle.style.setProperty('--size', (6 + i % 6) + 'px');
      particle.style.setProperty('--period', period + 's');
      particle.style.animationDelay = -(.09 + (i * .379) % .9) * period + 's';
      if (glyphs.includes(kind)) particle.innerHTML = icon(kind);
      layer.append(particle);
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
            // A two-line brand leaves a shallow but wide seam above the
            // kicker. Use it when the side of the kicker cannot fit the tie.
            const side = frame.right - text.getBoundingClientRect().right - rule - gap - 4;
            const seam = side < 140;
            const top = seam ? label.bottom - frame.top + 1 : frame.height;
            set('kicker-art-top', top);
            set('kicker-art-right', seam ? frame.width - end : 2);
            set('kicker-end-space', seam ? Math.min(168, end - Math.max(start, intro.left - frame.left + width + 2)) : side);
            set('kicker-height', seam ? Math.max(0, kicker.getBoundingClientRect().top - frame.top - top - 1) : height);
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
  // Narrow photo-led pages have no outer gutter. Coordinates are fractions
  // of the original, uncropped house artwork (left, top, right, bottom).
  // Uploaded banners never inherit a house illustration's clear areas.
  const photoZones = [
    ['.home img[src="assets/v2/03-homepage/home-hero.webp"]:not([data-edit-own])', [
      [.14, .71, .495, .99], [.015, .012, .52, .20], [.006, .02, .075, .39],
    ]],
    // If the owner replaces the opening photo, the original ingredients
    // banner also has two empty paper corners above its printed headline.
    ['.home:not(:has(img[src="assets/v2/03-homepage/home-hero.webp"]:not([data-edit-own]))) img[src="assets/v2/03-homepage/home-ingredients.webp"]:not([data-edit-own])', [
      [.012, .011, .29, .205], [.715, .011, .989, .205], [.008, .006, .397, .075],
    ]],
    ['.cm-head:not(.own):not(:has(img))', [
      [.16, .025, .244, .49], [.76, .025, .855, .49], [.19, .38, .81, .50],
      [.009, .49, .125, .985], [.878, .49, .992, .985],
    ]],
    ['.meringue-art:not(.own):has(> img[src="assets/v2/02-meringue/jar-and-bag-banner.jpg"])', [
      [.008, .018, .227, .222], [.085, .829, .449, .96],
    ]],
    ['.ckd-head', [[.29, .911, .709, .997]]],
  ];
  // Subtract an obstruction from each candidate background rectangle. Keep
  // horizontal and vertical alternatives so a wide moustache can use a seam.
  function clearOf(zones, obstacle) {
    const { left, top, right, bottom } = obstacle;
    return zones.flatMap(z => {
      if (left >= z.right || right <= z.left || top >= z.bottom || bottom <= z.top) return [z];
      const parts = [];
      if (left > z.left) parts.push({ ...z, right: left });
      if (right < z.right) parts.push({ ...z, left: right });
      if (top > z.top) parts.push({ ...z, bottom: top });
      if (bottom < z.bottom) parts.push({ ...z, top: bottom });
      return parts;
    });
  }
  function photoPockets() {
    const pockets = [];
    const documentBox = r => ({ left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY });
    const add = (el, fractions, obstacles = []) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.top + scrollY >= innerHeight || r.bottom + scrollY <= 0) return;
      for (const [left, top, right, bottom] of fractions) {
        const bounds = {
          left: r.left + left * r.width, right: r.left + right * r.width,
          top: Math.max(0, scrollY + r.top + top * r.height),
          bottom: Math.min(innerHeight, scrollY + r.top + bottom * r.height),
        };
        pockets.push(...obstacles.reduce(clearOf, [bounds]));
      }
    };
    for (const [selector, rects] of photoZones) {
      const el = document.querySelector(selector);
      if (el) add(el, rects);
    }
    const plain = '.home .gap, .cm-strip, .cm-grid, .product-footer, .ckd-banner .tx, .ckd-minimum-rule, .ckd-grid, .ck-pill, .ck-empty, main.ck .panel:first-child, #topup-status, .meringue-toolbar';
    for (const el of document.querySelectorAll(plain)) {
      const obstacles = [];
      const avoid = node => {
        const r = node.getBoundingClientRect();
        if (r.width && r.height) obstacles.push(documentBox(r));
      };
      // Each card is protected as a unit, including its photo and controls.
      if (el.matches('.cm-grid, .ckd-grid')) {
        for (const card of el.children) avoid(card);
      } else {
        el.querySelectorAll('a,button,h1,h2,h3,img,input,select,textarea,label,.hr,.sp').forEach(avoid);
        const range = document.createRange();
        const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (text.nextNode()) {
          if (!text.currentNode.textContent.trim()) continue;
          range.selectNodeContents(text.currentNode);
          obstacles.push(...Array.from(range.getClientRects(), documentBox));
        }
        // The source image extends above its clipped wrapper on the jar page.
        if (el.matches('.meringue-toolbar')) avoid(el.nextElementSibling.querySelector('img'));
      }
      add(el, [[0,0,1,1]], obstacles);
    }
    const search = document.querySelector('.home-search');
    if (search) {
      // Even a fully custom home has plain background to the left of the
      // search glyph. Keep the input, placeholder and button unobstructed.
      const form = search.getBoundingClientRect();
      pockets.push({ left: search.parentElement.getBoundingClientRect().left, right: search.querySelector('svg').getBoundingClientRect().left,
        top: form.top + scrollY, bottom: form.bottom + scrollY });
    }
    const bars = document.querySelectorAll('.cm-bar, .ckd-bar, .cartbar');
    return [...bars].reduce((zones, bar) => clearOf(zones, bar.getBoundingClientRect()), pockets);
  }
  function fitPhotoPage(host, art, entry) {
    const large = art.firstElementChild?.dataset.motif === 'moustache';
    const narrow = matchMedia('(max-width: 960px)');
    const place = (pockets, el, minWidth, width, height) => {
      let best, bestScore = 0;
      for (const zone of pockets) {
        const w = Math.min(width, zone.right - zone.left - 2);
        const h = Math.min(height, zone.bottom - zone.top - 2);
        const score = w >= minWidth && h > 0 ? (w / width) * (h / height) : 0;
        if (score > bestScore) {
          const x = (zone.left + zone.right - w) / 2;
          const y = (zone.top + zone.bottom - h) / 2;
          best = { left: x, top: y, right: x + w, bottom: y + h };
          bestScore = score;
        }
        if (score === 1) break;
      }
      el.hidden = !best;
      if (!best) return pockets;
      Object.assign(el.style, { left: best.left + 'px', top: best.top + 'px',
        width: (best.right - best.left) + 'px', height: (best.bottom - best.top) + 'px' });
      return clearOf(pockets, best);
    };
    const bar = document.querySelector('.cm-bar, .ckd-bar, .cartbar');
    let frame;
    const fit = () => {
      frame = 0;
      if (!narrow.matches) return;
      let pockets = photoPockets();
      if (art.childElementCount) {
        const extras = art.childElementCount - 1;
        pockets = place(pockets, art, large ? 124 : 20, (large ? 132 : 42) + Math.min(3, extras) * 16, 42);
      }
      if (entry) place(pockets, entry, entry.childElementCount > 1 ? 59 : 36, entry.childElementCount > 1 ? 96 : 65, 40);
      onScroll();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(fit); };
    const onScroll = () => {
      const blocked = bar?.getBoundingClientRect();
      for (const el of [art, entry].filter(Boolean)) {
        const r = el.getBoundingClientRect();
        el.style.visibility = blocked?.height && r.bottom > blocked.top && r.top < blocked.bottom ? 'hidden' : '';
      }
    };
    const observer = new MutationObserver(schedule);
    observer.observe(host, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class','hidden','src','data-edit-own','open','style'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    if (bar) resize.observe(bar);
    document.addEventListener('load', schedule, true);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', onScroll, { passive: true });
    fit();
    return () => {
      observer.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('load', schedule, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', onScroll);
    };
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

    if (design.decorations.length) append(document.body, weather(ev.theme, design));
    const photoPage = document.querySelector('.home, main.cm, main.dz, main.bags-page, main.ckd, .ckd-body > main.ck');
    const header = document.querySelector('.store-header, .topbar');
    const thumb = photoPage?.matches('.home') && design.posterSpots.includes('home') && design.posters[0];
    if ((photoPage || header) && (design.decorations.length || design.ribbon || thumb)) {
      const host = photoPage ? document.createElement('div') : header;
      if (photoPage) {
        host.className = 'holiday-photo';
        append(document.body, host);
      }
      if (header) header.classList.add('holiday-anchor');
      const stamp = artwork(ev, true);
      stamp.classList.add(photoPage ? 'holiday-photo-art' : 'holiday-header-art');
      append(host, stamp);
      let entry;
      if ((design.ribbon || thumb) && !document.querySelector('.event-page')) {
        entry = document.createElement('div');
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
      if (photoPage) stopWatchingScroll = fitPhotoPage(photoPage, stamp, entry);
      if (title) fitHeader(header, title, stamp.firstElementChild?.dataset.motif === 'moustache');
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
