"use client";

import { Suspense, createContext, use, useContext } from "react";
import Link from "next/link";
import { CircleUserRound } from "lucide-react";

const NO_NAME: Promise<string | null> = Promise.resolve(null);
const UserNameContext = createContext<Promise<string | null>>(NO_NAME);

/** `name` is a promise so the app frame can render before the profile has loaded. */
export function UserNameProvider({ name, children }: { name: Promise<string | null>; children: React.ReactNode }) {
  return <UserNameContext.Provider value={name}>{children}</UserNameContext.Provider>;
}

/**
 * Signed-in member's full name and profile icon in the page header.
 * `compact` headers already hold action buttons, so phones show just the icon there.
 */
export function MeLink({ compact }: { compact?: boolean }) {
  const namePromise = useContext(UserNameContext);
  return (
    <Link href="/settings" className="-mr-1 flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full text-muted" aria-label="Me and settings">
      <Suspense fallback={null}>
        <Name promise={namePromise} compact={compact} />
      </Suspense>
      <CircleUserRound size={24} className="shrink-0" />
    </Link>
  );
}

function Name({ promise, compact }: { promise: Promise<string | null>; compact?: boolean }) {
  const name = use(promise)?.trim();
  if (!name) return null;
  return <span className={`max-w-32 truncate text-sm font-semibold text-ink sm:inline sm:max-w-44 ${compact ? "hidden" : ""}`}>{name}</span>;
}
