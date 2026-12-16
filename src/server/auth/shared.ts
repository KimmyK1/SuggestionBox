import "server-only";

import { cookies } from "next/headers";
import { storageKeys } from "@/config/app";

/*
 * Cookies of a shared sign-in (plan U4). The rules are in src/lib/sharedDevice.ts and the proxy enforces them.
 * All of them end with the browser (no maxAge), like the session cookies of a shared sign-in.
 */

export const sharedCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/** True when this request belongs to a shared sign-in. */
export async function isSharedRequest(): Promise<boolean> {
  return (await cookies()).get(storageKeys.sharedCookie)?.value === "1";
}

/** Marks a new sign-in as shared (or not) and starts its activity clock. */
export async function startSharedSignIn(shared: boolean): Promise<void> {
  const store = await cookies();
  if (!shared) {
    await clearSharedCookies();
    return;
  }
  store.set(storageKeys.sharedCookie, "1", sharedCookieOptions);
  store.set(storageKeys.sharedSeenCookie, String(Math.floor(Date.now() / 1000)), sharedCookieOptions);
  store.delete(storageKeys.sharedHiddenCookie);
}

/** Removes the shared sign-in cookies (sign-out, account deleted, consent cancelled). */
export async function clearSharedCookies(): Promise<void> {
  const store = await cookies();
  for (const name of [storageKeys.sharedCookie, storageKeys.sharedSeenCookie, storageKeys.sharedHiddenCookie]) {
    if (store.has(name)) store.delete(name);
  }
}
