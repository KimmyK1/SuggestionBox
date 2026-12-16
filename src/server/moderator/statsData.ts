import "server-only";

import { cycle, stats as statsConfig } from "@/config/app";
import { buildStats, periodQuery, type StatsData, type StatsPeriod } from "@/lib/stats";
import { createAdminClient } from "@/server/db/client";
import type { StaffContext } from "./guard";

/*
 * Data for the moderator page Statistik (brief 5.15 point 6, plan section R). Read with the secret key after the
 * page has checked the staff session; the database checks the account again. Small counts are hidden here, on the
 * server, so the page never gets them (plan R2-4).
 */
export async function getStats(staff: StaffContext, period: StatsPeriod): Promise<StatsData> {
  if (!staff?.userId) throw new Error("Moderator data needs a checked staff session.");
  const { unit, buckets } = periodQuery(period);
  const { data, error } = await createAdminClient().rpc("mod_stats", {
    p_actor: staff.userId,
    p_unit: unit,
    p_buckets: buckets,
    p_time_zone: cycle.timeZone,
    p_top: statsConfig.topIdeas,
    p_polls: statsConfig.pollsShown,
    p_events: statsConfig.eventsShown,
  });
  if (error) throw new Error(`Could not load statistics: ${error.message ?? "unknown error"}`);
  return buildStats(data, period);
}
