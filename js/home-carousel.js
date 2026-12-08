// Shared fixed-size carousel. A page may provide an editable fallback image or its own hero.
(() => {
  let controller, signature, original;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const canHover = matchMedia('(any-hover: hover)');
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
  function eventCard(hero, eager, row = {}, preview = false) {
    const card = make(hero.href && !preview ? 'a' : 'div', 'holiday-card');
    if (hero.href && !preview) card.href = hero.href;
    const src = row.image || hero.image;
    const display = row.display || 'auto';
    const autoAspect = display === 'auto' && !row.image;
    card.classList.toggle('wide-art', !!src && (display === 'full' || (display === 'auto' && !!row.image)));
    card.classList.toggle('art-pending', !!src && autoAspect);
    card.style.setProperty('--holiday-accent', hero.accent || 'var(--trim)');
    const art = make('span', 'holiday-hero-art');
    const copy = make('span', 'holiday-copy');
    const kicker = make('span', 'holiday-kicker');
    kicker.textContent = 'SEASONAL EDITION';
    const title = make('strong', '');
    title.textContent = hero.title;
    if (hero.id && !preview) NTC.markRecord(title, 'event', hero.id, hero.titleField, hero.titleField === 'title' ? '首頁海報標題' : '活動名稱');
    card.classList.toggle('holiday-long-title', [...hero.title].length > 16);
    const detail = make('span', 'holiday-detail');
    if (hero.price != null) {
      const before = make('del', ''), price = make('b', '');
      before.textContent = 'NT' + NTC.money(hero.listPrice);
      price.textContent = 'NT' + NTC.money(hero.price);
      detail.classList.add('holiday-price');
      detail.append(price, before);
      card.setAttribute('aria-label', hero.title + '，原價 ' + before.textContent + '，活動價 ' + price.textContent + (hero.href ? '，選購商品' : ''));
    } else {
      if (preview) detail.textContent = '選購活動商品';
      else NTC.setCopy(detail, 'home.event-offer', '活動優惠連結', '選購活動商品');
      card.setAttribute('aria-label', hero.title + (hero.href ? '・選購活動商品' : ''));
    }
    copy.append(kicker, title, detail);
    card.append(art, copy);
    if (src) {
      const img = imageOf(art, src, '', eager);
      const assess = () => {
        if (!img.naturalWidth) return;
        if (autoAspect) card.classList.toggle('wide-art', img.naturalWidth >= 2 * img.naturalHeight);
        if (!card.classList.contains('wide-art')) card.style.setProperty('--poster-image', 'url(' + JSON.stringify(img.currentSrc || img.src) + ')');
        card.classList.remove('art-pending');
      };
      img.addEventListener('load', assess);
      img.addEventListener('error', () => {
        // Broken artwork must not leave an empty slide or an invisible link.
        card.classList.remove('art-pending', 'wide-art');
        art.hidden = true;
        img.remove();
      });
      if (img.complete) assess();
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
      (!s.start || s.start <= day) && (!s.end || s.end >= day) &&
      (s.type !== 'event' || s.eventId === hero?.id));
    const nextSignature = JSON.stringify([hero, banners, edit]);
    if (signature === nextSignature && controller) { delete document.documentElement.dataset.heroPending; return; }
    controller?.destroy();
    signature = nextSignature;
    original ||= slot.querySelector('[data-carousel-fallback], :scope > [data-edit-img]');
    const slides = [];
    function add(content, label, kind, id) {
      const slide = make('div', 'home-slide');
      slide.dataset.kind = kind;
      slide.dataset.label = label;
      if (id) slide.dataset.id = id;
      slide.append(content); slides.push(slide);
    }
    banners.forEach((banner, i) => {
      let href = banner.link;
      if (banner.linkType === 'event' && hero && href === NTCEventOffer.eventLink(hero.id)) href = hero.href;
      const label = banner.alt || (banner.type === 'event' ? hero.title : '首頁橫幅 ' + (i + 1));
      if (banner.type === 'event') {
        const offer = { ...hero, href };
        add(eventCard(offer, !slides.length, banner), label, 'event', banner.id);
      } else {
        const content = make(href ? 'a' : 'div', 'owner-banner');
        if (href) content.href = href;
        imageOf(content, banner.image, label, !slides.length);
        add(content, label, 'owner', banner.id);
      }
    });
    // The fallback is never stored as a row and cannot resurrect a deleted row.
    if (!slides.length && !original) {
      // Optional carousel: reveal the page's own hero, without changing its layout.
      slot.replaceChildren();
      slot.hidden = true;
      slot.removeAttribute('role');
      slot.removeAttribute('aria-roledescription');
      slot.removeAttribute('aria-label');
      slot.removeAttribute('tabindex');
      delete slot.dataset.index;
      slot.dataset.ready = '';
      delete document.documentElement.dataset.heroPending;
      controller = { destroy() {} };
      return;
    }
    if (!slides.length) {
      original.classList.add('home-slide-image');
      original.draggable = false;
      original.loading = 'eager';
      NTC.applySite(undefined, original);
      add(original, 'N.T Cookie × N.T Canelé', 'original');
    }
    const view = make('div', 'home-slide-view');
    const nav = make('div', 'home-slide-nav');
    const dots = make('div', 'home-slide-dots');
    dots.setAttribute('role', 'group'); dots.setAttribute('aria-label', '選擇輪播圖片');
    nav.append(dots);
    nav.style.setProperty('--dot-count', slides.length);
    const status = make('span', 'sr-only'); status.setAttribute('role', 'status');
    slot.replaceChildren(view, status);
    slot.hidden = false;
    view.append(...slides);
    if (edit && banners.length) {
      const manage = make('a', 'home-slide-manage');
      manage.href = 'admin.html?tab=settings&section=home-carousel';
      manage.textContent = '管理首頁輪播';
      view.append(manage);
    }
    view.append(nav);
    slot.setAttribute('role', 'region');
    slot.setAttribute('aria-roledescription', 'carousel');
    slot.setAttribute('aria-label', slot.dataset.carouselLabel || '首頁精選');
    slot.tabIndex = slides.length > 1 ? 0 : -1;
    slot.dataset.ready = '';
    let active = 0, timeout, settle, pointer, blockedClick = 0;
    let hovered = canHover.matches && slot.matches(':hover'), focused = false, inView = true, dead = false;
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
      if (multi && nav.scrollWidth > nav.clientWidth) {
        const dot = dots.children[active];
        nav.scrollLeft = dot.offsetLeft - (nav.clientWidth - dot.offsetWidth) / 2;
      }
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
      if (!multi || motion.matches || edit || hovered || focused || pointer || !inView || document.hidden || dead) return;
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
    nav.hidden = !multi;
    slides[0]?.querySelector('img')?.setAttribute('loading', 'eager');
    reset(); sync();
    if (multi) {
      // Touch-only WebKit can synthesize a mouse enter when a finger lifts.
      on(slot, 'pointerenter', e => { if (e.pointerType === 'mouse' && canHover.matches) { hovered = true; schedule(); } });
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
      function begin(id, x, y, type, target) {
        blockedClick = 0;
        pointer = { id, x, y, type, dx: 0, dir: 0, dragging: false, vertical: false, draggable: view.contains(target) && !target.closest('.home-slide-nav, .home-slide-manage') };
        schedule();
      }
      function move(x, y, claim) {
        if (!pointer?.draggable || pointer.vertical) return;
        const dx = x - pointer.x, dy = y - pointer.y;
        if (!pointer.dragging) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
          if (Math.abs(dy) >= Math.abs(dx)) { pointer.vertical = true; return; }
        }
        // Only a horizontal gesture may prevent native scrolling or capture the pointer.
        if (!claim()) return;
        if (!pointer.dragging) { pointer.dragging = true; reset(); }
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
      }
      function finish(commit) {
        if (!pointer) return;
        const drag = pointer;
        if (drag.dragging) {
          blockedClick = performance.now() + 400;
          if (commit && Math.abs(drag.dx) >= Math.min(55, view.clientWidth * .14)) {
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
      }
      // WKWebView can hand a finger gesture off to its native scroll recognizer
      // and cancel the PointerEvent stream. Handle fingers via Touch Events;
      // keep Pointer Events for mouse/pen so the two streams never double-swipe.
      on(slot, 'touchstart', e => {
        if (edit || e.touches.length !== 1 || pointer) return;
        const t = e.changedTouches[0];
        if (t) begin(t.identifier, t.clientX, t.clientY, 'touch', e.target);
      }, { passive: true });
      on(window, 'touchstart', e => {
        if (pointer?.type === 'touch' && e.touches.length > 1) finish(false);
      }, { passive: true });
      const changedTouch = e => Array.from(e.changedTouches).find(t => t.identifier === pointer?.id);
      on(view, 'touchmove', e => {
        if (pointer?.type !== 'touch') return;
        if (e.touches.length !== 1 || !e.cancelable) { finish(false); return; }
        const t = changedTouch(e);
        if (t) move(t.clientX, t.clientY, () => { e.preventDefault(); return true; });
      }, { passive: false });
      on(slot, 'touchend', e => {
        if (pointer?.type !== 'touch' || !changedTouch(e)) return;
        if (pointer.dragging && e.cancelable) e.preventDefault();
        finish(true);
      }, { passive: false });
      on(slot, 'touchcancel', e => {
        if (pointer?.type === 'touch' && changedTouch(e)) finish(false);
      });
      on(slot, 'pointerdown', e => {
        if (edit || e.pointerType === 'touch' || !e.isPrimary || e.button !== 0 || pointer) return;
        begin(e.pointerId, e.clientX, e.clientY, e.pointerType, e.target);
      });
      on(window, 'pointermove', e => {
        if (pointer?.type === 'touch' || !pointer || e.pointerId !== pointer.id) return;
        move(e.clientX, e.clientY, () => {
          if (!pointer.dragging) try { view.setPointerCapture(e.pointerId); } catch { /* Pointer may already have been cancelled. */ }
          return true;
        });
      });
      const finishPointer = e => {
        if (pointer && pointer.type !== 'touch' && e.pointerId === pointer.id) finish(e.type === 'pointerup');
      };
      on(window, 'pointerup', finishPointer);
      on(window, 'pointercancel', finishPointer);
      on(view, 'lostpointercapture', e => { if (e.target === view) finishPointer(e); });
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
  window.NTCHomeCarousel = { mount, eventCard };
})();
