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
  // Tight viewBoxes include every stroke. The nested symbol always retains
  // its original 64 × 64 coordinate system, including the curled tips.
  const frames = {
    tree: [9,1,46,60], moustache: [1.1,21.5,61.8,25], lanterns: [9,0,46,64],
    hearts: [3,9,60,50], candy: [0,7,64,50], carnation: [10,2,46,60],
    zongzi: [6,5,54,53], moon: [6,4,53,57], pumpkins: [4,3,56,56],
    fireworks: [4,2,54,62], balloons: [8,3,47,59], tags: [6,1.9,54,57.2],
    snow: [7,3,50,58], lights: [1,8,63,45], garland: [4,7,55,47],
    bells: [12,3,41,50], gifts: [6,7,52,50], petals: [9,8,48,46],
    tie: [20,5,24,57], firecrackers: [6,2,49,59], dragonboat: [3,7,61,52],
    rabbit: [5,0,51,60], bats: [2,15,61,36], confetti: [6,6,52,50],
    stars: [5,6,55,53], ribbon: [4,10,56,48],
  };
  function stamp(id) {
    const frame = frames[id] || [0,0,64,64];
    const el = document.createElement('i');
    el.className = 'holiday-motif';
    el.dataset.motif = id;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<svg focusable="false" viewBox="' + frame.join(' ') + '" width="' + frame[2] +
      '" height="' + frame[3] + '"><use href="assets/holiday-motifs.svg#' + id + '" width="64" height="64"></use></svg>';
    el.style.setProperty('--ratio', frame[2] / frame[3]);
    return el;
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
    layer.innerHTML = d.decorations.map((id, i) => {
      const drawing = icon(id);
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
  let stopPlacement;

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
    const pad = 1;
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
  function entryBadge(ev, design, thumb) {
    const badge = document.createElement('div');
    badge.className = 'holiday-entry';
    if (thumb) {
      const poster = document.createElement('a');
      poster.href = thumb.link || 'event.html';
      const img = new Image();
      img.src = NTC.asset(thumb.image);
      img.alt = thumb.title || ev.name + '海報';
      poster.append(img);
      if (!design.ribbon) {
        const caption = document.createElement('span');
        caption.textContent = img.alt + ' ›';
        caption.dataset.shortLabel = '海報 ›';
        poster.title = img.alt;
        poster.append(caption);
      }
      badge.append(poster);
    }
    if (design.ribbon) {
      const link = document.createElement('a');
      link.className = 'event-ribbon';
      link.href = 'event.html';
      const name = ribbonLabel({ ...ev, design });
      link.title = name;
      link.textContent = name;
      link.dataset.shortLabel = '活動';
      link.setAttribute('aria-label', name + '・查看活動');
      badge.append(link);
    }
    return badge;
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

  const bottomBars = '.cartbar,.cm-bar,.ckd-bar,.ck-bar,.checkout-dock,.se-bar';
  function placeArt(overlay, badge, mascot) {
    let frame;
    const observedBars = new Set();
    const resize = new ResizeObserver(schedule);
    const label = badge && badge.querySelector('[data-short-label]');
    const fullLabel = label?.textContent;
    function badgeSize(size) {
      badge.dataset.size = size;
      if (label) {
        const text = size === 'short' ? label.dataset.shortLabel : fullLabel;
        if (label.textContent !== text) label.textContent = text;
      }
      return badge.getBoundingClientRect();
    }
    function fit() {
      frame = 0;
      let clearance = 0;
      const bars = document.querySelectorAll(bottomBars);
      for (const bar of bars) {
        if (!observedBars.has(bar)) {
          resize.observe(bar);
          observedBars.add(bar);
        }
        // Reserve the full height even while the cart bar is sliding in or out.
        if (getComputedStyle(bar).visibility === 'visible') {
          clearance = Math.max(clearance, bar.getBoundingClientRect().height);
        }
      }
      for (const bar of observedBars) {
        if (!bar.isConnected) {
          resize.unobserve(bar);
          observedBars.delete(bar);
        }
      }
      // The cart confirmation can extend into the corner on narrow screens.
      // Use its resting top edge throughout its slide and fade.
      const toast = document.querySelector('.toast');
      if (mascot && toast) {
        const style = getComputedStyle(toast);
        const t = toast.getBoundingClientRect(), m = mascot.getBoundingClientRect();
        if ((toast.classList.contains('show') || Number(style.opacity) > 0) && t.left < m.right && m.left < t.right) {
          clearance = Math.max(clearance, parseFloat(style.bottom) + t.height);
        }
      }
      overlay.style.setProperty('--bottom-clearance', clearance + 'px');
      if (!badge) return;

      const { viewport, pockets, obstacles } = firstScreen();
      // Keep the entry clear of the mascot even on short, dense pages.
      if (mascot) {
        const r = mascot.getBoundingClientRect();
        obstacles.push({ left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY });
      }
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
    // 角落吉祥物停在按鈕、連結、價錢、標題或文字上面時變淡，底下的字看得清楚（12-07 QA：蓋到「LINE 登入」、$780）
    const busy = 'a,button,input,select,textarea,label,h1,h2,h3,h4,del,s,.price,.pr,.cat-pr,[class*="-price"]';
    const hasText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    function dimMascot() {
      if (!mascot) return;
      const m = mascot.getBoundingClientRect();
      if (!m.width) return;
      let over = false;
      for (let i = 1; i < 5 && !over; i++) for (let j = 1; j < 5 && !over; j++) {
        const el = document.elementFromPoint(m.left + m.width * i / 5, m.top + m.height * j / 5);
        if (el && !el.closest('[data-season-layer]') && (el.closest(busy) || hasText(el))) over = true;
      }
      mascot.classList.toggle('is-over-content', over);
    }
    function onScroll() {
      dimMascot();
      if (!badge || badge.hidden) return;
      const r = badge.getBoundingClientRect();
      const pinned = [...document.querySelectorAll(bottomBars + ',.toast.show')];
      if (scrollY) pinned.push(...document.querySelectorAll('.topbar,.ck-top,.float-tools,.custom-tabs'));
      if (mascot) pinned.push(mascot);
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
    // 載入時吉祥物還在進場、慣性捲動停下來時不一定有 scroll 事件：每半秒再看一次它底下有沒有字（很輕：16 個點）
    const dimTimer = mascot ? setInterval(() => { if (!document.hidden) dimMascot(); }, 500) : 0;
    if (mascot) { mascot.addEventListener('animationend', dimMascot); mascot.addEventListener('load', dimMascot, true); }
    return () => {
      clearInterval(dimTimer);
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
  function render({ settings }) {
    if (!storefront) return;
    const root = document.documentElement;
    stopPlacement?.();
    stopPlacement = undefined;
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
    if (design.decorations.length) append(document.body, weather(ev.theme, design));
    const thumb = document.querySelector('.home') && design.posterSpots.includes('home') && design.posters[0];
    const showEntry = !document.querySelector('.event-page') && (design.ribbon || thumb);
    if (design.decorations.length || showEntry) {
      const overlay = document.createElement('div');
      overlay.className = 'holiday-overlay';
      overlay.dataset.intensity = design.intensity;
      append(document.body, overlay);
      const signature = signatureOf(ev.theme, design.decorations);
      const mascot = signature && stamp(signature);
      if (mascot) {
        mascot.classList.add('holiday-mascot');
        overlay.append(mascot);
      }
      if (design.decorations.length) {
        const edges = document.createElement('div');
        edges.className = 'holiday-edges';
        edges.setAttribute('aria-hidden', 'true');
        const ordered = [signature, ...design.decorations.filter(id => id !== signature)].filter(Boolean);
        ordered.forEach((id, i) => {
          const el = stamp(id);
          el.style.setProperty('--n', i);
          edges.append(el);
        });
        overlay.append(edges);
      }
      const badge = showEntry && entryBadge(ev, design, thumb);
      if (badge) overlay.append(badge);
      stopPlacement = placeArt(overlay, badge, mascot);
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
