import { describe, expect, it } from "vitest";
import { events as eventConfig } from "@/config/app";
import {
  buildIcs,
  eventEnd,
  icsFileName,
  icsFold,
  icsText,
  icsTime,
  isRsvpAnswer,
  parseEventForm,
  stockholmToUtc,
  utcToStockholm,
  type EventFormInput,
} from "./events";
import { inviteAnswerUrl, signInvite, verifyInvite } from "./inviteLinks";

describe("Stockholm time", () => {
  it("reads winter time as UTC+1", () => expect(stockholmToUtc("2026-12-20", "18:30")?.toISOString()).toBe("2026-12-20T17:30:00.000Z"));
  it("reads summer time as UTC+2", () => expect(stockholmToUtc("2027-06-12", "18:30")?.toISOString()).toBe("2027-06-12T16:30:00.000Z"));
  it("handles the day summer time starts", () => {
    expect(stockholmToUtc("2027-03-28", "01:30")?.toISOString()).toBe("2027-03-28T00:30:00.000Z");
    expect(stockholmToUtc("2027-03-28", "03:30")?.toISOString()).toBe("2027-03-28T01:30:00.000Z");
    // 02:30 does not exist that night.
    expect(stockholmToUtc("2027-03-28", "02:30")).toBeNull();
  });
  it("reads the doubled hour when summer time ends as the first one", () =>
    expect(stockholmToUtc("2027-10-31", "02:30")?.toISOString()).toBe("2027-10-31T00:30:00.000Z"));
  it("refuses dates and times that do not exist", () => {
    expect(stockholmToUtc("2027-02-30", "12:00")).toBeNull();
    expect(stockholmToUtc("2027-13-01", "12:00")).toBeNull();
    expect(stockholmToUtc("2027-01-01", "24:00")).toBeNull();
    expect(stockholmToUtc("2027-01-01", "9:00")).toBeNull();
    expect(stockholmToUtc("nonsense", "12:00")).toBeNull();
  });
  it("reads back what it wrote", () => {
    for (const [date, time] of [["2026-12-20", "18:30"], ["2027-06-12", "00:05"], ["2027-10-31", "23:59"]]) {
      expect(utcToStockholm(stockholmToUtc(date, time)!)).toEqual({ date, time });
    }
  });
});

describe("event form", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const base: EventFormInput = {
    idea: null,
    title: "  Bowling   på Brommaplan ",
    titleEn: "",
    date: "2026-12-20",
    time: "18:00",
    endTime: "",
    place: " Brommaplan ",
    description: "Första serien\r\n\r\n\r\nbjuder vi på.  ",
    descriptionEn: "",
  };
  const errorsOf = (patch: Partial<EventFormInput>) => {
    const r = parseEventForm({ ...base, ...patch }, now);
    return r.ok ? [] : r.errors;
  };

  it("cleans the texts and converts the time", () => {
    const r = parseEventForm(base, now);
    expect(r).toEqual({
      ok: true,
      data: {
        idea: null,
        title: "Bowling på Brommaplan",
        titleEn: null,
        place: "Brommaplan",
        description: "Första serien\n\nbjuder vi på.",
        descriptionEn: null,
        startsAt: "2026-12-20T17:00:00.000Z",
        endsAt: null,
      },
    });
  });
  it("needs a title, a date and a time", () => {
    expect(errorsOf({ title: "   " })).toEqual([{ field: "title", kind: "missing" }]);
    expect(errorsOf({ date: "" })).toEqual([{ field: "date", kind: "missing" }]);
    expect(errorsOf({ time: "" })).toEqual([{ field: "time", kind: "missing" }]);
  });
  it("refuses the past and too far ahead", () => {
    expect(errorsOf({ date: "2026-12-16", time: "12:59" })).toEqual([{ field: "date", kind: "past" }]);
    expect(errorsOf({ date: "2026-12-16", time: "13:01" })).toEqual([]);
    expect(errorsOf({ date: "2028-01-01" })).toEqual([{ field: "date", kind: "tooFar" }]);
  });
  it("reads an end time after midnight as the next day", () => {
    const r = parseEventForm({ ...base, time: "22:00", endTime: "01:00" }, now);
    expect(r.ok && r.data.endsAt).toBe("2026-12-21T00:00:00.000Z");
  });
  it("reads an end time later the same evening", () => {
    const r = parseEventForm({ ...base, endTime: "20:30" }, now);
    expect(r.ok && r.data.endsAt).toBe("2026-12-20T19:30:00.000Z");
  });
  it("refuses an end time that is not a time or equal to the start", () => {
    expect(errorsOf({ endTime: "late" })).toEqual([{ field: "endTime", kind: "invalid" }]);
    expect(errorsOf({ endTime: "18:00" })).toEqual([]);
  });
  it("checks the lengths from config", () => {
    expect(errorsOf({ title: "a".repeat(eventConfig.titleMax) })).toEqual([]);
    expect(errorsOf({ title: "a".repeat(eventConfig.titleMax + 1) })).toEqual([{ field: "title", kind: "tooLong" }]);
    expect(errorsOf({ place: "p".repeat(eventConfig.placeMax + 1) })).toEqual([{ field: "place", kind: "tooLong" }]);
    expect(errorsOf({ description: "d".repeat(eventConfig.descriptionMax + 1) })).toEqual([{ field: "description", kind: "tooLong" }]);
  });
  it("drops the English description when there is no Swedish one", () => {
    const r = parseEventForm({ ...base, description: "", descriptionEn: "Only English" }, now);
    expect(r.ok && r.data.descriptionEn).toBeNull();
  });
  it("keeps the idea id", () => {
    const r = parseEventForm({ ...base, idea: "00000000-0000-4000-8000-000000000001" }, now);
    expect(r.ok && r.data.idea).toBe("00000000-0000-4000-8000-000000000001");
  });
});

describe("calendar file", () => {
  const event = {
    id: "00000000-0000-4000-8000-0000000000aa",
    title: "Bowling, pizza; och mer",
    description: "Rad ett\nRad två",
    place: "Brommaplan",
    startsAt: "2026-12-20T17:00:00.000Z",
    endsAt: null,
  };
  const ics = buildIcs(event, { host: "hearmeout.test", productName: "Hear Me Out", now: new Date("2026-12-16T12:00:00Z"), url: "https://hearmeout.test/events" });

  it("writes times in UTC", () => {
    expect(icsTime(new Date("2026-12-20T17:00:00.000Z"))).toBe("20261220T170000Z");
    expect(ics).toContain("DTSTART:20261220T170000Z\r\n");
  });
  it("uses the default length without an end time", () => {
    expect(eventEnd(event.startsAt, null).getTime() - new Date(event.startsAt).getTime()).toBe(eventConfig.defaultDurationMinutes * 60_000);
    expect(ics).toContain("DTEND:20261220T190000Z\r\n");
    expect(eventEnd(event.startsAt, "2026-12-20T18:00:00.000Z").toISOString()).toBe("2026-12-20T18:00:00.000Z");
  });
  it("escapes text values", () => {
    expect(icsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    expect(ics).toContain("SUMMARY:Bowling\\, pizza\\; och mer\r\n");
    expect(ics).toContain("DESCRIPTION:Rad ett\\nRad två\r\n");
  });
  it("is one complete calendar with CRLF line endings", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("UID:00000000-0000-4000-8000-0000000000aa@hearmeout.test\r\n");
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
  });
  it("folds long lines at 75 bytes without splitting letters", () => {
    const folded = icsFold(`DESCRIPTION:${"å".repeat(100)}`);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(lines.map((l, i) => (i === 0 ? l : l.slice(1))).join("")).toBe(`DESCRIPTION:${"å".repeat(100)}`);
  });
  it("leaves out an empty place and description", () => {
    const plain = buildIcs({ ...event, place: null, description: null }, { host: "h", productName: "P", now: new Date(), url: null });
    expect(plain).not.toContain("LOCATION");
    expect(plain).not.toContain("DESCRIPTION");
    expect(plain).not.toContain("URL");
  });
  it("makes a safe file name", () => {
    expect(icsFileName("Bowling på Brommaplan!")).toBe("bowling-pa-brommaplan.ics");
    expect(icsFileName("!!!")).toBe("event.ics");
  });
});

describe("answer links", () => {
  const token = "00000000-0000-4000-8000-0000000000bb";
  const secret = "a-test-secret-that-is-long-enough";

  it("only accepts the signature for the same token, answer and secret", () => {
    const yes = signInvite(token, "yes", secret);
    expect(yes).toHaveLength(eventConfig.signatureLength);
    expect(verifyInvite(token, "yes", yes, secret)).toBe(true);
    expect(verifyInvite(token, "no", yes, secret)).toBe(false);
    expect(verifyInvite("00000000-0000-4000-8000-0000000000cc", "yes", yes, secret)).toBe(false);
    expect(verifyInvite(token, "yes", yes, `${secret}x`)).toBe(false);
    expect(verifyInvite(token, "yes", "short", secret)).toBe(false);
  });
  it("builds the link with token, answer, signature and language", () => {
    const url = new URL(inviteAnswerUrl("https://hearmeout.test", token, "no", secret, "en"));
    expect(url.pathname).toBe("/mejl/svar");
    expect(url.searchParams.get("t")).toBe(token);
    expect(url.searchParams.get("a")).toBe("no");
    expect(url.searchParams.get("l")).toBe("en");
    expect(verifyInvite(token, "no", url.searchParams.get("s")!, secret)).toBe(true);
  });
  it("knows the two answers", () => {
    expect(isRsvpAnswer("yes")).toBe(true);
    expect(isRsvpAnswer("no")).toBe(true);
    expect(isRsvpAnswer("maybe")).toBe(false);
  });
});
