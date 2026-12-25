/* ════════════════════════════════════════════════════════════════
   FINANCES: all the arithmetic (window.Fin). No drawing in here.

   YNAB sends amounts in thousandths; Fin.build() turns them into normal money
   and gives every line a `kind`, which decides where it counts:

     income    money in, categorised as "Ready to Assign"
     spend     anything with a normal category (refunds make it smaller). Payments to
               a loan account count as spending too, since the cash is gone
     saved     moved to one of your own tracking accounts (savings, investments)
     borrowed  money that came in from a loan account
     transfer  between two budget accounts (also paying a credit card): not counted
     adjust    balance corrections, start = opening balances: not counted
     unsorted  money in without a category yet: not counted
     growth    changes inside tracking accounts (interest, market moves)
     trackMove the tracking-account side of a transfer

   YNAB is taken as correct: the page never questions or double-checks its data.

   Months are written 'YYYY-MM' and days 'YYYY-MM-DD' everywhere.
═════════════════════════════════════════════════════════════════ */
(function (root) {
  const DAY = 864e5;
  const LOAN = ['mortgage', 'autoLoan', 'studentLoan', 'personalLoan', 'medicalDebt', 'otherDebt', 'otherLiability'];

  /* ───────── small helpers ───────── */
  const pad = n => String(n).padStart(2, '0');
  const sum = (list, f = x => x) => list.reduce((t, x) => t + f(x), 0);
  const mean = list => (list.length ? sum(list) / list.length : 0);
  const median = list => {
    if (!list.length) return 0;
    const s = [...list].sort((a, b) => a - b), h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };
  const sd = list => { const m = mean(list); return Math.sqrt(mean(list.map(x => (x - m) ** 2))); };
  const groupBy = (list, f) => {
    const out = new Map();
    for (const x of list) { const k = f(x); if (!out.has(k)) out.set(k, []); out.get(k).push(x); }
    return out;
  };
  const addMonths = (m, n) => {
    const [y, mo] = m.split('-').map(Number), t = y * 12 + mo - 1 + n;
    return Math.floor(t / 12) + '-' + pad(t % 12 + 1);
  };
  const monthsBetween = (a, b) => { const out = []; for (let m = a; m <= b; m = addMonths(m, 1)) out.push(m); return out; };
  const daysIn = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };
  const time = d => Date.parse(d + 'T00:00:00Z');
  const dayStr = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (d, n) => dayStr(time(d) + n * DAY);
  const daysApart = (a, b) => Math.round((time(b) - time(a)) / DAY);
  // The same day `n` months on; 31 January + 1 month = 28 February.
  const sameDay = (d, n) => { const m = addMonths(d.slice(0, 7), n); return m + '-' + pad(Math.min(+d.slice(8, 10), daysIn(m))); };
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  /* Accounts whose balance is cash (or a card bill about to be paid from it). YNAB also keeps credit lines, such as
     a private loan, among the budget accounts: those are debts, not missing cash. */
  const isCash = a => a.on_budget && a.type !== 'lineOfCredit';

  /* ───────── YNAB's answer → one tidy list of lines ───────── */
  function build(plan, today = localToday()) {
    const U = n => (n || 0) / 1000;
    const byId = list => new Map((list || []).map(x => [x.id, x]));
    const accounts = (plan.accounts || []).map(a => ({ ...a, balance: U(a.balance), uncleared: U(a.uncleared_balance), loan: !a.on_budget && LOAN.includes(a.type) }));
    const acc = byId(accounts), payees = byId(plan.payees), groups = byId(plan.category_groups);
    const categories = (plan.categories || []).map(c => {
      const g = groups.get(c.category_group_id) || {};
      // Only YNAB's own "Ready to Assign" and "Uncategorized" are special. Don't trust the `internal` mark for
      // anything else: YNAB also puts it on the group that holds HIDDEN categories, which are perfectly real.
      const own = c.internal || g.internal || g.name === 'Internal Master Category';
      return { ...c, group: g.name || 'Other', internal: !!own && /^(uncategorized|inflow\b.*|ready to assign|to be budgeted|deferred income.*)$/i.test(c.name.trim()),
        card: g.name === 'Credit Card Payments', hidden: !!(c.hidden || g.hidden) };
    });
    const cats = byId(categories);
    const isInflow = c => !!c && c.internal && /inflow|ready to assign|to be budgeted|deferred income/i.test(c.name);

    function kind(a, other, cat, payee, amt, p) {
      if (/^starting balance$/i.test(payee)) return 'start';
      if (!a.on_budget) return other && other.on_budget ? 'trackMove' : other ? 'transfer' : 'growth';
      if (other) {
        if (other.on_budget) return 'transfer';
        if (other.loan) return amt < 0 ? 'spend' : 'borrowed';
        return 'saved';
      }
      if (/balance adjustment$/i.test(payee)) return 'adjust';
      if (isInflow(cat)) return 'income';
      // A transfer to or from an account that has since been deleted: no category, and none needed.
      if ((!cat || cat.internal) && (p.transfer_account_id || /^transfer : /i.test(payee))) return 'transfer';
      if (!cat && p.category_id) return 'spend';   // its category has been deleted since
      if (!cat || cat.internal) return amt < 0 ? 'spend' : 'unsorted';
      return 'spend';
    }

    const subs = groupBy(plan.subtransactions || [], s => s.transaction_id);
    const lines = [];
    for (const t of plan.transactions || []) {
      // A split purchase becomes one line per part.
      for (const p of subs.get(t.id) || [t]) {
        const a = acc.get(t.account_id) || { name: 'Deleted account', on_budget: true };
        const other = p.transfer_account_id ? acc.get(p.transfer_account_id) : null;
        const cat = cats.get(p.category_id);
        const payee = (payees.get(p.payee_id || t.payee_id) || {}).name || (other ? 'Transfer : ' + other.name : '(no payee)');
        const amt = U(p.amount), k = kind(a, other, cat, payee, amt, p), real = cat && !cat.internal;
        // What to call a line without a normal category.
        const label = k === 'income' ? 'Income' : k !== 'spend' && k !== 'unsorted' ? '' : other ? 'Loan payments' : !cat && p.category_id ? 'Deleted category' : 'Uncategorized';
        lines.push({
          id: t.id, date: t.date, m: t.date.slice(0, 7), amt, kind: k, payee, accountId: t.account_id, account: a.name,
          catId: real ? cat.id : '', cat: real ? cat.name : label, group: real ? cat.group : label,
          memo: [t.memo, p !== t ? p.memo : ''].filter(Boolean).join(' · '),
          cleared: t.cleared, approved: t.approved !== false, split: p !== t,
        });
      }
    }
    lines.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    const months = (plan.months || []).map(m => ({
      m: m.month.slice(0, 7), age: m.age_of_money ?? null, ready: U(m.to_be_budgeted), budgeted: U(m.budgeted),
      cats: new Map((m.categories || []).map(c => [c.id, { budgeted: U(c.budgeted), activity: U(c.activity), balance: U(c.balance) }])),
    })).sort((a, b) => (a.m < b.m ? -1 : 1));

    const scheduled = (plan.scheduled_transactions || []).map(s => {
      const a = acc.get(s.account_id) || { on_budget: true, name: '?' }, other = acc.get(s.transfer_account_id);
      return { ...s, amt: U(s.amount), account: a.name, payee: (payees.get(s.payee_id) || {}).name || (other ? 'Transfer : ' + other.name : '(no payee)'),
        cat: (cats.get(s.category_id) || {}).name || '', counts: a.on_budget && !(other && other.on_budget) };
    });
    const now = today.slice(0, 7);
    // YNAB can hold future-dated lines; history stops at the current month.
    const first = lines.length ? lines[0].m : now;
    return { plan, today, now, first: first > now ? now : first, accounts, categories, lines, months, scheduled };
  }

  /* The same data without some accounts (`off` = a Set of account ids). A line keeps its kind, so paying off a
     card you've switched off is still a transfer, not spending. Category plans in YNAB aren't split by
     account, so budget() keeps using every line (`allLines`). */
  function without(D, off) {
    if (!off.size) return D;
    const lines = D.lines.filter(l => !off.has(l.accountId)), first = lines.length ? lines[0].m : D.now;
    return { ...D, lines, allLines: D.lines, first: first > D.now ? D.now : first,
      accounts: D.accounts.filter(a => !off.has(a.id)), scheduled: D.scheduled.filter(s => !off.has(s.account_id)) };
  }

  /* The same data without some categories (`off` = a Set of catKey()s), for looking at spending only.
     Balances and cash need every line, so never use this for net worth or forecasts. */
  const catKey = l => l.catId || l.cat;
  const withoutCategories = (D, off) => off.size ? { ...D, lines: D.lines.filter(l => !off.has(catKey(l))) } : D;

  /* ───────── money in and out per month ───────── */
  function monthly(D, months) {
    const rows = new Map(months.map(m => [m, { m, income: 0, spend: 0, saved: 0, borrowed: 0, count: 0 }]));
    for (const l of D.lines) {
      const r = rows.get(l.m); if (!r) continue;
      if (l.kind === 'income') r.income += l.amt;
      else if (l.kind === 'spend') { r.spend -= l.amt; r.count++; }
      else if (l.kind === 'saved') r.saved -= l.amt;
      else if (l.kind === 'borrowed') r.borrowed += l.amt;
    }
    return [...rows.values()].map(r => ({ ...r, net: r.income - r.spend, rate: r.income > 0 ? (r.income - r.spend) / r.income : null }));
  }
  function average(rows) {
    const n = rows.length || 1, income = sum(rows, r => r.income) / n, spend = sum(rows, r => r.spend) / n;
    return { income, spend, net: income - spend, saved: sum(rows, r => r.saved) / n, rate: income > 0 ? (income - spend) / income : null };
  }

  /* What really happened to the cash in the budget accounts, per month. `other` is everything that isn't income,
     spending or savings: borrowed money, corrections, and transfers to accounts that are switched off or deleted.
     Opening balances of new accounts are left out: that money wasn't earned or spent. */
  function cashChange(D, months) {
    const s = new Set(months), n = months.length || 1, budgetAccounts = new Set(D.accounts.filter(isCash).map(a => a.id));
    const ls = D.lines.filter(l => s.has(l.m) && budgetAccounts.has(l.accountId) && l.kind !== 'start');
    return { total: sum(ls, l => l.amt) / n, other: sum(ls.filter(l => !['income', 'spend', 'saved'].includes(l.kind)), l => l.amt) / n };
  }

  // Spending lines inside some months.
  const spending = (D, months) => { const s = new Set(months); return D.lines.filter(l => l.kind === 'spend' && s.has(l.m)); };

  /* Spending per category / group / payee / account: total, per month, and the lines behind it. */
  function breakdown(lines, keyOf, months) {
    const total = sum(lines, l => -l.amt);
    return [...groupBy(lines, keyOf)].map(([key, ls]) => {
      const per = Object.fromEntries(months.map(m => [m, 0]));
      ls.forEach(l => { per[l.m] -= l.amt; });
      const t = sum(ls, l => -l.amt), buys = ls.filter(l => l.amt < 0).map(l => -l.amt);
      return { key, lines: ls, total: t, avg: t / (months.length || 1), share: total ? t / total : 0, per, count: buys.length,
        mean: mean(buys), median: median(buys), max: buys.length ? Math.max(...buys) : 0,
        first: ls[0].date, last: ls[ls.length - 1].date, group: ls[0].group, cat: ls[0].cat };
    }).sort((a, b) => b.total - a.total);
  }

  /* ───────── this month against the last six ───────── */
  function pace(D) {
    const d = +D.today.slice(8, 10), n = daysIn(D.now);
    const past = monthsBetween(D.first, addMonths(D.now, -1)).slice(-6);
    const curve = m => {
      const days = Array(31).fill(0);
      D.lines.forEach(l => { if (l.kind === 'spend' && l.m === m) days[+l.date.slice(8, 10) - 1] -= l.amt; });
      let t = 0; return days.map(x => (t += x));
    };
    const curves = past.map(curve), current = curve(D.now);
    const typical = Array.from({ length: 31 }, (_, i) => mean(curves.map(c => c[i])));
    // On the last day of a short month, compare with whole months.
    const by = d >= n ? 31 : d;
    const soFar = current[d - 1], usual = typical[by - 1] || 0, full = typical[30] || 0;
    return { day: d, days: n, soFar, usual, full, projected: soFar + full - usual, current: current.slice(0, d), typical, last: curves[curves.length - 1] || [], months: past };
  }

  /* ───────── two periods side by side ─────────
     The change is split in two: buying more OFTEN, and paying more EACH time. */
  function compare(linesNow, linesBefore, keyOf) {
    const A = groupBy(linesNow, keyOf), B = groupBy(linesBefore, keyOf);
    return [...new Set([...A.keys(), ...B.keys()])].map(key => {
      const a = A.get(key) || [], b = B.get(key) || [], ta = sum(a, l => -l.amt), tb = sum(b, l => -l.amt);
      const na = a.filter(l => l.amt < 0).length, nb = b.filter(l => l.amt < 0).length;
      const pa = na ? ta / na : 0, pb = nb ? tb / nb : 0, both = na && nb;
      return { key, now: ta, before: tb, diff: ta - tb, pct: tb > 0 ? (ta - tb) / tb : null, countNow: na, countBefore: nb,
        often: both ? (na - nb) * pb : null, each: both ? (pa - pb) * na : null, lines: a.length ? a : b };
    }).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
  }

  /* ───────── regular payments ─────────
     A payee counts as regular when most gaps between payments fit one rhythm and the
     amounts are alike. Several subscriptions from one payee are told apart by amount. */
  const RHYTHMS = [['weekly', 6, 8, 52], ['every 2 weeks', 13, 15, 26], ['monthly', 26, 35, 12], ['every 2 months', 56, 66, 6],
    ['quarterly', 84, 98, 4], ['twice a year', 170, 195, 2], ['yearly', 345, 385, 1]];
  function rhythm(lines) {
    const days = [...groupBy(lines, l => l.date)].map(([date, ls]) => ({ date, amt: sum(ls, l => -l.amt) })).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (days.length < 2) return null;
    const gaps = days.slice(1).map((x, i) => daysApart(days[i].date, x.date)), mid = median(gaps);
    const r = RHYTHMS.find(([, lo, hi]) => mid >= lo && mid <= hi);
    if (!r || (days.length < 3 && r[3] > 1)) return null;
    if (gaps.filter(g => g >= r[1] && g <= r[2]).length / gaps.length < 0.7) return null;
    const recent = days.slice(-12).map(x => x.amt), med = median(recent);
    const wobble = med ? median(recent.map(x => Math.abs(x - med))) / med : 1;
    // Weekly shopping is a habit, not a bill: only near-identical amounts count there.
    if (wobble > (r[3] > 12 ? 0.05 : r[3] === 1 ? 0.25 : 0.5)) return null;
    return { name: r[0], perYear: r[3], gap: mid, days, typical: median(days.slice(-3).map(x => x.amt)), fixed: wobble < 0.03 };
  }
  function recurring(D) {
    const from = addDays(D.today, -1130), out = [];
    const all = D.lines.filter(l => l.kind === 'spend' && l.amt < 0 && l.date >= from && l.date <= D.today && l.payee !== '(no payee)');
    for (const [payee, ls] of groupBy(all, l => l.payee)) {
      const whole = rhythm(ls);
      let found = whole ? [[ls, whole]] : [];
      if (!whole) {
        // Try each run of similar amounts (within 12% of the one before) by itself.
        const clusters = [];
        ls.forEach(l => {
          const c = clusters.find(c => Math.abs(c.last + l.amt) / c.last < 0.12);
          if (c) { c.ls.push(l); c.last = -l.amt; } else clusters.push({ last: -l.amt, ls: [l] });
        });
        found = clusters.filter(c => c.ls.length >= 3).map(c => [c.ls, rhythm(c.ls)]).filter(x => x[1] && x[1].perYear <= 12);
      }
      for (const [list, r] of found) {
        const last = r.days[r.days.length - 1], next = addDays(last.date, Math.round(r.gap));
        const yearAgo = r.days.filter(x => x.date <= addDays(last.date, -330)).pop();
        const annual = r.typical * r.perYear;
        out.push({ payee, cat: list[list.length - 1].cat, group: list[list.length - 1].group, rhythm: r.name, perYear: r.perYear, fixed: r.fixed,
          typical: r.typical, last: last.amt, lastDate: last.date, next, annual, monthly: annual / 12, count: r.days.length, since: r.days[0].date,
          yearAgo: yearAgo ? yearAgo.amt : null, change: yearAgo && yearAgo.amt ? last.amt / yearAgo.amt - 1 : null,
          paid: sum(list, l => -l.amt), active: daysApart(last.date, D.today) <= r.gap * 1.5 + 5, lines: list });
      }
    }
    return out.sort((a, b) => b.annual - a.annual);
  }

  /* ───────── net worth: every account's balance at the end of each month ───────── */
  function netWorth(D) {
    const months = monthsBetween(D.first, D.now), at = new Map(months.map((m, i) => [m, i]));
    const per = new Map(D.accounts.map(a => [a.id, Array(months.length).fill(0)]));
    const flow = months.map(m => ({ m, growth: 0, start: 0, adjust: 0 }));
    for (const l of D.lines) {
      const i = at.get(l.m), row = per.get(l.accountId); if (i === undefined || !row) continue;
      row[i] += l.amt;
      if (flow[i][l.kind] !== undefined) flow[i][l.kind] += l.amt;
    }
    const accounts = D.accounts.map(a => { let t = 0; return { ...a, series: per.get(a.id).map(x => (t += x)) }; });
    const rows = months.map((m, i) => {
      const v = accounts.map(a => a.series[i]);
      const assets = sum(v.filter(x => x > 0)), debts = -sum(v.filter(x => x < 0));
      return { m, assets, debts, net: assets - debts, cash: sum(accounts.filter(isCash), a => a.series[i]), ...flow[i] };
    });
    return { months, rows, accounts };
  }
  function balances(D) {
    const open = D.accounts, net = sum(open, a => a.balance);
    return { net, assets: sum(open.filter(a => a.balance > 0), a => a.balance), debts: -sum(open.filter(a => a.balance < 0), a => a.balance),
      cash: sum(open.filter(isCash), a => a.balance), tracked: sum(open.filter(a => !a.on_budget && a.balance > 0), a => a.balance) };
  }
  /* When each loan is paid off at the pace of the last 12 months, and what the interest adds up to. */
  function loans(D) {
    const from = addMonths(D.now, -12);
    const latest = o => { const e = Object.entries(o || {}).filter(([d]) => d <= D.today).sort(); return e.length ? e[e.length - 1][1] / 1000 : 0; };
    return D.accounts.filter(a => a.loan && !a.closed && a.balance < 0).map(a => {
      const paid = D.lines.filter(l => l.accountId === a.id && l.kind === 'trackMove' && l.amt > 0 && l.m >= from && l.m < D.now);
      const months = new Set(paid.map(l => l.m)).size, minimum = latest(a.debt_minimum_payments);
      const pay = months ? sum(paid, l => l.amt) / months : minimum, rate = latest(a.debt_interest_rates);
      const plan = extra => {
        const P = pay + extra, B = -a.balance, r = rate / 100 / 12;
        if (P <= 0 || (r && P <= B * r)) return null;
        const n = r ? -Math.log(1 - r * B / P) / Math.log(1 + r) : B / P;
        return { months: Math.ceil(n), interest: Math.max(0, n * P - B), done: addMonths(D.now, Math.ceil(n)) };
      };
      return { ...a, owed: -a.balance, pay, minimum, rate, now: plan(0), extra: plan(pay * 0.1) };
    });
  }

  /* ───────── the budget itself ───────── */
  function budget(D, months) {
    const cur = D.months.find(x => x.m === D.now) || { cats: new Map() };
    const hist = D.months.filter(x => months.includes(x.m));
    const quietSince = addMonths(D.now, -6), lastSpend = new Map();
    (D.allLines || D.lines).forEach(l => { if (l.catId && l.amt < 0) lastSpend.set(l.catId, l.date); });
    return D.categories.filter(c => !c.internal && !c.card).map(c => {
      const now = cur.cats.get(c.id) || { budgeted: 0, activity: 0, balance: 0 };
      const h = hist.map(x => x.cats.get(c.id)).filter(Boolean), last = lastSpend.get(c.id) || '';
      return { ...c, ...now, need: (c.goal_under_funded || 0) / 1000, target: (c.goal_target || 0) / 1000, last,
        avgAssigned: mean(h.map(x => x.budgeted)), avgSpent: mean(h.map(x => -x.activity)),
        over: h.filter(x => x.balance < -0.005).length, tight: h.filter(x => -x.activity > x.budgeted + 0.005).length, seen: h.length,
        idle: now.balance > 0 && (!last || last.slice(0, 7) < quietSince) };
    }).filter(c => !c.hidden || c.balance || c.activity || c.avgSpent);
  }

  /* ───────── what's coming ───────── */
  const EVERY = { daily: [1, 0], weekly: [7, 0], everyOtherWeek: [14, 0], every4Weeks: [28, 0], monthly: [0, 1], everyOtherMonth: [0, 2],
    every3Months: [0, 3], every4Months: [0, 4], twiceAYear: [0, 6], yearly: [0, 12], everyOtherYear: [0, 24] };
  function upcoming(D, days = 90) {
    const end = addDays(D.today, days), out = [];
    for (const s of D.scheduled) {
      const put = date => { if (date >= D.today && date <= end) out.push({ date, amt: s.amt, payee: s.payee, cat: s.cat, account: s.account, counts: s.counts, frequency: s.frequency }); };
      if (s.frequency === 'twiceAMonth') for (let i = 0; i < 40; i++) { const d = sameDay(s.date_next, i); put(d); put(addDays(d, 15)); }
      else if (!EVERY[s.frequency]) put(s.date_next);
      else { const [d, m] = EVERY[s.frequency]; for (let i = 0; i < 800; i++) { const x = d ? addDays(s.date_next, d * i) : sameDay(s.date_next, m * i); if (x > end) break; put(x); } }
    }
    out.sort((a, b) => (a.date < b.date ? -1 : 1));
    let bal = balances(D).cash;
    out.forEach(x => { if (x.counts) bal += x.amt; x.after = bal; });
    return out;
  }

  /* ───────── purchases far bigger than normal for their category ───────── */
  function unusual(D, months) {
    const recent = new Set(months), typical = mean(monthly(D, months).map(r => r.spend)) || 1, out = [];
    for (const [, ls] of groupBy(D.lines.filter(l => l.kind === 'spend' && l.amt < 0), l => l.catId || l.cat)) {
      if (ls.length < 8) continue;
      const med = median(ls.map(l => -l.amt));
      ls.forEach(l => { if (recent.has(l.m) && -l.amt > med * 4 && -l.amt > typical * 0.02) out.push({ ...l, usual: med, times: -l.amt / med }); });
    }
    return out.sort((a, b) => a.amt - b.amt);
  }
  // Interest, fees and charges paid, spotted by keyword (English + Norwegian).
  const FEES = /\b(interest|fees?|charges?|overdraft|renter?|gebyr(er)?|purregebyr|termingebyr|omkostninger)\b/i;
  const fees = (D, months) => {
    const s = new Set(months), loan = new Set(D.accounts.filter(a => a.loan).map(a => a.id));
    return D.lines.filter(l => s.has(l.m) && l.amt < 0 && ((l.kind === 'spend' && FEES.test(`${l.payee} ${l.cat} ${l.memo}`)) || (l.kind === 'growth' && loan.has(l.accountId))));
  };

  const api = { build, without, withoutCategories, catKey, monthly, average, cashChange, spending, breakdown, pace, compare, recurring, netWorth, balances, loans, budget, upcoming,
    unusual, fees, addMonths, monthsBetween, daysIn, addDays, daysApart, sameDay, sum, mean, median, sd, groupBy };
  if (typeof module !== 'undefined') module.exports = api; else root.Fin = api;
})(typeof window !== 'undefined' ? window : globalThis);
