"use server";

import { z } from "zod";
import { limits, locales, privacy } from "@/config/app";
import { signedOutViewer, type AuthError, type AuthResult } from "@/lib/auth";
import { createAdminClient, createUserClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { clientIp, takeRateLimit } from "./rateLimit";
import { clearSharedCookies, isSharedRequest, startSharedSignIn } from "./shared";
import { currentUser, hasConsent, viewerFor } from "./viewer";

/*
 * Email sign-in with a 6-digit code (brief 5.6), consent, sign out and account deletion.
 * Every action validates its input and returns a result the sheet can show. Nothing here throws to the client.
 */

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const localeSchema = z.enum(locales);
const themeSchema = z.enum(["light", "dark"]);
const codeSchema = z.string().regex(new RegExp(`^\\d{${limits.codeLength}}$`));

const fail = (error: AuthError): AuthResult => ({ ok: false, error });

/** True for a youth account. Staff accounts are never changed by the youth sign-in actions. */
async function isYouth(userId: string): Promise<boolean> {
  const { data } = await createAdminClient().from("profiles").select("role").eq("id", userId).maybeSingle<{ role: string }>();
  return data?.role === "youth";
}

/**
 * Deletes a youth account through the one safe database path (plan S3): public.delete_youth_account refuses staff
 * accounts, deletes the person's ideas that were never public, then the auth user; the cascades do the rest.
 */
async function deleteYouthAccount(userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("delete_youth_account", { p_user: userId, p_dry_run: false });
  if (error) throw error;
  return (data as { result?: string } | null)?.result === "deleted";
}

/** Server log line for the owner. Never includes the email address or the code. */
function logAuthError(step: string, error: unknown) {
  const e = error as { code?: string; status?: number; message?: string } | null;
  console.warn(`[sign-in] ${step} failed: ${e?.code ?? "no code"} (${e?.status ?? "no status"}) ${e?.message ?? ""}`);
}

export async function requestCode(input: { email: string; locale: string }): Promise<AuthResult> {
  const email = emailSchema.safeParse(input.email);
  if (!email.success) return fail("invalidEmail");
  const locale = localeSchema.catch("sv").parse(input.locale);
  if (!hasSupabaseEnv()) return fail("notConfigured");

  try {
    const ip = await clientIp();
    const allowed =
      (await takeRateLimit("code_email", email.data, limits.codeRequestsPerEmailPerHour)) &&
      (await takeRateLimit("code_ip", ip, limits.codeRequestsPerIpPerHour));
    if (!allowed) return fail("tooMany");

    // The code email is written in the language stored on the account (see README, email template).
    // For someone who already has an account, store the language they use right now before sending.
    const admin = createAdminClient();
    const { data: existingId } = await admin.rpc("auth_user_id_by_email", { p_email: email.data });
    if (typeof existingId === "string") {
      // Staff accounts sign in only with password and two-factor in the moderator area. No code is sent,
      // and the answer looks the same as for everyone else, so this form does not tell which emails are staff.
      if (!(await isYouth(existingId))) return { ok: true, viewer: signedOutViewer };
      await admin.auth.admin.updateUserById(existingId, { user_metadata: { locale } });
    }

    const supabase = await createUserClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.data,
      options: { shouldCreateUser: true, data: { locale } },
    });
    if (error) {
      logAuthError("send code", error);
      return fail("sendFailed");
    }
    return { ok: true, viewer: signedOutViewer };
  } catch (error) {
    logAuthError("send code", error);
    return fail("sendFailed");
  }
}

/** shared: the "Delad enhet" switch on the sign-in sheet (plan U4). */
export async function verifyCode(input: { email: string; code: string; shared?: boolean }): Promise<AuthResult> {
  const email = emailSchema.safeParse(input.email);
  const code = codeSchema.safeParse(input.code);
  if (!email.success) return fail("invalidEmail");
  if (!code.success) return fail("badCode");
  if (!hasSupabaseEnv()) return fail("notConfigured");

  const shared = input.shared === true;

  try {
    const supabase = await createUserClient({ shared });
    const { data, error } = await supabase.auth.verifyOtp({ email: email.data, token: code.data, type: "email" });
    if (error || !data.user) {
      if (error?.status === 429) return fail("tooMany");
      if (error && error.code !== "otp_expired" && error.status !== 403) logAuthError("verify code", error);
      return fail("badCode");
    }
    const now = new Date().toISOString();
    // Start of the 90-day session (the proxy ends it, see src/proxy.ts).
    await createAdminClient()
      .from("profiles")
      .update({ session_started_at: now, last_active_at: now })
      .eq("id", data.user.id);
    await startSharedSignIn(shared);
    return { ok: true, viewer: await viewerFor(data.user.id, data.user.email, shared) };
  } catch (error) {
    logAuthError("verify code", error);
    return fail("generic");
  }
}

export async function acceptConsent(input: { ageConfirmed: boolean; locale: string; theme: string }): Promise<AuthResult> {
  if (input.ageConfirmed !== true) return fail("ageRequired");
  try {
    const current = await currentUser();
    if (!current) return fail("generic");
    if (!(await isYouth(current.user.id))) return fail("generic");
    const now = new Date().toISOString();
    const { error } = await createAdminClient()
      .from("profiles")
      .update({
        age_confirmed_at: now,
        privacy_consent_version: privacy.consentVersion,
        privacy_consent_at: now,
        locale: localeSchema.catch("sv").parse(input.locale),
        theme: themeSchema.catch("dark").parse(input.theme),
      })
      .eq("id", current.user.id);
    if (error) throw error;
    return { ok: true, viewer: await viewerFor(current.user.id, current.user.email, await isSharedRequest()) };
  } catch (error) {
    logAuthError("consent", error);
    return fail("generic");
  }
}

/**
 * Leaving the consent screen without accepting. A brand new account that never gave consent
 * holds nothing but the email, so it is deleted at once. An older account (new consent text) is only signed out.
 */
export async function cancelConsent(): Promise<AuthResult> {
  try {
    const current = await currentUser();
    if (!current) return { ok: true, viewer: signedOutViewer };
    const admin = createAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("role, active, age_confirmed_at, privacy_consent_version, privacy_consent_at")
      .eq("id", current.user.id)
      .maybeSingle();
    await current.supabase.auth.signOut({ scope: "local" });
    await clearSharedCookies();
    // Only a youth account is ever deleted here; staff accounts have no consent and must never be deleted this way.
    if (profile && profile.role === "youth" && !profile.privacy_consent_at && !hasConsent(profile)) {
      await deleteYouthAccount(current.user.id);
    }
    return { ok: true, viewer: signedOutViewer };
  } catch (error) {
    logAuthError("cancel consent", error);
    return { ok: true, viewer: signedOutViewer };
  }
}

export async function signOut(): Promise<AuthResult> {
  try {
    const current = await currentUser();
    if (current) await current.supabase.auth.signOut({ scope: "local" });
    await clearSharedCookies();
    return { ok: true, viewer: signedOutViewer };
  } catch (error) {
    logAuthError("sign out", error);
    return fail("generic");
  }
}

/**
 * Deletes the account (brief 5.6, plan S3) through public.delete_youth_account: ideas still waiting for a moderator
 * are deleted, then the auth user, which cascades: profile, notification preferences, RSVPs, followed ideas, invite
 * tokens and queued emails are deleted; votes, other ideas, text answers and reports stay, unlinked (on delete set null).
 */
export async function deleteAccount(): Promise<AuthResult> {
  try {
    const current = await currentUser();
    if (!current) return fail("generic");
    const id = current.user.id;
    // Staff accounts are deactivated by an admin (brief 5.15), never deleted from the youth app.
    if (!(await isYouth(id))) return fail("generic");
    await current.supabase.auth.signOut({ scope: "local" });
    await clearSharedCookies();
    if (!(await deleteYouthAccount(id))) throw new Error("account was not deleted");
    return { ok: true, viewer: signedOutViewer };
  } catch (error) {
    logAuthError("delete account", error);
    return fail("generic");
  }
}

/** Language and theme follow the account when signed in (brief 5.13). The language also picks the code email's language. */
export async function savePreferences(input: { locale?: string; theme?: string }): Promise<void> {
  try {
    const current = await currentUser();
    if (!current) return;
    const locale = input.locale === undefined ? undefined : localeSchema.safeParse(input.locale).data;
    const theme = input.theme === undefined ? undefined : themeSchema.safeParse(input.theme).data;
    const update = { ...(locale && { locale }), ...(theme && { theme }) };
    if (Object.keys(update).length === 0) return;
    const admin = createAdminClient();
    await admin.from("profiles").update(update).eq("id", current.user.id);
    if (locale) await admin.auth.admin.updateUserById(current.user.id, { user_metadata: { locale } });
  } catch (error) {
    logAuthError("save preferences", error);
  }
}
