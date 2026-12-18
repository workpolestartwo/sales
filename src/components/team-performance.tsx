import Link from "next/link";
import { CalendarDays, CalendarRange, ChevronDown, ChevronRight, UserRound } from "lucide-react";
import { relativeDays } from "@/lib/dates";
import { Empty, TypeIcon } from "./ui";
import { inr, type PeriodBookings } from "@/lib/bookings";
import { BookingsSummary } from "./bookings-summary";

export interface MemberStats {
  member_id: string;
  member_name: string;
  role: string;
  clients_total: number;
  clients_top: number;
  need_priority: number;
  pending_requests: number;
  untouched: number;
  visits: number;
  calls: number;
  texts: number;
  converted: number;
  new_clients: number;
  days_planned: number;
  items_planned: number;
  items_done: number;
  last_active: string | null;
  target_visits: number;
  target_calls: number;
  target_texts: number;
}

/** Per salesperson, for the dashboard: today's plan and the week plan. */
export interface MemberProgress {
  /** Today's plan; only when the chosen week is the current one. */
  day?: { status: "draft" | "confirmed" | "closed" | null; autoClosed: boolean; closedAt: string | null; done: number; planned: number };
  /** Week plan clients contacted during the week; null until migration 0016 is run. */
  week: { done: number; planned: number; dueSoFar: number } | null;
}

const clock = (ts: string) =>
  new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(ts));

function DayChip({ day }: { day: NonNullable<MemberProgress["day"]> }) {
  const [label, tone] =
    day.status === "closed"
      ? [day.autoClosed ? `Auto-closed${day.closedAt ? ` ${clock(day.closedAt)}` : ""}` : `Ended day${day.closedAt ? ` ${clock(day.closedAt)}` : ""}`, day.autoClosed ? "bg-slate-100 text-slate-700" : "bg-emerald-50 text-emerald-800"]
      : day.status === "confirmed"
        ? ["Working", "bg-amber-50 text-amber-800"]
        : ["No plan today", "bg-slate-100 text-slate-600"];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>;
}

/** How much of a plan has been met: big percentage, done/planned and a bar. */
function PlanMarker({ label, done, planned, note, empty }: { label: string; done: number; planned: number; note?: string; empty: string }) {
  const pct = planned ? Math.round((done / planned) * 100) : null;
  return (
    <div className="rounded-xl bg-bg p-3">
      <p className="text-[11px] font-medium text-muted">{label}</p>
      {pct == null ? (
        <p className="mt-1 text-sm text-muted">{empty}</p>
      ) : (
        <>
          <p className="mt-0.5 flex items-baseline gap-1.5">
            <span className={`text-2xl font-bold tabular-nums ${pct >= 100 ? "text-green-700" : pct < 50 ? "text-red-700" : ""}`}>{pct}%</span>
            <span className="text-xs text-muted tabular-nums">{done}/{planned}</span>
          </p>
          <div className="mt-1.5"><Bar value={done} max={planned} /></div>
          {note && <p className="mt-1 text-[11px] text-muted">{note}</p>}
        </>
      )}
    </div>
  );
}

function Bar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-line">
      <div className={`h-full rounded-full ${max > 0 && value >= max ? "bg-green-600" : "bg-brand"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Metric({ type, label, value, target }: { type: "visit" | "call" | "text"; label: string; value: number; target: number }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1 text-muted"><TypeIcon type={type} size={12} /> {label}</span>
        <span className="tabular-nums"><b>{value}</b><span className="text-muted">/{target}</span></span>
      </div>
      <Bar value={value} max={target} />
    </div>
  );
}

/** Admin: one card per salesperson for the chosen week. Targets = daily target × working days. */
export function TeamPerformance({
  members,
  workingDays,
  today,
  openFlags = {},
  progress,
  weekStart,
  reportDate,
  bookings,
  teamBookings,
}: {
  members: MemberStats[];
  workingDays: number;
  today: string;
  openFlags?: Record<string, number>;
  /** Dashboard mode: plan markers and Daily / Weekly plan buttons on each card. */
  progress?: Record<string, MemberProgress>;
  weekStart?: string;
  /** The day the Daily plan button opens (today, or the last day of a past week). */
  reportDate?: string;
  /** Quotes, bookings, sales and estimated profit per salesperson for the week; null until 0019 is run. */
  bookings?: Record<string, PeriodBookings> | null;
  teamBookings?: PeriodBookings | null;
}) {
  if (!members.length) return <Empty title="No team members yet" />;

  const sum = (k: keyof MemberStats) => members.reduce((s, m) => s + (Number(m[k]) || 0), 0);
  const planned = sum("items_planned"), done = sum("items_done");
  const weeks = progress ? Object.values(progress).map((p) => p.week).filter((w) => w != null) : [];
  const weekPlanned = weeks.reduce((s, w) => s + w.planned, 0), weekDone = weeks.reduce((s, w) => s + w.done, 0);

  const totals = (
    <section className={`card grid ${progress ? "grid-cols-4" : "grid-cols-3"} divide-x divide-line text-center`}>
      {[
        { label: "Meetings", value: sum("visits") },
        { label: "Calls", value: sum("calls") },
        { label: "Day plans done", value: planned ? `${Math.round((done / planned) * 100)}%` : "—" },
        ...(progress ? [{ label: "Week plans met", value: weekPlanned ? `${Math.round((weekDone / weekPlanned) * 100)}%` : "—" }] : []),
      ].map((s) => (
        <div key={s.label} className="px-2 py-3">
          <p className="text-lg font-bold tabular-nums">{s.value}</p>
          <p className="text-[11px] text-muted">{s.label}</p>
        </div>
      ))}
    </section>
  );

  return (
    <div className="space-y-5">
      {!progress && totals}

      <ul className={progress ? "space-y-2" : "space-y-3"}>
        {members.map((m) => {
          const completion = m.items_planned ? Math.round((m.items_done / m.items_planned) * 100) : null;
          const flags = [
            openFlags[m.member_id] && `${openFlags[m.member_id]} open flag${openFlags[m.member_id] === 1 ? "" : "s"}`,
            m.pending_requests && `${m.pending_requests} awaiting approval`,
            m.need_priority && `${m.need_priority} need priority`,
          ].filter(Boolean);
          const p = progress?.[m.member_id];
          const body = (
            <>
              {p ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted">active {relativeDays(m.last_active, today)}</p>
                  {p.day && <DayChip day={p.day} />}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate font-semibold">{m.member_name}</p>
                  <p className="flex shrink-0 items-center gap-1 text-xs text-muted">active {relativeDays(m.last_active, today)} <ChevronRight size={14} /></p>
                </div>
              )}

              {p && (
                <div className="grid grid-cols-2 gap-2">
                  {p.day ? (
                    <PlanMarker label="Today's plan" done={p.day.done} planned={p.day.planned} empty="No plan yet" />
                  ) : (
                    <PlanMarker label="Day plans this week" done={m.items_done} planned={m.items_planned} empty="No day plans" />
                  )}
                  {p.week ? (
                    <PlanMarker
                      label="Week plan"
                      done={p.week.done}
                      planned={p.week.planned}
                      note={p.week.dueSoFar < p.week.planned ? `${p.week.dueSoFar} due by today` : undefined}
                      empty="No week plan"
                    />
                  ) : (
                    <PlanMarker label="Week plan" done={0} planned={0} empty="Needs database update" />
                  )}
                </div>
              )}

              {p && bookings !== undefined && (() => {
                const b = bookings?.[m.member_id];
                return (
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-bg p-3 text-center">
                    {b ? (
                      <>
                        <div><p className="font-bold tabular-nums">{b.booked}<span className="text-xs font-normal text-muted"> / {b.quotes} quotes</span></p><p className="text-[11px] text-muted">Bookings</p></div>
                        <div><p className="font-bold tabular-nums">{inr(b.sale)}</p><p className="text-[11px] text-muted">Sales</p></div>
                        <div><p className={`font-bold tabular-nums ${b.profit < 0 ? "text-red-600" : "text-green-700"}`}>{inr(b.profit)}</p><p className="text-[11px] text-muted">Est. profit</p></div>
                      </>
                    ) : (
                      <p className="col-span-3 text-xs text-muted">Bookings need a database update (0019_bookings.sql)</p>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3">
                <Metric type="visit" label="Meet" value={m.visits} target={m.target_visits * workingDays} />
                <Metric type="call" label="Call" value={m.calls} target={m.target_calls * workingDays} />
              </div>

              <p className="text-xs text-muted">
                Plan {completion == null ? "not used" : `${completion}% done (${m.items_done} of ${m.items_planned})`}
                {m.days_planned > 0 && ` · ${m.days_planned} day${m.days_planned === 1 ? "" : "s"} planned`}
                {m.converted > 0 && ` · ${m.converted} got business`}
                {m.new_clients > 0 && ` · ${m.new_clients} new clients`}
              </p>

              <div className="grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
                <div><p className="font-semibold tabular-nums">{m.clients_total}</p><p className="text-[11px] text-muted">Clients</p></div>
                <div><p className="font-semibold tabular-nums">{m.clients_top}</p><p className="text-[11px] text-muted">Top priority</p></div>
                <div><p className={`font-semibold tabular-nums ${m.untouched ? "text-red-700" : ""}`}>{m.untouched}</p><p className="text-[11px] text-muted">Untouched</p></div>
              </div>
              {flags.length > 0 && <p className="text-xs font-medium text-amber-800">{flags.join(" · ")}</p>}

              {p && (
                <div className="grid grid-cols-2 gap-2">
                  <Link href={`/admin/member/${m.member_id}/report?view=day&date=${reportDate ?? today}`} className="btn-secondary min-h-10 text-sm">
                    <CalendarDays size={16} /> Daily plan
                  </Link>
                  <Link href={`/admin/member/${m.member_id}/report?view=week&date=${weekStart ?? today}`} className="btn-secondary min-h-10 text-sm">
                    <CalendarRange size={16} /> Weekly plan
                  </Link>
                  <Link href={`/admin/member/${m.member_id}`} className="btn-secondary col-span-2 min-h-10 text-sm">
                    <UserRound size={16} /> Full profile, message or flag
                  </Link>
                </div>
              )}
            </>
          );
          return (
            <li key={m.member_id}>
              {p ? (
                // Just the name until it's tapped. The shared `name` closes the previous one when another opens.
                <details name="team-member" className="card group overflow-hidden">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 active:bg-bg [&::-webkit-details-marker]:hidden">
                    <span className="truncate font-semibold">{m.member_name}</span>
                    <ChevronDown size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-3 border-t border-line p-4">{body}</div>
                </details>
              ) : (
                <Link href={`/admin/member/${m.member_id}`} className="card block space-y-3 p-4 active:bg-bg">{body}</Link>
              )}
            </li>
          );
        })}
      </ul>
      {progress && (
        <div>
          <h2 className="mb-2 px-1 text-sm font-bold">Whole team</h2>
          <div className="space-y-2">
            {totals}
            {bookings !== undefined && <BookingsSummary b={teamBookings ?? null} profitLabel="Est. profit" />}
          </div>
        </div>
      )}
      <p className="text-center text-xs text-muted">Weekly target = daily target × {workingDays} working days.</p>
    </div>
  );
}
