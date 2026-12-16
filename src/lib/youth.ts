/*
 * Shapes of the youth data that the server sends to the browser, plus small pure helpers.
 * Safe to import from client and server code (no database access here).
 */

import { categories, cycle, places, sources, type CategoryKey, type Locale, type SourceKey, type Status } from "@/config/app";
import type { MyAnswer } from "@/lib/posts";
import type { RsvpAnswer } from "@/lib/events";

/** User or moderator text with an optional English version. Swedish is shown when English is missing. */
export type Text = { sv: string; en: string | null };

export function pick(text: Text, locale: Locale): string;
export function pick(text: Text | null, locale: Locale): string | null;
export function pick(text: Text | null, locale: Locale): string | null {
  if (!text) return null;
  return locale === "en" && text.en ? text.en : text.sv;
}

export type IdeaItem = {
  id: string;
  shortId: string;
  title: string;
  description: string | null;
  category: CategoryKey;
  place: string | null;
  status: Status;
  statusReason: Text | null;
  councilReply: Text | null;
  /** Who handles the idea (phase 15): a department key, empty means Ungdomsrådet. */
  handledBy: string | null;
  outcome: Text | null;
  statusChangedAt: string | null;
  postedAt: string;
  /** All votes, distinct voters across merged ideas (detail view). */
  totalVotes: number;
  /** Ranking in the current cycle, only for ideas that compete in it. */
  cycle: { counted: number; rank: number; eligible: boolean } | null;
  isSeed: boolean;
};

export type Question = {
  id: string;
  kind: "council_question" | "poll";
  source: SourceKey;
  title: Text;
  answerType: "choice" | "multi" | "scale" | "text" | null;
  options: Text[];
  scaleLow: Text | null;
  scaleHigh: Text | null;
  whatNext: Text | null;
  estSeconds: number;
  /** Calendar days (Stockholm) until it closes. 0 means it closes today. Null when it has no deadline. */
  daysLeft: number | null;
  closed: boolean;
  /**
   * Answer counts per option (choice) or per value 1 to 5 (scale).
   * Only sent when the viewer may see results: the poll is closed, or the viewer answered it.
   */
  results: number[] | null;
  /** The person may see the results but too few have answered yet (plan O4-1). */
  fewAnswers: boolean;
  /** How many people answered, sent with the results (multiple-choice shares are of people, phase 14). */
  respondents?: number | null;
  /** The signed-in person's own answer (null signed out or not answered). */
  myAnswer: MyAnswer | null;
  isSeed: boolean;
};

/** Info post (brief 5.10, Q28): pinned at the top of Frågor until it expires. No answer. */
export type InfoPost = {
  id: string;
  source: SourceKey;
  title: Text;
  body: Text | null;
  publishedAt: string;
  isSeed: boolean;
};

export type EventItem = {
  id: string;
  title: Text;
  description: Text | null;
  place: string | null;
  startsAt: string;
  ideaShortId: string | null;
  /** The signed-in person's answer (null signed out or not answered). */
  myAnswer: RsvpAnswer | null;
  isSeed: boolean;
};

export type CycleInfo = {
  daysLeft: number;
  topN: number;
  minVotes: number;
  /** Counted votes of the leading idea (progress bars are relative to it). */
  leaderVotes: number;
  /** Counted votes of the last idea inside the top N, when the top N is full. */
  cutoffVotes: number | null;
};

export type YouthData = {
  cycle: CycleInfo;
  councilQuestion: Question | null;
  /** Ideas competing in the current cycle, in rank order (eligible first). */
  competing: IdeaItem[];
  /** Ideas the signed-in person has voted for (empty when signed out). */
  votedIds: string[];
  polls: Question[];
  /** Info posts that have not expired, newest first. */
  info: InfoPost[];
  events: EventItem[];
  madeIt: IdeaItem[];
  notNow: IdeaItem[];
};

/* ---------------------------------------------------------------------------
 * Dates. Everything is shown in Stockholm time, the same on server and browser.
 * ------------------------------------------------------------------------- */

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: cycle.timeZone,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const weekdayIndex: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export type DateParts = { year: number; month: number; day: number; weekday: number; hour: string; minute: string };

/** Date parts in Stockholm time. month is 0 to 11, weekday 0 (Monday) to 6 (Sunday). */
export function stockholmParts(iso: string | Date): DateParts {
  const parts = Object.fromEntries(
    partsFormat.formatToParts(typeof iso === "string" ? new Date(iso) : iso).map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month) - 1,
    day: Number(parts.day),
    weekday: weekdayIndex[parts.weekday] ?? 0,
    hour: parts.hour,
    minute: parts.minute,
  };
}

/**
 * Days until the current cycle closes, for the amber pill. A cycle is a calendar month in Stockholm and closes
 * when the next month starts there (midnight on the 1st), so on the last day of a month this is 1.
 */
export function cycleDaysLeft(now: Date): number {
  const p = stockholmParts(now);
  const today = Date.UTC(p.year, p.month, p.day);
  const nextMonth = Date.UTC(p.year, p.month + 1, 1);
  return Math.round((nextMonth - today) / 86_400_000);
}

/** Whole calendar days in Stockholm from one moment to another (0 when it is the same day). */
export function calendarDaysBetween(from: string | Date, to: string | Date): number {
  const a = stockholmParts(from);
  const b = stockholmParts(to);
  return Math.round((Date.UTC(b.year, b.month, b.day) - Date.UTC(a.year, a.month, a.day)) / 86_400_000);
}

/** "12 nov" / "12 Nov". */
export function shortDate(iso: string, months: readonly string[]): string {
  const p = stockholmParts(iso);
  return `${p.day} ${months[p.month]}`;
}

/** "Okt 2026" / "Oct 2026": month and year with a capital first letter. */
export function monthYear(iso: string, months: readonly string[]): string {
  const p = stockholmParts(iso);
  const m = months[p.month];
  return `${m.charAt(0).toUpperCase()}${m.slice(1)} ${p.year}`;
}

/* ---------------------------------------------------------------------------
 * Cycle helpers
 * ------------------------------------------------------------------------- */

/** True when the idea is inside the top N of the current cycle. */
export function inTop(idea: IdeaItem, info: CycleInfo): boolean {
  return Boolean(idea.cycle && idea.cycle.eligible && idea.cycle.rank <= info.topN);
}

/** Votes still needed to reach the top N (at least the vote minimum, and one more than the last place). */
export function votesNeeded(idea: IdeaItem, info: CycleInfo): number {
  const counted = idea.cycle?.counted ?? 0;
  const toMinimum = info.minVotes - counted;
  const toCutoff = info.cutoffVotes === null ? 0 : info.cutoffVotes - counted + 1;
  return Math.max(1, toMinimum, toCutoff);
}

/* ---------------------------------------------------------------------------
 * Config lookups
 * ------------------------------------------------------------------------- */

export function categoryOf(key: CategoryKey) {
  return categories.find((c) => c.key === key) ?? categories[categories.length - 1];
}

export function sourceOf(key: SourceKey) {
  return sources.find((s) => s.key === key) ?? sources[0];
}

/** Place name from the config list. Unknown keys show nothing. */
export function placeName(key: string | null, locale: Locale): string | null {
  if (!key) return null;
  const place = places.find((p) => p.key === key);
  return place ? place.name[locale] : null;
}
