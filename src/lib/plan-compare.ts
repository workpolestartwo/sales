// Compares a salesperson's week plan with their day plans and what they actually logged.
// Used by management's reports. Pure functions over ReportData (no database calls).
import type { ActRow, ItemRow, ReportData } from "./reports";
import type { ActivityType, Outcome, Tier } from "./types";

export interface WeekPlanRow {
  plan_date: string;
  type: "visit" | "call";
  client_id: string;
  company: string;
  tier: Tier;
  area: string | null;
}

/** Everything management needs for one member: the report rows plus their week plan. */
export type MemberReportData = ReportData & { week: WeekPlanRow[] };

/** What became of one week-plan client on its planned day. */
export type WeekItemResult = "done" | "missed" | "left_out";

export interface DayComparison {
  /** Week-plan clients for this day and what happened to each. */
  weekItems: (WeekPlanRow & { result: WeekItemResult; outcome: Outcome | null })[];
  /** Day-plan items, each with its outcome if one was logged. */
  planItems: (ItemRow & { outcome: Outcome | null; fromWeek: boolean })[];
  /** Work logged that wasn't in the day plan. */
  unplanned: ActRow[];
  closedAt: string | null;
}

export function compareDay(date: string, d: MemberReportData): DayComparison {
  const plan = d.plans.find((p) => p.plan_date === date) ?? null;
  const items = plan ? d.items.filter((i) => i.plan_id === plan.id) : [];
  const acts = d.acts.filter((a) => a.activity_date === date);
  const week = d.week.filter((w) => w.plan_date === date);
  const weekIds = new Set(week.map((w) => w.client_id));

  const weekItems = week.map((w) => {
    const item = items.find((i) => i.client_id === w.client_id && i.status !== "dropped");
    const act = acts.find((a) => a.client_id === w.client_id);
    const result: WeekItemResult = item?.status === "done" || act ? "done" : item ? "missed" : "left_out";
    return { ...w, result, outcome: act?.outcome ?? null };
  });

  const planItems = items.map((i) => ({
    ...i,
    outcome: acts.find((a) => a.plan_item_id && a.plan_item_id === i.id)?.outcome ?? null,
    fromWeek: Boolean(i.client_id && weekIds.has(i.client_id)),
  }));

  return { weekItems, planItems, unplanned: acts.filter((a) => !a.plan_item_id), closedAt: plan?.closed_at ?? null };
}

export interface WeekDayRow {
  date: string;
  hasPlan: boolean;
  closed: boolean;
  weekPlanned: number;
  weekDone: number;
  dayPlanned: number;
  dayDone: number;
  actual: Record<ActivityType, number>;
}

export interface WeekComparison {
  days: WeekDayRow[];
  weekPlanned: number;
  /** Week-plan clients contacted on their planned day. */
  weekDoneOnDay: number;
  /** Week-plan clients contacted at any time that week. */
  weekDoneInWeek: number;
  /** Week-plan clients nobody contacted all week. */
  notContacted: WeekPlanRow[];
}

export function compareWeek(days: string[], d: MemberReportData): WeekComparison {
  const rows = days.map((date) => {
    const plan = d.plans.find((p) => p.plan_date === date);
    const items = plan ? d.items.filter((i) => i.plan_id === plan.id && i.status !== "dropped") : [];
    const actual: Record<ActivityType, number> = { visit: 0, call: 0, text: 0 };
    for (const a of d.acts) if (a.activity_date === date) actual[a.type]++;
    const cmp = compareDay(date, d);
    return {
      date,
      hasPlan: Boolean(plan && plan.status !== "draft"),
      closed: plan?.status === "closed",
      weekPlanned: cmp.weekItems.length,
      weekDone: cmp.weekItems.filter((w) => w.result === "done").length,
      dayPlanned: items.length,
      dayDone: items.filter((i) => i.status === "done").length,
      actual,
    };
  });

  const inRange = d.week.filter((w) => days.includes(w.plan_date));
  const contacted = new Set(d.acts.filter((a) => a.client_id && days.includes(a.activity_date)).map((a) => a.client_id!));
  return {
    days: rows,
    weekPlanned: inRange.length,
    weekDoneOnDay: rows.reduce((s, r) => s + r.weekDone, 0),
    weekDoneInWeek: inRange.filter((w) => contacted.has(w.client_id)).length,
    notContacted: inRange.filter((w) => !contacted.has(w.client_id)),
  };
}
