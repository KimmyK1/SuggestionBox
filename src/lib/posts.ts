/*
 * Questions, polls and info posts (brief 5.10, 5.15 point 4, plan section O): shapes shared by the youth app,
 * the moderator area and the server, plus small pure helpers. Safe to import from client and server code.
 */

import { cycle, posts as postLimits, type SourceKey } from "@/config/app";
import type { Question, Text } from "@/lib/youth";

export type PostKind = "council_question" | "poll" | "info";
/** "multi" is the multiple-choice poll (flervalsfråga, phase 14): one or more options. */
export type AnswerType = "choice" | "multi" | "scale" | "text";
export const postKinds: readonly PostKind[] = ["council_question", "poll", "info"];
export const answerTypes: readonly AnswerType[] = ["choice", "multi", "scale", "text"];

/** Answer types that have a list of options (choice and multiple choice). */
export function hasOptions(answerType: AnswerType | null | undefined): answerType is "choice" | "multi" {
  return answerType === "choice" || answerType === "multi";
}

/** Answer types with counts that young people may see (never text). */
export function hasCounts(answerType: AnswerType | null | undefined): answerType is "choice" | "multi" | "scale" {
  return hasOptions(answerType) || answerType === "scale";
}

/** Utkast, Schemalagd, Öppen, Stängd (plan O1-5). */
export type PostPhase = "draft" | "scheduled" | "open" | "closed";

/** Where a post stands at a moment. "Closed" also covers a published post whose deadline passed. */
export function postPhase(
  post: { status: string; opensAt: string | null; closesAt: string | null },
  now: Date,
): PostPhase {
  if (post.status === "draft") return "draft";
  if (post.status === "closed") return "closed";
  if (post.closesAt && new Date(post.closesAt) <= now) return "closed";
  if (post.opensAt && new Date(post.opensAt) > now) return "scheduled";
  return "open";
}

/* ---------------------------------------------------------------------------
 * Stockholm local time. Moderators type dates as Stockholm date and time; they are stored in UTC.
 * ------------------------------------------------------------------------- */

const localFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: cycle.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function localParts(ms: number) {
  const p = Object.fromEntries(localFormat.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute) };
}

/** "2026-12-24" and "18:30" (Stockholm) as an ISO time, or null when the input is not a real date and time. */
export function stockholmLocalToIso(date: string, time: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!dm || !tm) return null;
  const [y, m, d, h, mi] = [Number(dm[1]), Number(dm[2]), Number(dm[3]), Number(tm[1]), Number(tm[2])];
  if (m < 1 || m > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const wanted = Date.UTC(y, m - 1, d, h, mi);
  if (new Date(wanted).getUTCDate() !== d) return null; // 31 February and the like
  // The offset is found from a first guess, then checked once more (it differs on the summer time days).
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = localParts(guess);
    guess += wanted - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  return new Date(guess).toISOString();
}

/** An ISO time as Stockholm "YYYY-MM-DD" and "HH:MM", for the date and time fields. */
export function isoToStockholmLocal(iso: string): { date: string; time: string } {
  const p = localParts(new Date(iso).getTime());
  const two = (n: number) => String(n).padStart(2, "0");
  return { date: `${p.y}-${two(p.m)}-${two(p.d)}`, time: `${two(p.h)}:${two(p.mi)}` };
}

/** Default deadline for a new post: the end of the day, posts.defaultOpenDays from now. */
export function defaultDeadline(now: Date): { date: string; time: string } {
  const { date } = isoToStockholmLocal(new Date(now.getTime() + postLimits.defaultOpenDays * 86_400_000).toISOString());
  return { date, time: "23:59" };
}

/* ---------------------------------------------------------------------------
 * Youth: answers and lists
 * ------------------------------------------------------------------------- */

/** The person's own answer. Text answers are never sent back, only that one was given. */
export type MyAnswer =
  | { kind: "choice" | "scale"; value: number }
  | { kind: "multi"; values: number[] }
  | { kind: "text" };

/** Whether the person's own answer picked this option (choice or multiple choice) or value (scale). */
export function answerPicked(answer: MyAnswer | null, value: number): boolean {
  if (!answer) return false;
  if (answer.kind === "multi") return answer.values.includes(value);
  return answer.kind !== "text" && answer.value === value;
}

/** What answering returns: counts per option (choice, multi) or value 1 to 5 (scale), null for text polls. */
export type AnswerInput = { postId: string; choice?: number; choices?: number[]; scale?: number; text?: string };
export type AnswerError = "invalid" | "closed" | "empty" | "signedOut" | "notAllowed" | "tooMany" | "notConfigured" | "generic";
export type AnswerResult = ({ ok: true; myAnswer: MyAnswer } & ShownResults) | { ok: false; error: AnswerError };

/** Answers given in this visit, kept until the loaded data has them. */
export type LocalAnswers = Readonly<Record<string, { myAnswer: MyAnswer } & ShownResults>>;

/** The question as the person sees it now: with an answer given in this visit, if any. */
export function withLocalAnswer(q: Question, local: LocalAnswers): Question {
  const mine = local[q.id];
  if (!mine || q.myAnswer) return q;
  return { ...q, myAnswer: mine.myAnswer, results: mine.results, fewAnswers: mine.fewAnswers, respondents: mine.respondents };
}

/**
 * What young people may see of the counts (plan O4-1): nothing until posts.resultsMinAnswers people have
 * answered, so nobody can work out how a single person answered. Moderators always see the counts.
 * Null counts (not allowed to see them, or a text poll) stay null without the "too few" note.
 * respondents is the number of people who answered. For single choice and scale it is the sum of the counts; a
 * multiple-choice poll must pass it, since one person can pick several options (phase 14). The minimum is
 * always about people, never about picked options.
 */
export type ShownResults = { results: number[] | null; fewAnswers: boolean; respondents?: number | null };
export function shownResults(
  counts: readonly number[] | null,
  min: number = postLimits.resultsMinAnswers,
  respondents?: number | null,
): ShownResults {
  if (!counts) return { results: null, fewAnswers: false, respondents: null };
  const people = respondents ?? counts.reduce((a, b) => a + b, 0);
  return people >= min ? { results: [...counts], fewAnswers: false, respondents: people } : { results: null, fewAnswers: true, respondents: null };
}

/**
 * The share shown next to each bar. Single choice and scale: shares of all answers, adding up to 100.
 * Multiple choice: the share of the people who answered that picked the option, so they can add up to more
 * than 100 (phase 14).
 */
export function resultShares(answerType: AnswerType | null, counts: readonly number[], respondents?: number | null): number[] {
  if (answerType !== "multi") return percentages(counts);
  const people = respondents ?? 0;
  if (people <= 0) return counts.map(() => 0);
  return counts.map((c) => Math.round((Math.min(c, people) / people) * 100));
}

/* ---------------------------------------------------------------------------
 * One language per post (plan O4-5). A post is shown in English only when every English text it uses is
 * there; otherwise the whole post is shown in Swedish, never a mix. The app's own texts follow the
 * chosen language as before.
 * ------------------------------------------------------------------------- */

type PostTexts = {
  title: Text;
  body?: Text | null;
  answerType?: AnswerType | null;
  options?: readonly Text[];
  scaleLow?: Text | null;
  scaleHigh?: Text | null;
  whatNext?: Text | null;
};

/** The texts a post shows: options only on choice and multiple-choice polls, end labels only on scale polls. */
function usedTexts(p: PostTexts): Text[] {
  const used: (Text | null | undefined)[] = [p.title, p.body, p.whatNext];
  if (hasOptions(p.answerType)) used.push(...(p.options ?? []));
  if (p.answerType === "scale") used.push(p.scaleLow, p.scaleHigh);
  return used.filter((x): x is Text => Boolean(x && x.sv));
}

/** Whether every text the post uses has an English version. */
export function englishComplete(p: PostTexts): boolean {
  return usedTexts(p).every((x) => Boolean(x.en && x.en.trim()));
}

/** The post with its English texts dropped when any is missing, so it shows wholly in Swedish. */
export function oneLanguage<T extends PostTexts>(p: T): T {
  if (englishComplete(p)) return p;
  const sv = <X extends Text | null | undefined>(x: X): X => (x ? ({ sv: x.sv, en: null } as X) : x);
  return {
    ...p,
    title: sv(p.title),
    ...("body" in p ? { body: sv(p.body) } : {}),
    ...("options" in p && p.options ? { options: p.options.map((o) => sv(o)) } : {}),
    ...("scaleLow" in p ? { scaleLow: sv(p.scaleLow) } : {}),
    ...("scaleHigh" in p ? { scaleHigh: sv(p.scaleHigh) } : {}),
    ...("whatNext" in p ? { whatNext: sv(p.whatNext) } : {}),
  };
}

/** The same check on the moderator form: true when a text that will be shown has no English version. */
export function formEnglishMissing(f: PostForm): boolean {
  const has = (s: string) => s.trim().length > 0;
  const pairs: [string, string][] = [[f.title, f.titleEn]];
  if (f.kind === "info") pairs.push([f.body, f.bodyEn]);
  else pairs.push([f.whatNext, f.whatNextEn]);
  if (f.kind === "poll" && hasOptions(f.answerType)) pairs.push(...f.options.map((o): [string, string] => [o.sv, o.en]));
  if (f.kind === "poll" && f.answerType === "scale") pairs.push([f.scaleLow, f.scaleLowEn], [f.scaleHigh, f.scaleHighEn]);
  return pairs.some(([sv, en]) => has(sv) && !has(en));
}

/** Öppna: open and not answered. Besvarade: answered or closed (as in the design). */
export function splitQuestions(polls: readonly Question[]): { open: Question[]; done: Question[] } {
  const open = polls.filter((q) => !q.closed && !q.myAnswer);
  const done = polls.filter((q) => q.closed || q.myAnswer);
  return { open, done };
}

/** Frågor badge (brief 5.10): open polls not answered (signed out, all open polls). 0 shows no badge. */
export function questionBadge(polls: readonly Question[]): number {
  return splitQuestions(polls).open.length;
}

/** Counts as shares of the total, rounded so they add up to 100 (largest remainder). */
export function percentages(counts: readonly number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return counts.map(() => 0);
  const raw = counts.map((c) => (c / total) * 100);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rest: r - Math.floor(r) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return floors;
}

/* ---------------------------------------------------------------------------
 * Moderator area
 * ------------------------------------------------------------------------- */

/** A row in the Frågor och inlägg list. */
export type ModPost = {
  id: string;
  kind: PostKind;
  source: SourceKey;
  title: string;
  answerType: AnswerType | null;
  status: string;
  phase: PostPhase;
  opensAt: string | null;
  closesAt: string | null;
  answers: number;
  /** Ideas posted as answers to a council question. */
  linkedIdeas: number;
  isSeed: boolean;
};

export type PostListTab = "active" | "drafts" | "closed";
export const postListTabs: readonly { key: PostListTab; slug: string }[] = [
  { key: "active", slug: "aktiva" },
  { key: "drafts", slug: "utkast" },
  { key: "closed", slug: "stangda" },
];
export function postTabFromSlug(slug: string | undefined): PostListTab {
  return postListTabs.find((t) => t.slug === slug)?.key ?? "active";
}
export function postTabOf(phase: PostPhase): PostListTab {
  return phase === "draft" ? "drafts" : phase === "closed" ? "closed" : "active";
}

/** The form's values, as typed (dates as Stockholm date and time). */
export type PostForm = {
  kind: PostKind;
  source: SourceKey;
  title: string;
  titleEn: string;
  body: string;
  bodyEn: string;
  answerType: AnswerType;
  options: { sv: string; en: string }[];
  scaleLow: string;
  scaleLowEn: string;
  scaleHigh: string;
  scaleHighEn: string;
  whatNext: string;
  whatNextEn: string;
  /** Empty: the default per answer type. */
  estSeconds: string;
  /** Empty: opens when published. */
  opensDate: string;
  opensTime: string;
  closesDate: string;
  closesTime: string;
};

/** A post opened in the form, with what may still change (plan O1-10 to O1-12). */
export type EditablePost = {
  id: string | null;
  form: PostForm;
  phase: PostPhase;
  answers: number;
  linkedIdeas: number;
  locks: { kind: boolean; options: boolean; opens: boolean; closes: boolean };
};

/** Which fields are locked for a post in this phase with this many answers. */
export function postLocks(phase: PostPhase, answers: number): EditablePost["locks"] {
  return {
    kind: phase !== "draft",
    options: phase !== "draft" && answers > 0,
    opens: phase === "open" || phase === "closed",
    closes: phase === "closed",
  };
}

/** Whether Ta bort is offered (plan O1-13): drafts, and posts nobody answered and no idea links to. */
export function canDeletePost(phase: PostPhase, answers: number, linkedIdeas: number): boolean {
  return phase === "draft" || (answers === 0 && linkedIdeas === 0);
}

export type PostSaveError =
  | "session"
  | "invalid"
  | "dates"
  | "gone"
  | "locked"
  | "inUse"
  | "generic";
export type PostSaveResult = { ok: true; id: string } | { ok: false; error: PostSaveError; field?: string };
export type PostActionResult = { ok: true; draft?: boolean } | { ok: false; error: PostSaveError };

/** Results page: counts per option or scale value, text answers page by page. */
export type PostResults = {
  post: ModPost & { options: Text[]; scaleLow: string | null; scaleHigh: string | null };
  counts: number[] | null;
  /** People who answered (for multiple-choice shares; the same as the sum of counts otherwise). */
  respondents: number;
  texts: TextAnswer[];
  /** Text answers not hidden (the heading count). */
  visibleTexts: number;
  page: number;
  hasMore: boolean;
};

/** A text answer on the results page. Hidden ones stay listed for staff, with the reason (plan O4-3). */
export type TextAnswer = {
  id: string;
  text: string;
  rule: string | null;
  createdAt: string;
  hidden: { reason: string; note: string | null; at: string } | null;
};

/** Text for a list or results bar label: options, or the scale value with its end labels. */
export function resultLabels(
  answerType: AnswerType | null,
  options: readonly string[],
  scaleLow: string | null,
  scaleHigh: string | null,
): string[] {
  if (hasOptions(answerType)) return [...options];
  if (answerType === "scale") {
    return [1, 2, 3, 4, 5].map((n) =>
      n === 1 && scaleLow ? `1 · ${scaleLow}` : n === 5 && scaleHigh ? `5 · ${scaleHigh}` : String(n),
    );
  }
  return [];
}

/** Counts from rows of (value, answers): option index from 0 (choice, multi), or scale value 1 to 5. */
export function countsFrom(
  answerType: AnswerType | null,
  optionCount: number,
  rows: readonly { value: number; answers: number }[],
): number[] | null {
  if (!hasCounts(answerType)) return null;
  const size = answerType === "scale" ? 5 : optionCount;
  const offset = answerType === "scale" ? 1 : 0;
  const counts = Array.from({ length: size }, () => 0);
  for (const r of rows) {
    const k = r.value - offset;
    if (k >= 0 && k < size) counts[k] += r.answers;
  }
  return counts;
}
