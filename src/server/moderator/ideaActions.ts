"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { cycle, email, events as eventConfig, moderator } from "@/config/app";
import { charCount } from "@/lib/ideas";
import { hasDepartment, isDepartmentKey } from "@/lib/departments";
import type { ModActionError, ModActionResult, SendTopResult } from "@/lib/moderator";
import { cleanText } from "@/server/ideas/validate";
import { createAdminClient } from "@/server/db/client";
import { handledByReady } from "@/server/db/handledBy";
import { requireStaffAction } from "./guard";

/*
 * Idéer and Månadens topp 5 (brief 5.15 points 2 and 3, plan P1-2 to P1-4). Every action checks the session
 * again, validates its input and calls one database function that checks the account once more, changes the
 * data, writes the moderation log row and queues the followers' digests in the same transaction. refresh() makes the
 * reply carry the page as it is afterwards, so the browser needs no second request.
 */

const fail = (error: ModActionError): ModActionResult => ({ ok: false, error });

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[moderator] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

const text = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((v) => cleanText(v, true))
    .refine((v) => charCount(v) <= max);

const statusSchema = z.object({
  id: z.uuid(),
  /* Planerad only keeps its status here (to change who handles it); the database refuses it for other ideas. */
  status: z.enum([...moderator.settableStatuses, "planned"] as const),
  reason: text(moderator.statusReasonMax),
  reasonEn: text(moderator.statusReasonMax),
  outcome: text(eventConfig.outcomeMax).optional(),
  outcomeEn: text(eventConfig.outcomeMax).optional(),
  /* Who handles the idea (phase 15): a key from the config list, or empty for Ungdomsrådet. */
  handler: z
    .string()
    .max(40)
    .refine((v) => v === "" || isDepartmentKey(v))
    .optional(),
});

const replySchema = z.object({
  id: z.uuid(),
  reply: text(moderator.councilReplyMax),
  replyEn: text(moderator.councilReplyMax),
});

const known: Record<string, ModActionError | undefined> = {
  unchanged: "unchanged",
  invalid: "invalid",
  gone: "gone",
  cycle_closing: "cycleClosing",
  not_ready: "notReady",
  already: "already",
};

/**
 * Ändra status. Inte just nu needs a reason (Swedish); Klar needs an outcome text (decision Q13, plan Q1-4).
 * The other statuses clear both. From Skickad till ungdomsrådet on it also sets who handles the idea (phase 15).
 */
type StatusInput = {
  id: string;
  status: string;
  reason: string;
  reasonEn: string;
  outcome?: string;
  outcomeEn?: string;
  handler?: string;
};

export async function setIdeaStatus(input: StatusInput): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  if (parsed.data.status === "not_now" && !parsed.data.reason) return fail("invalid");
  if (parsed.data.status === "done" && !parsed.data.outcome) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_set_status", {
      p_actor: staff.userId,
      p_idea: parsed.data.id,
      p_status: parsed.data.status,
      p_reason: parsed.data.reason || null,
      p_reason_en: parsed.data.reasonEn || null,
      p_hour: email.digestHour,
      p_time_zone: cycle.timeZone,
      p_outcome: parsed.data.status === "done" ? parsed.data.outcome || null : null,
      p_outcome_en: parsed.data.status === "done" ? parsed.data.outcomeEn || null : null,
      // Until the phase 15 update has run, the database function has no p_handler.
      ...((await handledByReady()) ? { p_handler: hasDepartment(parsed.data.status) ? parsed.data.handler || null : null } : {}),
    });
    if (error) throw error;
    if (data === "ok") return { ok: true };
    return fail(known[data as string] ?? "generic");
  } catch (error) {
    logError("set status", error);
    return fail("generic");
  }
}

/** Ungdomsrådets svar. An empty Swedish text removes the reply. */
export async function setCouncilReply(input: { id: string; reply: string; replyEn: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const parsed = replySchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_set_council_reply", {
      p_actor: staff.userId,
      p_idea: parsed.data.id,
      p_reply: parsed.data.reply || null,
      p_reply_en: parsed.data.replyEn || null,
    });
    if (error) throw error;
    if (data === "ok") return { ok: true };
    return fail(known[data as string] ?? "generic");
  } catch (error) {
    logError("council reply", error);
    return fail("generic");
  }
}

/** Skicka till ungdomsrådet for one prepared month. Sent once; changed ideas are skipped (plan P2-6). */
export async function sendTopFive(input: { cycleId: string }): Promise<SendTopResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const id = z.uuid().safeParse(input.cycleId);
  if (!id.success) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("mod_send_cycle", {
      p_actor: staff.userId,
      p_cycle: id.data,
      p_hour: email.digestHour,
      p_time_zone: cycle.timeZone,
    });
    if (error) throw error;
    const result = data as { result?: string; sent?: number } | null;
    if (result?.result === "ok") return { ok: true, sent: Number(result.sent ?? 0) };
    return { ok: false, error: known[result?.result ?? ""] ?? "generic" };
  } catch (error) {
    logError("send top 5", error);
    return { ok: false, error: "generic" };
  }
}
