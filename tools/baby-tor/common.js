/* ════════════════════════════════════════════════════════════════
   BABY TOR: little helpers both tabs (Food and Movement) use.
   Dates are kept as 'YYYY-MM-DD' text everywhere, in local time.
═════════════════════════════════════════════════════════════════ */
window.BabyKit = (function () {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseDay = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const todayKey = () => dayKey(today());
  const addDays = (key, n) => { const d = parseDay(key); d.setDate(d.getDate() + n); return dayKey(d); };
  const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);
  const niceDate = s => { const d = parseDay(s); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
  const shortDate = s => { const d = parseDay(s); return d ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : ''; };

  // Age from a date: whole months, the days left over, and a decimal for charts.
  function age(fromStr) {
    const b = parseDay(fromStr); if (!b) return null;
    const t = today();
    if (t < b) return { m: 0, days: 0, exact: (t - b) / 864e5 / 30.44, before: true };
    let m = (t.getFullYear() - b.getFullYear()) * 12 + t.getMonth() - b.getMonth();
    if (t.getDate() < b.getDate()) m--;
    const anchor = new Date(b.getFullYear(), b.getMonth() + m, b.getDate());
    const days = Math.max(0, Math.round((t - anchor) / 864e5));
    return { m, days, exact: m + days / 30.44 };
  }
  function ageText(a) {
    if (!a) return '';
    if (a.before) return 'not here yet';
    const w = Math.floor(a.days / 7);
    const mo = a.m === 1 ? '1 month' : a.m + ' months';
    if (a.m === 0) return w === 1 ? '1 week' : w + ' weeks';
    return w ? mo + ', ' + w + (w === 1 ? ' week' : ' weeks') : mo;
  }
  /* The age to go by. Born 3+ weeks before the due date → "corrected age"
     (counted from the due date) until about 2 years. */
  function babyAges(baby) {
    baby = baby || {};
    const actual = age(baby.born);
    if (!actual) return null;
    const early = baby.due && baby.born ? (parseDay(baby.due) - parseDay(baby.born)) / 864e5 : 0;
    const corrected = early >= 21 ? age(baby.due) : null;
    const useCorrected = corrected && actual.exact < 24;
    return { actual, corrected: useCorrected ? corrected : null, work: useCorrected ? corrected : actual };
  }
  const babyName = baby => ((baby && baby.name) || '').trim() || 'Baby';

  /* ───────── shared rules ─────────
     Used by the Food and Movement tabs AND the home page's "Tor today" tile, so all of them
     agree on the stage, today's meals and today's exercises. */

  // Age in months (with decimals) on a given day. Uses the corrected age if the baby came 3+ weeks early.
  function monthsOld(baby, key) {
    const ages = babyAges(baby);
    if (!ages) return null;
    const from = ages.corrected ? baby.due : baby.born;
    return (parseDay(key || todayKey()) - parseDay(from)) / 864e5 / 30.44;
  }
  /* FOOD: which of the five stages (food-data.js) fits a day. The first two weeks of eating are
     "first tastes"; after that the age decides. firstDay = the first logged meal, if any. */
  function foodStage(baby, key, firstDay) {
    const m = monthsOld(baby, key);
    const eatingDays = firstDay ? daysBetween(firstDay, key) : 0;
    if (m != null && m >= 12) return 5;
    if (m != null && m >= 9) return 4;
    if (m != null && m >= 8) return 3;
    return eatingDays < 14 ? 1 : 2;
  }
  // FOOD: the meal slots for a stage, or the family's own choice of how many meals a day (settings.meals).
  function foodSlots(stageN, settings, stages) {
    const n = Number((settings || {}).meals);
    if (n === 1) return ['lunch'];
    if (n === 2) return ['breakfast', 'dinner'];
    if (n === 3) return ['breakfast', 'lunch', 'dinner'];
    if (n === 4) return ['breakfast', 'lunch', 'dinner', 'snack'];
    return stages[stageN - 1].slots;
  }
  /* MOVEMENT: the stage to work in. Chosen by hand (baby.stage 1–5), or 'auto' = from what the
     tracker says the baby can already do, not from the birthday. G = the guide (moves-data.js). */
  function movesStage(G, baby, skills) {
    if (baby && baby.stage && baby.stage !== 'auto') return Number(baby.stage);
    let s = 1;
    G.stageGates.forEach(g => { if (g.need.every(k => skills && skills[k])) s = Math.max(s, g.stage); });
    return s;
  }
  /* MOVEMENT: today's floor play. Three exercises that rotate through the stage's list (a fresh
     three each day) plus one movement game that suits the age. Ticks are saved under these keys:
     exercise 's<stage>-<number>', game 'g-<number>'. */
  function todaysPlay(G, stage, baby) {
    const ex = G.stages[stage - 1].exercises;
    const dayNum = Math.floor(today().getTime() / 864e5);
    const picks = [];
    for (let i = 0; picks.length < Math.min(3, ex.length); i++) {
      const idx = (dayNum * 3 + i) % ex.length;
      if (!picks.includes(idx)) picks.push(idx);
    }
    const ages = babyAges(baby);
    const m = ages ? ages.work.exact : 5;
    const games = G.play.menu.map((g, i) => [g, i]).filter(([g]) => g[1] <= Math.max(5, m));
    const [game, gi] = games[dayNum % games.length];
    return {
      picks,
      game, gi,
      items: picks.map(i => ({ key: 's' + stage + '-' + i, title: ex[i][0] }))
        .concat({ key: 'g-' + gi, title: game[0], game: true })
    };
  }

  return { pad, dayKey, parseDay, today, todayKey, addDays, daysBetween, niceDate, shortDate, age, ageText, babyAges, babyName,
    monthsOld, foodStage, foodSlots, movesStage, todaysPlay };
})();
