/* ════════════════════════════════════════════════════════════════
   COOKBOOK: which shop sells a food cheapest (the 🏷️ Prices tab).

   The prices are the same rows the recipe costs use (collection `prices`): from receipts sent to
   Claude, or typed in on the Prices tab. Since December 2026 each shop keeps its own price for a
   food (the row id ends in the shop, e.g. "egg-24--kiwi", see supabase/cookbook-prices.sql).

   Cook.shopCompare(rows) → { foods: [food], shops: ['Rema 1000', …] }
     food = { key: 'egg', name: 'Egg', words: [...], aisle: 'dairy',
              per: 'kg' | 'l' | 'each'                 what the prices are compared by
              shops: [{ shop, kr, x, pct, old }]       cheapest first: kr = price per kg/l/piece,
                                                       x = the price row it came from, pct = how much
                                                       dearer than the cheapest (0 for the cheapest),
                                                       old = the price is over half a year old
              rows: [x, …]                             every price row for this food, newest first
              compared: true when two or more shops have a price for it }
   Foods are grouped by the FIRST of their `words`, so "Egg 24 stk" and "Egg 30 stk" (both
   ["egg", "eggs"]) are one food, and the price per piece decides.

   Cook.cheapestFor('chopped tomatoes') → the food above, if two shops are compared for it and one
   is clearly (5% or more) cheaper. The shopping list shows its shop next to the thing.
═════════════════════════════════════════════════════════════════ */
(function () {
  const C = window.Cook;

  // Short names for the shop chips ("Avocado Dagligvare" is a lot on a phone).
  const SHORT = { 'avocado dagligvare': 'Avocado', 'rema 1000': 'Rema', 'coop extra': 'Extra', 'coop obs': 'Obs',
    'coop mega': 'Mega', 'coop prix': 'Prix', 'coop marked': 'Coop' };
  const shortShop = s => SHORT[String(s || '').toLowerCase().trim()] || String(s || '?').trim();
  // Each chain's colour, so you can spot your shop at a glance.
  const COLORS = { kiwi: '#3f9b3c', rema: '#1f4fa0', avocado: '#7a8f1d', obs: '#e0601b', extra: '#d9a400', meny: '#c4223f',
    mega: '#a5281b', prix: '#e8a317', spar: '#d02c2c', joker: '#e2001a', bunnpris: '#00843d', oda: '#5b3b8c', europris: '#00539f' };
  const shopColor = s => COLORS[shortShop(s).toLowerCase()] || '#8a8f80';
  // "Avocado Dagligvare" → "avocado-dagligvare". The database does the same (cookbook_slug).
  const shopSlug = t => String(t || '').toLowerCase().replace(/æ/g, 'ae')
    .replace(/[øåäöüéèáàíóúñç]/g, ch => 'oaaoueeaaiounc'['øåäöüéèáàíóúñç'.indexOf(ch)])
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  // What a price row costs per kilo, litre or piece.
  const UNITS = { g: ['kg', 0.001], kg: ['kg', 1], ml: ['l', 0.001], cl: ['l', 0.01], dl: ['l', 0.1], l: ['l', 1],
    pcs: ['each', 1], stk: ['each', 1], each: ['each', 1] };
  function perUnit(x) {
    const u = UNITS[String(x.unit || '').toLowerCase()];
    const kr = +x.kr, q = +x.qty || 1;
    if (!u || !(kr > 0) || !(q > 0)) return null;
    return { per: u[0], kr: kr / (q * u[1]) };
  }

  const HALF_YEAR = 183 * 24 * 3600 * 1000;
  const isOld = date => /^\d{4}-\d\d-\d\d$/.test(date || '') && Date.now() - new Date(date + 'T12:00:00') > HALF_YEAR;
  const nice = s => s.charAt(0).toUpperCase() + s.slice(1);
  const escRe = w => String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  let FOODS = [];

  function shopCompare(rows) {
    const byKey = {}, shopsSeen = new Set();
    (rows || []).forEach(x => {
      const u = perUnit(x);
      if (!u) return;
      const words = (Array.isArray(x.words) && x.words.length ? x.words : [x.name])
        .map(w => String(w || '').toLowerCase().trim()).filter(Boolean);
      if (!words.length) return;
      const f = byKey[words[0]] = byKey[words[0]] || { key: words[0], words: [], rows: [] };
      words.forEach(w => { if (!f.words.includes(w)) f.words.push(w); });
      f.rows.push(Object.assign({}, x, { _per: u.per, _kr: u.kr }));
      if (x.store) shopsSeen.add(x.store);
    });

    const foods = Object.values(byKey).map(f => {
      f.rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.ts || 0) - (a.ts || 0));
      // Compare by whatever most shops sell it by (eggs per piece, mince per kilo).
      const shopsBy = {};
      f.rows.forEach(x => { (shopsBy[x._per] = shopsBy[x._per] || new Set()).add(x.store || '?'); });
      const per = Object.keys(shopsBy).sort((a, b) => shopsBy[b].size - shopsBy[a].size)[0];
      // Each shop's cheapest price for it (a shop can sell a 12-pack and a 24-pack of eggs).
      const best = {};
      f.rows.filter(x => x._per === per).forEach(x => {
        const s = x.store || '?';
        if (!best[s] || x._kr < best[s]._kr) best[s] = x;
      });
      const shops = Object.entries(best).map(([shop, x]) => ({ shop, kr: x._kr, x, old: isOld(x.date) })).sort((a, b) => a.kr - b.kr);
      shops.forEach(s => { s.pct = Math.round((s.kr / shops[0].kr - 1) * 100); });
      return Object.assign(f, {
        name: nice(f.key), per, shops,
        compared: shops.length >= 2,
        aisle: C.aisleOf ? C.aisleOf(f.words.join(' '), f.rows[0].name || '') : 'other',
        re: new RegExp('(?:^|[^a-zæøåäöüéèáàíóúñç])(' + f.words.map(escRe).join('|') + ')', 'i'),
      });
    }).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
    FOODS = foods;
    return { foods, shops: [...shopsSeen].sort() };
  }

  // The compared food a shopping-list thing is, if one shop is clearly cheaper for it.
  // When several foods fit ("chopped tomatoes": tomat and hakkede tomater) the longest word wins.
  function cheapestFor(name) {
    let hit = null, len = 0;
    for (const f of FOODS) {
      if (!f.compared || f.shops[1].pct < 5) continue;
      const m = f.re.exec(String(name || '').toLowerCase());
      if (m && m[1].length > len) { hit = f; len = m[1].length; }
    }
    return hit;
  }

  // "29.90 kr/kg", "4.37 kr each"
  function unitText(kr, per) {
    const n = kr < 10 ? kr.toFixed(2) : kr < 100 ? kr.toFixed(1) : String(Math.round(kr));
    return `${n} kr${per === 'each' ? ' each' : '/' + per}`;
  }

  Object.assign(C, { shopCompare, cheapestFor, shortShop, shopColor, shopSlug, unitText, perUnit });
})();
