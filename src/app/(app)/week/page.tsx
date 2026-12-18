import Link from "next/link";
import { getSalesSession } from "@/lib/data";
import { carryOver } from "@/lib/suggestions";
import { addDays, daysBetween, formatDate, todayIST, weekRange } from "@/lib/dates";
import type { Tier } from "@/lib/types";
import { PageHeader } from "@/components/ui";
import { WeekPlanner, type WeekRow } from "@/components/week-planner";

export const dynamic = "force-dynamic";

interface ClientInfo {
  id: string;
  company: string;
  area: string | null;
  tier: Tier;
  status: string;
  next_due_date: string | null;
  next_follow_up: string | null;
  last_contact_date: string | null;
  last_meeting_date: string | null;
}
const CLIENT_COLS = "id, company, area, tier, status, next_due_date, next_follow_up, last_contact_date, last_meeting_date";

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { week } = await searchParams;
  const { supabase, profile } = await getSalesSession();
  const today = todayIST();
  const thisStart = weekRange(today).start;
  const nextStart = addDays(thisStart, 7);
  // On Sunday the current week is over, so planning starts with next week.
  const isSunday = new Date(today + "T00:00:00Z").getUTCDay() === 0;
  const start = week === "next" || (isSunday && week !== "this") ? nextStart : thisStart;
  const days = Array.from({ length: 6 }, (_, i) => addDays(start, i)); // Mon–Sat
  const end = days[5];

  const [{ data: due }, planned, carried] = await Promise.all([
    supabase
      .from("clients")
      .select(CLIENT_COLS)
      .neq("status", "lost")
      .eq("priority_pending", false)
      .lte("next_due_date", end)
      .order("next_due_date", { ascending: true })
      .limit(500),
    supabase.from("week_plan_items").select(`client_id, plan_date, type, clients(${CLIENT_COLS})`).eq("week_start", start),
    carryOver(supabase, today),
  ]);
  // The table comes from migration 0015; until it is run, the page explains instead of failing.
  const setupNeeded = Boolean(planned.error);

  const rows = new Map<string, WeekRow>();
  for (const p of (planned.data ?? []) as unknown as { client_id: string; plan_date: string; type: "visit" | "call"; clients: ClientInfo | null }[]) {
    if (!p.clients) continue;
    rows.set(p.client_id, toRow(p.clients, today, p.plan_date, p.type));
  }
  // Missed twice in the daily plans: offered here, first in the list, until they're contacted.
  for (const [id, m] of carried.weekly) {
    if (rows.has(id)) continue;
    const row = toRow(m.client, today, null, m.type);
    row.reason = `Missed ${m.misses > 1 ? `${m.misses}× ` : ""}in daily plans, last ${formatDate(m.lastPlanned, { weekday: "short", day: "numeric" })}`;
    row.carried = true;
    rows.set(id, row);
  }
  for (const c of (due ?? []) as ClientInfo[]) {
    if (!rows.has(c.id)) rows.set(c.id, toRow(c, today, null, c.tier === "A" && c.status !== "prospect" ? "visit" : "call"));
  }

  const choose = (
    <div className="flex gap-1 rounded-xl bg-line/60 p-1">
      {([["this", thisStart, "This week"], ["next", nextStart, "Next week"]] as const).map(([key, s, label]) => (
        <Link key={key} href={`/week?week=${key}`} className={`flex min-h-9 flex-1 items-center justify-center rounded-lg text-sm font-semibold ${start === s ? "bg-surface shadow-sm" : "text-muted"}`}>
          {label}
        </Link>
      ))}
    </div>
  );

  return (
    <>
      <PageHeader back="/today" title="Plan your week" subtitle={`${formatDate(start)} – ${formatDate(end)}`} />
      <div className="space-y-4 p-4 pb-28">
        {choose}
        {setupNeeded ? (
          <div className="card p-4 text-sm">
            <p className="font-semibold">Weekly plans need a database update</p>
            <p className="mt-1 text-muted">Run <code>supabase/migrations/0015_week_plans.sql</code> in the Supabase SQL Editor, then reload this page.</p>
          </div>
        ) : (
          <WeekPlanner
            key={start}
            weekStart={start}
            days={days}
            today={today}
            rows={[...rows.values()]}
            targets={{ visit: profile.target_visits, call: profile.target_calls }}
          />
        )}
      </div>
    </>
  );
}

function toRow(c: ClientInfo, today: string, date: string | null, type: "visit" | "call"): WeekRow {
  let reason: string;
  const lastTouch = [c.last_contact_date, c.last_meeting_date].filter(Boolean).sort().pop() ?? null;
  if (c.next_follow_up && c.next_due_date === c.next_follow_up) reason = `Follow-up ${formatDate(c.next_follow_up, { weekday: "short", day: "numeric" })}`;
  else if (!lastTouch) reason = "Never contacted";
  else if (c.next_due_date && c.next_due_date < today) reason = `${daysBetween(c.next_due_date, today)}d overdue`;
  else if (c.next_due_date) reason = `Due ${formatDate(c.next_due_date, { weekday: "short", day: "numeric" })}`;
  else reason = "Added by you";
  if (c.status === "prospect") reason = `Prospect · ${reason}`;
  return { clientId: c.id, company: c.company, area: c.area, tier: c.tier, type, date, reason };
}
