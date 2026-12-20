"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { todayIST } from "@/lib/dates";
import { calcBooking, type LclDetails } from "@/lib/bookings";
import { calcLcl, OV_KEYS, TERMS, type OvKey, type Terms } from "@/lib/margin";
import { CONTAINER_TYPES, type ContainerType } from "@/lib/rates";
import { date, str, uuid, type ActionResult } from "@/lib/validate";

export interface BookingInput {
  id?: string | null;
  status: string;
  clientId?: string | null;
  clientName: string;
  direction: string;
  pol: string;
  pod: string;
  containerType: string;
  quantity: number;
  currency: string;
  exchangeRate: number;
  /** Containers only; LCL works these out from `lcl`. */
  buyRate?: number;
  sellRate?: number;
  otherCostInr?: number;
  otherSaleInr?: number;
  /** LCL: the margin sheet inputs. */
  lcl?: LclDetails | null;
  quoteDate?: string | null;
  bookedDate?: string | null;
  notes?: string | null;
}

function num(v: unknown, max = 1e9): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 10000) / 10000 : null;
}
/** Freight sell may be negative ("minus freight"). */
function signed(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && Math.abs(n) <= 1e6 ? Math.round(n * 10000) / 10000 : null;
}
const r2 = (v: number) => Math.round(v * 100) / 100;

function refresh() {
  revalidatePath("/bookings");
  revalidatePath("/reports");
}

/** Creates or updates a quote / booking. Sale, cost and profit are worked out here, not trusted from the phone. */
export async function saveBooking(input: BookingInput): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const today = todayIST();
  const status = input.status === "booked" ? "booked" : "quoted";
  const clientName = str(input.clientName, 200);
  const pol = str(input.pol, 100);
  const pod = str(input.pod, 100);
  const containerType = CONTAINER_TYPES.includes(input.containerType as ContainerType) ? (input.containerType as ContainerType) : null;
  const quantity = num(input.quantity, 100000);
  const currency = ["USD", "INR", "EUR"].includes(input.currency) ? input.currency : "USD";
  const exchangeRate = currency === "INR" ? 1 : num(input.exchangeRate, 100000);

  if (!clientName) return { error: "Enter the client." };
  if (!pol || !pod) return { error: "Enter POL and POD." };
  if (!containerType) return { error: "Pick LCL or a container size." };
  if (!quantity) return { error: containerType === "LCL" ? "Enter the CBM." : "Enter the number of containers." };
  if (!exchangeRate) return { error: "Enter the exchange rate." };

  let money: { buy_rate: number; sell_rate: number; other_cost_inr: number; other_sale_inr: number; sale_inr: number; cost_inr: number; profit_inr: number };
  let lcl: { terms: Terms; weight_kg: number; details: LclDetails } | null = null;

  if (containerType === "LCL") {
    const l = input.lcl;
    if (!l) return { error: "Fill in the margin sheet." };
    const ov: Partial<Record<OvKey, number>> = {};
    for (const k of OV_KEYS) {
      if (l.ov?.[k] == null) continue;
      const v = k === "freightSell" ? signed(l.ov[k]) : num(l.ov[k]);
      if (v == null) return { error: "Check the amounts." };
      ov[k] = v;
    }
    const details: LclDetails = {
      terms: TERMS.includes(l.terms) ? l.terms : "FOB",
      weightKg: num(l.weightKg, 1e7) ?? 0,
      shipments: Math.min(50, Math.max(1, Math.round(num(l.shipments, 50) ?? 1))),
      boxRate: num(l.boxRate, 1e7) ?? 0,
      boxCbm: num(l.boxCbm, 1000) || 70,
      markupPct: num(l.markupPct, 500) ?? 15,
      pickupBuy: num(l.pickupBuy, 1e7) ?? 0,
      ov,
    };
    const c = calcLcl({ ...details, pol, cbm: quantity, fx: exchangeRate });
    money = {
      buy_rate: c.buy.freightBuy,
      // The column can't hold a negative; the real figure (maybe minus freight) is in details.
      sell_rate: Math.max(0, c.sell.freightSell),
      other_cost_inr: r2(c.grandCost - c.buy.freightBuyTotal * exchangeRate),
      other_sale_inr: r2(c.grandSell - c.sell.freightSellTotal * exchangeRate),
      sale_inr: r2(c.grandSell),
      cost_inr: r2(c.grandCost),
      profit_inr: r2(c.profit),
    };
    lcl = { terms: details.terms, weight_kg: details.weightKg, details };
  } else {
    const buyRate = num(input.buyRate ?? 0);
    const sellRate = num(input.sellRate ?? 0);
    const otherCost = num(input.otherCostInr ?? 0);
    const otherSale = num(input.otherSaleInr ?? 0);
    if (buyRate == null || sellRate == null || otherCost == null || otherSale == null) return { error: "Check the rates and charges." };
    const c = calcBooking({ quantity, exchange_rate: exchangeRate, buy_rate: buyRate, sell_rate: sellRate, other_cost_inr: otherCost, other_sale_inr: otherSale });
    money = { buy_rate: buyRate, sell_rate: sellRate, other_cost_inr: otherCost, other_sale_inr: otherSale, sale_inr: r2(c.sale), cost_inr: r2(c.cost), profit_inr: r2(c.profit) };
  }

  const row = {
    status,
    client_id: uuid(input.clientId),
    client_name: clientName,
    direction: input.direction === "export" ? "export" : "import",
    pol,
    pod,
    container_type: containerType,
    quantity,
    currency,
    exchange_rate: exchangeRate,
    ...money,
    terms: lcl?.terms ?? null,
    weight_kg: lcl?.weight_kg ?? null,
    details: lcl?.details ?? null,
    quote_date: date(input.quoteDate) ?? today,
    booked_date: status === "booked" ? date(input.bookedDate) ?? today : null,
    notes: str(input.notes, 1000),
    updated_at: new Date().toISOString(),
  };

  const id = uuid(input.id);
  const { data, error } = id
    ? await supabase.from("bookings").update(row).eq("id", id).select("id").maybeSingle()
    : await supabase.from("bookings").insert(row).select("id").single();
  if (error) {
    if (error.code === "42P01") return { error: "Bookings need a database update (0019_bookings.sql)." };
    if (error.code === "PGRST204" || error.code === "42703") return { error: "Bookings need a database update (0020_booking_margin_sheet.sql)." };
    return { error: error.message };
  }
  if (!data) return { error: "That booking was not found." };
  refresh();
  return { ok: true, id: data.id };
}

/** Quote accepted: mark it booked today. */
export async function markBooked(bookingId: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const id = uuid(bookingId);
  if (!id) return { error: "Invalid booking." };
  const { error } = await supabase
    .from("bookings")
    .update({ status: "booked", booked_date: todayIST(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "quoted");
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

export async function deleteBooking(bookingId: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const id = uuid(bookingId);
  if (!id) return { error: "Invalid booking." };
  const { error } = await supabase.from("bookings").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}
