"use client";

import { useSyncExternalStore } from "react";
import { limits, storageKeys } from "@/config/app";
import { applyTheme, defaultTheme, type Theme } from "@/components/ui/theme";

/*
 * Small browser-only stores (localStorage and the theme attribute), read through
 * useSyncExternalStore so the server render and the first browser render match.
 * Storage access is always wrapped in try/catch: it can be blocked (private mode).
 */

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Blocked storage: the choice still applies for this visit.
  }
}

function createStore<T>(read: () => T, serverValue: T) {
  let cached: T | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => (cached === undefined ? (cached = read()) : cached),
    set(next: T) {
      cached = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    serverValue,
  };
}

function useStore<T>(store: ReturnType<typeof createStore<T>>): T {
  return useSyncExternalStore(store.subscribe, store.get, () => store.serverValue);
}

/* Theme: the attribute on <html> is set before paint by the boot script. */
const themeStore = createStore<Theme>(
  () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"),
  defaultTheme,
);

export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useStore(themeStore);
  return [
    theme,
    (next) => {
      applyTheme(next);
      themeStore.set(next);
    },
  ];
}

/* Shared device (plan U4): the "Delad enhet" switch on the sign-in sheet. Saved on the device when changed. */
const sharedDeviceStore = createStore<boolean>(() => readStorage(storageKeys.sharedDevice) === "1", false);

export function useSharedDevice(): [boolean, (shared: boolean) => void] {
  const shared = useStore(sharedDeviceStore);
  return [
    shared,
    (next) => {
      writeStorage(storageKeys.sharedDevice, next ? "1" : "0");
      sharedDeviceStore.set(next);
    },
  ];
}

/** The switch's current value, for the code step (not a hook). */
export function sharedDeviceChosen(): boolean {
  return sharedDeviceStore.get();
}

/* Onboarding flag. The server value says "seen", so the overlay only appears after hydration. */
const onboardedStore = createStore<boolean>(() => readStorage(storageKeys.onboarded) === "1", true);

export function useOnboarded(): [boolean, (seen: boolean) => void] {
  const seen = useStore(onboardedStore);
  return [
    seen,
    (next) => {
      if (next) writeStorage(storageKeys.onboarded, "1");
      onboardedStore.set(next);
    },
  ];
}

/* Guided tour (phase 15): shown once after the language step. The server value says "seen", so it only appears after
   hydration. */
const tourStore = createStore<boolean>(() => readStorage(storageKeys.tour) === "1", true);

export function useTourSeen(): [boolean, () => void] {
  const seen = useStore(tourStore);
  return [
    seen,
    () => {
      writeStorage(storageKeys.tour, "1");
      tourStore.set(true);
    },
  ];
}

/* Swipa hint (phase 14b): shown until the first swipe or button press. The server value says "seen", so it only
   appears after hydration. */
const swipeHintStore = createStore<boolean>(() => readStorage(storageKeys.swipeHint) === "1", true);

export function useSwipeHintSeen(): [boolean, () => void] {
  const seen = useStore(swipeHintStore);
  return [
    seen,
    () => {
      if (swipeHintStore.get()) return;
      writeStorage(storageKeys.swipeHint, "1");
      swipeHintStore.set(true);
    },
  ];
}

/* Skipped deck cards: id -> time of the skip. Kept only in this browser, never sent to the server. */
type Skips = Record<string, number>;
const emptySkips: Skips = {};

function readSkips(): Skips {
  try {
    const parsed: unknown = JSON.parse(readStorage(storageKeys.skips) ?? "{}");
    if (!parsed || typeof parsed !== "object") return emptySkips;
    const maxAge = limits.skipDays * 86_400_000;
    const now = Date.now();
    const fresh: Skips = {};
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof at === "number" && now - at < maxAge) fresh[id] = at;
    }
    return fresh;
  } catch {
    return emptySkips;
  }
}

const skipsStore = createStore<Skips>(readSkips, emptySkips);

export function useSkips(): { skips: Skips; skip: (id: string) => void; clear: () => void } {
  const skips = useStore(skipsStore);
  return {
    skips,
    skip(id) {
      const next = { ...skipsStore.get(), [id]: Date.now() };
      writeStorage(storageKeys.skips, JSON.stringify(next));
      skipsStore.set(next);
    },
    clear() {
      writeStorage(storageKeys.skips, null);
      skipsStore.set(emptySkips);
    },
  };
}
