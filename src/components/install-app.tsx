"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

// Chrome's install event (not in TypeScript's DOM types yet).
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "install-dismissed-at";
const DISMISS_DAYS = 7;

/**
 * Registers the service worker on every page (Chrome only offers to install an app whose page
 * has one, and the login page is the first page a new user sees), and shows our own
 * "Install app" bar as soon as Chrome says the app can be installed, so nobody has to hunt
 * for the option in Chrome's menu.
 */
export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
    const snoozed = Date.now() - dismissedAt < DISMISS_DAYS * 86_400_000;
    const onPrompt = (e: Event) => {
      e.preventDefault(); // keep Chrome's own mini-bar from competing with ours
      if (!snoozed) setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    setPrompt(null); // the event can only be used once
  }

  function dismiss() {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setPrompt(null);
  }

  return (
    <div className="mx-auto flex max-w-xl items-center gap-3 bg-brand px-4 py-2.5 text-sm text-brand-ink">
      <Download size={18} className="shrink-0" />
      <p className="min-w-0 flex-1">Install Polestar Sales on this phone for one-tap access.</p>
      <button onClick={install} className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-brand">Install</button>
      <button onClick={dismiss} aria-label="Not now" className="grid size-8 shrink-0 place-items-center rounded-full">
        <X size={16} />
      </button>
    </div>
  );
}
