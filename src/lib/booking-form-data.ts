import type { SupabaseClient } from "@supabase/supabase-js";
import type { Currency } from "./rates";

/** What the quote calculator needs: team rates, the markup, and the last exchange rate used per currency. */
export async function getBookingFormData(supabase: SupabaseClient) {
  const [{ data: rates }, { data: settings }, { data: recent }] = await Promise.all([
    supabase.from("rates").select("origin, destination, container_type, buy_rate, currency, valid_until").limit(2000),
    supabase.from("app_settings").select("markup_pct").eq("id", 1).maybeSingle(),
    supabase.from("bookings").select("currency, exchange_rate").neq("currency", "INR").order("updated_at", { ascending: false }).limit(20),
  ]);
  const lastFx: Partial<Record<Currency, number>> = {};
  for (const r of (recent ?? []) as { currency: Currency; exchange_rate: number }[]) lastFx[r.currency] ??= Number(r.exchange_rate);
  return {
    rates: (rates ?? []).map((r) => ({ ...r, buy_rate: Number(r.buy_rate) })) as {
      origin: string; destination: string; container_type: "20GP" | "40GP" | "40HC" | "LCL"; buy_rate: number; currency: Currency; valid_until: string;
    }[],
    markupPct: Number(settings?.markup_pct ?? 10),
    lastFx,
  };
}
