"use server";

import { z } from "zod";
import { features, limits, reportReasons } from "@/config/app";
import type { ReportResult } from "@/lib/ideas";
import { youthAccount } from "@/server/auth/viewer";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";

/*
 * "Anmäl idén" (decision Q8): signed-in youth only, one report per person per idea, optional reason from the
 * config list, at most limits.reportsPerUserPerDay in 24 hours. The idea stays public until a moderator acts;
 * it appears in the moderator queue tab Anmälda. The author never learns who reported it.
 */

const inputSchema = z.object({
  ideaId: z.uuid(),
  reason: z.enum(reportReasons).nullable(),
});

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[reports] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

export async function reportIdea(input: { ideaId: string; reason: string | null }): Promise<ReportResult> {
  if (!features.reports) return { ok: false, error: "closed" };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "closed" };
  if (!hasSupabaseEnv()) return { ok: false, error: "notConfigured" };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error };
    const { data, error } = await createAdminClient().rpc("report_idea", {
      p_user: account.userId,
      p_idea: parsed.data.ideaId,
      p_reason: parsed.data.reason,
      p_per_day: limits.reportsPerUserPerDay,
    });
    if (error) {
      logError("report", error);
      return { ok: false, error: "generic" };
    }
    switch (data) {
      case "ok":
        return { ok: true };
      case "already":
      case "own":
      case "closed":
        return { ok: false, error: data };
      case "too_many":
        return { ok: false, error: "tooMany" };
      case "not_allowed":
        return { ok: false, error: "notAllowed" };
      default:
        return { ok: false, error: "generic" };
    }
  } catch (error) {
    logError("report", error);
    return { ok: false, error: "generic" };
  }
}
