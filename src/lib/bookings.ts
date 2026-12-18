import type { ContainerType, Currency, Direction } from "./rates";
import type { LclInput, Terms } from "./margin";

/** What the LCL calculator keeps for a quote, so it opens again exactly as saved. */
export type LclDetails = Omit<LclInput, "pol" | "cbm" | "fx">;

export type BookingStatus = "quoted" | "booked";

export interface Booking {
  id: string;
  status: BookingStatus;
  client_id: string | null;
  client_name: string;
  direction: Direction;
  pol: string;
  pod: string;
  container_type: ContainerType;
  quantity: number;
  currency: Currency;
  exchange_rate: number;
  buy_rate: number;
  sell_rate: number;
  other_cost_inr: number;
  other_sale_inr: number;
  sale_inr: number;
  cost_inr: number;
  profit_inr: number;
  quote_date: string;
  booked_date: string | null;
  notes: string | null;
  terms: Terms | null;
  weight_kg: number | null;
  details: LclDetails | null;
}

export const BOOKING_COLS =
  "id, status, client_id, client_name, direction, pol, pod, container_type, quantity, currency, exchange_rate, buy_rate, sell_rate, other_cost_inr, other_sale_inr, sale_inr, cost_inr, profit_inr, quote_date, booked_date, notes, terms, weight_kg, details";

/** Numbers come back from Postgres as strings; make them numbers. */
export function toBooking(row: Record<string, unknown>): Booking {
  const n = (k: string) => Number(row[k] ?? 0);
  return {
    ...(row as unknown as Booking),
    quantity: n("quantity"), exchange_rate: n("exchange_rate"), buy_rate: n("buy_rate"), sell_rate: n("sell_rate"),
    other_cost_inr: n("other_cost_inr"), other_sale_inr: n("other_sale_inr"),
    sale_inr: n("sale_inr"), cost_inr: n("cost_inr"), profit_inr: n("profit_inr"),
    weight_kg: row.weight_kg == null ? null : n("weight_kg"),
  };
}

/** Containers (FCL): rate × quantity × exchange rate, plus other charges in rupees. */
export function calcBooking(b: Pick<Booking, "quantity" | "exchange_rate" | "buy_rate" | "sell_rate" | "other_cost_inr" | "other_sale_inr">) {
  const fx = b.exchange_rate || 0;
  const sale = b.sell_rate * b.quantity * fx + b.other_sale_inr;
  const cost = b.buy_rate * b.quantity * fx + b.other_cost_inr;
  const profit = sale - cost;
  return { sale, cost, profit, marginPct: cost > 0 ? (profit / cost) * 100 : 0 };
}

/** ₹12,34,567 (no paise). */
export function inr(amount: number): string {
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(amount))}`;
}

/** Sales, profit and counts for a list of bookings. */
export function bookingTotals(rows: { status: string; sale_inr: number | string; profit_inr: number | string }[]) {
  const booked = rows.filter((r) => r.status === "booked");
  const sale = booked.reduce((s, r) => s + Number(r.sale_inr), 0);
  const profit = booked.reduce((s, r) => s + Number(r.profit_inr), 0);
  const cost = sale - profit;
  return { booked: booked.length, quoted: rows.length - booked.length, sale, profit, marginPct: cost > 0 ? (profit / cost) * 100 : 0 };
}

export interface PeriodBookings {
  quotes: number;
  booked: number;
  sale: number;
  profit: number;
  marginPct: number;
}

/** Quotes made (by quote date) and bookings made (by booked date) between start and end. */
export function periodBookings(
  rows: { status: string; quote_date: string; booked_date: string | null; sale_inr: number | string; profit_inr: number | string }[],
  start: string,
  end: string,
): PeriodBookings {
  const quotes = rows.filter((r) => r.quote_date >= start && r.quote_date <= end).length;
  const booked = rows.filter((r) => r.status === "booked" && r.booked_date && r.booked_date >= start && r.booked_date <= end);
  const sale = booked.reduce((s, r) => s + Number(r.sale_inr), 0);
  const profit = booked.reduce((s, r) => s + Number(r.profit_inr), 0);
  const cost = sale - profit;
  return { quotes, booked: booked.length, sale, profit, marginPct: cost > 0 ? (profit / cost) * 100 : 0 };
}

/** PostgREST filter: quoted or booked between start and end. */
export const inPeriod = (start: string, end: string) =>
  `and(quote_date.gte.${start},quote_date.lte.${end}),and(booked_date.gte.${start},booked_date.lte.${end})`;
