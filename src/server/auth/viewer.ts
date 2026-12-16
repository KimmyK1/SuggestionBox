import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { privacy } from "@/config/app";
import { maskEmail, signedOutViewer, type Viewer } from "@/lib/auth";
import { createAdminClient, createUserClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { isSharedRequest } from "./shared";

type ProfileRow = {
  role?: string;
  active: boolean;
  age_confirmed_at: string | null;
  privacy_consent_version: string | null;
  privacy_consent_at: string | null;
};

/** True when the person has confirmed the age and the current version of the privacy text. */
export function hasConsent(profile: ProfileRow | null): boolean {
  return Boolean(
    profile?.age_confirmed_at && profile.privacy_consent_at && profile.privacy_consent_version === privacy.consentVersion,
  );
}

/** Builds the viewer for a verified user id. The profile is read with the secret key, so the id must be verified first. */
export async function viewerFor(userId: string, email: string | undefined, shared = false): Promise<Viewer> {
  const { data: profile } = await createAdminClient()
    .from("profiles")
    .select("role, active, age_confirmed_at, privacy_consent_version, privacy_consent_at")
    .eq("id", userId)
    .maybeSingle<ProfileRow>();
  // Staff use the moderator area. In the youth app a staff session counts as signed out, so it never
  // sees the consent screen, Mina idéer or the account settings.
  if (!profile || !profile.active || profile.role !== "youth") return signedOutViewer;
  const consent = hasConsent(profile);
  return { signedIn: consent, needsConsent: !consent, maskedEmail: email ? maskEmail(email) : null, shared };
}

/** The signed-in person for this request, from the session cookies (the token is verified). */
export async function getViewer(): Promise<Viewer> {
  if (!hasSupabaseEnv()) return signedOutViewer;
  try {
    const supabase = await createUserClient();
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub) return signedOutViewer;
    return await viewerFor(claims.sub, typeof claims.email === "string" ? claims.email : undefined, await isSharedRequest());
  } catch {
    return signedOutViewer;
  }
}

/** The verified user for a server action, or null. Uses the auth server, not only the cookie. */
export async function currentUser() {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createUserClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

type AccountRow = {
  role: string;
  active: boolean;
  age_confirmed_at: string | null;
  privacy_consent_version: string | null;
  privacy_consent_at: string | null;
};

/** The verified youth account for this request, or why there is none. */
export async function youthAccount(): Promise<{ ok: true; userId: string; client: SupabaseClient } | { ok: false; error: "signedOut" | "notAllowed" }> {
  const current = await currentUser();
  if (!current) return { ok: false, error: "signedOut" };
  const { data: profile } = await createAdminClient()
    .from("profiles")
    .select("role, active, age_confirmed_at, privacy_consent_version, privacy_consent_at")
    .eq("id", current.user.id)
    .maybeSingle<AccountRow>();
  if (!profile || !profile.active || !hasConsent(profile)) return { ok: false, error: "signedOut" };
  // Staff do not post ideas or vote (brief section 4).
  if (profile.role !== "youth") return { ok: false, error: "notAllowed" };
  return { ok: true, userId: current.user.id, client: current.supabase };
}
