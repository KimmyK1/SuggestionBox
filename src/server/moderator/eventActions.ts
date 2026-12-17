"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { cycle, email, events as eventConfig } from "@/config/app";
import { charCount } from "@/lib/ideas";
import { parseEventForm, type EventFormInput } from "@/lib/events";
import type { ModActionError, ModActionResult, SaveEventResult } from "@/lib/moderator";
import { cleanText } from "@/server/ideas/validate";
import { createAdminClient } from "@/server/db/client";
import { requireStaffAction } from "./guard";

/*
 * Events (brief 5.15 point 5, plan section Q). Every action checks the session again, validates its input and
 * calls one database function that checks the account once more, changes the data, writes the moderation log
 * row and queues the digests and invites in the same transaction. refresh() makes the reply carry the page as it
 * is afterwards, so the browser needs no second request.
 */

const fail = (error: ModActionError): ModActionResult => ({ ok: false, error });

function logError(step: string, error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  console.warn(`[moderator] ${step} failed: ${e?.code ?? "no code"} ${e?.message ?? ""}`);
}

const known: Record<string, ModActionError | undefined> = {
  invalid: "invalid",
  gone: "gone",
  closed: "closed",
  already: "already",
  idea_not_ready: "ideaNotReady",
  unchanged: "unchanged",
  cycle_closing: "cycleClosing",
};

const formSchema = z.object({
  idea: z.uuid().nullable(),
  title: z.string().max(400),
  titleEn: z.string().max(400),
  date: z.string().max(20),
  time: z.string().max(10),
  endTime: z.string().max(10),
  place: z.string().max(400),
  description: z.string().max(2000),
  descriptionEn: z.string().max(2000),
});

/** Nytt event (event null) or Redigera. Creating from an idea makes it Planerad and sends the invites. */
export async function saveEvent(input: { event: string | null; form: EventFormInput }): Promise<SaveEventResult> {
  const staff = await requireStaffAction();
  if (!staff) return { ok: false, error: "session" };
  refresh();
  const event = z.uuid().nullable().safeParse(input.event);
  const form = formSchema.safeParse(input.form);
  if (!event.success || !form.success) return { ok: false, error: "invalid" };
  const parsed = parseEventForm(form.data, new Date());
  if (!parsed.ok) return { ok: false, error: "invalid" };
  const d = parsed.data;
  try {
    const { data, error } = await createAdminClient().rpc("mod_save_event", {
      p_actor: staff.userId,
      p_event: event.data,
      p_data: {
        idea: event.data ? null : d.idea,
        title: d.title,
        title_en: d.titleEn,
        description: d.description,
        description_en: d.descriptionEn,
        place: d.place,
        starts_at: d.startsAt,
        ends_at: d.endsAt,
      },
      p_max_days: eventConfig.maxDaysAhead,
      p_hour: email.digestHour,
      p_time_zone: cycle.timeZone,
      p_change_delay: eventConfig.changeDelayMinutes,
    });
    if (error) throw error;
    const result = data as { result?: string; id?: string; invited?: number; notified?: number } | null;
    if (result?.result === "ok" && result.id) {
      return { ok: true, id: result.id, invited: Number(result.invited ?? 0), notified: Number(result.notified ?? 0) };
    }
    return { ok: false, error: known[result?.result ?? ""] ?? "generic" };
  } catch (error) {
    logError("save event", error);
    return { ok: false, error: "generic" };
  }
}

/** Ställ in: only before the event starts. The idea goes back to Antagen when it has no other event. */
export async function cancelEvent(input: { event: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const id = z.uuid().safeParse(input.event);
  if (!id.success) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_cancel_event", {
      p_actor: staff.userId,
      p_event: id.data,
      p_hour: email.digestHour,
      p_time_zone: cycle.timeZone,
    });
    if (error) throw error;
    if (data === "ok") return { ok: true };
    return fail(known[data as string] ?? "generic");
  } catch (error) {
    logError("cancel event", error);
    return fail("generic");
  }
}

const outcome = z
  .string()
  .max(eventConfig.outcomeMax * 4)
  .transform((v) => cleanText(v, true))
  .refine((v) => charCount(v) <= eventConfig.outcomeMax);

/** Markera idén som Klar, with the outcome text (decision Q13). The same database function as Ändra status. */
export async function markIdeaDone(input: { idea: string; outcome: string; outcomeEn: string }): Promise<ModActionResult> {
  const staff = await requireStaffAction();
  if (!staff) return fail("session");
  refresh();
  const parsed = z.object({ idea: z.uuid(), outcome, outcomeEn: outcome }).safeParse(input);
  if (!parsed.success || !parsed.data.outcome) return fail("invalid");
  try {
    const { data, error } = await createAdminClient().rpc("mod_set_status", {
      p_actor: staff.userId,
      p_idea: parsed.data.idea,
      p_status: "done",
      p_reason: null,
      p_reason_en: null,
      p_hour: email.digestHour,
      p_time_zone: cycle.timeZone,
      p_outcome: parsed.data.outcome,
      p_outcome_en: parsed.data.outcomeEn || null,
    });
    if (error) throw error;
    if (data === "ok") return { ok: true };
    return fail(known[data as string] ?? "generic");
  } catch (error) {
    logError("mark done", error);
    return fail("generic");
  }
}
