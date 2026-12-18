import Link from "next/link";
import { ChevronDown, Plus } from "lucide-react";
import { getSalesSession } from "@/lib/data";
import { formatDate, todayIST } from "@/lib/dates";
import { BOOKING_COLS, bookingTotals, inr, toBooking } from "@/lib/bookings";
import { CONTAINER_LABELS, money } from "@/lib/rates";
import { calcLcl } from "@/lib/margin";
import type { Booking } from "@/lib/bookings";
import { BookingActions } from "@/components/booking-actions";
import { Empty, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab === "booked" ? "booked" : "quotes";
  const { supabase } = await getSalesSession();
  const today = todayIST();
  const monthStart = today.slice(0, 8) + "01";

  const [list, month, quotesOpen] = await Promise.all([
    supabase
      .from("bookings")
      .select(BOOKING_COLS)
      .eq("status", tab === "booked" ? "booked" : "quoted")
      .order(tab === "booked" ? "booked_date" : "quote_date", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(200),
    supabase.from("bookings").select("status, sale_inr, profit_inr").eq("status", "booked").gte("booked_date", monthStart).lte("booked_date", today),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("status", "quoted"),
  ]);
  const setupNeeded = Boolean(list.error);
  const rows = (list.data ?? []).map(toBooking);
  const t = bookingTotals(month.data ?? []);

  return (
    <>
      <PageHeader
        title="Bookings"
        subtitle="Quotes and final bookings"
        action={<Link href="/bookings/new" className="btn-primary min-h-10 px-3 text-sm"><Plus size={18} /> Quote</Link>}
      />
      <div className="space-y-4 p-4">
        {setupNeeded ? (
          <div className="card p-4 text-sm">
            <p className="font-semibold">Bookings need a database update</p>
            <p className="mt-1 text-muted">Run <code>supabase/migrations/0019_bookings.sql</code> and <code>0020_booking_margin_sheet.sql</code> in the Supabase SQL Editor, then reload this page.</p>
          </div>
        ) : (
          <>
            <section className="card p-4">
              <p className="text-xs font-medium text-muted">Booked this month</p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div><p className="text-lg font-bold tabular-nums">{t.booked}</p><p className="text-[11px] text-muted">Bookings</p></div>
                <div><p className="text-lg font-bold tabular-nums">{inr(t.sale)}</p><p className="text-[11px] text-muted">Sales</p></div>
                <div>
                  <p className={`text-lg font-bold tabular-nums ${t.profit < 0 ? "text-red-600" : "text-green-700"}`}>{inr(t.profit)}</p>
                  <p className="text-[11px] text-muted">Profit{t.sale > 0 ? ` · ${t.marginPct.toFixed(1)}%` : ""}</p>
                </div>
              </div>
            </section>

            <div className="grid grid-cols-2 gap-1 rounded-xl bg-line/60 p-1">
              {([["quotes", `Quotes${quotesOpen.count ? ` · ${quotesOpen.count}` : ""}`], ["booked", "Bookings"]] as const).map(([key, label]) => (
                <Link key={key} href={`/bookings?tab=${key}`} className={`flex min-h-10 items-center justify-center rounded-lg text-sm font-semibold ${tab === key ? "bg-surface shadow-sm" : "text-muted"}`}>
                  {label}
                </Link>
              ))}
            </div>

            {rows.length === 0 ? (
              <Empty title={tab === "booked" ? "No bookings yet" : "No open quotes"}>
                {tab === "booked" ? "When a client confirms a quote, tap Booked on it, or make a Final booking straight away." : "Tap + Quote to work out a price and margin."}
              </Empty>
            ) : (
              <ul className="card divide-y divide-line overflow-hidden">
                {rows.map((b) => {
                  const unit = b.container_type === "LCL" ? "CBM" : "container";
                  return (
                    <li key={b.id}>
                      <details name="booking" className="group">
                        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 active:bg-bg [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{b.client_name}</span>
                          <span className="max-w-[45%] shrink-0 truncate text-right text-xs text-muted">{b.pol} → {b.pod}</span>
                          <ChevronDown size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="space-y-3 border-t border-line bg-bg/50 p-4 text-sm">
                          <p className="text-xs text-muted">
                            {b.direction === "import" ? "Import" : "Export"} · {b.terms ? `${b.terms} · ` : ""}{b.quantity} {b.container_type === "LCL" ? "CBM" : `× ${CONTAINER_LABELS[b.container_type]}`}
                            {b.weight_kg ? ` · ${b.weight_kg} kg` : ""} ·{" "}
                            {b.status === "booked" && b.booked_date ? `booked ${formatDate(b.booked_date)}` : `quoted ${formatDate(b.quote_date)}`}
                          </p>
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                            <span className="text-muted">{b.details ? "Freight buy" : "Buy"} / {unit}</span><span className="text-right tabular-nums">{money(b.buy_rate, b.currency)}</span>
                            <span className="text-muted">{b.details ? "Freight sell" : "Quoted"} / {unit}</span><span className="text-right tabular-nums">{freightSellText(b)}</span>
                            {b.currency !== "INR" && (<><span className="text-muted">Exchange rate</span><span className="text-right tabular-nums">₹{b.exchange_rate}</span></>)}
                            {b.details ? (
                              <><span className="text-muted">Grand cost / sell</span><span className="text-right tabular-nums">{inr(b.cost_inr)} / {inr(b.sale_inr)}</span></>
                            ) : (b.other_cost_inr > 0 || b.other_sale_inr > 0) && (
                              <><span className="text-muted">Other cost / billed</span><span className="text-right tabular-nums">{inr(b.other_cost_inr)} / {inr(b.other_sale_inr)}</span></>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface p-3 text-center">
                            <div><p className="font-bold tabular-nums">{inr(b.sale_inr)}</p><p className="text-[11px] text-muted">Sale</p></div>
                            <div><p className={`font-bold tabular-nums ${b.profit_inr < 0 ? "text-red-600" : "text-green-700"}`}>{inr(b.profit_inr)}</p><p className="text-[11px] text-muted">Profit</p></div>
                            <div><p className="font-bold tabular-nums">{b.cost_inr > 0 ? `${((b.profit_inr / b.cost_inr) * 100).toFixed(1)}%` : "—"}</p><p className="text-[11px] text-muted">Over cost</p></div>
                          </div>
                          {b.notes && <p className="whitespace-pre-wrap text-xs text-muted">{b.notes}</p>}
                          <BookingActions id={b.id} status={b.status} />
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** Freight sell per unit; for LCL from the saved sheet, where it can be "minus freight". */
function freightSellText(b: Booking): string {
  if (!b.details) return money(b.sell_rate, b.currency);
  const f = calcLcl({ ...b.details, pol: b.pol, cbm: b.quantity, fx: b.exchange_rate }).sell.freightSell;
  return f < 0 ? `minus ${money(-f, "USD")}` : money(f, "USD");
}
