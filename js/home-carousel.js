// One fixed-size hero. Reparent the original image, never copy or replace its edit hook.
(() => {
  let controller, signature;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const interval = 5000;
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  function imageOf(parent, src, alt, eager) {
    const img = make('img', 'home-slide-image');
    img.alt = alt; img.draggable = false;
    img.loading = eager ? 'eager' : 'lazy';
    img.decoding = 'async';
    if (eager) img.fetchPriority = 'high';
    if (eager) img.src = NTC.asset(src);
    else img.dataset.slideSrc = NTC.asset(src);
    parent.append(img);
    return img;
  }
  function prepare(slide, eager = false) {
    const img = slide?.querySelector('img');
    if (!img) return;
    if (eager) img.loading = 'eager';
    if (img.dataset.slideSrc) {
      img.src = img.dataset.slideSrc;
      delete img.dataset.slideSrc;
    }
  }
  function eventCard(hero, eager) {
    const card = make('a', 'holiday-card');
    card.href = hero.href;
    card.style.setProperty('--holiday-accent', hero.accent || 'var(--trim)');
    const art = make('span', 'holiday-hero-art');
    const copy = make('span', 'holiday-copy');
    const kicker = make('span', 'holiday-kicker');
    kicker.textContent = 'SEASONAL EDITION';
    const title = make('strong', '');
    title.textContent = hero.title;
    if (hero.id) NTC.markRecord(title, 'event', hero.id, hero.titleField, hero.titleField === 'title' ? '首頁海報標題' : '活動名稱');
    card.classList.toggle('holiday-long-title', [...hero.title].length > 16);
    const detail = make('span', 'holiday-detail');
    if (hero.price != null) {
      const before = make('del', ''), price = make('b', '');
      before.textContent = 'NT' + NTC.money(hero.listPrice);
      price.textContent = 'NT' + NTC.money(hero.price);
      detail.classList.add('holiday-price');
      detail.append(before, ' → ', price);
      card.setAttribute('aria-label', hero.title + '，原價 ' + before.textContent + '，活動價 ' + price.textContent + '，選購商品');
    } else {
      NTC.setCopy(detail, 'home.event-offer', '活動優惠連結', '選購活動商品');
      card.setAttribute('aria-label', hero.title + '・選購活動商品');
    }
    copy.append(kicker, title, detail);
    card.append(art, copy);
    if (hero.image) {
      const img = imageOf(art, hero.image, '', eager);
      const assess = () => card.classList.toggle('wide-art', !NTC.editRequested() && img.naturalWidth / img.naturalHeight >= 2.5);
      img.addEventListener('load', assess);
      if (img.complete) assess();
      // Prefer a genuinely wide event banner, not a crop of a portrait poster.
      if (hero.banner && hero.banner !== hero.image) {
        const candidate = new Image();
        candidate.onload = () => {
          if (candidate.naturalWidth / candidate.naturalHeight >= 2.5) img.src = candidate.src;
        };
        candidate.src = NTC.asset(hero.banner);
      }
    } else if (hero.motif) {
      art.classList.add('holiday-hero-motif');
      art.innerHTML = NTCEventTheme.icon(hero.motif);
      art.setAttribute('aria-hidden', 'true');
    } else art.hidden = true;
    return card;
  }

  function mount(slot, hero, home = {}) {
    if (!slot) return;
    const edit = NTC.editRequested();
    const day = NTCEventTheme.today();
    const banners = (Array.isArray(home.slides) ? home.slides : []).filter(s => s.enabled !== false &&
      (!s.start || s.start <= day) && (!s.end || s.end >= day));
    const showOriginal = edit || home.showOriginal !== false;
    const nextSignature = JSON.stringify([hero, banners, showOriginal, edit]);
    if (signature === nextSignature && controller) { delete document.documentElement.dataset.heroPending; return; }
    controller?.destroy();
    signature = nextSignature;
    const original = slot.querySelector('[data-edit-img="home.hero"]');
    const originalSlide = make('div', 'home-slide original-slide');
    originalSlide.append(original);
    original.draggable = false;
    original.loading = 'lazy';
    const slides = [];
    function add(content, label, kind) {
      const slide = make('div', 'home-slide');
      slide.dataset.kind = kind;
      slide.dataset.label = label;
      slide.append(content); slides.push(slide);
    }
    if (hero) add(eventCard(hero, true), hero.title, 'event');
    banners.forEach((banner, i) => {
      let href = banner.link;
      if (banner.linkType === 'event' && hero && href === 'shop.html?event=' + hero.id) href = hero.href;
      const content = make(href ? 'a' : 'div', 'owner-banner');
      if (href) content.href = href;
      const label = banner.alt || '首頁橫幅 ' + (i + 1);
      imageOf(content, banner.image, label, !slides.length);
      add(content, label, 'owner');
    });
    if (showOriginal) {
      originalSlide.dataset.kind = 'original';
      originalSlide.dataset.label = 'N.T Cookie × N.T Canelé';
      slides.push(originalSlide);
    } else { originalSlide.hidden = true; originalSlide.inert = true; }
    const view = make('div', 'home-slide-view');
    const dots = make('div', 'home-slide-dots');
    dots.setAttribute('role', 'group'); dots.setAttribute('aria-label', '選擇輪播圖片');
    const status = make('span', 'sr-only'); status.setAttribute('role', 'status');
    const play = make('button', 'home-slide-play'); play.type = 'button';
    slot.replaceChildren(view, dots, status);
    view.append(...slides);
    if (!showOriginal) view.append(originalSlide);
    if (!slides.length) {
      const empty = make('div', 'home-slide-empty'); empty.textContent = 'N.T Cookie × N.T Canelé';
      view.append(empty);
    }
    slot.setAttribute('role', 'region');
    slot.setAttribute('aria-roledescription', 'carousel');
    slot.setAttribute('aria-label', '首頁精選');
    slot.tabIndex = slides.length > 1 ? 0 : -1;
    slot.dataset.ready = '';
    let active = 0, timeout, settle, pointer, blockedClick = 0;
    let hovered = matchMedia('(hover: hover)').matches && slot.matches(':hover'), focused = false, inView = true, dead = false, paused = false;
    const cleanup = [];
    const on = (target, type, callback, options) => {
      target.addEventListener(type, callback, options);
      cleanup.push(() => target.removeEventListener(type, callback, options));
    };
    const wrap = i => (i + slides.length) % slides.length;
    const multi = slides.length > 1;
    const position = (slide, offset, opacity = 1) => {
      slide.style.transform = motion.matches ? 'none' : 'translate3d(' + offset + '%,0,0)';
      slide.style.opacity = opacity;
    };
    const expose = (slide, visible) => {
      slide.style.visibility = visible ? 'visible' : 'hidden';
      slide.style.transition = 'none';
    };
    function sync() {
      slides.forEach((slide, i) => {
        slide.inert = i !== active;
        slide.setAttribute('aria-hidden', String(i !== active));
        slide.dataset.active = String(i === active);
        if (multi) dots.children[i].setAttribute('aria-current', String(i === active));
      });
      slot.dataset.index = String(active);
      // Promote only the next image; the remainder keep native lazy loading.
      prepare(slides[active], true);
      if (multi) prepare(slides[wrap(active + 1)], true);
    }
    function reset() {
      clearTimeout(settle);
      slides.forEach((slide, i) => {
        expose(slide, i === active);
        position(slide, 0, i === active ? 1 : 0);
      });
    }
    function schedule() {
      clearTimeout(timeout);
      slot.classList.remove('home-playing');
      if (!multi || motion.matches || edit || paused || hovered || focused || pointer || !inView || document.hidden || dead) return;
      // Restart the calm progress indicator together with the 5-second dwell.
      void dots.offsetWidth;
      slot.classList.add('home-playing');
      timeout = setTimeout(() => go(wrap(active + 1), 1), interval);
    }
    function go(to, direction, manual = false) {
      if (!multi || to === active) { reset(); schedule(); return; }
      const old = slides[active], incoming = slides[to];
      prepare(incoming, true);
      const hadDrag = pointer?.dragging;
      if (!hadDrag) {
        reset(); expose(incoming, true);
        position(incoming, direction * 100, motion.matches ? 0 : 1);
      }
      // Make the starting transform observable before snapping to the new slide.
      void view.offsetWidth;
      old.style.transition = incoming.style.transition = motion.matches ? 'opacity 160ms ease' : 'transform 360ms cubic-bezier(.22,.7,.25,1)';
      position(old, -direction * 100, motion.matches ? 0 : 1);
      position(incoming, 0, 1);
      if (old.contains(document.activeElement)) slot.focus({ preventScroll: true });
      active = to; sync();
      if (manual) status.textContent = (active + 1) + ' / ' + slides.length + '，' + incoming.dataset.label;
      clearTimeout(settle); settle = setTimeout(reset, motion.matches ? 170 : 380);
      schedule();
    }
    slides.forEach((slide, i) => {
      slide.setAttribute('role', 'group');
      slide.setAttribute('aria-roledescription', 'slide');
      slide.setAttribute('aria-label', (i + 1) + ' / ' + slides.length + '，' + slide.dataset.label);
      if (!multi) return;
      const button = make('button', 'home-slide-dot'); button.type = 'button';
      button.setAttribute('aria-label', '顯示第 ' + (i + 1) + ' 張：' + slide.dataset.label);
      button.onclick = () => go(i, i > active ? 1 : -1, true);
      dots.append(button);
    });
    if (multi) {
      const updatePlay = () => {
        play.hidden = motion.matches || edit;
        play.textContent = paused ? '▶' : 'Ⅱ';
        play.setAttribute('aria-label', paused ? '播放輪播' : '暫停輪播');
      };
      play.addEventListener('click', () => { paused = !paused; updatePlay(); schedule(); });
      dots.append(play);
      updatePlay();
      on(motion, 'change', updatePlay);
    }
    dots.hidden = !multi;
    slides[0]?.querySelector('img')?.setAttribute('loading', 'eager');
    reset(); sync();
    if (multi) {
      on(slot, 'pointerenter', e => { if (e.pointerType === 'mouse') { hovered = true; schedule(); } });
      on(slot, 'pointerleave', e => { if (e.pointerType === 'mouse') { hovered = false; schedule(); } });
      on(slot, 'focusin', e => { focused = e.target.matches(':focus-visible'); schedule(); });
      on(slot, 'focusout', e => { focused = !!e.relatedTarget?.matches(':focus-visible') && slot.contains(e.relatedTarget); schedule(); });
      on(slot, 'keydown', e => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        focused = true;
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        go(wrap(active + dir), dir, true);
      });
      on(view, 'dragstart', e => e.preventDefault());
      on(slot, 'pointerdown', e => {
        if (edit || !e.isPrimary || e.button !== 0) return;
        pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dir: 0, dragging: false, draggable: view.contains(e.target) };
        schedule();
      });
      on(window, 'pointermove', e => {
        if (!pointer || e.pointerId !== pointer.id || !pointer.draggable) return;
        const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
        if (!pointer.dragging && Math.abs(dx) < 8) return;
        if (!pointer.dragging && Math.abs(dy) > Math.abs(dx)) { pointer = null; schedule(); return; }
        if (!pointer.dragging) { pointer.dragging = true; try { view.setPointerCapture(e.pointerId); } catch { /* Pointer may already have been cancelled. */ } reset(); }
        pointer.dx = dx;
        const dir = dx < 0 ? 1 : -1;
        if (pointer.dir !== dir) { reset(); pointer.dir = dir; }
        if (!motion.matches) {
          const percent = Math.max(-100, Math.min(100, dx / view.clientWidth * 100));
          const neighbor = slides[wrap(active + dir)];
          prepare(neighbor, true);
          expose(neighbor, true); position(neighbor, dir * 100 + percent);
          position(slides[active], percent);
        }
      });
      const finish = e => {
        if (!pointer || e.pointerId !== pointer.id) return;
        const drag = pointer;
        if (drag.dragging) {
          blockedClick = performance.now() + 400;
          if (e.type === 'pointerup' && Math.abs(drag.dx) >= Math.min(55, view.clientWidth * .14)) {
            if (motion.matches) pointer = null;
            go(wrap(active + drag.dir), drag.dir, true);
          } else if (!motion.matches && drag.dir) {
            // A short drag settles back to the current slide, without inertia.
            const current = slides[active], neighbor = slides[wrap(active + drag.dir)];
            current.style.transition = neighbor.style.transition = 'transform 220ms ease-out';
            position(current, 0); position(neighbor, drag.dir * 100);
            clearTimeout(settle); settle = setTimeout(reset, 240);
          } else reset();
        }
        pointer = null; schedule();
      };
      on(window, 'pointerup', finish);
      on(window, 'pointercancel', finish);
      // Touch begins with implicit capture on the tapped child. Moving capture
      // to the viewport emits a bubbling loss on that child; the drag is still
      // active and must only finish if the viewport itself loses capture.
      on(view, 'lostpointercapture', e => { if (e.target === view) finish(e); });
      on(view, 'click', e => { if (performance.now() < blockedClick) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
      on(document, 'visibilitychange', schedule);
      on(motion, 'change', () => { reset(); schedule(); });
      const io = new IntersectionObserver(([entry]) => { inView = entry.intersectionRatio >= .3; schedule(); }, { threshold: [.3] });
      io.observe(slot); cleanup.push(() => io.disconnect());
    }
    schedule();
    delete document.documentElement.dataset.heroPending;
    controller = { destroy() { dead = true; clearTimeout(timeout); clearTimeout(settle); cleanup.forEach(fn => fn()); } };
  }
  window.NTCHomeCarousel = { mount };
})();
