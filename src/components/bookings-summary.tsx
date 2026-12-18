import Link from "next/link";
import { inr, type PeriodBookings } from "@/lib/bookings";

/** Quotes, bookings, sales and (estimated) profit for a day or week. */
export function BookingsSummary({ b, title = "Bookings", profitLabel = "Profit", href }: { b: PeriodBookings | null; title?: string; profitLabel?: string; href?: string }) {
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold">{title}</p>
        {href && <Link href={href} className="text-xs font-semibold text-brand">Open →</Link>}
      </div>
      {!b ? (
        <p className="mt-2 text-sm text-muted">Needs the bookings database update (0019_bookings.sql).</p>
      ) : (
        <div className="mt-2 grid grid-cols-4 gap-2 text-center">
          <div><p className="font-bold tabular-nums">{b.quotes}</p><p className="text-[11px] text-muted">Quotes</p></div>
          <div><p className="font-bold tabular-nums">{b.booked}</p><p className="text-[11px] text-muted">Booked</p></div>
          <div><p className="font-bold tabular-nums">{inr(b.sale)}</p><p className="text-[11px] text-muted">Sales</p></div>
          <div>
            <p className={`font-bold tabular-nums ${b.profit < 0 ? "text-red-600" : "text-green-700"}`}>{inr(b.profit)}</p>
            <p className="text-[11px] text-muted">{profitLabel}{b.sale > 0 ? ` · ${b.marginPct.toFixed(0)}%` : ""}</p>
          </div>
        </div>
      )}
    </section>
  );
}
