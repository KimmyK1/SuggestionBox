import { z } from "zod";
import { limits, posts as limitsFor, sources } from "@/config/app";
import { charCount } from "@/lib/ideas";
import {
  answerTypes,
  hasOptions,
  postKinds,
  stockholmLocalToIso,
  type AnswerInput,
  type PostForm,
  type PostPhase,
} from "@/lib/posts";
import { cleanText } from "@/server/ideas/validate";

/*
 * Server-side checks of the Frågor och inlägg form and of youth answers (plan section O).
 * Pure, unit tested in validate.test.ts. The database checks the lengths and the rules again.
 */

/** Fields the form can point at when something is wrong. */
export type PostField =
  | "kind"
  | "source"
  | "title"
  | "titleEn"
  | "body"
  | "bodyEn"
  | "options"
  | "scale"
  | "whatNext"
  | "whatNextEn"
  | "estSeconds"
  | "opens"
  | "closes";

/** What mod_save_post receives (snake case, empty values left out or null). */
export type PostData = {
  kind: string;
  source: string;
  title: string;
  title_en: string | null;
  body: string | null;
  body_en: string | null;
  answer_type: string | null;
  options: { sv: string; en: string | null }[] | null;
  scale_low: string | null;
  scale_low_en: string | null;
  scale_high: string | null;
  scale_high_en: string | null;
  what_next: string | null;
  what_next_en: string | null;
  est_seconds: number | null;
  opens_at: string | null;
  closes_at: string | null;
};

export type ParsedPost = { ok: true; data: PostData } | { ok: false; error: "invalid" | "dates"; field: PostField };

const sourceKeys = sources.map((s) => s.key) as readonly string[];

/** Single-line text, empty becomes null. */
function line(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4000) return null;
  return cleanText(value, false) || null;
}

/** Text that keeps its line breaks, empty becomes null. */
function block(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 8000) return null;
  return cleanText(value, true) || null;
}

function tooLong(value: string | null, max: number): boolean {
  return value !== null && charCount(value) > max;
}

/**
 * Checks and cleans the form. phase is where the post stands now (a new post is a draft): dates that may no
 * longer change are not checked here, the database keeps them as they are (plan O1-12).
 */
export function parsePostForm(input: unknown, phase: PostPhase, now: Date): ParsedPost {
  const bad = (field: PostField, error: "invalid" | "dates" = "invalid"): ParsedPost => ({ ok: false, error, field });
  if (!input || typeof input !== "object") return bad("kind");
  const f = input as Partial<Record<keyof PostForm, unknown>>;

  const kind = postKinds.find((k) => k === f.kind);
  if (!kind) return bad("kind");
  if (typeof f.source !== "string" || !sourceKeys.includes(f.source)) return bad("source");

  const title = line(f.title);
  if (!title || charCount(title) < limitsFor.titleMin || charCount(title) > limitsFor.titleMax) return bad("title");
  const titleEn = line(f.titleEn);
  if (tooLong(titleEn, limitsFor.titleMax)) return bad("titleEn");

  const isPoll = kind === "poll";
  const isInfo = kind === "info";
  const answerType = isPoll ? answerTypes.find((t) => t === f.answerType) : undefined;
  if (isPoll && !answerType) return bad("kind");

  // Info text only on info posts; "Vad händer sen?" and "ca N sek" only on questions.
  const body = isInfo ? block(f.body) : null;
  const bodyEn = isInfo ? block(f.bodyEn) : null;
  if (tooLong(body, limitsFor.bodyMax)) return bad("body");
  if (tooLong(bodyEn, limitsFor.bodyMax)) return bad("bodyEn");
  const whatNext = isInfo ? null : block(f.whatNext);
  const whatNextEn = isInfo ? null : block(f.whatNextEn);
  if (tooLong(whatNext, limitsFor.whatNextMax)) return bad("whatNext");
  if (tooLong(whatNextEn, limitsFor.whatNextMax)) return bad("whatNextEn");

  let options: PostData["options"] = null;
  if (hasOptions(answerType)) {
    if (!Array.isArray(f.options) || f.options.length > 20) return bad("options");
    const rows = f.options.map((o) => {
      const row = (o ?? {}) as { sv?: unknown; en?: unknown };
      return { sv: line(row.sv), en: line(row.en) };
    });
    // Empty rows are left out; an English text without a Swedish one is a mistake.
    const kept = rows.filter((r) => r.sv || r.en);
    if (kept.some((r) => !r.sv || tooLong(r.sv, limitsFor.optionMax) || tooLong(r.en, limitsFor.optionMax))) return bad("options");
    if (kept.length < limitsFor.optionsMin || kept.length > limitsFor.optionsMax) return bad("options");
    const unique = new Set(kept.map((r) => (r.sv as string).toLocaleLowerCase("sv")));
    if (unique.size !== kept.length) return bad("options");
    options = kept.map((r) => ({ sv: r.sv as string, en: r.en }));
  }

  const scale = answerType === "scale";
  const scaleLow = scale ? line(f.scaleLow) : null;
  const scaleLowEn = scale ? line(f.scaleLowEn) : null;
  const scaleHigh = scale ? line(f.scaleHigh) : null;
  const scaleHighEn = scale ? line(f.scaleHighEn) : null;
  if ([scaleLow, scaleLowEn, scaleHigh, scaleHighEn].some((v) => tooLong(v, limitsFor.scaleLabelMax))) return bad("scale");

  let estSeconds: number | null = null;
  const est = typeof f.estSeconds === "string" ? f.estSeconds.trim() : "";
  if (!isInfo && est) {
    if (!/^\d{1,4}$/.test(est)) return bad("estSeconds");
    estSeconds = Number(est);
    if (estSeconds < 1 || estSeconds > limitsFor.estSecondsMax) return bad("estSeconds");
  }

  // Dates, typed as Stockholm date and time.
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const [od, ot, cd, ct] = [str(f.opensDate), str(f.opensTime), str(f.closesDate), str(f.closesTime)];
  let opensAt: string | null = null;
  if (od || ot) {
    if (!od || !ot) return bad("opens", "dates");
    opensAt = stockholmLocalToIso(od, ot);
    if (!opensAt) return bad("opens", "dates");
  }
  if (!cd || !ct) return bad("closes", "dates");
  const closesAt = stockholmLocalToIso(cd, ct);
  if (!closesAt) return bad("closes", "dates");

  if (phase !== "closed") {
    // An opened post keeps its opening time; only the deadline is checked against it.
    const from = Math.max(now.getTime(), opensAt && phase !== "open" ? new Date(opensAt).getTime() : 0);
    const close = new Date(closesAt).getTime();
    if (close <= from) return bad("closes", "dates");
    const start = opensAt && phase !== "open" ? new Date(opensAt).getTime() : now.getTime();
    if (close - start > limitsFor.maxOpenDays * 86_400_000) return bad("closes", "dates");
  }

  return {
    ok: true,
    data: {
      kind,
      source: f.source,
      title,
      title_en: titleEn,
      body,
      body_en: bodyEn,
      answer_type: answerType ?? null,
      options,
      scale_low: scaleLow,
      scale_low_en: scaleLowEn,
      scale_high: scaleHigh,
      scale_high_en: scaleHighEn,
      what_next: whatNext,
      what_next_en: whatNextEn,
      est_seconds: estSeconds,
      opens_at: opensAt,
      closes_at: closesAt,
    },
  };
}

const answerSchema = z.object({
  postId: z.uuid(),
  choice: z.number().int().min(0).max(19).optional(),
  choices: z.array(z.number().int().min(0).max(19)).max(20).optional(),
  scale: z.number().int().min(1).max(5).optional(),
  text: z.string().max(4000).optional(),
});

export type ParsedAnswer =
  | { ok: true; postId: string; choice: number | null; choices: number[] | null; scale: number | null; text: string | null }
  | { ok: false; error: "invalid" | "empty" };

/**
 * Exactly one of choice, choices, scale or text. Text is cleaned like idea text and is 1 to 300 characters.
 * choices (multiple choice, phase 14) needs at least one option; they are sorted and each kept once.
 */
export function parseAnswer(input: AnswerInput | unknown): ParsedAnswer {
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { postId, choice, choices, scale, text } = parsed.data;
  const given = [choice !== undefined, choices !== undefined, scale !== undefined, text !== undefined].filter(Boolean).length;
  if (given !== 1) return { ok: false, error: "invalid" };
  if (text !== undefined) {
    const clean = cleanText(text, true);
    if (charCount(clean) === 0) return { ok: false, error: "empty" };
    if (charCount(clean) > limits.textAnswerMax) return { ok: false, error: "invalid" };
    return { ok: true, postId, choice: null, choices: null, scale: null, text: clean };
  }
  if (choices !== undefined) {
    if (choices.length === 0) return { ok: false, error: "empty" };
    return { ok: true, postId, choice: null, choices: [...new Set(choices)].sort((x, y) => x - y), scale: null, text: null };
  }
  return { ok: true, postId, choice: choice ?? null, choices: null, scale: scale ?? null, text: null };
}
