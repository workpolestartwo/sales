import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getManagementSession } from "@/lib/data";
import { addDays, formatDate, todayIST, weekRange } from "@/lib/dates";
import { WORKING_DAYS } from "@/lib/reports";
import { TeamPerformance, type MemberProgress, type MemberStats } from "@/components/team-performance";
import { PageHeader } from "@/components/ui";
import { periodBookings, type PeriodBookings } from "@/lib/bookings";

export const dynamic = "force-dynamic";

interface TeamDayRow {
  member_id: string;
  plan_status: "draft" | "confirmed" | "closed" | null;
  auto_closed: boolean;
  closed_at: string | null;
  items_planned: number;
  items_done: number;
}
interface WeekPlanRow { member_id: string; planned: number; done: number; due_so_far: number }

export default async function AdminTeamPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date: d } = await searchParams;
  const { supabase } = await getManagementSession();

  const today = todayIST();
  const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today ? d : today;
  const { start, end } = weekRange(date);
  const upTo = end < today ? end : today;
  const isThisWeek = start <= today && today <= end;
  const [{ data, error }, { data: flags }, { data: dayRows }, { data: weekRows }, bookingRows] = await Promise.all([
    supabase.rpc("admin_team_performance", { p_start: start, p_end: upTo }),
    supabase.from("flags").select("member_id").eq("status", "open"),
    // These two come from migration 0016; until it is run they return nothing and the cards say so.
    isThisWeek ? supabase.rpc("admin_team_day", { p_date: today }) : Promise.resolve({ data: null }),
    supabase.rpc("admin_team_week_plan", { p_start: start, p_end: end, p_today: today }),
    // From migration 0019; until it is run, the cards say so.
    supabase.rpc("admin_bookings", { p_start: start, p_end: upTo }),
  ]);
  const openFlags: Record<string, number> = {};
  for (const f of flags ?? []) openFlags[f.member_id] = (openFlags[f.member_id] ?? 0) + 1;

  const members = (data ?? []) as MemberStats[];
  const days = new Map(((dayRows ?? []) as TeamDayRow[]).map((r) => [r.member_id, r]));
  const weeks = new Map(((weekRows ?? []) as WeekPlanRow[]).map((r) => [r.member_id, r]));
  const progress: Record<string, MemberProgress> = {};
  for (const m of members) {
    const day = days.get(m.member_id);
    const week = weeks.get(m.member_id);
    progress[m.member_id] = {
      day: isThisWeek
        ? { status: day?.plan_status ?? null, autoClosed: day?.auto_closed ?? false, closedAt: day?.closed_at ?? null, done: day?.items_done ?? 0, planned: day?.items_planned ?? 0 }
        : undefined,
      week: weekRows ? { done: week?.done ?? 0, planned: week?.planned ?? 0, dueSoFar: week?.due_so_far ?? 0 } : null,
    };
  }
  type BookingRow = Parameters<typeof periodBookings>[0][number] & { member_id: string };
  const allBookings = (bookingRows.data ?? []) as BookingRow[];
  const bookings: Record<string, PeriodBookings> | null = bookingRows.error ? null : {};
  if (bookings) for (const m of members) bookings[m.member_id] = periodBookings(allBookings.filter((b) => b.member_id === m.member_id), start, upTo);
  const teamBookings = bookings ? periodBookings(allBookings, start, upTo) : null;
  const ended = [...days.values()].filter((r) => r.plan_status === "closed").length;
  const nextStart = addDays(start, 7);

  return (
    <>
      <PageHeader title="Team" subtitle={isThisWeek && dayRows ? `Today: ${ended} of ${members.length} ended their day` : "How each salesperson is doing"} />
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <Link href={`/admin/team?date=${addDays(start, -7)}`} className="grid size-10 place-items-center rounded-full border border-line bg-surface" aria-label="Previous week"><ChevronLeft size={18} /></Link>
          <span className="text-sm font-semibold">{isThisWeek ? "This week" : `${formatDate(start)} – ${formatDate(end)}`}</span>
          {nextStart <= today
            ? <Link href={`/admin/team?date=${nextStart}`} className="grid size-10 place-items-center rounded-full border border-line bg-surface" aria-label="Next week"><ChevronRight size={18} /></Link>
            : <span className="size-10" />}
        </div>
        {error
          ? <p className="text-sm text-red-600">Couldn&apos;t load team performance: {error.message}</p>
          : <TeamPerformance members={members} workingDays={WORKING_DAYS} today={today} openFlags={openFlags} progress={progress} weekStart={start} reportDate={upTo} bookings={bookings} teamBookings={teamBookings} />}
      </div>
    </>
  );
}
