import { getSalesSession } from "@/lib/data";
import { todayIST } from "@/lib/dates";
import { getBookingFormData } from "@/lib/booking-form-data";
import { BookingForm } from "@/components/booking-form";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function NewBookingPage() {
  const { supabase } = await getSalesSession();
  const data = await getBookingFormData(supabase);
  return (
    <>
      <PageHeader back="/bookings" title="New quote" subtitle="Work out the price and margin, then save" />
      <BookingForm booking={null} {...data} today={todayIST()} />
    </>
  );
}
