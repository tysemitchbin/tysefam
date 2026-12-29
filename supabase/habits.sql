-- ════════════════════════════════════════════════════════════════
-- HABITS: what the Habits page and the iPhone widget need besides family_items.
-- Safe to run again.
--
-- The habits themselves are in family_items, tool 'habits':
--   collection 'habits'  { name, who, goal (times a week, 7 = every day, 0 = none), icon, archived }
--   collection 'log'     id = <habit id>--<year>, { habit, days: { 'YYYY-MM-DD': time in ms, 0 = time unknown } }
--
-- The widget can't sign in with a password, so it is linked once with a code:
--   1. the widget asks for a code (edge function `habits`) and shows it
--   2. a signed-in family member enters it on the Habits page
--   3. from then on that widget can read and tick that person's habits, and nothing else
-- Only a hash of the widget's own secret is kept here.
-- ════════════════════════════════════════════════════════════════

create table if not exists public.habit_widgets (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,
  code        text,                          -- the 6 digits, until they're used
  who         text,                          -- null until a family member has linked it
  created_at  timestamptz not null default now(),
  linked_at   timestamptz,
  last_seen   timestamptz
);
create unique index if not exists habit_widgets_code on public.habit_widgets (code) where code is not null;
alter table public.habit_widgets enable row level security;   -- no policies: browsers can't read it
revoke all on public.habit_widgets from anon, authenticated;

-- Tick or untick one day. Changes only that day, so two devices never overwrite each other.
create or replace function private.habit_mark(p_habit text, p_date date, p_done boolean, p_at bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  row_id text := p_habit || '--' || to_char(p_date, 'YYYY');
  day text := to_char(p_date, 'YYYY-MM-DD');
begin
  if p_date > current_date + 1 then raise exception 'That day has not happened yet.'; end if;
  if p_done then
    insert into public.family_items as f (id, tool, collection, data)
    values (row_id, 'habits', 'log', jsonb_build_object('habit', p_habit, 'days', jsonb_build_object(day, coalesce(p_at, 0))))
    on conflict (tool, collection, id) do update
      set data = jsonb_set(f.data, '{days}', coalesce(f.data->'days', '{}'::jsonb) || jsonb_build_object(day, coalesce(p_at, 0)));
  else
    update public.family_items set data = data #- array['days', day]
    where tool = 'habits' and collection = 'log' and id = row_id;
  end if;
end $$;
revoke all on function private.habit_mark(text, date, boolean, bigint) from public, anon, authenticated;

-- ───────── for the Habits page (signed-in family only) ─────────
create or replace function public.habit_mark(p_habit text, p_date date, p_done boolean, p_at bigint default 0)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_family() then raise exception 'Not on the family guest list.'; end if;
  if not exists (select 1 from public.family_items where tool = 'habits' and collection = 'habits' and id = p_habit)
    then raise exception 'That habit no longer exists.'; end if;
  perform private.habit_mark(p_habit, p_date, p_done, p_at);
end $$;

create or replace function public.habit_widget_link(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare me text := public.family_whoami();
begin
  if not public.is_family() or me is null then raise exception 'Not on the family guest list.'; end if;
  update public.habit_widgets set who = me, code = null, linked_at = now()
  where code = regexp_replace(p_code, '\D', '', 'g') and who is null and created_at > now() - interval '15 minutes';
  if not found then raise exception 'That code is wrong or too old. Get a new one on the widget.'; end if;
  return me;
end $$;

create or replace function public.habit_widget_list()
returns table (id uuid, linked_at timestamptz, last_seen timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.id, w.linked_at, w.last_seen from public.habit_widgets w
  where public.is_family() and w.who = public.family_whoami() order by w.linked_at;
$$;

create or replace function public.habit_widget_unlink(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.habit_widgets where id = p_id and public.is_family() and who = public.family_whoami();
$$;

revoke all on function public.habit_mark(text, date, boolean, bigint), public.habit_widget_link(text),
  public.habit_widget_list(), public.habit_widget_unlink(uuid) from public, anon;
grant execute on function public.habit_mark(text, date, boolean, bigint), public.habit_widget_link(text),
  public.habit_widget_list(), public.habit_widget_unlink(uuid) to authenticated;

-- ───────── for the edge function only (service role) ─────────
create or replace function public.habit_widget_start(p_hash text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.habit_widgets where who is null and created_at < now() - interval '15 minutes';
  if (select count(*) from public.habit_widgets where who is null) >= 20 then
    raise exception 'Too many codes right now. Try again in 15 minutes.'; end if;
  insert into public.habit_widgets (token_hash, code) values (p_hash, p_code);
end $$;

-- Everything the widget shows: this person's habits, with the last 35 days of ticks.
create or replace function public.habit_widget_read(p_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text;
begin
  update public.habit_widgets set last_seen = now() where token_hash = p_hash and who is not null returning who into me;
  if me is null then return jsonb_build_object('linked', false, 'waiting', exists (
    select 1 from public.habit_widgets where token_hash = p_hash and created_at > now() - interval '15 minutes')); end if;
  return jsonb_build_object('linked', true, 'habits', coalesce((
    select jsonb_agg(h order by (h->>'ts')::bigint) from (
      select jsonb_build_object('id', i.id, 'name', left(i.data->>'name', 60),
        'goal', coalesce((i.data->>'goal')::int, 7), 'ts', coalesce((i.data->>'ts')::bigint, 0),
        'days', coalesce((select jsonb_object_agg(d.key, d.value) from public.family_items l,
            lateral jsonb_each(l.data->'days') d
          where l.tool = 'habits' and l.collection = 'log' and l.data->>'habit' = i.id
            and d.key >= to_char(current_date - 35, 'YYYY-MM-DD')), '{}'::jsonb)) as h
      from public.family_items i
      where i.tool = 'habits' and i.collection = 'habits' and i.data->>'who' = me
        and not coalesce((i.data->>'archived')::boolean, false)
      order by coalesce((i.data->>'ts')::bigint, 0) limit 20) s), '[]'::jsonb));
end $$;

create or replace function public.habit_widget_mark(p_hash text, p_habit text, p_date date, p_done boolean, p_at bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text;
begin
  select who into me from public.habit_widgets where token_hash = p_hash and who is not null;
  if me is null then raise exception 'This widget is not linked.'; end if;
  if p_date < current_date - 1 or not exists (select 1 from public.family_items
    where tool = 'habits' and collection = 'habits' and id = p_habit and data->>'who' = me)
    then raise exception 'That can''t be ticked from the widget.'; end if;
  perform private.habit_mark(p_habit, p_date, p_done, p_at);
  return public.habit_widget_read(p_hash);
end $$;

revoke all on function public.habit_widget_start(text, text), public.habit_widget_read(text),
  public.habit_widget_mark(text, text, date, boolean, bigint) from public, anon, authenticated;
grant execute on function public.habit_widget_start(text, text), public.habit_widget_read(text),
  public.habit_widget_mark(text, text, date, boolean, bigint) to service_role;
