---
name: "to-buy"
description: "Add things to the Tyse Fam To Buy list when a message says something should be bought one day, so it isn't forgotten (e.g. 'to buy: ski crampons', 'add a stroller to the buy list', 'we need paint for the hallway, about 500 kr', 'bought the crampons', 'what's on the buy list?'). Not for the weekly food shop or recipe ingredients."
---

# To Buy

Mitch writes things like `to buy: ski crampons, about 900 kr` or `add stroller to the buy list, need it before March`. Save it to the family site and reply in one line. A message in that shape is the instruction to save it, so don't ask for confirmation.

## Where it goes

Use the Supabase connector (`execute_sql`), project id `bhjyybdztvmpyzynkvje`, table `public.family_items` with `tool = 'to-buy'`, `collection = 'items'`. The page at https://tysemitchbin.github.io/tysefam/tools/to-buy/ shows these rows live. Only touch rows with `tool = 'to-buy'` (and read `tool = 'projects'` to link a project); the same table holds every other tool's data.

If the Supabase connector isn't available or the save fails, say it was NOT saved.

## The fields (all inside `data`)

| key | values | default |
|---|---|---|
| `name` | the thing, short: "Ski crampons" | required |
| `notes` | size, model, colour, anything else he said | `''` |
| `cat` | `home` (DIY, furniture, paint, tools), `outdoor` (ski, hiking, bike, sport), `baby`, `clothes`, `kitchen`, `car`, `tech`, `gift`, `other` | your best guess |
| `prio` | `need` (need it soon), `want` (would like), `someday` | `want` |
| `price` | rough price in kr as a number, `0` if not known | `0` |
| `where` | shop or website, if he says | `''` |
| `link` | a full `https://` address, if he gives one | `''` |
| `for` | `''` (everyone / the house), `Mitch`, `Ellie` or `baby` | `''` |
| `project` | id of a project on the Projects page, if it's for one | `''` |
| `parts` | only for a SET of things (see below): a list of `{id, name, price, link, bought, boughtAt}` | leave it out |
| `bought` | `false`, or `true` once bought | `false` |
| `boughtAt` | `'YYYY-MM-DD'` once bought, else `''` | `''` |
| `ts` | milliseconds since 1970 (the page sorts by it) | now |
| `by` | who added it | `'Mitch'` |

Several things in one message = one row each. Don't look up or guess prices he didn't give unless he asks.

Put text in SQL as single-quoted strings with any `'` doubled.

## Steps

1. Look up what's already there (also gives the ids for updates):

```sql
select id, data->>'name' as name, data->>'cat' as cat, data->>'prio' as prio,
       data->>'price' as price, (data->>'bought')::boolean as bought
from public.family_items
where tool = 'to-buy' and collection = 'items'
order by (data->>'bought')::boolean, created_at desc;
```

2. If the same thing is already on the list and not bought, update it instead of adding a double (say so).
3. If it's for a project he names ("paint for the hallway job"), find the project's id:

```sql
select id, data->>'title' as title from public.family_items
where tool = 'projects' and collection = 'projects' and data->>'status' <> 'done';
```

4. Add:

```sql
insert into public.family_items (tool, collection, data)
values ('to-buy', 'items', jsonb_build_object(
  'name', 'Ski crampons', 'notes', '', 'cat', 'outdoor', 'prio', 'want', 'price', 900,
  'where', '', 'link', '', 'for', 'Mitch', 'project', '', 'bought', false, 'boughtAt', '',
  'ts', (extract(epoch from now()) * 1000)::bigint,
  'by', 'Mitch'))
returning id, data;
```

5. Reply in one line: what was added (kind, how soon, price if given) and the link `https://tysemitchbin.github.io/tysefam/tools/to-buy/#id=<id>`.

## Bought, changed or removed

Find the id with step 1, then change only what changes. Always filter on `tool`, `collection` and `id`.

```sql
update public.family_items
set data = data || jsonb_build_object('bought', true,
  'boughtAt', to_char(now() at time zone 'Europe/Oslo', 'YYYY-MM-DD'))
where tool = 'to-buy' and collection = 'items' and id = '<id>'
returning data;
```

If he says what it cost when he bought it, save that in `price` too. Delete a row only when he clearly asks to remove it (not when it's bought).

## Listing

When he asks what's on the list, give the ones not bought, grouped by how soon (need soon, would like, someday), with prices where known and a rough total.

## Sets of things

One row can be a set made of several things, like "Home gym stuff" with a bench, kettlebells and mats.
The things live in `parts`, each `{id, name, price, link, bought, boughtAt}`: `id` is any short random text,
`price` is kr (`0` if not known). The page shows the set's price as its things added up, ticks each thing
on its own, and counts the set as bought once every thing in it is.

When he says "add X to the home gym stuff" (or names a set that exists), add a thing to that row instead of
a new row. If he asks for a new set ("start a list for home gym stuff: bench, kettlebell 650 kr, mats"),
insert one row with the things in `parts` and `price` 0.

Add a thing to a set:

```sql
update public.family_items
set data = jsonb_set(data, '{parts}', coalesce(data->'parts', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
  'id', substr(md5(random()::text), 1, 7), 'name', 'Kettlebell 16 kg', 'price', 650,
  'link', 'https://…', 'bought', false, 'boughtAt', '')))
where tool = 'to-buy' and collection = 'items' and id = '<id>'
returning data;
```

Tick one thing as bought (find its `id` in `data->'parts'` first). If that was the last one not bought,
also set the row's own `bought` to `true` and `boughtAt` to today, as in "Bought, changed or removed".

```sql
update public.family_items
set data = jsonb_set(data, '{parts}', (
  select jsonb_agg(case when p->>'id' = '<part id>'
    then p || jsonb_build_object('bought', true, 'boughtAt', to_char(now() at time zone 'Europe/Oslo', 'YYYY-MM-DD'))
    else p end order by n)
  from jsonb_array_elements(data->'parts') with ordinality as t(p, n)))
where tool = 'to-buy' and collection = 'items' and id = '<id>'
returning data;
```

When listing, show a set as one line with how many of its things are bought and what's left to pay.
