"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { addDays, todayIST, weekRange } from "@/lib/dates";
import { date, planType, uuid, type ActionResult } from "@/lib/validate";

/**
 * Saves the week plan for this week or next. Days already past are left as they were;
 * every day from today on is replaced by what was sent.
 */
export async function saveWeekPlan(input: { weekStart: string; items: { clientId: string; date: string; type: string }[] }): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  const today = todayIST();
  const thisWeek = weekRange(today).start;
  const weekStart = date(input.weekStart);
  if (!weekStart || (weekStart !== thisWeek && weekStart !== addDays(thisWeek, 7))) return { error: "You can plan this week or next week only." };
  if (!Array.isArray(input.items) || input.items.length > 500) return { error: "Invalid plan." };

  const lastDay = addDays(weekStart, 5); // Saturday
  const seen = new Set<string>();
  const items = [];
  for (const i of input.items) {
    const clientId = uuid(i.clientId);
    const day = date(i.date);
    const type = planType(i.type);
    if (!clientId || !day || !type || day < weekStart || day > lastDay || day < today || seen.has(clientId)) continue;
    seen.add(clientId);
    items.push({ owner_id: user.id, week_start: weekStart, plan_date: day, client_id: clientId, type });
  }

  // A client planned on a day that's already past keeps that slot; it can't be planned twice in a week.
  const { data: past } = await supabase.from("week_plan_items").select("client_id").eq("week_start", weekStart).lt("plan_date", today);
  const pastIds = new Set((past ?? []).map((p) => p.client_id as string));

  const { error: delError } = await supabase.from("week_plan_items").delete().eq("week_start", weekStart).gte("plan_date", today);
  if (delError) return { error: delError.message };

  const toInsert = items.filter((i) => !pastIds.has(i.client_id));
  if (toInsert.length > 0) {
    const { error } = await supabase.from("week_plan_items").insert(toInsert);
    if (error) return { error: error.message };
  }

  revalidatePath("/week");
  revalidatePath("/today");
  return { ok: true };
}
