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
  const pageLink = /^(?!event\.html(?:\?|$))[a-z0-9-]+\.html(?:\?[a-z0-9=&_-]{0,80})?$/i;
  function designOf(ev) {
    const d = ev.design || {};
    const posters = (Array.isArray(d.posters) ? d.posters : []).filter(p => p?.image).slice(0, 6);
    const spots = Array.isArray(d.posterSpots) ? d.posterSpots : ['home', 'category'];
    if (!posters.length && ev.poster) posters.push({ image: ev.poster, title: '', link: '' });
    return {
      decorations: [...new Set(d.decorations ?? defaults[ev.theme] ?? defaults.sale)].filter(id => Object.hasOwn(motifs, id)).slice(0, 12),
      intensity: d.intensity === 'light' ? 'light' : 'normal',
      ribbon: d.ribbon !== false, ribbonText: d.ribbonText || '',
      posters: posters.map(p => ({ image: p.image, title: p.title || '', link: pageLink.test(p.link) ? p.link : '' })),
      // The server supplied 'page' by default before the home banner existed.
      posterSpots: [...new Set(spots.map(spot => spot === 'page' ? 'home' : spot))]
        .filter(spot => spot === 'home' || spot === 'category'),
      accent: /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : '',
    };
  }
  function icon(id) {
    return Object.hasOwn(motifs, id) ? '<svg aria-hidden="true" focusable="false" viewBox="0 0 64 64"><use href="assets/holiday-motifs.svg#' + id + '"></use></svg>' : '';
  }
  function artwork(ev) {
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
    const motif = signatureOf(ev.theme, d.decorations);
    if (motif) layer.style.setProperty('--preview-ink', paperSource(motif, d.decorations));
    layer.innerHTML = d.decorations.map((id, i) => {
      const drawing = id === motif ? '' : icon(id);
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
  let stopPlacement, stopPaper;

  // Only the original, uncropped house artwork has known empty background.
  // An uploaded replacement is protected across its entire image box.
  const houseBackgrounds = [
    ['.home img[src="assets/v2/03-homepage/home-hero.webp"]:not([data-edit-own])', [
      [.14, .715, .47, 1], [.015, .012, .52, .20], [.006, .02, .075, .39],
    ]],
    ['.home img[src="assets/v2/03-homepage/home-ingredients.webp"]:not([data-edit-own])', [
      [0, 0, .292, .209], [.714, 0, 1, .209],
      [.125, 0, .29, .258], [.713, 0, .875, .258],
      [0, 0, .399, .082], [.605, 0, 1, .074],
      [0, 0, .351, .092], [.646, 0, 1, .092],
      [0, 0, .058, .43], [.942, 0, 1, .43],
    ]],
    // The narrow paper seam below the orders pill continues into the service
    // menu's top margin. It stays available when both home banners are replaced.
    ['.home img[src="assets/v2/03-homepage/home-orders.webp"]:not([data-edit-own])', [[0, .885, 1, 1]]],
    ['.home img[src="assets/v2/03-homepage/home-nav-thin.webp"]:not([data-edit-own])', [[0, 0, 1, .04]]],
    ['.cm-head:not(.own):not(:has(img))', [
      [.16, .025, .244, .49], [.76, .025, .855, .49], [.19, .38, .81, .50],
      [.009, .49, .125, .985], [.878, .49, .992, .985],
    ]],
    ['.ckd-head', [[.29, .911, .709, .997]]],
    ['.meringue-art:not(.own):has(> img[src="assets/v2/02-meringue/jar-and-bag-banner.jpg"])', [
      [.008, .018, .227, .222], [.085, .829, .449, .96],
    ]],
  ];
  // Cut only the inspected paper out of a protected house image. A badge
  // may straddle that paper and the plain margin immediately beside it.
  function outside(rect, hole) {
    const left = Math.max(rect.left, hole.left), right = Math.min(rect.right, hole.right);
    const top = Math.max(rect.top, hole.top), bottom = Math.min(rect.bottom, hole.bottom);
    if (right <= left || bottom <= top) return [rect];
    return [{ ...rect, bottom: top }, { ...rect, top: bottom },
      { left: rect.left, right: left, top, bottom }, { left: right, right: rect.right, top, bottom }]
      .filter(r => r.right > r.left && r.bottom > r.top);
  }
  const protectedItems = [
    'img,picture,svg,video,canvas,[data-edit-ban],.cm-head,.ckd-head,.seg:not(.grid-rows),.ckd-banner .hr,.ckd-banner .sp',
    'button,a,input,select,textarea,label,summary,[role="button"],[aria-current="page"]',
    'h1,h2,h3,h4,h5,h6,.pr,.sum,.cat-pr,.sr-pr,[class*="price"],.store-kicker',
    '.pcard,.cm-card,.ckd-card,.store-collections,.cat-grid,.cm-grid,.ckd-grid,.cartbar,.cm-bar,.ckd-bar,.ck-bar,.checkout-dock,.se-bar',
    '#strip,[class*="strip"],[class*="tabs"],[role="tablist"]', // 12-07：可麗露頁「每盒 6 顆同一口味」那條、分頁籤也不能蓋
  ].join(',');
  function firstScreen() {
    const width = document.documentElement.clientWidth;
    const height = Math.min(document.documentElement.clientHeight, document.documentElement.scrollHeight);
    const viewport = { left: 0, top: 0, right: width, bottom: height };
    const obstacles = [];
    const pockets = [];
    const bounds = r => ({ left: r.left, top: r.top + scrollY, right: r.right, bottom: r.bottom + scrollY });
    const clearPaper = new Map();
    for (const [selector, fractions] of houseBackgrounds) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const zones = fractions.map(([l,t,h,b]) => ({ left: r.left + r.width*l, right: r.left + r.width*h,
        top: r.top + scrollY + r.height*t, bottom: r.top + scrollY + r.height*b }));
      clearPaper.set(el, zones);
      if (el.matches('.meringue-art')) clearPaper.set(el.querySelector('img'), zones);
      pockets.push(...zones.map(z => ({ ...z, top: Math.max(z.top, 0), bottom: Math.min(z.bottom, height) })));
    }
    const block = (r, owner) => {
      if (!r.width || !r.height || r.top + scrollY >= height || r.bottom + scrollY <= 0) return;
      let protectedArea = [bounds(r)];
      for (const zone of clearPaper.get(owner) || []) protectedArea = protectedArea.flatMap(part => outside(part, zone));
      obstacles.push(...protectedArea);
    };
    const skip = '[data-season-layer],.sr-only,[hidden],script,style,dialog:not([open])';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1 && (node.matches(skip) || node.parentElement?.closest('details:not([open]) > :not(summary)'))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === 1) {
        // The meringue grid uses a plain paper texture. Its product cards
        // remain separate obstacles, including every interactive edge.
        const gridWithArt = node.matches('.seg.grid-rows') && !getComputedStyle(node).backgroundImage.endsWith('/page-meringue-mid.webp")');
        if ((gridWithArt || node.matches(protectedItems)) && getComputedStyle(node).visibility === 'visible') block(node.getBoundingClientRect(), node);
      } else if (node.textContent.trim() && node.parentElement.namespaceURI !== 'http://www.w3.org/2000/svg') {
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) block(r, node.parentElement);
      }
    }
    // The desktop gutter sits beyond even the widest checkout panel.
    const gutter = (width - 760) / 2;
    if (gutter >= 56) {
      pockets.unshift({ left: Math.max(8, gutter - 230), right: gutter - 8, top: 24, bottom: height },
        { left: width - gutter + 8, right: width - 8, top: 24, bottom: height });
    }
    return { viewport, pockets, obstacles };
  }

  // At fixed intrinsic dimensions, a free rectangle can always slide up
  // until it touches either the zone edge or the bottom of an obstacle.
  function findRoom(zones, obstacles, w, h) {
    const pad = 6; // 跟旁邊的東西至少留 6px，不貼在別人身上（12-07：貼著「我的訂單」）
    for (const z of zones) {
      if (z.right - z.left < w + 2 * pad || z.bottom - z.top < h + 2 * pad) continue;
      const walls = obstacles.filter(o => o.right > z.left && o.left < z.right &&
        o.bottom > z.top && o.top < z.bottom).sort((a,b) => a.left - b.left);
      const rows = new Set([z.top, ...walls.map(o => o.bottom).filter(y => y > z.top)]);
      for (const top of [...rows].sort((a,b) => a - b)) {
        if (top + pad * 2 + h > z.bottom) break;
        let x = z.left;
        for (const o of walls) {
          if (o.top >= top + h + 2 * pad || o.bottom <= top) continue;
          if (o.left - x >= w + 2 * pad) break;
          x = Math.max(x, o.right);
        }
        if (x + w + 2 * pad <= z.right) return { left: x + pad, top: top + pad, right: x + pad + w, bottom: top + pad + h };
      }
    }
  }
  function entryBadge(ev, design, href) {
    const badge = document.createElement('div');
    badge.className = 'holiday-entry';
    const link = document.createElement('a');
    link.className = 'event-ribbon';
    link.href = href;
    link.title = link.textContent = ribbonLabel({ ...ev, design });
    link.dataset.shortLabel = '活動';
    link.setAttribute('aria-label', link.title + '・選購商品');
    badge.append(link);
    return badge;
  }
  // Public presentation cache only, scoped by API, Taipei day and local settings revision.
  const homeCache = 'ntc-home-carousel-v4';
  const apiHint = () => new URLSearchParams(location.search).get('api') || localStorage.getItem('ntc-api') || '';
  const eventEndKey = () => 'ntc-home-event-end:' + apiHint();
  const homeHintKey = () => 'ntc-home-carousel:' + apiHint();
  const shopHintKey = () => 'ntc-shop-carousel:' + apiHint();
  const carouselSlot = () => document.querySelector('[data-carousel-slot], .home-hero');
  const activeThrough = end => /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= today();
  function mayHaveHomeEvent(includeOriginal = false) {
    try { return activeThrough(localStorage.getItem(eventEndKey())) || localStorage.getItem(homeHintKey()) === '1' ||
      (includeOriginal && localStorage.getItem(shopHintKey()) === '1'); }
    catch { return false; }
  }
  function rememberEventEnd(ev, home, site) {
    try {
      const rows = home?.slides || [];
      // A seasonal theme alone no longer implies an event slide. Avoid hiding
      // the fallback on a new tab after the owner has deleted all slides.
      if (activeThrough(ev?.end) && (home?.version !== 2 || rows.some(row => row.type === 'event' && row.eventId === ev.id))) {
        localStorage.setItem(eventEndKey(), ev.end);
      } else localStorage.removeItem(eventEndKey());
      if (home !== undefined) {
        const original = site?.['home.hero'] || 'assets/v2/03-homepage/home-hero.webp';
        const sameAsFallback = rows.length === 1 && rows[0].type === 'image' && rows[0].image === original && !rows[0].link;
        // The original home image is a real slide on the shop page, not its fallback.
        if (rows.length || home?.version !== 2 && home?.showOriginal !== false) localStorage.setItem(shopHintKey(), '1');
        else localStorage.removeItem(shopHintKey());
        if (rows.length && !sameAsFallback) localStorage.setItem(homeHintKey(), '1');
        else localStorage.removeItem(homeHintKey());
      }
    } catch { /* Storage is optional. */ }
  }
  function restoreHomeHero() {
    const slot = carouselSlot();
    if (!slot) return;
    const mayHaveSlides = () => mayHaveHomeEvent(slot.hasAttribute('data-carousel-optional'));
    try {
      const cached = JSON.parse(sessionStorage.getItem(homeCache));
      if (mayHaveSlides() && cached?.home && (!activeThrough(localStorage.getItem(eventEndKey())) || cached.hero) &&
          cached.api === NTC.apiBase && cached.revision === readRevision() &&
          cached.day === today() && Date.now() - cached.at <= 300000 &&
          (!cached.hero || pageLink.test(cached.hero.href)) && !previewTheme && !NTC.editRequested()) {
        if (cached.hero) {
          document.documentElement.dataset.event = cached.hero.theme;
          document.documentElement.style.setProperty('--holiday-accent', cached.hero.accent || 'var(--trim)');
        }
        NTCHomeCarousel.mount(slot, cached.hero, cached.home);
        return;
      }
      sessionStorage.removeItem(homeCache);
    } catch { /* Storage or a previous release's cache may be unavailable. */ }
    // With no known custom presentation, keep the original first paint eager.
    if (!mayHaveSlides() || NTC.editRequested()) NTCHomeCarousel.mount(slot, null, {});
  }
  function cacheHomeHero(hero, home) {
    try {
      if (!home?.slides?.length) { sessionStorage.removeItem(homeCache); return; }
      sessionStorage.setItem(homeCache, JSON.stringify({ day: today(), at: Date.now(), hero, home,
        api: NTC.apiBase, revision: readRevision() }));
    } catch { /* Live rendering also works without storage. */ }
  }
  // Use the same chosen artwork in the admin preview and both storefronts.
  // A category banner is a fallback, never a substitute for the chosen poster.
  function homeHero(ev, settings, products = []) {
    const design = designOf(ev);
    const hero = { ...NTCEventOffer.describe(ev, settings, products), id: ev.id, theme: ev.theme, accent: design.accent };
    const category = new URL(hero.href, location.href).searchParams.get('c');
    const key = category ? 'c-' + category : hero.href.split('.')[0];
    const banner = ev.banners?.[key] || ev.banners?.['page-' + key] || Object.values(ev.banners || {})[0];
    hero.image = (design.posterSpots.includes('home') && design.posters[0]?.image) || banner || '';
    if (!hero.image) hero.motif = signatureOf(ev.theme, design.decorations) || design.decorations[0];
    return hero;
  }
  function catalogFailed() {
    if (!storefront || !carouselSlot()) return;
    cacheHomeHero(null, {});
    // A catalog retry has failed; don't leave a restored offer visible.
    render({ settings: { homeSlides: { version: 2, slides: [] }, site: NTC.site || {} } });
  }
  // The secondary choices are also distinctive objects for their holiday.
  // Ambient decorations such as snow can remain enabled on their own.
  const secondarySignatures = {
    'lunar-new-year': ['firecrackers'], 'dragon-boat': ['dragonboat'],
    'fathers-day': ['tie'], 'mid-autumn': ['rabbit'], halloween: ['bats'],
    christmas: ['bells', 'gifts'], anniversary: ['gifts'],
  };
  function signatureOf(theme, decorations) {
    return [(defaults[theme] || defaults.sale)[0], ...(secondarySignatures[theme] || [])]
      .find(id => decorations.includes(id));
  }

  function paperSource(signature, decorations = []) {
    const ink = new URL('assets/seasonal-paper.svg?v=1207l', document.baseURI);
    const pair = signature === 'moustache' && decorations.includes('tie');
    ink.hash = 'paper-' + (pair ? 'moustache-tie' : signature);
    return 'url("' + ink.href + '")';
  }
  function mountPaper(signature, design) {
    const root = document.documentElement;
    const pair = signature === 'moustache' && design.decorations.includes('tie');
    root.dataset.signature = signature;
    root.style.setProperty('--holiday-ink', paperSource(signature, design.decorations));
    root.style.setProperty('--ink-opacity', design.intensity === 'light' ? '.2' : '.3'); // 背景的樹半透明（12-07 老闆：約 30%）
    const paper = document.createElement('div');
    paper.className = 'holiday-paper';
    paper.dataset.seasonLayer = '';
    paper.setAttribute('aria-hidden', 'true');
    const details = design.decorations.filter(id => id !== signature && !(pair && id === 'tie'));
    paper.innerHTML = '<div class="paper-scene"></div><div class="paper-details">' + details.map(id => '<i>' + icon(id) + '</i>').join('') + '</div>';
    document.body.prepend(paper);
    // Owner-written headings can fill the intro. Measure the actual text lines
    // before printing into its margin, including after web fonts or edits load.
    const surface = document.querySelector('.store-intro, .cm-strip');
    if (!surface) return;
    const intro = surface.matches('.store-intro');
    const property = intro ? '--intro-room' : '--strip-room';
    function measure() {
      const inset = intro ? parseFloat(getComputedStyle(surface, '::before').left) || 0 : 0;
      const left = surface.getBoundingClientRect().left + inset;
      let room = surface.clientWidth;
      const walker = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim()) continue;
        range.selectNodeContents(walker.currentNode);
        for (const box of range.getClientRects()) room = Math.min(room, box.left - left);
      }
      // Keep the small decorative rules framing the store kicker clear as well.
      const kicker = surface.querySelector('.store-kicker');
      if (kicker) {
        const label = document.createRange();
        label.selectNodeContents(kicker);
        const line = parseFloat(getComputedStyle(kicker, '::before').width) || 0;
        room = Math.min(room, label.getBoundingClientRect().left - left - line - (parseFloat(getComputedStyle(kicker).columnGap) || 0));
      }
      surface.style.setProperty(property, Math.max(0, room - 3) + 'px');
    }
    const resize = new ResizeObserver(measure);
    const observer = new MutationObserver(measure);
    resize.observe(surface);
    observer.observe(surface, { subtree: true, childList: true, characterData: true });
    document.fonts?.addEventListener('loadingdone', measure);
    measure();
    return () => {
      resize.disconnect();
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', measure);
      surface.style.removeProperty(property);
    };
  }
  const bottomBars = '.cartbar,.cm-bar,.ckd-bar,.ck-bar,.checkout-dock,.se-bar';
  function placeEntry(badge) {
    let frame;
    const resize = new ResizeObserver(schedule);
    const label = badge.querySelector('[data-short-label]');
    const fullLabel = label.textContent;
    function badgeSize(size) {
      badge.dataset.size = size;
      const text = size === 'short' ? label.dataset.shortLabel : fullLabel;
      if (label.textContent !== text) label.textContent = text;
      return badge.getBoundingClientRect();
    }
    function fit() {
      frame = 0;
      const { viewport, pockets, obstacles } = firstScreen();
      badge.hidden = false;
      const header = document.querySelector('.store-header, .topbar, .meringue-toolbar');
      const title = header?.querySelector('.store-brand, h1, .meringue-brand');
      let room;
      if (title && viewport.right < 1100) {
        const h = header.getBoundingClientRect();
        const t = title.getBoundingClientRect();
        const slots = [[t.right + 3, h.right], [h.left, t.left - 3]];
        for (const size of ['regular', 'small']) {
          const { width, height } = badgeSize(size);
          const top = h.top + scrollY + (h.height - height) / 2 - 1;
          const zones = slots.map(([left, right]) => ({ left, right, top, bottom: top + height + 2 }));
          room = findRoom(zones, obstacles, width, height);
          if (room) break;
        }
      }
      const zones = [...pockets, viewport];
      // On a fully illustrated home, the last size uses the short navigation
      // label beside the search field. Both destinations keep their full names.
      for (const size of ['regular', 'small', 'slim', 'short']) {
        if (room) break;
        const { width, height } = badgeSize(size);
        room = findRoom(zones, obstacles, width, height);
      }
      badge.hidden = !room;
      if (room) {
        badge.style.left = room.left + 'px';
        badge.style.top = room.top + 'px';
      }
      onScroll();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(fit);
    }
    function onScroll() {
      if (badge.hidden) return;
      const r = badge.getBoundingClientRect();
      const pinned = [...document.querySelectorAll(bottomBars + ',.toast.show')];
      if (scrollY) pinned.push(...document.querySelectorAll('.topbar,.ck-top,.float-tools,.custom-tabs'));
      badge.style.visibility = pinned.some(el => {
        if (getComputedStyle(el).visibility !== 'visible') return false;
        const b = el.getBoundingClientRect();
        return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
      }) ? 'hidden' : '';
    }
    function barSettled(event) {
      if (event.target.matches(bottomBars + ',.toast')) schedule();
    }
    const observer = new MutationObserver(records => {
      if (records.some(r => !(r.target.parentElement?.closest('[data-season-layer]') || r.target.closest?.('[data-season-layer]')))) schedule();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class','hidden','src','data-edit-own','open','style'] });
    resize.observe(document.body);
    document.addEventListener('load', schedule, true);
    document.addEventListener('transitionend', barSettled);
    document.fonts?.addEventListener('loadingdone', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', onScroll, { passive: true });
    fit();
    return () => {
      observer.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('load', schedule, true);
      document.removeEventListener('transitionend', barSettled);
      document.fonts?.removeEventListener('loadingdone', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', onScroll);
    };
  }
  function render({ settings, products = [] }) {
    if (!storefront) return;
    const root = document.documentElement;
    delete root.dataset.signature;
    root.style.removeProperty('--holiday-ink');
    root.style.removeProperty('--ink-opacity');
    stopPaper?.();
    stopPaper = undefined;
    stopPlacement?.();
    stopPlacement = undefined;
    document.querySelectorAll('[data-season-layer]').forEach(el => el.remove());
    const preview = settings.preview && previewTheme;
    let ev = preview ? { theme: preview, name: names[preview] + '主題預覽' } : settings.event;
    const slot = carouselSlot();
    const day = today();
    if (slot && ev && (ev.enabled === false || ev.start > day || ev.end < day)) ev = null;
    if (!previewTheme && !settings.preview) rememberEventEnd(ev, settings.homeSlides || {}, settings.site);
    const design = ev && designOf(ev);
    if (slot) {
      const hero = ev ? homeHero(ev, settings, products) : null;
      const home = NTCEventOffer.migrateHome(settings, day);
      NTCHomeCarousel.mount(slot, hero, home);
      if (!previewTheme && !settings.preview) cacheHomeHero(hero, home);
    }
    if (!ev) {
      delete root.dataset.event;
      root.style.removeProperty('--holiday-accent');
      return;
    }
    root.dataset.event = ev.theme;
    root.style.setProperty('--holiday-accent', design.accent || 'var(--trim)');
    const append = (host, el) => {
      el.dataset.seasonLayer = '';
      host.append(el);
    };
    if (design.decorations.length) append(document.body, weather(ev.theme, design));
    const signature = signatureOf(ev.theme, design.decorations);
    if (signature) stopPaper = mountPaper(signature, design);
    // 12-07：浮動的「聖誕節 ›」小標籤拿掉了（每頁版面不同，總會壓到別的東西）；入口＝首頁活動橫幅＋商店的活動分類
    // 包含上傳到 /img/ 的海報；後續才開啟的商品視窗也沿用同一張原圖。
    if (design.posters.length) {
      const css = document.createElement('style');
      const sources = design.posters.map(p => 'img[src="' + CSS.escape(NTC.asset(p.image)) + '"]');
      const posterImages = ':is(' + sources.join(',') + ')';
      css.textContent = posterImages + ':not(.home-slide-image){object-fit:contain!important;object-position:center!important;filter:none!important}'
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
    const href = NTCEventOffer.offerOf(settings, products).href;
    const linked = new Set();
    for (const p of design.posters) {
      const tile = tiles.find(t => t.href === p.link || (p.link === 'meringue-bags.html' && t.key === 'meringue'));
      if (tile) {
        linked.add(p);
        if (!map.has(tile.key)) map.set(tile.key, { ...p, link: href });
      }
    }
    // The owner may also have installed the same poster as an individual banner.
    for (const tile of tiles) {
      const poster = design.posters.find(p => p.image === tile.banner || p.image === settings.banners?.['page-' + tile.key]);
      if (poster && !map.has(tile.key)) {
        linked.add(poster);
        map.set(tile.key, { ...poster, link: href });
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
          : item.category === (t.id || t.key)));
      // 12-07：活動自己的那格被店主隱藏時，就不放海報，不能借用別的分類（之前會蓋在「卡通・收涎」上）
      if (tile) map.set(tile.key, { ...p, link: href });
    }
    return map;
  }
  function linkHeroPoster(host, poster, name) {
    if (!poster) return;
    const link = document.createElement('a');
    link.className = 'hero-poster-target';
    link.href = poster.link;
    link.setAttribute('aria-label', (poster.title || name) + '・選購商品');
    host.append(link);
  }
  // A storefront restored by LINE/Safari keeps the old catalog promise. After a
  // successful local admin save, reopen that catalog together with its prices.
  const revisionKey = 'ntc-event-revision';
  function readRevision() {
    try { return localStorage.getItem(revisionKey); } catch { return null; }
  }
  function savedEvents() {
    try { localStorage.setItem(revisionKey, String(Date.now())); } catch { /* private browsing */ }
  }
  if (storefront) {
    const revision = readRevision();
    const openedDay = today();
    let retry;
    const refreshIfStale = () => {
      clearTimeout(retry);
      const browsing = document.querySelector('.home, .store-collections, #cat-grid');
      const newHomeDay = openedDay !== today() && carouselSlot();
      if (!browsing || document.visibilityState !== 'visible' ||
          (!newHomeDay && readRevision() === revision)) return;
      const editing = document.activeElement?.matches('input, textarea, select') || document.querySelector('dialog[open], .sheet');
      if (editing) {
        // Don't interrupt a customer typing or using a dialog. Keep retrying
        // even if a custom sheet closes without emitting a focus/close event.
        retry = setTimeout(refreshIfStale, 1000);
        return;
      }
      location.reload();
    };
    document.addEventListener('DOMContentLoaded', () => {
      if (!carouselSlot()) return;
      const midnight = Date.parse(openedDay + 'T00:00:00+08:00') + 86400000;
      setTimeout(refreshIfStale, Math.max(0, midnight - Date.now()));
    });
    window.addEventListener('pageshow', refreshIfStale);
    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('storage', e => { if (e.key === revisionKey) refreshIfStale(); });
    const afterInteraction = () => { clearTimeout(retry); retry = setTimeout(refreshIfStale, 0); };
    document.addEventListener('focusout', afterInteraction);
    document.addEventListener('close', afterInteraction, true);
  }
  window.NTCEventTheme = { names, motifs, defaults, today, previewTheme, storefront, pageLink, designOf, icon, artwork, ribbonLabel, mayHaveHomeEvent, restoreHomeHero, homeHero, catalogFailed, render, categoryPosters, linkHeroPoster, savedEvents };
})();
