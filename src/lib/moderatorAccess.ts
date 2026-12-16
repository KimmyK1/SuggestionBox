/*
 * Who may open the moderator area (brief 4, 5.15). One rule used by the request proxy and by the server
 * guard in every moderator page and server action, so both always agree. Pure, unit tested.
 */

export const moderatorPaths = {
  root: "/moderator",
  login: "/moderator/login",
  welcome: "/moderator/valkommen",
  /** Glömt lösenord: the link in the reset email opens this page (plan P1-10). */
  resetPassword: "/moderator/nytt-losenord",
  queue: "/moderator/ko",
  log: "/moderator/logg",
  admin: "/moderator/admin",
  posts: "/moderator/fragor",
  ideas: "/moderator/ideer",
  top: "/moderator/topp5",
  events: "/moderator/events",
  stats: "/moderator/statistik",
} as const;

export type StaffRole = "moderator" | "admin";

/** One entry of the token's "amr" claim: how and when the session was authenticated. */
export type AmrEntry = { method: string; timestamp: number };

/** What the verified session token says. Null when there is no session. */
export type SessionClaims = { userId: string; aal: string | null; amr: readonly AmrEntry[] } | null;

/** The account's profile row. Null when it does not exist. */
export type AccountProfile = { role: string; active: boolean } | null;

export type Access =
  /** Staff with password and two-factor, within the session time. */
  | { kind: "allow"; role: StaffRole }
  /** No session: show the moderator sign-in. */
  | { kind: "signIn" }
  /** Staff signed in with the password, the two-factor step is missing. */
  | { kind: "secondFactor" }
  /** Staff session that is too old or did not start with the password: sign out and sign in again. */
  | { kind: "expired" }
  /** Youth, deactivated or unknown accounts, and moderators on admin pages: a plain 404. */
  | { kind: "notFound" };

export function isStaffRole(role: string | null | undefined): role is StaffRole {
  return role === "moderator" || role === "admin";
}

/** True for the page itself and everything under it. */
function under(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/** Which kind of moderator route a path is, or null when it is not in the moderator area. */
export function moderatorRoute(pathname: string): "signIn" | "welcome" | "area" | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (!under(path, moderatorPaths.root)) return null;
  if (under(path, moderatorPaths.login)) return "signIn";
  // The new password page is open like the welcome page: both start from a one-time link in an email.
  if (under(path, moderatorPaths.welcome) || under(path, moderatorPaths.resetPassword)) return "welcome";
  return "area";
}

/** The newest time the session proved a method, or null when that method was never used. */
export function methodTime(amr: readonly AmrEntry[], method: string): number | null {
  const times = amr.filter((e) => e.method === method).map((e) => e.timestamp);
  return times.length ? Math.max(...times) : null;
}

/**
 * Access to a moderator page or action.
 * Order matters: an account that is not active staff always gets a 404, whatever its session looks like,
 * so the moderator area never tells a youth account that it exists.
 */
export function decideAccess(input: {
  claims: SessionClaims;
  profile: AccountProfile;
  nowSeconds: number;
  sessionHours: number;
  needAdmin?: boolean;
}): Access {
  const { claims, profile, nowSeconds, sessionHours, needAdmin } = input;
  if (!claims) return { kind: "signIn" };
  if (!profile || !profile.active || !isStaffRole(profile.role)) return { kind: "notFound" };

  // The password sign-in starts the moderator session. A session from the youth code sign-in or from an
  // invite link is never enough, even with two-factor on top.
  const passwordAt = methodTime(claims.amr, "password");
  if (passwordAt === null) return { kind: "expired" };
  if (nowSeconds - passwordAt > sessionHours * 3600 || passwordAt > nowSeconds + 300) return { kind: "expired" };

  if (claims.aal !== "aal2" || methodTime(claims.amr, "totp") === null) return { kind: "secondFactor" };
  if (needAdmin && profile.role !== "admin") return { kind: "notFound" };
  return { kind: "allow", role: profile.role };
}

/**
 * The sign-in and welcome pages are open to signed-out visitors and to staff, but a youth account
 * gets the same 404 as on every other moderator route.
 */
export function openPageAllowed(claims: SessionClaims, profile: AccountProfile): boolean {
  if (!claims) return true;
  return Boolean(profile && profile.active && isStaffRole(profile.role));
}

/** Reads the "amr" claim from a verified token, ignoring anything malformed. */
export function parseAmr(value: unknown): AmrEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    entry && typeof entry === "object" && typeof entry.method === "string" && typeof entry.timestamp === "number"
      ? [{ method: entry.method, timestamp: entry.timestamp }]
      : [],
  );
}
