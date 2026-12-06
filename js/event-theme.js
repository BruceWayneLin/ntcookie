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
    '.pcard,.cm-card,.ckd-card,.store-collections > li,.cat-grid > li,.cartbar,.cm-bar,.ckd-bar,.ck-bar',
  ].join(',');
  function firstScreen(replacedIcon) {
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
        if (node === replacedIcon) return NodeFilter.FILTER_REJECT;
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
  function findRoom(zones, obstacles, w, h, horizontalGap = 1) {
    const pad = 1;
    for (const z of zones) {
      if (z.right - z.left < w + 2 * horizontalGap || z.bottom - z.top < h + 2 * pad) continue;
      const walls = obstacles.filter(o => o.right > z.left && o.left < z.right &&
        o.bottom > z.top && o.top < z.bottom).sort((a,b) => a.left - b.left);
      const rows = new Set([z.top, ...walls.map(o => o.bottom).filter(y => y > z.top)]);
      for (const top of [...rows].sort((a,b) => a - b)) {
        if (top + pad * 2 + h > z.bottom) break;
        let x = z.left;
        for (const o of walls) {
          if (o.top >= top + h + 2 * pad || o.bottom <= top) continue;
          if (o.left - x >= w + 2 * horizontalGap) break;
          x = Math.max(x, o.right);
        }
        if (x + w + 2 * horizontalGap <= z.right) return { left: x + horizontalGap, top: top + pad, right: x + horizontalGap + w, bottom: top + pad + h };
      }
    }
  }
  function entryBadge(ev, design, signature, thumb) {
    const badge = document.createElement('div');
    badge.className = 'holiday-entry';
    if (signature) badge.append(stamp(signature));
    const label = document.createElement('div');
    label.className = 'holiday-caption';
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
        poster.append(caption);
      }
      label.append(poster);
    }
    if (design.ribbon) {
      const current = !!document.querySelector('.event-page');
      const link = document.createElement(current ? 'span' : 'a');
      link.className = 'event-ribbon';
      if (!current) link.href = 'event.html';
      const name = ribbonLabel({ ...ev, design });
      link.title = name;
      link.textContent = name;
      if (!current) link.setAttribute('aria-label', name + '・查看活動');
      label.append(link);
    }
    if (label.childElementCount) badge.append(label);
    return badge;
  }
  function placeCompactBadge(badge, zones, obstacles, viewport) {
    const art = badge.querySelector('.holiday-motif');
    if (!art) return;
    badge.dataset.shape = 'paired';
    const size = art.getBoundingClientRect();
    const labels = [...badge.querySelectorAll('.holiday-caption > *')].reverse();
    // The cream corners of the ingredients illustration meet the plain gaps
    // at different heights. Keep the label and thumbnail beside the art,
    // allowing the unpainted space between them to follow the paper edge.
    for (const zone of zones) {
      const drawing = findRoom([zone], obstacles, size.width, size.height)
        || (art.dataset.motif === 'moustache' && findRoom([zone], obstacles, size.width, size.height, 0));
      if (!drawing) continue;
      const occupied = [drawing];
      for (const label of labels) {
        const r = label.getBoundingClientRect();
        const nearby = {
          left: Math.max(0, drawing.left - r.width - 8), top: Math.max(0, drawing.top - r.height - 8),
          right: Math.min(viewport.right, drawing.right + r.width + 8),
          bottom: Math.min(viewport.bottom, drawing.bottom + r.height + 8),
        };
        const room = findRoom([nearby], obstacles.concat(occupied), r.width, r.height);
        if (!room) break;
        occupied.push(room);
        label.style.setProperty('--label-x', room.left - drawing.left + 'px');
        label.style.setProperty('--label-y', room.top - drawing.top + 'px');
      }
      if (occupied.length === labels.length + 1) {
        obstacles.push(...occupied.slice(1));
        return drawing;
      }
    }
  }
  // The home search glyph is ornamental. A signature can take its place
  // without changing the field, placeholder, submit button or banner boxes.
  function searchBadge(badge, glyph) {
    if (!glyph || !badge.querySelector('.holiday-motif')) return;
    badge.dataset.shape = 'search';
    const { viewport, obstacles } = firstScreen(glyph);
    const form = glyph.parentElement.getBoundingClientRect();
    const field = glyph.parentElement.querySelector('input').getBoundingClientRect();
    const left = { left: 0, right: field.left, top: Math.max(0, form.top + scrollY - 12),
      bottom: Math.min(viewport.bottom, form.bottom + scrollY + 12) };
    const r = badge.getBoundingClientRect();
    const room = findRoom([left], obstacles, r.width, r.height);
    if (!room) return;
    const poster = badge.querySelector('a:has(img)');
    let posterRoom;
    if (poster) {
      if (poster.querySelector('span')) return;
      const size = poster.getBoundingClientRect();
      const right = { ...left, left: glyph.parentElement.querySelector('button').getBoundingClientRect().right, right: viewport.right };
      const spot = findRoom([right, viewport], obstacles.concat(room), size.width, size.height);
      if (!spot) return;
      poster.style.setProperty('--label-x', spot.left - room.left + 'px');
      poster.style.setProperty('--label-y', spot.top - room.top + 'px');
      posterRoom = spot;
    }
    return { room, posterRoom };
  }
  function placeLinks(badge, zones, obstacles) {
    const label = badge.querySelector('.event-ribbon');
    const poster = badge.querySelector('a:has(img)');
    if (!label || !poster) return;
    badge.dataset.shape = 'links';
    const r = label.getBoundingClientRect();
    const origin = findRoom(zones, obstacles, r.width, r.height);
    if (!origin) return;
    const photo = poster.getBoundingClientRect();
    const next = findRoom(zones, obstacles.concat(origin), photo.width, photo.height);
    if (!next) return;
    poster.style.setProperty('--label-x', next.left - origin.left + 'px');
    poster.style.setProperty('--label-y', next.top - origin.top + 'px');
    obstacles.push(next);
    return origin;
  }
  function placeArt(badge, accents) {
    let frame;
    const glyph = document.querySelector('.home-search > svg');
    const layers = [badge, ...accents];
    function fit() {
      frame = 0;
      if (glyph) glyph.removeAttribute('data-holiday-glyph');
      const { viewport, pockets, obstacles } = firstScreen();
      const place = (el, rect) => {
        el.hidden = !rect;
        if (rect) {
          el.style.left = rect.left + 'px';
          el.style.top = rect.top + 'px';
          obstacles.push(rect);
        }
      };
      badge.hidden = false;
      const zones = [...pockets, viewport];
      let room;
      for (const shape of ['row','stack','compact','seal','ticket']) {
        badge.dataset.shape = shape;
        const { width, height } = badge.getBoundingClientRect();
        room = findRoom(zones, obstacles, width, height);
        if (room) break;
      }
      if (!room) room = placeCompactBadge(badge, zones, obstacles, viewport);
      if (!room && glyph) {
        const search = searchBadge(badge, glyph);
        if (search) {
          room = search.room;
          glyph.setAttribute('data-holiday-glyph', '');
          if (search.posterRoom) obstacles.push(search.posterRoom);
        }
      }
      if (!room && badge.querySelector('.holiday-caption')) {
        // Keep event navigation available even when a custom design leaves
        // no empty rectangle large enough for a signature.
        for (const shape of ['label','vertical-label']) {
          badge.dataset.shape = shape;
          const { width, height } = badge.getBoundingClientRect();
          room = findRoom(zones, obstacles, width, height);
          if (room) break;
        }
      }
      if (!room) room = placeLinks(badge, zones, obstacles);
      place(badge, room);
      // Optional stamps use verified artwork backgrounds and outer gutters.
      for (const [i, el] of accents.entries()) {
        el.hidden = false;
        const { width, height } = el.getBoundingClientRect();
        const gutter = (viewport.right - 760) / 2;
        const side = i % 2 === 0 ? viewport.right - gutter : 0;
        const edge = { left: side + gutter * .35, right: side + gutter - 8,
          top: viewport.bottom * (.22 + (i % 5) * .13), bottom: viewport.bottom };
        const candidates = gutter >= 120 ? [edge, ...pockets] : pockets;
        place(el, findRoom(candidates, obstacles, width, height));
      }
      onScroll();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(fit);
    }
    function onScroll() {
      const stuck = scrollY ? Array.from(document.querySelectorAll('.topbar,.ck-top,.cm-bar,.cartbar,.ckd-bar,.ck-bar'), el => el.getBoundingClientRect()) : [];
      for (const el of layers) {
        const paint = ['paired','links','search'].includes(el.dataset.shape) ? [el, ...el.querySelectorAll('.holiday-caption > *')] : [el];
        const covered = paint.some(part => {
          const r = part.getBoundingClientRect();
          return stuck.some(b => r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom);
        });
        el.style.visibility = covered ? 'hidden' : '';
      }
    }
    const observer = new MutationObserver(records => {
      if (records.some(r => !r.target.parentElement?.closest('[data-season-layer]') && !r.target.closest?.('[data-season-layer]'))) schedule();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class','hidden','src','data-edit-own','open','style'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    document.addEventListener('load', schedule, true);
    document.fonts?.addEventListener('loadingdone', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', onScroll, { passive: true });
    fit();
    return () => {
      if (glyph) glyph.removeAttribute('data-holiday-glyph');
      observer.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('load', schedule, true);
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
    if (design.decorations.length || design.ribbon || thumb) {
      const overlay = document.createElement('div');
      overlay.className = 'holiday-overlay';
      overlay.dataset.intensity = design.intensity;
      append(document.body, overlay);
      const primary = (defaults[ev.theme] || defaults.sale)[0];
      const signature = design.ribbon || thumb || design.decorations.includes(primary) ? primary : design.decorations[0];
      const badge = entryBadge(ev, design, signature, thumb);
      overlay.append(badge);
      const accents = design.decorations.filter(id => id !== signature).map(id => {
        const el = stamp(id);
        el.classList.add('holiday-accent');
        overlay.append(el);
        return el;
      });
      stopPlacement = placeArt(badge, accents);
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
