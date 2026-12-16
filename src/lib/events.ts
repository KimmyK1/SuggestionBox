/*
 * Events (brief 5.11, 5.15 point 5, plan section Q): Stockholm time for the forms, the form rules shared by the
 * moderator page and the server action, and the calendar file. Pure, safe to import from client and server code.
 */

import { cycle, events as eventConfig } from "@/config/app";
import { charCount } from "./ideas";

export type RsvpAnswer = "yes" | "no";

export function isRsvpAnswer(value: unknown): value is RsvpAnswer {
  return value === "yes" || value === "no";
}

/* ---------------------------------------------------------------------------
 * Stockholm time. Forms use a date ("2026-12-20") and a time ("18:30") in Stockholm; the database stores UTC.
 * ------------------------------------------------------------------------- */

const offsetFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: cycle.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Minutes Stockholm is ahead of UTC at this moment (60 in winter, 120 in summer). */
function offsetMinutes(at: Date): number {
  const p = Object.fromEntries(offsetFormat.formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

const dateRe = /^(\d{4})-(\d{2})-(\d{2})$/;
const timeRe = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * The moment a Stockholm date and time stands for, or null when the input is not a real date and time.
 * A time that does not exist (the hour skipped when summer time starts) is refused. A time that happens
 * twice (when summer time ends) is read as the first one.
 */
export function stockholmToUtc(date: string, time: string): Date | null {
  const d = dateRe.exec(date.trim());
  const t = timeRe.exec(time.trim());
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  // Try both offsets around the wall time; keep the earliest one that reads back as the same wall time.
  const candidates = [...new Set([offsetMinutes(new Date(wall - 3 * 3_600_000)), offsetMinutes(new Date(wall + 3 * 3_600_000))])]
    .map((offset) => new Date(wall - offset * 60_000))
    .filter((at) => wall - offsetMinutes(at) * 60_000 === at.getTime())
    .sort((a, b) => a.getTime() - b.getTime());
  return candidates[0] ?? null;
}

/** A moment as a Stockholm date and time for the form fields. */
export function utcToStockholm(iso: string | Date): { date: string; time: string } {
  const at = typeof iso === "string" ? new Date(iso) : iso;
  const p = Object.fromEntries(offsetFormat.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/* ---------------------------------------------------------------------------
 * The event form (moderator page). The server action checks the same rules, and the database once more.
 * ------------------------------------------------------------------------- */

export type EventFormInput = {
  idea: string | null;
  title: string;
  titleEn: string;
  date: string;
  time: string;
  /** Optional end time on the same evening or after midnight (then it is the next day). */
  endTime: string;
  place: string;
  description: string;
  descriptionEn: string;
};

export type EventFormField = "title" | "titleEn" | "date" | "time" | "endTime" | "place" | "description" | "descriptionEn";

export type EventFormError =
  | { field: "title"; kind: "missing" | "tooLong" }
  | { field: "titleEn" | "place" | "description" | "descriptionEn"; kind: "tooLong" }
  | { field: "date" | "time"; kind: "missing" | "past" | "tooFar" }
  | { field: "endTime"; kind: "invalid" };

export type EventData = {
  idea: string | null;
  title: string;
  titleEn: string | null;
  place: string | null;
  description: string | null;
  descriptionEn: string | null;
  startsAt: string;
  endsAt: string | null;
};

const clean = (value: string) => value.replace(/\s+/g, " ").trim();
const cleanMultiline = (value: string) =>
  value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Checks the form. The first error per field is returned, in field order. */
export function parseEventForm(input: EventFormInput, now: Date): { ok: true; data: EventData } | { ok: false; errors: EventFormError[] } {
  const errors: EventFormError[] = [];
  const title = clean(input.title);
  const titleEn = clean(input.titleEn);
  const place = clean(input.place);
  const description = cleanMultiline(input.description);
  const descriptionEn = cleanMultiline(input.descriptionEn);

  if (!title) errors.push({ field: "title", kind: "missing" });
  else if (charCount(title) > eventConfig.titleMax) errors.push({ field: "title", kind: "tooLong" });
  if (charCount(titleEn) > eventConfig.titleMax) errors.push({ field: "titleEn", kind: "tooLong" });

  let start: Date | null = null;
  if (!input.date.trim()) errors.push({ field: "date", kind: "missing" });
  else if (!input.time.trim()) errors.push({ field: "time", kind: "missing" });
  else {
    start = stockholmToUtc(input.date, input.time);
    if (!start) errors.push({ field: "time", kind: "missing" });
    else if (start.getTime() <= now.getTime()) errors.push({ field: "date", kind: "past" });
    else if (start.getTime() > now.getTime() + eventConfig.maxDaysAhead * 86_400_000) errors.push({ field: "date", kind: "tooFar" });
  }

  let end: Date | null = null;
  if (input.endTime.trim() && start) {
    const sameDay = stockholmToUtc(input.date, input.endTime);
    if (!sameDay) errors.push({ field: "endTime", kind: "invalid" });
    else {
      // An end time earlier than the start means the next day (for example 22:00 to 01:00).
      end = sameDay.getTime() > start.getTime() ? sameDay : new Date(sameDay.getTime() + 86_400_000);
      const hours = (end.getTime() - start.getTime()) / 3_600_000;
      if (hours <= 0 || hours > eventConfig.maxDurationHours) errors.push({ field: "endTime", kind: "invalid" });
    }
  } else if (input.endTime.trim() && !timeRe.test(input.endTime.trim())) {
    errors.push({ field: "endTime", kind: "invalid" });
  }

  if (charCount(place) > eventConfig.placeMax) errors.push({ field: "place", kind: "tooLong" });
  if (charCount(description) > eventConfig.descriptionMax) errors.push({ field: "description", kind: "tooLong" });
  if (charCount(descriptionEn) > eventConfig.descriptionMax) errors.push({ field: "descriptionEn", kind: "tooLong" });

  if (errors.length > 0 || !start) return { ok: false, errors };
  return {
    ok: true,
    data: {
      idea: input.idea || null,
      title,
      titleEn: titleEn || null,
      place: place || null,
      description: description || null,
      descriptionEn: description && descriptionEn ? descriptionEn : null,
      startsAt: start.toISOString(),
      endsAt: end ? end.toISOString() : null,
    },
  };
}

/* ---------------------------------------------------------------------------
 * Calendar file (RFC 5545), "Lägg till i kalendern" (brief 5.11). One event, times in UTC, no personal data.
 * ------------------------------------------------------------------------- */

export type IcsEvent = {
  id: string;
  title: string;
  description: string | null;
  place: string | null;
  startsAt: string;
  endsAt: string | null;
};

/** 20261220T173000Z */
export function icsTime(at: Date): string {
  return at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escapes text values: backslash, semicolon, comma and line breaks. */
export function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n?|\n/g, "\\n");
}

/** Folds a content line to at most 75 bytes per line, without splitting a character. */
export function icsFold(line: string): string {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + size > limit) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

/** The end used in the calendar: the event's end, or the start plus events.defaultDurationMinutes. */
export function eventEnd(startsAt: string, endsAt: string | null): Date {
  return endsAt ? new Date(endsAt) : new Date(new Date(startsAt).getTime() + eventConfig.defaultDurationMinutes * 60_000);
}

/** The whole .ics file. host names the app in the event's id (UID), for example "hearmeout.example". */
export function buildIcs(event: IcsEvent, options: { host: string; productName: string; now: Date; url: string | null }): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(options.productName)}//SV`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@${options.host}`,
    `DTSTAMP:${icsTime(options.now)}`,
    `DTSTART:${icsTime(new Date(event.startsAt))}`,
    `DTEND:${icsTime(eventEnd(event.startsAt, event.endsAt))}`,
    `SUMMARY:${icsText(event.title)}`,
    ...(event.place ? [`LOCATION:${icsText(event.place)}`] : []),
    ...(event.description ? [`DESCRIPTION:${icsText(event.description)}`] : []),
    ...(options.url ? [`URL:${options.url}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

/** A safe file name for the download, for example "bowling-pa-brommaplan.ics". */
export function icsFileName(title: string): string {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return `${base || "event"}.ics`;
}

/* ---------------------------------------------------------------------------
 * Results shared by the RSVP row and the answer page.
 * ------------------------------------------------------------------------- */

export type RsvpError = "signedOut" | "closed" | "notAllowed" | "tooMany" | "notConfigured" | "generic";
export type RsvpResult = { ok: true; answer: RsvpAnswer } | { ok: false; error: RsvpError };

/** What an answer link from an invite email leads to (plan Q1-8, Q2-7). */
export type InviteState = "ok" | "used" | "expired" | "gone";
export type InviteView = {
  state: InviteState;
  title: string;
  titleEn: string | null;
  place: string | null;
  startsAt: string;
  endsAt: string | null;
  answer: RsvpAnswer | null;
} | null;
/** A checked answer link. The page may offer the other answer too, so both signatures are passed on. */
export type InviteLink = { token: string; answer: RsvpAnswer; signatures: Record<RsvpAnswer, string> };
export type InviteAnswerResult = { ok: true; answer: RsvpAnswer } | { ok: false; error: Exclude<InviteState, "ok"> | "invalid" | "error" };

/** "Lägg till i kalendern": the .ics download for one public event. */
export function calendarPath(eventId: string): string {
  return `/events/${encodeURIComponent(eventId)}/kalender`;
}
