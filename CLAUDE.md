# Tyse Fam: notes for Claude

Family website: a hub page plus one folder per tool. Static files only, with no build step,
bundler or npm. The owner isn't a programmer: never ask them to run terminal commands, and keep
code readable and commented for a non-expert.

## Layout
- `site.js`: `window.SITE`: site name, `people`, `supabase {url,key}`, `groups` (Food, House & family, Me, Learn,
  Play) and the `tools` registry (each with a `group`). The home page's "All" panel and the ☰ menu list `tools`
  under those groups.
- `shared/family.js`: `window.Family`: `store(toolId)`, `me()`, `forMe(tool)`, `entries()`, `esc()`, `url()`, `signOut()`,
  `client()`, `peek()` (client only if already signed in, never shows the sign-in card),
  `call(fn, route, body)` (call an edge function as the signed-in person) and
  `archived()/archivedNow()/setArchived(ids)` (tools each person has archived: hidden from their home
  page and ☰ menu, brought back from the "Archived tools" box on the home page; saved in `family_items`
  tool `home`, collection `archived`, id = their name, with a copy in localStorage).
  It injects the menu bar on pages with `<body data-tool="…">`, shows the sign-in card when Supabase is
  configured, and adds the tab icon + app manifest links to every page that loads it.
- `icons/` + `manifest.webmanifest`: the "Tyse" logo (letters are paths, no font needed) and the
  installable-app (PWA) details. No service worker, on purpose: nothing gets stuck in a cache.
- `shared/family.css`: design tokens (`--meadow`, `--forest`, `--cream`…) and components
  (`.wrap .card .addrow .btn .list .item .check .del .who-pill .empty .badge`).
- `tools/<id>/index.html`: each tool is self-contained. Start from `tools/new-tool-template/`.
- `supabase/setup.sql`: idempotent schema: the guest list `allowed_emails(email, display_name)`
  (sign-ups are blocked for emails not on it), `family_items(tool, collection, data jsonb)` with RLS
  via `public.is_family()`, `family_whoami()` for the display name, plus realtime.
- `tools/wanderlings/`: the walking game. It has its own Supabase code (`backend.js`) and tables
  (`game_state`, `garden_shares`, `rwgps_*`) and the `rwgps` edge function in
  `supabase/functions/rwgps/`. It shares the sign-in session with the rest of the site (same
  project, same origin).
- `index.html` (home, "the fridge door"): header with hills, a few Wanderlings creatures (`SPECIES`/`creatureSVG`
  from `tools/wanderlings/creatures.js`) and two shared sticky notes (`family_items` tool `home`, collection `notes`,
  ids `note1`/`note2` `{text, by, ts}`, live, copy in localStorage). Then heads-up chips (late jobs, EU-kontroll
  within 30 days, today's/tomorrow's events, and from 15:00 what Tor still needs today) and tiles, each reading its
  tool's own data and linking into it: **Tor today** first, full width (Baby Tor: today's meals for the food stage with a
  one-tap "✓ Eaten" for a planned meal or a "Log" link to `tools/baby-tor/#food/log=<slot>`, the daily boxes, fish/allergen
  nudges, today's three exercises + game to tick, and the last 7 days; it loads `tools/baby-tor/common.js`, `food-data.js`
  and `moves-data.js` and uses the same `BabyKit` rules as the page) · Meal plan (cookbook `plan`, next 7 days) · Today (Garmin, via the `health_today()` RPC in `supabase/health.sql`,
  only for people who can see Health) · Groceries (the Cookbook's shopping list for the next 7 days, built with
  `tools/cookbook/*.js` exactly like `#shop`; tick and add right on the tile, same `shop`/`shopExtra` ids) · Jobs
  (projects late / due within 14 days / doing / high priority; tick = done) · Electricity (`energy` function
  `homes`, tenant houses left out, summary cached 20 min in localStorage `home_energy`) · Cars (reminders only:
  EU-kontroll ≤ 60 days, no service for a year, tires 6+ years old or the wrong season) · Coming up (calendar).
  Tiles only load when someone is already signed in (`Family.peek()`); otherwise one "Sign in" card. A tile
  hides when its tool is archived. Navigation: a dock along the bottom (Home, up to 4 pinned pages, "All"); pins
  per person in `family_items` tool `home`, collection `dock`, id = name, `{tools: [...]}`, copy in localStorage
  `family_dock`. "All" opens a panel with every page under its group, a search box ("/" opens it), "✏️ Arrange"
  to pin 📌 or archive 📦, and the archived pages at the bottom (`#archived` / `#all` open it).
- `tools/calendar/`: view-only shared Google Calendar. The `calendar` edge function
  (`supabase/functions/calendar/`, verify_jwt ON, checks the guest list) reads each calendar's secret
  iCal link from `calendar_feeds` (`supabase/calendar.sql`; RLS on, no policies) and expands repeats
  with ical.js in `calendar/ics.ts`. The links must never reach the browser.
- `tools/norskprove/`: study tool for HK-dir's Norskprøven at B1–B2 (same pattern as `teoriprove`).
  `data.js` = grammar notes/questions, word cards, phrases; `oppgaver.js` = reading texts, listening
  clips, writing and speaking tasks (all written for the tool). Listening uses the browser's own
  speech synthesis (needs a Norwegian voice on the device). Progress per person in collection
  `progress`; written texts + feedback shared in collection `texts`. Recordings never leave the browser.
- `tools/health/`: Mitch's Garmin recovery/training dashboard (`only: ['Mitch']` in `site.js`, so
  it's hidden from others' home page and menu). NOT family-shared: data is in `health_data`
  (`supabase/health.sql`), one row per person, RLS = `owner = family_whoami()`. It's uploaded by
  the sync script on Mitch's PC (`D:\Documents\Claude projects\garmin-ai\sync_garmin.py`) via the
  `health_upload(upload_key, payload)` RPC; only a hash of the key is stored. The home page's Today tile reads
  just the last few days with `health_today(days)` (security invoker, so the same own-row rule applies). The page drops the
  data into `dashboard-template.html` (a copy of garmin-ai's `dashboard_template.html`, no data in
  it) and shows it in a frame. Never commit health data to this public repo.
- `tools/baseball/`: Mitch's career baseball stats (college, London Mets, Bergen Wet Sox incl. NM i
  Baseball). View-only: the numbers are in `data.js` (one line per season; add new seasons there),
  the page works out AVG/OBP/ERA etc., totals and Chart.js charts. Brought over from
  `D:\Documents\Claude projects\Baseball Stat` (its SQLite DB/build scripts are no longer needed).
- `tools/baby-tor/`: "Baby Tor", one page with two big tabs (address ends `#food` or `#movement`).
  `index.html` is the shell + CSS; `common.js` (`window.BabyKit`) has the date/age helpers and the shared rules
  (`foodStage`, `foodSlots`, `movesStage`, `todaysPlay`) that both tabs and the home page's Tor tile use, so they always
  agree on today's meals and exercises. `#food/log=dinner` opens the Food tab's "Log a meal" box for that meal.
  **Movement** (what used to be `tools/baby-moves/`, now a redirect stub): floor play and motor milestones,
  5–18 months, from Mitch's doc "Baby Acrobatics". `moves.js` (`MovesApp.start`) is the app; `moves-data.js` =
  the guide's words (stages, exercises, clinics, safety, equipment, tracker, red flags); tracker keys in it are
  what ticks are saved under, so don't rename them. `moves-illus.js` = simple SVG diagrams (one per exercise
  `s1-0`…, game `g-0`…, crawl pattern `c-0`…). Data still in `family_items` tool `baby-moves`: `baby` (name,
  birthday, due date, stage; the Food tab reads it too), `skills`, `log` per day, `setup`.
  **Food**: starting solids, from Mitch's doc "What Foods to Introduce, and When (6–24 months)" (Norwegian advice
  first: Helsedirektoratet, Mattilsynet). `food.js` (`FoodApp.start`) is the app: Today (meals planned vs eaten,
  daily boxes for iron / iron+vitamin C / veg / vitamin D / water, fish and allergen nudges), Plan (week planner
  with a "fill empty meals" suggester and shopping list), Foods (tiles, tries, how it went), Allergens (the nine
  Norway says to include in year one), Learn. `food-data.js` = the food list (ids are what meals/plans are saved
  under, so don't rename them), allergens, stages and guide text. Data in `family_items` tool `baby-food`:
  `meals`, `plan` (per day), `daily`, `allergy`, `custom` foods, `settings`.
- `tools/trx/`: TRX (suspension strap) exercise database, workouts and a workout timer.
  `data.js` = exercises (strap length, position, steps, cues, easier/harder) + ready-made workouts;
  exercise ids are used by saved workouts and the diagrams, so don't rename them. `illus.js` = start → finish
  diagrams drawn from joint angles: side view for most, a front/above view (`v: 'front'`/`'top'`) for
  sideways and twisting moves (how a pose is written is explained in the file).
  Shared in `family_items` (tool `trx`: `workouts` the family built, `log` of finished workouts). The
  timer beeps, can speak (browser speech), and keeps the screen awake; the draft being built is per device.
- `tools/cookbook/`: the family recipe collection, drawn as ONE big open cookbook (`showShelf`): top sticky-tabs =
  how it's sorted (`F.shelf`), side tabs = the sections to drill into (they change as you go deeper:
  `bookPage()` splits by the top tab, then `BOOK_ORDER`), ribbons = favourites / made lately / high protein /
  high fibre, and the page is a contents list (name …… time). Pages by `#`: contents, `#b=meal:dinner/protein:chicken`
  a page further in (steps joined by `/`, each one `bookContents()` understands), `#r=id` a recipe (on a computer
  a page of the book with the last page's side tabs; full screen on phones), `#cal=YYYY-MM` the meal log calendar.
  On phones the sort tabs are plain buttons above the book (CSS only, max-width 700px).
  Paste a link or a whole recipe. Links go to the `recipes` edge function (`supabase/functions/recipes/`,
  verify_jwt ON, checks the guest list): it tries the site, then the r.jina.ai reader, then the Wayback
  Machine (many sites block cloud servers), reads schema.org Recipe JSON-LD, or sends back the page text.
  `guess.js` (`window.Cook`) reads pasted text and guesses meal, main protein, cuisine, time, difficulty,
  cost and labels by keyword spotting (English + Norwegian); the edit box shows the guesses before saving.
  The site's own notes and tips aren't in the JSON-LD, so `recipes/notes.ts` reads them off the page (WP Recipe Maker,
  Tasty Recipes, else a "Notes"/"Tips" heading); saved as `recipeNotes` ("Recipe notes"), apart from the family's own
  `notes` ("Our notes"). A saved recipe with a link and no `recipeNotes` has a "Get notes from the site" button.
  `search.js` (`Cook.searchRecipes(entries, query)`) is the one search for the big box, the log box and the plan box:
  plurals, accents and typos forgiven, best match first (title, then kind of dish, ingredients, notes).
  Logged cook times (`cooked[].min`) are changed with `timeBtn`/`editTime` wherever a logged cook is listed.
  Category ids in `Cook.CATS` are what's saved, so don't rename them. Parts of a dish (the meat, the
  sauce, the rice) are heading lines ending in ":" inside `ingredients`/`steps`; `Cook.parts()` pairs them
  up, the recipe page has a button per part and the edit box a box per part (steps keep cooking order);
  when only the ingredients have parts, `guessStepParts` assigns each step by the ingredients it mentions
  (a part already made earlier and mentioned again is being used, so the step goes to the part not started yet;
  shown on the page, never saved; the edit box uses `parts(r, {noGuess: true})`). A method that arrives as one
  long paragraph is cut into sentence-steps (`splitBlob` in `guess.js`), and website chatter is dropped;
  the edge function reads ingredient groups from WP Recipe Maker / Tasty Recipes pages. `prices.js`
  (`Cook.price`) costs a dish in kr from typical Norwegian prices: fresh things that don't keep count as whole
  packs (`buy` in the table, lines for the same thing added up first), cupboard things only what's used; a count
  with a weight in brackets ("1 turkey (6 kg)") uses the weight; no amount on a meat/fish/side = a normal
  portion per serving (`serve`); "X (optional)" with no amount isn't counted. Its `amountOf` is shared with
  nutrition.js. The Cost group is the kr band (under 100, 100–200 … over 500), or `priceNok` if someone typed
  the real cost. **Update its PRICES table now and then.** Real prices from grocery receipts win over that table:
  the claude.ai skill `tools/cookbook/claude-skill/grocery-receipt/SKILL.md` reads receipt photos and upserts rows into
  collection `prices` (id = short slug of the thing + `--` + shop slug, `{name, words, kr, qty, unit: g|kg|ml|dl|l|pcs,
  store, date, line, guessed}`; keep those names). One row per food PER SHOP: the trigger in
  `supabase/cookbook-prices.sql` appends the shop to any new id, so receipt skills that send a bare slug still work.
  `Cook.setReceiptPrices()` hooks each row onto the table row its first known word lands
  on and scales that row's prices; the newest receipt wins; the cost box marks them 🧾.
  The 🏷️ Prices tab's "Cheapest shop" page (`#prices=shops`, `shops.js`: `Cook.shopCompare`) groups rows by their first word, compares shops per
  kg/l/piece and shows which shop wins per aisle; prices can be typed in there too (`typed: true`). The shopping list
  shows "cheapest at …" when two shops are compared and one is 5%+ cheaper (`Cook.cheapestFor`).
  Shopping ticks (`shop`) remember the planned dinners they were bought for (`plans`); `Cook.tickCovers` /
  `Cook.tidyShop` in `shopping.js` make a thing come back when a newer dinner needs it, drop ticks once their
  dinners are past, and drop ticked `shopExtra` 12 h after `checkedTs`. Both the Cookbook and the home tile use them.
  `timing.js` (`Cook.estimate`) works
  out a realistic time from the ingredients and steps (knife work, batches, water boiling, oven heating,
  caramelising…); the page shows the family's own logged times first, else that estimate × a "kitchen
  speed" learned from logged cooks vs estimates; the recipe's own times are only shown for comparison.
  `nutrition.js` (`Cook.nutrition`) estimates protein and fibre per serving (the family's priorities; goals per
  dinner in collection `settings`, id `targets`) and calories (kcal, shown but not a goal; `kcal` on a recipe
  if someone typed the real number) and holds presets for quick/takeaway dinners (`Cook.QUICK/OUT`).
  Shared in `family_items` (tool `cookbook`, collection `recipes`: also `favs` per person and
  `cooked: [{by, date, ts, min}]`, which feeds the calendar, the stats and the time learning; collection
  `meals`: every other meal, `{kind: leftovers|quick|out, date, recipeId?, name, protein, fiber, kr}`).
  Breakfast and lunch are logged too: `slot: 'breakfast'|'lunch'` (no slot = dinner) and `who` (the one person
  who ate it; none = everyone) on `meals` items and on `cooked` entries. `allMeals()` has every meal (the `#cal`
  log, with All/Breakfast/Lunch/Dinner chips); `allDinners()` is dinners only (insights, goals, nudge, plan).
  The 🍽️ Log a meal box starts on the meal it's time for and suggests leftovers first for breakfast/lunch;
  presets are `Cook.BREAKFAST/LUNCH/OUT_DAY` in `nutrition.js`. `#ins` adds a Breakfast & lunch card.
  Planning: `#plan` (week Mon–Sun) stores dinners in collection `plan` `{date, kind: recipe|leftovers|quick|out,
  recipeId?, name?}`; ✨ fill picks by protein/fibre goals, variety and leftovers rate. `#shop` builds the shopping
  list from the plan with `shopping.js` (`Cook.shoppingList`: amounts combined, grouped by aisle, cupboard items
  folded); ticks in collection `shop` (id = item key), own items in `shopExtra`. The log box suggests planned dinners first.
  `#prices` (📈 Price changes, the other page of the 🏷️ Prices tab; `price-report.js`, `PriceReport.show`) reports how grocery prices move: the same thing in the same shop,
  per kg/l/piece, for a period or a month (`#prices=2026-12`, one per month by itself), plus saved copies in collection
  `price-reports` (`#prices=s-<id>`, frozen). It reads tool `receipts`, collection `price-history`, which a database trigger
  fills in whenever a price is saved (`supabase/price-history.sql`). The history is NOT under tool `cookbook` on purpose:
  `Family.store()` loads at most 1000 rows per tool. Price ids end in the shop (`smor--rema-1000`; the database adds it).
  Shelf arrangement, search, ticks and the cooking timer are per device.
  `tools/cookbook/claude-skill/cookbook-recipes/SKILL.md` is a claude.ai skill that makes Claude write
  recipes in the layout `parseText` reads best; update it if the paste format changes.
- `tools/cars/`: one page for the family's cars (Brus = 2005 Grand Voyager, Snøskred = 2014 Outlander PHEV;
  the list is `CARS` at the top of the script). Chips pick the car, tabs pick Overview / Service / Tires / Fuel
  (address `#Brus/service`). Data in `family_items` tool `cars`: `cars` (id = car name: plate, vin, euDue,
  `specs` as "Label: value" lines, notes), `service` `{car, date, km, what, who, nok?, notes}`, `tires`
  `{car, name, size, brand, type, year (DOT), onCar, notes}`. Fuel tanks are in tool `fuel`, collection `fills`
  `{car, km, liters, nok?, date ('' = unknown), ts, by}`: Mitch's claude.ai skill `fuel-log` inserts rows straight
  into that table, so keep those names. L/100 km, MPG, tire age and insights are worked out on the page.
  `tools/fuel/` is only a redirect to the Fuel tab. Visible to everyone (Mitch and Ellie).
- Projects and To Buy show their cards in balanced columns (`showCards()`: each card goes into the shortest
  column, so a long list never leaves gaps under short ones), not a CSS grid.
- `tools/projects/`: chores, jobs and big long-term projects. `family_items` tool `projects`, collection `projects`
  `{title, notes, size: chore|job|project, area: house|garden|car|baby|admin|other, who ('' = anyone), prio: high|normal|low,
  status: todo|doing|done, due, doneAt, later, steps: [{text, done}]}`; every field but `title` may be missing (the page fills in
  defaults). Views: Now (by size or by date), 🔭 Later (due more than `LATER_DAYS` = 90 days away, or `later: true` with no
  date; dated ones come back by themselves), Done. `#id=<id>` opens one. The claude.ai skill `tools/projects/claude-skill/projects/SKILL.md` inserts rows straight
  into that table from chat, so keep those names (update the skill if they change).
- `tools/to-buy/`: things to buy one day so they aren't forgotten (not food). Tool `to-buy`, collection `items`
  `{name, notes, cat: home|outdoor|baby|clothes|kitchen|car|tech|gift|other, prio: need|want|someday, price (kr, 0 = unknown),
  where, link, for ('' / a person / 'baby'), project (a Projects id), bought, boughtAt, parts?}`. `parts` makes it a SET of
  things ("Home gym stuff"): `[{id, name, price, link, bought, boughtAt}]`; the set's price is its things added up (its own
  `price` when none has one), each thing is ticked on its own (inline, or in the edit box), and ticking the last one
  ticks the set. The add boxes read a price on the end and a pasted link. `#id=<id>` opens one,
  `#project=<id>` shows a project's things; the Projects edit box lists and adds them too. Skill:
  `tools/to-buy/claude-skill/to-buy/SKILL.md`, same rules as above.
- `tools/finances/`: Mitch's YNAB budget in depth (`only: ['Mitch']`). NOT family-shared: the `ynab` edge function
  (`supabase/functions/ynab/`, verify_jwt ON, checks the guest list) reads YNAB live with the asking person's own token from
  `ynab_connections` (`supabase/finances.sql`; RLS on, no policies). The token never reaches the browser, the function only
  does GETs to YNAB, and no transactions are saved in Supabase. Never commit real finance data to this public repo.
  `calc.js` (`window.Fin`) = all the arithmetic (each line's `kind` decides where it counts, explained at the top: loan
  payments are spending, moves to savings aren't, transfers and card payments are ignored); `app.js` = the tabs (`TABS`, address
  `#overview`, `#spending`…), with `table()` (sortable, CSV, rows open the Transactions tab) and `chart()`, each with Chart / Table buttons; `matters.js` = the first tab, What matters
  (ordinary month, cash that's truly theirs, moves ranked by worth per year, whether a chosen move worked, warnings only for big shifts): each
  category's role (normal/once/promised/others) is guessed by general rules and corrected on the page, and roles and moves are in localStorage
  per device, so never put this budget's own names or numbers in the code; `toolkit.js` = the Toolkit tab, own versions of
  the nine reports of the Toolkit for YNAB extension; `demo.js` = made-up
  data for `finances/?demo`, which needs no sign-in. Mitch verifies the data in YNAB, so the page assumes it's correct: no
  data-quality checks or warnings. The account picker (`Fin.without`) leaves accounts out of every tab; the ones switched off are
  kept in localStorage per device, never in `family_items` (that's shared). The category picker (`Fin.withoutCategories`) does the same
  for the spending views only; totals, Cash flow, Net worth and Looking ahead (`WHOLE` in app.js) always count every category. YNAB calls budgets "plans" in its API; amounts come in thousandths.
- `tools/floor-plan/`: the house drawn to scale (cm, x from the left, y from the top) with furniture to drag, turn and
  resize. **The drawing is never in the repo** (public code): it's in `family_items` tool `floor-plan`, collection `plans`,
  one row per floor: `{name, order, note, outer (outer wall cm), view [x,y,w,h], start [x,y] (where new things land),
  hulls (outer shape), rooms {name,x,y,w,h, lx?,ly? label spot}, doors {name,x,y,w,h, swing 0-3 or 4 = no leaf, open?},
  windows, stairs, outside, dims [x1,y1,x2,y2, 1 = worked out], thick [x,y,cm], fixtures}`. Anything inside a hull that isn't a
  room is wall. Collection `layouts` = `{plan, name, items, swings, saved}` (items' x/y are their middle; `saved` is a
  time, and an older copy arriving late is ignored). `fixtures` are copied into a layout when it's first made.
- `tools/habits/`: habits per person, ticked on the page or on Mitch's iPhone widget (a Claude Home Screen widget; its code is a
  private Claude artifact, not in this repo). Tool `habits`: `habits` `{name, who, goal (times a week on any days, 7 = every day,
  0 = no goal, just track), archived}`,
  `log` (id = `<habit id>--<year>`) `{habit, days: {'YYYY-MM-DD': ms, 0 = time unknown}}`. Ticks go through the `habit_mark` RPC
  (`supabase/habits.sql`), which changes one day only, so page and widget don't overwrite each other. The widget is linked with a
  6-digit code typed on the page (`habit_widgets` keeps only a hash of its secret) and talks to the `habits` edge function
  (verify_jwt OFF: it checks the widget's own secret, and only ever reaches the linked person's habits). Keep the function's
  answers (`linked`, `waiting`, `habits[].id/name/goal/days`) as they are, or the widget breaks.
- `tools/traditions/`: family values, traditions and things to remember for when the kids are older. Tool `traditions`,
  collection `items` `{title, text, kind: value|tradition|later, season: christmas|easter|summer|birthday|week|any (traditions
  only), when (free text), status: idea|ours}`. The family's words live only in the database, never in this public repo.
  Claude also adds rows from chat, so keep those names. `#id=<id>` opens one.
- `tools/packing/`: shared packing checklists in `family_items` (tool `packing`: `lists`, `items`, `trip`).
- `tools/energy/`: Tibber prices + usage per house, plus a Bills list. The page calls the `energy`
  edge function (`supabase/functions/energy/`), which reads Tibber/Elvia tokens from
  `energy_accounts` (`supabase/energy.sql`; RLS on, no policies, so the browser can't read it).
  Grid bills (BKK/Elvia) are worked out in `energy/grid.ts`: **update its price lists when BKK or
  Elvia change prices** (usually 1 Jan / 1 Jul) and the strømstøtte threshold each year.
  Real invoices live in `family_items` (tool `energy`, collection `invoices`). The main source is
  the bank: Enable Banking (`energy/bank.ts`, restricted mode = own accounts only) is read daily
  by a pg_cron job (`energy-bank-sync`, 06:15 UTC) that calls `energy/bank/sync` with the secret in
  `energy_accounts` (provider `cron`). Payments to Tibber/BKK/Elvia fill in or create bills. The
  `energy` function has verify_jwt OFF (bank callback + cron); every other route checks the family
  guest list itself. Houses ticked "Tenant" get a card with a monthly message of what the tenant owes
  (status in collection `tenant`). Older bills came from Gmail and a BKK export (`source` field).
  The old `tibber` edge function is a retired stub (delete it in the Supabase dashboard).

## Hosting
- GitHub Pages serves `main` from the repo root at https://tysemitchbin.github.io/tysefam/ and
  republishes on every push to `main`. The repo is public, so every file in it is public too.
- Local preview: `node dev-server.js` → http://localhost:3000 (`.claude/launch.json` runs it).
- Supabase project ref `bhjyybdztvmpyzynkvje` also holds the Zip Phrasers to Krill leaderboard in its
  own `zip` schema. Leave that schema alone.

## Adding a tool
1. Copy the template folder; set `TOOL_ID` and `data-tool` to the folder name.
2. Register it in `SITE.tools` in `site.js`.
3. Use `Family.store(TOOL_ID)` for data: `watch/add/update/set/remove/get(collection, …)`.
   Items are plain JSON objects; `add` stamps `ts` and `by`. Always `Family.esc()` user text
   before putting it in `innerHTML`.
4. Link shared files relatively (`../../site.js`, `../../shared/…`). The site may be served from a
   sub-path (e.g. GitHub Pages' `/tysefam/`), so never use root-absolute `/…` URLs.

## Conventions
- Match the existing look: Fredoka headings, Nunito body, soft cards, emoji icons, works at phone width.
- External scripts must be pinned to an exact version (e.g. `@supabase/supabase-js@2.45.4`).
- Only add a dedicated Supabase table when `family_items` really doesn't fit. Put its SQL in
  `supabase/` with RLS using `public.is_family()`.
- Never commit secrets. The Supabase publishable/anon key is public by design; a service-role key is not.
- Don't name a folder starting with `_`: GitHub Pages' Jekyll would skip it (`.nojekyll` is present, but stay safe anyway).
