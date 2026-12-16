import "server-only";

import { trimAppUrl } from "@/lib/email";
import { MissingEnvError } from "@/server/db/env";

/*
 * Settings for the app emails (plan section G, P). Values come from .env.local and from Vercel (see README).
 * Emails are only really sent when EMAIL_MODE is "send"; anything else is a dry run (plan P1-8).
 */

function read(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new MissingEnvError(name);
  return value;
}

export type EmailMode = "send" | "dry-run";

export function emailMode(): EmailMode {
  return process.env.EMAIL_MODE?.trim() === "send" ? "send" : "dry-run";
}

/** The public address of the app, for links in emails, without a trailing slash. */
export function appUrl(): string {
  return trimAppUrl(read("APP_URL"));
}

/** The address of the app, or null when APP_URL is not set (the dry run and the preview still work). */
export function appUrlOrNull(): string | null {
  const value = process.env.APP_URL?.trim();
  return value ? trimAppUrl(value) : null;
}

export function smtpSettings() {
  const port = Number(process.env.SMTP_PORT?.trim() || "587");
  return {
    host: read("SMTP_HOST"),
    port: Number.isFinite(port) ? port : 587,
    user: read("SMTP_USER"),
    pass: read("SMTP_PASS"),
    from: read("EMAIL_FROM"),
    fromName: process.env.EMAIL_FROM_NAME?.trim() || "Hear Me Out",
  };
}

/** The secret pg_cron sends to the sender route. Null when it is not set: the route then refuses every call. */
export function cronSecret(): string | null {
  const value = process.env.CRON_SECRET?.trim();
  return value && value.length >= 16 ? value : null;
}

/**
 * The secret that signs the answer links in event invites (plan Q1-8). Null when it is not set: invites then
 * wait in the outbox (send mode) and every answer link is refused.
 */
export function tokenSigningSecret(): string | null {
  const value = process.env.TOKEN_SIGNING_SECRET?.trim();
  return value && value.length >= 32 ? value : null;
}
