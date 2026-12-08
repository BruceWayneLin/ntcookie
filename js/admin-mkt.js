/* 後台「行銷」分頁（11-30 v2）：成交、來客、客人在哪裡停下來、熱賣商品、搜尋、客人。圖表都是自己畫的 SVG／格子，不用外部套件（LINE 裡也快）。
   資料：GET /admin/stats?month=YYYY-MM（server/index.mjs marketingStats）。 */
(function () {
  const { esc, money, asset } = NTC;
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const pct = (x) => (!isFinite(x) ? '—' : (x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0) + '%');
  const rate = (a, b) => (b ? a / b : 0);
  const SRC = { line: 'LINE', ig: 'Instagram', fb: 'Facebook', google: 'Google 搜尋', threads: 'Threads', other: '其他網站', direct: '直接打開／書籤' };
  const DEV = { line: 'LINE 裡打開', mobile: '手機瀏覽器', desktop: '電腦' };
  const PAY = { linepay: 'LINE Pay', ecpay: '信用卡', transfer: '銀行轉帳', other: '其他' };
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  const thisMonth = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7);
  const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  let month = ''; let data = null; let CW = 640; // 圖的寬度＝畫面上實際的寬度（字才不會被縮得很小）

  // ---------- 小工具：漲跌、迷你折線
  function delta(now, before, fmt, label) {
    if (!before) return `<small class="mk-d">${now ? `${esc(label)}沒有` : '&nbsp;'}</small>`;
    const d = (now - before) / before; const flat = Math.abs(d) < 0.005;
    return `<small class="mk-d ${flat ? '' : d > 0 ? 'up' : 'down'}" title="${esc(label)}：${esc(fmt(before))}">${flat ? '持平' : `${d > 0 ? '▲' : '▼'} ${pct(Math.abs(d))}`}<span>${esc(label)} ${esc(fmt(before))}</span></small>`;
  }
  function spark(vals) {
    if (vals.filter((v) => v).length < 3) return ''; // 有資料的日子太少，畫出來只是一條斜線
    const max = Math.max(...vals) || 1; const w = 100; const h = 26; const step = w / (vals.length - 1);
    const pts = vals.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`);
    return `<svg class="mk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="M0,${h} L${pts.join(' L')} L${w},${h} Z" class="a"/><path d="M${pts.join(' L')}" class="l"/></svg>`;
  }
  const kpi = (label, value, sub, sp) => `<div class="kpi"><span>${label}</span><b>${value}</b>${sub || ''}${sp || ''}</div>`;

  // ---------- 圖：每天的折線（來逛）和長條（成交金額）
  const dailyReadout = (daily, fmt) => `<label class="mk-readout"><span>單日明細</span><select>
    ${daily.map(d => `<option>${esc(fmt(d))}</option>`).join('')}</select></label>`;
  function lineChart(daily, key, fmt) {
    const W = CW; const H = 170; const L = 34; const R = 8; const T = 10; const B = 22;
    const vals = daily.map((d) => d[key]); const max = Math.max(1, ...vals); const nice = niceMax(max);
    const x = (i) => L + (daily.length < 2 ? (W - L - R) / 2 : (i * (W - L - R)) / (daily.length - 1)); const y = (v) => T + (H - T - B) * (1 - v / nice);
    const path = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(nice * f)}" y2="${y(nice * f)}" class="g"/><text x="${L - 6}" y="${y(nice * f) + 4}" class="ax" text-anchor="end">${num(nice * f)}</text>`).join('');
    const ticks = daily.map((d, i) => (showTick(daily, i) ? `<text x="${x(i)}" y="${H - 6}" class="ax" text-anchor="middle">${md(d.day)}</text>` : '')).join('');
    const colW = (W - L - R) / Math.max(1, daily.length);
    const hits = daily.map((d, i) => `<rect x="${(x(i) - colW / 2).toFixed(1)}" y="${T}" width="${colW.toFixed(1)}" height="${H - T - B}" class="hit" data-x="${x(i).toFixed(1)}" data-y="${y(vals[i]).toFixed(1)}" data-tip="${esc(fmt(d))}"/>`).join('');
    return `<div class="mk-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每天的趨勢">${grid}
      <path d="${path} L${x(vals.length - 1)},${y(0)} L${x(0)},${y(0)} Z" class="area"/><path d="${path}" class="line"/>
      ${vals.length <= 1 ? `<circle cx="${x(0)}" cy="${y(vals[0] || 0)}" r="4" class="dot"/>` : ''}
      <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/><circle class="cross-dot" r="4.5" cx="0" cy="0" style="display:none"/>${ticks}${hits}</svg>${dailyReadout(daily, fmt)}</div>`;
  }
  function barChart(daily, key, fmt) {
    const W = CW; const H = 150; const L = 44; const R = 8; const T = 10; const B = 22;
    const vals = daily.map((d) => d[key]); const nice = niceMax(Math.max(1, ...vals));
    const n = Math.max(1, daily.length); const slot = (W - L - R) / n; const bw = Math.max(2, Math.min(18, slot - 2));
    const y = (v) => T + (H - T - B) * (1 - v / nice);
    const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(nice * f)}" y2="${y(nice * f)}" class="g"/><text x="${L - 6}" y="${y(nice * f) + 4}" class="ax" text-anchor="end">${f ? '$' + short(nice * f) : '0'}</text>`).join('');
    const bars = daily.map((d, i) => { const cx = L + slot * i + slot / 2; const h = y(0) - y(vals[i]);
      return `${vals[i] ? `<path class="bar" d="${roundTop(cx - bw / 2, y(vals[i]), bw, h)}"/>` : ''}<rect class="hit" x="${(L + slot * i).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${H - T - B}" data-tip="${esc(fmt(d))}"/>`; }).join('');
    const ticks = daily.map((d, i) => (showTick(daily, i) ? `<text x="${L + slot * i + slot / 2}" y="${H - 6}" class="ax" text-anchor="middle">${md(d.day)}</text>` : '')).join('');
    return `<div class="mk-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每天的金額">${grid}${bars}${ticks}</svg>${dailyReadout(daily, fmt)}</div>`;
  }
  const showTick = (daily, i) => i === 0 || i === daily.length - 1 || ((+daily[i].day.slice(8)) % 7 === 1 && daily.length - 1 - i >= 3); // 最後一天前面三天內不放，免得疊在一起
  const roundTop = (x, y, w, h) => { const r = Math.min(4, w / 2, h); return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`; };
  const niceMax = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p; return 10 * p; };
  const short = (v) => (v >= 10000 ? (v / 10000).toFixed(v % 10000 ? 1 : 0) + '萬' : num(v));

  // ---------- 圖：漏斗
  function funnelChart(f) {
    const top = Math.max(1, f[0].n);
    return `<div class="mk-funnel">${f.map((s, i) => {
      const w = Math.max(4, (s.n / top) * 100); const prev = i ? f[i - 1].n : 0; const lost = i ? prev - s.n : 0;
      return `${i ? `<div class="mk-fstep">${prev ? `<span>往下走 ${pct(rate(s.n, prev))}</span>${lost > 0 ? `<em>流失 ${num(lost)}</em>` : ''}` : ''}</div>` : ''}
        <div class="mk-frow" data-tip="${esc(`${s.label}：${num(s.n)} 次（全部來逛的 ${pct(rate(s.n, top))}）`)}"><span class="lb">${esc(s.label)}</span><span class="tr"><i style="width:${w.toFixed(1)}%"></i></span><b>${num(s.n)}</b></div>`;
    }).join('')}</div>`;
  }

  // ---------- 圖：星期 × 時段 熱度
  function heatmap(heat) {
    const max = Math.max(1, ...heat.flat());
    const cells = heat.map((row, d) => `<span class="wd">${WEEK[d]}</span>${row.map((n, h) => `<i style="--k:${n ? (0.12 + 0.88 * n / max).toFixed(2) : 0}" data-tip="${esc(`星期${WEEK[d]} ${h}:00–${h + 1}:00：來逛 ${n} 次`)}"></i>`).join('')}`).join('');
    const hours = `<span></span>${Array.from({ length: 24 }, (_, h) => `<b>${h % 6 === 0 ? h : ''}</b>`).join('')}`;
    return `<div class="mk-heat" role="img" aria-label="星期幾、幾點來逛的熱度">${cells}${hours}</div>
      <div class="mk-legend"><span>少</span><span class="ramp"></span><span>多</span></div>
      <label class="mk-readout"><span>時段明細</span><select>${heat.map((row, d) => `<optgroup label="星期${WEEK[d]}">
        ${row.map((n, h) => `<option>星期${WEEK[d]} ${h}:00–${h + 1}:00・來逛 ${num(n)} 次</option>`).join('')}</optgroup>`).join('')}</select></label>`;
  }

  // ---------- 表：一欄附長條
  function barTable(rows, cols) {
    const max = Math.max(1, ...rows.map((r) => r.bar));
    return `<div class="mk-table-scroll"><table class="mk-tbl"><thead><tr>${cols.map((c, i) => `<th${i ? '' : ' class="l"'}>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.cls || ''}">
      <td class="l"><span class="nm">${r.label}</span><span class="mini"><i style="width:${(r.bar / max * 100).toFixed(1)}%"></i></span></td>${r.cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const hbars = (rows) => { const max = Math.max(1, ...rows.map((r) => r.n)); return `<div class="hb">${rows.map((r) => `<span>${esc(r.label)}</span><span class="bar" data-tip="${esc(r.tip || `${r.label}：${num(r.n)}`)}"><i style="--w:${(r.n / max * 100).toFixed(1)}%"></i></span><span class="v">${r.v || num(r.n)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>`).join('')}</div>`; };

  // ---------- 重點：用白話把數字講出來
  function insights(m) {
    const out = []; const T = m.traffic; const f = m.funnel; const S = m.sales; const LS = m.lastSame;
    if (T.visits >= 5) {
      let worst = null; for (let i = 1; i < f.length; i++) { const lost = f[i - 1].n - f[i].n; if (f[i - 1].n && (!worst || lost > worst.lost)) worst = { i, r: lost / f[i - 1].n, lost }; } // 流失最多「人次」的那一步
      if (worst && worst.lost > 0) out.push(['🚪', `最多人在「${f[worst.i - 1].label} → ${f[worst.i].label}」這一步離開：${pct(worst.r)}（${num(worst.lost)} 次）。${worst.i === 1 ? '首頁／商店頁可以把熱賣商品放更前面。' : worst.i === 2 ? '商品頁看了沒加購：照片、價格、最少片數說明可以再清楚一點。' : worst.i === 3 ? '加了購物車卻沒打開：可以在加購後更明顯地提示「去結帳」。' : '打開購物車卻沒送出：檢查運費、日期、付款方式是不是讓人卡住。'}`]);
      const src = m.sources.filter((s) => s.visits >= 10).sort((a, b) => rate(b.order, b.visits) - rate(a.order, a.visits))[0];
      if (src && src.order) out.push(['📣', `「${SRC[src.id] || src.id}」來的客人最會下單：下單率 ${pct(rate(src.order, src.visits))}（${num(src.visits)} 次來逛）。`]);
      const big = m.sources[0]; if (big) out.push(['👀', `來逛最多的管道是「${SRC[big.id] || big.id}」，佔 ${pct(rate(big.visits, T.visits))}。`]);
      let hot = null; m.heat.forEach((row, d) => row.forEach((n, h) => { if (!hot || n > hot.n) hot = { d, h, n }; }));
      if (hot && hot.n >= 2) out.push(['⏰', `最多人來逛的時段是星期${WEEK[hot.d]} ${hot.h}:00 左右：發 IG、LINE 推播可以挑這前後。`]);
    }
    const top = m.rank.products[0]; if (top) out.push(['🏆', `賣最好的是「${top.name}」：${num(top.qty)} ${top.unit || ''}，${money(top.amount)}。`]);
    const zero = m.searches.filter((x) => !x.found); if (zero.length) out.push(['🔍', `有人搜尋卻找不到：${zero.slice(0, 4).map((x) => `「${x.q}」`).join('')}。可以把這些字加進商品的「搜尋關鍵字」，或考慮做這些商品。`]);
    if (LS && LS.sales.paidAmount && S.paidAmount) { const d = (S.paidAmount - LS.sales.paidAmount) / LS.sales.paidAmount; out.push([d >= 0 ? '📈' : '📉', `成交金額比上個月${LS.partial ? '同期' : ''}${d >= 0 ? '多' : '少'} ${pct(Math.abs(d))}。`]); }
    if (m.customers.buyers >= 3) out.push(['💝', `${num(m.customers.buyers)} 位客人下單，其中 ${num(m.customers.returning)} 位是回頭客（${pct(rate(m.customers.returning, m.customers.buyers))}）。`]);
    return out;
  }

  // ---------- 下載 CSV（Excel 打得開）
  function csv(m) {
    const rows = [['日期', '來逛次數', '訂單數', '訂單金額', '已付款金額'], ...m.daily.map((d) => [d.day, d.visits, d.orders, d.amount, d.paid]), [],
      ['商品', '種類', '數量', '金額', '訂單數'], ...m.rank.products.map((p) => [p.name, p.kind, p.qty, p.amount, p.orders]), [],
      ['來源', '來逛', '加購', '下單'], ...m.sources.map((s) => [SRC[s.id] || s.id, s.visits, s.cart, s.order]), [],
      ['頁面', '看過', '在這頁離開', '離開率'], ...m.pages.map((p) => [p.name, p.visits, p.exits, (p.exitRate * 100).toFixed(1) + '%'])];
    const text = '﻿' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = `N.T行銷報表-${m.month}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- 提示框（滑過／點一下）
  let tip = null; let scrollWired = false;
  function wireTips(root) {
    tip ||= Object.assign(document.createElement('div'), { className: 'mk-tip', role: 'tooltip' }); if (!tip.isConnected) document.body.appendChild(tip);
    const hide = () => { tip.style.display = 'none'; root.querySelectorAll('.cross,.cross-dot').forEach((x) => (x.style.display = 'none')); };
    const showFor = (el, ev) => {
      tip.textContent = el.dataset.tip; tip.style.display = 'block';
      const r = el.getBoundingClientRect(); const px = ev && ev.clientX != null && ev.type !== 'focusin' ? ev.clientX : r.left + r.width / 2; const py = ev && ev.clientY != null && ev.type !== 'focusin' ? ev.clientY : r.top;
      const tw = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - tw - 8, px - tw / 2)) + 'px'; tip.style.top = Math.max(8, py - tip.offsetHeight - 12) + 'px';
      const svg = el.ownerSVGElement; if (svg && el.dataset.x) { const c = svg.querySelector('.cross'); const d = svg.querySelector('.cross-dot');
        c.setAttribute('x1', el.dataset.x); c.setAttribute('x2', el.dataset.x); c.style.display = ''; d.setAttribute('cx', el.dataset.x); d.setAttribute('cy', el.dataset.y); d.style.display = ''; }
    };
    root.addEventListener('pointermove', (e) => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && root.contains(el)) showFor(el, e); else hide(); });
    root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    // 手機：點一下就顯示（再點別的地方就收起來）
    root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; const el = e.target.closest && e.target.closest('[data-tip]'); if (el && root.contains(el)) showFor(el, e); else hide(); });
    root.querySelectorAll('[data-tip]').forEach((el) => { if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0'); });
    root.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) showFor(el, e); });
    root.addEventListener('focusout', hide);
    if (!scrollWired) { scrollWired = true; window.addEventListener('scroll', () => { if (tip) tip.style.display = 'none'; }, { passive: true }); }
  }

  async function render(app, stillHere) {
    month ||= thisMonth();
    if (!data || data.month !== month) {
      app.innerHTML = '<div class="spinner"></div>';
      try { data = await NTC.api('/admin/stats?month=' + month); } catch (e) { app.innerHTML = `<div class="panel"><p class="note">${esc(e.message)}</p></div>`; return; }
      if (!stillHere()) return;
    }
    CW = Math.max(300, Math.min(720, Math.round((app.clientWidth || 640) - 34)));
    const m = data; const S = m.sales; const T = m.traffic; const LS = m.lastSame; const [yy, mm] = m.month.split('-');
    const cmp = LS.partial ? `上月同期` : `上個月`;
    const f = m.funnel; const top = Math.max(1, f[0].n);
    const worstPage = [...m.pages].filter((p) => p.exits >= 3 && !['order', 'orders', 'contact'].includes(p.id)).sort((a, b) => b.exits - a.exits || b.exitRate - a.exitRate)[0];
    const kindRows = Object.entries(m.rank.kinds || {}).sort((a, b) => b[1].amount - a[1].amount);
    const kindTotal = kindRows.reduce((a, [, x]) => a + x.amount, 0);
    const payRows = Object.entries(m.rank.pay || {}).sort((a, b) => b[1].n - a[1].n);
    const ins = insights(m);
    const C = m.customers;
    const srcRows = (list, names) => list.map((s) => ({ label: esc(names[s.id] || s.id), bar: s.visits, cells: [num(s.visits), pct(rate(s.cart, s.visits)), `<b>${pct(rate(s.order, s.visits))}</b>`] }));
    app.innerHTML = `<div class="mk">
      <div class="mk-month"><button id="mk-prev" aria-label="上個月">‹</button><b>${yy} 年 ${+mm} 月</b><button id="mk-next" aria-label="下個月" ${m.month >= thisMonth() ? 'disabled' : ''}>›</button></div>
      ${LS.partial ? `<p class="mk-cap">這個月 1–${m.days} 日；▲▼ 跟上個月同一段日子（1–${LS.days} 日）比</p>` : ''}

      <div class="panel"><h2>成交</h2>
        <div class="kpis">
          ${kpi('實收金額（已扣退款）', money(S.paidAmount), delta(S.paidAmount, LS.sales.paidAmount, money, cmp), spark(m.daily.map((d) => d.paid)))}
          ${kpi('成交筆數', `${num(S.paid)} 筆`, delta(S.paid, LS.sales.paid, (n) => n + ' 筆', cmp))}
          ${kpi('平均每筆', money(S.avg), delta(S.avg, LS.sales.avg, money, cmp))}
          ${kpi('下單率', T.visits ? pct(m.conversion) : '—', delta(m.conversion, LS.conversion, pct, cmp))}
          ${kpi('全部訂單（含未付款）', `${num(S.live)} 筆`, `<small class="mk-d">${money(S.liveAmount)}</small>`, spark(m.daily.map((d) => d.orders)))}
          ${kpi('<span class="status-pill" data-status="pending">還沒付款</span>', `${num(S.unpaid)} 筆`,
            `<small class="mk-d">${money(S.unpaidAmount)}${S.cancelled ? ` <span class="status-pill" data-status="cancelled">取消 ${num(S.cancelled)} 筆</span>` : ''}${S.refunded ? ` <span class="status-pill" data-status="refunded">退款 ${num(S.refunded)} 筆</span>` : ''}</small>`)}
        </div>
        <div class="mk-sub">每天的訂單金額</div>
        ${barChart(m.daily, 'amount', (d) => `${md(d.day)}　訂單 ${d.orders} 筆・${money(d.amount)}（已付款 ${money(d.paid)}）`)}
        ${kindRows.length ? `<div class="grid-2"><div><div class="mk-sub">各類商品下單金額</div>${hbars(kindRows.map(([k, x]) => ({ label: k, n: x.amount, v: money(x.amount), sub: pct(rate(x.amount, kindTotal)), tip: `${k}：${money(x.amount)}，${num(x.qty)} 件` })))}</div>
          <div><div class="mk-sub">付款方式</div>${hbars(payRows.map(([k, x]) => ({ label: PAY[k] || k, n: x.n, v: `${num(x.n)} 筆`, sub: money(x.amount) })))}</div></div>` : ''}
        <p class="note mk-foot">只算客人的訂單（店家自己下的測試單不算），以下單日期算月份。下單率＝有送出訂單的來逛 ÷ 來逛次數。</p>
      </div>

      ${ins.length ? `<details class="panel mk-ins"><summary>本月重點 <small>${ins.length} 則</small></summary>
        <ul>${ins.map(([, t]) => `<li><p>${esc(t)}</p></li>`).join('')}</ul></details>` : ''}

      <div class="panel"><h2>來客</h2>
        <div class="kpis">
          ${kpi('來逛次數', num(T.visits), delta(T.visits, LS.traffic.visits, num, cmp), spark(m.daily.map((d) => d.visits)))}
          ${kpi('不同的人（手機）', num(T.visitors), `<small class="mk-d">第一次來 ${num(T.newVisitors)}・回頭 ${num(Math.max(0, T.visitors - T.newVisitors))}</small>`)}
          ${kpi('每次看幾頁', T.visits ? (T.pageviews / T.visits).toFixed(1) : '—', `<small class="mk-d">只看一頁就走 ${T.visits ? pct(T.bounce) : '—'}</small>`)}
        </div>
        <div class="mk-sub">每天來逛幾次</div>
        ${lineChart(m.daily, 'visits', (d) => `${md(d.day)}（${WEEK[new Date(d.day + 'T00:00:00Z').getUTCDay()]}）　來逛 ${d.visits} 次・訂單 ${d.orders} 筆`)}
        <div class="mk-sub">星期幾、幾點最多人來逛</div>
        ${T.visits ? heatmap(m.heat) : '<p class="note">還沒有資料</p>'}
        <div class="mk-sub">從哪裡來，哪裡來的最會買</div>
        ${m.sources.length ? barTable(srcRows(m.sources, SRC), ['來源', '來逛', '加購率', '下單率']) : '<p class="note">還沒有資料</p>'}
        ${m.campaigns.length ? `<div class="mk-sub">廣告／貼文活動（網址加 ?utm_campaign=名稱）</div>${barTable(srcRows(m.campaigns, {}), ['活動', '來逛', '加購率', '下單率'])}` : ''}
        <div class="mk-sub">用什麼看</div>
        ${m.devices.length ? barTable(srcRows(m.devices, DEV), ['裝置', '來逛', '加購率', '下單率']) : '<p class="note">還沒有資料</p>'}
      </div>

      <div class="panel"><h2>客人在哪裡停下來</h2>
        ${funnelChart(f)}
        <div class="mk-sub">在哪一頁離開${worstPage ? ` <span class="flag">最多人在「${esc(worstPage.name)}」離開：${num(worstPage.exits)} 次</span>` : ''}</div>
        ${m.pages.length ? barTable(m.pages.map((p) => ({ label: esc(p.name), bar: p.exits, cls: worstPage && p.id === worstPage.id ? 'mk-hot' : '', cells: [num(p.visits), num(p.exits), pct(p.exitRate)] })), ['頁面', '看過', '在這頁離開', '離開率'])
          + '<p class="note mk-foot">「看過」＝有幾次來逛看過這一頁；「離開率」＝看過這頁的，有多少看完就走了。訂單頁、我的訂單本來就是最後一頁，離開率高是正常的。</p>' : '<p class="note">還沒有資料</p>'}
      </div>

      <div class="panel"><h2>熱賣商品</h2>
        ${m.rank.products.length ? (() => { const mx = Math.max(...m.rank.products.map((p) => p.amount), 1); return m.rank.products.map((p, i) => `<div class="rk"><span class="no">${i + 1}</span>${p.photo ? `<span class="thumb"><img src="${esc(asset(p.photo))}" alt="" loading="lazy"></span>` : '<span class="ph0"></span>'}
          <div class="i"><b>${esc(p.name)}</b><span>${esc(p.kind)}・${num(p.orders)} 筆訂單</span><span class="mini"><i style="width:${(p.amount / mx * 100).toFixed(1)}%"></i></span></div><div class="v"><b>${num(p.qty)} ${esc(p.unit || '')}</b>${money(p.amount)}</div></div>`).join(''); })() : '<p class="note">這個月還沒有訂單</p>'}
        ${m.seriesFunnel.length ? `<div class="mk-sub">造型餅乾系列：打開看 → 加購 → 賣出</div>${barTable(m.seriesFunnel.map((x) => ({ label: esc(x.name), bar: x.views, cells: [num(x.views), num(x.carts), `${num(x.sold)} 片`, x.views ? pct(rate(x.carts, x.views)) : '—'] })), ['系列', '打開看', '加購', '賣出', '加購率'])}
          <p class="note mk-foot">「打開看」多、「加購率」低的系列：照片或價格可能要調整；賣得好的可以放到最前面。</p>` : ''}
        <p class="note mk-foot">熱賣排行算這個月所有沒取消的客人訂單（包含還沒付款的）。</p>
      </div>

      <div class="panel"><h2>客人搜尋什麼</h2>
        ${m.searches.length ? `<div class="mk-chips">${m.searches.map((x) => `<span class="${x.found ? '' : 'zero'}" data-tip="${esc(`「${x.q}」：${x.n} 次${x.found ? `，找到 ${x.found} 個商品` : '，找不到商品'}`)}">${esc(x.q)} <b>${num(x.n)}</b>${x.found ? '' : '<em>找不到</em>'}</span>`).join('')}</div>
          <p class="note mk-foot">標示「找不到」的搜尋詞沒有符合的商品。可以把這些字加進商品的「搜尋關鍵字」。</p>` : '<p class="note">這個月還沒有人搜尋</p>'}
      </div>

      <div class="panel"><h2>客人</h2>
        <div class="kpis">
          ${kpi('下單的客人', `${num(C.buyers)} 位`, '<small class="mk-d">用手機號碼算同一位</small>')}
          ${kpi('回頭客', `${num(C.returning)} 位`, `<small class="mk-d">${C.buyers ? pct(rate(C.returning, C.buyers)) : '—'}・以前買過</small>`)}
          ${kpi('這個月買兩次以上', `${num(C.repeatThisMonth)} 位`)}
        </div>
        ${C.top.length ? `<div class="mk-sub">這個月買最多的客人</div><div class="mk-table-scroll"><table class="mk-tbl"><thead><tr><th class="l">客人</th><th>訂單</th><th>金額</th></tr></thead><tbody>${C.top.map((x) => `<tr><td class="l">${esc(x.name || '（未填）')}${x.returning ? ' <span class="flag ok">回頭客</span>' : ''}</td><td>${num(x.orders)}</td><td>${money(x.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>

      <div class="mk-actions"><button class="btn small ghost" id="mk-csv">⬇︎ 下載這個月的報表（Excel）</button></div>
      <p class="note mk-cap">來客資料從 2026/11/30 開始記錄。不記客人的名字、電話；登入過後台的手機（店家自己）不會算進去。</p>
    </div>`;
    app.querySelector('#mk-prev').onclick = () => { month = shiftMonth(month, -1); render(app, stillHere); };
    app.querySelector('#mk-next').onclick = () => { if (month < thisMonth()) { month = shiftMonth(month, 1); render(app, stillHere); } };
    app.querySelector('#mk-csv').onclick = () => csv(m);
    wireTips(app.querySelector('.mk'));
  }
  NTC.mkt = { render, reset: () => { data = null; } };
})();
