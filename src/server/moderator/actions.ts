"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { limits, merging, moderator, removeReasons, retention, similarityThreshold, synonyms } from "@/config/app";
import { charCount } from "@/lib/ideas";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { MergeInput, MergeSearchResult, ModActionError, ModActionResult } from "@/lib/moderator";
import { cleanText } from "@/server/ideas/validate";
import { takeRateLimit } from "@/server/auth/rateLimit";
import { createAdminClient } from "@/server/db/client";
import { loadDuplicateIdeas } from "./data";
import { requireStaffAction } from "./guard";

/*
 * Moderator actions (brief 5.8, 5.15). Every action:
 * 1. checks the session again (active staff with password and two-factor; admin for the admin actions),
 *    because server actions can be called from any page, not only from the moderator area;
 * 2. validates its input;
 * 3. calls one database function that checks the account once more, changes the data and writes the
 *    moderation log row in the same transaction;
 * 4. calls refresh(), so the reply already carries the page as it is afterwards: the browser makes one request,
 *    not a second one for the new data (searchMergeIdeas only reads, so it does not).
 * Nothing here throws to the client.
 */

const fail = (error: ModActionError): ModActionResult => ({ ok: false, error });
const ok: ModActionResult = { ok: true };

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[moderator] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

const idSchema = z.uuid();
const idsSchema = z.array(z.uuid()).min(1).max(moderator.pageSize);

const editSchema = z.object({
  id: z.uuid(),
  title: z
    .string()
    .max(1000)
    .transform((v) => cleanText(v, false))
    .refine((v) => charCount(v) >= limits.ideaTitleMin && charCount(v) <= limits.ideaTitleMax),
  description: z
    .string()
    .max(4000)
    .transform((v) => cleanText(v, true))
    .refine((v) => charCount(v) <= limits.ideaDescriptionMax)
    .transform((v) => v || null),
});

const removeSchema = z.object({
  id: z.uuid(),
  reason: z.enum(removeReasons),
  note: z
    .string()
    .max(2000)
    .transform((v) => cleanText(v, false))
    .refine((v) => charCount(v) <= moderator.removeNoteMax)
    .transform((v) => v || null),
});

const mergeSchema = z
  .object({
    mainId: z.uuid(),
    otherIds: z.array(z.uuid()).min(1).max(merging.maxGroupSize),
    /** New text for the kept idea, or null to keep it as it is. */
    text: editSchema.pick({ title: true, description: true }).nullable(),
  })
  .refine((v) => !v.otherIds.includes(v.mainId) && new Set(v.otherIds).size === v.otherIds.length);

const searchSchema = z.object({
  ideaId: z.uuid(),
  /** Empty: search with the idea's own text. */
  query: z.string().max(500).transform((v) => cleanText(v, false)),
});

const inviteSchema = z.object({
  name: z
    .string()
    .max(500)
    .transform((v) => cleanText(v, false))
    .refine((v) => charCount(v) >= 1 && charCount(v) <= moderator.displayNameMax),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});

/** Maps a database result word to an action result. */
function fromResult(result: unknown): ModActionResult {
  if (result === "ok") return ok;
  if (result === "gone" || result === "not_new") return fail("gone");
  if (result === "unchanged") return fail("unchanged");
  if (result === "self") return fail("self");
  if (result === "not_allowed") return fail("session");
  if (result === "stale") return fail("gone");
  if (result === "invalid") return fail("invalid");
  if (result === "cycle_closing") return fail("cycleClosing");
  if (result === "expired") return fail("expired");
  if (result === "later_merge") return fail("laterMerge");
  return fail("generic");
}

/** Markera som granskad, for one idea or a batch. In Anmälda it also closes the reports and keeps the idea. */
export async function markReviewed(input: { ids: string[]; closeReports: boolean }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const ids = idsSchema.safeParse(input.ids);
  if (!ids.success || typeof input.closeReports !== "boolean") return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_mark_reviewed", {
      p_actor: staff.userId,
      p_ideas: ids.data,
      p_resolve_reports: input.closeReports,
    });
    if (error) throw error;
    return typeof data === "number" && data > 0 ? ok : fail("gone");
  } catch (error) {
    logError("mark reviewed", error);
    return fail("generic");
  }
}

/** Godkänn: publishes a held idea. */
export async function approveIdea(input: { id: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_approve", { p_actor: staff.userId, p_idea: id.data });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("approve", error);
    return fail("generic");
  }
}

/** Redigera: title and description. The original is kept in the moderation log for 30 days. */
export async function editIdea(input: { id: string; title: string; description: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_edit", {
      p_actor: staff.userId,
      p_idea: parsed.data.id,
      p_title: parsed.data.title,
      p_description: parsed.data.description,
    });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("edit", error);
    return fail("generic");
  }
}

/** Ta bort: reason from the config list plus optional free text. */
export async function removeIdea(input: { id: string; reason: string; note: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_remove", {
      p_actor: staff.userId,
      p_idea: parsed.data.id,
      p_reason: parsed.data.reason,
      p_note: parsed.data.note,
    });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("remove", error);
    return fail("generic");
  }
}

/**
 * Slå ihop (brief 5.9): the other ideas are merged into the kept one, optionally with a new text for it.
 * The database checks every rule again and does it all in one transaction with the log row (plan N1-35).
 */
export async function mergeIdeas(input: MergeInput): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_merge", {
      p_actor: staff.userId,
      p_main: parsed.data.mainId,
      p_others: parsed.data.otherIds,
      p_title: parsed.data.text?.title ?? null,
      p_description: parsed.data.text?.description ?? null,
    });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("merge", error);
    return fail("generic");
  }
}

/** Avfärda: the ideas are never suggested together again. They can still be merged by hand. */
export async function dismissDuplicates(input: { ids: string[] }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const ids = z.array(z.uuid()).min(2).max(merging.maxGroupSize).safeParse(input.ids);
  if (!ids.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_dismiss_merge", { p_actor: staff.userId, p_ideas: ids.data });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("dismiss merge", error);
    return fail("generic");
  }
}

/** Admin: Ångra sammanslagning, within retention.mergeUndoDays days. Votes were never moved, so counts are right at once. */
export async function undoMerge(input: { mergeId: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction({ admin: true });
  if (!staff) return fail("session");
  refresh();
  const id = idSchema.safeParse(input.mergeId);
  if (!id.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_undo_merge", {
      p_actor: staff.userId,
      p_merge: id.data,
      p_days: retention.mergeUndoDays,
    });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("undo merge", error);
    return fail("generic");
  }
}

/**
 * Slå ihop dialog: the ideas most similar to an idea, or to a typed search, that it could be merged with.
 * Public, not merged ideas in any status; the screen marks the ones that cannot be merged away.
 */
export async function searchMergeIdeas(input: { ideaId: string; query: string }): Promise<MergeSearchResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const admin = createAdminClient();
    let text = parsed.data.query;
    if (!text) {
      const { data: idea, error } = await admin
        .from("ideas")
        .select("title, description")
        .eq("id", parsed.data.ideaId)
        .maybeSingle<{ title: string; description: string | null }>();
      if (error) throw error;
      if (!idea) return { ok: false, error: "gone" };
      text = `${idea.title} ${idea.description ?? ""}`;
    }
    // A typed search is short, so it gets a lower bar than the suggestions.
    const { data, error } = await admin.rpc("similar_ideas", {
      p_text: text,
      p_synonyms: synonyms,
      p_threshold: parsed.data.query ? similarityThreshold / 2 : similarityThreshold,
      p_limit: merging.searchResults,
      p_only_new: false,
      p_exclude_idea: parsed.data.ideaId,
      p_exclude_author: null,
    });
    if (error) throw error;
    const ids = ((data ?? []) as { idea_id: string }[]).map((r) => r.idea_id).filter((id) => id !== parsed.data.ideaId);
    const [source, ...ideas] = await loadDuplicateIdeas(staff, [parsed.data.ideaId, ...ids]);
    // The idea itself must still be public and not merged, or there is nothing to merge.
    if (!source || source.id !== parsed.data.ideaId) return { ok: false, error: "gone" };
    return { ok: true, source, ideas };
  } catch (error) {
    logError("merge search", error);
    return { ok: false, error: "generic" };
  }
}

/**
 * Admin: invites a moderator by email (Supabase invite). The new account becomes a moderator at once;
 * the email link opens the welcome page, where the person chooses a password and sets up two-factor.
 */
export async function inviteModerator(input: { name: string; email: string; locale: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction({ admin: true });
  if (!staff) return fail("session");
  refresh();
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  try {
    if (!(await takeRateLimit("mod_invite", staff.userId, moderator.invitesPerAdminPerHour))) return fail("tooMany");
    const admin = createAdminClient();
    const { data: existing } = await admin.rpc("auth_user_id_by_email", { p_email: parsed.data.email });
    if (typeof existing === "string") return fail("exists");

    // The link goes to this site's welcome page; the address must be in Supabase's Redirect URLs (README).
    const origin = (await headers()).get("origin");
    if (!origin) return fail("generic");
    const { data, error } = await admin.auth.admin.inviteUserByEmail(parsed.data.email, {
      redirectTo: `${origin}${moderatorPaths.welcome}`,
      data: { locale: input.locale === "en" ? "en" : "sv" },
    });
    if (error || !data.user) {
      if (error?.code === "email_exists" || error?.status === 422) return fail("exists");
      logError("invite", error);
      return fail("generic");
    }
    const { data: made, error: makeError } = await admin.rpc("make_moderator", {
      p_actor: staff.userId,
      p_target: data.user.id,
      p_name: parsed.data.name,
    });
    if (makeError || made !== "ok") {
      // Never leave a half-made account behind.
      await admin.auth.admin.deleteUser(data.user.id);
      if (makeError) logError("make moderator", makeError);
      return fail("generic");
    }
    return ok;
  } catch (error) {
    logError("invite", error);
    return fail("generic");
  }
}

/**
 * Admin: Skicka ny inbjudan, for a moderator whose invitation link expired before it was used
 * (the link lasts as long as a sign-in code, 10 minutes). Supabase sends a new link to the same account
 * and the old one stops working. The database checks first (admin, active moderator, not oneself, link
 * unused) and writes the log row only after the email went out.
 */
export async function resendInvite(input: { id: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction({ admin: true });
  if (!staff) return fail("session");
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return fail("invalid");
  try {
    if (!(await takeRateLimit("mod_invite", staff.userId, moderator.invitesPerAdminPerHour))) return fail("tooMany");
    const admin = createAdminClient();
    const args = { p_actor: staff.userId, p_target: id.data };
    const { data: allowed, error: checkError } = await admin.rpc("mod_reinvite", { ...args, p_log: false });
    if (checkError) throw checkError;
    if (allowed === "used") return fail("used");
    if (allowed !== "ok") return fromResult(allowed);

    const { data: found, error: userError } = await admin.auth.admin.getUserById(id.data);
    if (userError || !found.user?.email) {
      logError("reinvite user", userError);
      return fail("gone");
    }
    const origin = (await headers()).get("origin");
    if (!origin) return fail("generic");
    const locale = found.user.user_metadata?.locale === "en" ? "en" : "sv";
    const { error } = await admin.auth.admin.inviteUserByEmail(found.user.email, {
      redirectTo: `${origin}${moderatorPaths.welcome}`,
      data: { locale },
    });
    if (error) {
      if (error.code === "email_exists" || error.status === 422) return fail("used");
      if (error.status === 429) return fail("tooMany");
      logError("reinvite", error);
      return fail("generic");
    }

    const { error: logRowError } = await admin.rpc("mod_reinvite", { ...args, p_log: true });
    if (logRowError) logError("reinvite log", logRowError);
    return ok;
  } catch (error) {
    logError("reinvite", error);
    return fail("generic");
  }
}

/**
 * Admin: deactivates or reactivates a staff account. A deactivated account is also banned in Supabase Auth,
 * so it cannot sign in or refresh its session; the area itself refuses it at once (active is checked on every request).
 */
export async function setModeratorActive(input: { id: string; active: boolean }): Promise<ModActionResult> {
  const staff = await requireStaffAction({ admin: true });
  if (!staff) return fail("session");
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success || typeof input.active !== "boolean") return fail("invalid");
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("set_staff_active", {
      p_actor: staff.userId,
      p_target: id.data,
      p_active: input.active,
    });
    if (error) throw error;
    const result = fromResult(data);
    if (!result.ok) return result;
    const banned = await admin.auth.admin.updateUserById(id.data, { ban_duration: input.active ? "none" : "876000h" });
    if (banned.error) logError("ban", banned.error);
    return ok;
  } catch (error) {
    logError("set active", error);
    return fail("generic");
  }
}

/**
 * Admin: resets another staff member's two-step verification (decision P6-2, plan P1-11), for example after a lost
 * phone. The database checks first (admin, active staff, not oneself, something set up); then every authenticator
 * is removed through the Supabase admin API; then the database ends the person's sessions and writes the log row.
 * At the next sign-in the person sets up the authenticator app again with a new QR code.
 */
export async function resetTwoFactor(input: { id: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction({ admin: true });
  if (!staff) return fail("session");
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return fail("invalid");
  try {
    const admin = createAdminClient();
    const args = { p_actor: staff.userId, p_target: id.data };
    const { data: allowed, error: checkError } = await admin.rpc("mod_reset_mfa", { ...args, p_log: false });
    if (checkError) throw checkError;
    if (allowed === "none") return fail("none");
    if (allowed !== "ok") return fromResult(allowed);

    const { data: factors, error: listError } = await admin.auth.admin.mfa.listFactors({ userId: id.data });
    if (listError) throw listError;
    for (const factor of factors?.factors ?? []) {
      const { error } = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId: id.data });
      if (error) throw error;
    }

    const { data: logged, error: resultError } = await admin.rpc("mod_reset_mfa", { ...args, p_log: true });
    if (resultError) throw resultError;
    return logged === "ok" ? ok : fromResult(logged);
  } catch (error) {
    logError("reset two-step", error);
    return fail("generic");
  }
}
