// Tyse Fam: finds the recipe's own notes ("Notes", "Tips") on a recipe web page.
// The tidy copy of a recipe that sites make for Google has no place for notes, so they have to be
// read off the page itself. Five tries, best first:
//   1. WP Recipe Maker   <div class="wprm-recipe-notes">…      (a plugin very many food blogs use)
//   2. Tasty Recipes     <div class="tasty-recipes-notes-body">…
//   3. any other site: a heading that just says "Notes", "Recipe tips", "Tips og triks"…, and what's
//      written under it, up to the next heading.
//   4. a small "Tips" label (not a real heading) with a list right under it, like NYT Cooking has.
//   5. a longer heading: "Tips for perfect cream puffs", "Tips Persian Salad Recipe".
// Returns plain text, one note per line, or '' when there are none.

const MAX_NOTES = 4000;   // characters

type Clean = (v: unknown) => string;   // the "HTML → plain text" helper in index.ts

// The inside of the <div> (or whatever tag) that starts at `at`: counts tags opening and closing
// until the one we started with is closed.
function inside(html: string, at: number): string {
  const open = html.slice(at).match(/^<([a-z][a-z0-9]*)\b[^>]*>/i);
  if (!open) return '';
  const start = at + open[0].length;
  const tags = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'gi');
  tags.lastIndex = start;
  let depth = 1;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (!depth) return html.slice(start, m.index);
  }
  return html.slice(start, start + 20_000);   // never closed (sloppy page): take a reasonable bit
}

// Every element that has this exact class.
function byClass(html: string, name: string): string[] {
  const re = new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\bclass\\s*=\\s*(?:"(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"|'(?:[^']*\\s)?${name}(?:\\s[^']*)?')[^>]*>`, 'gi');
  return [...html.matchAll(re)].map(m => inside(html, m.index!));
}

// "Notes", "Recipe Notes:", "📝 Cook's tips", "Tips and tricks", "Tips og triks", "Merknader"
const IS_NOTES = /^(?:(?:recipe|chef'?s?|cook'?s?|kitchen|baking|cooking|expert|top|pro|helpful|our|my|author'?s?)\s+)*(?:notes?|tips?|tips? (?:and|&) (?:tricks?|notes?)|notes? (?:and|&) tips?|tips og triks|notater?|merknad(?:er)?)$/i;
const isNotes = (text: string) =>
  text.length < 50 && IS_NOTES.test(text.replace(/’/g, "'").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''));
// "Tips for perfect cream puffs", "Notes on the dough", "Tips Persian Salad Recipe"
const isLongNotes = (text: string) =>
  text.length < 70 && /^(?:recipe\s+|our\s+|my\s+|top\s+|expert\s+)?(?:tips|notes)\s+(?:(?:for|on|to)\s+\S.*|\S.*\brecipe)$/i.test(text);

// Bits of HTML → tidy lines.
function toLines(html: string, clean: Clean): string {
  const text = clean(html
    .replace(/<(script|style|noscript|svg|form|iframe|button)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\s*\n\s*/g, ' ')                     // line breaks in the code aren't line breaks on the page
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/?(?:p|div|h[1-6]|ul|ol|li|tr|section|article|blockquote)\b[^>]*>/gi, m => (/^<li/i.test(m) ? m : '\n'))
    .replace(/<span[^>]*display:\s*block[^>]*>/gi, '\n'));
  const out = text.replace(/ +([.,])(?=\s|$)/g, '$1')   // a link before a full stop leaves a gap
    .replace(/\s*•\s*/g, '\n• ')                   // every bullet on a line of its own
    .split('\n').map(s => s.trim()).filter(s => s && s !== '•')
    .filter((s, i) => !(i === 0 && isNotes(s)))    // the "Notes" heading itself
    .filter((_, i, all) => !all.slice(0, i + 1).some(s => /^(?:filed (?:in|under)|tagged)\s*:/i.test(s)))   // the site's own tags after the notes
    .join('\n');
  if (out.length <= MAX_NOTES) return out;
  return out.slice(0, MAX_NOTES).replace(/\s+\S*$/, '') + '…';
}

export function recipeNotes(html: string, clean: Clean): string {
  // 1 and 2: the recipe plugins. (The "container" also holds the heading; older versions only have that.)
  for (const name of ['wprm-recipe-notes', 'wprm-recipe-notes-container', 'tasty-recipes-notes-body', 'tasty-recipes-notes']) {
    const found = [...new Set(byClass(html, name).map(part => toLines(part, clean)).filter(Boolean))];
    if (found.length) return found[0];
  }
  // 3: a heading. Leave out menus, comments and so on first.
  const page = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|aside)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const heads = [...page.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(m => ({ level: +m[1][1], text: clean(m[2]), at: m.index!, end: m.index! + m[0].length }));
  // What's written under heading number i.
  const under = (i: number) => {
    const h = heads[i];
    // Up to the next heading that's just as big (smaller ones belong to the notes).
    const next = heads.slice(i + 1).find(x => x.level <= h.level);
    let part = page.slice(h.end, next ? next.at : h.end + 15_000);
    const comments = part.search(/<[^>]+(?:id|class)\s*=\s*["'][^"']*\b(?:comments?|respond|related|newsletter|share|author-box)\b/i);
    if (comments >= 0) part = part.slice(0, comments);
    return toLines(part, clean);
  };
  let best = '';
  heads.forEach((h, i) => {
    if (!isNotes(h.text)) return;
    const text = under(i);
    // Prefer a real "Notes" heading (usually the recipe card) over tips in the story above it.
    if (text.length > 15 && (!best || /note|notat|merknad/i.test(h.text))) best = text;
  });
  if (best) return best;
  // 4: a small label with a list straight after it.
  for (const m of page.matchAll(/<(span|div|p|strong|b)\b[^>]*>([^<]{3,50})<\/\1>(?:\s|<\/(?:span|div|p|strong|b)>)*(?=<[uo]l\b)/gi)) {
    if (!isNotes(clean(m[2]))) continue;
    const text = toLines(inside(page, m.index! + m[0].length), clean);
    if (text.length > 15) return text;
  }
  // 5: a longer heading.
  for (let i = 0; i < heads.length; i++) {
    if (!isLongNotes(heads[i].text)) continue;
    const text = under(i);
    if (text.length > 15) return text;
  }
  return '';
}
