-- Bookings follow the margin sheet (LCL): terms, weight, CBM to 3 decimals, and the full
-- calculation kept in `details`. Sale, cost and profit are now worked out by the app
-- (the sheet's formulas are too involved for a database column) and stored as plain numbers.
-- Needs 0019. Safe to run again.

do $$
begin
  -- First run only: turn the computed columns into plain ones, keeping their values.
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'bookings' and column_name = 'sale_inr' and is_generated = 'ALWAYS') then
    alter table public.bookings alter column sale_inr drop expression;
    alter table public.bookings alter column cost_inr drop expression;
    alter table public.bookings alter column profit_inr drop expression;
  end if;
end $$;

alter table public.bookings
  alter column sale_inr set default 0,
  alter column cost_inr set default 0,
  alter column profit_inr set default 0,
  alter column quantity type numeric(12, 3),
  alter column buy_rate type numeric(12, 4),
  alter column sell_rate type numeric(12, 4),
  add column if not exists terms text check (terms in ('FOB', 'EXW', 'FCA')),
  add column if not exists weight_kg numeric(12, 2),
  add column if not exists details jsonb;
