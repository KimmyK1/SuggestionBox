"use client";

import { useEffect, useRef, useState } from "react";
import { limits, storageKeys } from "@/config/app";
import { idleStep } from "@/lib/sharedDevice";

/*
 * The open page's side of a shared sign-in (plan U4). The proxy enforces the same rules on every request;
 * this makes the app sign out on its own, so the next person never finds someone else signed in.
 * - Taps, typing and scrolling count as activity. While active, a small request now and then keeps the
 *   server's activity clock going (the youth app loads its data once, so it may not ask the server for a while).
 * - "Du loggas ut snart" shows limits.sharedWarnMinutes before the end; any tap hides it.
 * - When the page is hidden (app switched away, closed, screen locked) the time is kept in a cookie. Back within
 *   limits.sharedHiddenMinutes: nothing happens. Later: the sign-in ends.
 */

const PING_EVERY_MS = 2 * 60_000;
const TICK_MS = 1000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"] as const;

function cookieSuffix(): string {
  return `; path=/; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
}

/** Writes when the page was hidden. "1" (1970) means: end the sign-in at the next request. */
export function writeHiddenCookie(valueMs: number) {
  document.cookie = `${storageKeys.sharedHiddenCookie}=${Math.floor(valueMs)}${cookieSuffix()}`;
}

function clearHiddenCookie() {
  document.cookie = `${storageKeys.sharedHiddenCookie}=; max-age=0${cookieSuffix()}`;
}

export type SharedEndReason = "idle" | "hidden";

export function useSharedSession(active: boolean, onEnd: (reason: SharedEndReason) => void): { warnSecondsLeft: number | null } {
  const [warnSecondsLeft, setWarnSecondsLeft] = useState<number | null>(null);
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    if (!active) return;
    let lastActive = Date.now();
    let lastPing = Date.now();
    let hiddenAt: number | null = null;
    let ended = false;

    const end = (reason: SharedEndReason) => {
      if (ended) return;
      ended = true;
      setWarnSecondsLeft(null);
      onEndRef.current(reason);
    };

    const check = () => {
      if (ended) return;
      const step = idleStep(Date.now(), lastActive);
      if (step.kind === "end") end("idle");
      else setWarnSecondsLeft(step.kind === "warn" ? step.secondsLeft : null);
    };

    const activity = () => {
      if (ended || document.visibilityState === "hidden") return;
      const now = Date.now();
      lastActive = now;
      setWarnSecondsLeft(null);
      if (now - lastPing >= PING_EVERY_MS) {
        lastPing = now;
        // The proxy moves the server's activity clock on this request.
        void fetch("/api/aktiv", { method: "POST", cache: "no-store", credentials: "same-origin" }).catch(() => {});
      }
    };

    const hide = () => {
      if (ended || hiddenAt !== null) return;
      hiddenAt = Date.now();
      writeHiddenCookie(hiddenAt);
    };

    const visibility = () => {
      if (document.visibilityState === "hidden") {
        hide();
        return;
      }
      const was = hiddenAt;
      hiddenAt = null;
      if (was !== null && Date.now() - was >= limits.sharedHiddenMinutes * 60_000) {
        end("hidden");
        return;
      }
      clearHiddenCookie();
      check(); // timers are slowed down while hidden
    };

    if (document.visibilityState === "hidden") hide();
    else clearHiddenCookie();

    const tick = window.setInterval(check, TICK_MS);
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, activity, { capture: true, passive: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    return () => {
      window.clearInterval(tick);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, activity, { capture: true });
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      setWarnSecondsLeft(null);
    };
  }, [active]);

  return { warnSecondsLeft: active ? warnSecondsLeft : null };
}
