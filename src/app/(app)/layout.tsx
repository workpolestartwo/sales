import { Suspense } from "react";
import { getSession, isManagement } from "@/lib/data";
import { BottomNav, BottomNavPlaceholder } from "@/components/bottom-nav";
import { OfflineBar } from "@/components/offline-bar";
import { UserNameProvider } from "@/components/me-link";
import { PhoneSetup } from "@/components/phone-setup";

// The layout itself waits on nothing, so the frame and the loading skeleton reach the phone
// straight away; the nav and the page fill in as their data arrives.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  // Shared with the page through React's per-request cache, so this is one lookup, not two.
  // The page handles a signed-out user (redirect), so a failure here just means no name.
  const name = getSession().then((s) => s.profile?.full_name ?? null, () => null);

  return (
    <div className="mx-auto min-h-dvh max-w-xl pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <OfflineBar />
      <Suspense fallback={null}>
        <Setup />
      </Suspense>
      <UserNameProvider name={name}>{children}</UserNameProvider>
      <Suspense fallback={<BottomNavPlaceholder />}>
        <Nav />
      </Suspense>
    </div>
  );
}

async function Setup() {
  const { profile } = await getSession();
  return <PhoneSetup management={isManagement(profile)} />;
}

async function Nav() {
  const { supabase, user, profile } = await getSession();
  const management = isManagement(profile);
  // Unread replies from the team, for the Messages badge (management only).
  const unread = management
    ? (await supabase.from("messages").select("id", { count: "exact", head: true }).eq("recipient_id", user.id).is("read_at", null)).count ?? 0
    : 0;
  return <BottomNav management={management} unread={unread} />;
}
