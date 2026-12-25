/* ════════════════════════════════════════════════════════════════
   FINANCES: the "What matters" tab, the first thing you see. YNAB shows where the money went;
   this tab says which few things are worth doing something about.

     Your real month   ordinary income against ordinary spending, without one-offs and lump sums
     Truly yours       the cash that isn't promised to something or someone
     Moves             the changes worth most per year, each with one next step
     Did it work?      what a move you chose has really saved since
     Warnings          only when something big has shifted

   Every category has a role, guessed at first and changeable on the page:
     normal     counts as ordinary spending
     once       one-off: left out of the ordinary month
     promised   what's put aside there is spoken for (giving, a planned trip). In the ordinary month it
                counts as what you put aside, not what you happened to pay out
     others     somebody else's money, or costs you get back: left out, and its balance isn't yours

   Roles and moves are kept on this device only (localStorage), like the account and category pickers.
   FinMatters' sums at the top are plain functions, so they can be tested without a page.
═════════════════════════════════════════════════════════════════ */
(function (root) {
  const F = typeof module !== 'undefined' ? require('./calc.js') : root.Fin;
  const { sum, mean, median, groupBy } = F;

  /* ───────── the sums ───────── */
  const BILLS = /insur|forsikring|electric|power|strøm|kommunal|municipal|\btax|skatt|\brent\b|husleie|mortgage|boliglån|\bloan/i;
  const INSURANCE = /insur|forsikring/i;
  const FINES = /speeding|(parking|traffic|library) (fine|ticket)|late fee|overdraft|fartsbot|parkeringsbot|kontrollavgift|purregebyr|inkasso/i;
  const toLoan = l => /^transfer : /i.test(l.payee);   // a spending line that is a transfer = a loan payment

  // The best guess for a category nobody has given a role. `lines` = its lines from the last 12 months.
  function guessRole(c, lines, balance) {
    if (/reimburs|work trip|business trip|utlegg|refusjon/i.test(c.name)) return 'others';
    if (balance > 0.5 && sum(lines, l => l.amt) > 0.5) return 'others';   // more came in than went out
    if (/tith|offering|giving|charity|donat|tiende/i.test(c.name)) return 'promised';
    if (/non-?monthly|one-?off/i.test(c.group) || /moving|flytting/i.test(c.name)) return 'once';
    return 'normal';
  }

  /* Everything the tab shows. roles = {category id: role} the person chose, n = how many full months to look at. */
  function work(D, roles = {}, n = 6) {
    const full = F.monthsBetween(D.first, F.addMonths(D.now, -1)), months = full.slice(-n), year = full.slice(-12);
    if (!months.length) return null;
    const inYear = new Set(year), inWin = new Set(months), k = months.length;
    const nowCats = (D.months.find(m => m.m === D.now) || { cats: new Map() }).cats, balance = id => (nowCats.get(id) || {}).balance || 0;
    const byCat = groupBy(D.lines.filter(l => l.kind === 'spend' && l.m >= year[0]), F.catKey);
    const cats = D.categories.filter(c => !c.internal && !c.card).map(c => ({ id: c.id, name: c.name, group: c.group, hidden: c.hidden, lines: byCat.get(c.id) || [], balance: balance(c.id) }));
    cats.forEach(c => { c.guess = guessRole(c, c.lines, c.balance); c.role = roles[c.id] || c.guess; });
    const role = new Map(cats.map(c => [c.id, c.role])), roleOf = l => role.get(F.catKey(l)) || 'normal';

    // A purchase counts as a one-off by itself when it's huge (a quarter of a month) in a category that's hardly used.
    // Everything in that category that month goes along: fees and extras that came with it.
    const spend = D.lines.filter(l => l.kind === 'spend' && inYear.has(l.m));
    const usual = median(year.map(m => -sum(spend.filter(l => l.m === m && ['normal', 'promised'].includes(roleOf(l))), l => l.amt)));
    const used = new Map([...groupBy(spend, F.catKey)].map(([id, ls]) => [id, new Set(ls.map(l => l.m)).size]));
    const monthSum = new Map([...groupBy(spend, l => F.catKey(l) + l.m)].map(([key, ls]) => [key, -sum(ls, l => l.amt)]));
    const big = l => monthSum.get(F.catKey(l) + l.m) > usual * 0.25 && used.get(F.catKey(l)) <= 2 && !toLoan(l) || (l.cat === 'Loan payments' && -l.amt > usual);
    const isOnce = l => roleOf(l) === 'once' || (roleOf(l) === 'normal' && !roles[F.catKey(l)] && big(l));
    const normal = spend.filter(l => roleOf(l) === 'normal' && !isOnce(l)), once = spend.filter(isOnce);

    /* Income. A payer is regular when they paid in most of the last months and still do. Their ordinary pay is
       the lower middle month, because extras (bonus, holiday pay) only ever push a month up. */
    const income = D.lines.filter(l => l.kind === 'income' && l.m >= year[0] && l.date <= D.today), payers = [], lumps = [];
    let extra = 0;
    for (const [payee, ls] of groupBy(income, l => l.payee)) {
      const per = m => sum(ls.filter(l => l.m === m), l => l.amt), win = months.map(per), last = ls[ls.length - 1].date;
      if (win.filter(x => x > 0).length >= Math.max(1, Math.ceil(k * 0.75)) && F.daysApart(last, D.today) <= 45) {
        const ordinary = win.filter(x => x > 0).sort((a, b) => a - b)[Math.floor((win.filter(x => x > 0).length - 1) / 2)];
        payers.push({ payee, ordinary, last });
        // Far above ordinary = a lump sum; a bit above = an extra that comes back most years.
        year.forEach(m => { const over = per(m) - ordinary; if (per(m) > ordinary * 2.5) lumps.push({ payee, m, amt: over }); else if (over > 0) extra += over; });
      } else year.forEach(m => { if (per(m) > 0.5) lumps.push({ payee, m, amt: per(m) }); });
    }
    const pay = sum(payers, p => p.ordinary);

    // What goes out in an ordinary month.
    const spent = -sum(normal.filter(l => inWin.has(l.m)), l => l.amt) / k;
    const promised = cats.filter(c => c.role === 'promised');
    const aside = sum(D.months.filter(x => inWin.has(x.m)), x => sum(promised, c => (x.cats.get(c.id) || {}).budgeted || 0)) / k;
    const saved = -sum(D.lines.filter(l => l.kind === 'saved' && inWin.has(l.m) && roleOf(l) === 'normal' && -l.amt < Math.max(usual, 1)), l => l.amt) / k;
    const net = pay - spent - aside - saved;

    // Cash that isn't spoken for.
    const cash = F.balances(D).cash, held = cats.filter(c => ['promised', 'others'].includes(c.role) && c.balance > 0.5).sort((a, b) => b.balance - a.balance);
    const yours = cash - sum(held, c => c.balance), weeks = spent > 0 ? yours / (spent * 12 / 52) : null;

    const per = m => ({ m, normal: -sum(normal.filter(l => l.m === m), l => l.amt), once: -sum(once.filter(l => l.m === m), l => l.amt), income: sum(income.filter(l => l.m === m), l => l.amt) });
    return { months, year, k, cats, payers, pay, extra: extra / year.length, lumps: lumps.sort((a, b) => b.amt - a.amt), spent, aside, saved, net,
      cash, held, yours, weeks, normal, once: once.filter(l => l.amt < 0).sort((a, b) => a.amt - b.amt), rows: year.map(per) };
  }

  // Payments to each loan, oldest first.
  const loanPayments = (D, id) => D.lines.filter(l => l.accountId === id && l.kind === 'trackMove' && l.amt > 0 && l.date <= D.today);

  /* The changes worth most. Each: {id, title, why, step, year = worth per year, measure, base and aim per month}.
     aims = {move id: the monthly amount the person typed}. */
  function moves(D, W, aims = {}) {
    const inWin = new Set(W.months), out = [], win = W.normal.filter(l => inWin.has(l.m)), round = x => Math.round(x / 100) * 100, tiny = new Set(small(W).list.map(c => c.id));
    // The payments themselves, not the shop: one subscription there doesn't make everything bought there a bill.
    const regular = new Set(F.recurring(D).filter(r => r.active).flatMap(r => r.lines));
    // Bills and steady habits are hard to change; what's left in a group are its extras.
    const flexible = W.cats.filter(c => {
      const ls = win.filter(l => l.catId === c.id), t = -sum(ls, l => l.amt);
      if (c.role !== 'normal' || t <= 0 || tiny.has(c.id) || BILLS.test(c.name) || ls.some(toLoan)) return false;
      if (-sum(ls.filter(l => regular.has(l)), l => l.amt) > t * 0.6) return false;
      const per = W.months.map(m => -sum(ls.filter(l => l.m === m), l => l.amt));
      return !(W.k >= 3 && per.every(x => x > 0) && F.sd(per) / mean(per) < 0.4);
    });
    for (const [group, cs] of groupBy(flexible, c => c.group)) {
      const ids = cs.map(c => c.id), base = -sum(win.filter(l => ids.includes(l.catId)), l => l.amt) / W.k, id = 'extras:' + group, aim = aims[id] ?? round(base * 0.75);
      const top = cs.map(c => ({ name: c.name, t: -sum(win.filter(l => l.catId === c.id), l => l.amt) })).sort((a, b) => b.t - a.t).slice(0, 3).map(c => c.name);
      out.push({ id, kind: 'extras', group, names: top, base, aim, year: (base - aim) * 12, measure: { cats: ids } });
    }
    D.accounts.filter(a => a.loan && !a.closed && a.balance < 0).forEach(a => {
      const p = loanPayments(D, a.id); if (p.length < 2) return;   // only loans that are really being paid
      const l = F.loans(D).find(x => x.id === a.id);
      out.push({ id: 'rate:' + a.id, kind: 'rate', name: a.name, rate: l.rate, base: p[p.length - 1].amt, year: -a.balance * 0.0025, measure: { loan: a.id } });
    });
    const ins = W.cats.filter(c => c.role === 'normal' && INSURANCE.test(c.name)), insIds = ins.map(c => c.id), insBase = -sum(win.filter(l => insIds.includes(l.catId)), l => l.amt) / W.k;
    if (insBase > 0) { const aim = aims.insurance ?? Math.round(insBase * 0.9); out.push({ id: 'insurance', kind: 'insurance', names: ins.map(c => c.name), base: insBase, aim, year: (insBase - aim) * 12, measure: { cats: insIds } }); }
    const fined = D.lines.filter(l => isFine(l) && l.date > F.addDays(D.today, -365) && l.date <= D.today);
    if (fined.length) { const t = -sum(fined, l => l.amt) / 12; out.push({ id: 'fines', kind: 'fines', count: fined.length, base: t, aim: 0, year: t * 12, measure: { fines: true } }); }
    return out.filter(x => x.year > 0.5).sort((a, b) => b.year - a.year);
  }
  const isFine = l => l.kind === 'spend' && l.amt < 0 && FINES.test(`${l.payee} ${l.cat} ${l.memo}`);

  /* What a chosen move has saved. It counts full months after the month it was started in.
     t = {start, base, aim, measure}. Costs less than `base` = saved, more = a minus. */
  function result(D, t) {
    const months = F.monthsBetween(F.addMonths(t.start.slice(0, 7), 1), F.addMonths(D.now, -1)), M = t.measure;
    const cost = M.loan
      ? m => { const p = loanPayments(D, M.loan).filter(l => l.m <= m); return p.length ? p[p.length - 1].amt : t.base; }
      : m => -sum(D.lines.filter(l => l.m === m && (M.fines ? isFine(l) : l.kind === 'spend' && M.cats.includes(l.catId))), l => l.amt);
    const per = months.map(m => ({ m, cost: cost(m), saved: t.base - cost(m) }));
    return { per, first: F.addMonths(t.start.slice(0, 7), 1), saved: sum(per, x => x.saved), monthly: per.length ? sum(per, x => x.saved) / per.length : 0, thisMonth: cost(D.now) };
  }

  /* Only big shifts: at least 1% of an ordinary month, every month. `key` is what "Got it" remembers it by. */
  function warnings(D, W) {
    const out = [], worth = W.spent * 0.01;
    if (W.weeks != null && W.weeks < 4) out.push({ kind: 'cushion', key: 'cushion', month: Infinity });
    D.accounts.filter(a => a.loan && !a.closed && a.balance < 0).forEach(a => {
      const p = loanPayments(D, a.id), last = p[p.length - 1], old = last && p.filter(l => l.date <= F.addDays(last.date, -140)).pop();
      if (old && last.amt - old.amt >= worth && last.amt < old.amt * 1.5) out.push({ kind: 'loan', key: 'loan:' + a.id, name: a.name, from: old.amt, to: last.amt, since: old.date, month: last.amt - old.amt });
    });
    // A steady category that has clearly risen. Bills with seasons must also be above the same months last year.
    const full = F.monthsBetween(D.first, F.addMonths(D.now, -1)), late = full.slice(-2), before = full.slice(-8, -2);
    if (before.length >= 4) W.cats.filter(c => c.role === 'normal' && !c.lines.some(toLoan)).forEach(c => {
      const all = D.lines.filter(l => l.kind === 'spend' && l.catId === c.id), at = m => -sum(all.filter(l => l.m === m), l => l.amt);
      const b = before.map(at), was = median(b), is = mean(late.map(at)), ly = late.map(m => F.addMonths(m, -12));
      if (b.filter(x => x > 0).length < b.length || F.sd(b) / mean(b) > 0.35 || Math.min(...late.map(at)) <= was) return;
      if (is - was < worth || is < was * 1.15) return;
      if (ly.every(m => full.includes(m) && at(m) > 0) && is < mean(ly.map(at)) * 1.1) return;
      out.push({ kind: 'cat', key: 'cat:' + c.id, name: c.name, id: c.id, from: was, to: is, month: is - was });
    });
    for (const [payee, ls] of groupBy(D.lines.filter(l => l.kind === 'income' && l.date > F.addDays(D.today, -365) && l.date <= D.today), l => l.payee)) {
      const last = ls[ls.length - 1].date, seen = new Set(ls.map(l => l.m)).size, quiet = F.daysApart(last, D.today);
      if (seen >= 4 && quiet > 62 && sum(ls, l => l.amt) / 12 >= worth) out.push({ kind: 'income', key: 'income:' + payee, name: payee, last, month: sum(ls, l => l.amt) / 12 });
    }
    return out.sort((a, b) => b.month - a.month);
  }

  /* "Got it" hides a warning until something new happens: the payment or category goes up again, or a payer that
     had stopped pays and stops once more. A thin cushion is worth repeating, so that one comes back after 30 days.
     s = what was remembered when it was dismissed: {day, to, last}. */
  const remember = (w, today) => ({ day: today, to: w.to, last: w.last });
  const dismissed = (w, s, today) => !!s && (w.kind === 'cushion' ? F.daysApart(s.day, today) < 30 : w.kind === 'income' ? w.last === s.last
    : w.kind === 'loan' ? w.to <= s.to + 0.5 : w.to <= s.to * 1.1);

  // Small habits: bought often, but together hardly a dent in the year.
  function small(W) {
    const inYear = new Set(W.year), limit = W.spent * 12 * 0.0125, scale = 12 / W.year.length;
    const list = W.cats.filter(c => c.role === 'normal').map(c => { const ls = W.normal.filter(l => l.catId === c.id && l.amt < 0 && inYear.has(l.m)); return { id: c.id, name: c.name, count: ls.length * scale, year: -sum(ls, l => l.amt) * scale }; })
      .filter(c => c.count >= 20 && c.year > 0 && c.year < limit).sort((a, b) => b.count - a.count).slice(0, 4);
    return { list, year: sum(list, c => c.year), share: W.spent ? sum(list, c => c.year) / (W.spent * 12) : 0 };
  }

  /* ───────── the drawing ───────── */
  const ROLES = [['normal', 'Ordinary spending'], ['once', 'One-off'], ['promised', 'Promised'], ['others', 'Not mine / paid back']];

  function draw(H) {
    const { D, S, esc, num, money, signed, mon, card, cols, table, chart, tile, tiles, later, open, redraw, BLUE, ORANGE, GREY } = H;
    // {roles, aims, n, doing: {move id: {start, title, base, aim, measure}}, no: [move ids], seen: {warning key: what remember() gives}}
    const KEY = 'finances_matters:' + D.plan.id;
    if (!S.matters || S.matters.key !== KEY) { let c = {}; try { c = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* private window: fine */ } S.matters = { roles: {}, aims: {}, n: 6, doing: {}, no: [], seen: {}, ...c, key: KEY }; }
    const C = S.matters, save = () => { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch (e) { /* private window: just for this visit */ } redraw(); };
    const W = work(D, C.roles, C.n);
    if (!W) return card('What matters', '', '<p class="note">This needs at least one full month of history. Until then, the other tabs show what there is.</p>');
    const range = { from: W.months[0], to: W.months[W.k - 1] }, day = d => `${+d.slice(8, 10)} ${mon(d.slice(0, 7))}`, list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    const all = moves(D, W, C.aims), free = all.filter(x => !C.doing[x.id] && !C.no.includes(x.id)), warn = warnings(D, W), tiny = small(W), lumpSum = sum(W.lumps, l => l.amt), covered = W.net + W.extra;

    /* what each kind of move says */
    const SAY = {
      extras: x => ({ title: `Spend less on extras in ${esc(x.group)}`, why: `About ${money(x.base)} a month outside the regular bills, mostly ${esc(list(x.names))}.`, step: `Decide what the next few months really need, and hold everything else until the month after.` }),
      rate: x => ({ title: `Get a lower rate on ${esc(x.name)}`, why: `${x.rate ? `The rate in YNAB is ${num(x.rate, 2)}%. ` : ''}The payment is ${money(x.base)} now. Every 0.25 points off the rate is worth this much in the first year, before tax relief.`, step: 'Ask the bank for a better rate, with one competing offer in hand. Check that any union or membership deal is really switched on.' }),
      insurance: x => ({ title: 'Get one competing insurance quote', why: `${esc(list(x.names))}: about ${money(x.base)} a month. The amount assumes a quote that’s 10% cheaper.`, step: 'Ask one other company for a price on everything together, then ask your own to match it.' }),
      fines: x => ({ title: 'Avoid fines and late fees', why: `${x.count} over the last 12 months.`, step: 'Turn on automatic payment and parking-app reminders.' }),
    };
    const aimBox = x => x.aim === undefined || x.kind === 'fines' ? '' : `<label class="aim">Aim for <input type="number" min="0" step="100" value="${Math.round(x.aim)}" data-aim="${esc(x.id)}"> a month</label>`;
    const moveHtml = (x, i) => { const s = SAY[x.kind](x); return `<li class="move"><div class="worth"><b>${money(x.year)}</b><span>a year</span></div><div><h4>${i + 1}. ${s.title}</h4><p>${s.why}</p><p><b>Next step:</b> ${s.step}</p>
      <div class="movebtns">${aimBox(x)}<button type="button" class="btn sm" data-do="${esc(x.id)}">I’ll do this</button><button type="button" class="mini" data-no="${esc(x.id)}">Not for me</button></div></div></li>`; };

    const doing = Object.entries(C.doing).map(([id, t]) => {
      const r = result(D, t), n = r.per.length;
      const says = n ? `<b class="${r.saved >= 0 ? 'good' : 'bad'}">${r.saved >= 0 ? `Saved ${money(r.saved)}` : `Costs ${money(-r.saved)} more`} so far</b>: ${signed(-r.monthly)} a month against ${money(t.base)} before, over ${n} full month${n > 1 ? 's' : ''}.`
        : `Too early to tell. The first result comes when ${mon(r.first)} is over.`;
      return `<li class="move"><div class="worth"><b class="${n ? (r.saved >= 0 ? 'good' : 'bad') : ''}">${n ? signed(r.saved) : '⏳'}</b><span>${n ? 'saved' : 'waiting'}</span></div><div><h4>${esc(t.title)}</h4><p>${says}</p>
        <p class="dim">Started ${day(t.start)}.${t.measure.loan ? ` The payment is ${money(r.thisMonth)} now.` : ` ${money(Math.max(0, r.thisMonth))} so far this month${t.aim ? `, aiming for ${money(t.aim)}` : ''}.`}</p><button type="button" class="mini" data-stop="${esc(id)}">Stop following</button></div></li>`;
    });

    const warnText = w => w.kind === 'cushion' ? `<b>Little to fall back on.</b> The cash that’s truly yours covers ${W.yours > 0 ? `about ${num(W.weeks, 1)} weeks` : 'nothing'} of ordinary spending.`
        : w.kind === 'loan' ? `<b>${esc(w.name)}</b> costs ${money(w.month)} more a month than on ${day(w.since)}: ${num(w.from)} → ${num(w.to)}. That’s ${money(w.month * 12)} a year.`
        : w.kind === 'cat' ? `<b>${esc(w.name)}</b> has gone from about ${num(w.from)} to ${num(w.to)} a month. That’s ${money(w.month * 12)} a year if it stays.`
          : `<b>${esc(w.name)}</b> hasn’t paid since ${day(w.last)}. It brought in about ${money(w.month)} a month over the past year.`;
    const gone = warn.filter(w => dismissed(w, C.seen[w.key], D.today)), fresh = warn.filter(w => !gone.includes(w)), item = (w, back) => `<li>${warnText(w)} <button type="button" class="mini" data-${back ? 'unsee' : 'seen'}="${esc(w.key)}">${back ? 'Bring back' : 'Got it'}</button></li>`;
    const goneHtml = gone.length ? `<details class="gone"${S.goneOpen ? ' open' : ''}><summary>Show dismissed (${gone.length})</summary><ul class="finds">${gone.map(w => item(w, true)).join('')}</ul></details>` : '';
    const warnHtml = fresh.length ? `<section class="card warn"><h3>⚠️ Worth knowing</h3><p class="note">“Got it” hides one until something new happens.</p><ul class="finds">${fresh.map(w => item(w)).join('')}</ul>${goneHtml}</section>` : goneHtml;

    /* 1 · the real month */
    const line = (name, v, cls = '') => `<tr class="${cls}"><td class="w">${name}</td><td class="n">${signed(v)}</td></tr>`;
    const head = W.net >= 0 ? `An ordinary month leaves about <b class="good">${money(W.net)}</b> over.` : covered >= 0 ? `An ordinary month falls <b class="bad">${money(-W.net)}</b> short, but bigger paychecks make up for it over the year.` : `An ordinary month falls <b class="bad">${money(-W.net)}</b> short. Bigger paychecks shrink that to <b class="bad">${money(-covered)}</b>.`;
    const real = card('Your real month', `Worked out from the last ${W.k} full month${W.k > 1 ? 's' : ''}, without one-offs, lump sums and other people’s money.`, `<p class="says">${head}</p>
      <div class="controls"><label>Look at <select data-n>${[3, 6, 12].map(n => `<option value="${n}"${n === C.n ? ' selected' : ''}>the last ${n} full months</option>`).join('')}</select></label></div>
      <table class="plain"><tbody>${line(`Ordinary income <span class="dim">${esc(list(W.payers.map(p => p.payee)) || 'none that comes every month')}</span>`, W.pay)}${line('Ordinary spending', -W.spent)}${W.aside > 0.5 ? line('Put aside for what’s promised', -W.aside) : ''}${Math.abs(W.saved) > 0.5 ? line('Moved to savings', -W.saved) : ''}${line('Left in an ordinary month', W.net, 'sum')}${W.extra > 0.5 ? line('Bigger paychecks, spread over the year', W.extra) + line('Left with those', covered, 'sum') : ''}</tbody></table>
      ${lumpSum > 0.5 ? `<p class="note" style="margin-top:8px">Not counted: ${money(lumpSum)} in lump sums and other income over the last ${W.year.length} full months, mostly ${esc(list(W.lumps.slice(0, 2).map(l => `${l.payee} in ${mon(l.m)} (${num(l.amt)})`)))}. Don’t plan on it coming back.</p>` : ''}`);

    /* 2 · truly yours */
    const parts = [{ name: 'Truly yours', v: W.yours }, ...W.held.map(c => ({ name: c.name, v: c.balance, why: c.role === 'others' ? 'not yours' : 'promised' }))];
    const yours = card('Truly yours', 'The cash in your budget accounts, less cards you owe on and whatever is promised or belongs to someone else.', tiles(tile('Cash', num(W.cash)), tile('Spoken for', num(W.cash - W.yours)), tile('Truly yours', num(W.yours), W.weeks == null ? '' : `${num(Math.max(0, W.weeks), 1)} weeks of ordinary spending`, W.yours < 0 ? 'bad' : ''))
      + table({ name: 'matters-yours', rows: parts, plot: { y: ['Amount'] }, cols: [{ h: 'What', v: p => p.name, w: true }, { h: '', v: p => p.why || '' }, { h: 'Amount', n: 1, v: p => p.v }], total: ['Cash', '', num(W.cash)] }));

    const trend = card('Ordinary months and one-offs', 'The last 12 full months. The line is what came in, lump sums included.', chart('bar', W.rows.map(r => mon(r.m)), [['Ordinary spending', W.rows.map(r => r.normal), BLUE], ['One-offs', W.rows.map(r => r.once), ORANGE], ['Income', W.rows.map(r => r.income), '#3f5e44', { type: 'line', borderWidth: 2, order: -1, stack: 'in' }]], { stacked: true, label: 'Ordinary spending, one-offs and income' }));
    const onceCard = card('Counted as one-offs', 'Set in the box below, or huge and in a category you hardly use. Click one to see it.', table({ name: 'matters-one-offs', rows: W.once, max: 12, empty: 'None in the last 12 full months.', go: l => ({ cat: l.cat, payee: l.payee, from: l.m, to: l.m }), plot: { x: l => l.payee, y: ['Amount'] }, cols: [{ h: 'Date', v: l => l.date }, { h: 'Payee', v: l => l.payee, w: true }, { h: 'Category', v: l => l.cat }, { h: 'Amount', n: 1, v: l => -l.amt }] }));

    /* the roles, one select per category */
    const shown = W.cats.filter(c => !c.hidden || c.lines.length || c.balance > 0.5), roles = `<details class="card accts" id="roles"${S.rolesOpen ? ' open' : ''}><summary>What counts as what</summary>
      <p class="note">The page guessed these. Change any that are wrong. “Promised” is money you’ve put aside for something certain, such as giving or a booked trip. “Not mine / paid back” is other people’s money and costs you get back. Kept on this device only.</p>
      <div class="acctsets">${[...groupBy(shown, c => c.group)].map(([g, cs]) => `<fieldset><legend>${esc(g)}</legend>${cs.map(c => `<label class="role"><span>${esc(c.name)}</span><select data-role="${esc(c.id)}">${ROLES.map(([v, t]) => `<option value="${v}"${v === c.role ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</fieldset>`).join('')}</div></details>`;

    later.push(() => {
      const box = document.getElementById('matters');
      box.querySelector('#roles').ontoggle = e => { S.rolesOpen = e.target.open; };
      const gone = box.querySelector('.gone'); if (gone) gone.ontoggle = () => { S.goneOpen = gone.open; };
      box.onchange = e => {
        const t = e.target, d = t.dataset;
        if (d.role) { const c = W.cats.find(x => x.id === d.role); if (t.value === c.guess) delete C.roles[c.id]; else C.roles[c.id] = t.value; }
        else if (d.aim) { if (t.value === '') delete C.aims[d.aim]; else C.aims[d.aim] = Math.max(0, +t.value || 0); }
        else if (d.n !== undefined) C.n = +t.value;
        else return;
        save();
        if (d.role) [...document.querySelectorAll('#roles select')].find(s => s.dataset.role === d.role)?.focus({ preventScroll: true });
      };
      box.onclick = e => {
        const d = e.target.dataset;
        if (d.do) { const x = all.find(y => y.id === d.do), p = document.createElement('p'); p.innerHTML = SAY[x.kind](x).title; C.doing[x.id] = { start: D.today, title: p.textContent, base: x.base, aim: x.aim, measure: x.measure }; save(); }
        else if (d.no) { C.no.push(d.no); save(); }
        else if (d.seen) { C.seen[d.seen] = remember(warn.find(w => w.key === d.seen), D.today); save(); }
        else if (d.unsee) { delete C.seen[d.unsee]; save(); }
        else if (d.stop) { if (confirm('Stop following this? Its result so far is forgotten.')) { delete C.doing[d.stop]; save(); } }
        else if (d.back !== undefined) { C.no = []; save(); }
        else if (d.small) open({ cat: d.small, from: W.year[0] });
      };
    });

    return `<div id="matters">${warnHtml}
      ${cols(real, yours)}
      ${card('Moves that would make a difference', 'Biggest first. Change an aim to see what it’s worth.', (free.length ? `<ol class="moves">${free.slice(0, 5).map(moveHtml).join('')}</ol>` : '<p class="note">Nothing big left to suggest right now.</p>')
        + (tiny.list.length ? `<p class="note"><b>Not worth your energy:</b> ${tiny.list.map(c => `<button type="button" class="mini" data-small="${esc(c.name)}">${esc(c.name)}</button>`).join(', ')}. Together about ${money(tiny.year)} a year, ${H.pct(tiny.share)} of your ordinary spending.</p>` : '')
        + (C.no.length ? `<button type="button" class="mini" data-back>Bring back ${C.no.length} hidden move${C.no.length > 1 ? 's' : ''}</button>` : ''))}
      ${doing.length ? card('Did it work?', 'What each move has really changed, in full months since you started.', `<ul class="moves">${doing.join('')}</ul>`) : ''}
      ${cols(trend, onceCard)}${roles}</div>`;
  }

  const api = { draw, work, moves, result, warnings, remember, dismissed, small, guessRole };
  if (typeof module !== 'undefined') module.exports = api; else root.FinMatters = api;
})(typeof window !== 'undefined' ? window : globalThis);
