import "server-only";

import { events as eventConfig } from "@/config/app";
import type { EventIdeaOption, EventsData, ModEvent } from "@/lib/moderator";
import { createAdminClient } from "@/server/db/client";
import type { StaffContext } from "./guard";

/*
 * Data for the moderator page Events (brief 5.15 point 5, plan Q1-1). Read with the secret key after the page
 * has checked the staff session. Answers are counts only (decision Q22): no names, handles or ids of youth.
 */

type EventRow = {
  id: string;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  place: string | null;
  starts_at: string;
  ends_at: string | null;
  cancelled_at: string | null;
  idea_id: string | null;
  idea_short_id: string | null;
  idea_title: string | null;
  idea_status: string | null;
  idea_public: boolean;
  yes_count: number;
  no_count: number;
  invited: number;
  no_answer: number;
};

function fail(what: string, error: { message?: string }): never {
  throw new Error(`Could not load ${what}: ${error.message ?? "unknown error"}`);
}

export function toModEvent(r: EventRow): ModEvent {
  return {
    id: r.id,
    title: r.title,
    titleEn: r.title_en,
    description: r.description,
    descriptionEn: r.description_en,
    place: r.place,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    cancelledAt: r.cancelled_at,
    idea:
      r.idea_id && r.idea_short_id && r.idea_title
        ? { id: r.idea_id, shortId: r.idea_short_id, title: r.idea_title, status: r.idea_status ?? "", isPublic: r.idea_public }
        : null,
    yes: r.yes_count,
    no: r.no_count,
    invited: r.invited,
    noAnswer: r.no_answer,
  };
}

/** Kommande (soonest first), Tidigare and Inställda (newest first), and the ideas that can get an event. */
export function splitEvents(all: ModEvent[], now: Date): Pick<EventsData, "upcoming" | "past" | "cancelled"> {
  const time = (e: ModEvent) => new Date(e.startsAt).getTime();
  return {
    upcoming: all.filter((e) => !e.cancelledAt && time(e) > now.getTime()).sort((a, b) => time(a) - time(b)),
    past: all
      .filter((e) => !e.cancelledAt && time(e) <= now.getTime())
      .sort((a, b) => time(b) - time(a))
      .slice(0, eventConfig.pastShown),
    cancelled: all
      .filter((e) => e.cancelledAt)
      .sort((a, b) => time(b) - time(a))
      .slice(0, eventConfig.pastShown),
  };
}

export async function getEvents(staff: StaffContext, preselectIdea: string | null): Promise<EventsData> {
  if (!staff?.userId) throw new Error("Moderator data needs a checked staff session.");
  const db = createAdminClient();
  const [listRes, ideasRes] = await Promise.all([
    db.rpc("mod_event_list", { p_limit: 300 }),
    db
      .from("ideas")
      .select("id, title, status")
      .in("status", [...eventConfig.ideaStatuses])
      .eq("visibility", "public")
      .is("merged_into", null)
      .order("status_changed_at", { ascending: false, nullsFirst: false })
      .limit(200)
      .overrideTypes<EventIdeaOption[], { merge: false }>(),
  ]);
  if (listRes.error) fail("events", listRes.error);
  if (ideasRes.error) fail("event ideas", ideasRes.error);
  const ideas = ideasRes.data ?? [];
  return {
    ...splitEvents(((listRes.data ?? []) as EventRow[]).map(toModEvent), new Date()),
    ideas,
    preselectIdea: preselectIdea && ideas.some((i) => i.id === preselectIdea) ? preselectIdea : null,
  };
}
