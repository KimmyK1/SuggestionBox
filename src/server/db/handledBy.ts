import "server-only";

import { createAdminClient } from "@/server/db/client";

/*
 * Phase 15: ideas.handled_by (who handles an idea) exists once supabase/updates/phase-15.sql has run. Until then
 * the app reads ideas without it, so nothing breaks before the update; a missing column is checked again after a
 * minute, so the app picks the column up without a restart once the update has run.
 */

let ready = false;
let checkedAt = 0;
const RECHECK_MS = 60_000;

export async function handledByReady(): Promise<boolean> {
  if (ready) return true;
  if (checkedAt && Date.now() - checkedAt < RECHECK_MS) return false;
  const { error } = await createAdminClient().from("ideas").select("handled_by").limit(1);
  checkedAt = Date.now();
  // 42703: undefined column. Any other error is not about the column: let the real query report it.
  if (error?.code === "42703") return false;
  if (!error) ready = true;
  return true;
}
