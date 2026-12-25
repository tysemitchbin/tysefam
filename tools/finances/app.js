/* ════════════════════════════════════════════════════════════════
   FINANCES: the page. Tabs, tables and charts; the arithmetic is in calc.js.

   Each tab is one function in TABS that returns HTML. Two helpers do most of the work:
     table({...})  a sortable table with a CSV button; rows can open their transactions
     chart(...)    a Chart.js chart
   Each comes with the other version of the same numbers behind Chart / Table buttons (`views`).
   Both hand back HTML straight away and are switched on after the tab is drawn (`later`).
═════════════════════════════════════════════════════════════════ */
(function () {
  const F = window.Fin, esc = Family.esc, $ = s => document.querySelector(s);
  const DEMO = new URLSearchParams(location.search).has('demo');
  const S = { period: '12', plans: [], filter: {} };   // what's chosen on the page
  let All = null;                                      // the tidy data with every account
  let D = null, X = null;                              // the same with only the chosen accounts, and everything worked out for the period
  let V = null;                                        // D without the switched-off categories, for the spending views
  let later = [], charts = [];

  /* ───────── writing numbers ───────── */
  let cur = {};
  function group(n, dec) {
    const [a, b] = Math.abs(n).toFixed(dec).split('.');
    return a.replace(/\B(?=(\d{3})+$)/g, cur.group_separator ?? ' ') + (b ? (cur.decimal_separator || '.') + b : '');
  }
  const num = (n, dec = 0) => n == null || !isFinite(n) ? '–' : (Number(n.toFixed(dec)) < 0 ? '−' : '') + group(n, dec);
  const money = n => { const s = cur.currency_symbol || ''; return n == null || !isFinite(n) ? '–' : cur.symbol_first ? (n < -0.5 ? '−' : '') + s + group(n, 0) : num(n) + ' ' + s; };
  const pct = (x, sign) => x == null || !isFinite(x) ? '–' : (x < -0.0005 ? '−' : sign && x > 0.0005 ? '+' : '') + Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0) + '%';
  const signed = n => (n > 0.5 ? '+' : '') + num(n);
  const tone = (n, upIsBad) => Math.abs(n) < 0.5 ? '' : (n > 0) === !!upIsBad ? 'bad' : 'good';
  const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = m => NAMES[+m.slice(5, 7) - 1] + ' ’' + m.slice(2, 4);   // Dec ’25

  /* ───────── tables ─────────
     cols: [{ h: heading, v: row => value to sort by, t: row => text shown, n: true for numbers,
              c: row => css class, w: true to wrap, bg: row => background }]
     go:   row => filter for the Transactions tab (clicking the row opens it) */
  let tableNo = 0;

  /* ───────── a chart and a table of the same numbers ─────────
     Two buttons switch between them; what you pick is remembered on this device per `name`.
     show(which) is called whenever one comes into view (charts are only drawn when needed). */
  let picked = {};
  try { picked = JSON.parse(localStorage.getItem('finances_views')) || {}; } catch (e) { /* private window: fine */ }
  let viewNo = 0;
  function views(name, first, chartHtml, tableHtml, show) {
    const id = 'vw' + ++viewNo, now = picked[name] || first;
    later.push(() => {
      const box = document.getElementById(id), set = v => {
        box.querySelectorAll(':scope > .viewbtns button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
        box.querySelectorAll(':scope > [data-pane]').forEach(p => { p.hidden = p.dataset.pane !== v; });
        show(v);
      };
      box.querySelector('.viewbtns').onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        picked[name] = b.dataset.view;
        try { localStorage.setItem('finances_views', JSON.stringify(picked)); } catch (err) { /* private window: fine */ }
        set(b.dataset.view);
      };
      set(now);
    });
    return `<div id="${id}"><div class="viewbtns" role="group" aria-label="Show as"><button type="button" data-view="chart">Chart</button><button type="button" data-view="table">Table</button></div>
      <div data-pane="chart">${chartHtml}</div><div data-pane="table">${tableHtml}</div></div>`;
  }

  /* `plot` says what the chart version shows: { x: heading or row => label, y: [headings], time: true for months
     (drawn left to right, oldest first), of: () => [labels, sets] to do it all yourself }. Without it: the first
     column against the first number. plot: false = table only (when the card already has its own chart). */
  const PLOT_ROWS = 25;
  function table(o) {
    if (!o.rows.length || o.plot === false) return plainTable(o).html;
    const t = plainTable(o), p = o.plot || {}, id = 'pl' + tableNo, col = h => o.cols.find(c => c.h === h), text = c => r => c.t ? c.t(r) : c.v(r);
    const label = typeof p.x === 'function' ? p.x : p.x ? r => col(p.x).v(r) : p.time ? text(o.cols[0]) : r => o.cols[0].v(r);
    const ys = p.y ? p.y.map(col) : [o.cols.find(c => c.n)];
    let drawn = null;
    return views(o.name, 'table', `<div class="chart"><canvas id="${id}" role="img" aria-label="${esc(o.name)}"></canvas></div><p class="note" id="${id}n"></p>`, t.html, v => {
      if (v !== 'chart' || !window.Chart) return;
      if (drawn) { charts = charts.filter(c => c !== drawn); drawn.destroy(); }
      const canvas = document.getElementById(id), rows = p.time ? [...o.rows].sort((a, b) => (o.cols[0].v(a) < o.cols[0].v(b) ? -1 : 1)) : t.list().slice(0, PLOT_ROWS);
      const cut = x => { x = String(x); return x.length > 34 ? x.slice(0, 33) + '…' : x; };
      const [labels, sets] = p.of ? p.of() : [rows.map(r => cut(label(r))), ys.map((c, i) => [c.h, rows.map(r => c.v(r)), [BLUE, ORANGE, AQUA][i]])];
      const sideways = !p.time && !p.of;
      canvas.parentNode.style.height = (sideways ? 60 + rows.length * (ys.length > 1 ? 34 : 24) : 280) + 'px';
      document.getElementById(id + 'n').textContent = sideways && o.rows.length > PLOT_ROWS ? `The first ${PLOT_ROWS} of ${o.rows.length}, in the table’s order. Sort the table to change which ones.` : '';
      drawn = makeChart(canvas, 'bar', labels, sets, { sideways, stacked: !!p.of, pick: o.go && !p.of ? i => open(o.go(rows[i])) : null });
    });
  }
  function plainTable({ cols, rows, go, total, max = 200, empty = 'Nothing here.', name = 'table' }) {
    if (!rows.length) return { html: `<p class="note">${esc(empty)}</p>`, list: () => rows };
    const id = 'tb' + ++tableNo; let list = rows, by = -1, down = true, limit = max;
    const text = (c, r) => c.t ? c.t(r) : c.n ? num(c.v(r)) : esc(c.v(r));
    const head = () => cols.map((c, i) => `<th class="${c.n ? 'n' : ''}"><button data-i="${i}">${esc(c.h)}${by === i ? (down ? ' ▾' : ' ▴') : ''}</button></th>`).join('');
    const body = () => list.slice(0, limit).map((r, i) => `<tr${go ? ` class="go" data-r="${i}"` : ''}>${cols.map(c =>
      `<td class="${c.n ? 'n ' : ''}${c.w ? 'w ' : ''}${c.c ? c.c(r) : ''}"${c.bg ? ` style="background:${c.bg(r)}"` : ''}>${text(c, r)}</td>`).join('')}</tr>`).join('')
      + (total ? `<tr class="sum">${total.map((t, i) => `<td class="${cols[i].n ? 'n' : ''}">${t}</td>`).join('')}</tr>` : '');
    later.push(() => {
      const box = document.getElementById(id);
      const draw = () => {
        box.querySelector('thead tr').innerHTML = head(); box.querySelector('tbody').innerHTML = body();
        box.querySelector('[data-more]').hidden = list.length <= limit;
      };
      box.onclick = e => {
        const h = e.target.closest('th button'), row = e.target.closest('tr[data-r]');
        if (h) {
          const i = +h.dataset.i; down = by === i ? !down : !!cols[i].n; by = i;
          list = [...rows].sort((a, b) => { const x = cols[i].v(a) ?? -Infinity, y = cols[i].v(b) ?? -Infinity; return (x < y ? -1 : x > y ? 1 : 0) * (down ? -1 : 1); });
          draw();
        } else if (e.target.closest('[data-more]')) { limit += 500; draw(); }
        else if (e.target.closest('[data-csv]')) csv(name, cols.map(c => c.h), list.map(r => cols.map(c => (c.raw || c.v)(r))));
        else if (row && go) open(go(list[+row.dataset.r]));
      };
    });
    return { list: () => list, html: `<div id="${id}"><div class="scroll"><table><thead><tr>${head()}</tr></thead><tbody>${body()}</tbody></table></div>
      <div class="tools"><button class="mini" data-more ${rows.length <= max ? 'hidden' : ''}>Show more</button>&nbsp;&nbsp;<button class="mini" data-csv>Download CSV</button></div></div>` };
  }
  function csv(name, head, rows) {
    const cell = v => {
      if (typeof v === 'number') return isFinite(v) ? String(Math.round(v * 100) / 100) : '';
      const s = String(v ?? '');
      return '"' + (/^[=+\-@\t]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"';   // the ' stops Excel running it as a formula
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = `finances-${name}-${D.today}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ───────── charts ───────── */
  const BLUE = '#257de0', ORANGE = '#f47230', AQUA = '#00b894', GREY = '#8b8f86';
  const HUES = [BLUE, ORANGE, AQUA, '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];   // fixed order, chosen to stay apart for colour-blind eyes
  let chartNo = 0;
  function makeChart(canvas, type, labels, sets, opt = {}) {
    const c = new Chart(canvas, {
      type, data: { labels, datasets: sets.map(([label, data, color, more]) => ({ label, data, backgroundColor: color, borderColor: color, borderWidth: type === 'line' ? 2 : 0, pointRadius: 0, pointHitRadius: 12, borderRadius: opt.stacked ? 0 : 3, maxBarThickness: 26, ...more })) },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false, axis: opt.sideways ? 'y' : 'x' }, indexAxis: opt.sideways ? 'y' : 'x',
        onClick: opt.pick ? (e, hit) => { if (hit.length) opt.pick(hit[0].index); } : undefined,
        plugins: { legend: { display: sets.length > 1, labels: { boxWidth: 12, color: '#3c4138' } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${money(c.raw)}` } } },
        scales: Object.fromEntries(['x', 'y'].map(a => { const value = (a === 'x') === !!opt.sideways; return [a, { stacked: !!opt.stacked, grid: { display: value, color: '#eeeadc' }, ticks: { color: '#6f7468', maxRotation: 0, autoSkip: value || !opt.sideways, ...(value ? { callback: v => num(v) } : {}) } }]; })) },
    });
    charts.push(c); return c;
  }
  /* A chart with a table version. opt: x = what the labels are, height, sideways, only = no table version. */
  function chart(type, labels, sets, opt = {}) {
    const id = 'ch' + ++chartNo, title = opt.label || sets.map(x => x[0]).join(', ');
    const html = `<div class="chart"${opt.height ? ` style="height:${opt.height}px"` : ''}><canvas id="${id}" role="img" aria-label="${esc(title)}"></canvas></div>`;
    let drawn = false;
    const show = v => { if (v === 'chart' && !drawn && window.Chart) { drawn = true; makeChart(document.getElementById(id), type, labels, sets, opt); } };
    if (opt.only) { later.push(() => show('chart')); return html; }
    const rows = labels.map((l, i) => ({ l, i })), name = 'chart:' + title;
    return views(name, 'chart', html, plainTable({ name: 'chart', rows, cols: [{ h: opt.x || 'Month', v: r => r.i, t: r => esc(r.l), raw: r => r.l }, ...sets.map(([h, data]) => ({ h, n: 1, v: r => data[r.i] }))] }).html, show);
  }

  const card = (title, note, html) => `<section class="card"><h3>${title}</h3>${note ? `<p class="note">${note}</p>` : ''}${html}</section>`;
  const cols = (...cards) => `<div class="cols">${cards.join('')}</div>`;
  const tile = (k, v, s = '', c = '') => `<div class="tile"><div class="k">${k}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
  const tiles = (...t) => `<div class="tiles">${t.join('')}</div>`;

  /* Open the Transactions tab showing exactly these: {cat, payee, account, from, to, kind, q, ids} */
  const span = months => ({ from: months[0] || '', to: months[months.length - 1] || '' });
  // These tabs always count every category, so the transactions behind their rows must too.
  const WHOLE = ['matters', 'cashflow', 'worth', 'ahead'];
  function open(filter) { S.filter = { ...filter, all: WHOLE.includes(S.tab) }; if (location.hash === '#transactions') draw(); else location.hash = 'transactions'; scrollTo(0, 0); }

  /* ───────── which accounts are included ─────────
     The ones switched OFF are remembered, on this device only, so a new account is included by itself. */
  const offKey = () => 'finances_accounts_off:' + All.plan.id;
  function offAccounts() {
    try { const ids = JSON.parse(localStorage.getItem(offKey())) || []; return new Set(ids.filter(id => All.accounts.some(a => a.id === id))); }
    catch (e) { return S.off || new Set(); }
  }
  function setOff(off) {
    S.off = off;
    try { localStorage.setItem(offKey(), JSON.stringify([...off])); } catch (e) { /* private window: just for this visit */ }
    D = F.without(All, off); S.filter = {}; work(); draw();
  }
  function accountPicker() {
    const off = offAccounts(), n = All.accounts.length;
    const sets = [['Budget accounts', a => !a.closed && a.on_budget], ['Tracking accounts', a => !a.closed && !a.on_budget], ['Closed accounts', a => a.closed]];
    return `<details class="card accts"${S.picking ? ' open' : ''}><summary>Accounts: ${off.size ? `${n - off.size} of ${n} included` : `all ${n} included`}</summary>
      <p class="note">Switched-off accounts are left out of every tab. Moves to or from them still aren’t counted as income or spending. The amounts in the Budget tab, “Ready to assign” and “Age of money” always cover the whole budget, because YNAB doesn’t split those by account.</p>
      <div class="controls"><button type="button" data-set="all">All on</button><button type="button" data-set="none">All off</button></div>
      <div class="acctsets">${sets.map(([title, is]) => { const list = All.accounts.filter(is).sort((a, b) => a.name.localeCompare(b.name)); return list.length ? `<fieldset><legend>${title}</legend>${list.map(a => `<label><input type="checkbox" value="${esc(a.id)}"${off.has(a.id) ? '' : ' checked'}> ${esc(a.name)} <span class="dim">${num(a.balance)}</span></label>`).join('')}</fieldset>` : ''; }).join('')}</div></details>`;
  }
  function startPicker() {
    const box = $('.accts');
    box.ontoggle = () => { S.picking = box.open; };
    box.onchange = e => {
      const off = offAccounts(), id = e.target.value;
      if (e.target.checked) off.delete(id); else off.add(id);
      setOff(off);
      [...document.querySelectorAll('.accts input')].find(i => i.value === id)?.focus({ preventScroll: true });   // the page was redrawn: stay on the same tick box
    };
    box.onclick = e => { const b = e.target.closest('[data-set]'); if (b) setOff(new Set(b.dataset.set === 'none' ? All.accounts.map(a => a.id) : [])); };
  }

  /* ───────── which categories are included ─────────
     Works like the accounts, but only for the spending views: hiding the mortgage must not make it look
     as if that money is still there. */
  const catOffKey = () => 'finances_categories_off:' + All.plan.id;
  function offCategories() {
    try { return new Set(JSON.parse(localStorage.getItem(catOffKey())) || []); } catch (e) { return S.catOff || new Set(); }
  }
  function setCatOff(off) {
    S.catOff = off;
    try { localStorage.setItem(catOffKey(), JSON.stringify([...off])); } catch (e) { /* private window: just for this visit */ }
    S.filter = {}; work(); draw();
  }
  // Every category as [key, name, group]: the ones in use, plus any old ones that still have transactions.
  function allCategories() {
    const out = new Map();
    All.categories.filter(c => !c.internal && !c.card && !c.hidden).forEach(c => out.set(c.id, [c.id, c.name, c.group]));
    All.lines.forEach(l => { const k = F.catKey(l); if (k && l.kind !== 'income' && !out.has(k)) out.set(k, [k, l.cat, l.group]); });
    return [...out.values()];
  }
  function categoryPicker(tab) {
    const off = offCategories(), list = allCategories(), gone = list.filter(c => off.has(c[0]));
    const says = !gone.length ? `all ${list.length} included` : gone.length <= 3 ? 'all but ' + gone.map(c => esc(c[1])).join(', ') : `${list.length - gone.length} of ${list.length} included`;
    return `<details class="card accts catpick"${S.pickingCats ? ' open' : ''}><summary>Categories: ${says}${gone.length && WHOLE.includes(tab) ? ' <span class="dim">(this tab always counts everything)</span>' : ''}</summary>
      <p class="note">Switched-off categories are hidden in Spending, Payees, Regular payments, Budget, Patterns, Transactions and the Toolkit’s spending, income and outflow reports, and in the category lists and changes on the Overview. The Overview’s totals, Cash flow, Net worth and Looking ahead always count everything, so they never show money you don’t have.</p>
      <div class="controls"><button type="button" data-set="all">All on</button><button type="button" data-set="none">All off</button></div>
      <div class="acctsets">${[...F.groupBy(list, c => c[2])].map(([g, cs]) => `<fieldset><legend><label><input type="checkbox" data-group="${esc(g)}"${cs.every(c => !off.has(c[0])) ? ' checked' : ''}> ${esc(g)}</label></legend>${cs.map(c => `<label><input type="checkbox" value="${esc(c[0])}"${off.has(c[0]) ? '' : ' checked'}> ${esc(c[1])}</label>`).join('')}</fieldset>`).join('')}</div></details>`;
  }
  function startCategoryPicker() {
    const box = $('.catpick'), list = allCategories();
    // A group with only some of its categories on shows a dash.
    box.querySelectorAll('[data-group]').forEach(i => { const cs = list.filter(c => c[2] === i.dataset.group), off = offCategories(), n = cs.filter(c => off.has(c[0])).length; i.indeterminate = n > 0 && n < cs.length; });
    box.ontoggle = () => { S.pickingCats = box.open; };
    box.onchange = e => {
      const off = offCategories(), g = e.target.dataset.group, v = e.target.value;
      const keys = g === undefined ? [v] : list.filter(c => c[2] === g).map(c => c[0]);
      keys.forEach(k => { if (e.target.checked) off.delete(k); else off.add(k); });
      setCatOff(off);
      [...document.querySelectorAll('.catpick input')].find(i => (g === undefined ? i.value === v && i.dataset.group === undefined : i.dataset.group === g))?.focus({ preventScroll: true });
    };
    box.onclick = e => { const b = e.target.closest('[data-set]'); if (b) setCatOff(new Set(b.dataset.set === 'none' ? list.map(c => c[0]) : [])); };
  }

  /* ───────── the period, and everything that depends on it ───────── */
  function work() {
    const done = F.addMonths(D.now, -1), all = F.monthsBetween(D.first, done), year = D.now.slice(0, 4);
    const months = S.period === 'all' ? all : S.period === 'ytd' ? all.filter(m => m.startsWith(year)) : S.period === 'ly' ? all.filter(m => m.startsWith(String(year - 1))) : all.slice(-S.period);
    const start = months[0];
    // The same number of months just before, only when there's history for all of them.
    const before = start ? F.monthsBetween(F.addMonths(start, -months.length), F.addMonths(start, -1)) : [];
    const comparable = before.length && before[0] >= D.first;
    const catsOff = offCategories(); V = F.withoutCategories(D, catsOff);
    const spend = F.spending(V, months), rows = F.monthly(D, months), last6 = F.average(F.monthly(D, all.slice(-6))), last12 = { ...F.average(F.monthly(D, all.slice(-12))), cash: F.cashChange(D, all.slice(-12)), months: Math.min(12, all.length) };
    const bal = F.balances(D);
    X = { all, months, before: comparable ? before : [], spend, rows, avg: F.average(rows), last6, last12, bal, everyMonth: F.monthly(D, [...all, D.now]),
      cats: F.breakdown(spend, l => l.group + ' › ' + l.cat, months), payees: F.breakdown(spend, l => l.payee, months), prev: comparable ? F.spending(V, before) : [],
      regular: F.recurring(D), pace: F.pace(D), worth: F.netWorth(D), budget: F.budget(D, months), coming: F.upcoming(D, 90) };
    X.active = X.regular.filter(r => r.active);
    // The same figures for the spending views, without the switched-off categories.
    const shownRows = F.monthly(V, months);
    X.shown = { rows: shownRows, avg: F.average(shownRows), everyMonth: F.monthly(V, [...all, D.now]), regular: V === D ? X.regular : F.recurring(V), budget: X.budget.filter(c => !catsOff.has(c.id)) };
    X.shown.active = X.shown.regular.filter(r => r.active); X.shown.fixedMonthly = F.sum(X.shown.active, r => r.monthly);
    X.fixedMonthly = F.sum(X.active, r => r.monthly);
    // Spending in the period that isn't one of those regular payments.
    const regular = new Set(X.active.flatMap(r => r.lines));
    X.otherMonthly = months.length ? F.sum(F.spending(D, months).filter(l => !regular.has(l)), l => -l.amt) / months.length : 0;
  }
  const movers = keyOf => F.compare(X.spend, X.prev, keyOf);
  const catName = l => l.cat + (l.group === l.cat ? '' : ' (' + l.group + ')');

  /* ───────── the things worth knowing first, biggest money first ───────── */
  function findings() {
    const out = [], say = (weight, html) => out.push([Math.abs(weight), html]), many = (n, one, more) => `<b>${n}</b> ${n === 1 ? one : more}`, b = t => `<b>${t}</b>`, a = X.avg;
    if (!X.months.length) return '<p class="note">Findings appear once there is a full month of history.</p>';
    say(1e12, a.net < 0 ? `You spend ${b(money(-a.net))} a month more than comes in, ${b(money(-a.net * 12))} a year. ${X.bal.cash > 0 ? `At that pace the budget cash lasts ${b(num(X.bal.cash / -a.net, 1))} months.` : ''}`
      : `You keep ${b(money(a.net))} a month (${pct(a.rate)} of income), ${b(money(a.net * 12))} a year.`);
    if (X.prev.length) {
      movers(catName).filter(r => Math.abs(r.diff) / X.months.length > a.spend * 0.01).slice(0, 5).forEach(r => {
        const why = r.often == null ? '' : Math.abs(r.often) > Math.abs(r.each) ? `, mostly from buying ${r.often > 0 ? 'more' : 'less'} often (${r.countBefore} → ${r.countNow} times)` : `, mostly from ${r.each > 0 ? 'higher' : 'lower'} amounts each time`;
        say(r.diff, `${b(esc(r.key))} is ${r.diff > 0 ? 'up' : 'down'} ${b(money(Math.abs(r.diff) / X.months.length))} a month on the period before${r.pct == null ? '' : ` (${pct(r.pct, true)})`}${why}.`);
      });
    }
    const p = X.pace, off = p.projected - p.full;
    if (p.full && Math.abs(off) > p.full * 0.05) say(off * 6, `This month is heading for ${b(money(p.projected))}, ${money(Math.abs(off))} ${off > 0 ? 'more' : 'less'} than a typical month.`);
    if (X.active.length) say(X.fixedMonthly * 3, `${many(X.active.length, 'regular payment adds', 'regular payments add')} up to ${b(money(X.fixedMonthly))} a month${a.income > 0 ? `, ${pct(X.fixedMonthly / a.income)} of income` : ''}.`);
    X.active.filter(r => r.fixed && r.change > 0.03).forEach(r => say((r.last - r.yearAgo) * r.perYear, `${b(esc(r.payee))} costs ${pct(r.change)} more than a year ago: ${b(money((r.last - r.yearAgo) * r.perYear))} extra a year.`));
    const over = X.budget.filter(c => c.balance < -0.005);
    if (over.length) say(F.sum(over, c => c.balance), `${many(over.length, 'category is', 'categories are')} overspent right now, by ${b(money(-F.sum(over, c => c.balance)))} in total.`);
    const idle = X.budget.filter(c => c.idle), idleSum = F.sum(idle, c => c.balance);
    if (idleSum > a.spend * 0.05) say(idleSum, `${b(money(idleSum))} sits in ${many(idle.length, 'category', 'categories')} with no spending for six months.`);
    return `<ul class="finds">${out.sort((x, y) => y[0] - x[0]).slice(0, 12).map(x => `<li>${x[1]}</li>`).join('')}</ul>`;
  }

  const flowCols = [
    { h: 'Month', v: r => r.m, t: r => mon(r.m) }, { h: 'Income', n: 1, v: r => r.income }, { h: 'Spending', n: 1, v: r => r.spend },
    { h: 'Kept', n: 1, v: r => r.net, c: r => tone(r.net) }, { h: 'Kept %', n: 1, v: r => r.rate, t: r => pct(r.rate) }, { h: 'To savings', n: 1, v: r => r.saved }, { h: 'Purchases', n: 1, v: r => r.count },
  ];

  /* ════════════════ the tabs ════════════════ */
  const TABS = {
    // The few things worth acting on: see matters.js.
    matters: ['What matters', () => window.FinMatters.draw({ D, S, esc, num, money, pct, signed, mon, card, cols, table, chart, tile, tiles, later, open, redraw: draw, BLUE, ORANGE, GREY })],

    overview: ['Overview', () => {
      const b = X.bal, a = X.avg, now = X.everyMonth[X.everyMonth.length - 1], p = X.pace, w = X.worth.rows, year = w[w.length - 13];
      const cur = D.months.find(m => m.m === D.now), age = [...D.months].reverse().find(m => m.age != null && m.m <= D.now);
      return tiles(
        tile('Net worth', money(b.net), year ? `${signed(b.net - year.net)} in 12 months` : ''), tile('Budget cash', money(b.cash), 'budget accounts, minus card debt'),
        tile('Savings & assets', money(b.tracked), 'tracking accounts'), tile('Debts', money(b.debts), a.income > 0 ? `${num(b.debts / (a.income * 12), 1)}× a year’s income` : ''),
        tile('Runway', X.last6.spend > 0 ? num(b.cash / X.last6.spend, 1) + ' months' : '–', 'cash ÷ last 6 months’ spending'), tile('Age of money', age ? age.age + ' days' : '–', 'from YNAB'),
        tile('Ready to assign', cur ? money(cur.ready) : '–', '', cur && cur.ready < 0 ? 'bad' : ''),
        tile('Income / month', money(a.income), 'chosen period'), tile('Spending / month', money(a.spend), `${money(a.spend * 12 / 365.25)} a day`), tile('Kept / month', money(a.net), pct(a.rate) + ' of income', tone(a.net)),
        tile('Regular payments', money(X.fixedMonthly), 'a month at today’s prices, spotted automatically'), tile('Everything else', money(X.otherMonthly), 'a month on average, easier to change'))
        + card('What stands out', `${X.months.length ? `${mon(X.months[0])} to ${mon(X.months[X.months.length - 1])}` : ''}${X.before.length ? `, compared with ${mon(X.before[0])} to ${mon(X.before[X.before.length - 1])}` : '. Not enough history before this period to compare with'}. Biggest money first.`, findings())
        + cols(
          card(`${mon(D.now)} so far`, `Day ${p.day} of ${p.days}. Typical = the average of the last ${p.months.length} full months.`,
            tiles(tile('Spent so far', money(p.soFar), `${signed(p.soFar - p.usual)} vs typical by today`, tone(p.soFar - p.usual, true)), tile('Heading for', money(p.projected), `typical month: ${money(p.full)}`), tile('Income so far', money(now.income), `average: ${money(X.last6.income)}`))
            + chart('line', Array.from({ length: p.days }, (_, i) => i + 1), [['This month', p.current, BLUE], ['Last month', p.last.slice(0, p.days), ORANGE], ['Typical', p.typical.slice(0, p.days), GREY, { borderDash: [5, 4] }]], { label: 'Spending added up through the month', x: 'Day' })),
          card('Where it goes', 'Average per month in the chosen period. Click a row for its transactions.', catTable(X.cats.slice(0, 15))));
    }],

    cashflow: ['Cash flow', () => {
      // The current month is shown too (paler, "so far"), except when looking at last year. Averages stay on full months.
      const withNow = S.period !== 'ly', h = withNow ? [...X.rows, X.everyMonth[X.everyMonth.length - 1]] : X.rows;
      const label = m => mon(m) + (m === D.now ? ' so far' : ''), shade = color => ({ backgroundColor: h.map(r => r.m === D.now ? color + '80' : color) });
      const years = [...new Set([...X.all, D.now].map(m => m.slice(0, 4)))].map(y => {
        const ms = X.everyMonth.filter(r => r.m.startsWith(y)), s = k => F.sum(ms, r => r[k]);
        return { m: y, n: ms.length, income: s('income'), spend: s('spend'), saved: s('saved'), net: s('net'), rate: s('income') > 0 ? s('net') / s('income') : null, count: s('count') };
      });
      const roll = X.all.slice(11).map((m, i) => ({ m, ...F.average(X.everyMonth.slice(i, i + 12)) }));
      const lines = D.lines.filter(l => l.kind === 'income' && (X.months.includes(l.m) || (withNow && l.m === D.now)));
      const src = [...F.groupBy(lines, l => l.payee)].map(([key, ls]) => ({ key, total: F.sum(ls, l => l.amt), full: F.sum(ls.filter(l => l.m !== D.now), l => l.amt), now: F.sum(ls.filter(l => l.m === D.now), l => l.amt), count: ls.length, last: ls[ls.length - 1] })).sort((a, b) => b.total - a.total), all = F.sum(src, r => r.total);
      return card('Income and spending by month', 'Moves between your own accounts and card payments are left out. Loan payments count as spending; moves to savings don’t. Paler bars are the current month so far.',
          chart('bar', h.map(r => label(r.m)), [['Income', h.map(r => r.income), BLUE, shade(BLUE)], ['Spending', h.map(r => r.spend), ORANGE, shade(ORANGE)]], { only: true })
          + table({ name: 'months', plot: false, cols: [{ ...flowCols[0], t: r => label(r.m) }, ...flowCols.slice(1)], rows: [...X.everyMonth].reverse(), go: r => ({ from: r.m, to: r.m, kind: 'spend' }) }))
        + cols(
          card('12-month rolling average', 'Each point is the average of the 12 months up to it. This is the real trend, with holidays and yearly bills smoothed out.',
            roll.length > 1 ? chart('line', roll.map(r => mon(r.m)), [['Income', roll.map(r => r.income), BLUE], ['Spending', roll.map(r => r.spend), ORANGE]], { label: '12-month rolling average' }) : '<p class="note">Needs more than a year of history.</p>'),
          card('By year', 'First and current years may be part years.', table({ name: 'years', plot: { y: ['Income', 'Spending'], time: true }, cols: [{ ...flowCols[0], h: 'Year', t: r => r.m }, { h: 'Months', n: 1, v: r => r.n }, ...flowCols.slice(1)], rows: years.reverse(), go: r => ({ from: r.m + '-01', to: r.m + '-12', kind: 'spend' }) })),
          card('Where income comes from', withNow ? 'Chosen period plus this month so far. “Per month” is the average of the full months.' : 'Chosen period.', table({ name: 'income', plot: { y: ['Per month'] }, rows: src, cols: [{ h: 'From', v: r => r.key, w: 1 }, { h: 'Total', n: 1, v: r => r.total }, { h: 'Per month', n: 1, v: r => X.months.length ? r.full / X.months.length : null }, ...(withNow ? [{ h: 'This month', n: 1, v: r => r.now }] : []), { h: 'Share', n: 1, v: r => all ? r.total / all : 0, t: r => pct(all ? r.total / all : 0) }, { h: 'Times', n: 1, v: r => r.count }, { h: 'Latest', v: r => r.last.date }, { h: 'Latest amount', n: 1, v: r => r.last.amt }], go: r => ({ payee: r.key, kind: 'income', ...span(withNow ? [...X.months, D.now] : X.months) }) })),
          whatIf());
    }],

    spending: ['Spending', () => {
      const heat = (r, m) => { const top = Math.max(...Object.values(r.per)); return `rgba(37,125,224,${top > 0 ? Math.max(0, r.per[m] / top * 0.38).toFixed(2) : 0})`; };
      const shown = X.months.slice(-12), groups = F.breakdown(X.spend, l => l.group, X.months), g = groups.slice(0, 12);
      const recent = r => F.mean(X.months.slice(-3).map(m => r.per[m])), n = X.months.length;
      // Chart version: the seven biggest stacked month by month, the rest in grey.
      const stack = rows => () => [shown.map(mon), [...rows.slice(0, HUES.length).map((r, i) => [r.key, shown.map(m => r.per[m]), HUES[i]]), ...(rows.length > HUES.length ? [['Everything else', shown.map(m => F.sum(rows.slice(HUES.length), r => r.per[m])), GREY]] : [])]];
      const grid = (rows, go, name) => table({ name, rows, go, plot: { of: stack(rows) }, cols: [{ h: 'Category', v: r => r.key }, { h: 'Per month', n: 1, v: r => r.avg }, { h: 'Last 3', n: 1, v: recent, c: r => recent(r) > r.avg * 1.15 ? 'bad' : recent(r) < r.avg * 0.85 ? 'good' : '' }, ...shown.map(m => ({ h: mon(m), n: 1, v: r => r.per[m], bg: r => heat(r, m) }))],
        total: ['All', num(F.sum(rows, r => r.avg)), num(F.sum(rows, recent)), ...shown.map(m => num(F.sum(rows, r => r.per[m])))] });
      return cols(card('By group', 'Average per month.', chart('bar', g.map(r => r.key), [['Per month', g.map(r => r.avg), BLUE]], { sideways: true, height: 60 + g.length * 26, label: 'Spending by group', x: 'Group' })), card('All categories', 'Middle = the typical (median) purchase.', catTable(X.cats)))
        + card('What changed', X.before.length ? `Each period is ${n} month${n > 1 ? 's' : ''}; totals for the whole period. “More often” is the change from the number of purchases, “per purchase” the change from their size.` : '', X.before.length ? moverTable(catName, r => ({ cat: r.lines[0].cat })) : '<p class="note">Choose a shorter period: there isn’t enough history before this one to compare with.</p>')
        + card('Groups month by month', 'Darker = more than usual for that row. Up to the last 12 months of the chosen period.', grid(groups, r => ({ group: r.key, ...span(X.months) }), 'groups-by-month'))
        + card('Categories month by month', 'Red “last 3” = running at least 15% over its own average.', grid(X.cats, r => ({ cat: r.cat, group: r.group, ...span(X.months) }), 'categories-by-month'))
        + yearGrid();
    }],

    payees: ['Payees', () => {
      const old = new Set(V.lines.filter(l => l.kind === 'spend' && l.m < X.months[0]).map(l => l.payee)), fresh = X.payees.filter(r => !old.has(r.key));
      const top10 = F.sum(X.payees.slice(0, 10), r => r.share);
      return card('Everyone you paid', `${X.payees.length} payees. The top 10 take ${pct(top10)} of spending.`, table({ name: 'payees', rows: X.payees, go: r => ({ payee: r.key, ...span(X.months) }), cols: [
          { h: 'Payee', v: r => r.key, w: 1 }, { h: 'Total', n: 1, v: r => r.total }, { h: 'Per month', n: 1, v: r => r.avg }, { h: 'Share', n: 1, v: r => r.share, t: r => pct(r.share) }, { h: 'Times', n: 1, v: r => r.count }, { h: 'Average', n: 1, v: r => r.mean }, { h: 'Middle', n: 1, v: r => r.median }, { h: 'Biggest', n: 1, v: r => r.max }, { h: 'Latest', v: r => r.last }, { h: 'Main category', v: r => r.cat }] }))
        + cols(card('What changed by payee', X.before.length ? 'Against the period just before.' : '', X.before.length ? moverTable(l => l.payee, r => ({ payee: r.key })) : '<p class="note">Not enough earlier history to compare with.</p>'),
          card('New payees', 'First paid in the chosen period.', old.size ? table({ name: 'new-payees', plot: { y: ['Total'] }, rows: fresh, go: r => ({ payee: r.key }), cols: [{ h: 'Payee', v: r => r.key, w: 1 }, { h: 'First paid', v: r => r.first }, { h: 'Times', n: 1, v: r => r.count }, { h: 'Total', n: 1, v: r => r.total }] }) : '<p class="note">The period covers all your history, so everyone would be new.</p>'));
    }],

    regular: ['Regular payments', () => {
      const ended = X.shown.regular.filter(r => !r.active), a = X.shown.avg;
      const c = [{ h: 'Payee', v: r => r.payee, w: 1 }, { h: 'Category', v: r => r.cat }, { h: 'How often', v: r => r.rhythm }, { h: 'Typical', n: 1, v: r => r.typical }, { h: 'Per month', n: 1, v: r => r.monthly }, { h: 'Per year', n: 1, v: r => r.annual }];
      const go = r => ({ ids: r.lines.map(l => l.id), label: `${r.payee}, ${r.rhythm}` });
      return tiles(tile('Per month', money(X.shown.fixedMonthly), `${X.shown.active.length} payments`), tile('Per year', money(X.shown.fixedMonthly * 12)), tile('Of income', X.avg.income > 0 ? pct(X.shown.fixedMonthly / X.avg.income) : '–'), tile('Of spending', a.spend > 0 ? pct(X.shown.fixedMonthly / a.spend) : '–'),
          tile('Same amount each time', money(F.sum(X.shown.active.filter(r => r.fixed), r => r.monthly)), 'subscriptions and fixed bills, a month'))
        + card('Still running', 'Spotted from the rhythm of your payments, so check it by eye: a habit can look like a bill, and a very irregular bill can be missed.', table({ name: 'regular', plot: { y: ['Per month'] }, rows: X.shown.active, go, cols: [...c, { h: 'vs a year ago', n: 1, v: r => r.change, t: r => pct(r.change, true), c: r => r.fixed && r.change ? tone(r.change * 1000, true) : 'dim' }, { h: 'Latest', v: r => r.lastDate }, { h: 'Next, about', v: r => r.next }, { h: 'Since', v: r => r.since }, { h: 'Paid (3 yrs)', n: 1, v: r => r.paid }] }))
        + cols(card('Stopped, or late', 'No payment when one was expected.', table({ name: 'ended', plot: { y: ['Per month'] }, rows: ended, go, cols: [...c, { h: 'Last paid', v: r => r.lastDate }], empty: 'None.' })),
          card('Interest and fees', 'Chosen period. Interest on loan accounts, plus payments whose payee, category or note says interest, fee, rente or gebyr.', feeTable()));
    }],

    budget: ['Budget', () => {
      const B = X.shown.budget, targets = B.filter(c => c.target || c.need), idle = B.filter(c => c.idle).sort((a, b) => b.balance - a.balance);
      const go = c => ({ cat: c.name, group: c.group }), t = (k, l = B) => F.sum(l, c => c[k]), name = [{ h: 'Category', v: c => c.name }, { h: 'Group', v: c => c.group, c: () => 'dim' }];
      return tiles(tile('Assigned this month', money(t('budgeted'))), tile('Spent this month', money(-t('activity'))), tile('Available', money(t('balance'))), tile('Overspent', money(-t('balance', B.filter(c => c.balance < 0))), `${B.filter(c => c.balance < -0.005).length} categories`), tile('Targets still need', money(t('need')), 'this month'), tile('Usually assigned', money(t('avgAssigned')), `spent: ${money(t('avgSpent'))} a month`))
        + card('Every category', 'Averages are for the chosen period. “Below zero” = months that ended overspent. “Spent over plan” = months where more was spent than assigned, even if savings covered it.', table({ name: 'budget', plot: { y: ['Avg assigned', 'Avg spent'] }, rows: [...B].sort((a, b) => a.balance - b.balance), go, cols: [...name,
          { h: 'Assigned', n: 1, v: c => c.budgeted }, { h: 'Spent', n: 1, v: c => -c.activity }, { h: 'Available', n: 1, v: c => c.balance, c: c => c.balance < -0.005 ? 'bad' : '' }, { h: 'Avg assigned', n: 1, v: c => c.avgAssigned }, { h: 'Avg spent', n: 1, v: c => c.avgSpent },
          { h: 'Plan minus reality', n: 1, v: c => c.avgAssigned - c.avgSpent, t: c => signed(c.avgAssigned - c.avgSpent), c: c => tone(c.avgAssigned - c.avgSpent) }, { h: 'Below zero', n: 1, v: c => c.over, t: c => `${c.over} of ${c.seen}`, c: c => c.over > c.seen / 3 ? 'bad' : '' }, { h: 'Spent over plan', n: 1, v: c => c.tight, t: c => `${c.tight} of ${c.seen}` }, { h: 'Lasts (months)', n: 1, v: c => c.avgSpent > 0 ? c.balance / c.avgSpent : null, t: c => c.avgSpent > 0 ? num(c.balance / c.avgSpent, 1) : '–' }] }))
        + cols(card('Targets', 'From YNAB.', table({ name: 'targets', rows: targets, go, empty: 'No targets set in YNAB.', cols: [...name, { h: 'Target', n: 1, v: c => c.target }, { h: 'Done', n: 1, v: c => c.goal_percentage_complete, t: c => c.goal_percentage_complete == null ? '–' : c.goal_percentage_complete + '%' }, { h: 'Needs now', n: 1, v: c => c.need, c: c => c.need > 0 ? 'bad' : '' }, { h: 'By', v: c => c.goal_target_date || '' }] })),
          card('Money sitting still', `${money(t('balance', idle))} in categories with no spending for six months. Fine for a planned fund, otherwise free to reassign.`, table({ name: 'idle', rows: idle, go, empty: 'None.', cols: [...name, { h: 'Available', n: 1, v: c => c.balance }, { h: 'Last spent', v: c => c.last || 'never' }] })));
    }],

    worth: ['Net worth', () => {
      const W = X.worth.rows, L = F.loans(D), acc = X.worth.accounts.filter(a => !a.closed || Math.abs(a.balance) > 0.005).sort((a, b) => b.balance - a.balance);
      const back = (a, n) => a.series.length > n ? a.balance - a.series[a.series.length - 1 - n] : null, ch = n => ({ n: 1, h: n + ' mo', v: a => back(a, n), t: a => back(a, n) == null ? '–' : signed(back(a, n)), c: a => tone(back(a, n) || 0) });
      const change = W.map((r, i) => { const f = X.everyMonth[i]; return { ...r, diff: i ? r.net - W[i - 1].net : null, kept: f.net }; });
      return card('Net worth', 'Every account at the end of each month.', chart('line', W.map(r => mon(r.m)), [['Net worth', W.map(r => r.net), BLUE], ['Assets', W.map(r => r.assets), AQUA], ['Debts', W.map(r => r.debts), ORANGE]], { label: 'Net worth over time' }))
        + card('Accounts', 'Change over 1, 3 and 12 months.', table({ name: 'accounts', rows: acc, go: a => ({ account: a.name, kind: '' }), cols: [{ h: 'Account', v: a => a.name, w: 1 }, { h: 'Type', v: a => a.type }, { h: 'In budget', v: a => a.on_budget ? 'yes' : 'tracking' }, { h: 'Balance', n: 1, v: a => a.balance, c: a => a.balance < 0 ? 'bad' : '' }, ch(1), ch(3), ch(12), { h: 'Not cleared', n: 1, v: a => a.uncleared }] }))
        + cols(card('What moved it', '“Kept” is income minus spending. “In tracking accounts” is interest and market moves there. A loan payment lowers both cash and the loan, so the loan part you pay off shows as a bigger change than “kept”.', table({ name: 'net-worth', plot: { y: ['Change', 'Kept'], time: true }, rows: change.reverse(), cols: [{ h: 'Month', v: r => r.m, t: r => mon(r.m) }, { h: 'Net worth', n: 1, v: r => r.net }, { h: 'Change', n: 1, v: r => r.diff, t: r => r.diff == null ? '–' : signed(r.diff), c: r => tone(r.diff || 0) }, { h: 'Kept', n: 1, v: r => r.kept }, { h: 'In tracking accounts', n: 1, v: r => r.growth }, { h: 'Accounts added', n: 1, v: r => r.start }, { h: 'Corrections', n: 1, v: r => r.adjust }] })),
          card('Loans', 'Payoff at the average payment of the last 12 months, using the interest rate saved in YNAB. Fees and escrow aren’t taken out.', table({ name: 'loans', rows: L, empty: 'No loan accounts in YNAB.', go: a => ({ account: a.name, kind: '' }), cols: [{ h: 'Loan', v: a => a.name, w: 1 }, { h: 'Owed', n: 1, v: a => a.owed }, { h: 'Rate', n: 1, v: a => a.rate, t: a => a.rate ? num(a.rate, 2) + '%' : 'not set' }, { h: 'Payment', n: 1, v: a => a.pay }, { h: 'Paid off', v: a => a.now ? a.now.done : '', t: a => a.now ? NAMES[+a.now.done.slice(5) - 1] + ' ' + a.now.done.slice(0, 4) : 'never at this pace' }, { h: 'Interest left', n: 1, v: a => a.now && a.rate ? a.now.interest : null }, { h: 'Saved by paying 10% more', n: 1, v: a => a.now && a.extra && a.rate ? a.now.interest - a.extra.interest : null }] })));
    }],

    ahead: ['Looking ahead', () => {
      const C = X.coming, real = C.filter(x => x.counts), low = real.reduce((l, x) => (!l || x.after < l.after ? x : l), null);
      // With bills scheduled but no pay, a running balance would only ever fall. Better not to show one.
      const noPay = real.length > 0 && !real.some(x => x.amt > 0) && X.last12.income > 0;
      return tiles(tile('Budget cash now', money(X.bal.cash)), tile('Scheduled in', money(F.sum(real.filter(x => x.amt > 0), x => x.amt)), 'next 90 days'), tile('Scheduled out', money(-F.sum(real.filter(x => x.amt < 0), x => x.amt)), 'next 90 days'), noPay ? '' : tile('Lowest point', low ? money(Math.min(low.after, X.bal.cash)) : '–', low && low.after < X.bal.cash ? low.date : 'now'))
        + whatIf()
        + cols(card('Scheduled in YNAB', noPay ? 'Next 90 days. No income is scheduled in YNAB, so there’s no running balance here: it would only show the bills.' : 'Next 90 days. The balance only includes what’s scheduled, not everyday spending.', table({ name: 'scheduled', plot: { x: x => x.date.slice(5) + ' ' + x.payee, y: ['Amount'] }, rows: C, empty: 'Nothing scheduled in YNAB.', cols: [{ h: 'Date', v: x => x.date }, { h: 'Payee', v: x => x.payee, w: 1 }, { h: 'Category', v: x => x.cat }, { h: 'Amount', n: 1, v: x => x.amt, c: x => tone(x.amt) }, ...(noPay ? [] : [{ h: 'Cash after', n: 1, v: x => x.after, c: x => x.after < 0 ? 'bad' : '' }])] })),
          card('Regular payments expected next', 'From the payment rhythm, whether or not they’re scheduled in YNAB.', table({ name: 'expected', plot: { x: r => r.next.slice(5) + ' ' + r.payee, y: ['Amount'] }, rows: [...X.active].sort((a, b) => (a.next < b.next ? -1 : 1)), go: r => ({ payee: r.payee }), cols: [{ h: 'About', v: r => r.next }, { h: 'Payee', v: r => r.payee, w: 1 }, { h: 'Amount', n: 1, v: r => r.typical }, { h: 'How often', v: r => r.rhythm }] })));
    }],

    patterns: ['Patterns', () => {
      const buys = X.spend.filter(l => l.amt < 0), total = F.sum(buys, l => -l.amt), n = X.months.length;
      const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((k, i) => { const ls = buys.filter(l => (new Date(l.date + 'T00:00:00Z').getUTCDay() + 6) % 7 === i); return { k, ls, total: F.sum(ls, l => -l.amt) }; });
      const dom = Array.from({ length: 31 }, (_, i) => F.sum(buys.filter(l => +l.date.slice(8, 10) === i + 1), l => -l.amt) / (n || 1));
      // Size steps suit the currency: kroner amounts are about ten times euro or dollar ones.
      const k = /NOK|SEK|DKK/.test(cur.iso_code || '') ? 10 : 1, steps = [0, 10, 25, 50, 100, 250, 500, 1000, 2500, Infinity].map(x => x * k);
      const sizes = steps.slice(0, -1).map((lo, i) => { const ls = buys.filter(l => -l.amt >= lo && -l.amt < steps[i + 1]); return { lo, hi: steps[i + 1], ls, total: F.sum(ls, l => -l.amt) }; }).filter(r => r.ls.length);
      const season = NAMES.map((name, i) => { const r = X.shown.everyMonth.filter(x => +x.m.slice(5) === i + 1 && x.m !== D.now); return { name, n: r.length, spend: F.mean(r.map(x => x.spend)), income: F.mean(r.map(x => x.income)) }; });
      const odd = F.unusual(V, X.months), big = [...buys].sort((a, b) => a.amt - b.amt).slice(0, 50);
      const ways = F.breakdown(X.spend, l => l.account, X.months), days = new Set(buys.map(l => l.date)).size, possible = F.sum(X.months, F.daysIn);
      return tiles(tile('Purchases / month', num(buys.length / (n || 1))), tile('Typical purchase', money(F.median(buys.map(l => -l.amt))), `average ${money(F.mean(buys.map(l => -l.amt)))}`), tile('Days with no spending', possible ? pct(1 - days / possible) : '–', `${possible - days} of ${possible} days`), tile('Month-to-month swing', X.shown.avg.spend > 0 ? '±' + pct(F.sd(X.shown.rows.map(r => r.spend)) / X.shown.avg.spend) : '–', 'how uneven the months are'))
        + cols(card('Day of the week', 'Per month, by the date in YNAB (card purchases can be booked a few days late).', chart('bar', week.map(r => r.k), [['Per month', week.map(r => r.total / (n || 1)), BLUE]], { label: 'Spending by day of the week', x: 'Day' })),
          card('Day of the month', 'Average per month.', chart('bar', dom.map((_, i) => i + 1), [['Average', dom, BLUE]], { label: 'Spending by day of the month', x: 'Day' })),
          card('Small and big purchases', 'How much the little ones really add up to.', table({ name: 'sizes', plot: { x: r => r.hi === Infinity ? num(r.lo) + ' and up' : `${num(r.lo)}–${num(r.hi)}`, y: ['Per month'] }, rows: sizes, go: r => ({ ids: r.ls.map(l => l.id), label: `purchases from ${num(r.lo)}` }), cols: [{ h: 'Size', v: r => r.lo, t: r => r.hi === Infinity ? num(r.lo) + ' and up' : `${num(r.lo)}–${num(r.hi)}` }, { h: 'Purchases', n: 1, v: r => r.ls.length }, { h: 'Of purchases', n: 1, v: r => r.ls.length / buys.length, t: r => pct(r.ls.length / buys.length) }, { h: 'Per month', n: 1, v: r => r.total / n }, { h: 'Of the money', n: 1, v: r => r.total / total, t: r => pct(r.total / total) }] })),
          card('Time of year', 'Average for each calendar month over all full months of history.', chart('bar', season.map(r => r.name), [['Income', season.map(r => r.income), BLUE], ['Spending', season.map(r => r.spend), ORANGE]], { label: 'Income and spending by time of year' })),
          card('Paid from', 'Chosen period.', table({ name: 'paid-from', rows: ways, go: r => ({ account: r.key, kind: 'spend', ...span(X.months) }), cols: [{ h: 'Account', v: r => r.key }, { h: 'Per month', n: 1, v: r => r.avg }, { h: 'Share', n: 1, v: r => r.share, t: r => pct(r.share) }, { h: 'Purchases', n: 1, v: r => r.count }] })),
          card('Biggest purchases', 'Top 50 in the chosen period.', lineTable(big, 'biggest')),
          card('Unusually large for their category', 'More than 4× what’s normal for that category, chosen period.', table({ name: 'unusual', plot: { x: l => l.date + ' ' + l.payee, y: ['Amount', 'Normal'] }, rows: odd, empty: 'None.', go: l => ({ cat: l.cat, payee: l.payee }), cols: [{ h: 'Date', v: l => l.date }, { h: 'Payee', v: l => l.payee, w: 1 }, { h: 'Category', v: l => l.cat }, { h: 'Amount', n: 1, v: l => -l.amt }, { h: 'Normal', n: 1, v: l => l.usual }, { h: 'Times', n: 1, v: l => l.times, t: l => num(l.times, 1) + '×' }] })));
    }],

    // The reports of the Toolkit for YNAB extension: see toolkit.js.
    toolkit: ['Toolkit', () => window.FinToolkit.draw({ D, V, X, S, esc, num, money, pct, signed, mon, card, table, chart, views, plainTable, later, makeChart, open, HUES, BLUE, ORANGE, GREY,
      redraw: draw, rawChart: (canvas, config) => { const c = new Chart(canvas, config); charts.push(c); return c; } })],

    transactions: ['Transactions', () => {
      const f = S.filter, L = (f.all ? D : V).lines, opts = (list, v) => `<option value="">All</option>` + [...new Set(list)].filter(Boolean).sort((a, b) => a.localeCompare(b)).map(x => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
      later.push(() => {
        const form = $('#find'), show = () => {
          const v = Object.fromEntries(new FormData(form)), q = v.q.trim().toLowerCase(), ids = f.ids && new Set(f.ids);
          const ls = L.filter(l => (!ids || ids.has(l.id)) && (!v.kind || l.kind === v.kind) && (!v.cat || l.cat === v.cat) && (!v.group || l.group === v.group) && (!v.account || l.account === v.account) && (!f.payee || l.payee === f.payee)
            && (!v.from || l.m >= v.from) && (!v.to || l.m <= v.to) && (!v.min || Math.abs(l.amt) >= +v.min) && (!v.max || Math.abs(l.amt) <= +v.max) && (!q || `${l.payee} ${l.cat} ${l.group} ${l.memo} ${l.account}`.toLowerCase().includes(q))).reverse();
          const out = -F.sum(ls.filter(l => l.amt < 0), l => l.amt), into = F.sum(ls.filter(l => l.amt > 0), l => l.amt), per = F.groupBy(ls, l => l.m), ms = ls.length ? F.monthsBetween(ls[ls.length - 1].m, ls[0].m) : [];
          stopCharts(); later = [];
          $('#found').innerHTML = tiles(tile('Lines', num(ls.length)), tile('Out', money(out)), tile('In', money(into)), tile('Net', money(into - out), '', tone(into - out)), tile('Average', ls.length ? money(F.mean(ls.map(l => Math.abs(l.amt)))) : '–'), tile('Per month', ms.length ? money((into - out) / ms.length) : '–', `over ${ms.length} months`))
            + (ms.length > 1 ? chart('bar', ms.map(mon), [['Net per month', ms.map(m => F.sum(per.get(m) || [], l => l.amt)), BLUE]], { height: 170, only: true }) : '') + lineTable(ls, 'transactions', 300, false);
          start();
        };
        form.oninput = show; form.onsubmit = e => e.preventDefault();
        $('#clear').onclick = () => { S.filter = {}; draw(); };
        show();
      });
      const kinds = [['', 'Everything'], ['spend', 'Spending'], ['income', 'Income'], ['saved', 'To savings'], ['borrowed', 'Borrowed'], ['transfer', 'Transfers'], ['growth', 'In tracking accounts'], ['trackMove', 'Transfers seen from tracking accounts'], ['adjust', 'Corrections'], ['start', 'Opening balances'], ['unsorted', 'Money in, no category']];
      return card('Find transactions', 'Split purchases are shown as one line per part.', `<form id="find" class="controls">
          <label>Search <input name="q" type="search" value="${esc(f.q || '')}" placeholder="payee, note…"></label>
          <label>Type <select name="kind">${kinds.map(([v, t]) => `<option value="${v}"${v === (f.kind || '') ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
          <label>Group <select name="group">${opts(L.map(l => l.group), f.group)}</select></label>
          <label>Category <select name="cat">${opts(L.map(l => l.cat), f.cat)}</select></label>
          <label>Account <select name="account">${opts(L.map(l => l.account), f.account)}</select></label>
          <label>From <input name="from" type="month" value="${esc(f.from || '')}"></label><label>To <input name="to" type="month" value="${esc(f.to || '')}"></label>
          <label>Min <input name="min" type="number" min="0" style="width:90px"></label><label>Max <input name="max" type="number" min="0" style="width:90px"></label>
          <button type="button" id="clear">Clear all</button></form>
          ${f.payee || f.ids ? `<p class="note">Only showing: <b>${esc(f.payee || f.label)}</b>. “Clear all” shows everything again.</p>` : ''}${f.all && V !== D ? '<p class="note">Switched-off categories are included here, to match the tab you came from.</p>' : ''}<div id="found"></div>`);
    }],
  };

  /* ───────── tables used in more than one place ───────── */
  const catTable = rows => table({ name: 'categories', rows, go: r => ({ cat: r.cat, group: r.group, ...span(X.months) }), cols: [{ h: 'Category', v: r => r.cat }, { h: 'Group', v: r => r.group, c: () => 'dim' }, { h: 'Per month', n: 1, v: r => r.avg }, { h: 'Per year', n: 1, v: r => r.avg * 12 }, { h: 'Share', n: 1, v: r => r.share, t: r => pct(r.share) }, { h: 'Of income', n: 1, v: r => X.avg.income > 0 ? r.avg / X.avg.income : null, t: r => pct(X.avg.income > 0 ? r.avg / X.avg.income : null) }, { h: 'Times', n: 1, v: r => r.count }, { h: 'Middle', n: 1, v: r => r.median }] });
  const moverTable = (keyOf, filter) => table({ name: 'changes', plot: { y: ['Change'] }, rows: movers(keyOf), go: r => ({ ...filter(r), from: X.before[0], to: X.months[X.months.length - 1] }), cols: [{ h: 'Name', v: r => r.key, w: 1 }, { h: 'Before', n: 1, v: r => r.before }, { h: 'Now', n: 1, v: r => r.now }, { h: 'Change', n: 1, v: r => r.diff, t: r => signed(r.diff), c: r => tone(r.diff, true) }, { h: '%', n: 1, v: r => r.pct, t: r => pct(r.pct, true) }, { h: 'Times', n: 1, v: r => r.countNow - r.countBefore, t: r => `${r.countBefore} → ${r.countNow}` }, { h: 'More often', n: 1, v: r => r.often, t: r => r.often == null ? '–' : signed(r.often) }, { h: 'Per purchase', n: 1, v: r => r.each, t: r => r.each == null ? '–' : signed(r.each) }] });
  const lineTable = (rows, name, max = 100, plot = { x: l => l.date + ' ' + l.payee, y: ['Amount'] }) => table({ name, rows, max, plot, empty: 'None.', cols: [{ h: 'Date', v: l => l.date }, { h: 'Payee', v: l => l.payee, w: 1 }, { h: 'Category', v: l => l.cat }, { h: 'Amount', n: 1, v: l => l.amt, t: l => num(l.amt, 2), c: l => l.amt > 0 ? 'good' : '' }, { h: 'Account', v: l => l.account }, { h: 'Note', v: l => l.memo, w: 1 }] });
  function feeTable() {
    const ls = F.fees(V, X.months), rows = [...F.groupBy(ls, l => l.payee + ' · ' + l.account)].map(([key, x]) => ({ key, x, total: -F.sum(x, l => l.amt) })).sort((a, b) => b.total - a.total), t = F.sum(rows, r => r.total);
    return `<p><b>${money(t)}</b> in total, ${money(X.months.length ? t / X.months.length : 0)} a month.</p>` + table({ name: 'fees', plot: { y: ['Total'] }, rows, empty: 'None spotted.', go: r => ({ ids: r.x.map(l => l.id), label: r.key }), cols: [{ h: 'What', v: r => r.key, w: 1 }, { h: 'Times', n: 1, v: r => r.x.length }, { h: 'Total', n: 1, v: r => r.total }] });
  }
  // Every category, year by year, using all the history.
  function yearGrid() {
    const ms = [...X.all, D.now], years = [...new Set(ms.map(m => m.slice(0, 4)))], count = y => ms.filter(m => m.startsWith(y)).length;
    const rows = F.breakdown(F.spending(V, ms), l => l.group + ' › ' + l.cat, ms).map(r => ({ ...r, y: Object.fromEntries(years.map(y => [y, F.sum(ms.filter(m => m.startsWith(y)), m => r.per[m])])) }));
    return card('Year by year', 'All history, average per month so part years compare fairly.', table({ name: 'years-by-category', plot: { y: years.slice(-3).map(y => `${y} (${count(y)} mo)`) }, rows, go: r => ({ cat: r.cat, group: r.group }), cols: [{ h: 'Category', v: r => r.key }, ...years.map(y => ({ h: `${y} (${count(y)} mo)`, n: 1, v: r => r.y[y] / count(y) })), { h: 'All-time total', n: 1, v: r => r.total }], total: ['All', ...years.map(y => num(F.sum(rows, r => r.y[y]) / count(y))), num(F.sum(rows, r => r.total))] }));
  }

  /* "What if": the next 24 months of cash with changed income, spending, savings or a one-off cost. */
  function whatIf() {
    const a = X.last12;
    later.push(() => {
      const form = $('#whatif'); let c = null;
      const show = () => {
        const v = k => +form[k].value || 0, net = v('income') - v('spend') - v('saved') + v('other'), now = Math.round(a.income) - Math.round(a.spend) - Math.round(a.saved) + Math.round(a.cash.other);   // the same whole numbers as in the boxes
        const run = (step, once = 0) => Array.from({ length: 25 }, (_, i) => X.bal.cash - (i ? once : 0) + step * i), A = run(now), B = run(net, v('once')), out = B.findIndex(x => x < 0);
        $('#whatout').innerHTML = `Cash changes by <b class="${tone(net)}">${signed(net)}</b> a month. In 12 months: <b>${money(B[12])}</b> (${signed(B[12] - A[12])} against carrying on as now). ${out >= 0 ? `<b class="bad">Runs out in ${out ? mon(F.addMonths(D.now, out)) : 'this month'}.</b>` : ''}`;
        $('#whattable').innerHTML = `<table><thead><tr><th>Month</th><th class="n">As now</th><th class="n">What if</th><th class="n">Difference</th></tr></thead><tbody>${A.map((x, i) => `<tr><td>${mon(F.addMonths(D.now, i))}</td><td class="n">${num(x)}</td><td class="n${B[i] < 0 ? ' bad' : ''}">${num(B[i])}</td><td class="n">${signed(B[i] - x)}</td></tr>`).join('')}</tbody></table>`;
        if (!window.Chart) return;
        if (c) { c.data.datasets[0].data = A; c.data.datasets[1].data = B; c.update(); }
        else c = charts[charts.push(new Chart($('#whatchart'), { type: 'line', data: { labels: A.map((_, i) => mon(F.addMonths(D.now, i))), datasets: [{ label: 'As now', data: A, borderColor: GREY, backgroundColor: GREY, borderDash: [5, 4], borderWidth: 2, pointRadius: 0 }, { label: 'What if', data: B, borderColor: BLUE, backgroundColor: BLUE, borderWidth: 2, pointRadius: 0 }] }, options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false }, plugins: { tooltip: { callbacks: { label: t => ` ${t.dataset.label}: ${money(t.raw)}` } } }, scales: { y: { ticks: { callback: x => num(x) } } } } })) - 1];
      };
      form.oninput = show; form.onsubmit = e => e.preventDefault(); show();
    });
    const field = (k, t, v) => `<label>${t} <input name="${k}" type="number" step="100" value="${Math.round(v)}" style="width:110px"></label>`;
    return card('What if…', `Over the last ${a.months} full months, the cash in your budget accounts really changed by <b>${signed(a.cash.total)}</b> a month, one-off purchases included. The forecast carries that on in a straight line; change a number to see what happens. “Other” is borrowed money, corrections, and transfers to accounts that are switched off or deleted.`,
      `<form id="whatif" class="controls">${field('income', 'Income / month', a.income)}${field('spend', 'Spending / month', a.spend)}${field('saved', 'To savings / month', a.saved)}${field('other', 'Other / month', a.cash.other)}${field('once', 'One-off cost', 0)}</form><p id="whatout"></p>` + views('what-if', 'chart', '<div class="chart"><canvas id="whatchart" role="img" aria-label="Cash over the next 24 months"></canvas></div>', '<div class="scroll" id="whattable"></div>', () => {}));
  }

  /* ───────── drawing ───────── */
  const stopCharts = () => { charts.forEach(c => c.destroy()); charts = []; };
  function start() { const run = later; later = []; run.forEach(f => f()); }
  function draw() {
    if (!D) return;
    const tab = TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'matters';
    stopCharts(); later = []; S.tab = tab;
    const periods = [['3', 'Last 3 months'], ['6', 'Last 6 months'], ['12', 'Last 12 months'], ['24', 'Last 24 months'], ['ytd', 'This year'], ['ly', 'Last year'], ['all', 'All history']];
    let html;
    if (!X.months.length && !['matters', 'overview', 'cashflow', 'worth', 'budget', 'toolkit', 'transactions'].includes(tab)) html = card('No full months in this period', 'Choose a longer period above. The current month isn’t included in averages until it’s over.', '');
    else html = TABS[tab][1]();
    $('#app').innerHTML = (DEMO ? '<div class="demo">These are made-up numbers, for trying the page.</div>' : '')
      + `<div class="controls">${S.plans.length > 1 ? `<label>Budget <select id="plan">${S.plans.map(p => `<option value="${esc(p.id)}"${p.id === D.plan.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        <label>Period <select id="period">${periods.map(([v, t]) => `<option value="${v}"${v === S.period ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <span class="dim">Averages use full months only. All amounts in ${esc(cur.iso_code || 'your budget’s currency')}. Read ${esc(S.at)}.</span></div>
        ${accountPicker()}${categoryPicker(tab)}
        <nav class="tabs">${Object.entries(TABS).map(([k, [t]]) => `<a href="#${k}"${k === tab ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>` + html;
    $('#period').onchange = e => { S.period = e.target.value; work(); draw(); };
    startPicker(); startCategoryPicker();
    if ($('#plan')) $('#plan').onchange = e => load(e.target.value);
    start();
  }
  function use(plan, plans) {
    All = F.build(plan); S.off = null; D = F.without(All, offAccounts()); cur = plan.currency_format || {}; S.plans = plans; S.filter = {};
    S.at = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    work(); draw();
  }
  const say = (emoji, html) => { D = null; stopCharts(); $('#app').innerHTML = `<div class="card"><div class="empty"><span class="big">${emoji}</span>${html}</div></div>`; };

  /* ───────── getting the data ───────── */
  async function load(plan) {
    say('⏳', 'Reading your budget from YNAB…');
    try {
      const { connected } = await Family.call('ynab', 'status');
      $('#refresh').hidden = $('#disconnect').hidden = !connected;
      if (!connected) return askForToken();
      const got = await Family.call('ynab', 'data' + (plan ? '?plan=' + encodeURIComponent(plan) : ''));
      use(got.plan, got.plans);
    } catch (e) { console.error(e); say('😕', esc(e.message)); }
  }
  function askForToken() {
    $('#app').innerHTML = `<section class="card connect"><h3>Connect YNAB</h3>
      <ol><li>Open <a href="https://app.ynab.com/settings/developer" target="_blank" rel="noopener">YNAB’s Developer Settings</a>.</li>
      <li>Under “Personal Access Tokens”, choose “New Token”.</li><li>Copy the token and paste it here.</li></ol>
      <form class="addrow"><input name="token" type="password" autocomplete="off" placeholder="YNAB token" aria-label="YNAB token" required><button class="btn">Connect</button></form>
      <p class="note" id="msg" role="status"></p>
      <p class="note">The token is kept on the server, where no web page can read it. This page only reads from YNAB and never changes anything there. Nobody else in the family can see your budget. You can delete the token in YNAB at any time.</p>
      <p class="note"><a href="?demo">Look around with made-up numbers first</a></p></section>`;
    $('.connect form').onsubmit = async e => {
      e.preventDefault(); const box = e.target.token, btn = e.target.querySelector('button');
      btn.disabled = true; $('#msg').textContent = 'Checking with YNAB…';
      try { await Family.call('ynab', 'connect', { token: box.value.trim() }); box.value = ''; load(); }
      catch (err) { $('#msg').textContent = err.message; btn.disabled = false; }
    };
  }
  $('#refresh').onclick = () => load();
  $('#disconnect').onclick = async () => {
    if (!confirm('Disconnect YNAB? The saved token is forgotten. Nothing changes in YNAB.')) return;
    try { await Family.call('ynab', 'disconnect', {}); load(); } catch (e) { alert('That didn’t work: ' + e.message); }
  };
  addEventListener('hashchange', draw);

  if (DEMO) { const d = new Date(), p = n => String(n).padStart(2, '0'), plan = window.demoPlan(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`); use(plan, [plan]); }
  else load();
})();
