-- ════════════════════════════════════════════════════════════════
-- FINANCES PAGE (tools/finances/): each person's own YNAB access token, for the `ynab` edge function.
-- Safe to run more than once.
--
-- RLS on and NO policies: the website can't read this table at all, only the edge function
-- (service role) can. NOT shared with the family: the function only ever looks up the row of
-- the person asking. Only the token is kept here. The transactions themselves are read live
-- from YNAB on every visit and are never saved in this database.
-- ════════════════════════════════════════════════════════════════

create table if not exists public.ynab_connections (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  token     text not null,                 -- YNAB personal access token
  plan_id   text,                          -- the budget last looked at (YNAB calls budgets "plans")
  added_at  timestamptz not null default now()
);
alter table public.ynab_connections enable row level security;
revoke all on public.ynab_connections from anon, authenticated;
