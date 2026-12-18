import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getManagementSession } from "@/lib/data";
import { addDays, formatDate, todayIST, weekRange } from "@/lib/dates";
import { buildWeekSummary, summarise } from "@/lib/reports";
import { compareDay, compareWeek, type MemberReportData } from "@/lib/plan-compare";
import { date as validDate, uuid } from "@/lib/validate";
import type { MemberStats } from "@/components/team-performance";
import { DaySummaryCard } from "@/components/day-summary";
import { DayStatus, DayVsPlans, WeekVsPlan } from "@/components/member-report";
import { Meter, PageHeader } from "@/components/ui";
import { BookingsSummary } from "@/components/bookings-summary";
import { inr, periodBookings } from "@/lib/bookings";

export const dynamic = "force-dynamic";

export default async function MemberReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; date?: string }> }) {
  const id = uuid((await params).id);
  if (!id) notFound();
  const sp = await searchParams;
  const { supabase } = await getManagementSession();
  const today = todayIST();
  const view = sp.view === "week" ? "week" : "day";
  const date = validDate(sp.date) && sp.date! <= today ? sp.date! : today;
  const { start } = weekRange(date);
  const from = view === "week" ? start : date;
  const to = view === "week" ? addDays(start, 6) : date;

  const [{ data: perf }, report, bookingRows] = await Promise.all([
    supabase.rpc("admin_team_performance", { p_start: from, p_end: to }),
    supabase.rpc("admin_member_report", { p_member: id, p_start: from, p_end: to }),
    supabase.rpc("admin_bookings", { p_start: from, p_end: to }),
  ]);
  type BookingRow = Parameters<typeof periodBookings>[0][number] & { member_id: string; id: string; client_name: string; pol: string; pod: string };
  const mine = ((bookingRows.data ?? []) as BookingRow[]).filter((b) => b.member_id === id);
  const bookings = bookingRows.error ? null : periodBookings(mine, from, to);
  const bookedList = mine.filter((b) => b.status === "booked" && b.booked_date && b.booked_date >= from && b.booked_date <= to);
  const bookingsCard = (
    <>
      <BookingsSummary b={bookings} profitLabel="Est. profit" />
      {bookedList.length > 0 && (
        <ul className="card divide-y divide-line text-sm">
          {bookedList.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{b.client_name}</p>
                <p className="truncate text-xs text-muted">{b.pol} → {b.pod}{view === "week" && b.booked_date ? ` · ${formatDate(b.booked_date, { weekday: "short", day: "numeric" })}` : ""}</p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p>{inr(Number(b.sale_inr))}</p>
                <p className={`text-xs ${Number(b.profit_inr) < 0 ? "text-red-600" : "text-green-700"}`}>{inr(Number(b.profit_inr))} profit</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
  const member = ((perf ?? []) as MemberStats[]).find((m) => m.member_id === id);
  if (!member) notFound();
  const targets = { target_visits: member.target_visits, target_calls: member.target_calls };
  const data = report.data as MemberReportData | null;
  const firstName = member.member_name.split(" ")[0];

  const tabs = (
    <div className="flex gap-1 rounded-xl bg-line/60 p-1">
      {(["day", "week"] as const).map((v) => (
        <Link key={v} href={`/admin/member/${id}/report?view=${v}&date=${date}`} className={`flex min-h-10 flex-1 items-center justify-center rounded-lg text-sm font-semibold ${view === v ? "bg-surface shadow-sm" : "text-muted"}`}>
          {v === "day" ? "Daily" : "Weekly"}
        </Link>
      ))}
    </div>
  );
  const step = view === "week" ? 7 : 1;
  const prev = addDays(view === "week" ? start : date, -step);
  const next = addDays(view === "week" ? start : date, step);
  const nav = (
    <div className="flex items-center justify-between">
      <Link href={`/admin/member/${id}/report?view=${view}&date=${prev}`} className="grid size-10 place-items-center rounded-full border border-line bg-surface" aria-label="Previous"><ChevronLeft size={18} /></Link>
      <span className="text-sm font-semibold">
        {view === "week" ? `${formatDate(start)} – ${formatDate(addDays(start, 6))}` : date === today ? "Today" : formatDate(date, { weekday: "short", day: "numeric", month: "short" })}
      </span>
      {next <= today
        ? <Link href={`/admin/member/${id}/report?view=${view}&date=${next}`} className="grid size-10 place-items-center rounded-full border border-line bg-surface" aria-label="Next"><ChevronRight size={18} /></Link>
        : <span className="size-10" />}
    </div>
  );

  return (
    <>
      <PageHeader back={`/admin/member/${id}`} title={member.member_name} subtitle="Reports: plan vs what was done" />
      <div className="space-y-4 p-4">
        {tabs}
        {nav}
        {!data ? (
          <div className="card p-4 text-sm">
            <p className="font-semibold">Reports need a database update</p>
            <p className="mt-1 text-muted">
              Run <code>supabase/migrations/0015_week_plans.sql</code> and then <code>0016_admin_reports.sql</code> in the Supabase SQL Editor, then reload.
              {report.error && <span className="mt-1 block text-xs">({report.error.message})</span>}
            </p>
          </div>
        ) : view === "day" ? (
          <>
            <DayStatus plan={data.plans.find((p) => p.plan_date === date) ?? null} name={firstName} isToday={date === today} />
            <DaySummaryCard summary={summarise(date, data)} profile={targets} />
            {bookingsCard}
            <DayVsPlans cmp={compareDay(date, data)} name={firstName} />
          </>
        ) : (
          (() => {
            const days = Array.from({ length: 6 }, (_, i) => addDays(start, i));
            const upTo = addDays(start, 6) < today ? addDays(start, 6) : today;
            const w = buildWeekSummary(start, data, targets, upTo);
            return (
              <>
                <section className="card space-y-4 p-4">
                  <div>
                    <p className="text-3xl font-bold tabular-nums">{w.totals.completion ?? 0}%</p>
                    <p className="text-xs text-muted">day plans completed · {w.totals.daysPlanned} {w.totals.daysPlanned === 1 ? "day" : "days"} planned</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <Meter label="Meetings" value={w.totals.actual.visit} target={w.targets.visit} />
                    <Meter label="Calls" value={w.totals.actual.call} target={w.targets.call} />
                  </div>
                </section>
                {bookingsCard}
                <WeekVsPlan cmp={compareWeek(days, data)} memberId={id} today={today} name={firstName} />
              </>
            );
          })()
        )}
      </div>
    </>
  );
}
