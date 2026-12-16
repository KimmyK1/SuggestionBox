"use server";

import { z } from "zod";
import { events as eventConfig } from "@/config/app";
import { isRsvpAnswer, type InviteAnswerResult, type RsvpResult } from "@/lib/events";
import { verifyInvite } from "@/lib/inviteLinks";
import { takeRateLimit } from "@/server/auth/rateLimit";
import { youthAccount } from "@/server/auth/viewer";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { tokenSigningSecret } from "@/server/email/env";

/*
 * Answers to events (brief 5.11, 5.14, plan Q1-5, Q1-8). In the app the user is verified with the auth server;
 * from an email the signed, single-use link is the proof. The database functions check the account, that the
 * event is not cancelled and has not started, and keep one answer per person. Nothing here throws to the client.
 */

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[events] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

/** "Kommer du?" Ja / Nej in the Events tab. Can be changed until the event starts. */
export async function setRsvp(input: { eventId: string; answer: string }): Promise<RsvpResult> {
  const id = z.uuid().safeParse(input.eventId);
  if (!id.success || !isRsvpAnswer(input.answer)) return { ok: false, error: "closed" };
  if (!hasSupabaseEnv()) return { ok: false, error: "notConfigured" };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };
    if (!(await takeRateLimit("rsvp", account.userId, eventConfig.rsvpsPerHour))) return { ok: false, error: "tooMany" };
    const { data, error } = await createAdminClient().rpc("rsvp_set", {
      p_user: account.userId,
      p_event: id.data,
      p_answer: input.answer,
    });
    if (error) {
      logError("rsvp", error);
      return { ok: false, error: "generic" };
    }
    if (data === "ok") return { ok: true, answer: input.answer };
    if (data === "closed") return { ok: false, error: "closed" };
    if (data === "not_allowed") return { ok: false, error: "notAllowed" };
    return { ok: false, error: "generic" };
  } catch (error) {
    logError("rsvp", error);
    return { ok: false, error: "generic" };
  }
}

/** The confirm button on the answer page: checks the signature, then saves the answer and uses up the link. */
export async function answerInvite(input: { token: string; answer: string; signature: string }): Promise<InviteAnswerResult> {
  const token = z.uuid().safeParse(input.token);
  const answer = input.answer;
  if (!token.success || !isRsvpAnswer(answer) || typeof input.signature !== "string") return { ok: false, error: "invalid" };
  const secret = tokenSigningSecret();
  if (!secret || !hasSupabaseEnv()) return { ok: false, error: "error" };
  if (!verifyInvite(token.data, answer, input.signature, secret)) return { ok: false, error: "invalid" };
  try {
    const { data, error } = await createAdminClient().rpc("rsvp_by_token", { p_token: token.data, p_answer: answer });
    if (error) throw error;
    if (data === "ok") return { ok: true, answer };
    if (data === "used" || data === "expired" || data === "gone") return { ok: false, error: data };
    return { ok: false, error: "invalid" };
  } catch (error) {
    logError("answer link", error);
    return { ok: false, error: "error" };
  }
}
