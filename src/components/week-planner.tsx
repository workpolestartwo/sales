"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Plus, Sparkles, X } from "lucide-react";
import { saveWeekPlan } from "@/app/actions/week";
import { areaKey } from "@/lib/areas";
import type { ClientOption } from "@/lib/data";
import { formatDate } from "@/lib/dates";
import type { Tier } from "@/lib/types";
import { LazyClientPicker } from "./lazy-client-picker";
import { Sheet, TYPE_NAMES } from "./log-sheet";
import { Empty, TierBadge, TierLegend, TypeIcon, tierStripe } from "./ui";

type PlanKind = "visit" | "call";

export interface WeekRow {
  clientId: string;
  company: string;
  area: string | null;
  tier: Tier;
  type: PlanKind;
  /** The day it's planned for, or null while unscheduled. */
  date: string | null;
  reason: string;
  /** Missed again in the daily plans and moved here. */
  carried?: boolean;
}

const UNSCHEDULED = "unscheduled";

/** Spread a week's clients across Mon–Sat, then save. Each morning's plan starts from that day. */
export function WeekPlanner({
  weekStart,
  days,
  today,
  rows: initial,
  targets,
}: {
  weekStart: string;
  days: string[];
  today: string;
  rows: WeekRow[];
  targets: Record<PlanKind, number>;
}) {
  const [rows, setRows] = useState(initial);
  const editable = days.filter((d) => d >= today);
  const [tab, setTab] = useState<string>(() =>
    initial.some((r) => r.date) ? (editable[0] ?? days[0]) : UNSCHEDULED,
  );
  const [adding, setAdding] = useState(false);
  const [addType, setAddType] = useState<PlanKind>("call");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const counts = useMemo(() => {
    const c: Record<string, Record<PlanKind, number>> = {};
    for (const d of days) c[d] = { visit: 0, call: 0 };
    for (const r of rows) if (r.date && c[r.date]) c[r.date][r.type]++;
    return c;
  }, [rows, days]);
  const unscheduled = rows.filter((r) => !r.date);
  const planned = rows.length - unscheduled.length;
  const locked = (d: string | null) => d != null && d < today;

  const update = (id: string, patch: Partial<WeekRow>) => {
    setMessage(null);
    setRows((rs) => rs.map((r) => (r.clientId === id ? { ...r, ...patch } : r)));
  };
  const remove = (id: string) => {
    setMessage(null);
    setRows((rs) => rs.filter((r) => r.clientId !== id));
  };

  function addClient(c: ClientOption) {
    const date = tab !== UNSCHEDULED && !locked(tab) ? tab : null;
    setMessage(null);
    setRows((rs) => [
      { clientId: c.id, company: c.company, area: c.area, tier: c.tier, type: addType, date, reason: "Added by you" },
      ...rs.filter((r) => r.clientId !== c.id),
    ]);
    setAdding(false);
  }

  /**
   * Fills the open days with unscheduled clients, up to the daily targets:
   * meetings in the same area go on the same day, calls are spread evenly, most urgent first.
   */
  function autoFill() {
    if (editable.length === 0) return;
    const load: Record<string, Record<PlanKind, number>> = {};
    for (const d of editable) load[d] = { ...counts[d] };
    const assign = new Map<string, string>();
    const lightest = (kind: PlanKind) =>
      editable.filter((d) => load[d][kind] < targets[kind]).sort((a, b) => load[a][kind] - load[b][kind])[0];

    // Meetings: biggest area first, each area on the day with the fewest meetings so far.
    const groups = new Map<string, WeekRow[]>();
    for (const r of unscheduled.filter((r) => r.type === "visit")) {
      const k = areaKey(r.area) ?? "";
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    for (const group of [...groups.values()].sort((a, b) => b.length - a.length)) {
      for (const r of group) {
        const sameDay = [...assign.entries()].find(([id]) => group.some((g) => g.clientId === id))?.[1];
        const day = sameDay && load[sameDay].visit < targets.visit ? sameDay : lightest("visit");
        if (!day) break;
        assign.set(r.clientId, day);
        load[day].visit++;
      }
    }
    // Calls: in order of urgency, onto the day with the fewest calls.
    for (const r of unscheduled.filter((r) => r.type === "call")) {
      const day = lightest("call");
      if (!day) break;
      assign.set(r.clientId, day);
      load[day].call++;
    }

    setRows((rs) => rs.map((r) => (assign.has(r.clientId) ? { ...r, date: assign.get(r.clientId)! } : r)));
    const left = unscheduled.length - assign.size;
    setMessage({ ok: true, text: `${assign.size} clients placed across the week${left > 0 ? `; ${left} left unscheduled (days are full up to your targets)` : ""}. Check it, then save.` });
  }

  function save() {
    setMessage(null);
    start(async () => {
      const res = await saveWeekPlan({
        weekStart,
        items: rows.filter((r) => r.date && !locked(r.date)).map((r) => ({ clientId: r.clientId, date: r.date!, type: r.type })),
      });
      if (res.error) setMessage({ ok: false, text: res.error });
      else {
        setMessage({ ok: true, text: "Week saved. Each morning, Build your day starts with that day's clients ticked." });
      }
    });
  }

  const list = (tab === UNSCHEDULED ? unscheduled : rows.filter((r) => r.date === tab)).slice().sort(
    (a, b) => (a.type === b.type ? (a.area ?? "~").localeCompare(b.area ?? "~") : a.type === "visit" ? -1 : 1),
  );
  const dayLabel = (d: string) => formatDate(d, { weekday: "short", day: "numeric" });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {planned} planned · {unscheduled.length} due this week not yet placed. Daily targets: {targets.visit} meetings, {targets.call} calls.
      </p>

      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => (
          <button
            key={d}
            onClick={() => setTab(d)}
            className={`flex min-h-16 flex-col items-center justify-center rounded-xl border text-xs ${tab === d ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface"} ${locked(d) ? "opacity-50" : ""}`}
          >
            <span className="font-semibold">{formatDate(d, { weekday: "short" })}</span>
            <span className="text-[11px]">{formatDate(d, { day: "numeric" })}</span>
            <span className="mt-0.5 text-[10px] tabular-nums">{counts[d].visit}·{counts[d].call}</span>
          </button>
        ))}
        <button
          onClick={() => setTab(UNSCHEDULED)}
          className={`flex min-h-16 flex-col items-center justify-center rounded-xl border text-xs ${tab === UNSCHEDULED ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface"}`}
        >
          <span className="font-semibold">To place</span>
          <span className="mt-0.5 text-[11px] tabular-nums">{unscheduled.length}</span>
        </button>
      </div>
      <p className="-mt-2 text-[11px] text-muted">Numbers under each day: meetings · calls.</p>

      <div className="flex gap-2">
        <button className="btn-secondary flex-1" disabled={unscheduled.length === 0 || editable.length === 0} onClick={autoFill}>
          <Sparkles size={16} /> Auto-fill week
        </button>
        <button className="btn-secondary flex-1" onClick={() => setAdding(true)}><Plus size={16} /> Add a client</button>
      </div>

      {rows.length > 0 && <TierLegend />}

      <section>
        <h2 className="mb-2 px-1 text-sm font-bold">
          {tab === UNSCHEDULED ? `Not placed yet · ${list.length}` : `${formatDate(tab, { weekday: "long", day: "numeric", month: "short" })} · ${list.length}`}
          {locked(tab) && <span className="font-normal text-muted"> (past, can&apos;t change)</span>}
        </h2>
        {list.length === 0 ? (
          <Empty title={tab === UNSCHEDULED ? "Everyone due this week is placed" : "Nothing planned for this day"}>
            {tab === UNSCHEDULED ? "Add more clients if you like, or save your week." : "Pick clients from \"To place\", use Auto-fill, or add a client."}
          </Empty>
        ) : (
          <ul className="card divide-y divide-line overflow-hidden">
            {list.map((r) => (
              <li key={r.clientId} className={`flex items-center gap-2 px-3 py-3 ${tierStripe(r.tier)}`}>
                <TierBadge tier={r.tier} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.company}</p>
                  <p className={`truncate text-xs ${r.carried ? "font-medium text-red-600" : "text-muted"}`}>{r.area ? `${r.area} · ` : ""}{r.reason}</p>
                </div>
                {locked(r.date) ? (
                  <span className="flex items-center gap-1 text-xs text-muted"><TypeIcon type={r.type} size={14} /> {TYPE_NAMES[r.type]}</span>
                ) : (
                  <>
                    <button
                      onClick={() => update(r.clientId, { type: r.type === "visit" ? "call" : "visit" })}
                      className="flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-line px-2 text-xs font-semibold"
                      aria-label={`Change to ${r.type === "visit" ? "Call" : "Meeting"}`}
                    >
                      <TypeIcon type={r.type} size={14} /> {TYPE_NAMES[r.type]}
                    </button>
                    <select
                      value={r.date ?? ""}
                      onChange={(e) => update(r.clientId, { date: e.target.value || null })}
                      className="min-h-9 shrink-0 rounded-lg border border-line bg-surface px-1 text-xs font-semibold"
                      aria-label="Day"
                    >
                      <option value="">Day…</option>
                      {editable.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
                    </select>
                    {r.reason === "Added by you" && (
                      <button aria-label="Remove" className="grid size-8 shrink-0 place-items-center rounded-full text-muted" onClick={() => remove(r.clientId)}>
                        <X size={16} />
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-line bg-surface/95 p-3 backdrop-blur">
        <div className="mx-auto max-w-xl">
          {message && <p className={`mb-2 text-sm ${message.ok ? "text-emerald-700" : "text-red-600"}`}>{message.text}</p>}
          <button className="btn-primary w-full" disabled={pending || editable.length === 0} onClick={save}>
            <Check size={18} /> {pending ? "Saving…" : `Save week · ${planned} ${planned === 1 ? "client" : "clients"}`}
          </button>
        </div>
      </div>

      {adding && (
        <Sheet title={tab !== UNSCHEDULED && !locked(tab) ? `Add to ${dayLabel(tab)}` : "Add to this week"} onClose={() => setAdding(false)}>
          <div className="mb-3 grid grid-cols-2 gap-2">
            {(["visit", "call"] as PlanKind[]).map((t) => (
              <button key={t} className="chip justify-center gap-1.5" data-on={addType === t} onClick={() => setAddType(t)}>
                <TypeIcon type={t} /> {TYPE_NAMES[t]}
              </button>
            ))}
          </div>
          <LazyClientPicker onPick={addClient} exclude={rows.filter((r) => r.date).map((r) => r.clientId)} />
        </Sheet>
      )}
    </div>
  );
}
