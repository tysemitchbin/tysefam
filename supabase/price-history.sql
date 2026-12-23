-- ════════════════════════════════════════════════════════════════
-- PRICE HISTORY: remembers every grocery price, for the Cookbook's 📈 Prices tab.
--
-- The Cookbook keeps only the NEWEST price of a thing per shop (family_items: tool 'cookbook',
-- collection 'prices'). Each time one is saved, this trigger also writes it to the history:
--   tool 'receipts', collection 'price-history', id = <item>--<shop>--<date>
--   { item, name, kr, qty, unit, kr_per, per: kg|l|pcs, store, date, guessed, by, ts }
-- kr_per = the price per kilo, litre or piece, so different pack sizes can be compared.
--
-- It is NOT stored under tool 'cookbook' on purpose: Family.store() loads everything a tool has,
-- and Supabase hands out at most 1000 rows at a time, so a long history would crowd out recipes.
--
-- Uses public.cookbook_slug() and the trigger cookbook_price_per_shop (which adds the shop to a
-- price's id), both already in the database. Safe to run again.
-- ════════════════════════════════════════════════════════════════
create or replace function public.cookbook_price_log() returns trigger
language plpgsql set search_path to '' as $f$
declare
  shop text; item text; d text; k numeric; q numeric; u text; f numeric; per text;
begin
  if new.tool <> 'cookbook' or new.collection <> 'prices' then return new; end if;
  -- a history problem must never stop the price itself from being saved
  begin
    shop := public.cookbook_slug(new.data->>'store');
    item := new.id;
    if shop <> '' and right(item, length(shop) + 2) = '--' || shop then
      item := left(item, length(item) - length(shop) - 2);
    end if;
    d := coalesce(nullif(new.data->>'date', ''), to_char(now() at time zone 'Europe/Oslo', 'YYYY-MM-DD'));
    k := (new.data->>'kr')::numeric;
    q := (new.data->>'qty')::numeric;
    u := new.data->>'unit';
    if k is null then return new; end if;
    f := case u when 'g' then 0.001 when 'ml' then 0.001 when 'dl' then 0.1 else 1 end;
    per := case when u in ('g','kg') then 'kg' when u in ('ml','dl','l') then 'l' else 'pcs' end;
    insert into public.family_items (tool, collection, id, data)
    values ('receipts', 'price-history', item || '--' || coalesce(nullif(shop, ''), 'unknown') || '--' || d,
      jsonb_build_object('item', item, 'name', new.data->>'name', 'kr', k, 'qty', q, 'unit', u,
        'kr_per', round(k / nullif(q * f, 0), 2), 'per', per, 'store', new.data->>'store', 'date', d,
        'guessed', coalesce((new.data->>'guessed')::boolean, false), 'by', new.data->>'by',
        'ts', (extract(epoch from now()) * 1000)::bigint))
    on conflict (tool, collection, id) do update set data = excluded.data, updated_at = now();
  exception when others then
    raise warning 'price history not saved for %: %', new.id, sqlerrm;
  end;
  return new;
end; $f$;

-- BEFORE, so an older receipt that doesn't replace the current price is still remembered.
-- The name sorts after cookbook_price_per_shop, which has to run first.
drop trigger if exists cookbook_price_zlog on public.family_items;
create trigger cookbook_price_zlog before insert or update on public.family_items
for each row when (new.tool = 'cookbook' and new.collection = 'prices')
execute function public.cookbook_price_log();
