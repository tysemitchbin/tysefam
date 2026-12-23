/* ════════════════════════════════════════════════════════════════
   PRICE REPORTS: the Cookbook's 📈 Prices tab.

   Shows how grocery prices have moved, from the receipts sent to Claude.

   Pages (the part of the address after #):
     #prices            the last 3 months, up to today
     #prices=30 / 365 / all      another stretch of time
     #prices=2026-12    the report for one month (there is one by itself for every month with changes)
     #prices=s-<id>     a report someone saved (a frozen copy: it never changes afterwards)

   Where the numbers come from:
     family_items, tool 'receipts', collection 'price-history': one row per thing, shop and date
       { item, name, kr, qty, unit, kr_per, per: kg|l|pcs, store, date, guessed }
     The database fills it in by itself (supabase/price-history.sql). This page only reads it.
   Saved reports: Family.store('cookbook'), collection 'price-reports'
       { title, from, to, shop, report (what compare() below worked out), ts, by }

   How prices are compared: always the SAME thing in the SAME shop, per kilo/litre/piece.
   "Before" is the last price from before the period, or the first one inside it if there is none.
   "Now" is the newest price inside the period.
═════════════════════════════════════════════════════════════════ */
(function () {
  const esc = Family.esc;
  const PERIODS = [['30', 'Last 30 days'], ['90', 'Last 3 months'], ['365', 'Last year'], ['all', 'All time']];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const PER = { kg: 'kg', l: 'l', pcs: 'each' };

  /* ───────── small helpers ───────── */
  const pad = n => String(n).padStart(2, '0');
  const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtDay = k => { const [y, m, d] = k.split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)}${y === new Date().getFullYear() ? '' : ' ' + y}`; };
  const monthName = k => `${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
  const money = n => (Math.round(n * 100) / 100).toLocaleString('en-GB', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const perText = p => `${money(p.kr_per)} kr${p.per === 'pcs' ? ' each' : '/' + PER[p.per]}`;
  const packText = p => `${p.qty} ${p.unit}`;
  // One pack is sold as "1 kg", "1 l" or "1 pcs" when it's priced by weight or by the piece: no need to say so.
  const isPack = p => !(p.qty === 1 && (p.unit === 'kg' || p.unit === 'pcs'));

  /* ───────── working out a report ───────── */
  // All prices of one thing in one shop, oldest first: [{ item, store, prices: [...] }]
  function series(rows) {
    const by = {};
    rows.forEach(r => { const k = r.item + '|' + r.store + '|' + r.per; (by[k] = by[k] || []).push(r); });
    return Object.values(by).map(list => list.sort((a, b) => a.date.localeCompare(b.date)));
  }

  /* What changed between two days (from and to are 'YYYY-MM-DD'; from '' = the beginning). */
  function compare(rows, from, to, shop) {
    const moves = [];
    let same = 0;
    series(rows.filter(r => !shop || r.store === shop)).forEach(list => {
      const now = list.filter(r => r.date >= from && r.date <= to).pop();
      if (!now) return;                                           // not bought in this period
      const before = list.filter(r => r.date < from).pop() || list.find(r => r.date >= from);
      if (before === now) return;                                 // only one price so far
      const pct = 100 * (now.kr_per - before.kr_per) / before.kr_per;
      if (Math.abs(pct) < 0.5) { same++; }
      moves.push({ item: now.item, name: now.name, store: now.store, pct: Math.round(pct * 10) / 10,
        before: slim(before), now: slim(now),
        unsure: !!(before.guessed || now.guessed),                // a pack size was guessed
        otherPack: before.qty !== now.qty || before.unit !== now.unit });
    });
    // The same shopping, then and now: today's packs at the old price per kilo against today's price.
    const sure = moves.filter(m => !m.unsure);
    const nowKr = sure.reduce((s, m) => s + m.now.kr, 0);
    const thenKr = sure.reduce((s, m) => s + m.now.kr * m.before.kr_per / m.now.kr_per, 0);
    return { moves, same, nowKr: Math.round(nowKr), thenKr: Math.round(thenKr),
      pct: thenKr ? Math.round(1000 * (nowKr - thenKr) / thenKr) / 10 : 0 };
  }
  const slim = p => ({ date: p.date, kr: p.kr, qty: p.qty, unit: p.unit, kr_per: p.kr_per, per: p.per });

  // The same thing in two or more shops: the newest price in each, cheapest first.
  function shops(rows) {
    const by = {};
    series(rows).forEach(list => {
      const p = list[list.length - 1], k = p.item + '|' + p.per;
      (by[k] = by[k] || []).push(p);
    });
    return Object.values(by).filter(l => l.length > 1)
      .map(l => l.sort((a, b) => a.kr_per - b.kr_per))
      .sort((a, b) => a[0].name.localeCompare(b[0].name, 'nb'));
  }

  /* ───────── reading the history ─────────
     Supabase hands out at most 1000 rows at a time, so ask again until there are no more. */
  let rows = null, loadedAt = 0, loading = null;
  async function load() {
    const sb = await Family.client();
    let out = [];
    if (!sb) {
      out = Object.values(await Family.store('receipts').get('price-history'));   // no Supabase: this device only
    } else {
      for (let at = 0; ; at += 1000) {
        const { data, error } = await sb.from('family_items').select('id,data')
          .eq('tool', 'receipts').eq('collection', 'price-history').order('id').range(at, at + 999);
        if (error) throw error;
        out.push(...data.map(r => r.data));
        if (data.length < 1000) break;
      }
    }
    // Leave out anything half-filled, so one odd row can't break the page.
    rows = out.filter(r => r && r.item && r.store && r.date && +r.kr_per > 0).map(r => Object.assign({}, r, { kr: +r.kr, qty: +r.qty, kr_per: +r.kr_per }));
    loadedAt = Date.now();
  }

  /* ───────── drawing ───────── */
  let shop = '', search = '', saved = {}, box = null, opts = {}, current = '';

  function pill(pct) {
    if (Math.abs(pct) < 0.5) return '<span class="pr-pill">same</span>';
    return `<span class="pr-pill ${pct > 0 ? 'up' : 'down'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct) < 10 ? Math.abs(pct) : Math.round(Math.abs(pct))}%</span>`;
  }
  function moveRow(m, showShop) {
    const notes = [showShop ? esc(m.store) : '', `${fmtDay(m.before.date)} → ${fmtDay(m.now.date)}`,
      m.otherPack ? `pack ${packText(m.before)} → ${packText(m.now)}` : '', m.unsure ? 'pack size is a guess' : ''].filter(Boolean);
    return `<div class="pr-row"><div class="pr-main"><b>${esc(m.name)}</b><span class="pr-sub">${notes.join(' · ')}</span></div>
      <div class="pr-num"><b>${perText(m.now)}</b><span class="pr-sub">was ${money(m.before.kr_per)}</span></div>${pill(m.pct)}</div>`;
  }

  // The report itself: used for live ones, monthly ones and saved ones alike.
  function reportHtml(rep, shopName) {
    if (!rep.moves.length) return `<div class="card"><div class="empty"><span class="big">🧾</span>Nothing to compare here yet.
      A thing shows up once it’s been bought twice in the same shop.</div></div>`;
    const up = rep.moves.filter(m => m.pct >= 0.5).sort((a, b) => a.unsure - b.unsure || b.pct - a.pct);
    const down = rep.moves.filter(m => m.pct <= -0.5).sort((a, b) => a.unsure - b.unsure || a.pct - b.pct);
    const list = (title, arr) => !arr.length ? '' : `<div class="card"><h3>${title}</h3>
      ${arr.slice(0, 8).map(m => moveRow(m, !shopName)).join('')}
      ${arr.length > 8 ? `<details class="pr-more"><summary>Show ${arr.length - 8} more</summary>${arr.slice(8).map(m => moveRow(m, !shopName)).join('')}</details>` : ''}</div>`;
    const dir = rep.pct >= 0.5 ? 'more' : rep.pct <= -0.5 ? 'less' : '';
    return `<div class="card">
        <h3>🧺 The same shopping, then and now</h3>
        ${rep.thenKr ? `<p class="statline">These things cost <b>${rep.thenKr} kr</b> before and <b>${rep.nowKr} kr</b> now${dir ? `: <b>${Math.abs(rep.pct)}% ${dir}</b>` : ', so about the same'}.</p>` : ''}
        <div class="stats">
          <div class="stat"><b>${rep.moves.length}</b><span>things compared</span></div>
          <div class="stat"><b>${up.length}</b><span>went up ▲</span></div>
          <div class="stat"><b>${down.length}</b><span>went down ▼</span></div>
          <div class="stat"><b>${rep.same}</b><span>stayed the same</span></div>
        </div>
        <p class="hint" style="margin:0">Each thing is compared with itself in the same shop, one of each, per kilo, litre or piece.${rep.moves.some(m => m.unsure) ? ' Things with a guessed pack size aren’t in the total.' : ''}</p>
      </div>
      ${list('📈 Went up', up)}${list('📉 Went down', down)}`;
  }

  function shopsHtml() {
    const list = shops(rows);
    if (!list.length) return '';
    return `<div class="card"><h3>🏪 Same thing, different shops</h3>
      <p class="hint" style="margin:0 0 6px">The newest price in each shop, cheapest first. Check the dates: older prices may have changed.</p>
      ${list.map(l => `<div class="pr-shop"><b>${esc(l[0].name)}</b>${l.map((p, i) => `<span class="${i ? '' : 'best'}">${esc(p.store)} <b>${perText(p)}</b> <span class="pr-sub">${fmtDay(p.date)}${p.guessed ? ', size guessed' : ''}</span></span>`).join('')}</div>`).join('')}</div>`;
  }

  // Every thing with all its prices; tap one to open it.
  function allHtml() {
    const by = {};
    rows.filter(r => !shop || r.store === shop).forEach(r => (by[r.item] = by[r.item] || []).push(r));
    const q = search.trim().toLowerCase();
    const list = Object.values(by).map(l => l.sort((a, b) => b.date.localeCompare(a.date)))
      .filter(l => !q || l.some(p => (p.name + ' ' + p.item).toLowerCase().includes(q)))
      .sort((a, b) => a[0].name.localeCompare(b[0].name, 'nb'));
    return list.map(l => `<details class="pr-item"><summary><b>${esc(l[0].name)}</b><span class="pr-sub">${l.length} price${l.length === 1 ? '' : 's'}</span><span class="pr-last">${perText(l[0])}</span></summary>
      ${l.map(p => `<div class="pr-row"><div class="pr-main">${fmtDay(p.date)} · ${esc(p.store)}<span class="pr-sub">${isPack(p) ? `${money(p.kr)} kr for ${packText(p)}` : ''}${p.guessed ? ' (size guessed)' : ''}</span></div><div class="pr-num"><b>${perText(p)}</b></div></div>`).join('')}</details>`).join('')
      || '<div class="empty">Nothing called that yet.</div>';
  }

  // The list of reports: the ones people saved, and one for every month where something could be compared.
  function reportsHtml() {
    const mine = Object.entries(saved).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
    const months = [...new Set(rows.map(r => r.date.slice(0, 7)))].sort().reverse()
      .map(m => [m, compare(rows, m + '-01', m + '-31', '')]).filter(([, r]) => r.moves.length);
    const line = (href, name, sub, pct) => `<a class="pr-row pr-link${current === href ? ' on' : ''}" href="#prices=${href}"><div class="pr-main"><b>${name}</b><span class="pr-sub">${sub}</span></div>${pill(pct)}</a>`;
    return `<div class="card"><h3>📁 Reports</h3>
      ${mine.length ? `<div class="sub" style="margin-top:0">Saved</div>${mine.map(([id, r]) => line('s-' + encodeURIComponent(id), esc(r.title),
        `saved ${fmtDay(dayKey(new Date(r.ts || 0)))}${r.by ? ' by ' + esc(r.by) : ''}${r.shop ? ' · ' + esc(r.shop) : ''}`, r.report.pct)).join('')}` : ''}
      <div class="sub"${mine.length ? '' : ' style="margin-top:0"'}>Month by month</div>
      ${months.length ? months.map(([m, r]) => line(m, monthName(m), `${r.moves.length} thing${r.moves.length === 1 ? '' : 's'} compared with the time before`, r.pct)).join('')
        : '<p class="hint" style="margin:0">A report appears here by itself once something has been bought twice.</p>'}</div>`;
  }

  function draw() {
    const today = dayKey(new Date());
    const s = current.startsWith('s-') ? saved[decodeURIComponent(current.slice(2))] : null;
    if (current.startsWith('s-')) {
      if (!s) { box.innerHTML = `<div class="card"><div class="empty">That report isn’t here any more.<br><a class="btn sm" href="#prices" style="margin-top:10px;display:inline-block">All price reports</a></div></div>`; return; }
      box.innerHTML = `<div class="partbar"><a class="chipbtn" href="#prices">‹ All price reports</a></div>
        <h2 class="pr-title">${esc(s.title)}</h2>
        <p class="hint" style="margin:0 0 12px">${s.from ? fmtDay(s.from) + ' to ' : 'Up to '}${fmtDay(s.to)} · ${s.shop ? esc(s.shop) : 'all shops'} · a saved copy, so it stays as it was</p>
        ${reportHtml(s.report, s.shop)}
        <button class="btn ghost sm" id="prDel">🗑️ Delete this report</button>`;
      box.querySelector('#prDel').onclick = () => {
        const id = decodeURIComponent(current.slice(2));
        opts.store.remove('price-reports', id);
        location.hash = '#prices';
        opts.toast('Report deleted', () => opts.store.set('price-reports', id, s));
      };
      return;
    }
    if (!rows.length) { box.innerHTML = `<div class="card"><div class="empty"><span class="big">🧾</span>No prices yet. Send Claude a photo of a grocery receipt and they show up here.</div></div>`; return; }

    // Which days this report covers.
    const month = /^\d{4}-\d\d$/.test(current);
    const period = PERIODS.some(p => p[0] === current) ? current : '90';
    const back = new Date(); back.setDate(back.getDate() - (+period || 0));
    const from = month ? current + '-01' : period === 'all' ? '' : dayKey(back);
    const to = month ? current + '-31' : today;
    const allShops = [...new Set(rows.map(r => r.store))].sort((a, b) => a.localeCompare(b, 'nb'));
    if (shop && !allShops.includes(shop)) shop = '';
    const rep = compare(rows, from, to, shop);
    const name = (month ? monthName(current) : PERIODS.find(p => p[0] === period)[1] + ' to ' + fmtDay(today)) + (shop ? ', ' + shop : '');
    const openAll = !!box.querySelector('#prAllBox[open]');     // keep "Every price" open when the page redraws

    box.innerHTML = `
      <div class="partbar">${month ? `<a class="chipbtn" href="#prices">‹ Now</a><span class="chipbtn on">${monthName(current)}</span>` : ''}
        ${PERIODS.map(([k, l]) => `<a class="chipbtn${!month && k === period ? ' on' : ''}" href="#prices=${k}">${l}</a>`).join('')}</div>
      <label class="pr-shoppick">Shop <select class="field" id="prShop"><option value="">All shops</option>${allShops.map(x => `<option${x === shop ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      ${reportHtml(rep, shop)}
      ${rep.moves.length ? `<form class="card" id="prSave"><h3>💾 Save this report</h3><div class="addrow" style="margin:0">
        <input id="prName" maxlength="80" aria-label="Name of the report" value="${esc(name)}"><button class="btn">Save</button></div></form>` : ''}
      ${reportsHtml()}
      ${shopsHtml()}
      <details class="card" id="prAllBox"${openAll || search ? ' open' : ''}><summary><h3>🔎 Every price</h3></summary>
        <input class="field" id="prSearch" placeholder="Find a thing, e.g. smør" autocomplete="off" value="${esc(search)}" style="width:100%;margin-bottom:8px">
        <div id="prAll">${allHtml()}</div></details>`;

    box.querySelector('#prShop').onchange = e => { shop = e.target.value; draw(); };
    box.querySelector('#prSearch').oninput = e => { search = e.target.value; box.querySelector('#prAll').innerHTML = allHtml(); };
    const form = box.querySelector('#prSave');
    if (form) form.onsubmit = async e => {
      e.preventDefault();
      const title = form.querySelector('#prName').value.trim() || name;
      if (document.activeElement) document.activeElement.blur();
      await opts.store.add('price-reports', { title, from, to: to > today ? today : to, shop, report: rep });
      opts.toast('Saved under 📁 Reports');
    };
  }

  /* Called by the page's route() each time the tab shows (or something changed). */
  async function show(el, which, o) {
    const moved = which !== current;
    box = el; opts = o; current = which || '';
    // Don't redraw under someone's fingers while they type or pick a shop.
    if (!moved && rows && box.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName)) return;
    if (rows) draw(); else box.innerHTML = '<div class="card"><div class="empty">Fetching prices…</div></div>';
    if (loading || (rows && Date.now() - loadedAt < 60000)) return;      // fresh enough
    loading = load();
    try { await loading; if (!box.hidden) draw(); }
    catch (e) {
      console.error('Price history: could not load', e);
      if (!rows) box.innerHTML = '<div class="card"><div class="empty">Couldn’t fetch the prices just now. Reload the page to try again.</div></div>';
    } finally { loading = null; }
  }

  window.PriceReport = { show, compare, setSaved: items => { saved = items; } };
})();
