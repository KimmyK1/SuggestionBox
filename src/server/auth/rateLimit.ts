import "server-only";

import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/server/db/client";
import { supabaseSecretKey } from "@/server/db/env";

/*
 * Rate limits for code requests (brief 5.7). Emails and IP addresses are never stored:
 * the key is a keyed hash (HMAC with the server secret), so rows cannot be turned back into addresses.
 */

function keyedHash(kind: string, value: string): string {
  return createHmac("sha256", supabaseSecretKey()).update(`${kind}:${value}`).digest("base64url");
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/** Records the action if the limit allows it. Returns false when the limit is reached. */
export async function takeRateLimit(kind: string, value: string, maxPerHour: number): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("rate_limit_take", {
    p_kind: kind,
    p_key: keyedHash(kind, value),
    p_window: "1 hour",
    p_max: maxPerHour,
  });
  if (error) throw error;
  return data === true;
}
