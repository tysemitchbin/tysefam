-- ════════════════════════════════════════════════════════════════
-- COOKBOOK PRICES: one price per food PER SHOP
--
-- Receipt prices live in family_items (tool 'cookbook', collection 'prices'). Each row's id used
-- to be just the food ("egg-24"), so a Kiwi receipt with eggs replaced the Rema egg price and the
-- Cookbook's 🏷️ Prices tab could never compare shops.
--
-- Now the shop is part of the id: "egg-24--rema-1000", "egg-24--kiwi". This trigger adds it to
-- every new price row automatically, so the Claude receipt skills don't have to know about it:
-- buying eggs at Kiwi again still updates the Kiwi egg price, and the Rema one is kept.
-- (Postgres runs this before it checks "on conflict", so the skills' upsert still works.)
--
-- Safe to run more than once.
-- ════════════════════════════════════════════════════════════════

-- "Avocado Dagligvare" → "avocado-dagligvare", "Rema 1000" → "rema-1000".
-- The Cookbook page (tools/cookbook/index.html, shopSlug) does exactly the same in JavaScript.
create or replace function public.cookbook_slug(t text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(
           regexp_replace(
             translate(replace(lower(coalesce(t, '')), 'æ', 'ae'), 'øåäöüéèáàíóúñç', 'oaaoueeaaiounc'),
             '[^a-z0-9]+', '-', 'g'),
           '^-+|-+$', '', 'g');
$$;

create or replace function public.cookbook_price_per_shop()
returns trigger language plpgsql set search_path = '' as $$
declare shop text;
begin
  if new.tool = 'cookbook' and new.collection = 'prices' then
    shop := public.cookbook_slug(new.data->>'store');
    if shop <> '' and right(new.id, length(shop) + 2) <> '--' || shop then
      new.id := new.id || '--' || shop;
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists cookbook_price_per_shop on public.family_items;
create trigger cookbook_price_per_shop before insert on public.family_items
  for each row execute function public.cookbook_price_per_shop();

-- The prices saved before this change get their shop added to the id too.
update public.family_items
set id = id || '--' || public.cookbook_slug(data->>'store')
where tool = 'cookbook' and collection = 'prices'
  and public.cookbook_slug(data->>'store') <> ''
  and right(id, length(public.cookbook_slug(data->>'store')) + 2) <> '--' || public.cookbook_slug(data->>'store');
