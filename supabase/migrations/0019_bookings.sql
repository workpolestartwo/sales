-- Quotes and final bookings. A salesperson works out a quote (buy rate, sell rate, CBM or
-- containers), saves it as a quote, and marks it booked when the client confirms.
-- Sale, cost and profit in INR are worked out by the database, so every screen agrees.
-- Each salesperson sees and edits only their own. Management sees sale and estimated
-- profit only, through admin_bookings(). Safe to run again.

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status text not null default 'quoted' check (status in ('quoted', 'booked')),
  client_id uuid references public.clients (id) on delete set null,
  client_name text not null,
  direction text not null default 'export' check (direction in ('export', 'import')),
  pol text not null,                 -- port of loading
  pod text not null,                 -- port of discharge
  container_type text not null check (container_type in ('20GP', '40GP', '40HC', 'LCL')),
  quantity numeric(10, 2) not null check (quantity > 0),   -- CBM for LCL, number of containers otherwise
  currency text not null default 'USD' check (currency in ('USD', 'INR', 'EUR')),
  exchange_rate numeric(10, 4) not null default 1 check (exchange_rate > 0),  -- 1 unit of currency in INR
  buy_rate numeric(12, 2) not null default 0 check (buy_rate >= 0),           -- per CBM / container
  sell_rate numeric(12, 2) not null default 0 check (sell_rate >= 0),         -- quoted per CBM / container
  other_cost_inr numeric(12, 2) not null default 0 check (other_cost_inr >= 0),   -- local charges we pay
  other_sale_inr numeric(12, 2) not null default 0 check (other_sale_inr >= 0),   -- local charges we bill
  sale_inr numeric(14, 2) generated always as (round(sell_rate * quantity * exchange_rate + other_sale_inr, 2)) stored,
  cost_inr numeric(14, 2) generated always as (round(buy_rate * quantity * exchange_rate + other_cost_inr, 2)) stored,
  profit_inr numeric(14, 2) generated always as (
    round((sell_rate - buy_rate) * quantity * exchange_rate + other_sale_inr - other_cost_inr, 2)) stored,
  quote_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  booked_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'quoted' or booked_date is not null)
);
create index if not exists bookings_owner_idx on public.bookings (owner_id, status, booked_date);

alter table public.bookings enable row level security;
drop policy if exists "own rows" on public.bookings;
create policy "own rows" on public.bookings for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.bookings to authenticated;
revoke all on public.bookings from anon;

-- Management: quotes made or bookings made in a date range,
-- with sale and estimated profit only, never the buy or sell rates.
create or replace function public.admin_bookings(p_start date, p_end date)
returns table (id uuid, member_id uuid, member_name text, status text, client_name text, pol text, pod text,
               container_type text, quantity numeric, sale_inr numeric, profit_inr numeric, quote_date date, booked_date date)
language sql stable security definer set search_path = public as $$
  select b.id, b.owner_id, coalesce(p.full_name, 'Unknown'), b.status, b.client_name, b.pol, b.pod,
         b.container_type, b.quantity, b.sale_inr, b.profit_inr, b.quote_date, b.booked_date
  from bookings b
  left join profiles p on p.id = b.owner_id
  where public.is_admin() and (b.quote_date between p_start and p_end or b.booked_date between p_start and p_end)
  order by coalesce(b.booked_date, b.quote_date) desc, b.created_at desc
  limit 2000
$$;

grant execute on function public.admin_bookings(date, date) to authenticated;
revoke execute on function public.admin_bookings(date, date) from anon, public;
