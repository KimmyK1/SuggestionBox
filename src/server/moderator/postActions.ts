"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { answerHideReasons, posts as postLimits } from "@/config/app";
import { charCount } from "@/lib/ideas";
import { cleanText } from "@/server/ideas/validate";
import type { PostActionResult, PostSaveResult } from "@/lib/posts";
import { createAdminClient } from "@/server/db/client";
import { parsePostForm } from "@/server/posts/validate";
import { requireStaffAction } from "./guard";
import { loadPostPhase } from "./postsData";

/*
 * Frågor och inlägg (brief 5.15 point 4, plan O1-7 to O1-13). Like the other moderator actions: the session is
 * checked first, the input is validated, and one database function checks the account again, applies the
 * rules and writes the moderation log row in the same transaction. Nothing here throws to the client.
 * refresh() makes the reply carry the page as it is afterwards (not in savePost: the form moves to the list).
 */

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[posts] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

const idSchema = z.uuid();

function fromResult(result: unknown): PostActionResult {
  if (result === "ok") return { ok: true };
  if (result === "draft") return { ok: true, draft: true };
  if (result === "gone") return { ok: false, error: "gone" };
  if (result === "invalid") return { ok: false, error: "dates" };
  if (result === "in_use") return { ok: false, error: "inUse" };
  return { ok: false, error: "generic" };
}

/** Spara: creates a draft (id null) or saves changes. Publishing is a separate step. */
export async function savePost(input: { id: string | null; form: unknown }): Promise<PostSaveResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  const id = input.id === null ? null : idSchema.safeParse(input.id);
  if (id && !id.success) return { ok: false, error: "invalid" };
  try {
    const postId = id ? id.data : null;
    const phase = postId ? await loadPostPhase(staff, postId) : "draft";
    if (!phase) return { ok: false, error: "gone" };
    const parsed = parsePostForm(input.form, phase, new Date());
    if (!parsed.ok) return { ok: false, error: parsed.error, field: parsed.field };
    const { data, error } = await createAdminClient().rpc("mod_save_post", {
      p_actor: staff.userId,
      p_post: postId,
      p_data: parsed.data,
    });
    if (error) throw error;
    const result = (data ?? {}) as { result?: string; id?: string };
    if (result.result === "ok" && result.id) return { ok: true, id: result.id };
    if (result.result === "gone") return { ok: false, error: "gone" };
    if (result.result === "locked") return { ok: false, error: "locked" };
    if (result.result === "invalid") return { ok: false, error: "dates", field: "closes" };
    return { ok: false, error: "generic" };
  } catch (error) {
    // A check in the database (lengths, options) means the form let something through: treat it as invalid.
    if ((error as { code?: string } | null)?.code === "23514") return { ok: false, error: "invalid" };
    logError("save", error);
    return { ok: false, error: "generic" };
  }
}

/** Publicera a draft: open now, or at its opening time. */
export async function publishPost(input: { id: string }): Promise<PostActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("mod_publish_post", { p_actor: staff.userId, p_post: id.data });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("publish", error);
    return { ok: false, error: "generic" };
  }
}

/** Stäng: closes an open post for good; a scheduled post goes back to being a draft. */
export async function closePost(input: { id: string }): Promise<PostActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("mod_close_post", { p_actor: staff.userId, p_post: id.data });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("close", error);
    return { ok: false, error: "generic" };
  }
}

/** Ta bort: drafts, and posts nobody answered and no idea links to. */
export async function deletePost(input: { id: string }): Promise<PostActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("mod_delete_post", { p_actor: staff.userId, p_post: id.data });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("delete", error);
    return { ok: false, error: "generic" };
  }
}

const hideSchema = z.object({
  id: z.uuid(),
  reason: z.enum(answerHideReasons),
  note: z
    .string()
    .max(2000)
    .transform((v) => cleanText(v, false))
    .refine((v) => charCount(v) <= postLimits.hideNoteMax)
    .transform((v) => v || null),
});

/** Dölj a text answer (plan O4-3): reason from the config list plus an optional note, logged against the post. */
export async function hideAnswer(input: { id: string; reason: string; note: string }): Promise<PostActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const parsed = hideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("mod_hide_answer", {
      p_actor: staff.userId,
      p_answer: parsed.data.id,
      p_reason: parsed.data.reason,
      p_note: parsed.data.note,
    });
    if (error) throw error;
    if (data === "invalid") return { ok: false, error: "invalid" };
    return fromResult(data);
  } catch (error) {
    logError("hide answer", error);
    return { ok: false, error: "generic" };
  }
}

/** Visa igen (plan O4-3): admins only. Shows a hidden text answer again, logged against the post. */
export async function unhideAnswer(input: { id: string }): Promise<PostActionResult> {
  const staff = await requireStaffAction({ admin: true });
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const id = idSchema.safeParse(input.id);
  if (!id.success) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("mod_unhide_answer", { p_actor: staff.userId, p_answer: id.data });
    if (error) throw error;
    return fromResult(data);
  } catch (error) {
    logError("unhide answer", error);
    return { ok: false, error: "generic" };
  }
}
