/* product grids drawn inside the design + add-to-cart sheets */
(function () {
  const { esc, money, asset } = NTC;
  const U = (n) => `calc(${n} * var(--u))`;

  // design coordinates (px of the designer's canvas) for each row shape
  const LAYOUT = {
    meringue: {
      top: 6, gap: 11, bottom: 6,
      rows: { 3: { h: 454, kind: 'small', slots: [[18, 304], [326, 298], [626, 300]] }, 2: { h: 471, kind: 'wide', slots: [[18, 450], [474, 453]] }, 1: { h: 471, kind: 'wide', slots: [[245, 450]] } },
      split(n) { if (n <= 2) return [n]; const r = []; let left = n; while (left > 4) { r.push(3); left -= 3; } if (left === 4) r.push(2, 2); else r.push(left); return r; },
    },
    canele: {
      top: 2, gap: 4, bottom: 4,
      rowH: (i) => (i === 0 ? 259 : 248),
      slots: [[32, 288], [325, 274], [604, 275], [882, 285]],
      split(n) { const r = []; for (let i = 0; i < n; i += 4) r.push(Math.min(4, n - i)); return r; },
    },
  };

  const originalPrice = p => p.listPrice ?? (p.cardPrice === p.price ? p.cardListPrice : null);
  const productPrice = (p, qty = 1) => NTC.priceHtml(p.price, originalPrice(p), qty, p.category === 'topup' ? 'NT' : '');

  // Units also come from custom categories. Share a caption wherever that unit occurs.
  const unitHtml = unit => {
    if (!unit) return '';
    const key = [...unit].map(c => c.codePointAt(0).toString(16)).join('-');
    return NTC.inlineCopy('product.unit-' + key, '商品單位・' + unit, unit);
  };

  const priceLabel = p => {
    const original = originalPrice(p);
    const prefix = p.category === 'topup' ? 'NT' : '';
    return (original == null ? '' : `原價 ${prefix}${money(original)}，活動價 `) + prefix + money(p.price);
  };

  function bakedOk(p, kind) {
    if (originalPrice(p) != null) return false;
    if (!p.card || p.cardName !== p.name) return false;
    if (p.cardPrice != null && p.cardPrice !== p.price) return false;
    if (kind && p.cardKind && p.cardKind !== kind) return false;
    return true;
  }

  function cardHtml(p, cat, w, h, kind) {
    const labelSize = Math.min(kind === 'small' ? 33 : 36, (w - 24) / ([...p.name].length + (p.icon ? 1.8 : 0)));
    const inner = bakedOk(p, kind)
      ? `<img class="baked" src="${esc(asset(p.card))}" alt="" loading="lazy"><span class="se-baked-name" ${NTC.productAttrs(p)} hidden>${esc(p.name)}</span>`
      : cat === 'canele'
        ? `<div class="dyn"><div class="ph" style="height:${U(h - 59)}"><img src="${esc(asset(p.photo || p.card))}" alt="" loading="lazy"></div>
             <div class="nm" ${NTC.productAttrs(p)} style="top:${U(h - 52)};height:${U(44)};font-size:${U(30)}">${p.icon ? `<img src="${esc(asset(p.icon))}" alt="">` : ''}${esc(p.name)}</div></div>`
        : `<div class="dyn"><div class="ph${!p.photo && p.card ? ' from-card' : ''}" style="height:${U(kind === 'small' ? 298 : 313)}"><img src="${esc(asset(p.photo || p.card))}" alt="" loading="lazy"></div>
             <div class="nm" ${NTC.productAttrs(p)} style="top:${U(kind === 'small' ? 318 : 334)};height:${U(48)};font-size:${U(labelSize)}">${esc(p.name)}${p.icon ? `<img src="${esc(asset(p.icon))}" alt="">` : ''}</div>
             <div class="pr" style="top:${U(kind === 'small' ? 378 : 394)};height:${U(54)};font-size:${U(38)}">${productPrice(p)}<small>/ ${unitHtml(p.unit || '罐')}</small><i></i></div></div>`;
    const so = p.soldOut ? '<div class="so"><span data-edit="product.sold" data-edit-label="售完">售完</span></div>' : '';
    const label = `${p.name}${cat === 'canele' ? ' 單一口味禮盒' : ''} ${priceLabel(p)}／${p.unit || ''}${p.soldOut ? '（售完）' : ''}`;
    return `<button type="button" class="pcard" data-id="${esc(p.id)}" aria-label="${esc(label)}" style="width:${U(w)};height:${U(h)}">${inner}${cat === 'canele' && originalPrice(p) != null ? `<span class="grid-offer">${productPrice(p)}</span>` : ''}${so}<span class="qty-badge" hidden></span></button>`;
  }

  NTC.renderGrid = (el, cat, products) => {
    const L = LAYOUT[cat];
    const rows = products.length ? L.split(products.length) : [];
    let y = L.top; let i = 0; let html = '';
    rows.forEach((n, r) => {
      const shape = cat === 'meringue' ? L.rows[n] : { h: L.rowH(r), slots: L.slots };
      const h = shape.h;
      for (let k = 0; k < n; k++, i++) {
        const [x, w] = shape.slots[k];
        html += cardHtml(products[i], cat, w, h, shape.kind).replace('style="', `style="left:${U(x)};top:${U(y)};`);
      }
      y += h + (r < rows.length - 1 ? L.gap : 0);
    });
    y += L.bottom;
    if (!rows.length) { html = '<p style="position:absolute;inset:0;display:grid;place-items:center;margin:0;font:700 16px var(--serif);color:var(--ink2)" data-edit="product.empty" data-edit-label="目前沒有上架的口味，敬請期待">目前沒有上架的口味，敬請期待</p>'; y = 300; }
    el.style.height = U(y);
    el.innerHTML = html;
    el.querySelectorAll('.pcard').forEach((b) => b.addEventListener('click', () => {
      const p = products.find((x) => x.id === b.dataset.id);
      if (p.soldOut) { NTC.toastHtml(NTC.copyParts('product.sold-notice')`「${p.name}」目前售完，下次請早 ♡`); return; }
      cat === 'canele' ? NTC.openCaneleSingle(p) : NTC.openProduct(p);
    }));
    const badges = () => el.querySelectorAll('.pcard').forEach((b) => {
      const q = NTC.cart.qtyOf(b.dataset.id); const s = b.querySelector('.qty-badge');
      s.hidden = !q; s.textContent = q ? `×${q}` : '';
    });
    badges(); document.addEventListener('ntc:cart', badges);
  };

  function added(html) { NTC.toastHtml(html); NTC.refreshCart(); }

  // Plain catalog cards used by the category and custom-order pages.
  NTC.renderProductList = (grid, products) => {
    grid.innerHTML = products.map((p) => `<li><button type="button" class="cat-card${p.soldOut ? ' sold' : ''}" data-id="${esc(p.id)}"
      aria-label="${esc(`${p.name} ${priceLabel(p)}／${p.unit}${p.soldOut ? '（售完）' : ''}`)}">
      <span class="cat-ph">${p.photo ? `<img src="${esc(asset(p.photo))}" alt="" loading="lazy">` : ''}</span>
      <span class="cat-nm" ${NTC.productAttrs(p)}>${esc(p.name)}</span>
      <span class="cat-pr">${productPrice(p)}<small> / ${unitHtml(p.unit)}</small></span>
      ${p.soldOut ? '<span class="cat-so"><span data-edit="product.sold" data-edit-label="售完">售完</span></span>' : ''}<span class="cat-qty" hidden></span></button></li>`).join('');
    const cards = grid.querySelectorAll('.cat-card');
    cards.forEach((card, i) => card.addEventListener('click', () => {
      const p = products[i];
      if (p.soldOut) return NTC.toastHtml(NTC.copyParts('product.sold-notice')`「${p.name}」目前售完，下次請早 ♡`);
      NTC.openProduct(p);
    }));
    const badges = () => cards.forEach((card) => {
      const qty = NTC.cart.qtyOf(card.dataset.id);
      const badge = card.querySelector('.cat-qty');
      badge.hidden = !qty;
      badge.textContent = qty ? `×${qty}` : '';
    });
    badges();
    document.addEventListener('ntc:cart', badges);
  };

  // ---- simple products
  NTC.openProduct = (p) => {
    const topup = p.category === 'topup';
    const { el, close } = NTC.sheet(`
      <div class="hero"><img src="${esc(asset(p.photo || p.card))}" alt="">
        <div><h2 ${NTC.productAttrs(p)}>${esc(p.name)}</h2><div class="price">${productPrice(p)} <small>/ ${unitHtml(p.unit || '罐')}</small></div><p class="sub" style="margin:8px 0 0" ${NTC.productAttrs(p, 'desc')} ${p.desc ? '' : 'data-edit-empty hidden'}>${esc(p.desc)}</p></div></div>
      <form${topup ? ' novalidate' : ''}>
        ${topup ? `<p class="sub" id="topup-note"><nt-copy data-edit="product.topup-start" data-edit-label="補差額說明開頭">請先在 </nt-copy><a href="${esc(NTC.chatUrl('您好，我想確認補差額的金額'))}" data-edit="product.topup-line" data-edit-label="補差額聯絡連結">LINE</a><nt-copy data-edit="product.topup-note" data-edit-label=" 跟店家確認金額，再填入要補的差額。"> 跟店家確認金額，再填入要補的差額。</nt-copy><strong data-edit="product.topup-warning" data-edit-label="未經確認請勿直接下單。">未經確認請勿直接下單。</strong></p>
          <div class="field">
            <span><label for="topup-amount" data-edit="product.topup-amount" data-edit-label="補差額金額">補差額金額</label>（<span id="topup-range">${NTC.copyParts('product.amount-range')`金額範圍 ${1}–${NTC.topupMax} 元`}</span>）</span>
            <input id="topup-amount" type="number" inputmode="numeric" min="1" max="${NTC.topupMax}" step="1" data-edit="product.topup-hint" data-edit-label="例如 150" data-edit-placeholder placeholder="例如 150" aria-describedby="topup-range topup-note topup-error" required>
            <p class="err" id="topup-error" aria-live="polite"></p>
          </div>`
          : '<div class="row" style="margin:6px 0 16px"><span style="font-weight:700" data-edit="product.quantity" data-edit-label="數量">數量</span><span class="sp"></span><div class="qty"></div></div>'}
        <button type="submit" class="btn block add"><nt-copy data-edit="product.add" data-edit-label="加入購物車">加入購物車</nt-copy><span class="tt"></span></button>
      </form>`);
    const tt = el.querySelector('.tt');
    const showTotal = (qty) => { tt.innerHTML = qty ? '・' + productPrice(p, qty) : ''; };
    const input = el.querySelector('input');
    const error = el.querySelector('#topup-error');
    function validateAmount() {
      const amount = input.valueAsNumber;
      let message = '';
      if (!input.validity.valid || !Number.isInteger(amount)) {
        message = NTC.copyParts('product.invalid-amount')`請輸入 1 到 ${NTC.topupMax} 之間的整數金額，例如 150。`;
      } else if (NTC.cart.qtyOf(p.id) + amount > NTC.topupMax) {
        message = NTC.copyParts('product.amount-limit')`加上購物車內的補差額後，總金額最多為 ${NTC.topupMax} 元。請調整金額。`;
      }
      if (error.innerHTML !== message) error.innerHTML = message;
      input.setAttribute('aria-invalid', String(!!message));
      showTotal(message ? 0 : amount);
      return !message;
    }
    let stepper;
    if (topup) {
      input.oninput = validateAmount;
    } else {
      stepper = NTC.stepper(el.querySelector('.qty'), { value: 1, onChange: showTotal });
      showTotal(stepper.value);
    }
    el.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      if (topup && !validateAmount()) { input.focus(); return; }
      const qty = topup ? input.valueAsNumber : stepper.value;
      el.querySelector('.add').disabled = true;
      NTC.cart.add({ type: 'product', productId: p.id, qty });
      close();
      added(topup ? NTC.copyParts('product.add-topup')`已加入補差額 ${money(qty)}` : NTC.copyParts('product.added')`已加入 ${p.name} ×${qty}`);
    };
  };

  // ---- 可麗露 single-flavour box
  NTC.openCaneleSingle = async (p) => {
    const cat = await NTC.catalog(); const min = cat.settings.canele.singleMinBoxes || 1;
    const boxNote = NTC.boxShippingNote(cat.settings);
    const { el, close } = NTC.sheet(`
      <div class="hero"><img src="${esc(asset(p.photo || p.card))}" alt="">
        <div><h2 ${NTC.productAttrs(p)}>${esc(p.name)}</h2><p class="sub" style="margin:2px 0 8px"><nt-copy data-edit="product.single-note" data-edit-label="單一口味禮盒內容與配送說明">單一口味禮盒・每盒 6 顆・皆為相同口味<br>❄️ 冷凍宅配寄送</nt-copy>${boxNote ? '・' + boxNote : ''}</p>
        <div class="price">${productPrice(p)} <small data-edit="product.per-box" data-edit-label="禮盒價格單位">/ 盒</small></div></div></div>
      <div class="row" style="margin:6px 0 16px"><span style="font-weight:700" data-edit="product.boxes" data-edit-label="盒數">盒數</span><span class="note">${NTC.copyParts('product.box-min')`（${min} 盒起訂）`}</span><span class="sp"></span><div class="qty"></div></div>
      <button class="btn block add"><nt-copy data-edit="product.add-sum" data-edit-label="加入購物車・">加入購物車・</nt-copy><span class="tt"></span></button>
      <button class="btn block ghost mix" style="margin-top:10px" data-edit="product.mix-link" data-edit-label="想要多種口味？改選綜合口味禮盒 ›">想要多種口味？改選綜合口味禮盒 ›</button>`);
    const tt = el.querySelector('.tt');
    const st = NTC.stepper(el.querySelector('.qty'), { value: min, min, onChange: (v) => (tt.innerHTML = productPrice(p, v)) });
    tt.innerHTML = productPrice(p, st.value);
    el.querySelector('.add').onclick = () => { NTC.cart.add({ type: 'product', productId: p.id, qty: st.value }); close(); added(NTC.copyParts('product.added-box')`已加入 ${p.name} 禮盒 ×${st.value}`); };
    el.querySelector('.mix').onclick = () => { close(); setTimeout(() => NTC.openAssorted([p.id]), 270); };
  };

  NTC.openCanelePicker = async () => {
    const cat = await NTC.catalog(); const fl = cat.products.filter((p) => p.category === 'canele');
    const { el, close } = NTC.sheet(`<h2 data-edit="product.single" data-edit-label="單一口味禮盒">單一口味禮盒</h2><p class="sub" data-edit="product.choose-note" data-edit-label="每盒 6 顆・皆為相同口味。請選一種口味：">每盒 6 顆・皆為相同口味。請選一種口味：</p>
      <div class="chips">${fl.map((p) => `<button class="chip" data-id="${esc(p.id)}" ${p.soldOut ? 'disabled' : ''}>${p.icon ? `<img src="${esc(asset(p.icon))}" alt="">` : ''}<nt-copy ${NTC.productAttrs(p)}>${esc(p.name)}</nt-copy> <b>${productPrice(p)}</b>${p.soldOut ? NTC.inlineCopy('product.sold-option', '（售完）', '（售完）') : ''}</button>`).join('')}</div>`);
    el.querySelectorAll('.chip').forEach((c) => (c.onclick = () => { close(); setTimeout(() => NTC.openCaneleSingle(fl.find((p) => p.id === c.dataset.id)), 270); }));
  };

  // ---- 可麗露 assorted box builder
  NTC.openAssorted = async (pre = []) => {
    const cat = await NTC.catalog(); const s = cat.settings.canele;
    const fl = cat.products.filter((p) => p.category === 'canele');
    let mode = s.modes[0]; let chosen = pre.filter((id) => fl.some((p) => p.id === id && !p.soldOut));
    const { el, close } = NTC.sheet(`
      <h2><nt-copy data-edit="product.mix" data-edit-label="綜合禮盒名稱">綜合口味禮盒 </nt-copy><span class="price" style="font-size:20px">${NTC.priceHtml(s.assortedPrice, s.assortedListPrice)} <small data-edit="product.per-box" data-edit-label="禮盒價格單位">/ 盒</small></span></h2>
      <p class="sub"><nt-copy data-edit="product.mix-note" data-edit-label="綜合禮盒起訂量與配送說明">手工製作，每種口味最低製作量為 6 顆，因此綜合禮盒設有最低訂購盒數。❄️ 冷凍宅配寄送。</nt-copy>${NTC.boxShippingNote(cat.settings)}</p>
      <div class="modes">${s.modes.map((m) => `<button type="button" class="opt" data-m="${m.id}"><span class="dot"></span><span class="t">${NTC.copyParts('product.mix-options')`任選 ${m.flavors} 種`}<small>${NTC.copyParts('product.mix-detail')`每種口味 ${m.each} 顆，共 ${m.flavors * m.each} 顆・${m.minBoxes} 盒起訂`}</small></span></button>`).join('')}</div>
      <div class="row" style="margin:6px 0 8px"><b data-edit="product.pick" data-edit-label="選口味">選口味</b><span class="sp"></span><span class="note cnt"></span></div>
      <div class="chips fl">${fl.map((p) => `<button type="button" class="chip" data-id="${esc(p.id)}" ${p.soldOut ? 'disabled' : ''}>${p.icon ? `<img src="${esc(asset(p.icon))}" alt="">` : ''}<nt-copy ${NTC.productAttrs(p)}>${esc(p.name)}</nt-copy>${p.soldOut ? NTC.inlineCopy('product.sold-option', '（售完）', '（售完）') : ''}</button>`).join('')}</div>
      <div class="row" style="margin:16px 0"><span style="font-weight:700" data-edit="product.boxes" data-edit-label="盒數">盒數</span><span class="note minnote"></span><span class="sp"></span><div class="qty"></div></div>
      <button class="btn block add" disabled><nt-copy data-edit="product.add-sum" data-edit-label="加入購物車・">加入購物車・</nt-copy><span class="tt"></span></button>`);
    const tt = el.querySelector('.tt');
    const st = NTC.stepper(el.querySelector('.qty'), { value: mode.minBoxes, min: mode.minBoxes, onChange: () => paint() });
    const paint = () => {
      el.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', o.dataset.m === mode.id));
      if (chosen.length > mode.flavors) chosen = chosen.slice(0, mode.flavors);
      el.querySelectorAll('.fl .chip').forEach((c) => {
        const on = chosen.includes(c.dataset.id); c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', on);
      });
      el.querySelector('.cnt').innerHTML = NTC.copyParts('product.selected')`已選 ${chosen.length} / ${mode.flavors}`;
      el.querySelector('.minnote').innerHTML = NTC.copyParts('product.box-min')`（${mode.minBoxes} 盒起訂）`;
      tt.innerHTML = NTC.priceHtml(s.assortedPrice, s.assortedListPrice, st.value);
      el.querySelector('.add').disabled = chosen.length !== mode.flavors;
    };
    el.querySelectorAll('.opt').forEach((o) => (o.onclick = () => { // each set starts at its own minimum (3 → 6 → back to 3)
      if (o.dataset.m === mode.id) return;
      mode = s.modes.find((m) => m.id === o.dataset.m); st.setMin(1); st.set(mode.minBoxes, true); st.setMin(mode.minBoxes); paint();
    }));
    el.querySelectorAll('.fl .chip').forEach((c) => (c.onclick = () => {
      const id = c.dataset.id;
      if (chosen.includes(id)) chosen = chosen.filter((x) => x !== id);
      else if (chosen.length < mode.flavors) chosen.push(id);
      else NTC.toastHtml(NTC.copyParts('product.flavor-limit')`最多選 ${mode.flavors} 種，先取消一種再選`);
      paint();
    }));
    el.querySelector('.add').onclick = () => {
      NTC.cart.add({ type: 'canele-assorted', mode: mode.id, flavors: [...chosen], qty: st.value }); close();
      added(NTC.copyParts('product.added-mix')`已加入綜合口味禮盒 ×${st.value}`);
    };
    paint();
  };

  // ---- menu sheet (☰)
  NTC.openMenu = () => {
    const row = ([u, t, attrs, caption]) => {
      const url = new URL(u, location.href);
      const key = url.searchParams.get('g') || url.pathname.split('/').pop().replace('.html', '');
      return `<a class="opt" href="${esc(u)}" style="text-decoration:none"><span class="t" ${attrs ?? NTC.copyAttrs('menu.' + key, '選單・' + t)}>${caption ?? esc(t)}</span><span class="r">›</span></a>`;
    };
    const fixed = [['custom.html', '客製造型餅乾（詢問報價）'], ['canele.html', 'N.T Canelé 可麗露專區'], ['meringue.html', '馬林糖一口酥']];
    const { el } = NTC.sheet(`<h2 data-edit="product.menu" data-edit-label="選單">選單</h2><div style="margin-top:12px">${row([NTC.HOME, '首頁'])}
      <div id="menu-shop">${[['cookies.html?g=character', '卡通・收涎造型餅乾'], ['cookies.html?g=birthday', '慶生・抓週造型餅乾'], ...fixed].map(row).join('')}</div>
      ${[['reserve.html', '預約／訂購（選日期）'], ['cart.html', '購物車'], ['orders.html', '我的訂單']].map(row).join('')}
      <a class="opt" href="${NTC.chatUrl('您好，我想詢問')}" style="text-decoration:none"><span class="t" data-edit="product.menu-line" data-edit-label="聯絡客服（LINE 聊天）">聯絡客服（LINE 聊天）</span><span class="r">›</span></a></div>`);
    // what the shop sells follows the live catalog: every cookie group with something on sale, then the product lines the owner opened herself (admin → 商品 → ＋ 新增分類)
    NTC.catalog().then((c) => {
      const box = el.querySelector('#menu-shop'); if (!box) return; // 11-23 j: the shop's own list, in her order, hidden ones left out
      const entries = NTC.shopTiles(c.settings, c.products).filter(NTC.tileShown).map(t => {
        if (t.kind === 'cookie') return [t.href, t.name, '', NTC.groupTitleHtml(t)];
        const attrs = t.kind === 'line' ? NTC.recordAttrs('category', t.id, 'name', '分類名稱') : NTC.copyAttrs('menu.' + t.key, '選單・' + t.name);
        return [t.href, NTC.tileLabel(t), attrs];
      });
      box.innerHTML = entries.map(row).join('');
    }).catch(() => {});
    return el;
  };
  // 馬林糖兩種包裝的名稱：頁面上「選擇包裝」那兩顆（第一顆＝罐、第二顆＝包）和大包裝橫幅上的字，照店主在後台設定的換掉
  NTC.applyPackNames = (settings) => {
    const p = settings && settings.packs; const nav = document.querySelector('.pack-nav'); if (!p || !nav) return;
    [...nav.children].forEach((el, i) => {
      const kind = i ? 'bag' : 'jar'; const pack = p[kind];
      if (!pack) return;
      const key = 'meringue.' + kind;
      NTC.setCopy(el.querySelector('nt-copy'), key, '包裝名稱', pack.name);
      const note = el.querySelector('span');
      NTC.setCopy(note, key + '-note', '包裝說明', pack.note);
      note.hidden = !note.textContent;
      if (pack.extra) {
        const extra = el.querySelector('small') || el.appendChild(document.createElement('small'));
        NTC.setCopy(extra, key + '-extra', '包裝補充說明', pack.extra);
      }
    });
    const weight = document.querySelector('.bag-banner-weight');
    if (weight && p.bag) NTC.setCopy(weight, 'meringue.weight', '大包裝橫幅文字', `${p.bag.name} ${p.bag.note}`.trim());

  };
  if (document.querySelector('.pack-nav')) NTC.catalog().then((c) => NTC.applyPackNames(c.settings)).catch(() => {});
  NTC.back = () => { if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) history.back(); else location.href = NTC.HOME; };
})();
