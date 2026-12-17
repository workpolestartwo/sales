"use client";

import { useEffect, useState } from "react";
import { Bell, Mic, ShieldCheck } from "lucide-react";
import { enableMic, MIC_KEY } from "@/lib/enable-mic";
import { enablePush, PUSH_EVENT } from "@/lib/enable-push";

type Status = "on" | "off" | "blocked" | "unsupported";

async function pushStatus(): Promise<Status> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? "on" : "off";
}

async function micStatus(): Promise<Status> {
  if (!navigator.mediaDevices?.getUserMedia) return "unsupported";
  try {
    const p = await navigator.permissions.query({ name: "microphone" as PermissionName });
    if (p.state === "granted") return "on";
    if (p.state === "denied") return "blocked";
  } catch { /* not every phone can report it */ }
  return localStorage.getItem(MIC_KEY) ? "on" : "off";
}

/** Me page: always available, so permissions can be set up even if the first-open card was missed. */
export function PermissionsCard({ management = false }: { management?: boolean }) {
  const [push, setPush] = useState<Status | null>(null);
  const [mic, setMic] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const load = () => {
      pushStatus().then(setPush, () => setPush("off"));
      micStatus().then(setMic, () => setMic("off"));
    };
    // Re-check after a change here or in Reminders, and on coming back from the phone's settings.
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    load();
    window.addEventListener(PUSH_EVENT, load);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(PUSH_EVENT, load);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  async function allowPush() {
    setBusy(true);
    setMsg(null);
    const res = await enablePush();
    setPush(res.state === "denied" ? "blocked" : res.state);
    if (res.error) setMsg(res.error);
    setBusy(false);
  }

  async function allowMic() {
    setBusy(true);
    setMsg(null);
    const ok = await enableMic();
    if (ok) setMsg("The microphone is working.");
    else setMsg("The microphone wasn't allowed, or another app is using it.");
    setMic(ok ? "on" : await micStatus().then((s) => (s === "on" ? "off" : s)));
    setBusy(false);
  }

  const blocked = push === "blocked" || (!management && mic === "blocked");

  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center gap-2">
        <ShieldCheck size={18} className="text-brand" />
        <p className="font-semibold">Permissions on this phone</p>
      </div>
      <Row icon={<Bell size={18} />} label="Notifications" hint={push === "unsupported" ? "On iPhone, open the app from the Home Screen icon" : "Reminders, flags and messages"} status={push} busy={busy} onAllow={allowPush} />
      {!management && (
        <Row icon={<Mic size={18} />} label="Microphone" hint="For speaking your notes" status={mic} busy={busy} onAllow={allowMic} again="Check" />
      )}
      {msg && <p className="text-sm text-muted">{msg}</p>}
      {blocked && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Blocked means the phone won&apos;t ask again. <b>Android:</b> Chrome → ⋮ → Settings → Site settings, then allow it for this site. <b>iPhone:</b> allow it for Polestar in Settings. If it isn&apos;t listed there, remove the app from the Home Screen and add it again.
        </p>
      )}
    </section>
  );
}

const WORD: Record<Status, [string, string]> = {
  on: ["Allowed", "text-emerald-700"],
  off: ["Not set up", "text-muted"],
  blocked: ["Blocked", "text-red-700"],
  unsupported: ["Not available here", "text-muted"],
};

function Row({ icon, label, hint, status, busy, onAllow, again }: { icon: React.ReactNode; label: string; hint: string; status: Status | null; busy: boolean; onAllow: () => void; again?: string }) {
  const action = status === "off" || status === "blocked" ? "Allow" : status === "on" ? again : undefined;
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-muted">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{label}{status && <span className={`ml-2 text-xs font-medium ${WORD[status][1]}`}>{WORD[status][0]}</span>}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {action && <button className={`${status === "on" ? "btn-secondary" : "btn-primary"} min-h-10 shrink-0 px-4 text-sm`} disabled={busy} onClick={onAllow}>{action}</button>}
    </div>
  );
}
