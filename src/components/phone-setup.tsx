"use client";

import { useEffect, useState } from "react";
import { Bell, Mic, X } from "lucide-react";
import { enableMic, MIC_KEY } from "@/lib/enable-mic";
import { enablePush } from "@/lib/enable-push";

const DISMISS_KEY = "phone-setup-dismissed-at";
const DISMISS_DAYS = 7;

/**
 * Shown when the installed app is opened: asks for the permissions it uses, up front.
 * Phones only show a permission popup after a tap, and one popup per tap, so each has its own button.
 */
export function PhoneSetup({ management = false }: { management?: boolean }) {
  const [needs, setNeeds] = useState({ push: false, mic: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!installed || Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < DISMISS_DAYS * 86_400_000) return;
      let push = false;
      if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window && Notification.permission !== "denied") {
        const reg = await navigator.serviceWorker.getRegistration();
        push = !(await reg?.pushManager.getSubscription());
      }
      // Dictation is only on the sales screens.
      const mic = !management && Boolean(navigator.mediaDevices?.getUserMedia) && !localStorage.getItem(MIC_KEY);
      setNeeds({ push, mic });
    })().catch(() => {});
  }, [management]);

  async function allowPush() {
    setBusy(true);
    setMsg(null);
    const res = await enablePush();
    if (res.state === "denied") setMsg("Notifications are blocked. You can allow them for Polestar in your phone's settings.");
    else if (res.error) setMsg(res.error);
    if (res.state !== "off") setNeeds((n) => ({ ...n, push: false }));
    setBusy(false);
  }

  async function allowMic() {
    setBusy(true);
    setMsg(null);
    if (await enableMic()) setNeeds((n) => ({ ...n, mic: false }));
    else setMsg("The microphone wasn't allowed. Try again here, or later from the profile icon → Permissions.");
    setBusy(false);
  }

  function dismiss() {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setNeeds({ push: false, mic: false });
    setMsg(null);
  }

  if (!needs.push && !needs.mic && !msg) return null;

  return (
    <section className="card mx-4 mt-[max(env(safe-area-inset-top),1rem)] space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Set up this phone</p>
          <p className="text-xs text-muted">Tap each one, then choose Allow.</p>
        </div>
        <button onClick={dismiss} aria-label="Not now" className="-mt-2 -mr-2 grid size-10 shrink-0 place-items-center rounded-full text-muted"><X size={16} /></button>
      </div>
      {needs.push && <button className="btn-primary w-full" disabled={busy} onClick={allowPush}><Bell size={16} /> Allow notifications</button>}
      {needs.mic && <button className="btn-primary w-full" disabled={busy} onClick={allowMic}><Mic size={16} /> Allow microphone</button>}
      {msg && <p className="text-sm text-red-700">{msg}</p>}
    </section>
  );
}
