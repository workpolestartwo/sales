"use client";

import { useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Pencil, Trash2 } from "lucide-react";
import { deleteBooking, markBooked } from "@/app/actions/bookings";

/** Buttons inside a quote / booking dropdown. */
export function BookingActions({ id, status }: { id: string; status: "quoted" | "booked" }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      const res = await fn();
      if (res.error) alert(res.error);
    });
  return (
    <div className={`grid gap-2 ${status === "quoted" ? "grid-cols-3" : "grid-cols-2"}`}>
      {status === "quoted" && (
        <button className="btn-primary px-2 text-sm" disabled={pending} onClick={() => run(() => markBooked(id))}>
          <CheckCircle2 size={16} /> Booked
        </button>
      )}
      <Link href={`/bookings/${id}/edit`} className="btn-secondary px-2 text-sm"><Pencil size={16} /> Edit</Link>
      <button
        className="btn-secondary px-2 text-sm text-red-700"
        disabled={pending}
        onClick={() => confirm(`Delete this ${status === "booked" ? "booking" : "quote"}? This can't be undone.`) && run(() => deleteBooking(id))}
      >
        <Trash2 size={16} /> Delete
      </button>
    </div>
  );
}
