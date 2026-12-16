"use server";

import { z } from "zod";
import { features, limits, merging, removeReasons, similarityThreshold, synonyms } from "@/config/app";
import {
  type DeleteIdeaResult,
  type MyIdea,
  type MyIdeasResult,
  type PostIdeaResult,
  type RemoveReason,
  type SimilarIdeasResult,
} from "@/lib/ideas";
import type { IdeaItem } from "@/lib/youth";
import { takeRateLimit } from "@/server/auth/rateLimit";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { currentUser, youthAccount } from "@/server/auth/viewer";
import { getIdeaByShortId, ideaSelect, toIdea, type IdeaRow } from "@/server/youth/data";
import { findHoldRule } from "./holdRules";
import { parseIdea } from "./validate";

/*
 * Posting ideas (brief 5.5, 5.7, 5.8), Mina idéer (5.12) and deleting an own idea while it is Ny (Q24).
 * Every action verifies the user with the auth server and validates its input. Nothing here throws to the client.
 */

type MyIdeaRow = IdeaRow & {
  visibility: string;
  removed_reason: string | null;
  merged_into: string | null;
  kept_short_id: string | null;
};

const myIdeaColumns = async () => `${await ideaSelect()}, visibility, removed_reason, merged_into, kept_short_id`;

/** kept: the public ideas that merged ideas now belong to, by short id (plan N1-19). */
function toMyIdea(row: MyIdeaRow, kept: ReadonlyMap<string, IdeaItem> = new Map()): MyIdea {
  const visibility = row.visibility === "held" || row.visibility === "removed" ? row.visibility : "public";
  const reason = (removeReasons as readonly string[]).includes(row.removed_reason ?? "")
    ? (row.removed_reason as RemoveReason)
    : visibility === "removed"
      ? "other"
      : null;
  const keptIdea = row.merged_into && row.kept_short_id ? (kept.get(row.kept_short_id) ?? null) : null;
  return { ...toIdea(row), visibility, removedReason: reason, merge: row.merged_into ? { kept: keptIdea } : null };
}

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[ideas] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

export async function postIdea(input: {
  title: string;
  description: string;
  category: string | null;
  place: string | null;
  wantsToHelp: boolean;
  promptId: string | null;
}): Promise<PostIdeaResult> {
  const idea = parseIdea(input);
  if (!idea) return { ok: false, error: "invalid" };
  if (!hasSupabaseEnv()) return { ok: false, error: "notConfigured" };

  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };

    const heldRule = findHoldRule(idea.title, idea.description);
    const { data, error } = await createAdminClient()
      .rpc("post_idea", {
        p_user: account.userId,
        p_title: idea.title,
        p_description: idea.description,
        p_category: idea.category,
        p_place: idea.place,
        p_wants_to_help: idea.wantsToHelp,
        p_prompt: idea.promptId,
        p_held_rule: heldRule,
        p_per_day: limits.ideasPerDay,
        p_per_week: limits.ideasPerWeek,
      })
      .single<{ out_result: string; out_id: string | null }>();
    if (error || !data) {
      logError("post", error);
      return { ok: false, error: "generic" };
    }
    if (data.out_result === "per_day") return { ok: false, error: "perDay" };
    if (data.out_result === "per_week") return { ok: false, error: "perWeek" };
    if (data.out_result === "not_allowed") return { ok: false, error: "notAllowed" };
    if (data.out_result !== "ok" || !data.out_id) return { ok: false, error: "generic" };

    const { data: row, error: readError } = await account.client
      .from("my_ideas")
      .select(await myIdeaColumns())
      .eq("id", data.out_id)
      .single<MyIdeaRow>();
    if (readError || !row) {
      logError("read posted idea", readError);
      return { ok: false, error: "generic" };
    }
    return { ok: true, held: row.visibility === "held", idea: toMyIdea(row) };
  } catch (error) {
    logError("post", error);
    return { ok: false, error: "generic" };
  }
}

/** The signed-in person's own ideas, newest first. */
export async function getMyIdeas(): Promise<MyIdeasResult> {
  if (!hasSupabaseEnv()) return { ok: false, error: "generic" };
  try {
    const current = await currentUser();
    if (!current) return { ok: false, error: "signedOut" };
    const { data, error } = await current.supabase
      .from("my_ideas")
      .select(await myIdeaColumns())
      .order("created_at", { ascending: false })
      .overrideTypes<MyIdeaRow[], { merge: false }>();
    if (error || !data) {
      logError("list", error);
      return { ok: false, error: "generic" };
    }
    // Merged ideas show the idea they now belong to: its status, combined count and detail (public data only).
    const keptIds = [...new Set(data.flatMap((r) => (r.merged_into && r.kept_short_id ? [r.kept_short_id] : [])))];
    const keptIdeas = await Promise.all(keptIds.map((id) => getIdeaByShortId(id).catch(() => null)));
    const kept = new Map(keptIdeas.flatMap((idea) => (idea ? [[idea.shortId, idea] as const] : [])));
    return { ok: true, ideas: data.map((row) => toMyIdea(row, kept)) };
  } catch (error) {
    logError("list", error);
    return { ok: false, error: "generic" };
  }
}

/** Deletes an own idea while it is still Ny (decision Q24). After that it can only be unlinked by deleting the account. */
export async function deleteMyIdea(input: { id: string }): Promise<DeleteIdeaResult> {
  const id = z.uuid().safeParse(input.id);
  if (!id.success || !hasSupabaseEnv()) return { ok: false, error: "notAllowed" };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };
    const { data, error } = await createAdminClient().rpc("delete_own_idea", { p_user: account.userId, p_idea: id.data });
    if (error) {
      logError("delete", error);
      return { ok: false, error: "generic" };
    }
    return data === true ? { ok: true } : { ok: false, error: "notAllowed" };
  } catch (error) {
    logError("delete", error);
    return { ok: false, error: "generic" };
  }
}

/**
 * Duplicate hint before posting (decision Q9, plan N1-31 to N1-34): up to 2 public ideas that still compete
 * (status Ny), not the person's own, that look like the text. Runs only when Posta is pressed. The text is
 * compared inside the database and never leaves the server. If anything fails the sheet just posts.
 */
export async function findSimilarIdeas(input: { title: string; description: string }): Promise<SimilarIdeasResult> {
  if (!features.duplicateHint || !hasSupabaseEnv()) return { ok: true, ideas: [] };
  const parsed = z
    .object({ title: z.string().max(1000), description: z.string().max(4000) })
    .safeParse(input);
  if (!parsed.success) return { ok: true, ideas: [] };
  const text = `${parsed.data.title} ${parsed.data.description}`.trim();
  if (!text) return { ok: true, ideas: [] };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };
    if (!(await takeRateLimit("duplicate_hint", account.userId, merging.duplicateChecksPerHour))) {
      return { ok: false, error: "tooMany" };
    }
    const { data, error } = await createAdminClient().rpc("similar_ideas", {
      p_text: text,
      p_synonyms: synonyms,
      p_threshold: similarityThreshold,
      p_limit: merging.duplicateHintMax,
      p_only_new: true,
      p_exclude_idea: null,
      p_exclude_author: account.userId,
    });
    if (error) throw error;
    const ids = ((data ?? []) as { idea_id: string }[]).map((r) => r.idea_id);
    if (ids.length === 0) return { ok: true, ideas: [] };

    const [ideasRes, votesRes] = await Promise.all([
      account.client.from("public_ideas").select(await ideaSelect()).in("id", ids).overrideTypes<IdeaRow[], { merge: false }>(),
      account.client.from("my_votes").select("idea_id").in("idea_id", ids).overrideTypes<{ idea_id: string }[], { merge: false }>(),
    ]);
    if (ideasRes.error) throw ideasRes.error;
    if (votesRes.error) throw votesRes.error;
    const voted = new Set((votesRes.data ?? []).map((v) => v.idea_id));
    const byId = new Map((ideasRes.data ?? []).map((r) => [r.id, r]));
    return {
      ok: true,
      ideas: ids.flatMap((id) => (byId.has(id) ? [{ ...toIdea(byId.get(id)!), voted: voted.has(id) }] : [])),
    };
  } catch (error) {
    logError("similar", error);
    return { ok: false, error: "generic" };
  }
}
