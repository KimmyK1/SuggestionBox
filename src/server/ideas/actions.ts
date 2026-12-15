"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { limits, removeReasons } from "@/config/app";
import {
  type DeleteIdeaResult,
  type MyIdea,
  type MyIdeasResult,
  type PostIdeaResult,
  type RemoveReason,
} from "@/lib/ideas";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { currentUser, hasConsent } from "@/server/auth/viewer";
import { ideaColumns, toIdea, type IdeaRow } from "@/server/youth/data";
import { findHoldRule } from "./holdRules";
import { parseIdea } from "./validate";

/*
 * Posting ideas (brief 5.5, 5.7, 5.8), Mina idéer (5.12) and deleting an own idea while it is Ny (Q24).
 * Every action verifies the user with the auth server and validates its input. Nothing here throws to the client.
 */

type ProfileRow = {
  role: string;
  active: boolean;
  age_confirmed_at: string | null;
  privacy_consent_version: string | null;
  privacy_consent_at: string | null;
};

/** The verified youth account for this request, or why there is none. */
async function youthAccount(): Promise<{ ok: true; userId: string; client: SupabaseClient } | { ok: false; error: "signedOut" | "notAllowed" }> {
  const current = await currentUser();
  if (!current) return { ok: false, error: "signedOut" };
  const { data: profile } = await createAdminClient()
    .from("profiles")
    .select("role, active, age_confirmed_at, privacy_consent_version, privacy_consent_at")
    .eq("id", current.user.id)
    .maybeSingle<ProfileRow>();
  if (!profile || !profile.active || !hasConsent(profile)) return { ok: false, error: "signedOut" };
  // Staff do not post ideas (brief section 4).
  if (profile.role !== "youth") return { ok: false, error: "notAllowed" };
  return { ok: true, userId: current.user.id, client: current.supabase };
}

type MyIdeaRow = IdeaRow & { visibility: string; removed_reason: string | null };

const myIdeaColumns = `${ideaColumns}, visibility, removed_reason`;

function toMyIdea(row: MyIdeaRow): MyIdea {
  const visibility = row.visibility === "held" || row.visibility === "removed" ? row.visibility : "public";
  const reason = (removeReasons as readonly string[]).includes(row.removed_reason ?? "")
    ? (row.removed_reason as RemoveReason)
    : visibility === "removed"
      ? "other"
      : null;
  return { ...toIdea(row), visibility, removedReason: reason };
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
      .select(myIdeaColumns)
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
      .select(myIdeaColumns)
      .is("merged_into", null)
      .order("created_at", { ascending: false })
      .overrideTypes<MyIdeaRow[], { merge: false }>();
    if (error || !data) {
      logError("list", error);
      return { ok: false, error: "generic" };
    }
    return { ok: true, ideas: data.map(toMyIdea) };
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
