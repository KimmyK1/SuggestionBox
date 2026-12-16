"use server";

import { z } from "zod";
import { features } from "@/config/app";
import type { NotificationPrefs, NotifyResult } from "@/lib/notifications";
import { clientIp, takeRateLimit } from "@/server/auth/rateLimit";
import { youthAccount } from "@/server/auth/viewer";
import { createAdminClient } from "@/server/db/client";
import { unsubscribeWithToken, type UnsubscribeResult } from "./unsubscribe";

/*
 * Notiser (brief 5.13, 5.14, plan P1-5): the three email switches of the signed-in youth account, and the
 * unsubscribe button on /mejl/avsluta. The account is always the verified session, never an id from the browser.
 */

const prefsSchema = z.object({ own: z.boolean(), voted: z.boolean(), events: z.boolean() });

export async function getNotificationPrefs(): Promise<NotifyResult> {
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error === "signedOut" ? "signedOut" : "generic" };
    const { data, error } = await createAdminClient()
      .from("notification_prefs")
      .select("own_status, voted_status, event_invites")
      .eq("user_id", account.userId)
      .maybeSingle<{ own_status: boolean; voted_status: boolean; event_invites: boolean }>();
    if (error) throw error;
    return {
      ok: true,
      prefs: { own: data?.own_status ?? false, voted: data?.voted_status ?? false, events: data?.event_invites ?? false },
    };
  } catch (error) {
    console.warn(`[notifications] load failed: ${(error as Error).message}`);
    return { ok: false, error: "generic" };
  }
}

export async function saveNotificationPrefs(input: NotificationPrefs): Promise<NotifyResult> {
  const prefs = prefsSchema.safeParse(input);
  if (!prefs.success || !features.emailUpdates) return { ok: false, error: "generic" };
  try {
    const account = await youthAccount();
    if (!account.ok) return { ok: false, error: account.error === "signedOut" ? "signedOut" : "generic" };
    const { data, error } = await createAdminClient().rpc("save_notification_prefs", {
      p_user: account.userId,
      p_own: prefs.data.own,
      p_voted: prefs.data.voted,
      p_events: prefs.data.events,
    });
    if (error) throw error;
    if (data !== "ok") return { ok: false, error: "generic" };
    return { ok: true, prefs: prefs.data };
  } catch (error) {
    console.warn(`[notifications] save failed: ${(error as Error).message}`);
    return { ok: false, error: "generic" };
  }
}

/** The button on the unsubscribe page. Rate limited per IP address, so tokens cannot be tried in bulk. */
export async function unsubscribe(input: { token: string }): Promise<UnsubscribeResult> {
  try {
    if (!(await takeRateLimit("unsubscribe_ip", await clientIp(), 30))) return "error";
  } catch {
    return "error";
  }
  return unsubscribeWithToken(typeof input.token === "string" ? input.token : "");
}
