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
};

export type QueueData = {
  tab: QueueTab;
  items: QueueIdea[];
  /** Total in each tab (the list shows at most moderator.pageSize). */
  counts: Record<QueueTab, number>;
};

export type ModActionError = "session" | "invalid" | "gone" | "unchanged" | "self" | "exists" | "used" | "tooMany" | "generic";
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
};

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
