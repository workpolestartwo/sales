import Link from "next/link";
import { CheckCircle2, CircleDashed, CircleSlash, XCircle } from "lucide-react";
import { formatDate } from "@/lib/dates";
import type { DayComparison, WeekComparison, WeekItemResult } from "@/lib/plan-compare";
import type { ReportData } from "@/lib/reports";
import { outcomeLabel, TYPE_NAMES, type ItemStatus } from "@/lib/types";
import { Empty, TierBadge, TypeIcon } from "./ui";

const time = (ts: string) =>
  new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(ts));

/** Whether the salesperson has ended the day, so management knows if the numbers are final. */
export function DayStatus({ plan, name, isToday }: { plan: ReportData["plans"][number] | null; name: string; isToday: boolean }) {
  let text: string;
  let tone: string;
  if (!plan || plan.status === "draft") {
    text = isToday ? `${name} hasn't made a plan today yet.` : `${name} made no plan this day.`;
    tone = "bg-slate-100 text-slate-700";
  } else if (plan.status === "closed") {
    text = plan.auto_closed
      ? `${name} didn't end the day; it closed automatically${plan.closed_at ? ` at ${time(plan.closed_at)}` : ""}. Final numbers.`
      : `${name} ended the day${plan.closed_at ? ` at ${time(plan.closed_at)}` : ""}. Final numbers.`;
    tone = "bg-emerald-50 text-emerald-900";
  } else {
    text = `${name} hasn't ended the day yet. Numbers so far; the report is final once they end it, or at 11:59 pm.`;
    tone = "bg-amber-50 text-amber-900";
  }
  return <p className={`rounded-2xl p-3 text-sm ${tone}`}>{text}</p>;
}

const ITEM_ICON: Record<ItemStatus, React.ReactNode> = {
  done: <CheckCircle2 size={18} className="text-emerald-600" />,
  missed: <XCircle size={18} className="text-red-600" />,
  planned: <CircleDashed size={18} className="text-amber-600" />,
  dropped: <CircleSlash size={18} className="text-muted" />,
};
const ITEM_WORD: Record<ItemStatus, string> = { done: "Done", missed: "Missed", planned: "Still open", dropped: "Dropped" };

const WEEK_ICON: Record<WeekItemResult, React.ReactNode> = {
  done: <CheckCircle2 size={18} className="text-emerald-600" />,
  missed: <XCircle size={18} className="text-red-600" />,
  left_out: <CircleSlash size={18} className="text-amber-600" />,
};
const WEEK_WORD: Record<WeekItemResult, string> = { done: "Done", missed: "In day plan, not done", left_out: "Left out of day plan" };

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 px-1">
        <h2 className="text-sm font-bold">{title}</h2>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** One day: the week plan for that day, the day plan item by item, and unplanned work. */
export function DayVsPlans({ cmp, name }: { cmp: DayComparison; name: string }) {
  const w = cmp.weekItems;
  const wDone = w.filter((x) => x.result === "done").length;
  return (
    <div className="space-y-5">
      <Section
        title={`Week plan for this day · ${wDone} of ${w.length} done`}
        hint={w.length ? `Clients ${name} planned for this day when planning the week.` : undefined}
      >
        {w.length === 0 ? (
          <Empty title="Nothing in the week plan for this day">{name} either didn&apos;t plan the week or left this day empty.</Empty>
        ) : (
          <ul className="card divide-y divide-line overflow-hidden">
            {w.map((x) => (
              <li key={x.client_id} className="flex items-center gap-3 px-3 py-2.5">
                {WEEK_ICON[x.result]}
                <TierBadge tier={x.tier} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{x.company}</p>
                  <p className="truncate text-xs text-muted">
                    {TYPE_NAMES[x.type]}{x.area ? ` · ${x.area}` : ""} · {WEEK_WORD[x.result]}
                    {x.outcome ? ` · ${outcomeLabel(x.type, x.outcome)}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Day plan · ${cmp.planItems.filter((i) => i.status === "done").length} of ${cmp.planItems.filter((i) => i.status !== "dropped").length} done`}>
        {cmp.planItems.length === 0 ? (
          <Empty title="No day plan" />
        ) : (
          <ul className="card divide-y divide-line overflow-hidden">
            {cmp.planItems.map((i, n) => (
              <li key={i.id ?? n} className="flex items-center gap-3 px-3 py-2.5">
                {ITEM_ICON[i.status]}
                {i.clients && <TierBadge tier={i.clients.tier} />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{i.clients?.company ?? "Client"}</p>
                  <p className="truncate text-xs text-muted">
                    {TYPE_NAMES[i.type]} · {ITEM_WORD[i.status]}
                    {i.outcome ? ` · ${outcomeLabel(i.type, i.outcome)}` : ""}
                    {i.fromWeek ? " · from week plan" : i.added_after_confirm ? " · added during the day" : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {cmp.unplanned.length > 0 && (
        <Section title={`Unplanned work · ${cmp.unplanned.length}`} hint="Logged but not in the day plan.">
          <ul className="card divide-y divide-line overflow-hidden">
            {cmp.unplanned.map((a, n) => (
              <li key={n} className="flex items-start gap-3 px-3 py-2.5">
                <span className="mt-0.5 text-muted"><TypeIcon type={a.type} size={16} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{a.company ?? "New contact"}{a.is_cold ? " (cold)" : ""}</p>
                  <p className="text-xs text-muted">
                    {TYPE_NAMES[a.type]} · {outcomeLabel(a.type, a.outcome)}{a.created_at ? ` · ${time(a.created_at)}` : ""}
                  </p>
                  {a.notes && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{a.notes}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** One week: week plan vs day plans vs what was logged, day by day. */
export function WeekVsPlan({ cmp, memberId, today, name }: { cmp: WeekComparison; memberId: string; today: string; name: string }) {
  return (
    <div className="space-y-5">
      <section className="card space-y-1 p-4">
        <p className="text-sm font-semibold">Week plan</p>
        {cmp.weekPlanned === 0 ? (
          <p className="text-sm text-muted">{name} didn&apos;t make a week plan for this week.</p>
        ) : (
          <p className="text-sm text-muted">
            {cmp.weekPlanned} clients planned. <b className="text-ink">{cmp.weekDoneOnDay}</b> contacted on the planned day,{" "}
            <b className="text-ink">{cmp.weekDoneInWeek}</b> during the week.
          </p>
        )}
      </section>

      <section className="card overflow-hidden">
        <table className="w-full text-sm tabular-nums">
          <thead className="bg-bg text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Day</th>
              <th className="px-2 py-2 text-right font-medium">Week plan</th>
              <th className="px-2 py-2 text-right font-medium">Day plan</th>
              <th className="px-2 py-2 text-right font-medium">M</th>
              <th className="px-3 py-2 text-right font-medium">C</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {cmp.days.map((d) => (
              <tr key={d.date} className={d.date > today ? "text-muted" : ""}>
                <td className="px-3 py-2.5">
                  {d.date <= today ? (
                    <Link href={`/admin/member/${memberId}/report?view=day&date=${d.date}`} className="font-medium text-brand">
                      {formatDate(d.date, { weekday: "short", day: "numeric" })}
                    </Link>
                  ) : (
                    formatDate(d.date, { weekday: "short", day: "numeric" })
                  )}
                  {d.hasPlan && !d.closed && d.date <= today && <span className="ml-1 text-[10px] text-amber-700">open</span>}
                </td>
                <td className="px-2 py-2.5 text-right">{d.weekPlanned ? `${d.weekDone}/${d.weekPlanned}` : "—"}</td>
                <td className="px-2 py-2.5 text-right">{d.hasPlan ? `${d.dayDone}/${d.dayPlanned}` : "—"}</td>
                <td className="px-2 py-2.5 text-right">{d.actual.visit}</td>
                <td className="px-3 py-2.5 text-right">{d.actual.call}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line px-3 py-2 text-[11px] text-muted">
          Week plan and Day plan = done / planned. M / C = meetings and calls actually logged. Tap a day for its full report.
        </p>
      </section>

      {cmp.notContacted.length > 0 && (
        <Section title={`In the week plan but not contacted · ${cmp.notContacted.length}`}>
          <ul className="card divide-y divide-line overflow-hidden">
            {cmp.notContacted.map((w) => (
              <li key={w.client_id} className="flex items-center gap-3 px-3 py-2.5">
                <TierBadge tier={w.tier} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{w.company}</p>
                  <p className="truncate text-xs text-muted">{TYPE_NAMES[w.type]} planned {formatDate(w.plan_date, { weekday: "short", day: "numeric" })}{w.area ? ` · ${w.area}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
