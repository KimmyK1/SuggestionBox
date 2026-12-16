import "server-only";

import { holdRules, moderator, type HoldRule } from "@/config/app";
import {
  type IdeaFilters,
  type IdeasData,
  type IdeaVisibility,
  type ModIdea,
  type TopCycle,
  type TopFiveData,
} from "@/lib/moderator";
import { createAdminClient } from "@/server/db/client";
import { handledByReady } from "@/server/db/handledBy";
import { anonymousHandle, type StaffContext } from "./guard";

/*
 * Data for Idéer and Månadens topp 5 (brief 5.15 points 2 and 3, plan P1-1, P1-4). Read with the secret key
 * after the page has checked the staff session. Authors are anonymous handles only; no youth email or id leaves here.
 */

function checked(staff: StaffContext): void {
  if (!staff?.userId) throw new Error("Moderator data needs a checked staff session.");
}

function fail(what: string, error: { message?: string }): never {
  throw new Error(`Could not load ${what}: ${error.message ?? "unknown error"}`);
}

export { ideaFiltersFrom } from "@/lib/ideaFilters";

type IdeaRow = {
  id: string;
  short_id: string;
  title: string;
  description: string | null;
  category: string;
  place: string | null;
  status: string;
  status_reason: string | null;
  status_reason_en: string | null;
  visibility: IdeaVisibility;
  held_rule: string | null;
  removed_reason: string | null;
  council_reply: string | null;
  council_reply_en: string | null;
  author_id: string | null;
  created_at: string;
  total_votes: number;
  merged_count: number;
  total_rows: number;
};

export async function getIdeas(staff: StaffContext, filters: IdeaFilters): Promise<IdeasData> {
  checked(staff);
  const pageSize = moderator.pageSize;
  const { data, error } = await createAdminClient().rpc("mod_idea_list", {
    p_query: filters.query || null,
    p_status: filters.status,
    p_category: filters.category,
    p_visibility: filters.visibility,
    p_limit: pageSize,
    p_offset: filters.page * pageSize,
  });
  if (error) fail("ideas", error);
  const rows = (data ?? []) as IdeaRow[];
  // The outcome text of Klar ideas (plan Q1-4) and who handles each idea (phase 15), for the Ändra status dialog.
  const ids = rows.map((r) => r.id);
  type Extra = { id: string; outcome: string | null; outcome_en: string | null; handled_by?: string | null };
  const outcomes = new Map<string, Extra>();
  if (ids.length) {
    const res = await createAdminClient()
      .from("ideas")
      .select((await handledByReady()) ? "id, outcome, outcome_en, handled_by" : "id, outcome, outcome_en")
      .in("id", ids)
      .overrideTypes<Extra[], { merge: false }>();
    if (res.error) fail("outcomes", res.error);
    for (const o of res.data ?? []) outcomes.set(o.id, o);
  }
  const items: ModIdea[] = rows.map((r) => ({
    id: r.id,
    shortId: r.short_id,
    title: r.title,
    description: r.description,
    category: r.category,
    place: r.place,
    status: r.status,
    statusReason: r.status_reason,
    statusReasonEn: r.status_reason_en,
    visibility: r.visibility,
    heldRule: (holdRules.rules as readonly string[]).includes(r.held_rule ?? "") ? (r.held_rule as HoldRule) : null,
    removedReason: r.removed_reason,
    councilReply: r.council_reply,
    councilReplyEn: r.council_reply_en,
    handledBy: outcomes.get(r.id)?.handled_by ?? null,
    outcome: r.status === "done" ? (outcomes.get(r.id)?.outcome ?? null) : null,
    outcomeEn: r.status === "done" ? (outcomes.get(r.id)?.outcome_en ?? null) : null,
    authorHandle: r.author_id ? anonymousHandle(r.author_id) : null,
    createdAt: r.created_at,
    totalVotes: r.total_votes,
    mergedCount: r.merged_count,
  }));
  return { filters, items, total: Number(rows[0]?.total_rows ?? 0), pageSize };
}

type CycleRow = { id: string; month: string; closes_at: string; prepared_at: string | null; sent_at: string | null; sent_by: string | null };
type EntryRow = {
  cycle_id: string;
  idea_id: string;
  rank: number;
  votes_at_close: number;
  ideas: { short_id: string; title: string; status: string; visibility: IdeaVisibility; merged_into: string | null } | null;
};

/** Prepared months that wait for Skicka, oldest first, and the last sent months, newest first. */
export async function getTopFive(staff: StaffContext): Promise<TopFiveData> {
  checked(staff);
  const db = createAdminClient();
  const [waitingRes, sentRes] = await Promise.all([
    db
      .from("cycles")
      .select("id, month, closes_at, prepared_at, sent_at, sent_by")
      .not("prepared_at", "is", null)
      .is("sent_at", null)
      .order("month", { ascending: true })
      .overrideTypes<CycleRow[], { merge: false }>(),
    db
      .from("cycles")
      .select("id, month, closes_at, prepared_at, sent_at, sent_by")
      .not("sent_at", "is", null)
      .order("month", { ascending: false })
      .limit(moderator.sentCyclesShown)
      .overrideTypes<CycleRow[], { merge: false }>(),
  ]);
  if (waitingRes.error) fail("waiting months", waitingRes.error);
  if (sentRes.error) fail("sent months", sentRes.error);
  const cycles = [...(waitingRes.data ?? []), ...(sentRes.data ?? [])];
  if (cycles.length === 0) return { waiting: [], sent: [] };

  const senders = [...new Set(cycles.map((c) => c.sent_by).filter((v): v is string => Boolean(v)))];
  const [entriesRes, namesRes] = await Promise.all([
    db
      .from("cycle_entries")
      .select("cycle_id, idea_id, rank, votes_at_close, ideas(short_id, title, status, visibility, merged_into)")
      .in("cycle_id", cycles.map((c) => c.id))
      .order("rank", { ascending: true })
      .overrideTypes<EntryRow[], { merge: false }>(),
    senders.length
      ? db.from("profiles").select("id, display_name").in("id", senders).overrideTypes<{ id: string; display_name: string | null }[], { merge: false }>()
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (entriesRes.error) fail("top 5 entries", entriesRes.error);
  if (namesRes.error) fail("staff names", namesRes.error);
  const names = new Map((namesRes.data ?? []).map((n) => [n.id, n.display_name]));

  const toCycle = (c: CycleRow): TopCycle => ({
    id: c.id,
    month: c.month,
    closesAt: c.closes_at,
    sentAt: c.sent_at,
    sentBy: c.sent_by ? (names.get(c.sent_by) ?? null) : null,
    entries: (entriesRes.data ?? [])
      .filter((e) => e.cycle_id === c.id && e.ideas)
      .map((e) => {
        const idea = e.ideas!;
        return {
          ideaId: e.idea_id,
          shortId: idea.short_id,
          title: idea.title,
          rank: e.rank,
          votesAtClose: e.votes_at_close,
          status: idea.status,
          visibility: idea.visibility,
          merged: idea.merged_into !== null,
          willSend: !c.sent_at && idea.status === "under_review" && idea.visibility === "public" && idea.merged_into === null,
        };
      }),
  });
  return { waiting: (waitingRes.data ?? []).map(toCycle), sent: (sentRes.data ?? []).map(toCycle) };
}
