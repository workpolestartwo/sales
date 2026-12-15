"use client";

import { useTransition } from "react";
import { reopenDay } from "@/app/actions/plan";

export function ReopenButton() {
  const [pending, start] = useTransition();
  return (
    <button
      className="btn-ghost w-full"
      disabled={pending}
      onClick={() => start(async () => { await reopenDay(); })}
    >
      {pending ? "Reopening…" : "Closed by mistake? Reopen today"}
    </button>
  );
}
