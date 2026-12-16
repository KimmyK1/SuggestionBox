import "server-only";

import nodemailer from "nodemailer";
import { z } from "zod";
import { email as emailConfig, retention, statuses, type Status } from "@/config/app";
import { isLocale } from "@/i18n";
import { maskEmail } from "@/lib/auth";
import {
  afterFailure,
  renderEventChange,
  renderEventInvite,
  renderInactivityNotice,
  renderStatusDigest,
  unsubscribeOneClickUrl,
  type DigestItem,
  type RenderedEmail,
} from "@/lib/email";
import { inviteAnswerUrl } from "@/lib/inviteLinks";
import { createAdminClient } from "@/server/db/client";
import { appUrlOrNull, emailMode, smtpSettings, tokenSigningSecret } from "./env";

/*
 * The outbox sender (brief 5.14, plan P1-7, P1-8). Called by pg_cron through /api/cron/outbox.
 * 1. Takes at most email.batchPerRun due rows, within email.dailyCap per 24 hours (outbox_take).
 * 2. Builds each email from what is true now: an idea that was removed or merged since is left out, an event
 *    that was cancelled or has started is skipped (a cancel email is still sent before the start), and a person
 *    who turned the emails off or no longer answers Ja gets nothing.
 * 3. Sends it (EMAIL_MODE=send) or only logs it (dry run, rows unchanged).
 * The address is read from auth.users by outbox_take and is never stored or logged in full.
 */

type OutboxRow = {
  id: number;
  user_id: string;
  kind: string;
  payload: unknown;
  attempts: number;
  email: string | null;
  locale: string | null;
  unsubscribe_token: string | null;
  created_at: string;
};

export type OutboxSummary = {
  mode: "send" | "dry-run";
  /** Rows read from the outbox. */
  taken: number;
  sent: number;
  /** Would be sent (dry run). */
  wouldSend: number;
  /** Nothing left to send (turned off, ideas gone): marked cancelled (send mode only). */
  cancelled: number;
  retried: number;
  failed: number;
};

const digestPayload = z.object({
  items: z
    .array(z.object({ idea: z.uuid(), from: z.string().optional(), to: z.string().optional() }))
    .max(200),
});

/** oneClick is null for service messages, which have no unsubscribe (the inactivity notice). */
type Built =
  | { kind: "email"; to: string; message: RenderedEmail; oneClick: string | null }
  | { kind: "nothing"; why: string };

async function buildDigest(row: OutboxRow, appUrl: string): Promise<Built> {
  const parsed = digestPayload.safeParse(row.payload);
  if (!parsed.success) return { kind: "nothing", why: "bad payload" };
  const admin = createAdminClient();
  const [{ data: prefs }, { data: profile }] = await Promise.all([
    admin
      .from("notification_prefs")
      .select("own_status, voted_status")
      .eq("user_id", row.user_id)
      .maybeSingle<{ own_status: boolean; voted_status: boolean }>(),
    admin
      .from("profiles")
      .select("role, active, notify_consent_at")
      .eq("id", row.user_id)
      .maybeSingle<{ role: string; active: boolean; notify_consent_at: string | null }>(),
  ]);
  if (!prefs || !profile || profile.role !== "youth" || !profile.active || !profile.notify_consent_at) {
    return { kind: "nothing", why: "turned off" };
  }

  const ids = [...new Set(parsed.data.items.map((i) => i.idea))];
  const { data: ideas, error } = await admin.rpc("digest_ideas", { p_user: row.user_id, p_ideas: ids });
  if (error) throw error;
  const byId = new Map(
    ((ideas ?? []) as { id: string; short_id: string; title: string; status: string; own: boolean }[]).map((i) => [i.id, i]),
  );
  const items: DigestItem[] = ids.flatMap((id) => {
    const idea = byId.get(id);
    if (!idea || idea.status === "new" || !(statuses as readonly string[]).includes(idea.status)) return [];
    if (idea.own ? !prefs.own_status : !prefs.voted_status) return [];
    return [{ shortId: idea.short_id, title: idea.title, status: idea.status as Status, own: idea.own }];
  });

  if (!row.email || !row.unsubscribe_token) return { kind: "nothing", why: "no address" };
  const links = { appUrl, unsubscribeToken: row.unsubscribe_token };
  const message = renderStatusDigest(isLocale(row.locale) ? row.locale : "sv", items, links);
  if (!message) return { kind: "nothing", why: "no ideas left" };
  return { kind: "email", to: row.email, message, oneClick: unsubscribeOneClickUrl(links) };
}

const invitePayload = z.object({ event: z.uuid() });

type InviteRow = {
  token: string;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  place: string | null;
  starts_at: string;
  ends_at: string | null;
};

/** An event invite (brief 5.14, plan Q1-7, Q1-8, Q2-8). */
async function buildInvite(row: OutboxRow, appUrl: string, dryRun: boolean): Promise<Built> {
  const parsed = invitePayload.safeParse(row.payload);
  if (!parsed.success) return { kind: "nothing", why: "bad payload" };
  const admin = createAdminClient();
  const [{ data: prefs }, { data: profile }, invite] = await Promise.all([
    admin.from("notification_prefs").select("event_invites").eq("user_id", row.user_id).maybeSingle<{ event_invites: boolean }>(),
    admin
      .from("profiles")
      .select("role, active, notify_consent_at")
      .eq("id", row.user_id)
      .maybeSingle<{ role: string; active: boolean; notify_consent_at: string | null }>(),
    admin.rpc("invite_email", { p_user: row.user_id, p_event: parsed.data.event }).maybeSingle<InviteRow>(),
  ]);
  if (invite.error) throw invite.error;
  if (!prefs?.event_invites || !profile || profile.role !== "youth" || !profile.active || !profile.notify_consent_at) {
    return { kind: "nothing", why: "turned off" };
  }
  if (!invite.data) return { kind: "nothing", why: "event cancelled, started or answered" };
  if (!row.email || !row.unsubscribe_token) return { kind: "nothing", why: "no address" };

  // The dry run writes no links that work, so it does not need the secret.
  const secret = tokenSigningSecret() ?? (dryRun ? "dry-run-placeholder-secret-not-for-sending" : null);
  if (!secret) throw new Error("Missing environment variable TOKEN_SIGNING_SECRET. Add it to .env.local (see README).");
  const locale = isLocale(row.locale) ? row.locale : "sv";
  const e = invite.data;
  // One language for the event texts: English only when every text has an English version (as for posts, O4-5).
  const english = locale === "en" && Boolean(e.title_en) && (!e.description || Boolean(e.description_en));
  const links = { appUrl, unsubscribeToken: row.unsubscribe_token };
  const message = renderEventInvite(
    locale,
    {
      title: english && e.title_en ? e.title_en : e.title,
      description: english && e.description_en ? e.description_en : e.description,
      place: e.place,
      startsAt: e.starts_at,
      endsAt: e.ends_at,
      yesUrl: inviteAnswerUrl(appUrl, e.token, "yes", secret, locale),
      noUrl: inviteAnswerUrl(appUrl, e.token, "no", secret, locale),
    },
    links,
  );
  return { kind: "email", to: row.email, message, oneClick: unsubscribeOneClickUrl(links) };
}

const changePayload = z.object({ event: z.uuid(), change: z.enum(["changed", "cancelled"]) });

type ChangeRow = { title: string; title_en: string | null; place: string | null; starts_at: string; ends_at: string | null };

/**
 * A new time or place, or a cancellation, for an event the person said Ja to (plan Q5). event_change_email only
 * returns a row while the person still answers Ja, has event emails on and consent, and the event has not started.
 */
async function buildChange(row: OutboxRow, appUrl: string): Promise<Built> {
  const parsed = changePayload.safeParse(row.payload);
  if (!parsed.success) return { kind: "nothing", why: "bad payload" };
  const { data, error } = await createAdminClient()
    .rpc("event_change_email", { p_user: row.user_id, p_event: parsed.data.event, p_change: parsed.data.change })
    .maybeSingle<ChangeRow>();
  if (error) throw error;
  if (!data) return { kind: "nothing", why: "turned off, answered Nej, started or cancelled since" };
  if (!row.email || !row.unsubscribe_token) return { kind: "nothing", why: "no address" };
  const locale = isLocale(row.locale) ? row.locale : "sv";
  const links = { appUrl, unsubscribeToken: row.unsubscribe_token };
  const message = renderEventChange(
    locale,
    {
      change: parsed.data.change,
      title: locale === "en" && data.title_en ? data.title_en : data.title,
      place: data.place,
      startsAt: data.starts_at,
      endsAt: data.ends_at,
    },
    links,
  );
  return { kind: "email", to: row.email, message, oneClick: unsubscribeOneClickUrl(links) };
}

/**
 * The notice before an inactive account is deleted (brief 9, plan S4-11 to S4-14). A service message: sent whatever
 * the notification settings say. inactivity_notice_email returns nothing once the person signed in again.
 */
async function buildInactivityNotice(row: OutboxRow, appUrl: string): Promise<Built> {
  const { data, error } = await createAdminClient()
    .rpc("inactivity_notice_email", {
      p_user: row.user_id,
      p_queued_at: row.created_at,
      p_inactive_months: retention.inactiveAccountMonths,
      p_notice_days: retention.inactiveNoticeDaysBefore,
    })
    .maybeSingle<{ delete_after: string }>();
  if (error) throw error;
  if (!data) return { kind: "nothing", why: "active again" };
  if (!row.email) return { kind: "nothing", why: "no address" };
  const message = renderInactivityNotice(isLocale(row.locale) ? row.locale : "sv", data.delete_after, appUrl);
  return { kind: "email", to: row.email, message, oneClick: null };
}

async function build(row: OutboxRow, appUrl: string, dryRun = false): Promise<Built> {
  if (row.kind === "status_digest") return buildDigest(row, appUrl);
  if (row.kind === "event_invite") return buildInvite(row, appUrl, dryRun);
  if (row.kind === "event_change") return buildChange(row, appUrl);
  if (row.kind === "inactivity_notice") return buildInactivityNotice(row, appUrl);
  return { kind: "nothing", why: `unknown kind ${row.kind}` };
}

/** One run of the sender. forceDryRun is for the development review page. */
export async function runOutbox(options: { forceDryRun?: boolean } = {}): Promise<OutboxSummary> {
  const mode = options.forceDryRun ? "dry-run" : emailMode();
  const summary: OutboxSummary = { mode, taken: 0, sent: 0, wouldSend: 0, cancelled: 0, retried: 0, failed: 0 };
  const appUrl = appUrlOrNull() ?? (mode === "dry-run" ? "http://localhost:3000" : null);
  if (!appUrl) throw new Error("Missing environment variable APP_URL. Add it to .env.local (see README).");

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("outbox_take", {
    p_limit: emailConfig.batchPerRun,
    p_daily_cap: emailConfig.dailyCap,
    p_lease: `${emailConfig.leaseMinutes} minutes`,
    p_max_attempts: emailConfig.maxAttempts,
    p_claim: mode === "send",
  });
  if (error) throw error;
  const rows = (data ?? []) as OutboxRow[];
  summary.taken = rows.length;
  if (rows.length === 0) return summary;

  if (mode === "dry-run") {
    for (const row of rows) {
      const built = await build(row, appUrl, true);
      if (built.kind === "email") {
        summary.wouldSend += 1;
        console.info(`[email dry run] ${row.kind} #${row.id} (${row.locale ?? "sv"}) to ${maskEmail(built.to)}: ${built.message.subject}`);
      } else {
        console.info(`[email dry run] ${row.kind} #${row.id}: nothing to send (${built.why})`);
      }
    }
    return summary;
  }

  const smtp = smtpSettings();
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
    pool: true,
    maxConnections: 1,
  });
  const done = async (id: number, result: string, err: string | null, retryAt: Date | null) => {
    const { error: doneError } = await admin.rpc("outbox_done", {
      p_id: id,
      p_result: result,
      p_error: err,
      p_retry_at: retryAt ? retryAt.toISOString() : null,
    });
    if (doneError) console.warn(`[email] could not mark #${id} ${result}: ${doneError.message}`);
  };

  try {
    for (const row of rows) {
      let built: Built;
      try {
        built = await build(row, appUrl);
      } catch (buildError) {
        const next = afterFailure(row.attempts, new Date());
        await done(row.id, next.result, (buildError as Error).message ?? "build failed", next.result === "retry" ? next.at : null);
        summary[next.result === "retry" ? "retried" : "failed"] += 1;
        continue;
      }
      if (built.kind === "nothing") {
        await done(row.id, "cancelled", built.why, null);
        summary.cancelled += 1;
        continue;
      }
      try {
        await transport.sendMail({
          from: { name: smtp.fromName, address: smtp.from },
          to: built.to,
          subject: built.message.subject,
          text: built.message.text,
          html: built.message.html,
          headers: built.oneClick
            ? { "List-Unsubscribe": `<${built.oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
            : {},
        });
        await done(row.id, "sent", null, null);
        summary.sent += 1;
      } catch (sendError) {
        const next = afterFailure(row.attempts, new Date());
        const e = sendError as { responseCode?: number; code?: string; message?: string };
        // The error text from the mail server can quote the address; only the code is stored.
        const reason = `smtp ${e.responseCode ?? e.code ?? "error"}`;
        console.warn(`[email] #${row.id} to ${maskEmail(built.to)} failed: ${reason}`);
        await done(row.id, next.result, reason, next.result === "retry" ? next.at : null);
        summary[next.result === "retry" ? "retried" : "failed"] += 1;
      }
    }
  } finally {
    transport.close();
  }
  return summary;
}
