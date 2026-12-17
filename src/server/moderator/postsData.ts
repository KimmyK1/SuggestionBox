import "server-only";

import { holdRules, posts as postLimits, sources, type SourceKey } from "@/config/app";
import {
  answerTypes,
  countsFrom,
  hasCounts,
  isoToStockholmLocal,
  postKinds,
  postLocks,
  postPhase,
  postTabOf,
  type AnswerType,
  type EditablePost,
  type ModPost,
  type PostKind,
  type PostListTab,
  type PostPhase,
  type PostResults,
} from "@/lib/posts";
import { createAdminClient } from "@/server/db/client";
import { toOptions } from "@/server/youth/data";
import type { StaffContext } from "./guard";

/*
 * Data for Frågor och inlägg (brief 5.15 point 4). Read with the secret key, so every loader takes the
 * StaffContext from requireStaffPage. Text answers are read without any user id (decision Q30).
 */

type PostRow = {
  id: string;
  kind: string;
  source: string;
  title: string;
  title_en: string | null;
  body: string | null;
  body_en: string | null;
  answer_type: string | null;
  options: unknown;
  scale_low: string | null;
  scale_low_en: string | null;
  scale_high: string | null;
  scale_high_en: string | null;
  what_next: string | null;
  what_next_en: string | null;
  est_seconds: number | null;
  opens_at: string | null;
  closes_at: string | null;
  status: string;
  is_seed: boolean;
  answers: { count: number }[] | null;
  ideas: { count: number }[] | null;
};

const columns =
  "id, kind, source, title, title_en, body, body_en, answer_type, options, scale_low, scale_low_en, scale_high, " +
  "scale_high_en, what_next, what_next_en, est_seconds, opens_at, closes_at, status, is_seed, answers(count), ideas(count)";

const sourceKeys = sources.map((s) => s.key) as readonly string[];

function checked(staff: StaffContext): void {
  if (!staff?.userId) throw new Error("Moderator data needs a checked staff session.");
}

function fail(what: string, error: { message?: string }): never {
  throw new Error(`Could not load ${what}: ${error.message ?? "unknown error"}`);
}

function toModPost(row: PostRow, now: Date): ModPost {
  const phase = postPhase({ status: row.status, opensAt: row.opens_at, closesAt: row.closes_at }, now);
  return {
    id: row.id,
    kind: (postKinds as readonly string[]).includes(row.kind) ? (row.kind as PostKind) : "info",
    source: (sourceKeys.includes(row.source) ? row.source : "kom") as SourceKey,
    title: row.title,
    answerType: (answerTypes as readonly string[]).includes(row.answer_type ?? "") ? (row.answer_type as AnswerType) : null,
    status: row.status,
    phase,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    answers: row.answers?.[0]?.count ?? 0,
    linkedIdeas: row.ideas?.[0]?.count ?? 0,
    isSeed: row.is_seed,
  };
}

/** Posts in one list tab: Aktiva (open and scheduled, closing soonest first), Utkast and Stängda (newest first). */
export async function getPosts(staff: StaffContext, tab: PostListTab): Promise<{ posts: ModPost[]; counts: Record<PostListTab, number> }> {
  checked(staff);
  const now = new Date();
  const { data, error } = await createAdminClient()
    .from("posts")
    .select(columns)
    .order("created_at", { ascending: false })
    .limit(500)
    .overrideTypes<PostRow[], { merge: false }>();
  if (error) fail("posts", error);
  const all = (data ?? []).map((r) => toModPost(r, now));
  const counts: Record<PostListTab, number> = { active: 0, drafts: 0, closed: 0 };
  for (const p of all) counts[postTabOf(p.phase)] += 1;
  const list = all.filter((p) => postTabOf(p.phase) === tab);
  if (tab === "active") list.sort((a, b) => (a.closesAt ?? "").localeCompare(b.closesAt ?? ""));
  if (tab === "closed") list.sort((a, b) => (b.closesAt ?? "").localeCompare(a.closesAt ?? ""));
  return { posts: list, counts };
}

async function loadRow(id: string): Promise<PostRow | null> {
  const { data, error } = await createAdminClient().from("posts").select(columns).eq("id", id).maybeSingle<PostRow>();
  if (error) fail("post", error);
  return data;
}

/** Where a post stands now, for the server-side form check. Null when it does not exist. */
export async function loadPostPhase(staff: StaffContext, id: string): Promise<PostPhase | null> {
  checked(staff);
  const row = await loadRow(id);
  return row ? postPhase({ status: row.status, opensAt: row.opens_at, closesAt: row.closes_at }, new Date()) : null;
}

/** A post for the form, with what may still change. Null when it does not exist. */
export async function getEditablePost(staff: StaffContext, id: string): Promise<EditablePost | null> {
  checked(staff);
  const row = await loadRow(id);
  if (!row) return null;
  const post = toModPost(row, new Date());
  const opens = row.opens_at ? isoToStockholmLocal(row.opens_at) : { date: "", time: "" };
  const closes = row.closes_at ? isoToStockholmLocal(row.closes_at) : { date: "", time: "" };
  return {
    id: row.id,
    phase: post.phase,
    answers: post.answers,
    linkedIdeas: post.linkedIdeas,
    locks: postLocks(post.phase, post.answers),
    form: {
      kind: post.kind,
      source: post.source,
      title: row.title,
      titleEn: row.title_en ?? "",
      body: row.body ?? "",
      bodyEn: row.body_en ?? "",
      answerType: post.answerType ?? "choice",
      options: toOptions(row.options).map((o) => ({ sv: o.sv, en: o.en ?? "" })),
      scaleLow: row.scale_low ?? "",
      scaleLowEn: row.scale_low_en ?? "",
      scaleHigh: row.scale_high ?? "",
      scaleHighEn: row.scale_high_en ?? "",
      whatNext: row.what_next ?? "",
      whatNextEn: row.what_next_en ?? "",
      estSeconds: row.est_seconds ? String(row.est_seconds) : "",
      opensDate: opens.date,
      opensTime: opens.time,
      closesDate: closes.date,
      closesTime: closes.time,
    },
  };
}

/** Results page: counts for choice and scale polls, text answers newest first with their hold rule mark. */
export async function getPostResults(staff: StaffContext, id: string, page: number): Promise<PostResults | null> {
  checked(staff);
  const row = await loadRow(id);
  if (!row) return null;
  const post = toModPost(row, new Date());
  const options = toOptions(row.options);
  const db = createAdminClient();
  let counts: number[] | null = null;
  let texts: PostResults["texts"] = [];
  let visibleTexts = 0;
  let hasMore = false;
  if (hasCounts(post.answerType)) {
    const { data, error } = await db.rpc("mod_poll_counts", { p_post: id });
    if (error) fail("counts", error);
    counts = countsFrom(post.answerType, options.length, (data as { value: number; answers: number }[] | null) ?? []);
  } else if (post.answerType === "text") {
    const size = postLimits.textAnswersPageSize;
    const from = Math.max(0, page) * size;
    // The page of answers and the number still shown, side by side.
    const [{ data, error }, shown] = await Promise.all([
      db
        .from("answers")
        .select("id, text_answer, matched_rule, created_at, hidden_at, hidden_reason, hidden_note")
        .eq("post_id", id)
        .not("text_answer", "is", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + size)
        .overrideTypes<
          {
            id: string;
            text_answer: string;
            matched_rule: string | null;
            created_at: string;
            hidden_at: string | null;
            hidden_reason: string | null;
            hidden_note: string | null;
          }[],
          { merge: false }
        >(),
      db
        .from("answers")
        .select("id", { count: "exact", head: true })
        .eq("post_id", id)
        .not("text_answer", "is", null)
        .is("hidden_at", null),
    ]);
    if (error) fail("text answers", error);
    if (shown.error) fail("text answer count", shown.error);
    visibleTexts = shown.count ?? 0;
    const rows = data ?? [];
    hasMore = rows.length > size;
    texts = rows.slice(0, size).map((r) => ({
      id: r.id,
      text: r.text_answer,
      rule: (holdRules.rules as readonly string[]).includes(r.matched_rule ?? "") ? r.matched_rule : null,
      createdAt: r.created_at,
      hidden: r.hidden_at ? { reason: r.hidden_reason ?? "other", note: r.hidden_note, at: r.hidden_at } : null,
    }));
  }
  return {
    post: {
      ...post,
      options,
      scaleLow: row.scale_low,
      scaleHigh: row.scale_high,
    },
    counts,
    // Everyone who answered; for multiple choice the counts add up to more (phase 14).
    respondents: post.answers,
    texts,
    visibleTexts,
    page,
    hasMore,
  };
}

/** Titles for log rows about posts. */
export async function postTitles(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await createAdminClient()
    .from("posts")
    .select("id, title")
    .in("id", ids)
    .overrideTypes<{ id: string; title: string }[], { merge: false }>();
  if (error) fail("post titles", error);
  return new Map((data ?? []).map((p) => [p.id, p.title]));
}
