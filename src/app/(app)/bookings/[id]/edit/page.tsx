import { notFound } from "next/navigation";
import { getSalesSession } from "@/lib/data";
import { todayIST } from "@/lib/dates";
import { BOOKING_COLS, toBooking } from "@/lib/bookings";
import { getBookingFormData } from "@/lib/booking-form-data";
import { uuid } from "@/lib/validate";
import { BookingForm } from "@/components/booking-form";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function EditBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const id = uuid((await params).id);
  if (!id) notFound();
  const { supabase } = await getSalesSession();
  const [{ data: row }, data] = await Promise.all([
    supabase.from("bookings").select(BOOKING_COLS).eq("id", id).maybeSingle(),
    getBookingFormData(supabase),
  ]);
  if (!row) notFound();
  const booking = toBooking(row);
  return (
    <>
      <PageHeader back={`/bookings?tab=${booking.status === "booked" ? "booked" : "quotes"}`} title={booking.status === "booked" ? "Edit booking" : "Edit quote"} subtitle={booking.client_name} />
      <BookingForm booking={booking} {...data} today={todayIST()} />
    </>
  );
}
