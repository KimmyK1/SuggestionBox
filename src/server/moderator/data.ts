import "server-only";

import { holdRules, moderator, reportReasons, type HoldRule } from "@/config/app";
import type {
  LogEntry,
  QueueData,
  QueueIdea,
  QueueReport,
  QueueTab,
  ReportReasonKey,
  StaffMember,
} from "@/lib/moderator";
import { createAdminClient } from "@/server/db/client";
import { anonymousHandle, type StaffContext } from "./guard";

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

function toQueueIdea(row: IdeaRow, reports: QueueReport[]): QueueIdea {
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
  };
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

  const reports = await openReports(rows.map((r) => r.id));
  return {
    tab,
    items: rows.map((r) => toQueueIdea(r, reports.get(r.id) ?? [])),
    counts: { unreviewed: unreviewedRes.count ?? 0, held: heldRes.count ?? 0, reported: reportedIds.length },
  };
}

/** Number of items waiting in all three tabs, for the sidebar. */
export async function getQueueTotal(staff: StaffContext): Promise<number> {
  checked(staff);
  const db = createAdminClient();
  const [a, b, reported] = await Promise.all([
    db.from("ideas").select("id", { count: "exact", head: true }).eq("visibility", "public").is("reviewed_at", null).is("merged_into", null),
    db.from("ideas").select("id", { count: "exact", head: true }).eq("visibility", "held"),
    reportedIdeaIds(),
  ]);
  return (a.count ?? 0) + (b.count ?? 0) + reported.length;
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
  const ideaIds = [...new Set(rows.filter((r) => r.target_type === "idea" && r.target_id).map((r) => r.target_id as string))];
  const [staffRes, ideasRes] = await Promise.all([
    staffIds.length
      ? db.from("profiles").select("id, display_name").in("id", staffIds).overrideTypes<{ id: string; display_name: string | null }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
    ideaIds.length
      ? db.from("ideas").select("id, title, short_id").in("id", ideaIds).overrideTypes<{ id: string; title: string; short_id: string }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (staffRes.error) fail("log names", staffRes.error);
  if (ideasRes.error) fail("log ideas", ideasRes.error);
  const names = new Map((staffRes.data ?? []).map((s) => [s.id, s.display_name]));
  const ideas = new Map((ideasRes.data ?? []).map((i) => [i.id, i]));

  return {
    hasMore: (data ?? []).length > moderator.pageSize,
    entries: rows.map((r) => {
      const idea = r.target_type === "idea" && r.target_id ? ideas.get(r.target_id) : undefined;
      const staffName = r.target_type === "staff" && r.target_id ? (names.get(r.target_id) ?? null) : null;
      return {
        id: r.id,
        createdAt: r.created_at,
        actorName: r.actor_id ? (names.get(r.actor_id) ?? null) : null,
        action: r.action,
        targetType: r.target_type,
        targetLabel: idea?.title ?? staffName,
        targetShortId: idea?.short_id ?? null,
        reason: r.reason,
        before: parseBefore(r.before_text),
      };
    }),
  };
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
