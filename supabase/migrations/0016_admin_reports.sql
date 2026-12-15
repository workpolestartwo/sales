-- Management reports: each salesperson's daily report (plan vs what they did, once they end
-- their day) and how their day plans and work compare with their week plan.
-- Needs 0015 (week plans). Read-only; management accounts only (is_admin()). Safe to run again.

-- Everything needed for one salesperson's daily and weekly reports, in the same shapes the
-- app's own report code reads for a salesperson (see src/lib/reports.ts).
create or replace function public.admin_member_report(p_member uuid, p_start date, p_end date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() or p_end < p_start or p_end - p_start > 62 then
    return null;
  end if;
  return jsonb_build_object(
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'plan_date', d.plan_date, 'status', d.status, 'auto_closed', d.auto_closed,
        'focus_area', d.focus_area, 'closed_at', d.closed_at))
      from day_plans d
      where d.owner_id = p_member and d.plan_date between p_start and p_end), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'type', i.type, 'status', i.status, 'added_after_confirm', i.added_after_confirm, 'plan_id', i.plan_id,
        'client_id', i.client_id, 'reason', i.reason,
        'clients', case when c.id is null then null else jsonb_build_object('company', c.company, 'tier', c.tier, 'area', c.area) end,
        'day_plans', jsonb_build_object('plan_date', d.plan_date)) order by i.created_at)
      from plan_items i
      join day_plans d on d.id = i.plan_id
      left join clients c on c.id = i.client_id
      where d.owner_id = p_member and d.plan_date between p_start and p_end), '[]'::jsonb),
    'acts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', x.type, 'outcome', x.outcome, 'plan_item_id', x.plan_item_id, 'is_cold', x.is_cold,
        'follow_up_date', x.follow_up_date, 'field_visit_id', x.field_visit_id, 'activity_date', x.activity_date,
        'client_id', x.client_id, 'notes', x.notes, 'created_at', x.created_at,
        'company', c.company, 'tier', c.tier) order by x.created_at)
      from activities x
      left join clients c on c.id = x.client_id
      where x.owner_id = p_member and x.activity_date between p_start and p_end), '[]'::jsonb),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', c.created_at, 'source', c.source))
      from clients c
      where c.owner_id = p_member
        and (c.created_at at time zone 'Asia/Kolkata')::date between p_start and p_end), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'visit_date', v.visit_date, 'area', v.area))
      from field_visits v
      where v.owner_id = p_member and v.visit_date between p_start and p_end), '[]'::jsonb),
    'week', coalesce((
      select jsonb_agg(jsonb_build_object(
        'plan_date', w.plan_date, 'type', w.type, 'client_id', w.client_id,
        'company', c.company, 'tier', c.tier, 'area', c.area) order by w.plan_date)
      from week_plan_items w
      join clients c on c.id = w.client_id
      where w.owner_id = p_member and w.plan_date between p_start and p_end), '[]'::jsonb)
  );
end $$;

-- One line per salesperson for one day: did they plan, how far they got, did they end the day.
create or replace function public.admin_team_day(p_date date)
returns table (member_id uuid, member_name text, plan_status text, auto_closed boolean, closed_at timestamptz,
               items_planned int, items_done int, week_planned int, visits int, calls int)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Unnamed member'),
         d.status, coalesce(d.auto_closed, false), d.closed_at,
         (select count(*)::int from plan_items i where i.plan_id = d.id and i.status <> 'dropped'),
         (select count(*)::int from plan_items i where i.plan_id = d.id and i.status = 'done'),
         (select count(*)::int from week_plan_items w where w.owner_id = p.id and w.plan_date = p_date),
         (select count(*)::int from activities x where x.owner_id = p.id and x.activity_date = p_date and x.type = 'visit'),
         (select count(*)::int from activities x where x.owner_id = p.id and x.activity_date = p_date and x.type = 'call')
  from profiles p
  left join day_plans d on d.owner_id = p.id and d.plan_date = p_date
  where public.is_admin() and p.role <> 'admin'
  order by 2
$$;

-- Week plan progress per salesperson: clients in the week plan, how many were contacted
-- during the week, and how many were planned for days up to p_today.
create or replace function public.admin_team_week_plan(p_start date, p_end date, p_today date)
returns table (member_id uuid, planned int, done int, due_so_far int)
language sql stable security definer set search_path = public as $$
  select p.id,
    (select count(*)::int from week_plan_items w where w.owner_id = p.id and w.plan_date between p_start and p_end),
    (select count(*)::int from week_plan_items w where w.owner_id = p.id and w.plan_date between p_start and p_end
       and exists (select 1 from activities x where x.owner_id = p.id and x.client_id = w.client_id
                   and x.activity_date between p_start and p_end)),
    (select count(*)::int from week_plan_items w where w.owner_id = p.id and w.plan_date between p_start and least(p_end, p_today))
  from profiles p
  where public.is_admin() and p.role <> 'admin'
$$;

grant execute on function public.admin_member_report(uuid, date, date), public.admin_team_day(date),
  public.admin_team_week_plan(date, date, date) to authenticated;
revoke execute on function public.admin_member_report(uuid, date, date), public.admin_team_day(date),
  public.admin_team_week_plan(date, date, date) from anon, public;
