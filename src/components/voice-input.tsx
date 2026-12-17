"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square } from "lucide-react";

// Minimal typing for the browser Speech Recognition API (Chrome/Android, Safari/iOS).
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function getRecognition(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** iPhone/iPad (iPadOS reports itself as a Mac, so touch support is checked too). */
function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

/** Opened from the iPhone Home Screen icon. There the speech API turns the mic on but returns no words. */
function isIOSHomeScreenApp() {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
  return isIOS() && Boolean(standalone);
}

const LANG_KEY = "dictation-lang";
const LANG_EVENT = "dictation-lang-changed";
const noopSubscribe = () => () => {};
function subscribeLang(cb: () => void) {
  window.addEventListener(LANG_EVENT, cb);
  return () => window.removeEventListener(LANG_EVENT, cb);
}
function readLang() {
  try { return localStorage.getItem(LANG_KEY) ?? "en-IN"; } catch { return "en-IN"; }
}

const LANGS = [
  { code: "en-IN", label: "EN" },
  { code: "hi-IN", label: "हि" },
];

/**
 * Dictation for notes fields: tap the mic, speak, and the words are typed in.
 * Uses the phone's own speech recognition, so nothing is recorded or stored.
 * Hidden on browsers that don't support it.
 */
export function VoiceTextarea({
  value,
  onChange,
  rows = 2,
  placeholder,
  id,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  id?: string;
  className?: string;
}) {
  // In the iPhone Home Screen app the speech API holds the mic open without returning words, so it
  // is never started there: the mic button opens the keyboard, which has its own dictation.
  // In a Safari tab it is tried first, with the keyboard as the fallback.
  const ios = useSyncExternalStore(noopSubscribe, isIOS, () => false);
  const browserSpeech = useSyncExternalStore(noopSubscribe, () => Boolean(getRecognition()), () => false);
  const iosApp = useSyncExternalStore(noopSubscribe, isIOSHomeScreenApp, () => false);
  const supported = browserSpeech && !iosApp;
  const showMic = supported || ios;
  const [iosHint, setIosHint] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const lang = useSyncExternalStore(subscribeLang, readLang, () => "en-IN");
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const watchdog = useRef<number | undefined>(undefined);
  const base = useRef(value);
  const latestOnChange = useRef(onChange);

  useEffect(() => { latestOnChange.current = onChange; });
  useEffect(() => () => { window.clearTimeout(watchdog.current); rec.current?.abort(); }, []);

  function start() {
    const R = getRecognition();
    if (!R) return;
    setError(null);
    setIosHint(false);
    let heard = false;
    base.current = value;
    const r = new R();
    r.lang = lang;
    // Android Chrome repeats earlier words in continuous mode, so it listens one phrase at a time.
    const android = /android/i.test(navigator.userAgent);
    r.continuous = !android;
    r.interimResults = true;
    r.onstart = () => window.clearTimeout(watchdog.current);
    r.onresult = (e) => {
      heard = true;
      // Rebuild this session's text on every event, so a repeated result can't duplicate words.
      // Android may report growing copies of the same phrase, so only its latest result counts.
      const results = Array.from(e.results);
      const parts = android ? results.slice(-1) : results;
      const spoken = parts.map((x) => x[0].transcript).join(" ").replace(/\s+/g, " ");
      // Keep the form's value in step with what's on screen, so Save never loses words still being processed.
      latestOnChange.current(joinText(base.current, spoken));
    };
    r.onerror = (e) => {
      if (ios && e.error !== "no-speech" && e.error !== "network") return; // onend shows the keyboard tip
      heard = true; // dictation did run, so the iPhone settings tip would be wrong
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("Allow microphone access to use voice notes.");
      else if (e.error === "network") setError("Voice notes need an internet connection.");
      else if (e.error === "no-speech") setError("Didn't hear anything. Tap the mic and try again.");
      else if (e.error === "audio-capture") setError("Couldn't access the microphone. Close other apps using it and try again.");
      else if (e.error !== "aborted") setError("Couldn't hear that. Try again.");
    };
    r.onend = () => {
      if (rec.current !== r) return;
      rec.current = null;
      window.clearTimeout(watchdog.current);
      setListening(false);
      if (ios && !heard) setIosHint(true);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
      // iPhone sometimes never starts and reports nothing. Long enough to answer the permission popups.
      if (ios) watchdog.current = window.setTimeout(() => { r.abort(); r.onend?.(); }, 15_000);
    } catch {
      rec.current = null;
      if (ios) return setIosHint(true);
      setError("Couldn't start the microphone. Try again.");
    }
  }

  function stop() {
    const r = rec.current;
    r?.stop();
    // iPhone doesn't always report the end, which would leave the box stuck on "Listening".
    if (ios) window.setTimeout(() => { if (r && rec.current === r) { r.abort(); r.onend?.(); } }, 1500);
  }

  function openKeyboardDictation() {
    field.current?.focus();
    setIosHint(true);
  }

  function switchLang(code: string) {
    try { localStorage.setItem(LANG_KEY, code); } catch {}
    window.dispatchEvent(new Event(LANG_EVENT));
  }

  return (
    <div>
      <div className="relative">
        <textarea
          ref={field}
          id={id}
          rows={rows}
          className={`input py-2 ${showMic ? "pr-12" : ""} ${className}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          readOnly={listening}
        />
        {showMic && (
          <button
            type="button"
            onClick={listening ? stop : supported ? start : openKeyboardDictation}
            aria-label={listening ? "Stop dictation" : "Speak instead of typing"}
            className={`absolute top-1.5 right-1.5 grid size-9 place-items-center rounded-lg ${listening ? "animate-pulse bg-red-600 text-white" : "bg-bg text-brand"}`}
          >
            {listening ? <Square size={14} fill="currentColor" /> : <Mic size={18} />}
          </button>
        )}
      </div>
      {ios && iosHint && (
        <p className="mt-1 text-xs text-muted">
          Tap this box and use the <Mic size={12} className="inline" /> on your iPhone keyboard. Missing or not working? Turn on Settings → General → Keyboard → Enable Dictation.
        </p>
      )}
      {supported && (listening || error) && (
        <div className="mt-1 flex items-center gap-2 text-xs">
          {listening && <span className="text-red-700">Listening… tap ■ when done</span>}
          {error && <span className="text-red-600">{error}</span>}
          {listening ? null : (
            <span className="ml-auto flex gap-1">
              {LANGS.map((l) => (
                <button key={l.code} type="button" className="chip min-h-6 px-2 text-[11px]" data-on={lang === l.code} onClick={() => switchLang(l.code)}>{l.label}</button>
              ))}
            </span>
          )}
        </div>
      )}
      {supported && !listening && !error && (
        <div className="mt-1 flex justify-end gap-1">
          {LANGS.map((l) => (
            <button key={l.code} type="button" className="chip min-h-6 px-2 text-[11px]" data-on={lang === l.code} onClick={() => switchLang(l.code)} aria-label={`Dictate in ${l.code}`}>{l.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function joinText(a: string, b: string) {
  const t = b.trim();
  if (!t) return a;
  return a.trim() ? `${a.trim()} ${t}` : t.charAt(0).toUpperCase() + t.slice(1);
}
