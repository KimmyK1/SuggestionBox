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
  | { step: "done" };

export type ModAuthError =
  | "badSignIn"
  | "badCode"
  | "badInvite"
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
