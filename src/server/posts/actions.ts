"use server";

import { posts as postLimits } from "@/config/app";
import { countsFrom, hasCounts, shownResults, type AnswerInput, type AnswerResult, type MyAnswer } from "@/lib/posts";
import { takeRateLimit } from "@/server/auth/rateLimit";
import { youthAccount } from "@/server/auth/viewer";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { findHoldRule } from "@/server/ideas/holdRules";
import { toOptions } from "@/server/youth/data";
import { parseAnswer } from "./validate";

/*
 * Answering a poll (brief 5.10, plan O1-14 to O1-19). The user is verified with the auth server, the database
 * function checks the account and that the poll is open, and the unique key keeps it to one answer per person.
 * Text answers are never held; a matching hold rule is only stored as a mark for moderators (brief 5.8).
 * Nothing here throws to the client.
 */

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[answers] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

export async function answerQuestion(input: AnswerInput): Promise<AnswerResult> {
  const parsed = parseAnswer(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (!hasSupabaseEnv()) return { ok: false, error: "notConfigured" };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };
    if (!(await takeRateLimit("answer", account.userId, postLimits.answersPerHour))) return { ok: false, error: "tooMany" };

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("answer_post", {
      p_user: account.userId,
      p_post: parsed.postId,
      p_choice: parsed.choice,
      p_scale: parsed.scale,
      p_text: parsed.text,
      p_rule: parsed.text ? findHoldRule(parsed.text) : null,
      // Only sent for multiple choice, so the other answer types also work before phase-14.sql.
      ...(parsed.choices ? { p_choices: parsed.choices } : {}),
    });
    if (error) {
      logError("answer", error);
      return { ok: false, error: "generic" };
    }
    if (data === "closed") return { ok: false, error: "closed" };
    if (data === "invalid") return { ok: false, error: "invalid" };
    if (data === "not_allowed") return { ok: false, error: "notAllowed" };
    if (data !== "ok" && data !== "already") return { ok: false, error: "generic" };

    // 'already': answered before (another tab or device). Show that answer, not the one just sent.
    const [mineRes, postRes, countsRes, peopleRes] = await Promise.all([
      admin
        .from("answers")
        .select("*")
        .eq("post_id", parsed.postId)
        .eq("user_id", account.userId)
        .maybeSingle<{ choice_index: number | null; choice_indexes: number[] | null; scale_value: number | null }>(),
      admin.from("posts").select("answer_type, options").eq("id", parsed.postId).maybeSingle<{ answer_type: string; options: unknown }>(),
      admin.rpc("mod_poll_counts", { p_post: parsed.postId }),
      admin.from("answers").select("id", { count: "exact", head: true }).eq("post_id", parsed.postId),
    ]);
    const mine = mineRes.data;
    const myAnswer: MyAnswer =
      mine?.choice_index != null
        ? { kind: "choice", value: mine.choice_index }
        : mine?.choice_indexes
          ? { kind: "multi", values: mine.choice_indexes }
          : mine?.scale_value != null
            ? { kind: "scale", value: mine.scale_value }
            : { kind: "text" };
    // The person answered, so they may see the counts (plan O1-17, O1-18).
    const rawType = postRes.data?.answer_type;
    const type = rawType === "choice" || rawType === "multi" || rawType === "scale" ? rawType : null;
    const rows = (countsRes.data as { value: number; answers: number }[] | null) ?? [];
    const results = hasCounts(type) && !countsRes.error ? countsFrom(type, toOptions(postRes.data?.options).length, rows) : null;
    // Multiple choice: the minimum and the shares are about people, not picked options (phase 14).
    const people = type === "multi" ? (peopleRes.error ? null : (peopleRes.count ?? null)) : undefined;
    if (type === "multi" && people === null) return { ok: true, myAnswer, results: null, fewAnswers: false, respondents: null };
    return { ok: true, myAnswer, ...shownResults(results, undefined, people) };
  } catch (error) {
    logError("answer", error);
    return { ok: false, error: "generic" };
  }
}
