-- Weekly plans: each salesperson spreads the clients they'll cover this week across Mon–Sat.
-- Each morning, Build your day starts with that day's clients already ticked.
-- Each salesperson sees only their own; management sees them through admin_member_report (0016).

create table if not exists public.week_plan_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  week_start date not null,   -- the Monday of the week
  plan_date date not null,    -- the day it is planned for
  client_id uuid not null references public.clients (id) on delete cascade,
  type text not null check (type in ('visit', 'call')),
  created_at timestamptz not null default now(),
  unique (owner_id, week_start, client_id),
  check (plan_date between week_start and week_start + 6)
);
create index if not exists week_plan_items_owner_date_idx on public.week_plan_items (owner_id, plan_date);

alter table public.week_plan_items enable row level security;
create policy "own rows" on public.week_plan_items for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.week_plan_items to authenticated;
revoke all on public.week_plan_items from anon;
