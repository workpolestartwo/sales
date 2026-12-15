"use client";

import { useEffect, useState } from "react";
import { fetchClientOptions } from "@/app/actions/options";
import type { ClientOption } from "@/lib/data";
import { ClientPicker } from "./client-picker";

// Kept for a minute so opening "Add a client" again is instant.
let cached: { at: number; options: ClientOption[] } | null = null;
const KEEP_MS = 60_000;

/**
 * ClientPicker that loads the client list when it opens, so screens that rarely need it
 * (today's plan, the week planner) don't download every client on each visit.
 */
export function LazyClientPicker(props: Omit<React.ComponentProps<typeof ClientPicker>, "options">) {
  const [options, setOptions] = useState<ClientOption[] | null>(() => (cached && Date.now() - cached.at < KEEP_MS ? cached.options : null));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (options) return;
    let live = true;
    fetchClientOptions()
      .then((o) => {
        cached = { at: Date.now(), options: o };
        if (live) setOptions(o);
      })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [options]);

  if (failed) return <p className="py-6 text-center text-sm text-red-600">Couldn&apos;t load your clients. Check your connection and try again.</p>;
  if (!options) {
    return (
      <div aria-busy="true" className="animate-pulse space-y-2 py-2">
        <div className="h-11 rounded-xl bg-line" />
        {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-12 rounded-xl bg-line/60" />)}
      </div>
    );
  }
  return <ClientPicker {...props} options={options} />;
}
