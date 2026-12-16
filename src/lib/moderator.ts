import type { HoldRule, removeReasons, reportReasons } from "@/config/app";

/*
 * Types shared by the moderator server code and the moderator screens.
 * Nothing here carries a youth account's id or email: authors and reporters are anonymous handles only.
 */

export type SecondFactorStep =
  | { step: "code" }
  /** First sign-in: scan the QR code (an SVG data URL) or type the secret into an authenticator app. */
  | { step: "setup"; qrCode: string; secret: string }
  | { step: "password" }
  /** Glömt lösenord: the new password is saved and the person is signed out. */
  | { step: "resetDone" }
  | { step: "done" };

export type ModAuthError =
  | "badSignIn"
  | "badCode"
  | "badInvite"
  | "badReset"
  | "badEmail"
  | "weakPassword"
  | "passwordMismatch"
  | "tooMany"
  | "session"
  | "notConfigured"
  | "generic";

export type ModAuthResult = { ok: true; next: SecondFactorStep } | { ok: false; error: ModAuthError };

export type QueueTab = "unreviewed" | "held" | "reported";

export const queueTabs: readonly { key: QueueTab; slug: string }[] = [
  { key: "unreviewed", slug: "ej-granskat" },
  { key: "held", slug: "pausade" },
  { key: "reported", slug: "anmalda" },
];

export function queueTabFromSlug(slug: string | undefined): QueueTab {
  return queueTabs.find((t) => t.slug === slug)?.key ?? "unreviewed";
}

/** The fourth tab of Kö (brief 5.9). Its suggestions are computed only when it is opened (plan N1-28). */
export const duplicatesSlug = "dubbletter";

/** Number in each tab of Kö. Dubbletter is null when it was not computed (another tab is open). */
export type QueueCounts = Record<QueueTab, number> & { duplicates: number | null };

export type RemoveReasonKey = (typeof removeReasons)[number];
export type ReportReasonKey = (typeof reportReasons)[number];

export type QueueReport = { handle: string | null; reason: ReportReasonKey | null; createdAt: string };

export type QueueIdea = {
  id: string;
  shortId: string;
  title: string;
  description: string | null;
  category: string;
  place: string | null;
  status: string;
  visibility: "public" | "held";
  heldRule: HoldRule | null;
  /** "4F9A", or null when the account is deleted. */
  authorHandle: string | null;
  createdAt: string;
  reviewed: boolean;
  /** Open reports, newest first. */
  reports: QueueReport[];
  /** Ideas merged into this one: removing it hides them too (plan N3-3). */
  mergedCount: number;
};

export type QueueData = {
  tab: QueueTab;
  items: QueueIdea[];
  /** Total in each tab (the list shows at most moderator.pageSize). */
  counts: QueueCounts;
};

export type ModActionError =
  | "session"
  | "invalid"
  | "gone"
  | "unchanged"
  | "self"
  | "exists"
  | "used"
  | "tooMany"
  /** A month has closed and its top 5 is being prepared: merging waits (plan N1-10). */
  | "cycleClosing"
  /** The 7 days for undoing a merge are over. */
  | "expired"
  /** A later merge changed the same ideas: undo that one first. */
  | "laterMerge"
  /** Månadens topp 5: the month is not prepared yet, or already sent. */
  | "notReady"
  | "already"
  /** Two-step reset: nothing is set up. */
  | "none"
  /** Events: the event has started or is cancelled. */
  | "closed"
  /** Events: the idea is not Antagen or Planerad (any more). */
  | "ideaNotReady"
  | "generic";
export type ModActionResult = { ok: true } | { ok: false; error: ModActionError };

export type LogEntry = {
  id: number;
  createdAt: string;
  actorName: string | null;
  action: string;
  targetType: string;
  /** Idea title and short id, or the staff member's name. Null when the target no longer exists. */
  targetLabel: string | null;
  targetShortId: string | null;
  reason: string | null;
  /** Original title and description of an edited idea, kept 30 days. */
  before: { title: string; description: string | null } | null;
  /** For send_top rows: the month that was sent ("2026-12-01"). */
  cycleMonth: string | null;
  /** For merge rows: the kept idea first, then the merged ideas (titles). */
  mergeTitles: string[] | null;
};

/** An idea in a duplicate suggestion or in the Slå ihop dialog (public, not merged). */
export type DuplicateIdea = {
  id: string;
  shortId: string;
  title: string;
  description: string | null;
  category: string;
  status: string;
  authorHandle: string | null;
  postedAt: string;
  /** Distinct voters across the idea and the ideas merged into it. */
  totalVotes: number;
  /** In the top 5 of the current month right now (plan N1-9). */
  inTopNow: boolean;
};

export type DuplicateGroup = {
  /** Stable key for the screen: the ids, sorted. */
  key: string;
  similarity: number;
  /** Proposed kept idea; the moderator can pick another one. */
  main: DuplicateIdea;
  members: DuplicateIdea[];
  /** Distinct voters across the whole group: nobody counted twice. */
  combinedVotes: number;
};

export type RecentMerge = {
  id: string;
  decidedAt: string;
  decidedBy: string | null;
  main: { title: string; shortId: string } | null;
  others: { title: string; shortId: string }[];
  /** When undo stops being possible. */
  undoUntil: string;
};

export type DuplicatesData = { groups: DuplicateGroup[]; recentMerges: RecentMerge[] };

/** Slå ihop: the kept idea, the ideas merged into it, and optionally a new text for the kept idea. */
export type MergeInput = { mainId: string; otherIds: string[]; text: { title: string; description: string } | null };

/** The idea the dialog was opened from, and the ideas it could be merged with. */
export type MergeSearchResult = { ok: true; source: DuplicateIdea; ideas: DuplicateIdea[] } | { ok: false; error: ModActionError };

export type StaffMember = {
  id: string;
  email: string;
  name: string | null;
  role: "moderator" | "admin";
  active: boolean;
  invitedAt: string | null;
  lastSignInAt: string | null;
  hasTotp: boolean;
  isSelf: boolean;
};

/* Idéer (brief 5.15 point 2, plan P1-1). */

export type IdeaVisibility = "public" | "held" | "removed";
export const ideaVisibilities: readonly IdeaVisibility[] = ["public", "held", "removed"];

/** Filters from the address (?q=...&status=...&kategori=...&synlighet=...&sida=...). Null means all. */
export type IdeaFilters = {
  query: string;
  status: string | null;
  category: string | null;
  visibility: IdeaVisibility | null;
  page: number;
};

export type ModIdea = {
  id: string;
  shortId: string;
  title: string;
  description: string | null;
  category: string;
  place: string | null;
  status: string;
  statusReason: string | null;
  statusReasonEn: string | null;
  visibility: IdeaVisibility;
  heldRule: HoldRule | null;
  removedReason: string | null;
  councilReply: string | null;
  councilReplyEn: string | null;
  /** Who handles the idea (phase 15): a department key, empty means Ungdomsrådet. */
  handledBy: string | null;
  /** Outcome text of a Klar idea (decision Q13). */
  outcome: string | null;
  outcomeEn: string | null;
  authorHandle: string | null;
  createdAt: string;
  totalVotes: number;
  mergedCount: number;
};

export type IdeasData = { filters: IdeaFilters; items: ModIdea[]; total: number; pageSize: number };

/* Månadens topp 5 (brief 5.15 point 3, plan P1-4). */

export type TopEntry = {
  ideaId: string;
  shortId: string;
  title: string;
  rank: number;
  votesAtClose: number;
  /** Status now. Only ideas still Under granskning, public and not merged are sent (plan P2-6). */
  status: string;
  visibility: IdeaVisibility;
  merged: boolean;
  willSend: boolean;
};

export type TopCycle = {
  id: string;
  /** First day of the month, "2026-12-01". */
  month: string;
  closesAt: string;
  sentAt: string | null;
  sentBy: string | null;
  entries: TopEntry[];
};

export type TopFiveData = { waiting: TopCycle[]; sent: TopCycle[] };

export type SendTopResult = { ok: true; sent: number } | { ok: false; error: ModActionError };

/* Events (brief 5.15 point 5, plan section Q). Counts only, never names (decision Q22). */

export type ModEvent = {
  id: string;
  title: string;
  titleEn: string | null;
  description: string | null;
  descriptionEn: string | null;
  place: string | null;
  startsAt: string;
  endsAt: string | null;
  cancelledAt: string | null;
  /** The linked idea, when the event came from one. */
  idea: { id: string; shortId: string; title: string; status: string; isPublic: boolean } | null;
  yes: number;
  no: number;
  /** People who got an invite link (events from an idea). */
  invited: number;
  /** Invited people who have not answered. */
  noAnswer: number;
};

/** An idea an event can be created from (Antagen or Planerad, public, not merged). */
export type EventIdeaOption = { id: string; title: string; status: string };

export type EventsData = {
  upcoming: ModEvent[];
  past: ModEvent[];
  cancelled: ModEvent[];
  ideas: EventIdeaOption[];
  /** Opened from Idéer, "Skapa event": this idea is picked in the form. */
  preselectIdea: string | null;
};

/** invited: invite emails queued (new event). notified: change emails queued (new time or place, plan Q5). */
export type SaveEventResult = { ok: true; id: string; invited: number; notified: number } | { ok: false; error: ModActionError };
