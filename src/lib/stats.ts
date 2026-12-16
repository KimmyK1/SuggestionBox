/*
 * Statistik (brief 4, 5.15 point 6, plan section R): the numbers the page shows, with every small count hidden.
 * Pure and safe to import from client and server code. The server runs buildStats on the database result before
 * the page gets anything, so the exact small numbers never reach a browser (plan R2-4).
 */

import { z } from "zod";
import { categories, statuses, stats as statsConfig, type CategoryKey, type Status } from "@/config/app";
import type { Text } from "@/lib/youth";

/** A count as shown: the number, or "few" for 1 to minCount - 1 (plan R2-1). */
export type Shown = number | "few";

export const statsPeriods = ["veckor", "manader"] as const;
export type StatsPeriod = (typeof statsPeriods)[number];

/** The period from the URL; anything unknown is the 12 week view. */
export function parsePeriod(value: unknown): StatsPeriod {
  return value === "manader" ? "manader" : "veckor";
}

/** What the database is asked for: weeks or months, and how many up to and including the current one. */
export function periodQuery(period: StatsPeriod): { unit: "week" | "month"; buckets: number } {
  return period === "manader" ? { unit: "month", buckets: statsConfig.months } : { unit: "week", buckets: statsConfig.weeks };
}

/** One count: 0 and minCount and up as they are, 1 to minCount - 1 as "few". */
export function hideSmall(n: number, min: number = statsConfig.minCount): Shown {
  return n >= 1 && n < min ? "few" : n;
}

/**
 * Counts that belong together. With withTotal (the page also shows what they add up to) a single hidden value
 * could be worked out by subtraction, so the smallest other non-zero value is hidden too (plan R2-2). A total
 * under min hides every non-zero value.
 */
export function hideSmallGroup(values: readonly number[], withTotal: boolean, min: number = statsConfig.minCount): Shown[] {
  const total = values.reduce((sum, n) => sum + n, 0);
  if (withTotal && total < min) return values.map((n) => (n === 0 ? 0 : "few"));
  const shown: Shown[] = values.map((n) => hideSmall(n, min));
  if (!withTotal) return shown;
  if (shown.filter((v) => v === "few").length !== 1) return shown;
  let pick = -1;
  values.forEach((n, i) => {
    if (shown[i] === "few" || n === 0) return;
    if (pick === -1 || n < values[pick]) pick = i;
  });
  if (pick !== -1) shown[pick] = "few";
  return shown;
}

/** ISO week number (weeks start on Monday) of a date given as "YYYY-MM-DD", for the week labels. */
export function isoWeek(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  // The Thursday of the same week decides the year the week belongs to.
  date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7);
}

/** The largest exact number, for the chart scale. Hidden values count as minCount so their outline fits. */
export function scaleMax(values: readonly Shown[], min: number = statsConfig.minCount): number {
  return values.reduce<number>((max, v) => Math.max(max, v === "few" ? min : v), 0);
}

/* ------------------------------------------------------------------------------------------------------------ */
/* The database result (mod_stats) and what the page gets                                                       */
/* ------------------------------------------------------------------------------------------------------------ */

const count = z.coerce.number().int().min(0);
const optionText = z.union([z.string(), z.object({ sv: z.string(), en: z.string().nullish() })]);

const rawSchema = z.object({
  unit: z.enum(["week", "month"]),
  from: z.string(),
  to: z.string(),
  buckets: z.array(z.object({ start: z.string(), ideas: count, votes: count, answers: count })),
  weeks: z.array(z.object({ start: z.string(), voters: count })),
  totals: z.object({ ideas: count, votes: count, voters: count, answers: count, answerers: count, done: count, events: count }),
  categories: z.array(z.object({ key: z.string(), count })),
  statuses: z.array(z.object({ key: z.string(), count })),
  top: z.array(
    z.object({ id: z.string(), short_id: z.string(), title: z.string(), category: z.string(), status: z.string(), votes: count }),
  ),
  polls: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      title_en: z.string().nullish(),
      answer_type: z.enum(["choice", "multi", "scale", "text"]),
      options: z.array(optionText).nullish(),
      scale_low: z.string().nullish(),
      scale_high: z.string().nullish(),
      scale_low_en: z.string().nullish(),
      scale_high_en: z.string().nullish(),
      status: z.string(),
      opens_at: z.string().nullish(),
      closes_at: z.string().nullish(),
      answers: count,
      counts: z.array(z.object({ value: z.coerce.number().int(), count })),
    }),
  ),
  events: z.array(z.object({ id: z.string(), title: z.string(), title_en: z.string().nullish(), starts_at: z.string(), yes: count, no: count })),
});

export type RawStats = z.input<typeof rawSchema>;

export type SeriesPoint = { start: string; value: Shown; current: boolean };

export type StatsPoll = {
  id: string;
  title: Text;
  answerType: "choice" | "multi" | "scale" | "text";
  closed: boolean;
  opensAt: string | null;
  closesAt: string | null;
  answers: Shown;
  /** Answers per option or scale value (multiple choice: people who picked the option). Null for text polls and polls with fewer than minCount answers (plan R2-3). */
  options: { label: Text; value: Shown }[] | null;
};

export type StatsData = {
  period: StatsPeriod;
  unit: "week" | "month";
  from: string;
  to: string;
  totals: { ideas: Shown; votes: Shown; voters: Shown; answers: Shown; done: Shown; events: Shown };
  ideas: SeriesPoint[];
  votes: SeriesPoint[];
  voters: SeriesPoint[];
  categories: { key: CategoryKey; value: Shown }[];
  statuses: { key: Status; value: Shown }[];
  top: { id: string; shortId: string; title: string; category: string; status: string; votes: Shown }[];
  polls: StatsPoll[];
  events: { id: string; title: Text; startsAt: string; yes: Shown; no: Shown }[];
};

function toText(o: z.infer<typeof optionText>): Text {
  return typeof o === "string" ? { sv: o, en: null } : { sv: o.sv, en: o.en || null };
}

/** A series of weeks or months: the last one is the current one, counted so far (plan R2-5). */
function series(points: { start: string; n: number }[], withTotal: boolean): SeriesPoint[] {
  const shown = hideSmallGroup(
    points.map((p) => p.n),
    withTotal,
  );
  return points.map((p, i) => ({ start: p.start, value: shown[i], current: i === points.length - 1 }));
}

function poll(p: z.infer<typeof rawSchema>["polls"][number], now: Date): StatsPoll {
  const base = {
    id: p.id,
    title: { sv: p.title, en: p.title_en || null },
    answerType: p.answer_type,
    closed: p.status === "closed" || (p.closes_at ? new Date(p.closes_at).getTime() <= now.getTime() : false),
    opensAt: p.opens_at ?? null,
    closesAt: p.closes_at ?? null,
    answers: hideSmall(p.answers),
  };
  if (p.answer_type === "text" || p.answers < statsConfig.minCount) return { ...base, options: null };
  const byValue = new Map(p.counts.map((c) => [c.value, c.count]));
  let labels: { value: number; label: Text }[];
  if (p.answer_type === "choice" || p.answer_type === "multi") {
    labels = (p.options ?? []).map((o, i) => ({ value: i, label: toText(o) }));
  } else {
    const end = (n: number, sv?: string | null, en?: string | null): Text =>
      sv ? { sv: `${n} · ${sv}`, en: `${n} · ${en || sv}` } : { sv: String(n), en: null };
    labels = [1, 2, 3, 4, 5].map((n) => ({
      value: n,
      label: n === 1 ? end(1, p.scale_low, p.scale_low_en) : n === 5 ? end(5, p.scale_high, p.scale_high_en) : end(n),
    }));
  }
  const values = labels.map((l) => byValue.get(l.value) ?? 0);
  const shown = hideSmallGroup(values, true);
  return { ...base, options: labels.map((l, i) => ({ label: l.label, value: shown[i] })) };
}

/** The database result made safe to show: every small count hidden, in the order the page uses. */
export function buildStats(raw: unknown, period: StatsPeriod, now: Date = new Date()): StatsData {
  const r = rawSchema.parse(raw);
  const categoryCounts = new Map(r.categories.map((c) => [c.key, c.count]));
  const statusCounts = new Map(r.statuses.map((s) => [s.key, s.count]));
  const categoryValues = hideSmallGroup(
    categories.map((c) => categoryCounts.get(c.key) ?? 0),
    true,
  );
  const statusValues = hideSmallGroup(
    statuses.map((s) => statusCounts.get(s) ?? 0),
    false,
  );
  return {
    period,
    unit: r.unit,
    from: r.from,
    to: r.to,
    totals: {
      ideas: hideSmall(r.totals.ideas),
      votes: hideSmall(r.totals.votes),
      voters: hideSmall(r.totals.voters),
      answers: hideSmall(r.totals.answers),
      done: hideSmall(r.totals.done),
      events: hideSmall(r.totals.events),
    },
    ideas: series(
      r.buckets.map((b) => ({ start: b.start, n: b.ideas })),
      true,
    ),
    votes: series(
      r.buckets.map((b) => ({ start: b.start, n: b.votes })),
      true,
    ),
    // Different people per week do not add up to a total, so each week stands on its own.
    voters: series(
      r.weeks.map((w) => ({ start: w.start, n: w.voters })),
      false,
    ),
    categories: categories.map((c, i) => ({ key: c.key, value: categoryValues[i] })),
    statuses: statuses.map((s, i) => ({ key: s, value: statusValues[i] })),
    top: r.top.map((t) => ({ id: t.id, shortId: t.short_id, title: t.title, category: t.category, status: t.status, votes: hideSmall(t.votes) })),
    polls: r.polls.map((p) => poll(p, now)),
    events: r.events.map((e) => ({
      id: e.id,
      title: { sv: e.title, en: e.title_en || null },
      startsAt: e.starts_at,
      yes: hideSmall(e.yes),
      no: hideSmall(e.no),
    })),
  };
}
