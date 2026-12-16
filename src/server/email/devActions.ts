"use server";

import { runOutbox } from "./outbox";

/*
 * Development only: the dry-run button on /dev/emails. Reads the queue the same way the sender does and logs
 * what it would send (masked addresses) in the terminal. Never sends and never changes a row.
 */

export type DryRunResult = { ok: true; wouldSend: number; taken: number } | { ok: false; error: string };

export async function dryRunOutbox(): Promise<DryRunResult> {
  if (process.env.NODE_ENV === "production") return { ok: false, error: "not available" };
  try {
    const summary = await runOutbox({ forceDryRun: true });
    return { ok: true, wouldSend: summary.wouldSend, taken: summary.taken };
  } catch (error) {
    // Only the message: a missing setting or an unreachable database, never row contents.
    // Database errors are plain objects with a message, not Error instances.
    const message = (error as { message?: unknown } | null)?.message;
    return { ok: false, error: typeof message === "string" && message ? message : "unknown" };
  }
}
