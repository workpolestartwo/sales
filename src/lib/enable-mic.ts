/** Set once the microphone has been allowed on this phone (iPhone can't always be asked for the current state). */
export const MIC_KEY = "mic-permission-asked";

/** Brings up the phone's microphone popup, then releases the mic straight away. Call it straight from a tap (browser only). */
export async function enableMic(): Promise<boolean> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    localStorage.setItem(MIC_KEY, "1");
    return true;
  } catch {
    return false;
  }
}
