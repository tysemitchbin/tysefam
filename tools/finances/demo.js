/* ════════════════════════════════════════════════════════════════
   FINANCES: MADE-UP data, in the same shape YNAB sends, for trying the page
   without a YNAB connection (finances/?demo). Every name and number here is invented.
═════════════════════════════════════════════════════════════════ */
(function (root) {
  function demoPlan(today) {
    // Random-looking but the same every time.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pad = n => String(n).padStart(2, '0'), K = 1000;
    const months = [], [y, m] = today.split('-').map(Number);
    for (let i = 29; i >= 0; i--) { const t = y * 12 + m - 1 - i; months.push(Math.floor(t / 12) + '-' + pad(t % 12 + 1)); }

    const account = (id, name, type, on_budget, extra = {}) => ({ id, name, type, on_budget, closed: false, balance: 0, cleared_balance: 0, uncleared_balance: 0, last_reconciled_at: months[28] + '-20T08:00:00Z', ...extra });
    const accounts = [account('chk', 'Everyday', 'checking', true), account('cc', 'Credit card', 'creditCard', true), account('sav', 'Index funds', 'otherAsset', false),
      account('loan', 'House loan', 'mortgage', false, { debt_interest_rates: { [months[0] + '-01']: 5200 }, debt_minimum_payments: { [months[0] + '-01']: 14000 * K } })];
    const groups = [['int', 'Internal Master Category', ['Inflow: Ready to Assign', 'Uncategorized']], ['bills', 'Bills', ['Mortgage', 'Electricity', 'Phone', 'Insurance', 'Streaming']],
      ['life', 'Everyday', ['Groceries', 'Eating out', 'Fuel', 'Clothes']], ['fun', 'Fun', ['Travel', 'Gifts', 'Hobbies']], ['fut', 'Future', ['Investing', 'Rainy day']]];
    const category_groups = groups.map(([id, name]) => ({ id, name, hidden: false, internal: id === 'int' }));
    const categories = groups.flatMap(([g, , names]) => names.map(name => ({ id: name, category_group_id: g, name, hidden: false, internal: g === 'int', budgeted: 0, activity: 0, balance: 0 })));
    const payees = new Map(), transactions = [], subtransactions = [];
    let n = 0;
    function add(acc, date, amt, payee, cat, extra = {}) {
      if (date > today) return null;
      if (!payees.has(payee)) payees.set(payee, { id: 'p' + payees.size, name: payee });
      const t = { id: 't' + n++, date, amount: Math.round(amt * 100) * 10, account_id: acc, payee_id: payees.get(payee).id, cleared: 'cleared', approved: true, ...(cat ? { category_id: cat } : {}), ...extra };
      transactions.push(t); return t;
    }
    const move = (from, to, date, amt, cat) => {
      const name = id => 'Transfer : ' + accounts.find(a => a.id === id).name;
      add(from, date, -amt, name(to), cat, { transfer_account_id: to });
      add(to, date, amt, name(from), null, { transfer_account_id: from });
    };
    const INFLOW = 'Inflow: Ready to Assign';
    add('chk', months[0] + '-01', 90000, 'Starting Balance', INFLOW);
    add('sav', months[0] + '-01', 150000, 'Starting Balance');
    add('loan', months[0] + '-01', -2400000, 'Starting Balance');

    months.forEach((mo, i) => {
      const d = k => `${mo}-${pad(Math.min(k, 28))}`, winter = [11, 12, 1, 2].includes(+mo.slice(5));
      add('chk', d(12), 34000 + (i > 14 ? 1500 : 0), 'Salary A', INFLOW);
      add('chk', d(15), 15500, 'Salary B', INFLOW);
      if (mo.endsWith('-06')) add('chk', d(20), 21000, 'Holiday pay', INFLOW);
      move('chk', 'loan', d(20), 14000, 'Mortgage');
      add('loan', d(28), -9900 + i * 20, 'Interest');
      add('chk', d(18), -(winter ? 2600 : 900) * (0.85 + rnd() * 0.3), 'Power Co', 'Electricity');
      add('chk', d(5), -399, 'Phone Co', 'Phone');
      if (i % 3 === 0) add('chk', d(3), -3150 - (i > 11 ? 420 : 0), 'Insurance Co', 'Insurance');
      add('cc', d(8), i > 16 ? -179 : -139, 'FilmBox', 'Streaming');
      if (i < 20) add('cc', d(22), -119, 'TuneBox', 'Streaming');
      for (let k = 0; k < 11 + i / 6; k++) add('cc', d(1 + Math.floor(rnd() * 28)), -(150 + rnd() * 900) * (1 + i * 0.006), rnd() < 0.55 ? 'Corner Shop' : 'Big Market', 'Groceries');
      for (let k = 0; k < 3 + (i > 23 ? 4 : 0); k++) add('cc', d(1 + Math.floor(rnd() * 28)), -(120 + rnd() * 600), ['Pizza Place', 'Coffee Bar', 'Noodle House'][Math.floor(rnd() * 3)], 'Eating out');
      for (let k = 0; k < 2; k++) add('cc', d(6 + k * 14), -(650 + rnd() * 400), 'Fuel Stop', 'Fuel');
      if (rnd() < 0.5) add('cc', d(17), -(300 + rnd() * 1500), 'Clothes Shop', 'Clothes');
      if (rnd() < 0.3) add('cc', d(24), -(500 + rnd() * 2000), 'Sports Shop', 'Hobbies');
      if (mo.endsWith('-07')) add('cc', d(9), -24500, 'Holiday Travel', 'Travel');
      if (mo.endsWith('-12')) add('cc', d(14), -6200, 'Gift Shop', 'Gifts');
      move('chk', 'sav', d(16), 2500, 'Investing');
      add('sav', d(27), (rnd() - 0.38) * 9000, 'Market change');
      // One split purchase a month: groceries and clothes on the same receipt.
      const s = add('cc', d(11), -900, 'Big Market', null);
      if (s) subtransactions.push({ id: s.id + 'a', transaction_id: s.id, amount: -600 * K, category_id: 'Groceries' }, { id: s.id + 'b', transaction_id: s.id, amount: -300 * K, category_id: 'Clothes' });
      move('chk', 'cc', d(27), 14000);
    });
    add('cc', months[28] + '-10', -742.5, 'Pizza Place', 'Eating out'); add('cc', months[28] + '-11', -742.5, 'Pizza Place', 'Eating out');
    add('cc', months[28] + '-19', -480, 'Mystery Store', null, { approved: false });
    add('chk', months[28] + '-21', 650, 'Unknown payment in', null);

    // Balances and the month-by-month budget follow from the transactions.
    transactions.forEach(t => { const a = accounts.find(x => x.id === t.account_id); a.balance += t.amount; a.cleared_balance += t.amount; });
    const parts = transactions.flatMap(t => { const s = subtransactions.filter(x => x.transaction_id === t.id); return s.length ? s.map(x => ({ ...x, date: t.date })) : [t]; });
    const left = {};
    const monthRows = months.map((mo, i) => ({
      month: mo + '-01', income: 0, budgeted: 0, activity: 0, to_be_budgeted: i === 29 ? 1200 * K : 0, age_of_money: 25 + Math.round(i / 2),
      categories: categories.filter(c => !c.internal).map(c => {
        const activity = parts.filter(t => t.category_id === c.id && t.date.startsWith(mo)).reduce((t, x) => t + x.amount, 0);
        const plan = { Mortgage: 14000, Electricity: 1750, Phone: 399, Insurance: 1100, Streaming: 260, Groceries: 7200, 'Eating out': 1500, Fuel: 1700, Clothes: 800, Travel: 2050, Gifts: 520, Hobbies: 500, Investing: 2500, 'Rainy day': 400 }[c.id] * K;
        left[c.id] = Math.max(0, left[c.id] || 0) + plan + activity;
        return { id: c.id, budgeted: plan, activity, balance: left[c.id] };
      }),
    }));
    categories.forEach(c => { const x = monthRows[29].categories.find(z => z.id === c.id); if (x) Object.assign(c, x); });
    Object.assign(categories.find(c => c.id === 'Groceries'), { goal_type: 'NEED', goal_target: 8000 * K, goal_under_funded: 800 * K, goal_percentage_complete: 90 });
    const next = k => { const t = y * 12 + m; return `${Math.floor(t / 12)}-${pad(t % 12 + 1)}-${pad(k)}`; };
    const scheduled = (id, date, amount, payee, category_id, frequency = 'monthly') => ({ id, date_first: date, date_next: date, frequency, amount: amount * K, account_id: 'chk', payee_id: (payees.get(payee) || {}).id, category_id });
    return { id: 'demo', name: 'Made-up budget', currency_format: { iso_code: 'NOK', decimal_digits: 2, decimal_separator: ',', group_separator: ' ', currency_symbol: 'kr', symbol_first: false },
      accounts, payees: [...payees.values()], category_groups, categories, months: monthRows, transactions, subtransactions,
      scheduled_transactions: [scheduled('s1', next(12), 35500, 'Salary A', INFLOW), scheduled('s2', next(5), -399, 'Phone Co', 'Phone'), scheduled('s3', next(3), -3570, 'Insurance Co', 'Insurance', 'every3Months')] };
  }
  if (typeof module !== 'undefined') module.exports = demoPlan; else root.demoPlan = demoPlan;
})(typeof window !== 'undefined' ? window : globalThis);
