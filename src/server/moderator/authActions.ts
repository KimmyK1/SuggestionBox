"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { email as emailConfig, moderator } from "@/config/app";
import { methodTime, moderatorPaths } from "@/lib/moderatorAccess";
import type { ModAuthError, ModAuthResult, SecondFactorStep } from "@/lib/moderator";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { clientIp, takeRateLimit } from "@/server/auth/rateLimit";
import { readSession } from "./guard";
import { clearSharedCookies } from "@/server/auth/shared";

/*
 * Moderator sign-in (brief 5.15): email and password, then a TOTP code (Supabase Auth MFA).
 * The first time, the authenticator app is set up with a QR code. Invited moderators choose their password
 * on the welcome page. These actions start a session, so they cannot require one: each checks the account
 * itself (active staff) and answers every failure with the same message, so nobody learns which accounts exist.
 */

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const passwordSchema = z.string().min(moderator.passwordMin).max(moderator.passwordMax);
const codeSchema = z.string().trim().regex(/^\d{6}$/);
const tokenSchema = z.string().trim().min(10).max(200).regex(/^[A-Za-z0-9_-]+$/);

const fail = (error: Extract<ModAuthResult, { ok: false }>["error"]): ModAuthResult => ({ ok: false, error });

function logError(step: string, error: unknown) {
  const e = error as { code?: string; status?: number; message?: string } | null;
  console.warn(`[moderator sign-in] ${step} failed: ${e?.code ?? "no code"} (${e?.status ?? "no status"}) ${e?.message ?? ""}`);
}

async function isActiveStaff(userId: string): Promise<boolean> {
  const { data } = await createAdminClient().rpc("is_active_staff", { p_user: userId });
  return data === true;
}

/** The step after the password: enter the code, or set up the authenticator app first. */
async function secondFactorStep(supabase: SupabaseClient): Promise<SecondFactorStep> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  if (data.totp.some((f) => f.status === "verified")) return { step: "code" };

  // Set-up that was started and never finished: start again with a new secret.
  for (const factor of data.all) {
    if (factor.factor_type === "totp" && factor.status !== "verified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }
  const enrolled = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: moderator.totpIssuer,
    friendlyName: moderator.totpIssuer,
  });
  if (enrolled.error) throw enrolled.error;
  return { step: "setup", qrCode: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret };
}

export async function moderatorSignIn(input: { email: string; password: string }): Promise<ModAuthResult> {
  const email = emailSchema.safeParse(input.email);
  // Any password shape is tried against the limit first, so a wrong format is not a free guess.
  const password = typeof input.password === "string" ? input.password.slice(0, 200) : "";
  if (!email.success || !password) return fail("badSignIn");
  if (!hasSupabaseEnv()) return fail("notConfigured");

  try {
    const allowed =
      (await takeRateLimit("mod_signin_email", email.data, moderator.signInsPerEmailPerHour)) &&
      (await takeRateLimit("mod_signin_ip", await clientIp(), moderator.signInsPerIpPerHour));
    if (!allowed) return fail("tooMany");
    if (!passwordSchema.safeParse(password).success) return fail("badSignIn");

    // A staff sign-in is never a shared-device sign-in (plan U4), even after one on the same browser.
    await clearSharedCookies();
    const session = await readSession();
    if (!session) return fail("notConfigured");
    const { data, error } = await session.supabase.auth.signInWithPassword({ email: email.data, password });
    if (error || !data.user) {
      if (error?.status === 429) return fail("tooMany");
      if (error && error.code !== "invalid_credentials") logError("password", error);
      return fail("badSignIn");
    }
    if (!(await isActiveStaff(data.user.id))) {
      await session.supabase.auth.signOut({ scope: "local" });
      return fail("badSignIn");
    }
    return { ok: true, next: await secondFactorStep(session.supabase) };
  } catch (error) {
    logError("password", error);
    return fail("generic");
  }
}

/** The sign-in page opened with a password session but no second factor yet (for example after a reload). */
export async function moderatorSecondFactor(): Promise<ModAuthResult> {
  try {
    const session = await readSession();
    const claims = session?.claims;
    if (!session || !claims || !(await isActiveStaff(claims.userId))) return fail("session");
    if (methodTime(claims.amr, "password") === null) return fail("session");
    return { ok: true, next: await secondFactorStep(session.supabase) };
  } catch (error) {
    logError("second factor", error);
    return fail("generic");
  }
}

/** Checks the 6-digit code from the authenticator app. On success the session has two factors (aal2). */
export async function moderatorVerifyCode(input: { code: string }): Promise<ModAuthResult> {
  const code = codeSchema.safeParse(input.code);
  if (!code.success) return fail("badCode");
  try {
    const session = await readSession();
    const claims = session?.claims;
    if (!session || !claims || !(await isActiveStaff(claims.userId))) return fail("session");
    if (methodTime(claims.amr, "password") === null) return fail("session");
    if (!(await takeRateLimit("mod_code", claims.userId, moderator.codeTriesPerHour))) return fail("tooMany");

    const { data, error } = await session.supabase.auth.mfa.listFactors();
    if (error) throw error;
    const factor = data.totp.find((f) => f.status === "verified") ?? data.all.find((f) => f.factor_type === "totp");
    if (!factor) return fail("session");
    const verified = await session.supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data });
    if (verified.error) {
      if (verified.error.status === 429) return fail("tooMany");
      return fail("badCode");
    }
    return { ok: true, next: { step: "done" } };
  } catch (error) {
    logError("code", error);
    return fail("generic");
  }
}

/**
 * Welcome page, step 1: the invite link's token is exchanged for a session only when the person presses
 * Fortsätt, so a link checker in the email program cannot use up the one-time link.
 */
export async function acceptInvite(input: { tokenHash: string }): Promise<ModAuthResult> {
  const token = tokenSchema.safeParse(input.tokenHash);
  if (!token.success) return fail("badInvite");
  try {
    const session = await readSession();
    if (!session) return fail("notConfigured");
    const { data, error } = await session.supabase.auth.verifyOtp({ token_hash: token.data, type: "invite" });
    if (error || !data.user) return fail("badInvite");
    if (!(await isActiveStaff(data.user.id))) {
      await session.supabase.auth.signOut({ scope: "local" });
      return fail("badInvite");
    }
    return { ok: true, next: { step: "password" } };
  } catch (error) {
    logError("invite", error);
    return fail("generic");
  }
}

/**
 * Welcome page, step 2: the new moderator chooses a password. Allowed only for an invite session of active
 * staff that has no two-factor yet, so this can never be used to change the password of a set-up account.
 * Then the person is signed in again with the password, which leads to setting up the authenticator app.
 */
export async function chooseModeratorPassword(input: { password: string; repeat: string }): Promise<ModAuthResult> {
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) return fail("weakPassword");
  if (input.repeat !== input.password) return fail("passwordMismatch");
  try {
    const session = await readSession();
    const claims = session?.claims;
    if (!session || !claims || !(await isActiveStaff(claims.userId))) return fail("session");
    if (methodTime(claims.amr, "password") !== null) return fail("session");
    const factors = await session.supabase.auth.mfa.listFactors();
    if (factors.error || factors.data.totp.some((f) => f.status === "verified")) return fail("session");

    const { data: updated, error } = await session.supabase.auth.updateUser({ password: password.data });
    if (error || !updated.user?.email) {
      if (error?.code === "weak_password") return fail("weakPassword");
      logError("choose password", error);
      return fail("generic");
    }
    const signedIn = await session.supabase.auth.signInWithPassword({ email: updated.user.email, password: password.data });
    if (signedIn.error) {
      logError("sign in after password", signedIn.error);
      return fail("generic");
    }
    return { ok: true, next: await secondFactorStep(session.supabase) };
  } catch (error) {
    logError("choose password", error);
    return fail("generic");
  }
}

/** Signs out of this browser and goes to the moderator sign-in. Open to anyone: it only ends the own session. */
export async function moderatorSignOut(): Promise<void> {
  try {
    const session = await readSession();
    if (session?.claims) await session.supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    logError("sign out", error);
  }
  redirect(moderatorPaths.login);
}

/*
 * Glömt lösenord (decision P6-2, plan P1-10). Supabase sends its "Reset password" email (template in the README)
 * with a link to /moderator/nytt-losenord. The answer is the same whether or not the address belongs to staff,
 * so nobody learns which accounts exist. Only active staff who finished their invite get a link.
 */
export async function requestPasswordReset(input: { email: string; locale: string }): Promise<{ ok: true } | { ok: false; error: ModAuthError }> {
  const email = emailSchema.safeParse(input.email);
  if (!email.success) return { ok: false, error: "badEmail" };
  if (!hasSupabaseEnv()) return { ok: false, error: "notConfigured" };
  try {
    const allowed =
      (await takeRateLimit("mod_reset_email", email.data, emailConfig.resetsPerEmailPerHour)) &&
      (await takeRateLimit("mod_reset_ip", await clientIp(), emailConfig.resetsPerIpPerHour));
    if (!allowed) return { ok: false, error: "tooMany" };

    const admin = createAdminClient();
    const { data: userId } = await admin.rpc("auth_user_id_by_email", { p_email: email.data });
    if (typeof userId !== "string" || !(await isActiveStaff(userId))) return { ok: true };
    const { data: found } = await admin.auth.admin.getUserById(userId);
    if (!found.user?.email_confirmed_at) return { ok: true };

    const origin = (await headers()).get("origin");
    if (!origin) return { ok: false, error: "generic" };
    const locale = input.locale === "en" ? "en" : "sv";
    await admin.auth.admin.updateUserById(userId, { user_metadata: { locale } });
    const { error } = await admin.auth.resetPasswordForEmail(email.data, { redirectTo: `${origin}${moderatorPaths.resetPassword}` });
    if (error) logError("reset email", error);
    return { ok: true };
  } catch (error) {
    logError("reset request", error);
    return { ok: false, error: "generic" };
  }
}

/** True when the session came from a reset link (and not from the password sign-in). */
function isRecoverySession(amr: Parameters<typeof methodTime>[0]): boolean {
  return methodTime(amr, "recovery") !== null && methodTime(amr, "password") === null;
}

/**
 * New password page, step 1: the link's token is used only when the person presses Fortsätt (link checkers).
 * With two-step verification set up, the code comes next; without it, the new password.
 */
export async function acceptRecovery(input: { tokenHash: string }): Promise<ModAuthResult> {
  const token = tokenSchema.safeParse(input.tokenHash);
  if (!token.success) return fail("badReset");
  try {
    const session = await readSession();
    if (!session) return fail("notConfigured");
    const { data, error } = await session.supabase.auth.verifyOtp({ token_hash: token.data, type: "recovery" });
    if (error || !data.user) return fail("badReset");
    if (!(await isActiveStaff(data.user.id))) {
      await session.supabase.auth.signOut({ scope: "local" });
      return fail("badReset");
    }
    const factors = await session.supabase.auth.mfa.listFactors();
    if (factors.error) throw factors.error;
    return { ok: true, next: factors.data.totp.some((f) => f.status === "verified") ? { step: "code" } : { step: "password" } };
  } catch (error) {
    logError("reset link", error);
    return fail("generic");
  }
}

/** New password page, step 2 (two-step verification set up): the code from the authenticator app. */
export async function recoveryVerifyCode(input: { code: string }): Promise<ModAuthResult> {
  const code = codeSchema.safeParse(input.code);
  if (!code.success) return fail("badCode");
  try {
    const session = await readSession();
    const claims = session?.claims;
    if (!session || !claims || !(await isActiveStaff(claims.userId)) || !isRecoverySession(claims.amr)) return fail("badReset");
    if (!(await takeRateLimit("mod_code", claims.userId, moderator.codeTriesPerHour))) return fail("tooMany");
    const { data, error } = await session.supabase.auth.mfa.listFactors();
    if (error) throw error;
    const factor = data.totp.find((f) => f.status === "verified");
    if (!factor) return { ok: true, next: { step: "password" } };
    const verified = await session.supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data });
    if (verified.error) return fail(verified.error.status === 429 ? "tooMany" : "badCode");
    return { ok: true, next: { step: "password" } };
  } catch (error) {
    logError("reset code", error);
    return fail("generic");
  }
}

/**
 * New password page, step 3: saves the password, then signs the person out everywhere, so they sign in again
 * with the new password (and the code). With two-step verification set up the code must have been given first.
 */
export async function resetModeratorPassword(input: { password: string; repeat: string }): Promise<ModAuthResult> {
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) return fail("weakPassword");
  if (input.repeat !== input.password) return fail("passwordMismatch");
  try {
    const session = await readSession();
    const claims = session?.claims;
    if (!session || !claims || !(await isActiveStaff(claims.userId)) || !isRecoverySession(claims.amr)) return fail("badReset");
    const factors = await session.supabase.auth.mfa.listFactors();
    if (factors.error) throw factors.error;
    if (factors.data.totp.some((f) => f.status === "verified") && claims.aal !== "aal2") return fail("badReset");

    const { error } = await session.supabase.auth.updateUser({ password: password.data });
    if (error) {
      if (error.code === "weak_password") return fail("weakPassword");
      if (error.code === "same_password") return fail("weakPassword");
      logError("reset password", error);
      return fail("generic");
    }
    await session.supabase.auth.signOut({ scope: "global" });
    return { ok: true, next: { step: "resetDone" } };
  } catch (error) {
    logError("reset password", error);
    return fail("generic");
  }
}
