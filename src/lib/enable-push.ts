import { savePushSubscription } from "@/app/actions/push";

/** Fired when notifications are turned on or off here, so every card on screen agrees. */
export const PUSH_EVENT = "push-changed";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Asks for notification permission and signs this phone up. Call it straight from a tap (browser only). */
export async function enablePush(): Promise<{ state: "on" | "off" | "denied"; error?: string }> {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) return { state: "off", error: "Notifications aren't configured on the server yet." };
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return { state: permission === "denied" ? "denied" : "off" };
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    const res = await savePushSubscription(sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }, navigator.userAgent);
    if (res.error) return { state: "off", error: res.error };
    window.dispatchEvent(new Event(PUSH_EVENT));
    return { state: "on" };
  } catch {
    return { state: "off", error: "Couldn't turn on notifications. Check your connection and try again." };
  }
}
