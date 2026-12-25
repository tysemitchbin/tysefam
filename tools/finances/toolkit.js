/* ════════════════════════════════════════════════════════════════
   FINANCES: the "Toolkit" tab. The nine reports of the Toolkit for YNAB browser
   extension, redrawn for this page (our own code, same ideas and options).

   FinToolkit.draw(H) returns the tab's HTML. H is what app.js hands over: the data
   (D = every category, V = without switched-off ones, X = worked-out figures) and its
   helpers (chart, table, views, money…). FinToolkit's sums at the top are plain
   functions, so they can be tested without a page.
═════════════════════════════════════════════════════════════════ */
(function (root) {
  const F = typeof module !== 'undefined' ? require('./calc.js') : root.Fin;

  /* ───────── the sums ───────── */
  // Money in and out of the budget accounts per month. Moves between budget accounts and opening balances don't count.
  function inOut(D, months) {
    const budget = new Set(D.accounts.filter(a => a.on_budget).map(a => a.id)), rows = new Map(months.map(m => [m, { m, in: 0, out: 0 }]));
    D.lines.forEach(l => { const r = rows.get(l.m); if (r && budget.has(l.accountId) && l.kind !== 'transfer' && l.kind !== 'start') r[l.amt > 0 ? 'in' : 'out'] += l.amt; });
    return [...rows.values()].map(r => ({ ...r, diff: r.in + r.out }));
  }
  // Each account's balance at the end of every day from `from` until today.
  function daily(D, from) {
    const n = Math.max(0, F.daysApart(from, D.today)) + 1, days = Array.from({ length: n }, (_, i) => F.addDays(from, i));
    const per = new Map(D.accounts.map(a => [a.id, Array(n).fill(0)]));
    D.lines.forEach(l => { const row = per.get(l.accountId); if (row && l.date <= D.today) row[Math.max(0, F.daysApart(from, l.date))] += l.amt; });
    return { days, accounts: D.accounts.map(a => { let t = 0; return { ...a, data: per.get(a.id).map(x => (t += x)) }; }) };
  }
  // The straight line that fits a row of numbers best.
  function trend(data) {
    const n = data.length, mx = (n - 1) / 2, my = F.mean(data);
    const slope = n > 1 ? F.sum(data.map((y, i) => (i - mx) * (y - my))) / F.sum(data.map((_, i) => (i - mx) ** 2)) : 0;
    return data.map((_, i) => my + slope * (i - mx));
  }
  // Spending per day of the month (31 numbers for each month). refunds = let money back make it smaller.
  function perDay(V, months, refunds) {
    const out = new Map(months.map(m => [m, Array(31).fill(0)]));
    V.lines.forEach(l => { if (l.kind === 'spend' && (l.amt < 0 || refunds) && out.has(l.m)) out.get(l.m)[+l.date.slice(8, 10) - 1] -= l.amt; });
    return out;
  }
  // Where the money came from and went to, as arrows: [{from, to, amt, side}].
  function breakdown(D, months, o) {
    const s = new Set(months), ls = D.lines.filter(l => s.has(l.m)), arrows = [];
    let into = 0, out = 0;
    [...F.groupBy(ls.filter(l => l.kind === 'income'), l => l.payee)].map(([k, x]) => [k, F.sum(x, l => l.amt)]).sort((a, b) => b[1] - a[1])
      .forEach(([from, amt]) => { if (amt > 0.005) { into += amt; if (o.income) arrows.push({ from, to: 'Budget', amt, side: 'in' }); } });
    let plus = 0;
    const groups = [...F.groupBy(ls.filter(l => l.kind === 'spend' || l.kind === 'saved'), l => l.group || 'Other')].map(([group, x]) => {
      const cats = [...F.groupBy(x, l => l.cat || 'Other')].map(([cat, y]) => ({ cat, amt: -F.sum(y, l => l.amt) })).sort((a, b) => b.amt - a.amt);
      cats.filter(c => c.amt < -0.005).forEach(c => { into -= c.amt; plus -= c.amt; if (o.income && !o.group) arrows.push({ from: c.cat + ' (money back)', to: 'Budget', amt: -c.amt, side: 'in' }); });
      const real = cats.filter(c => c.amt > 0.005);
      return { group, cats: real, amt: F.sum(real, c => c.amt) };
    }).filter(g => g.amt > 0.005).sort((a, b) => b.amt - a.amt);
    if (o.income && o.group && plus > 0) arrows.push({ from: 'Money back', to: 'Budget', amt: plus, side: 'in' });
    groups.forEach(g => { out += g.amt; if (o.expense) { arrows.push({ from: 'Budget', to: g.group, amt: g.amt, side: 'out' }); if (o.cats) g.cats.forEach(c => arrows.push({ from: g.group, to: c.cat, amt: c.amt, side: 'sub' })); } });
    if (o.net && Math.abs(into - out) > 0.005) arrows.push(into > out ? { from: 'Budget', to: 'Net gain', amt: into - out, side: 'out' } : { from: 'Net loss', to: 'Budget', amt: out - into, side: 'in' });
    return { arrows, into, out };
  }
  /* Net worth over the next ten years: replays your own past weeks in random order, 500 times over, and
     sees where those imagined futures end up. Always the same answer for the same data. */
  function futures(D, months, runs = 500, years = 10) {
    const s = new Set(months), start = F.sum(D.accounts, a => a.balance), ls = D.lines.filter(l => s.has(l.m) && l.kind !== 'start' && l.date <= D.today);
    if (!ls.length) return null;
    const first = ls[0].date, weeks = Array(Math.floor(F.daysApart(first, ls[ls.length - 1].date) / 7) + 1).fill(0);
    ls.forEach(l => { weeks[Math.floor(F.daysApart(first, l.date) / 7)] += l.amt; });
    let seed = 12345; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const points = years * 12, at = Array.from({ length: points + 1 }, () => []);
    for (let r = 0; r < runs; r++) {
      let v = start, done = 0; at[0].push(v);
      for (let p = 1; p <= points; p++) { for (const until = Math.round(p * 52.18 / 12); done < until; done++) v += weeks[Math.floor(rnd() * weeks.length)]; at[p].push(v); }
    }
    at.forEach(x => x.sort((a, b) => b - a));
    return { start, weeks: weeks.length, bands: [10, 25, 50, 75, 90].map(c => ({ c, data: at.map(x => x[Math.min(runs - 1, Math.floor(runs * c / 100))]) })) };
  }

  /* Income Breakdown, made small enough to see at once: at most `max` things in a column. The smallest income, groups
     and categories (inside their own group) become "3 others". Amounts always add up to the same. */
  function fold(arrows, max) {
    const net = n => n === 'Net gain' || n === 'Net loss', isCat = a => a.side !== 'in' && a.side !== 'out';
    const column = (side, end) => {   // old name → the name it's shown under
      const all = arrows.filter(a => a.side === side).sort((a, b) => b.amt - a.amt), free = all.filter(a => !net(a[end]));
      if (all.length <= max) return new Map();
      const small = free.slice(Math.max(0, max - 1 - (all.length - free.length)));
      return new Map(small.map(a => [a[end], `${small.length} others`]));
    };
    const ins = column('in', 'from'), groups = column('out', 'to');
    let cats = arrows.filter(isCat).map(a => ({ ...a, from: groups.get(a.from) || a.from }));
    const big = [...cats].sort((a, b) => b.amt - a.amt);
    for (let k = big.length; k >= 0; k--) {
      const rest = F.groupBy(big.slice(k), a => a.from);
      if (k + rest.size > max && k) continue;
      const kept = new Set(big.slice(0, k)); for (const ls of rest.values()) if (ls.length === 1) kept.add(ls[0]);
      cats = cats.map(a => (kept.has(a) ? a : { ...a, to: `${rest.get(a.from).length} others` })); break;
    }
    const out = new Map();
    [...arrows.filter(a => a.side === 'in').map(a => ({ ...a, from: ins.get(a.from) || a.from })), ...arrows.filter(a => a.side === 'out').map(a => ({ ...a, to: groups.get(a.to) || a.to })), ...cats]
      .forEach(a => { const k = JSON.stringify([a.side, a.from, a.to]), had = out.get(k); if (had) had.amt += a.amt; else out.set(k, { ...a }); });
    // "Others" comes last: in its column, and for categories inside their group, in the groups' order, so bands don't cross.
    const list = [...out.values()], other = n => /^\d+ others$/.test(n), last = (ls, end) => ls.sort((a, b) => other(a[end]) - other(b[end]));
    const gs = last(list.filter(a => a.side === 'out'), 'to'), subs = list.filter(isCat);
    return [...last(list.filter(a => a.side === 'in'), 'from'), ...gs, ...gs.flatMap(g => last(subs.filter(a => a.from === g.to), 'to'))];
  }

  /* ───────── the drawings ───────── */
  const IN = '#8ed0df', OUT = '#ea6a51';   // the extension's own blue and red
  const REPORTS = [['worth', 'Net Worth'], ['inout', 'Inflow/Outflow'], ['cats', 'Spending By Category'], ['payees', 'Spending By Payee'], ['ive', 'Income vs. Expense'],
    ['flow', 'Income Breakdown'], ['balance', 'Balance Over Time'], ['outflow', 'Outflow Over Time'], ['forecast', 'Forecast']];

  function draw(H) {
    const { D, V, X, S, esc, num, money, pct, signed, mon, card, table, chart, views, plainTable, later, rawChart, open, redraw, HUES, BLUE, ORANGE, GREY } = H;
    const K = (S.kit = S.kit || { report: 'worth', on: {} });
    const months = S.period === 'ly' ? X.months : [...X.months, D.now], range = { from: months[0], to: months[months.length - 1] };
    // Said under the reports that show a net figure while some categories are switched off (V isn't D then).
    const realNet = net => V === D ? '' : ` <strong>Switched-off categories are left out, so the net here isn’t your real one. Counting everything it’s ${signed(net)}.</strong>`;
    const on = (key, start) => K.on[key] ?? start, label = m => mon(m) + (m === D.now ? ' so far' : '');
    // Tick boxes above a report: [key, text, on to begin with]
    const options = (...list) => `<div class="controls">${list.map(([k, t, d]) => `<label><input type="checkbox" data-kit="${k}"${on(k, d) ? ' checked' : ''}> ${t}</label>`).join('')}</div>`;
    const LINE = { type: 'line', borderWidth: 2, order: -1, borderColor: '#3f5e44', backgroundColor: '#3f5e44' };
    let n = 0;

    // A ring with the biggest slices in colour and the rest together in grey. pick(row) runs when a slice is clicked.
    function ring(name, rows, cols, pick) {
      const bars = on('bars', false), top = rows.slice(0, HUES.length), rest = F.sum(rows.slice(HUES.length), r => r.total), id = 'kitring' + ++n, total = F.sum(rows, r => r.total);
      const shown = [...top.map((r, i) => [r.key, r.total, HUES[i], r]), ...(rest > 0 ? [[`${rows.length - top.length} others`, rest, GREY]] : [])];
      if (!rows.length) return '<p class="note">No spending in this period.</p>';
      let drawn = false;
      return views('toolkit-' + name, 'chart', `<div class="kitring"><div class="chart" style="height:360px"><canvas id="${id}" role="img" aria-label="${esc(name)}"></canvas></div>
        <div><p><b>${money(total)}</b> in total</p>${shown.map(([k, t, c]) => `<div class="kitkey"><i style="background:${c}"></i><span>${esc(k)}</span><b>${num(t)}</b><span class="dim">${pct(t / total)}</span></div>`).join('')}</div></div>`,
      plainTable({ name: 'toolkit-' + name, rows, cols, go: pick }).html, v => {
        if (v !== 'chart' || drawn || !root.Chart) return; drawn = true;
        rawChart(document.getElementById(id), { type: bars ? 'bar' : 'doughnut', data: { labels: shown.map(x => x[0]), datasets: [{ label: 'Spending', data: shown.map(x => x[1]), backgroundColor: shown.map(x => x[2]), borderColor: '#fffdf7', borderWidth: bars ? 0 : 2 }] },
          options: { responsive: true, maintainAspectRatio: false, animation: false, onClick: (e, hit) => { const r = hit.length && shown[hit[0].index][3]; if (r) open(pick(r)); },
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + money(c.raw) + ' · ' + pct(c.raw / total) } } }, ...(bars ? { scales: { x: { grid: { display: false } }, y: { ticks: { callback: v => num(v) } } } } : { cutout: '55%' }) } });
      });
    }

    const DRAW = {
      worth() {
        const W = X.worth.rows.filter(r => months.includes(r.m)), flip = on('flip', false) ? -1 : 1;
        return ['Assets and debts at the end of each month, with net worth as the line.', options(['flip', 'Flip debt (draw it below zero)', false])
          + chart('bar', W.map(r => label(r.m)), [['Debts', W.map(r => r.debts * flip), OUT], ['Assets', W.map(r => r.assets), IN], ['Net worth', W.map(r => r.net), '#3f5e44', LINE]], { label: 'Toolkit net worth', height: 380 })];
      },
      inout() {
        const R = inOut(D, months);
        return ['Everything that came into and went out of your budget accounts, savings included, with the difference as the line.',
          chart('bar', R.map(r => label(r.m)), [['Inflows', R.map(r => r.in), IN], ['Outflows', R.map(r => r.out), OUT], ['Difference', R.map(r => r.diff), '#3f5e44', LINE]], { label: 'Toolkit inflow and outflow', height: 380, stacked: true })];
      },
      cats() {
        const ls = F.spending(V, months), groups = F.breakdown(ls, l => l.group, months).filter(r => r.total > 0.005), g = groups.some(r => r.key === K.group) ? K.group : '';
        const rows = g ? F.breakdown(ls.filter(l => l.group === g), l => l.cat, months).filter(r => r.total > 0.005) : groups;
        const cols = [{ h: g ? 'Category' : 'Group', v: r => r.key }, { h: 'Total', n: 1, v: r => r.total }, { h: 'Per month', n: 1, v: r => r.avg }, { h: 'Share', n: 1, v: r => r.share, t: r => pct(r.share) }];
        return ['Pick a group to see the categories inside it. Click a slice for its transactions.', `<div class="controls"><label>Show <select data-kitgroup><option value="">All groups</option>${groups.map(r => `<option${r.key === g ? ' selected' : ''}>${esc(r.key)}</option>`).join('')}</select></label></div>`
          + options(['bars', 'Bar chart', false]) + ring('spending-by-category', rows, cols, r => (g ? { group: g, cat: r.key, ...range } : { group: r.key, ...range }))];
      },
      payees() {
        const rows = F.breakdown(F.spending(V, months), l => l.payee, months).filter(r => r.total > 0.005);
        return ['Click a slice for its transactions.', options(['bars', 'Bar chart', false]) + ring('spending-by-payee', rows, [{ h: 'Payee', v: r => r.key, w: 1 }, { h: 'Total', n: 1, v: r => r.total }, { h: 'Per month', n: 1, v: r => r.avg }, { h: 'Share', n: 1, v: r => r.share, t: r => pct(r.share) }, { h: 'Times', n: 1, v: r => r.count }], r => ({ payee: r.key, ...range }))];
      },
      ive() {
        const s = new Set(months), per = (ls, sign) => months.map(m => sign * F.sum(ls.filter(l => l.m === m), l => l.amt)), add = a => F.sum(a);
        const inc = V.lines.filter(l => l.kind === 'income' && s.has(l.m)), exp = F.spending(V, months), all = F.average(F.monthly(D, months)), ti = per(inc, 1), te = per(exp, -1), net = ti.map((x, i) => x - te[i]);
        const row = (name, v, cls = '', attr = '') => `<tr class="${cls}"${attr}><td>${name}</td>${v.map(x => `<td class="n">${num(x)}</td>`).join('')}<td class="n">${num(add(v) / months.length)}</td><td class="n">${num(add(v))}</td></tr>`;
        const by = (ls, f, sign) => [...F.groupBy(ls, f)].map(([k, x]) => ({ k, x, v: per(x, sign) })).sort((a, b) => add(b.v) - add(a.v)), wide = months.length + 3;
        const html = `<div class="scroll"><table class="ive"><thead><tr><th>Name</th>${months.map(m => `<th class="n">${label(m)}</th>`).join('')}<th class="n">Average</th><th class="n">Total</th></tr></thead><tbody>
          <tr class="kithead"><td colspan="${wide}">Income</td></tr>${by(inc, l => l.payee, 1).map(r => row(esc(r.k), r.v)).join('')}${row('Total income', ti, 'sum')}
          <tr class="kithead"><td colspan="${wide}">Expenses</td></tr>${by(exp, l => l.group, -1).map((g, i) => row(`<button type="button" class="mini" aria-expanded="false" data-kitfold="${i}">▸ ${esc(g.k)}</button>`, g.v) + by(g.x, l => l.cat, -1).map(c => row(esc(c.k), c.v, 'kitsub', ` data-under="${i}" hidden`)).join('')).join('')}${row('Total expenses', te, 'sum')}
          ${row('Net income', net, 'sum')}<tr class="sum"><td>Savings ratio</td>${net.map((x, i) => `<td class="n">${pct(ti[i] > 0 ? x / ti[i] : null)}</td>`).join('')}<td class="n"></td><td class="n">${pct(add(ti) > 0 ? add(net) / add(ti) : null)}</td></tr></tbody></table></div>`;
        const id = 'kitive'; let drawn = false;
        later.push(() => { const t = document.querySelector('.ive'); t.onclick = e => { const b = e.target.closest('[data-kitfold]'); if (!b) return; const show = b.getAttribute('aria-expanded') === 'false'; b.setAttribute('aria-expanded', show); b.textContent = (show ? '▾' : '▸') + b.textContent.slice(1); t.querySelectorAll(`[data-under="${b.dataset.kitfold}"]`).forEach(r => { r.hidden = !show; }); }; });
        return ['Click a group to open its categories. The average counts the current month too, as the Toolkit does.' + realNet(all.net * months.length), views('toolkit-income-vs-expense', 'table', `<div class="chart" style="height:380px"><canvas id="${id}" role="img" aria-label="Income, expenses and net income per month"></canvas></div>`, html, v => {
          if (v !== 'chart' || drawn || !root.Chart) return; drawn = true;
          H.makeChart(document.getElementById(id), 'bar', months.map(label), [['Income', ti, IN], ['Expenses', te, OUT], ['Net income', net, '#3f5e44', LINE]]);
        })];
      },
      flow() {
        // Drawn to fit the card and the window, and again when the width changes (or the chart is shown after the table).
        later.push(() => {
          const el = document.getElementById('kitflow'); let was = 0;
          new ResizeObserver(() => requestAnimationFrame(() => { const w = Math.floor(el.clientWidth); if (!w || w === was) return; was = w; el.innerHTML = sankey(B.arrows, w, Math.min(700, Math.max(340, root.innerHeight - 230))); })).observe(el);
        });
        const o = { income: on('fIncome', true), expense: on('fExpense', true), cats: on('fCats', true), net: on('fNet', true), group: on('fGroup', false) }, B = breakdown(V, months, o), all = V === D ? B : breakdown(D, months, o);
        return [`${money(B.into)} in, ${money(B.out)} out (moves to savings included). Hover over a band for its amount. The smallest things are put together so it fits the screen; the table has every one.${realNet(all.into - all.out)}`, options(['fIncome', 'Show income', true], ['fExpense', 'Show expenses', true], ['fCats', 'Show categories', true], ['fNet', 'Show net loss/gain', true], ['fGroup', 'Group money back into one', false])
          + views('toolkit-income-breakdown', 'chart', '<div id="kitflow"></div>', plainTable({ name: 'toolkit-income-breakdown', rows: B.arrows, empty: 'Nothing to show.', cols: [{ h: 'From', v: a => a.from }, { h: 'To', v: a => a.to }, { h: 'Amount', n: 1, v: a => a.amt }] }).html, () => {})];
      },
      balance() {
        const from = months[0] + '-01', all = daily(D, from < D.today ? from : D.today), days = all.days, one = on('bOne', false), step = on('bStep', true);
        const used = all.accounts.filter(a => a.data.some(x => Math.abs(x) > 0.005)).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)), addUp = list => days.map((_, i) => F.sum(list, a => a.data[i]));
        let sets = one ? [['All accounts', addUp(used), BLUE]] : used.slice(0, HUES.length).map((a, i) => [a.name, a.data, HUES[i]]);
        if (!one && used.length > HUES.length) sets.push([`${used.length - HUES.length} other accounts`, addUp(used.slice(HUES.length)), GREY]);
        const more = { stepped: step ? 'before' : false }, lines = sets.map(([l, d, c]) => [l, d, c, more]), id = 'kitbal'; let drawn = false;
        if (on('bTrend', false)) sets.forEach(([l, d, c]) => lines.push(['Trend: ' + l, trend(d), c, { borderDash: [6, 5], borderWidth: 1.5 }]));
        // The table shows the last day of each month; a row per day would go on forever.
        const ends = days.map((d, i) => i).filter(i => i === days.length - 1 || days[i].slice(0, 7) !== days[i + 1].slice(0, 7));
        return ['Balance at the end of every day. The table shows month ends.', options(['bOne', 'One line for all accounts', false], ['bStep', 'Step graph', true], ['bTrend', 'Show trendline', false])
          + views('toolkit-balance', 'chart', `<div class="chart" style="height:400px"><canvas id="${id}" role="img" aria-label="Account balances per day"></canvas></div>`, plainTable({ name: 'toolkit-balance', rows: ends.reverse(), cols: [{ h: 'Date', v: i => days[i] }, ...sets.map(([h, d]) => ({ h, n: 1, v: i => d[i] }))] }).html, v => { if (v === 'chart' && !drawn && root.Chart) { drawn = true; H.makeChart(document.getElementById(id), 'line', days, lines); } })];
      },
      outflow() {
        const list = months.slice(-13), cum = on('oCum', true), per = perDay(V, list, on('oBack', true)), today = +D.today.slice(8, 10), last = F.daysIn(D.now), sumUp = a => { let t = 0; return a.map(x => (t += x)); };
        const until = (a, m) => a.map((x, i) => (i >= F.daysIn(m) || (m === D.now && i >= today) ? null : x)), style = m => m === D.now ? [BLUE, { borderWidth: 3 }] : m === F.addMonths(D.now, -1) ? [ORANGE, {}] : [`rgba(110,115,105,${(0.25 + 0.55 * list.indexOf(m) / list.length).toFixed(2)})`, { borderWidth: 1.5 }];
        const sets = list.map(m => [label(m), until(cum ? sumUp(per.get(m)) : per.get(m), m), ...style(m)]).reverse();
        // Forecasts carry on from today to the end of the month.
        const ahead = (name, day, color) => { if (!per.has(D.now)) return; let t = F.sum(per.get(D.now).slice(0, today)); sets.push([name, Array.from({ length: 31 }, (_, i) => { if (i < today - 1 || i >= last) return null; if (i === today - 1) return cum ? t : per.get(D.now)[i]; const x = day(i); t += x; return cum ? t : x; }), color, { borderDash: [5, 4] }]); };
        if (on('oSched', false)) { const due = F.upcoming(D, 31).filter(x => x.amt < 0 && x.counts && x.date > D.today && x.date.startsWith(D.now)); ahead('Scheduled', i => -F.sum(due.filter(x => +x.date.slice(8, 10) === i + 1), x => x.amt), '#008a17'); }
        if (on('oAvg', false)) { const old = list.filter(m => m !== D.now); ahead('Average', i => F.mean(old.map(m => per.get(m)[i])), '#6a4ce2'); }
        return ['One line per month, up to the last 13. Blue is this month, orange last month, and older months fade to grey.', options(['oCum', 'Cumulative sum', true], ['oBack', 'Subtract refunds', true], ['oSched', 'Show forecast (scheduled transactions)', false], ['oAvg', 'Show average forecast (past spending)', false])
          + chart('line', Array.from({ length: 31 }, (_, i) => i + 1), sets, { label: 'Toolkit outflow over time', x: 'Day', height: 420 })];
      },
      forecast() {
        const R = futures(D, months); if (!R) return ['', '<p class="note">No history in this period to build a forecast from.</p>'];
        const shades = ['#0f4f99', '#257de0', '#3f5e44', '#f47230', '#a8380f'], sets = R.bands.map((b, i) => [`${b.c}% chance of more than`, b.data, shades[i], b.c === 50 ? { borderWidth: 3 } : {}]);
        return [`Net worth over the next ten years. It replays the ${R.weeks} weeks of your chosen period in random order, 500 times. “10% chance of more than” is a lucky run, “90%” an unlucky one, and 50% is the middle. It assumes the future looks like that period, with no inflation or changes in pay.`,
          chart('line', R.bands[0].data.map((_, i) => mon(F.addMonths(D.now, i))), sets, { label: 'Toolkit forecast', height: 420 })];
      },
    };

    /* The flow picture: income on the left, the budget in the middle, groups and categories to the right.
       Every band is as thick as its amount. It's drawn at exactly W × H pixels, so it never needs scrolling: the
       smallest things are put together, and on a narrow screen the categories are left to the table. */
    function sankey(all, W, H) {
      const slim = W < 700, arrows = fold(all.filter(a => !slim || a.side === 'in' || a.side === 'out'), Math.floor((H - 20) / 26));
      if (!arrows.length) return '<p class="note">Nothing to show.</p>';
      const cols = [[], [], [], []], node = new Map(), key = (c, name, under = '') => c + '|' + under + '|' + name;
      const at = (c, name, under) => { const k = key(c, name, under); if (!node.has(k)) { const x = { name, c, in: 0, out: 0, usedIn: 0, usedOut: 0 }; node.set(k, x); cols[c].push(x); } return node.get(k); };
      const links = [], hub = at(1, 'Budget');
      arrows.forEach(a => {
        const [f, t] = a.side === 'in' ? [at(0, a.from), hub] : a.side === 'out' ? [hub, at(2, a.to)] : [at(2, a.from), at(3, a.to, a.from)];
        f.out += a.amt; t.in += a.amt; links.push({ f, t, amt: a.amt, side: a.side });
      });
      // Everything gets a slot at least one line of text high. The scale is the biggest one where every column still fits.
      const size = x => Math.max(x.in, x.out), gap = 3, slot = (x, s) => Math.max(15, size(x) * s) + gap, tall = (c, s) => F.sum(c, x => slot(x, s));
      let scale = 0, hi = H / Math.max(size(hub), 1); for (let i = 0; i < 40; i++) { const mid = (scale + hi) / 2; if (cols.every(c => tall(c, mid) <= H - 10)) scale = mid; else hi = mid; }
      cols.forEach(c => { let y = (H - tall(c, scale)) / 2; c.forEach(x => { const s = slot(x, scale); x.h = Math.max(1, size(x) * scale); x.y = y + (s - gap - x.h) / 2; y += s; }); });
      const right = cols[3].length ? W * 0.57 : W - 215, xs = slim ? [0, W / 2 - 6, W - 12, W] : [175, W * 0.35, right, W - 215], hue = {}; let hues = 0;
      const color = l => l.side === 'in' ? (l.f.name === 'Net loss' ? OUT : IN) : (() => { const g = l.side === 'out' ? l.t.name : l.f.name; return g === 'Net gain' ? '#7fa874' : hue[g] ?? (hue[g] = hues < HUES.length ? HUES[hues++] : GREY); })();
      const bands = links.map(l => {
        const h = l.amt * scale, y1 = l.f.y + l.f.usedOut + h / 2, y2 = l.t.y + l.t.usedIn + h / 2, x1 = xs[l.f.c] + 12, x2 = xs[l.t.c], mid = (x1 + x2) / 2; l.f.usedOut += h; l.t.usedIn += h;
        return `<path d="M${x1} ${y1.toFixed(1)}C${mid} ${y1.toFixed(1)} ${mid} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}" fill="none" stroke="${color(l)}" stroke-opacity=".5" stroke-width="${Math.max(1, h).toFixed(1)}"><title>${esc(l.f.name)} → ${esc(l.t.name)}: ${esc(money(l.amt))}</title></path>`;
      }).join('');
      // Names are cut to the room there is. On a narrow screen they're written on top of the bands.
      const room = slim ? [W / 2 - 24, W / 2, W / 2 - 40, 0] : [165, 150, cols[3].length ? xs[3] - xs[2] - 24 : 195, 195];
      const cut = (s, c, n) => { const most = Math.max(4, Math.floor((room[c] - n.length * 6.5) / 6.3)); return s.length > most ? s.slice(0, most - 1) + '…' : s; };
      const boxes = [...node.values()].filter(x => size(x) > 0).map(x => {
        const n = num(size(x)), left = slim ? x.c === 2 : x.c === 0, tx = left ? xs[x.c] - 5 : xs[x.c] + 17;
        const text = slim && x.c === 1 ? '' : `<text x="${tx}" y="${(x.y + x.h / 2 + 4).toFixed(1)}" text-anchor="${left ? 'end' : 'start'}">${esc(cut(x.name, x.c, n))} <tspan fill="#5d6257">${n}</tspan></text>`;
        return `<rect x="${xs[x.c]}" y="${x.y.toFixed(1)}" width="12" height="${x.h.toFixed(1)}" fill="#3f5e44"><title>${esc(x.name)}: ${esc(money(size(x)))}</title></rect>${text}`;
      }).join('');
      return `<svg class="kitflow" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Where money came from and where it went">${bands}${boxes}</svg>${slim && all.length > all.filter(a => a.side === 'in' || a.side === 'out').length ? '<p class="note">There’s only room for the groups on a screen this narrow. The categories are in the table.</p>' : ''}`;
    }

    later.push(() => {
      const box = document.querySelector('#kit');
      box.addEventListener('change', e => { const k = e.target.dataset.kit; if (k) K.on[k] = e.target.checked; else if (e.target.dataset.kitgroup !== undefined) K.group = e.target.value; else return; redraw(); });
      box.querySelector('.kitpick').onclick = e => { const b = e.target.closest('button'); if (b) { K.report = b.dataset.report; redraw(); } };
    });
    const [note, html] = DRAW[K.report]();
    return `<div id="kit"><div class="kitpick" role="group" aria-label="Report">${REPORTS.map(([k, t]) => `<button type="button" data-report="${k}" aria-pressed="${k === K.report}">${t}</button>`).join('')}</div>${card(REPORTS.find(r => r[0] === K.report)[1], note, html)}</div>`;
  }

  const api = { draw, inOut, daily, trend, perDay, breakdown, fold, futures };
  if (typeof module !== 'undefined') module.exports = api; else root.FinToolkit = api;
})(typeof window !== 'undefined' ? window : globalThis);
