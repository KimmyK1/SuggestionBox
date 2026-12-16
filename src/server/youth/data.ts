import "server-only";

import {
  categories,
  cycle,
  defaultEstSeconds,
  sources,
  statuses,
  type CategoryKey,
  type SourceKey,
  type Status,
} from "@/config/app";
import { isRsvpAnswer, type RsvpAnswer } from "@/lib/events";
import { countsFrom, oneLanguage, shownResults, type MyAnswer } from "@/lib/posts";
import { createAdminClient, createUserClient } from "@/server/db/client";
import { handledByReady } from "@/server/db/handledBy";
import { getLocale } from "@/i18n/server";
import {
  calendarDaysBetween,
  cycleDaysLeft,
  pick,
  stockholmParts,
  type EventItem,
  type IdeaItem,
  type InfoPost,
  type Question,
  type Text,
  type YouthData,
} from "@/lib/youth";

/*
 * Read side of the youth app. Public content comes from the public views (read as the visitor),
 * the cycle ranking from a database function that only the server may call.
 */

export type IdeaRow = {
  id: string;
  short_id: string;
  title: string;
  description: string | null;
  category: string;
  place: string | null;
  status: string;
  status_reason: string | null;
  status_reason_en: string | null;
  council_reply: string | null;
  council_reply_en: string | null;
  /** Missing until the phase 15 update has run. */
  handled_by?: string | null;
  outcome: string | null;
  outcome_en: string | null;
  status_changed_at: string | null;
  created_at: string;
  published_at: string | null;
  total_votes: number;
  is_seed: boolean;
};

type RankRow = { idea_id: string; counted_votes: number; eligible: boolean; rank: number };

type PostRow = {
  id: string;
  kind: string;
  source: string;
  title: string;
  title_en: string | null;
  body: string | null;
  body_en: string | null;
  answer_type: "choice" | "multi" | "scale" | "text" | null;
  options: unknown;
  scale_low: string | null;
  scale_high: string | null;
  scale_low_en: string | null;
  scale_high_en: string | null;
  what_next: string | null;
  what_next_en: string | null;
  est_seconds: number | null;
  opens_at: string | null;
  closes_at: string | null;
  status: string;
  is_seed: boolean;
};

type EventRow = {
  id: string;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  place: string | null;
  starts_at: string;
  idea_short_id: string | null;
  is_seed: boolean;
};

type ResultRow = { post_id: string; value: number; answers: number; respondents?: number };
type MyAnswerRow = { post_id: string; choice_index: number | null; choice_indexes?: number[] | null; scale_value: number | null };

export const postColumns =
  "id, kind, source, title, title_en, body, body_en, answer_type, options, scale_low, scale_high, scale_low_en, " +
  "scale_high_en, what_next, what_next_en, est_seconds, opens_at, closes_at, status, is_seed";

export const ideaColumns =
  "id, short_id, title, description, category, place, status, status_reason, status_reason_en, council_reply, " +
  "council_reply_en, outcome, outcome_en, status_changed_at, created_at, published_at, total_votes, is_seed";

/** The idea columns, with who handles the idea once the phase 15 update has run. */
export async function ideaSelect(): Promise<string> {
  return (await handledByReady()) ? `${ideaColumns}, handled_by` : ideaColumns;
}

const categoryKeys = categories.map((c) => c.key) as readonly string[];
const sourceKeys = sources.map((s) => s.key) as readonly string[];

function text(sv: string | null, en: string | null): Text | null {
  return sv ? { sv, en: en || null } : null;
}

export function toIdea(row: IdeaRow, rank?: RankRow): IdeaItem {
  return {
    id: row.id,
    shortId: row.short_id,
    title: row.title,
    description: row.description,
    category: (categoryKeys.includes(row.category) ? row.category : "annat") as CategoryKey,
    place: row.place,
    status: ((statuses as readonly string[]).includes(row.status) ? row.status : "new") as Status,
    statusReason: text(row.status_reason, row.status_reason_en),
    councilReply: text(row.council_reply, row.council_reply_en),
    handledBy: row.handled_by ?? null,
    outcome: text(row.outcome, row.outcome_en),
    statusChangedAt: row.status_changed_at,
    postedAt: row.published_at ?? row.created_at,
    totalVotes: row.total_votes,
    cycle: rank ? { counted: rank.counted_votes, rank: rank.rank, eligible: rank.eligible } : null,
    isSeed: row.is_seed,
  };
}

/** Options are stored as plain strings or as { sv, en } objects. */
export function toOptions(value: unknown): Text[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((o): Text[] => {
    if (typeof o === "string") return [{ sv: o, en: null }];
    if (o && typeof o === "object" && typeof (o as { sv?: unknown }).sv === "string") {
      const { sv, en } = o as { sv: string; en?: unknown };
      return [{ sv, en: typeof en === "string" && en ? en : null }];
    }
    return [];
  });
}

function toMyAnswer(row: MyAnswerRow | undefined): MyAnswer | null {
  if (!row) return null;
  if (row.choice_index !== null) return { kind: "choice", value: row.choice_index };
  if (row.choice_indexes) return { kind: "multi", values: row.choice_indexes };
  if (row.scale_value !== null) return { kind: "scale", value: row.scale_value };
  return { kind: "text" };
}

export function toQuestion(row: PostRow, now: Date, results: ResultRow[], mine?: MyAnswerRow): Question {
  const closed = row.status === "closed" || (row.closes_at !== null && new Date(row.closes_at) <= now);
  const options = toOptions(row.options);
  const myAnswer = toMyAnswer(mine);
  // Counts show once the poll is closed or the person answered it (brief 5.10). The view only returns
  // counts the viewer may see, so this only decides whether "no answers yet" is shown as zeros.
  const mineRows = results.filter((r) => r.post_id === row.id);
  const counts = closed || myAnswer ? countsFrom(row.answer_type, options.length, mineRows) : null;
  // Under posts.resultsMinAnswers answers nothing is sent, only that there are too few (plan O4-1).
  // Multiple choice: people, not picked options, count towards the minimum and the shares (phase 14).
  const people = row.answer_type === "multi" ? Math.max(0, ...mineRows.map((r) => r.respondents ?? 0)) : undefined;
  const shown = shownResults(counts, undefined, people);
  // One language per post (plan O4-5): Swedish throughout when any English text is missing.
  return oneLanguage({
    id: row.id,
    kind: row.kind === "council_question" ? "council_question" : "poll",
    source: (sourceKeys.includes(row.source) ? row.source : "kom") as SourceKey,
    title: { sv: row.title, en: row.title_en || null },
    answerType: row.answer_type,
    options,
    scaleLow: text(row.scale_low, row.scale_low_en),
    scaleHigh: text(row.scale_high, row.scale_high_en),
    whatNext: text(row.what_next, row.what_next_en),
    estSeconds: row.est_seconds ?? (row.answer_type ? defaultEstSeconds[row.answer_type] : defaultEstSeconds.choice),
    daysLeft: row.closes_at && !closed ? Math.max(0, calendarDaysBetween(now, row.closes_at)) : null,
    closed,
    results: shown.results,
    fewAnswers: shown.fewAnswers,
    respondents: shown.respondents ?? null,
    myAnswer,
    isSeed: row.is_seed,
  });
}

function toInfo(row: PostRow): InfoPost {
  return oneLanguage({
    id: row.id,
    source: (sourceKeys.includes(row.source) ? row.source : "kom") as SourceKey,
    title: { sv: row.title, en: row.title_en || null },
    body: text(row.body, row.body_en),
    publishedAt: row.opens_at ?? "",
    isSeed: row.is_seed,
  });
}

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`Could not load ${what}: ${error?.message ?? "no data"}`);
}

/** Everything the youth tabs need, in one round of parallel queries. */
export async function getYouthData(): Promise<YouthData> {
  const now = new Date();
  const db = await createUserClient();
  const admin = createAdminClient();
  const todayStart = stockholmParts(now);
  // Events from the start of today (Stockholm) stay under "På gång" until the day is over.
  const eventsFrom = new Date(now.getTime() - (Number(todayStart.hour) * 60 + Number(todayStart.minute)) * 60_000);

  const columns = await ideaSelect();
  const [ideasRes, rankRes, postsRes, eventsRes, resultsRes, votedIds, myAnswers, myRsvps] = await Promise.all([
    db.from("public_ideas").select(columns).in("status", ["new", "done", "not_now"]).overrideTypes<IdeaRow[], { merge: false }>(),
    admin.rpc("cycle_ranking", { p_window: `${cycle.voteWindowMonths} months`, p_min_votes: cycle.minVotes }),
    db
      .from("public_posts")
      .select(postColumns)
      .order("opens_at", { ascending: false, nullsFirst: false })
      .overrideTypes<PostRow[], { merge: false }>(),
    db
      .from("public_events")
      .select("id, title, title_en, description, description_en, place, starts_at, idea_short_id, is_seed")
      .gte("starts_at", eventsFrom.toISOString())
      .order("starts_at", { ascending: true })
      .overrideTypes<EventRow[], { merge: false }>(),
    // "*" so the app also works before phase-14.sql added respondents (the column is then simply missing).
    db.from("public_poll_results").select("*").overrideTypes<ResultRow[], { merge: false }>(),
    getMyVoteIds(),
    getMyAnswers(),
    getMyRsvps(),
  ]);

  if (ideasRes.error || !ideasRes.data) fail("ideas", ideasRes.error);
  if (rankRes.error || !rankRes.data) fail("ranking", rankRes.error);
  if (postsRes.error || !postsRes.data) fail("questions", postsRes.error);
  if (eventsRes.error || !eventsRes.data) fail("events", eventsRes.error);
  if (resultsRes.error || !resultsRes.data) fail("results", resultsRes.error);

  const rankById = new Map((rankRes.data as RankRow[]).map((r) => [r.idea_id, r]));
  const rows = ideasRes.data;

  const competing = rows
    .filter((r) => r.status === "new" && rankById.has(r.id))
    .map((r) => toIdea(r, rankById.get(r.id)))
    .sort((a, b) => (a.cycle?.rank ?? 0) - (b.cycle?.rank ?? 0));

  const eligible = competing.filter((i) => i.cycle?.eligible);
  const cutoff = eligible.length >= cycle.topN ? eligible[cycle.topN - 1] : null;

  const byChange = (a: IdeaItem, b: IdeaItem) =>
    (b.statusChangedAt ?? b.postedAt).localeCompare(a.statusChangedAt ?? a.postedAt);

  const mineById = new Map(myAnswers.map((a) => [a.post_id, a]));
  const questions = postsRes.data
    .filter((p) => p.kind !== "info")
    .map((p) => toQuestion(p, now, resultsRes.data, mineById.get(p.id)));
  // Info posts stay pinned until their "Visas till" (decision Q28).
  const info = postsRes.data
    .filter((p) => p.kind === "info" && p.status === "published" && (!p.closes_at || new Date(p.closes_at) > now))
    .map(toInfo)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const councilQuestion = questions.find((q) => q.kind === "council_question" && !q.closed) ?? null;
  const polls = questions
    .filter((q) => q.kind === "poll")
    .sort((a, b) => (a.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.daysLeft ?? Number.MAX_SAFE_INTEGER));

  const events: EventItem[] = eventsRes.data.map((e) => ({
    id: e.id,
    title: { sv: e.title, en: e.title_en || null },
    description: text(e.description, e.description_en),
    place: e.place,
    startsAt: e.starts_at,
    ideaShortId: e.idea_short_id,
    myAnswer: myRsvps.get(e.id) ?? null,
    isSeed: e.is_seed,
  }));

  return {
    cycle: {
      daysLeft: cycleDaysLeft(now),
      topN: cycle.topN,
      minVotes: cycle.minVotes,
      leaderVotes: competing[0]?.cycle?.counted ?? 0,
      cutoffVotes: cutoff?.cycle?.counted ?? null,
    },
    councilQuestion,
    competing,
    polls,
    info,
    events,
    votedIds,
    madeIt: rows.filter((r) => r.status === "done").map((r) => toIdea(r)).sort(byChange),
    notNow: rows.filter((r) => r.status === "not_now").map((r) => toIdea(r)).sort(byChange),
  };
}

/**
 * Ids of the ideas the signed-in person has voted for (the deck skips them, the detail shows "Röstat").
 * Signed out the view returns nothing. A failure only means no vote is marked, so it does not break the page.
 */
export async function getMyVoteIds(): Promise<string[]> {
  try {
    const db = await createUserClient();
    const { data, error } = await db.from("my_votes").select("idea_id").overrideTypes<{ idea_id: string }[], { merge: false }>();
    if (error || !data) {
      console.warn(`[votes] could not load my votes: ${error?.message ?? "no data"}`);
      return [];
    }
    return data.map((v) => v.idea_id);
  } catch {
    return [];
  }
}

/** The signed-in person's event answers (brief 5.11). Signed out, or when it fails: none. */
async function getMyRsvps(): Promise<Map<string, RsvpAnswer>> {
  try {
    const db = await createUserClient();
    const { data: auth } = await db.auth.getClaims();
    if (!auth?.claims?.sub) return new Map();
    const { data, error } = await db
      .from("my_rsvps")
      .select("event_id, answer")
      .overrideTypes<{ event_id: string; answer: string }[], { merge: false }>();
    if (error || !data) return new Map();
    return new Map(data.flatMap((r) => (isRsvpAnswer(r.answer) ? [[r.event_id, r.answer] as const] : [])));
  } catch {
    return new Map();
  }
}

/** The signed-in person's answers (which polls, and the option or value; never the text). Signed out: none. */
async function getMyAnswers(): Promise<MyAnswerRow[]> {
  try {
    const db = await createUserClient();
    const { data, error } = await db
      .from("my_answers")
      // "*" so this also works before phase-14.sql added choice_indexes.
      .select("*")
      .overrideTypes<MyAnswerRow[], { merge: false }>();
    if (error || !data) return [];
    return data;
  } catch {
    return [];
  }
}

/** One public idea by its short id, for /i/[shortId]. Null when it does not exist or is not public. */
export async function getIdeaByShortId(shortId: string): Promise<IdeaItem | null> {
  const db = await createUserClient();
  const { data, error } = await db.from("public_ideas").select(await ideaSelect()).eq("short_id", shortId).maybeSingle<IdeaRow>();
  if (error) fail("idea", error);
  if (!data) return null;
  if (data.status !== "new") return toIdea(data);
  const admin = createAdminClient();
  const ranking = await admin.rpc("cycle_ranking", { p_window: `${cycle.voteWindowMonths} months`, p_min_votes: cycle.minVotes });
  if (ranking.error) fail("ranking", ranking.error);
  return toIdea(data, (ranking.data as RankRow[] | null)?.find((r) => r.idea_id === data.id));
}

export type IdeaLink = { kind: "idea"; shortId: string } | { kind: "merged"; shortId: string } | { kind: "removed" };

/**
 * Where a link to an idea leads (brief 5.4, plan N1-23): the idea itself, the idea it was merged into, or
 * "removed". Null for unknown and held ideas (404). Only the kept idea's short id is read, so the reason, the
 * author and the merged idea's text never leave the server.
 */
export async function resolveIdeaLink(shortId: string): Promise<IdeaLink | null> {
  const { data, error } = await createAdminClient()
    .rpc("resolve_idea_link", { p_short_id: shortId })
    .maybeSingle<{ kind: string | null; short_id: string | null }>();
  if (error) fail("idea link", error);
  if (!data?.kind) return null;
  if (data.kind === "removed") return { kind: "removed" };
  if (!data.short_id) return null;
  return data.kind === "merged" ? { kind: "merged", shortId: data.short_id } : { kind: "idea", shortId: data.short_id };
}

/**
 * The title of one public event in the visitor's language, for the page title of a shared link (phase 14).
 * Null for an unknown, cancelled or hidden event, and when the database cannot be reached.
 */
export async function getPublicEventTitle(id: string): Promise<string | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  try {
    const db = await createUserClient();
    const { data } = await db.from("public_events").select("title, title_en").eq("id", id).maybeSingle<{ title: string; title_en: string | null }>();
    if (!data) return null;
    const locale = await getLocale();
    return pick({ sv: data.title, en: data.title_en }, locale);
  } catch {
    return null;
  }
}
