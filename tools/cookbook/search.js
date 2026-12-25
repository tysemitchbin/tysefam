/* ════════════════════════════════════════════════════════════════
   SEARCHING THE COOKBOOK (Cook.searchRecipes)

   Used by the big search box, the Log a meal box and the Plan a dinner box.

     Cook.searchRecipes([[id, recipe], …], 'chicken rice')  →  the ones that match, best first

   How it works:
     • Every word you type has to be somewhere in the recipe ("with", "and", "med"… don't count).
     • Small differences don't matter: tomatoes = tomato, kofte = Köfte, stir fry = stirfry.
     • Words match from their start, so results come while you type ("chic" → chicken). Longer
       words also match inside a word (burger → cheeseburger), but "ham" never finds "graham".
     • A word that isn't in ANY recipe is probably a typo, so then the nearest words count (chiken → chicken).
     • Where a word is found decides the order: the name first, then what kind of dish it is
       (meal, protein, cuisine, labels), then ingredients, then the description and notes.
═════════════════════════════════════════════════════════════════ */
(function () {
  const FILLER = new Set(['a', 'an', 'and', 'the', 'with', 'of', 'for', 'in', 'on', 'or', 'to',
    'og', 'med', 'i', 'til', 'av', 'pa', 'en', 'et', 'eller']);

  // Lower case, no accents: "Köfte" → "kofte", "Rømme" → "romme", "Blåbær" → "blabaer".
  const plain = s => String(s ?? '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`]/g, '');
  const wordsOf = s => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

  // One form for singular and plural: tomatoes/tomato, berries/berry, cookies/cookie, dishes/dish.
  function single(w) {
    if (w.length <= 3) return w;
    if (/(?:oes|ches|shes|sses|xes)$/.test(w)) w = w.slice(0, -2);
    else if (/[^sui]s$/.test(w)) w = w.slice(0, -1);
    return w.length > 3 ? w.replace(/(?:ie|y)$/, 'i') : w;
  }

  // How many letters differ (a swapped pair counts as one). Stops caring above `max`.
  function typos(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let before = [], row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
      }
      before = row; row = next;
    }
    return row[b.length];
  }

  /* A recipe's words with how much each one counts: word → points (the best place it was found).
     Worked out once per version of a recipe (a changed recipe is a new object). */
  const POINTS = { title: 100, kind: 40, ingredient: 15, stock: 6, text: 5 };
  const remembered = new WeakMap();
  function indexOf(r) {
    if (remembered.has(r)) return remembered.get(r);
    const index = new Map();
    const add = (text, points) => {
      const list = wordsOf(text);
      // Neighbours are also joined together, so "stirfry" finds "Stir-fry".
      const joined = list.slice(1).map((w, i) => list[i] + w).filter(w => w.length >= 6);
      [...list, ...joined].forEach(w => { if (!FILLER.has(w) && points > (index.get(w) || 0)) index.set(w, points); });
    };
    add(r.title, POINTS.title);
    ['meal', 'protein', 'cuisine'].forEach(k => add(window.Cook.find(k, r[k])?.label, POINTS.kind));
    (r.tags || []).forEach(t => add(t, POINTS.kind));
    // Chicken stock doesn't make it a chicken dish.
    (r.ingredients || []).forEach(l => add(l, /\b(?:stock|broth|bouillon|buljong|kraft)/i.test(l) ? POINTS.stock : POINTS.ingredient));
    [r.description, r.notes, r.recipeNotes].forEach(t => add(t, POINTS.text));
    remembered.set(r, index);
    return index;
  }

  // How well one typed word fits one word in a recipe: 1 = the same, 0 = not at all.
  function fit(q, w) {
    if (q === w || single(q) === single(w)) return 1;
    if (w.startsWith(q) || (q.length > 3 && w.startsWith(single(q)))) return 0.8;
    if (q.length >= 5 && w.includes(q)) return 0.6;
    return 0;
  }
  function fitTypo(q, w) {
    if (q.length < 4 || w.length < 4 || q[0] !== w[0]) return 0;
    const max = q.length >= 8 ? 2 : 1;
    const n = Math.min(typos(q, w, max), typos(single(q), single(w), max));
    return n <= max ? 0.5 / n : 0;
  }
  function best(index, q, how) {
    let top = 0;
    for (const [w, points] of index) {
      if (points <= top) continue;
      const s = how(q, w) * points;
      if (s > top) top = s;
    }
    return top;
  }

  function searchRecipes(entries, query) {
    const typed = wordsOf(query);
    const real = typed.filter(w => !FILLER.has(w));
    const words = [...new Set(real.length ? real : typed)];
    if (!words.length) return entries.slice();
    const rows = entries.map(e => ({ e, index: indexOf(e[1]), points: 0, ok: true }));
    for (const q of words) {
      let scores = rows.map(x => best(x.index, q, fit));
      if (!scores.some(Boolean)) scores = rows.map(x => best(x.index, q, fitTypo));
      rows.forEach((x, i) => { if (scores[i]) x.points += scores[i]; else x.ok = false; });
    }
    // Best first; equally good ones stay in the order they came in.
    return rows.filter(x => x.ok).sort((a, b) => b.points - a.points).map(x => x.e);
  }

  window.Cook.searchRecipes = searchRecipes;
})();
