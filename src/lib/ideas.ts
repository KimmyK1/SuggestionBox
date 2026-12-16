/*
 * Posting ideas (brief 5.5, 5.7, 5.8): shapes shared by the New idea sheet, Mina idéer and the server actions.
 * Safe to import from client and server code.
 */

import { categories, generatorCategories, limits, places, type CategoryKey, type removeReasons } from "@/config/app";
import type { IdeaItem } from "./youth";

/** Characters as the database counts them (code points, so an emoji counts as one). */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/** Cuts a text to at most max characters without splitting an emoji. */
export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") : text;
}

export type GeneratorCategory = (typeof generatorCategories)[number];

/** What the person has typed in the New idea sheet. Kept while the sheet is closed, until the idea is posted. */
export type IdeaDraft = {
  title: string;
  description: string;
  category: CategoryKey | null;
  place: string | null;
  wantsToHelp: boolean;
  /** The "Ungdomsrådet undrar…" question this idea answers, when opened from "Svara". */
  promptId: string | null;
};

export const emptyDraft: IdeaDraft = {
  title: "",
  description: "",
  category: null,
  place: null,
  wantsToHelp: false,
  promptId: null,
};

/** The same checks the server makes, so the sheet can say what is missing before sending. */
export function draftProblem(draft: IdeaDraft): "missing" | null {
  const title = charCount(draft.title.trim());
  if (title < limits.ideaTitleMin || title > limits.ideaTitleMax || !draft.category) return "missing";
  if (charCount(draft.description.trim()) > limits.ideaDescriptionMax) return "missing";
  return null;
}

export const categoryKeys = categories.map((c) => c.key) as readonly CategoryKey[];
export const placeKeys = places.map((p) => p.key);

export type RemoveReason = (typeof removeReasons)[number];

/** One of the signed-in person's own ideas (Mina idéer), including held and removed ones. */
export type MyIdea = IdeaItem & {
  visibility: "public" | "held" | "removed";
  /** Reason category when a moderator removed it. The author sees it, nobody else does (brief 5.8). */
  removedReason: RemoveReason | null;
  /**
   * Set when a moderator merged this idea into a similar one (plan N1-19). kept is the idea it now belongs to
   * (public data only: status, combined count, detail), or null when that idea is no longer public.
   */
  merge: { kept: IdeaItem | null } | null;
};

/** A similar idea shown before posting (decision Q9), with whether the person already voted for it. */
export type SimilarIdea = IdeaItem & { voted: boolean };

export type SimilarIdeasResult = { ok: true; ideas: SimilarIdea[] } | { ok: false; error: "signedOut" | "notAllowed" | "tooMany" | "generic" };

export type PostIdeaError = "invalid" | "signedOut" | "notAllowed" | "perDay" | "perWeek" | "notConfigured" | "generic";

export type PostIdeaResult =
  | { ok: true; held: boolean; idea: MyIdea }
  | { ok: false; error: PostIdeaError };

export type MyIdeasResult = { ok: true; ideas: MyIdea[] } | { ok: false; error: "signedOut" | "generic" };

export type ReportError = "already" | "own" | "closed" | "tooMany" | "signedOut" | "notAllowed" | "notConfigured" | "generic";

export type ReportResult = { ok: true } | { ok: false; error: ReportError };

export type DeleteIdeaResult = { ok: true } | { ok: false; error: "signedOut" | "notAllowed" | "generic" };
