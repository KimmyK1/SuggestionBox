import { z } from "zod";
import { limits } from "@/config/app";
import { categoryKeys, charCount, placeKeys } from "@/lib/ideas";

/*
 * Server-side validation of a new idea (brief 5.5, decision Q2): title 4 to 60 characters, description up to 280,
 * a category and a place from the config lists. Pure, unit tested in validate.test.ts.
 */

/** Control characters out (newlines stay in the description), line endings the same everywhere. */
export function cleanText(value: string, keepNewlines: boolean): string {
  const unified = value.replace(/\r\n?/g, "\n");
  const stripped = unified.replace(keepNewlines ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, " ");
  return keepNewlines
    ? stripped
        .split("\n")
        .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    : stripped.replace(/\s+/g, " ").trim();
}

const ideaSchema = z.object({
  title: z
    .string()
    .max(1000)
    .transform((v) => cleanText(v, false))
    .refine((v) => charCount(v) >= limits.ideaTitleMin && charCount(v) <= limits.ideaTitleMax),
  description: z
    .string()
    .max(4000)
    .transform((v) => cleanText(v, true))
    .refine((v) => charCount(v) <= limits.ideaDescriptionMax)
    .transform((v) => v || null),
  category: z.enum(categoryKeys as [string, ...string[]]),
  place: z.enum(placeKeys as [string, ...string[]]).nullable(),
  wantsToHelp: z.boolean(),
  promptId: z.uuid().nullable(),
});

export type ValidIdea = z.infer<typeof ideaSchema>;

/** The cleaned idea, or null when anything is missing or out of range. */
export function parseIdea(input: unknown): ValidIdea | null {
  const parsed = ideaSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
