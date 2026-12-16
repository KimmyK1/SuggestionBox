import "server-only";

import { z } from "zod";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";

/*
 * Avsluta prenumeration (brief 5.14, plan P1-9): the token in every email's footer turns all update emails off,
 * without signing in. The token is a random id stored per person (notification_prefs.unsubscribe_token).
 */

const tokenSchema = z.uuid();

export type UnsubscribeResult = "ok" | "gone" | "error";

export async function unsubscribeWithToken(token: string): Promise<UnsubscribeResult> {
  const parsed = tokenSchema.safeParse(token.trim());
  if (!parsed.success) return "gone";
  if (!hasSupabaseEnv()) return "error";
  try {
    const { data, error } = await createAdminClient().rpc("unsubscribe_by_token", { p_token: parsed.data });
    if (error) throw error;
    return data === "ok" ? "ok" : "gone";
  } catch (error) {
    console.warn(`[unsubscribe] failed: ${(error as Error).message}`);
    return "error";
  }
}
