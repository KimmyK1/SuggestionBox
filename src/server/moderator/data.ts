import "server-only";

import {
  cycle,
  holdRules,
  merging,
  moderator,
  reportReasons,
  retention,
  similarityThreshold,
  synonyms,
  type HoldRule,
} from "@/config/app";
import { groupDuplicatePairs, undoDeadline, type CandidatePair, type MergeCandidate } from "@/lib/merge";
import type {
  DuplicateGroup,
  DuplicateIdea,
  DuplicatesData,
  LogEntry,
  QueueData,
  QueueIdea,
  QueueReport,
  QueueTab,
  RecentMerge,
  ReportReasonKey,
  StaffMember,
} from "@/lib/moderator";
import { createAdminClient } from "@/server/db/client";
import { anonymousHandle, type StaffContext } from "./guard";
import { postTitles } from "./postsData";

/*
 * Data for the moderator pages. Read with the secret key, so every function takes the StaffContext that
 * requireStaffPage returned: it cannot be called without the check. Author and reporter ids are turned into
 * anonymous handles here and never leave the server; no youth email address is ever read.
 */

type IdeaRow = {
  id: string;
  short_id: string;
  title: string;
  description: string | null;
  category: string;
  place: string | null;
  status: string;
  visibility: string;
  held_rule: string | null;
  author_id: string | null;
  created_at: string;
  reviewed_at: string | null;
};

type ReportRow = { idea_id: string; user_id: string | null; reason: string | null; created_at: string };

const ideaColumns = "id, short_id, title, description, category, place, status, visibility, held_rule, author_id, created_at, reviewed_at";

/** Loaders take the context from requireStaffPage, so they cannot run without the check. */
function checked(staff: StaffContext): void {
  if (!staff?.userId) throw new Error("Moderator data needs a checked staff session.");
}

function fail(what: string, error: { message?: string }): never {
  throw new Error(`Could not load ${what}: ${error.message ?? "unknown error"}`);
}

function asReason(value: string | null): ReportReasonKey | null {
  return (reportReasons as readonly string[]).includes(value ?? "") ? (value as ReportReasonKey) : null;
}

function asRule(value: string | null): HoldRule | null {
  return (holdRules.rules as readonly string[]).includes(value ?? "") ? (value as HoldRule) : null;
}

function toQueueIdea(row: IdeaRow, reports: QueueReport[], mergedCount: number): QueueIdea {
  return {
    id: row.id,
    shortId: row.short_id,
    title: row.title,
    description: row.description,
    category: row.category,
    place: row.place,
    status: row.status,
    visibility: row.visibility === "held" ? "held" : "public",
    heldRule: asRule(row.held_rule),
    authorHandle: row.author_id ? anonymousHandle(row.author_id) : null,
    createdAt: row.created_at,
    reviewed: row.reviewed_at !== null,
    reports,
    mergedCount,
  };
}

/** Number of ideas merged into each of the given ideas. */
async function mergedCounts(ideaIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (ideaIds.length === 0) return map;
  const { data, error } = await createAdminClient()
    .from("ideas")
    .select("merged_into")
    .in("merged_into", ideaIds)
    .overrideTypes<{ merged_into: string }[], { merge: false }>();
  if (error) fail("merged ideas", error);
  for (const r of data ?? []) map.set(r.merged_into, (map.get(r.merged_into) ?? 0) + 1);
  return map;
}

/** Open reports per idea, with reporter handles. */
async function openReports(ideaIds: string[]): Promise<Map<string, QueueReport[]>> {
  const map = new Map<string, QueueReport[]>();
  if (ideaIds.length === 0) return map;
  const { data, error } = await createAdminClient()
    .from("reports")
    .select("idea_id, user_id, reason, created_at")
    .in("idea_id", ideaIds)
    .is("resolved_at", null)
    .order("created_at", { ascending: false })
    .overrideTypes<ReportRow[], { merge: false }>();
  if (error) fail("reports", error);
  for (const r of data ?? []) {
    const list = map.get(r.idea_id) ?? [];
    list.push({ handle: r.user_id ? anonymousHandle(r.user_id) : null, reason: asReason(r.reason), createdAt: r.created_at });
    map.set(r.idea_id, list);
  }
  return map;
}

/** Ids of public ideas with open reports, oldest report first. */
async function reportedIdeaIds(): Promise<string[]> {
  const { data, error } = await createAdminClient()
    .from("reports")
    .select("idea_id, created_at, ideas!inner(visibility, merged_into)")
    .is("resolved_at", null)
    .eq("ideas.visibility", "public")
    .is("ideas.merged_into", null)
    .order("created_at", { ascending: true })
    .overrideTypes<{ idea_id: string }[], { merge: false }>();
  if (error) fail("reported ideas", error);
  return [...new Set((data ?? []).map((r) => r.idea_id))];
}

export async function getQueue(staff: StaffContext, tab: QueueTab): Promise<QueueData> {
  checked(staff);
  const db = createAdminClient();
  const unreviewed = () =>
    db.from("ideas").select(ideaColumns, { count: "exact" })
      .eq("visibility", "public").is("reviewed_at", null).is("merged_into", null)
      .order("created_at", { ascending: true });
  const held = () =>
    db.from("ideas").select(ideaColumns, { count: "exact" }).eq("visibility", "held").order("created_at", { ascending: true });

  const [unreviewedRes, heldRes, reportedIds] = await Promise.all([
    tab === "unreviewed" ? unreviewed().limit(moderator.pageSize) : unreviewed().limit(1),
    tab === "held" ? held().limit(moderator.pageSize) : held().limit(1),
    reportedIdeaIds(),
  ]);
  if (unreviewedRes.error) fail("queue", unreviewedRes.error);
  if (heldRes.error) fail("held ideas", heldRes.error);

  let rows: IdeaRow[] = [];
  if (tab === "unreviewed") rows = (unreviewedRes.data ?? []) as IdeaRow[];
  if (tab === "held") rows = (heldRes.data ?? []) as IdeaRow[];
  if (tab === "reported" && reportedIds.length > 0) {
    const ids = reportedIds.slice(0, moderator.pageSize);
    const { data, error } = await db.from("ideas").select(ideaColumns).in("id", ids).overrideTypes<IdeaRow[], { merge: false }>();
    if (error) fail("reported ideas", error);
    const byId = new Map((data ?? []).map((r) => [r.id, r]));
    rows = ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  }

  const [reports, merged] = await Promise.all([openReports(rows.map((r) => r.id)), mergedCounts(rows.map((r) => r.id))]);
  return {
    tab,
    items: rows.map((r) => toQueueIdea(r, reports.get(r.id) ?? [], merged.get(r.id) ?? 0)),
    counts: { unreviewed: unreviewedRes.count ?? 0, held: heldRes.count ?? 0, reported: reportedIds.length, duplicates: null },
  };
}

/** Number of items waiting in the three review tabs (Dubbletter is counted only when it is open). */
export async function getQueueCounts(staff: StaffContext): Promise<Record<QueueTab, number>> {
  checked(staff);
  const db = createAdminClient();
  const [a, b, reported] = await Promise.all([
    db.from("ideas").select("id", { count: "exact", head: true }).eq("visibility", "public").is("reviewed_at", null).is("merged_into", null),
    db.from("ideas").select("id", { count: "exact", head: true }).eq("visibility", "held"),
    reportedIdeaIds(),
  ]);
  if (a.error) fail("queue count", a.error);
  if (b.error) fail("held count", b.error);
  return { unreviewed: a.count ?? 0, held: b.count ?? 0, reported: reported.length };
}

/** Number of items waiting in the three review tabs, for the sidebar. */
export async function getQueueTotal(staff: StaffContext): Promise<number> {
  const c = await getQueueCounts(staff);
  return c.unreviewed + c.held + c.reported;
}

type LogRow = {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  before_text: string | null;
  created_at: string;
};

function parseBefore(text: string | null): LogEntry["before"] {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as { title?: unknown; description?: unknown };
    if (typeof value.title !== "string") return null;
    return { title: value.title, description: typeof value.description === "string" ? value.description : null };
  } catch {
    return null;
  }
}

/** Newest moderation log rows first, page by page. */
export async function getLog(staff: StaffContext, page: number): Promise<{ entries: LogEntry[]; hasMore: boolean }> {
  checked(staff);
  const db = createAdminClient();
  const from = Math.max(0, page) * moderator.pageSize;
  const { data, error } = await db
    .from("moderation_log")
    .select("id, actor_id, action, target_type, target_id, reason, before_text, created_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + moderator.pageSize)
    .overrideTypes<LogRow[], { merge: false }>();
  if (error) fail("log", error);
  const rows = (data ?? []).slice(0, moderator.pageSize);

  const staffIds = [...new Set(rows.flatMap((r) => [r.actor_id, r.target_type === "staff" ? r.target_id : null]).filter((v): v is string => Boolean(v)))];
  const mergeIds = [...new Set(rows.filter((r) => r.target_type === "merge" && r.target_id).map((r) => r.target_id as string))];
  const merges = await mergeRows(mergeIds);
  const ideaIds = [
    ...new Set([
      ...rows.filter((r) => r.target_type === "idea" && r.target_id).map((r) => r.target_id as string),
      ...merges.flatMap((m) => [m.main_idea_id, ...m.idea_ids]),
    ]),
  ];
  const postIds = [...new Set(rows.filter((r) => r.target_type === "post" && r.target_id).map((r) => r.target_id as string))];
  const cycleIds = [...new Set(rows.filter((r) => r.target_type === "cycle" && r.target_id).map((r) => r.target_id as string))];
  const [staffRes, ideasRes, posts, cyclesRes] = await Promise.all([
    staffIds.length
      ? db.from("profiles").select("id, display_name").in("id", staffIds).overrideTypes<{ id: string; display_name: string | null }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
    ideaIds.length
      ? db.from("ideas").select("id, title, short_id").in("id", ideaIds).overrideTypes<{ id: string; title: string; short_id: string }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
    postTitles(postIds),
    cycleIds.length
      ? db.from("cycles").select("id, month").in("id", cycleIds).overrideTypes<{ id: string; month: string }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (cyclesRes.error) fail("log cycles", cyclesRes.error);
  const months = new Map((cyclesRes.data ?? []).map((c) => [c.id, c.month]));
  if (staffRes.error) fail("log names", staffRes.error);
  if (ideasRes.error) fail("log ideas", ideasRes.error);
  const names = new Map((staffRes.data ?? []).map((s) => [s.id, s.display_name]));
  const ideas = new Map((ideasRes.data ?? []).map((i) => [i.id, i]));
  const mergeById = new Map(merges.map((m) => [m.id, m]));

  return {
    hasMore: (data ?? []).length > moderator.pageSize,
    entries: rows.map((r) => {
      const idea = r.target_type === "idea" && r.target_id ? ideas.get(r.target_id) : undefined;
      const staffName = r.target_type === "staff" && r.target_id ? (names.get(r.target_id) ?? null) : null;
      // A deleted post's title is only in its log row (kept 30 days, like edited idea text).
      const isPost = r.target_type === "post";
      const postTitle = isPost && r.target_id ? (posts.get(r.target_id) ?? parseBefore(r.before_text)?.title ?? null) : null;
      return {
        id: r.id,
        createdAt: r.created_at,
        actorName: r.actor_id ? (names.get(r.actor_id) ?? null) : null,
        action: r.action,
        targetType: r.target_type,
        targetLabel: idea?.title ?? staffName ?? postTitle,
        targetShortId: idea?.short_id ?? null,
        cycleMonth: r.target_type === "cycle" && r.target_id ? (months.get(r.target_id) ?? null) : null,
        reason: r.reason,
        before: isPost ? null : parseBefore(r.before_text),
        mergeTitles: (() => {
          const m = r.target_type === "merge" && r.target_id ? mergeById.get(r.target_id) : undefined;
          return m ? [m.main_idea_id, ...m.idea_ids].map((id) => ideas.get(id)?.title ?? "?") : null;
        })(),
      };
    }),
  };
}

type MergeRow = {
  id: string;
  main_idea_id: string;
  idea_ids: string[];
  status: string;
  decided_by: string | null;
  decided_at: string | null;
};

async function mergeRows(ids: string[]): Promise<MergeRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await createAdminClient()
    .from("merge_suggestions")
    .select("id, main_idea_id, idea_ids, status, decided_by, decided_at")
    .in("id", ids)
    .overrideTypes<MergeRow[], { merge: false }>();
  if (error) fail("merges", error);
  return data ?? [];
}

type DuplicateRow = {
  id: string;
  short_id: string;
  title: string;
  description: string | null;
  category: string;
  status: string;
  author_id: string | null;
  created_at: string;
  published_at: string | null;
};

/**
 * Public, not merged ideas with their total votes and whether they are in the top 5 right now, in the order
 * of the ids given. Ideas that are no longer public or have been merged are left out.
 */
async function duplicateIdeas(ids: string[]): Promise<DuplicateIdea[]> {
  if (ids.length === 0) return [];
  const db = createAdminClient();
  const [rowsRes, totalsRes, rankRes] = await Promise.all([
    db.from("ideas")
      .select("id, short_id, title, description, category, status, author_id, created_at, published_at")
      .in("id", ids)
      .eq("visibility", "public")
      .is("merged_into", null)
      .overrideTypes<DuplicateRow[], { merge: false }>(),
    db.from("public_ideas").select("id, total_votes").in("id", ids).overrideTypes<{ id: string; total_votes: number }[], { merge: false }>(),
    db.rpc("cycle_ranking", { p_window: `${cycle.voteWindowMonths} months`, p_min_votes: cycle.minVotes }),
  ]);
  if (rowsRes.error) fail("duplicate ideas", rowsRes.error);
  if (totalsRes.error) fail("duplicate votes", totalsRes.error);
  if (rankRes.error) fail("ranking", rankRes.error);
  const totals = new Map((totalsRes.data ?? []).map((t) => [t.id, t.total_votes]));
  const top = new Set(
    ((rankRes.data ?? []) as { idea_id: string; eligible: boolean; rank: number }[])
      .filter((r) => r.eligible && r.rank <= cycle.topN)
      .map((r) => r.idea_id),
  );
  const byId = new Map((rowsRes.data ?? []).map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [{
      id: r.id,
      shortId: r.short_id,
      title: r.title,
      description: r.description,
      category: r.category,
      status: r.status,
      authorHandle: r.author_id ? anonymousHandle(r.author_id) : null,
      postedAt: r.published_at ?? r.created_at,
      totalVotes: totals.get(r.id) ?? 0,
      inTopNow: top.has(r.id),
    }];
  });
}

/** Ideas for the Slå ihop dialog, in the order the similarity search returned them. */
export async function loadDuplicateIdeas(staff: StaffContext, ids: string[]): Promise<DuplicateIdea[]> {
  checked(staff);
  return duplicateIdeas(ids);
}

/**
 * Dubbletter tab (brief 5.9): similar pairs from the database, grouped around a proposed kept idea, each with
 * a combined count that counts nobody twice. Computed on every visit, so a suggestion never shows an idea that
 * has since been merged, removed or moved on (plan N1-28). Also the recent merges that can still be undone.
 */
export async function getDuplicates(staff: StaffContext): Promise<DuplicatesData> {
  checked(staff);
  const db = createAdminClient();
  const { data, error } = await db.rpc("merge_candidate_pairs", {
    p_synonyms: synonyms,
    p_threshold: similarityThreshold,
    p_limit: merging.pairsRead,
  });
  if (error) fail("duplicate pairs", error);
  const pairs: CandidatePair[] = ((data ?? []) as { first_idea: string; second_idea: string; similarity: number }[]).map((p) => ({
    first: p.first_idea,
    second: p.second_idea,
    similarity: p.similarity,
  }));

  const ideaList = await duplicateIdeas([...new Set(pairs.flatMap((p) => [p.first, p.second]))]);
  const byId = new Map(ideaList.map((i) => [i.id, i]));
  const candidates = new Map<string, MergeCandidate>(
    ideaList.map((i) => [i.id, { id: i.id, status: i.status, totalVotes: i.totalVotes, postedAt: i.postedAt }]),
  );
  const plans = groupDuplicatePairs(pairs, candidates, merging.maxGroupSize, merging.groupsShown);

  const groups: DuplicateGroup[] = await Promise.all(
    plans.map(async (plan) => {
      const ids = [plan.mainId, ...plan.memberIds];
      const combined = await db.rpc("combined_votes", { p_ideas: ids });
      if (combined.error) fail("combined votes", combined.error);
      return {
        key: [...ids].sort().join("+"),
        similarity: plan.similarity,
        main: byId.get(plan.mainId)!,
        members: plan.memberIds.map((id) => byId.get(id)!),
        combinedVotes: typeof combined.data === "number" ? combined.data : 0,
      };
    }),
  );

  return { groups, recentMerges: await recentMerges() };
}

/** Confirmed merges that can still be undone, newest first. */
async function recentMerges(): Promise<RecentMerge[]> {
  const db = createAdminClient();
  const since = new Date(Date.now() - retention.mergeUndoDays * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("merge_suggestions")
    .select("id, main_idea_id, idea_ids, status, decided_by, decided_at")
    .eq("status", "confirmed")
    .gt("decided_at", since)
    .order("decided_at", { ascending: false })
    .limit(merging.recentMergesShown)
    .overrideTypes<MergeRow[], { merge: false }>();
  if (error) fail("recent merges", error);
  const rows = data ?? [];
  const ideaIds = [...new Set(rows.flatMap((m) => [m.main_idea_id, ...m.idea_ids]))];
  const staffIds = [...new Set(rows.map((m) => m.decided_by).filter((v): v is string => Boolean(v)))];
  const [ideasRes, staffRes] = await Promise.all([
    ideaIds.length
      ? db.from("ideas").select("id, title, short_id").in("id", ideaIds).overrideTypes<{ id: string; title: string; short_id: string }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
    staffIds.length
      ? db.from("profiles").select("id, display_name").in("id", staffIds).overrideTypes<{ id: string; display_name: string | null }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (ideasRes.error) fail("merge ideas", ideasRes.error);
  if (staffRes.error) fail("merge staff", staffRes.error);
  const ideas = new Map((ideasRes.data ?? []).map((i) => [i.id, { title: i.title, shortId: i.short_id }]));
  const names = new Map((staffRes.data ?? []).map((p) => [p.id, p.display_name]));
  return rows.map((m) => ({
    id: m.id,
    decidedAt: m.decided_at ?? "",
    decidedBy: m.decided_by ? (names.get(m.decided_by) ?? null) : null,
    main: ideas.get(m.main_idea_id) ?? null,
    others: m.idea_ids.flatMap((id) => (ideas.has(id) ? [ideas.get(id)!] : [])),
    undoUntil: undoDeadline(m.decided_at ?? new Date(0).toISOString(), retention.mergeUndoDays).toISOString(),
  }));
}

type StaffRow = {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
  active: boolean;
  invited_at: string | null;
  last_sign_in_at: string | null;
  has_totp: boolean;
};

/** Staff accounts for the admin page. Only staff rows are returned by the database function. */
export async function getStaff(staff: StaffContext): Promise<StaffMember[]> {
  checked(staff);
  if (staff.role !== "admin") throw new Error("Only admins can list staff.");
  const { data, error } = await createAdminClient().rpc("staff_list");
  if (error) fail("staff", error);
  return ((data ?? []) as StaffRow[]).map((r) => ({
    id: r.id,
    email: r.email,
    name: r.display_name,
    role: r.role === "admin" ? "admin" : "moderator",
    active: r.active,
    invitedAt: r.invited_at,
    lastSignInAt: r.last_sign_in_at,
    hasTotp: r.has_totp,
    isSelf: r.id === staff.userId,
  }));
}
