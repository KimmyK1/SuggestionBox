"use server";

import { z } from "zod";
import type { VoteResult } from "@/lib/votes";
import { youthAccount } from "@/server/auth/viewer";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";

/*
 * Votes from the deck and the idea detail (brief 5.2, 5.4, 5.7). The user is verified with the auth server,
 * then the database functions check the role and that the idea still competes. One vote per person per idea
 * is the unique key on votes, so a second vote (two quick taps, two tabs) is harmless.
 */

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[votes] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

async function run(fn: "cast_vote" | "remove_vote", ideaId: string): Promise<VoteResult> {
  const id = z.uuid().safeParse(ideaId);
  if (!id.success) return { ok: false, error: "closed" };
  if (!hasSupabaseEnv()) return { ok: false, error: "notConfigured" };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };
    const { data, error } = await createAdminClient().rpc(fn, { p_user: account.userId, p_idea: id.data });
    if (error) {
      logError(fn, error);
      return { ok: false, error: "generic" };
    }
    // 'already' and 'not_voted' mean the vote is already as asked: that counts as done.
    if (data === "ok" || data === "already" || data === "not_voted") return { ok: true };
    if (data === "closed") return { ok: false, error: "closed" };
    if (data === "not_allowed") return { ok: false, error: "notAllowed" };
    return { ok: false, error: "generic" };
  } catch (error) {
    logError(fn, error);
    return { ok: false, error: "generic" };
  }
}

export async function castVote(input: { ideaId: string }): Promise<VoteResult> {
  return run("cast_vote", input.ideaId);
}

export async function removeVote(input: { ideaId: string }): Promise<VoteResult> {
  return run("remove_vote", input.ideaId);
}
