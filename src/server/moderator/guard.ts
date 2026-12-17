import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { moderator } from "@/config/app";
import { handleCode } from "@/lib/handle";
import {
  decideAccess,
  moderatorPaths,
  openPageAllowed,
  parseAmr,
  type Access,
  type AccountProfile,
  type SessionClaims,
  type StaffRole,
} from "@/lib/moderatorAccess";
import { createAdminClient, createUserClient } from "@/server/db/client";
import { hasSupabaseEnv, supabaseSecretKey } from "@/server/db/env";

/*
 * Server guard for the moderator area. Every moderator page and every moderator server action calls it,
 * also when the request proxy already checked: server actions can be called on any path, and a layout
 * check does not protect the pages under it.
 */

export type StaffContext = {
  userId: string;
  role: StaffRole;
  displayName: string | null;
  email: string | null;
  /** Client acting as the moderator (their session, row level security applies). */
  supabase: SupabaseClient;
};

type Session = {
  supabase: SupabaseClient;
  claims: SessionClaims;
  profile: (AccountProfile & { display_name: string | null }) | null;
  email: string | null;
};

/**
 * The verified session and the account's profile. The user is checked with the auth server, not only the cookie.
 * The token's signature is verified first (on the server, with the project's public key), then the auth server
 * check and the profile read run side by side, so a page waits for one database round trip instead of two.
 * The session counts only when the auth server returns the same user as the verified token.
 */
export async function readSession(): Promise<Session | null> {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createUserClient();
  const signedOut = { supabase, claims: null, profile: null, email: null };
  // getClaims verifies the token's signature; aal and amr are read from the verified token only.
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return signedOut;
  const [{ data: userData }, { data: profile }] = await Promise.all([
    supabase.auth.getUser(),
    createAdminClient()
      .from("profiles")
      .select("role, active, display_name")
      .eq("id", claims.sub)
      .maybeSingle<{ role: string; active: boolean; display_name: string | null }>(),
  ]);
  const user = userData.user;
  if (!user || claims.sub !== user.id) return signedOut;
  return {
    supabase,
    claims: { userId: user.id, aal: typeof claims.aal === "string" ? claims.aal : null, amr: parseAmr(claims.amr) },
    profile: profile ?? null,
    email: user.email ?? null,
  };
}

/*
 * One check per request: the layout and the page of the same request share it (React cache is scoped to one
 * server request), so the frame and the page do not each ask the auth server. Every page and action still calls
 * the guard itself; the role and two-factor rules are decided on every call. The sign-in actions read the session
 * with readSession directly, because they change it within the request.
 */
const readStaffSession = cache(readSession);

async function check(needAdmin: boolean): Promise<{ access: Access; context: StaffContext | null }> {
  const session = await readStaffSession();
  if (!session) return { access: { kind: "signIn" }, context: null };
  const access = decideAccess({
    claims: session.claims,
    profile: session.profile,
    nowSeconds: Date.now() / 1000,
    sessionHours: moderator.sessionHours,
    needAdmin,
  });
  if (access.kind !== "allow" || !session.claims) return { access, context: null };
  return {
    access,
    context: {
      userId: session.claims.userId,
      role: access.role,
      displayName: session.profile?.display_name ?? null,
      email: session.email,
      supabase: session.supabase,
    },
  };
}

/** For moderator pages: the staff member, or a 404 (youth, deactivated, not admin) or the sign-in page. */
export async function requireStaffPage(options: { admin?: boolean } = {}): Promise<StaffContext> {
  const { access, context } = await check(Boolean(options.admin));
  if (access.kind === "notFound") notFound();
  if (!context) redirect(moderatorPaths.login);
  return context;
}

/** For moderator server actions: the staff member, or null. Callers answer null with a "session" error. */
export async function requireStaffAction(options: { admin?: boolean } = {}): Promise<StaffContext | null> {
  try {
    const { context } = await check(Boolean(options.admin));
    return context;
  } catch {
    return null;
  }
}

/** For the sign-in and welcome pages: a youth account gets the same 404 as everywhere else in the area. */
export async function guardOpenPage(): Promise<Session | null> {
  const session = await readSession();
  if (session && !openPageAllowed(session.claims, session.profile)) notFound();
  return session;
}

/** What the sign-in page shows: staff with a full session go on to the queue. */
export async function signInPageAccess(): Promise<Access["kind"]> {
  const session = await guardOpenPage();
  if (!session?.claims) return "signIn";
  return decideAccess({
    claims: session.claims,
    profile: session.profile,
    nowSeconds: Date.now() / 1000,
    sessionHours: moderator.sessionHours,
  }).kind;
}

/** "4F9A" for a youth account; the label around it comes from the translations. */
export function anonymousHandle(userId: string): string {
  return handleCode(userId, supabaseSecretKey(), moderator.handleLength);
}
