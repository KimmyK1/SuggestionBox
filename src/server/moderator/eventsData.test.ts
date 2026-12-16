import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/client", () => ({ createAdminClient: () => ({}) }));
const { splitEvents } = await import("./eventsData");
import type { ModEvent } from "@/lib/moderator";

const now = new Date("2026-12-16T12:00:00Z");
const ev = (id: string, startsAt: string, cancelledAt: string | null = null): ModEvent => ({
  id,
  title: id,
  titleEn: null,
  description: null,
  descriptionEn: null,
  place: null,
  startsAt,
  endsAt: null,
  cancelledAt,
  idea: null,
  yes: 0,
  no: 0,
  invited: 0,
  noAnswer: 0,
});

describe("events page lists", () => {
  const all = [
    ev("later", "2026-12-30T17:00:00Z"),
    ev("soon", "2026-12-17T17:00:00Z"),
    ev("started", "2026-12-16T11:00:00Z"),
    ev("old", "2026-11-01T17:00:00Z"),
    ev("cancelled", "2026-12-20T17:00:00Z", "2026-12-10T10:00:00Z"),
  ];
  const lists = splitEvents(all, now);

  it("puts coming events soonest first", () => expect(lists.upcoming.map((e) => e.id)).toEqual(["soon", "later"]));
  it("counts a started event as past, newest first", () => expect(lists.past.map((e) => e.id)).toEqual(["started", "old"]));
  it("keeps cancelled events apart, also future ones", () => expect(lists.cancelled.map((e) => e.id)).toEqual(["cancelled"]));
});
