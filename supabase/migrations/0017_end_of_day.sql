-- Days end at 11:59 pm (India time) for anyone who didn't tap "End my day".
-- A nightly job inside the database closes every open day plan; unfinished items become
-- 'missed' (so they come back first in the next plan) and the day is marked auto_closed.
-- The day's closing time is recorded as 11:59 pm of that day, whenever it actually ran.
-- Safe to run again.

-- Closes every open plan dated on or before p_day, for all salespeople.
create or replace function public.close_open_days(p_day date)
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update plan_items pi set status = 'missed'
  from day_plans dp
  where pi.plan_id = dp.id and dp.plan_date <= p_day and dp.status <> 'closed' and pi.status = 'planned';

  update day_plans
  set status = 'closed', auto_closed = true,
      closed_at = (plan_date + time '23:59') at time zone 'Asia/Kolkata'
  where plan_date <= p_day and status <> 'closed';
  get diagnostics n = row_count;
  return n;
end $$;
-- Only the scheduler (database owner) runs it, never the app's users.
revoke execute on function public.close_open_days(date) from anon, authenticated, public;

-- Backup: if the nightly job ever misses a day, opening the app still closes old days,
-- now also stamped 11:59 pm of the day they belong to.
create or replace function public.close_stale_plans(p_today date)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update plan_items pi set status = 'missed'
  from day_plans dp
  where pi.plan_id = dp.id and dp.owner_id = auth.uid()
    and dp.plan_date < p_today and dp.status <> 'closed' and pi.status = 'planned';

  update day_plans
  set status = 'closed', auto_closed = true,
      closed_at = (plan_date + time '23:59') at time zone 'Asia/Kolkata'
  where owner_id = auth.uid() and plan_date < p_today and status <> 'closed';
end $$;

-- The schedule: 23:59 India time = 18:29 UTC, every day.
-- If this line fails, turn on "Cron" under Supabase -> Integrations, then run this file again.
create extension if not exists pg_cron;
select cron.schedule(
  'close-open-days',
  '29 18 * * *',
  $$select public.close_open_days((now() at time zone 'Asia/Kolkata')::date)$$
);
