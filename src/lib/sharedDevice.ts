import { limits, storageKeys } from "@/config/app";

/*
 * Shared device ("Delad enhet", plan U4): a sign-in on an iPad at a youth centre that many people use.
 * It ends after limits.sharedIdleMinutes without activity, or when the app was hidden for limits.sharedHiddenMinutes.
 * The request proxy enforces both on every request; the open page also counts taps and typing and signs out
 * on its own, so the next person sees a signed-out app even if nobody reloads. Pure, unit tested.
 */

export type SharedVerdict = "ok" | "idle" | "hidden";

/**
 * Whether a shared sign-in may go on.
 * seenSeconds: last activity the server saw (null when the cookie is missing, which counts as too old).
 * hiddenMs: when the page was hidden, or null when it is showing.
 */
export function sharedVerdict(input: { nowMs: number; seenSeconds: number | null; hiddenMs: number | null }): SharedVerdict {
  const { nowMs, seenSeconds, hiddenMs } = input;
  if (hiddenMs !== null && nowMs - hiddenMs >= limits.sharedHiddenMinutes * 60_000) return "hidden";
  if (seenSeconds === null || nowMs - seenSeconds * 1000 >= limits.sharedIdleMinutes * 60_000) return "idle";
  return "ok";
}

/** A whole number from a cookie, or null. */
export function cookieNumber(value: string | undefined): number | null {
  if (!value || !/^\d{1,15}$/.test(value)) return null;
  return Number(value);
}

/** The server writes the activity cookie again only when it is older than this, so most requests change no cookie. */
export const seenRewriteSeconds = 60;

/** True when the activity cookie should be written again. */
export function shouldRewriteSeen(nowMs: number, seenSeconds: number | null): boolean {
  return seenSeconds === null || nowMs / 1000 - seenSeconds >= seenRewriteSeconds;
}

/**
 * Cookie options for a shared sign-in: no maxAge or expires, so the browser drops the cookie when it really quits.
 * Used for the Supabase session cookies and the app's own shared cookies.
 */
export function browserSessionOptions<T extends { maxAge?: number; expires?: Date | number | string }>(options: T): Omit<T, "maxAge" | "expires"> {
  const { maxAge, expires, ...rest } = options;
  void maxAge;
  void expires;
  return rest;
}

/** Removing a cookie: Supabase writes an empty value with maxAge 0, which must keep its maxAge. */
export function isRemoval(options: { maxAge?: number }, value: string): boolean {
  return value === "" || options.maxAge === 0;
}

/** What the open page does at a given moment. */
export type IdleStep = { kind: "active" } | { kind: "warn"; secondsLeft: number } | { kind: "end" };

/** The page's own clock: lastActiveMs is the last tap, keypress or scroll. */
export function idleStep(nowMs: number, lastActiveMs: number): IdleStep {
  const left = limits.sharedIdleMinutes * 60_000 - (nowMs - lastActiveMs);
  if (left <= 0) return { kind: "end" };
  if (left <= limits.sharedWarnMinutes * 60_000) return { kind: "warn", secondsLeft: Math.ceil(left / 1000) };
  return { kind: "active" };
}

/**
 * What the device forgets in localStorage when a shared sign-in ends: the skipped cards, and the onboarding flags,
 * so the next person gets the welcome card, the language step and the guide. Language, theme and the shared-device
 * setting stay. Only used for shared sign-ins; a normal sign-out keeps all of it.
 */
export const sharedEndForgets = [storageKeys.skips, storageKeys.onboarded, storageKeys.tour] as const;
