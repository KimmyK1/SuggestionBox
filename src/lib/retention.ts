import { retention as retentionConfig } from "@/config/app";

/*
 * Data retention (brief section 9, plan section S). Pure helpers shared by the admin page, the server and the tests.
 * The job itself is SQL (public.run_retention, scheduled in supabase/cron.sql).
 */

type RetentionConfig = typeof retentionConfig;

/** Arguments for public.run_retention, from the config. The app only ever passes dryRun = true. */
export function retentionJobArgs(dryRun: boolean, r: RetentionConfig = retentionConfig) {
  return {
    p_dry_run: dryRun,
    p_unfinished_hours: r.unfinishedAccountHours,
    p_inactive_months: r.inactiveAccountMonths,
    p_notice_days: r.inactiveNoticeDaysBefore,
    p_rsvp_days: r.rsvpDaysAfterEvent,
    p_outbox_days: r.outboxDaysAfterSend,
    p_modlog_text_days: r.moderationBeforeTextDays,
    p_modlog_months: r.moderationLogMonths,
    p_rate_limit_hours: r.rateLimitEventsHours,
    p_post_log_days: r.postLogDays,
    p_report_months: r.reportMonths,
    p_answer_months: r.answerUnlinkMonths,
    p_removed_idea_months: r.removedIdeaMonths,
    p_merge_undo_days: r.mergeUndoDays,
    p_max_accounts: r.maxAccountsPerRun,
    p_runs_months: r.runReportMonths,
  };
}

/** The counts in a run report, in the order the admin page shows them. */
export const reportKeys = [
  "unfinished_accounts",
  "inactive_accounts",
  "notices_queued",
  "notices_cancelled",
  "held_ideas_deleted",
  "events_closed",
  "rsvps_deleted",
  "invite_links_deleted",
  "answers_unlinked",
  "reports_deleted",
  "removed_ideas_deleted",
  "merge_followers_deleted",
  "emails_deleted",
  "log_texts_cleared",
  "log_rows_deleted",
  "rate_limit_rows_deleted",
  "post_log_rows_deleted",
  "run_reports_deleted",
] as const;

export type ReportKey = (typeof reportKeys)[number];

/** Accounts left for a later night because of the per-night limit. */
export const waitingKeys = ["unfinished_waiting", "inactive_waiting", "notices_waiting"] as const;

export type RetentionReport = {
  dryRun: boolean;
  at: string | null;
  counts: Record<ReportKey, number>;
  waiting: number;
};

function count(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Reads a report from the database. Unknown or missing values count as 0, so an older report still shows. */
export function parseRetentionReport(value: unknown): RetentionReport | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const counts = Object.fromEntries(reportKeys.map((k) => [k, count(raw[k])])) as Record<ReportKey, number>;
  return {
    dryRun: raw.dry_run === true,
    at: typeof raw.at === "string" ? raw.at : null,
    counts,
    waiting: waitingKeys.reduce((sum, k) => sum + count(raw[k]), 0),
  };
}

export type RetentionRun = { at: string; total: number };

/** Datarensning on the admin page. */
export type RetentionOverview = {
  /** What the next run would do, or null when the dry run could not be read (for example before phase-12.sql). */
  preview: RetentionReport | null;
  runs: RetentionRun[];
};

/** Everything the run changed (or would change). */
export function reportTotal(report: RetentionReport): number {
  return reportKeys.reduce((sum, k) => sum + report.counts[k], 0);
}

/** The rows of the "what is kept for how long" table on the admin page, with the number each text needs. */
export const retentionRules = [
  { key: "unfinished", n: (r: RetentionConfig) => r.unfinishedAccountHours },
  { key: "inactive", n: (r: RetentionConfig) => r.inactiveAccountMonths },
  { key: "notice", n: (r: RetentionConfig) => r.inactiveNoticeDaysBefore },
  { key: "heldIdeas", n: () => 0 },
  { key: "rsvps", n: (r: RetentionConfig) => r.rsvpDaysAfterEvent },
  { key: "answers", n: (r: RetentionConfig) => r.answerUnlinkMonths },
  { key: "reports", n: (r: RetentionConfig) => r.reportMonths },
  { key: "removedIdeas", n: (r: RetentionConfig) => r.removedIdeaMonths },
  { key: "outbox", n: (r: RetentionConfig) => r.outboxDaysAfterSend },
  { key: "logText", n: (r: RetentionConfig) => r.moderationBeforeTextDays },
  { key: "logRows", n: (r: RetentionConfig) => r.moderationLogMonths },
  { key: "rateLimits", n: (r: RetentionConfig) => r.rateLimitEventsHours },
  { key: "postLog", n: (r: RetentionConfig) => r.postLogDays },
] as const;
