import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween, formatDate } from "./dates";
import { areaDistance, areaKey, nearbyDistance } from "./areas";
import type { ActivityType, Client, Profile, Tier } from "./types";

export interface Suggestion {
  clientId: string;
  company: string;
  contactPerson: string | null;
  phone: string | null;
  area: string | null;
  tier: Tier;
  type: ActivityType;
  reason: string;
  source: "suggested" | "backlog";
  missCount: number;
  recommended: boolean;
  /** An untouched (stagnant) client offered for revival. Never pre-selected. */
  revive?: boolean;
  /** Not due, but in/near today's field area. Never pre-selected. */
  nearby?: boolean;
  /** Put on today in the member's week plan. Always pre-selected, channel as planned. */
  weekly?: boolean;
  /** Distance from today's field area, for ordering visits. */
  distanceKm?: number;
}

const REVIVE_PER_DAY = 5;
const NEARBY_PER_DAY = 8;
/** Clients further than this from today's area are not offered as "nearest". */
const NEAREST_MAX_KM = 20;

export interface SuggestionResult {
  focusArea: string | null;
  areas: { area: string; count: number }[];
  suggestions: Suggestion[];
}

const TIER_WEIGHT: Record<Tier, number> = { A: 3, B: 2, C: 1 };
// Texts are never planned: they are logged when they happen, but plans hold meetings and calls.
const DEFAULT_CHANNEL: Record<Tier, ActivityType> = { A: "visit", B: "call", C: "call" };
const UPGRADE: Record<ActivityType, ActivityType> = { text: "call", call: "visit", visit: "visit" };

type ClientRow = Pick<
  Client,
  "id" | "company" | "contact_person" | "phone" | "area" | "tier" | "status" | "next_due_date" | "next_follow_up" | "last_contact_date" | "last_meeting_date"
>;

export interface CarryOver {
  client: ClientRow;
  type: "visit" | "call";
  misses: number;
  lastPlanned: string;
}

/**
 * Clients from missed plan items (last 4 weeks) not contacted since, split in two:
 * - daily: missed once, on the last day with a plan. They come back the next day.
 * - weekly: missed again, or not done on the next planned day either. They leave the
 *   daily suggestions and come up in the week planner instead.
 */
export async function carryOver(supabase: SupabaseClient, today: string): Promise<{ daily: Map<string, CarryOver>; weekly: Map<string, CarryOver> }> {
  const since = addDays(today, -28);
  const [{ data: missed }, { data: plans }] = await Promise.all([
    supabase
      .from("plan_items")
      .select("client_id, type, day_plans!inner(plan_date), clients!inner(id, company, contact_person, phone, area, tier, status, next_due_date, next_follow_up, last_contact_date, last_meeting_date)")
      .eq("status", "missed")
      .gte("day_plans.plan_date", since)
      .lt("day_plans.plan_date", today),
    supabase.from("day_plans").select("plan_date").gte("plan_date", since).lt("plan_date", today),
  ]);
  const all = new Map<string, CarryOver>();
  for (const row of (missed ?? []) as unknown as { type: ActivityType; day_plans: { plan_date: string }; clients: ClientRow }[]) {
    const c = row.clients;
    if (c.status === "lost") continue;
    const type = row.type === "visit" ? "visit" : "call"; // older plans had texts
    const planDate = row.day_plans.plan_date;
    // Contacted since it was missed? Then it is no longer carried over.
    if (c.last_contact_date && c.last_contact_date >= planDate) continue;
    const e = all.get(c.id);
    if (!e) all.set(c.id, { client: c, type, misses: 1, lastPlanned: planDate });
    else {
      e.misses += 1;
      if (planDate > e.lastPlanned) {
        e.lastPlanned = planDate;
        e.type = type;
      }
    }
  }
  const planDates = ((plans ?? []) as { plan_date: string }[]).map((p) => p.plan_date);
  const daily = new Map<string, CarryOver>();
  const weekly = new Map<string, CarryOver>();
  for (const [id, e] of all) {
    const hadNextDay = planDates.some((d) => d > e.lastPlanned);
    (e.misses === 1 && !hadNextDay ? daily : weekly).set(id, e);
  }
  return { daily, weekly };
}

/**
 * Builds the morning suggestions for the Day Builder.
 *
 * 1. Backlog: clients missed on the last planned day (see carryOver). They come first and
 *    keep their channel. Missed twice, they move to the week planner and are left out here.
 * 2. Due clients: next_due_date <= today (follow-ups and contact cadence), ranked by
 *    tier weight and how overdue they are. Channel defaults by tier and is upgraded when
 *    a client is badly overdue.
 * 3. Visits are grouped around one focus area; visit candidates elsewhere become calls.
 *    Clients in or nearest to that area top up the meeting target.
 * 4. The top items up to the member's daily targets are pre-selected ("recommended").
 */
export async function buildSuggestions(
  supabase: SupabaseClient,
  today: string,
  profile: Profile,
  requestedArea?: string | null,
): Promise<SuggestionResult> {
  const lookahead = addDays(today, 3);

  const stagnantBefore = addDays(today, -(profile.stagnant_after_days ?? 60));
  const [{ data: due }, carried, { data: stagnant }, { data: around }, { data: weekPicks }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, company, contact_person, phone, area, tier, status, next_due_date, next_follow_up, last_contact_date, last_meeting_date")
      .neq("status", "lost")
      .lte("next_due_date", lookahead)
      .order("next_due_date", { ascending: true })
      .limit(500),
    carryOver(supabase, today),
    // Most valuable clients nobody has touched in a long time.
    supabase
      .from("clients")
      .select("id, company, contact_person, phone, area, tier, status, next_due_date, next_follow_up, last_contact_date, last_meeting_date, last_touch_date, total_shipments")
      .neq("status", "lost")
      .gt("value_score", 0)
      .eq("priority_pending", false)
      .or(`last_touch_date.is.null,last_touch_date.lt.${stagnantBefore}`)
      .order("value_score", { ascending: false })
      .limit(REVIVE_PER_DAY * 4),
    // Candidates for "Also nearby" (filtered by distance once today's area is known).
    supabase
      .from("clients")
      .select("id, company, contact_person, phone, area, tier, status, next_due_date, next_follow_up, last_contact_date, last_meeting_date, last_touch_date, value_score")
      .neq("status", "lost")
      .eq("priority_pending", false)
      .not("area", "is", null)
      .or(`last_meeting_date.is.null,last_meeting_date.lt.${addDays(today, -14)}`)
      .order("value_score", { ascending: false })
      .limit(3000),
    // Today's share of the week plan (empty if the member hasn't planned the week,
    // or if migration 0015 hasn't been run yet).
    supabase
      .from("week_plan_items")
      .select("type, clients!inner(id, company, contact_person, phone, area, tier, status, next_due_date, next_follow_up, last_contact_date, last_meeting_date)")
      .eq("plan_date", today),
  ]);

  // ---- Backlog ------------------------------------------------------------
  const backlog = carried.daily;
  // Missed twice: these wait for the week planner, unless planned for today in the week plan.
  const movedToWeek = carried.weekly;
  const all: (Suggestion & { rank: number })[] = [];
  for (const { client: c, type, misses, lastPlanned } of backlog.values()) {
    all.push({
      ...base(c),
      type,
      source: "backlog",
      missCount: misses,
      reason: `Missed on ${formatDate(lastPlanned, { weekday: "short", day: "numeric", month: "short" })}, carried over`,
      recommended: false,
      rank: 1000 + misses * 100 + TIER_WEIGHT[c.tier] * 10,
    });
  }

  // ---- Due clients --------------------------------------------------------
  for (const c of (due ?? []) as ClientRow[]) {
    if (backlog.has(c.id) || movedToWeek.has(c.id) || !c.next_due_date) continue;
    const overdue = daysBetween(c.next_due_date, today); // >0 overdue, <0 upcoming
    const lastTouch = maxDate(c.last_contact_date, c.last_meeting_date);
    let type: ActivityType = c.status === "prospect" ? "call" : DEFAULT_CHANNEL[c.tier];
    // Overdue by more than a full contact cycle: step up the channel (call → meet).
    if (overdue > (profile.contact_every_days ?? 7)) type = UPGRADE[type];

    let reason: string;
    if (c.next_follow_up && c.next_follow_up <= today) {
      reason = overdue > 0 ? `Follow-up was due ${overdue}d ago` : "Follow-up due today";
    } else if (!lastTouch) {
      reason = "Never contacted";
    } else if (overdue > 0) {
      reason = `Last contact ${daysBetween(lastTouch, today)}d ago, ${overdue}d overdue`;
    } else if (overdue === 0) {
      reason = `Due today, last contact ${daysBetween(lastTouch, today)}d ago`;
    } else {
      reason = `Due in ${-overdue}d`;
    }
    if (c.status === "prospect") reason = `Prospect · ${reason}`;

    all.push({
      ...base(c),
      type,
      source: "suggested",
      missCount: 0,
      reason,
      recommended: false,
      rank: TIER_WEIGHT[c.tier] * 10 + Math.max(-5, Math.min(overdue, 60)) + (c.next_follow_up && c.next_follow_up <= today ? 25 : 0),
    });
  }

  // ---- Week plan: today's clients from the member's own week plan ----------
  for (const w of (weekPicks ?? []) as unknown as { type: "visit" | "call"; clients: ClientRow }[]) {
    const c = w.clients;
    if (c.status === "lost") continue;
    const existing = all.find((s) => s.clientId === c.id);
    if (existing) {
      existing.weekly = true;
      existing.type = w.type;
      existing.reason = `In your week plan · ${existing.reason}`;
    } else {
      all.push({ ...base(c), type: w.type, source: "suggested", missCount: 0, reason: "In your week plan", recommended: false, weekly: true, rank: 900 });
    }
  }

  // ---- Revive: a few high-value untouched clients, offered but not ticked --
  const taken = new Set([...all.map((s) => s.clientId), ...movedToWeek.keys()]);
  let revived = 0;
  for (const c of (stagnant ?? []) as (ClientRow & { last_touch_date: string | null; total_shipments: number })[]) {
    if (revived >= REVIVE_PER_DAY || taken.has(c.id)) continue;
    revived++;
    all.push({
      ...base(c),
      type: "call",
      source: "suggested",
      missCount: 0,
      reason: `${c.last_touch_date ? `Untouched ${daysBetween(c.last_touch_date, today)}d` : "Never contacted"} · ${c.total_shipments} shipments`,
      recommended: false,
      revive: true,
      rank: -1000, // never pre-selected ahead of due clients
    });
  }

  // ---- Focus area for visits ---------------------------------------------
  // "Andheri", "Andheri (E)" and "andheri east" count as one area.
  const areaScore = new Map<string, { area: string; score: number; count: number }>();
  for (const s of all) {
    const key = areaKey(s.area);
    if (s.type !== "visit" || !key) continue;
    const entry = areaScore.get(key) ?? { area: s.area!.trim(), score: 0, count: 0 };
    entry.score += Math.max(s.rank, 1);
    entry.count += 1;
    areaScore.set(key, entry);
  }
  const areas = [...areaScore.values()].sort((a, b) => b.score - a.score);
  // The area most of today's week-plan meetings are in wins over the busiest area.
  const weekAreas = new Map<string, { area: string; count: number }>();
  for (const s of all) {
    const key = areaKey(s.area);
    if (!s.weekly || s.type !== "visit" || !key) continue;
    const e = weekAreas.get(key) ?? { area: s.area!.trim(), count: 0 };
    e.count++;
    weekAreas.set(key, e);
  }
  const weekArea = [...weekAreas.values()].sort((a, b) => b.count - a.count)[0]?.area;
  const focusArea = requestedArea?.trim() || weekArea || areas[0]?.area || null;

  // Visits in the focus area or a nearby one stay visits (ordered by distance);
  // anything further away becomes a call for today.
  for (const s of all) {
    if (s.type !== "visit") continue;
    if (s.source === "backlog") { // missed yesterday: keep it as planned, just order by distance
      const d = areaDistance(focusArea, s.area);
      if (d != null) s.distanceKm = d;
      continue;
    }
    const d = nearbyDistance(focusArea, s.area);
    if (s.weekly) { // planned as a meeting for today: keep it, just order by distance
      if (d != null) s.distanceKm = d;
      continue;
    }
    if (d == null) {
      s.type = "call";
      s.reason += " · not near today's area, call instead";
    } else {
      s.distanceKm = d;
      if (d > 0) s.reason += ` · ~${Math.max(1, Math.round(d))} km from ${focusArea}`;
    }
  }

  // ---- Also nearby: clients in today's area, then the nearest ones ---------
  // Not due yet and not already suggested, not visited in 2+ weeks. Same area first,
  // then by distance; they top up the meeting target if the due list is short.
  if (focusArea) {
    const already = new Set([...all.map((s) => s.clientId), ...movedToWeek.keys()]);
    const want = Math.max(NEARBY_PER_DAY, profile.target_visits * 2);
    const picks = ((around ?? []) as (ClientRow & { last_touch_date: string | null })[])
      .filter((c) => !already.has(c.id))
      .map((c) => ({ c, d: areaDistance(focusArea, c.area) }))
      .filter((x): x is { c: ClientRow & { last_touch_date: string | null }; d: number } => x.d != null && x.d <= NEAREST_MAX_KM)
      .sort((a, b) => a.d - b.d) // stable: same distance keeps the most valuable first
      .slice(0, want);
    for (const { c, d } of picks) {
      const last = maxDate(c.last_contact_date, c.last_meeting_date);
      all.push({
        ...base(c),
        type: "visit",
        source: "suggested",
        missCount: 0,
        reason: `${d > 0 ? `~${Math.max(1, Math.round(d))} km from ${focusArea} · ` : ""}${last ? `last contact ${daysBetween(last, today)}d ago` : "never contacted"}`,
        recommended: false,
        nearby: true,
        distanceKm: d,
        rank: -500,
      });
    }
  }

  // ---- Pre-select up to targets ------------------------------------------
  all.sort((a, b) => b.rank - a.rank);
  const caps: Record<ActivityType, number> = {
    visit: profile.target_visits,
    call: profile.target_calls,
    text: 0,
  };
  const used: Record<ActivityType, number> = { visit: 0, call: 0, text: 0 };
  // Week-plan picks are always ticked and use up the targets first.
  for (const s of all) {
    if (!s.weekly) continue;
    s.recommended = true;
    used[s.type] += 1;
  }
  // Then: yesterday's misses, the rest by urgency, but meetings nearest to today's area first.
  const order = (s: Suggestion & { rank: number }) => (s.source === "backlog" ? 0 : 1);
  const visitsFirst = [
    ...all.filter((s) => s.type === "visit").sort((a, b) => order(a) - order(b) || (a.distanceKm ?? 99) - (b.distanceKm ?? 99) || b.rank - a.rank),
    ...all.filter((s) => s.type !== "visit"),
  ];
  for (const s of visitsFirst) {
    if (s.revive || s.nearby || s.weekly) continue;
    if (used[s.type] < caps[s.type]) {
      s.recommended = true;
      used[s.type] += 1;
    }
  }
  // Meeting target still not met: tick the closest "nearby" clients.
  for (const s of all.filter((x) => x.nearby).sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99))) {
    if (used.visit >= caps.visit) break;
    s.recommended = true;
    used.visit += 1;
  }

  return {
    focusArea,
    areas: areas.map(({ area, count }) => ({ area, count })),
    suggestions: all.map((s) => {
      const { rank, ...rest } = s;
      void rank;
      return rest;
    }),
  };
}

function base(c: ClientRow) {
  return {
    clientId: c.id,
    company: c.company,
    contactPerson: c.contact_person,
    phone: c.phone,
    area: c.area,
    tier: c.tier,
  };
}

function maxDate(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}
