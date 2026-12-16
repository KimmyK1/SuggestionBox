import "server-only";

import nodemailer from "nodemailer";
import { z } from "zod";
import { email as emailConfig, statuses, type Status } from "@/config/app";
import { isLocale } from "@/i18n";
import { maskEmail } from "@/lib/auth";
import { afterFailure, renderStatusDigest, unsubscribeOneClickUrl, type DigestItem, type RenderedEmail } from "@/lib/email";
import { createAdminClient } from "@/server/db/client";
import { appUrlOrNull, emailMode, smtpSettings } from "./env";

/*
 * The outbox sender (brief 5.14, plan P1-7, P1-8). Called by pg_cron through /api/cron/outbox.
 * 1. Takes at most email.batchPerRun due rows, within email.dailyCap per 24 hours (outbox_take).
 * 2. Builds each email from what is true now: an idea that was removed or merged since is left out, and a
 *    person who turned the emails off gets nothing.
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

type Built = { kind: "email"; to: string; message: RenderedEmail; oneClick: string } | { kind: "nothing"; why: string };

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

async function build(row: OutboxRow, appUrl: string): Promise<Built> {
  if (row.kind === "status_digest") return buildDigest(row, appUrl);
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
      const built = await build(row, appUrl);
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
          headers: {
            "List-Unsubscribe": `<${built.oneClick}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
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
