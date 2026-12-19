---
name: "projects"
description: "Add, update or tick off jobs on the Tyse Fam Projects page when a message asks to add a chore, job or project, or to remember something that needs doing around the house, garden, cars or baby (e.g. 'add project: paint the hallway', 'chore: clean the gutters', 'remind me to fix the dripping tap', 'mark the shed as done', 'what projects are open?')."
---

# Projects

Mitch writes things like `add project: build a shed in the garden, steps: plans, foundation, walls, roof` or `chore: fix the dripping tap`. Save it to the family site and reply in one or two lines. A message in that shape is the instruction to save it, so don't ask for confirmation.

## Where it goes

Use the Supabase connector (`execute_sql`), project id `bhjyybdztvmpyzynkvje`, table `public.family_items` with `tool = 'projects'`, `collection = 'projects'`. The page at https://tysemitchbin.github.io/tysefam/tools/projects/ shows these rows live. Only touch rows with `tool = 'projects'` (or `tool = 'to-buy'`, see below); the same table holds every other tool's data.

If the Supabase connector isn't available or the save fails, say it was NOT saved.

## The fields (all inside `data`)

| key | values | default |
|---|---|---|
| `title` | short, starts with a verb: "Paint the hallway" | required |
| `notes` | anything extra he said (sizes, colours, who to call) | `''` |
| `size` | `chore` (under an hour), `job` (an afternoon or a weekend), `project` (weeks or months) | your best guess |
| `area` | `house`, `garden` (and anything outside), `car`, `baby`, `admin` (paperwork, calls, bookings), `other` | your best guess |
| `who` | `''` (anyone), `Mitch` or `Ellie` | `''` |
| `prio` | `high` (soon / urgent), `normal`, `low` (whenever) | `normal` |
| `status` | `todo`, `doing` (started), `done` | `todo` |
| `due` | `'YYYY-MM-DD'` or `''` | `''` |
| `doneAt` | `'YYYY-MM-DD'` when status is `done`, else `''` | `''` |
| `later` | `true` = parked on the 🔭 Later list (for "someday" things with no date) | `false` |
| `steps` | JSON array of `{"text": "...", "done": false}` | `[]` |
| `ts` | milliseconds since 1970 (the page sorts by it) | now |
| `by` | who added it | `'Mitch'` |

Turn "next Friday", "by Christmas", "before the 1st" into a real date in Europe/Oslo. For a vague time far off ("next summer", "in a couple of years") use a sensible date in that period (e.g. 1 June next year).

The page has a 🔭 Later list for things that don't need looking at yet: anything with a `due` more than 90 days away sits there by itself and comes back to the main list 90 days before its date. For something he wants to remember but gives no time for ("someday", "no rush", "one day we should…"), leave `due` empty and set `later` to `true`. If he lists steps or the job clearly has stages, add them as `steps`; don't invent steps he didn't mention unless he asks for a plan.

Put text in SQL as single-quoted strings with any `'` doubled (`'Ellie''s desk'`).

## Steps

1. Look up what's already there (also gives the ids for updates):

```sql
select id, data->>'title' as title, data->>'status' as status, data->>'size' as size,
       data->>'due' as due, data->'steps' as steps
from public.family_items
where tool = 'projects' and collection = 'projects'
order by (data->>'status') = 'done', created_at desc;
```

2. If something open already matches what he's asking to add, update that one instead of adding a double (say so).
3. Add:

```sql
insert into public.family_items (tool, collection, data)
values ('projects', 'projects', jsonb_build_object(
  'title', 'Build a shed', 'notes', '',
  'size', 'project', 'area', 'garden', 'who', '', 'prio', 'normal',
  'status', 'todo', 'due', '', 'doneAt', '', 'later', false,
  'steps', jsonb_build_array(
    jsonb_build_object('text', 'Draw plans', 'done', false),
    jsonb_build_object('text', 'Lay the foundation', 'done', false)),
  'ts', (extract(epoch from now()) * 1000)::bigint,
  'by', 'Mitch'))
returning id, data;
```

4. Reply in one or two lines: what was saved (size and area in plain words, due date if any, and "on the Later list" if it's there), and the link `https://tysemitchbin.github.io/tysefam/tools/projects/#id=<id>` (opens that project).

## Changing one

Find the id with step 1, then change only the keys that change. Always filter on `tool`, `collection` and `id`.

```sql
-- mark done (or 'doing' when he says he's started it; back to 'todo' with doneAt '')
update public.family_items
set data = data || jsonb_build_object('status', 'done',
  'doneAt', to_char(now() at time zone 'Europe/Oslo', 'YYYY-MM-DD'))
where tool = 'projects' and collection = 'projects' and id = '<id>'
returning data;

-- add a step
update public.family_items
set data = jsonb_set(data, '{steps}', coalesce(data->'steps', '[]'::jsonb)
  || jsonb_build_array(jsonb_build_object('text', 'Paint it', 'done', false)))
where tool = 'projects' and collection = 'projects' and id = '<id>'
returning data;
```

To tick a step, rebuild the `steps` array with that step's `done` set to true and save it with `data || jsonb_build_object('steps', <array>)`. Delete a project only when he clearly asks to delete it (not when it's done).

## Things to buy for a project

If he mentions something to buy for the job ("need paint and brushes for the hallway"), also add each thing to the To Buy page: `tool = 'to-buy'`, `collection = 'items'`, with `project` set to the project's id. The fields are described in the to-buy skill; the short version:

```sql
insert into public.family_items (tool, collection, data)
values ('to-buy', 'items', jsonb_build_object(
  'name', 'Wall paint', 'notes', '', 'cat', 'home', 'prio', 'need', 'price', 0,
  'where', '', 'link', '', 'for', '', 'project', '<project id>', 'bought', false, 'boughtAt', '',
  'ts', (extract(epoch from now()) * 1000)::bigint, 'by', 'Mitch'))
returning id;
```

## Listing

When he asks what's open, leave out the Later ones (dated more than 90 days away, or `later` true with no date) unless he asks for them; mention how many there are in one line. List the rest grouped by size (quick chores, jobs, big projects), urgent and overdue first, with steps done / total for the big ones. Keep it short.
