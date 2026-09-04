-- Seeds every pledge class from 1950 through the current year so returning
-- alumni of any age can pick their class, and gives every row a real
-- display_order.
--
-- Why display_order matters now: every existing row has display_order = 0, so
-- the dropdowns and the directory were really being ordered by the secondary
-- sort, name DESC (see src/app/directory/page.tsx). That happens to be correct
-- while every class is a 20xx year, but it breaks as soon as 19xx classes
-- exist — 'PC ''50' sorts above 'PC ''25' as text, putting 1950 at the top.
--
-- Ordering rule (newest class first, matching the current behaviour):
--
--     display_order = (2100 - full_year) * 100 - sub_index
--
-- The * 100 leaves room for mid-year classes: PC '18.2 sits between PC '19 and
-- PC '18, exactly where the old name-DESC sort put it.
--
--   PC '26   -> (2100-2026)*100     = 7400   (first)
--   PC '19   -> (2100-2019)*100     = 8100
--   PC '18.2 -> (2100-2018)*100 - 2 = 8198
--   PC '18   -> (2100-2018)*100     = 8200
--   PC '50   -> (2100-1950)*100     = 15000  (last)
--
-- Two-digit years are resolved with a pivot at 40: '00-'40 are 20xx, '41-'99
-- are 19xx. Names that aren't in PC 'YY form (e.g. the hidden 'Officer' row)
-- are parked at 99999 so they sort last.
--
-- Note this re-creates PC '06, which migration 0016 removed. 0016 dropped it
-- only because an off-by-one in the original seed list had left it empty after
-- the relabel — 2006 is a real class, and an alumnus from it should be able to
-- select it.

begin;

-- ---------------------------------------------------------------------------
-- 1. Seed 1950 .. current year. Existing rows are left untouched.
-- ---------------------------------------------------------------------------
insert into public.pledge_classes (name, display_order)
select
  'PC ''' || lpad((y % 100)::text, 2, '0'),
  (2100 - y) * 100
from generate_series(1950, extract(year from now())::int) as y
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Recompute display_order for every row, including ones that already
--    existed (they are all sitting at 0 today).
-- ---------------------------------------------------------------------------
with parsed as (
  select
    name,
    regexp_match(name, '^PC ''(\d{2})(?:\.(\d+))?$') as m
  from public.pledge_classes
)
update public.pledge_classes pc
set display_order = case
  when p.m is null then 99999
  else
    (
      2100 - (
        (case when (p.m[1])::int <= 40 then 2000 else 1900 end) + (p.m[1])::int
      )
    ) * 100 - coalesce((p.m[2])::int, 0)
end
from parsed p
where pc.name = p.name;

commit;

-- Sanity check — newest first, 'Officer' (if present) last:
--   select name, display_order from public.pledge_classes order by display_order;
