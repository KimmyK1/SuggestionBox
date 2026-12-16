import { createHash, timingSafeEqual } from "node:crypto";
import { runOutbox } from "@/server/email/outbox";
import { cronSecret } from "@/server/email/env";

/*
 * The outbox sender (plan P1-7). pg_cron calls it through pg_net every 5 minutes while an email is due
 * (supabase/cron.sql), with "Authorization: Bearer <CRON_SECRET>". Anyone else gets 401.
 * Each call sends a small batch, so it stays well inside the function time limit on Vercel Hobby.
 */

export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const secret = cronSecret();
  if (!secret) return Response.json({ error: "not configured" }, { status: 503 });
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!given || !sameSecret(given, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const summary = await runOutbox();
    return Response.json(summary);
  } catch (error) {
    console.warn(`[email] sender run failed: ${(error as Error).message}`);
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
