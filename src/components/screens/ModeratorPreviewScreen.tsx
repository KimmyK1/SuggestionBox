"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { ModShell } from "@/components/moderator/ModShell";
import type {
  DuplicateIdea,
  DuplicatesData,
  EventsData,
  IdeasData,
  MergeSearchResult,
  ModEvent,
  ModIdea,
  QueueData,
  QueueIdea,
  QueueTab,
  TopFiveData,
} from "@/lib/moderator";
import { ModeratorDuplicatesScreen } from "./ModeratorDuplicatesScreen";
import { ModeratorEventsScreen } from "./ModeratorEventsScreen";
import { ModeratorIdeasScreen } from "./ModeratorIdeasScreen";
import { ModeratorQueueScreen } from "./ModeratorQueueScreen";
import { ModeratorTopFiveScreen } from "./ModeratorTopFiveScreen";
import { ModeratorStatsScreen } from "./ModeratorStatsScreen";
import { buildStats, type RawStats, type StatsPeriod } from "@/lib/stats";
import { parseRetentionReport, type RetentionOverview } from "@/lib/retention";
import { RetentionSection } from "@/components/moderator/RetentionSection";
import { ModSkeleton, type SkeletonKind } from "@/components/moderator/ModSkeleton";
import type { TourPage } from "@/components/moderator/tourSteps";
import type { LogEntry, StaffMember } from "@/lib/moderator";
import { ModeratorAdminScreen } from "./ModeratorAdminScreen";
import { ModeratorLogScreen } from "./ModeratorLogScreen";

/** Where the moderator tour opens each page on the review pages (phase 16). */
export const previewTourPaths: Record<TourPage, string> = {
  queue: "/dev/moderator",
  ideas: "/dev/moderator?flik=ideer",
  top: "/dev/moderator?flik=topp5",
  posts: "/dev/questions?vy=list",
  postNew: "/dev/questions?vy=new",
  events: "/dev/moderator?flik=events",
  stats: "/dev/moderator?flik=statistik",
  log: "/dev/moderator?flik=logg",
  admin: "/dev/moderator?flik=admin",
};

const logSample: LogEntry[] = [
  { id: 3, createdAt: "2026-12-16T13:40:00Z", actorName: "Exempel Moderator", action: "status", targetType: "idea", targetLabel: "Fler bänkar vid Judarn", targetShortId: "k3m9q2", reason: null, before: null, cycleMonth: null, mergeTitles: null },
  { id: 2, createdAt: "2026-12-16T11:05:00Z", actorName: "Exempel Moderator", action: "approve", targetType: "idea", targetLabel: "Skateramp i Åkeshov", targetShortId: "p8d2x7", reason: null, before: null, cycleMonth: null, mergeTitles: null },
  { id: 1, createdAt: "2026-12-15T09:12:00Z", actorName: "Exempel Admin", action: "invite", targetType: "staff", targetLabel: "Exempel Moderator", targetShortId: null, reason: null, before: null, cycleMonth: null, mergeTitles: null },
];

const staffSample: StaffMember[] = [
  { id: "00000000-0000-4000-8000-000000000901", email: "admin@example.invalid", name: "Exempel Admin", role: "admin", active: true, invitedAt: "2026-11-01T10:00:00Z", lastSignInAt: "2026-12-16T08:00:00Z", hasTotp: true, isSelf: true },
  { id: "00000000-0000-4000-8000-000000000902", email: "moderator@example.invalid", name: "Exempel Moderator", role: "moderator", active: true, invitedAt: "2026-11-20T10:00:00Z", lastSignInAt: "2026-12-15T16:30:00Z", hasTotp: true, isSelf: false },
  { id: "00000000-0000-4000-8000-000000000903", email: "slutat@example.invalid", name: "Exempel Slutat", role: "moderator", active: false, invitedAt: "2026-10-02T10:00:00Z", lastSignInAt: "2026-10-30T12:00:00Z", hasTotp: true, isSelf: false },
];

const skeletonKinds: SkeletonKind[] = ["queue", "list", "listAction", "stats", "form"];

/*
 * Development only (/dev/moderator): the moderator frame and queue with sample rows (phase 6) and the
 * Dubbletter tab and Slå ihop dialog (phase 7), for review before polishing. The dialog search uses sample
 * results; the other buttons call the real server actions, which refuse without a moderator session: look, do not press.
 */

const base: QueueIdea = {
  id: "00000000-0000-4000-8000-000000000101",
  shortId: "preview1",
  title: "Grillplats i parken",
  description: "Det finns inget ställe att grilla på i Bromma. En grillplats i parken vore perfekt på sommaren.",
  category: "ute",
  place: "parken",
  status: "new",
  visibility: "public",
  heldRule: null,
  authorHandle: "4F9A",
  createdAt: "2026-12-15T09:12:00Z",
  reviewed: false,
  reports: [],
  mergedCount: 0,
};

const samples: Record<QueueTab, QueueIdea[]> = {
  unreviewed: [
    base,
    { ...base, id: "00000000-0000-4000-8000-000000000102", title: "Öppna fritidsgården på söndagar", description: null, category: "social", place: "mariehall", authorHandle: "B07C", createdAt: "2026-12-15T10:40:00Z", mergedCount: 2 },
    { ...base, id: "00000000-0000-4000-8000-000000000103", title: "Fler cykelställ vid Brommaplan", description: "Det är alltid fullt efter skolan.", category: "transport", place: "brommaplan", authorHandle: null, createdAt: "2026-12-15T11:05:00Z" },
  ],
  held: [
    { ...base, id: "00000000-0000-4000-8000-000000000104", title: "Fotbollslag för tjejer", description: "Ring mig på 070 123 45 67 om du vill vara med!", category: "sport", visibility: "held", heldRule: "phone", authorHandle: "E21D" },
    { ...base, id: "00000000-0000-4000-8000-000000000105", title: "Kolla in vår sida insta.se/brommadans", description: null, category: "kultur", visibility: "held", heldRule: "link", authorHandle: "77AA" },
  ],
  reported: [
    {
      ...base,
      id: "00000000-0000-4000-8000-000000000106",
      title: "Stäng skolan för alltid",
      description: null,
      category: "skola",
      place: null,
      reviewed: true,
      reports: [
        { handle: "C3F0", reason: "not_an_idea", createdAt: "2026-12-15T12:00:00Z" },
        { handle: "9D12", reason: null, createdAt: "2026-12-15T11:00:00Z" },
      ],
    },
  ],
};

const idea = (n: number, patch: Partial<DuplicateIdea>): DuplicateIdea => ({
  id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`,
  shortId: `dup${n}`,
  title: "",
  description: null,
  category: "sport",
  status: "new",
  authorHandle: "A1B2",
  postedAt: "2026-12-10T15:00:00Z",
  totalVotes: 0,
  inTopNow: false,
  ...patch,
});

const bowling = idea(1, { title: "Bowlingkväll för unga", description: "En kväll i månaden med billig bowling för oss under 18.", totalVotes: 14, inTopNow: true, authorHandle: "4F9A", postedAt: "2026-12-02T18:20:00Z" });
const bowling2 = idea(2, { title: "Bowla på fredagar", description: "Kan fritidsgården boka bowlinghallen på fredagar?", totalVotes: 6, authorHandle: "B07C", postedAt: "2026-12-09T12:10:00Z" });
const bowling3 = idea(3, { title: "Bowling med kompisar", description: null, totalVotes: 1, authorHandle: null, postedAt: "2026-12-14T16:45:00Z" });
const skate = idea(4, { title: "Skatepark vid Brommaplan", description: "En riktig skatepark med ramper.", category: "ute", status: "sent_to_council", totalVotes: 31, authorHandle: "E21D", postedAt: "2026-10-28T10:00:00Z" });
const skate2 = idea(5, { title: "Bygg en skateramp", description: "Gärna nära tunnelbanan.", category: "ute", totalVotes: 3, authorHandle: "77AA", postedAt: "2026-12-13T09:30:00Z" });
const wifi = idea(6, { title: "Gratis wifi i parken", description: null, category: "tech", totalVotes: 2, authorHandle: "C3F0" });

const duplicates: DuplicatesData = {
  groups: [
    { key: "g1", similarity: 0.71, main: bowling, members: [bowling2, bowling3], combinedVotes: 19 },
    { key: "g2", similarity: 0.48, main: skate, members: [skate2], combinedVotes: 33 },
  ],
  recentMerges: [
    {
      id: "00000000-0000-4000-8000-000000000301",
      decidedAt: "2026-12-14T13:05:00Z",
      decidedBy: "Exempel Moderator",
      main: { title: "Längre öppettider på biblioteket", shortId: "lib1" },
      others: [{ title: "Biblioteket borde stänga senare", shortId: "lib2" }],
      undoUntil: "2026-12-21T13:05:00Z",
    },
  ],
};

/* Idéer and Månadens topp 5 (phase 9): sample rows; the dialogs open but save nothing. */

const modIdea = (n: number, patch: Partial<ModIdea>): ModIdea => ({
  id: `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`,
  shortId: `idea${n}`,
  title: "",
  description: null,
  category: "sport",
  place: null,
  status: "new",
  statusReason: null,
  statusReasonEn: null,
  visibility: "public",
  heldRule: null,
  removedReason: null,
  councilReply: null,
  councilReplyEn: null,
  handledBy: null,
  outcome: null,
  outcomeEn: null,
  authorHandle: "4F9A",
  createdAt: "2026-12-10T15:00:00Z",
  totalVotes: 0,
  mergedCount: 0,
  ...patch,
});

const ideasData: IdeasData = {
  filters: { query: "", status: null, category: null, visibility: null, page: 0 },
  total: 7,
  pageSize: 50,
  items: [
    modIdea(1, { title: "Skatepark vid Brommaplan", description: "En riktig skatepark med ramper.", category: "ute", status: "sent_to_council", totalVotes: 31, councilReply: "Vi tar upp det på mötet i januari.", handledBy: "parkavdelningen" }),
    modIdea(2, { title: "Bowlingkväll för unga", description: "En kväll i månaden med billig bowling för oss under 18.", status: "under_review", totalVotes: 14, mergedCount: 2 }),
    modIdea(3, { title: "Gratis wifi i parken", category: "tech", status: "not_now", statusReason: "Kommunen bygger om parken först.", totalVotes: 9, authorHandle: null }),
    modIdea(4, { title: "Fotbollslag för tjejer", description: "Ring mig på 070 123 45 67 om du vill vara med!", visibility: "held", heldRule: "phone", authorHandle: "E21D" }),
    modIdea(5, { title: "Stäng skolan för alltid", category: "skola", visibility: "removed", removedReason: "not_bromma", totalVotes: 1, authorHandle: "C3F0" }),
    modIdea(6, { title: "Filmkväll på fritidsgården", category: "kultur", status: "accepted", totalVotes: 22 }),
    modIdea(7, { title: "Pingisturnering", category: "sport", status: "done", totalVotes: 18, outcome: "Turneringen blev av i november med 24 spelare." }),
  ],
};

/* Events (phase 10): sample rows; the dialogs open but save nothing. Dates are relative to today. */
const day = (days: number, hour: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour - 1, 0, 0, 0);
  return d.toISOString();
};
const modEvent = (n: number, patch: Partial<ModEvent>): ModEvent => ({
  id: `00000000-0000-4000-8000-0000000006${String(n).padStart(2, "0")}`,
  title: "",
  titleEn: null,
  description: null,
  descriptionEn: null,
  place: null,
  startsAt: day(3, 18),
  endsAt: null,
  cancelledAt: null,
  idea: null,
  yes: 0,
  no: 0,
  invited: 0,
  noAnswer: 0,
  ...patch,
});
const eventsData: EventsData = {
  upcoming: [
    modEvent(1, {
      title: "Bowlingkväll",
      place: "Brommaplan",
      startsAt: day(4, 18),
      endsAt: day(4, 20),
      description: "Vi bjuder på första serien.",
      idea: { id: "i2", shortId: "idea2", title: "Bowlingkväll för unga", status: "planned", isPublic: true },
      yes: 12,
      no: 3,
      invited: 21,
      noAnswer: 9,
    }),
    modEvent(2, { title: "Ungdomsrådets möte", place: "Islandstorget", startsAt: day(9, 17), yes: 4, no: 0 }),
  ],
  past: [
    modEvent(3, {
      title: "Gamingturnering",
      place: "Mariehälls fritidsgård",
      startsAt: day(-6, 17),
      idea: { id: "i8", shortId: "idea8", title: "Gamingturnering varje månad", status: "planned", isPublic: true },
      yes: 18,
      no: 2,
      invited: 25,
      noAnswer: 7,
    }),
    modEvent(4, {
      title: "Pingisturnering",
      startsAt: day(-30, 15),
      idea: { id: "i7", shortId: "idea7", title: "Pingisturnering", status: "done", isPublic: true },
      yes: 24,
      no: 1,
      invited: 30,
      noAnswer: 5,
    }),
  ],
  cancelled: [modEvent(5, { title: "Utomhusbio", place: "Parken", startsAt: day(2, 21), cancelledAt: day(-1, 10) })],
  ideas: [
    { id: "00000000-0000-4000-8000-000000000406", title: "Filmkväll på fritidsgården", status: "accepted" },
    { id: "i2", title: "Bowlingkväll för unga", status: "planned" },
  ],
  preselectIdea: null,
};

const topFive: TopFiveData = {
  waiting: [
    {
      id: "00000000-0000-4000-8000-000000000501",
      month: "2026-11-01",
      closesAt: "2026-11-30T23:00:00Z",
      sentAt: null,
      sentBy: null,
      entries: [
        { ideaId: "a1", shortId: "idea2", title: "Bowlingkväll för unga", rank: 1, votesAtClose: 24, status: "under_review", visibility: "public", merged: false, willSend: true },
        { ideaId: "a2", shortId: "idea6", title: "Längre öppettider på biblioteket", rank: 2, votesAtClose: 17, status: "under_review", visibility: "public", merged: false, willSend: true },
        { ideaId: "a3", shortId: "idea3", title: "Gratis wifi i parken", rank: 3, votesAtClose: 12, status: "not_now", visibility: "public", merged: false, willSend: false },
      ],
    },
  ],
  sent: [
    {
      id: "00000000-0000-4000-8000-000000000502",
      month: "2026-10-01",
      closesAt: "2026-10-31T23:00:00Z",
      sentAt: "2026-11-03T10:15:00Z",
      sentBy: "Exempel Moderator",
      entries: [
        { ideaId: "b1", shortId: "idea1", title: "Skatepark vid Brommaplan", rank: 1, votesAtClose: 28, status: "sent_to_council", visibility: "public", merged: false, willSend: false },
      ],
    },
  ],
};

/** Sample database result for Statistik (phase 11). Small numbers are hidden by buildStats, as on the real page. */
function sampleStats(period: StatsPeriod): RawStats {
  const weekly = period === "veckor";
  const day = (base: string, add: number) => {
    const d = new Date(`${base}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + add);
    return d.toISOString().slice(0, 10);
  };
  const month = (i: number) => { const d = new Date(Date.UTC(2026, i, 1)); return d.toISOString().slice(0, 10); };
  const ideas = weekly ? [6, 9, 3, 12, 8, 0, 14, 11, 7, 18, 10, 2] : [22, 31, 18, 9, 40, 37, 28, 33, 45, 39, 52, 21];
  const votes = weekly ? [41, 66, 23, 95, 52, 4, 120, 88, 57, 140, 77, 19] : [180, 240, 150, 60, 320, 280, 210, 260, 390, 330, 450, 150];
  const buckets = ideas.map((n, i) => ({ start: weekly ? day("2026-09-28", i * 7) : month(i), ideas: n, votes: votes[i], answers: Math.round(votes[i] / 3) }));
  const weekCount = weekly ? 12 : 51;
  const weeks = Array.from({ length: weekCount }, (_, i) => ({
    start: day(weekly ? "2026-09-28" : "2025-12-29", i * 7),
    voters: i === weekCount - 1 ? 9 : [18, 26, 3, 31, 22, 0, 40, 35, 24, 46, 29, 12][i % 12],
  }));
  return {
    unit: weekly ? "week" : "month",
    from: weekly ? "2026-09-27T22:00:00Z" : "2025-12-31T23:00:00Z",
    to: "2026-12-16T14:00:00Z",
    buckets,
    weeks,
    totals: { ideas: ideas.reduce((a, b) => a + b, 0), votes: votes.reduce((a, b) => a + b, 0), voters: 118, answers: 260, answerers: 74, done: 3, events: 4 },
    categories: [{ key: "sport", count: 28 }, { key: "kultur", count: 19 }, { key: "ute", count: 15 }, { key: "tech", count: 11 }, { key: "social", count: 9 }, { key: "transport", count: 6 }, { key: "skola", count: 3 }, { key: "annat", count: 9 }],
    statuses: [{ key: "new", count: 61 }, { key: "under_review", count: 5 }, { key: "sent_to_council", count: 10 }, { key: "accepted", count: 6 }, { key: "planned", count: 2 }, { key: "done", count: 3 }, { key: "not_now", count: 7 }],
    top: [
      { id: "s1", short_id: "idea1", title: "Skatepark vid Brommaplan", category: "sport", status: "sent_to_council", votes: 64 },
      { id: "s2", short_id: "idea2", title: "Gamingturnering varje månad", category: "tech", status: "accepted", votes: 51 },
      { id: "s3", short_id: "idea3", title: "Öppen scen på fritidsgården", category: "kultur", status: "new", votes: 37 },
      { id: "s4", short_id: "idea4", title: "Grillplats i parken", category: "ute", status: "planned", votes: 22 },
      { id: "s5", short_id: "idea5", title: "Fler cykelställ vid Brommaplan", category: "transport", status: "new", votes: 4 },
    ],
    polls: [
      { id: "p1", title: "Vilken kväll passar bäst för fritidsgården?", title_en: "Which evening suits the youth centre best?", answer_type: "choice", options: [{ sv: "Måndag", en: "Monday" }, { sv: "Onsdag", en: "Wednesday" }, { sv: "Fredag", en: "Friday" }, { sv: "Lördag", en: "Saturday" }], status: "published", opens_at: "2026-12-01T09:00:00Z", closes_at: "2026-12-31T22:00:00Z", answers: 46, counts: [{ value: 0, count: 6 }, { value: 1, count: 3 }, { value: 2, count: 25 }, { value: 3, count: 12 }] },
      { id: "p2", title: "Hur trygg känner du dig i Brommaplan på kvällen?", title_en: "How safe do you feel at Brommaplan in the evening?", answer_type: "scale", scale_low: "Inte alls", scale_low_en: "Not at all", scale_high: "Helt trygg", scale_high_en: "Completely safe", status: "closed", opens_at: "2026-10-01T09:00:00Z", closes_at: "2026-10-20T22:00:00Z", answers: 33, counts: [{ value: 1, count: 2 }, { value: 2, count: 5 }, { value: 3, count: 11 }, { value: 4, count: 9 }, { value: 5, count: 6 }] },
      { id: "p3", title: "Vad ska vi göra på sportlovet?", answer_type: "text", status: "published", opens_at: "2026-12-10T09:00:00Z", answers: 18, counts: [] },
      { id: "p4", title: "Ska vi ha längre öppettider?", answer_type: "choice", options: ["Ja", "Nej"], status: "published", opens_at: "2026-12-14T09:00:00Z", answers: 3, counts: [{ value: 0, count: 3 }] },
    ],
    events: [
      { id: "e1", title: "Bowlingkväll", title_en: "Bowling night", starts_at: "2026-12-05T17:00:00Z", yes: 24, no: 3 },
      { id: "e2", title: "Öppen scen", starts_at: "2026-11-20T17:30:00Z", yes: 15, no: 6 },
    ],
  };
}

/** Sample answer for the Slå ihop dialog: the row idea and three similar ideas. */
async function sampleSearch(input: { ideaId: string; query: string }): Promise<MergeSearchResult> {
  await new Promise((r) => setTimeout(r, 300));
  const row = [...samples.unreviewed, ...samples.reported].find((i) => i.id === input.ideaId) ?? base;
  const source = idea(9, { id: row.id, shortId: row.shortId, title: row.title, description: row.description, category: row.category, totalVotes: 4, authorHandle: row.authorHandle, postedAt: row.createdAt });
  const all = [skate, wifi, bowling2];
  const q = input.query.toLowerCase();
  return { ok: true, source, ideas: q ? all.filter((i) => i.title.toLowerCase().includes(q)) : all };
}

/* Datarensning (phase 12): a dry run with something to do, and an empty one before the first night. */
const retentionSample: RetentionOverview = {
  preview: parseRetentionReport({
    dry_run: true,
    at: "2026-12-16T14:00:00Z",
    unfinished_accounts: 3,
    notices_queued: 2,
    events_closed: 1,
    rsvps_deleted: 14,
    invite_links_deleted: 9,
    emails_deleted: 41,
    rate_limit_rows_deleted: 120,
    post_log_rows_deleted: 6,
    inactive_waiting: 4,
  }),
  runs: [
    { at: "2026-12-16T03:17:00Z", total: 37 },
    { at: "2026-12-15T03:17:00Z", total: 1 },
  ],
};
const retentionEmpty: RetentionOverview = { preview: parseRetentionReport({ dry_run: true }), runs: [] };

export function ModeratorPreviewScreen({
  tab,
  period = "veckor",
}: {
  tab: QueueTab | "duplicates" | "ideas" | "top" | "events" | "stats" | "retention" | "log" | "admin" | "loading";
  period?: StatsPeriod;
}) {
  const { t } = useI18n();
  const counts = { unreviewed: 3, held: 2, reported: 1, duplicates: null };
  const page: TourPage | null =
    tab === "ideas" || tab === "top" || tab === "events" || tab === "stats" || tab === "log" || tab === "admin"
      ? tab
      : tab === "retention" || tab === "loading"
        ? null
        : "queue";
  return (
    <ModShell userId="preview" role="admin" name="Exempel Moderator" queueTotal={6} tour={{ page, paths: previewTourPaths }}>
      <p className="mb-4 inline-block rounded-full bg-amber-soft px-3 py-1 text-[12px] font-bold text-amber-text">{t("sample")}</p>
      {tab === "loading" ? (
        skeletonKinds.map((kind) => (
          <section key={kind} className="mb-10">
            <p className="mb-2 text-[12px] font-bold text-muted">{kind}</p>
            <ModSkeleton kind={kind} />
          </section>
        ))
      ) : tab === "log" ? (
        <ModeratorLogScreen entries={logSample} page={0} hasMore={false} />
      ) : tab === "admin" ? (
        <ModeratorAdminScreen members={staffSample} retention={retentionSample} />
      ) : tab === "retention" ? (
        <>
          <RetentionSection overview={retentionSample} />
          <RetentionSection overview={retentionEmpty} />
          <RetentionSection overview={{ preview: null, runs: [] }} />
        </>
      ) : tab === "stats" ? (
        <ModeratorStatsScreen data={buildStats(sampleStats(period), period, new Date("2026-12-16T14:00:00Z"))} basePath="/dev/moderator?flik=statistik" />
      ) : tab === "events" ? (
        <ModeratorEventsScreen data={eventsData} preview />
      ) : tab === "ideas" ? (
        <ModeratorIdeasScreen data={ideasData} preview basePath="/dev/moderator" />
      ) : tab === "top" ? (
        <ModeratorTopFiveScreen data={topFive} preview />
      ) : tab === "duplicates" ? (
        <ModeratorDuplicatesScreen data={duplicates} counts={{ ...counts, duplicates: duplicates.groups.length }} isAdmin basePath="/dev/moderator" />
      ) : (
        <ModeratorQueueScreen queue={{ tab, items: samples[tab], counts } satisfies QueueData} basePath="/dev/moderator" search={sampleSearch} />
      )}
    </ModShell>
  );
}
