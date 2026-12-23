---
name: grocery-receipt
description: "Save what the family really pays for food when a message has a grocery receipt (kvittering): a photo, screenshot or PDF from Kiwi, Rema 1000, Meny, Coop (Extra, Obs, Prix, Mega), Joker, Spar, Bunnpris, Oda and the like, or the receipt typed out. The prices go to the Tyse Fam Cookbook, which uses them to cost recipes. Also for 'what do we pay for mince?', 'which prices do we have?' or 'remove the cream price'. Not for electricity bills, restaurant bills or non-food shopping."
---

# Grocery receipts → Cookbook prices

Mitch sends a receipt from a Norwegian supermarket. Read every line that's food someone could cook
with, save what one pack or one kilo cost, and reply in a few lines. A receipt on its own is the
instruction to save it, so don't ask for confirmation.

The family Cookbook (https://tysemitchbin.github.io/tysefam/tools/cookbook/) works out what each
recipe costs. For every ingredient it uses the newest receipt price you saved, and falls back to
its own typical prices for the rest. In the cost box, prices from receipts show 🧾 with the store
and date.

## Where it goes

Use the Supabase connector (`execute_sql`), project id `bhjyybdztvmpyzynkvje`, table
`public.family_items` with `tool = 'cookbook'`, `collection = 'prices'`. Only touch rows with
those two values: the same table holds every other tool's data, including the recipes.

If the Supabase connector isn't available or the save fails, say the prices were NOT saved.

## One row per thing bought (all inside `data`)

Save what's on the receipt for ONE item. The website does the maths (kr per kilo and so on).

| key | what | example |
|---|---|---|
| `name` | the thing, short, in Norwegian as on the shelf, no brand | `Kjøttdeig 14%` |
| `words` | 2–5 words a recipe would use for it, most specific first (see below) | `["kjøttdeig", "mince", "ground beef"]` |
| `kr` | what ONE item cost, after any discount on that line | `54.9` |
| `qty` | how much ONE item holds | `400` |
| `unit` | `g`, `kg`, `ml`, `dl`, `l` or `pcs` (pieces) | `g` |
| `store` | the chain: `Kiwi`, `Rema 1000`, `Meny`, `Coop Extra`, `Oda`… | `Kiwi` |
| `date` | the receipt's date, `YYYY-MM-DD` | `2026-12-14` |
| `line` | the receipt line as printed | `KJØTTDEIG 14% 400G 54,90` |
| `guessed` | `true` if the size wasn't on the receipt and you filled it in | `false` |
| `ts` | milliseconds since 1970 | now |
| `by` | who sent it | `Mitch` |

The row's `id` is a short name for the thing, without brand: lower case, æ→ae, ø→o, å→a,
anything else that isn't a letter or digit → `-` (`kjottdeig-14`, `lettmelk`, `egg-12`, `rodlok`).
The database adds the shop to the end of the id by itself (`egg-12--kiwi`, `egg-12--rema-1000`),
so every shop keeps its own price and the Cookbook's 🏷️ Prices tab can show which shop is
cheapest. Buying the same thing at the same shop again updates that shop's price. You can send
the id with or without the shop: both end up the same.

### Reading Norwegian receipts

- `KJØTTDEIG 14% 400G   54,90` → kr 54.9, qty 400, unit g.
- `2 X 12,90   25,80` under a line: two of them, so kr is the price of ONE (12.9).
- Weighed things: `BANANER 0,734 kg x 24,90 kr/kg 18,28` → kr 24.9, qty 1, unit kg.
- Pieces: `EGG 12PK FRITTGÅENDE 52,90` → kr 52.9, qty 12, unit pcs. `SITRON 5,90` → kr 5.9, qty 1, pcs.
- A discount line right under an item (`RABATT`, `KAMPANJE`, `-10,00`, "3 for 2") belongs to that item:
  take it off, spread over how many were bought. Ignore discounts on the whole receipt (Trumf,
  Coop medlemsbonus, Æ-bonus, coupons): they aren't the shelf price.
- Shortened names are normal: `KYLL.FILET` kyllingfilet, `R.LØK` rødløk, `HV.LØK` hvitløk,
  `S.POTET` søtpotet, `PAPR. RØD` rød paprika, `CR.FRAICHE` crème fraîche, `TOMAT HAKK` hakkede tomater.
- No size on the receipt (`TINE LETTMELK 1,0 L` has one, `Q MELK` doesn't): fill in the size the
  product is normally sold in and set `guessed: true`. If you can't tell, leave it out and say so.
- Skip: `PANT` (bottle deposit), bags (`BÆREPOSE`), non-food (nappies, toilet paper, soap, batteries),
  ready meals, snacks and sweets, soft drinks, card and member numbers, totals and VAT. Keep anything
  someone might write in a recipe's ingredient list (including spices, oil, flour, butter, cheese,
  stock cubes, tinned things, frozen vegetables).
- Never save card numbers, member numbers or anything else about the person: only the fields above.

### The `words`

The Cookbook matches `words` against recipe lines such as `500 g ground beef`, `2 dl fløte` or
`1 rødløk`, in English and Norwegian. The first word it already knows decides which of its own
prices this receipt replaces, so put the most specific word first:

- Kyllingfilet → `["kyllingfilet", "kyllingbryst", "chicken breast"]`
- Kyllinglårfilet → `["kyllinglårfilet", "lårfilet", "chicken thigh"]`
- Kjøttdeig → `["kjøttdeig", "mince", "ground beef"]`
- Laks → `["laksefilet", "laks", "salmon"]`
- Lettmelk / helmelk → `["lettmelk", "melk", "milk"]`
- Matfløte / kremfløte → `["matfløte", "fløte", "cream"]`
- Rømme → `["rømme", "sour cream"]`
- Norvegia → `["norvegia", "gulost", "cheese"]`
- Hakkede tomater → `["hakkede tomater", "chopped tomatoes", "tinned tomatoes"]`
- Rødløk → `["rødløk", "red onion"]`, Løk → `["løk", "onion"]`
- Smør → `["smør", "butter"]`, Egg → `["egg", "eggs"]`

Don't add a word that also fits something different (`"kylling"` alone for chicken breast is fine,
but never `"ost"` for cream cheese, or `"tomat"` for a tin of tomatoes).

## Steps

1. See what's saved already (for "was … now …" in the reply):

```sql
select id, data->>'name' as name, data->>'kr' as kr, data->>'qty' as qty, data->>'unit' as unit,
       data->>'store' as store, data->>'date' as date
from public.family_items
where tool = 'cookbook' and collection = 'prices'
order by id;
```

2. Save every row from the receipt in one go. An older receipt never overwrites a newer price:

```sql
insert into public.family_items (tool, collection, id, data)
values
  ('cookbook', 'prices', 'kjottdeig-14', jsonb_build_object(
     'name', 'Kjøttdeig 14%', 'words', jsonb_build_array('kjøttdeig', 'mince', 'ground beef'),
     'kr', 54.9, 'qty', 400, 'unit', 'g', 'store', 'Kiwi', 'date', '2026-12-14',
     'line', 'KJØTTDEIG 14% 400G 54,90', 'guessed', false,
     'ts', (extract(epoch from now()) * 1000)::bigint, 'by', 'Mitch')),
  ('cookbook', 'prices', 'egg-12', jsonb_build_object(
     'name', 'Egg 12 pk', 'words', jsonb_build_array('egg', 'eggs'),
     'kr', 52.9, 'qty', 12, 'unit', 'pcs', 'store', 'Kiwi', 'date', '2026-12-14',
     'line', 'EGG 12PK FRITTGÅENDE 52,90', 'guessed', false,
     'ts', (extract(epoch from now()) * 1000)::bigint, 'by', 'Mitch'))
on conflict (tool, collection, id) do update
  set data = excluded.data, updated_at = now()
  where coalesce(public.family_items.data->>'date', '') <= coalesce(excluded.data->>'date', '')
returning id;
```

Put text in SQL as single-quoted strings with any `'` doubled. Numbers use a dot (`54.9`, not `54,90`).

3. Reply briefly:
   - One line: how many prices were saved, from which store and date.
   - Only the changes worth knowing, per kilo, litre or piece: `Kjøttdeig 137 kr/kg (was 150)`.
   - What you skipped as not food in one short line, and anything you couldn't read or had to guess
     the size of.
   - The link `https://tysemitchbin.github.io/tysefam/tools/cookbook/`.

## Other questions

- **"What do we pay for X?"** or **"Where is X cheapest?"**: look it up with step 1 and give the price
  per pack and per kilo or litre for each shop, with dates, cheapest first. The 🏷️ Prices tab
  (https://tysemitchbin.github.io/tysefam/tools/cookbook/#prices=shops) shows the same.
- **"Remove the X price"** (a wrong reading): delete only that row (its full id from step 1, with
  the shop at the end), filtering on all three keys:

```sql
delete from public.family_items
where tool = 'cookbook' and collection = 'prices' and id = '<id>'
returning id;
```

- **A price was read wrong**: update that row with the right numbers (same insert as step 2, which
  replaces it as long as the date isn't older).
