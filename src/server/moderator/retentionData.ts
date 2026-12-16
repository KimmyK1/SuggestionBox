import "server-only";

import { parseRetentionReport, reportTotal, retentionJobArgs, type RetentionOverview } from "@/lib/retention";
import { createAdminClient } from "@/server/db/client";
import type { StaffContext } from "./guard";

/*
 * Datarensning on the admin page (plan section S). Read only: the job is only ever called as a dry run from here,
 * so the page can never delete anything. The real job runs at night in pg_cron (supabase/cron.sql).
 */

export async function getRetentionOverview(staff: StaffContext, runsShown = 5): Promise<RetentionOverview> {
  if (staff.role !== "admin") throw new Error("Only admins can see data cleanup.");
  const admin = createAdminClient();
  const [dry, runs] = await Promise.all([
    admin.rpc("run_retention", retentionJobArgs(true)),
    admin.from("retention_runs").select("ran_at, report").order("ran_at", { ascending: false }).limit(runsShown),
  ]);
  if (dry.error) console.warn(`[retention] dry run failed: ${dry.error.message}`);
  if (runs.error) console.warn(`[retention] runs could not be read: ${runs.error.message}`);
  const preview = dry.error ? null : parseRetentionReport(dry.data);
  return {
    preview: preview?.dryRun ? preview : null,
    runs: ((runs.data ?? []) as { ran_at: string; report: unknown }[]).flatMap((r) => {
      const report = parseRetentionReport(r.report);
      return report ? [{ at: r.ran_at, total: reportTotal(report) }] : [];
    }),
  };
}
