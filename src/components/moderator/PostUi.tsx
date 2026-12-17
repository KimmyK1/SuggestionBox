"use client";

import { posts as postLimits } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Tag, type TagTone } from "@/components/ui/Tag";
import type { PostActionResult, PostPhase, PostSaveError } from "@/lib/posts";
import { formatDateTime, useActionRunner } from "./ModUi";

/*
 * Small parts shared by the Frågor och inlägg pages (NEW, brief 5.15 point 4, built from the moderator tokens).
 */

const phaseTone: Record<PostPhase, TagTone> = { draft: "neutral", scheduled: "indigo", open: "default", closed: "amber" };

/** Utkast, Schemalagd, Öppen, Stängd. */
export function PhaseTag({ phase }: { phase: PostPhase }) {
  const { t } = useI18n();
  return <Tag tone={phaseTone[phase]}>{t(`mod.posts.phases.${phase}`)}</Tag>;
}

/** "15 dec. 14:05 till 22 dec. 23:59", "till 22 dec. 23:59" or "Ingen tid". */
export function PostDates({ opensAt, closesAt }: { opensAt: string | null; closesAt: string | null }) {
  const { t, locale } = useI18n();
  if (!opensAt && !closesAt) return <span className="text-muted">{t("mod.posts.noDate")}</span>;
  return (
    <span className="whitespace-nowrap">
      {opensAt && <span className="block">{t("mod.posts.from", { date: formatDateTime(opensAt, locale) })}</span>}
      {closesAt && <span className="block">{t("mod.posts.until", { date: formatDateTime(closesAt, locale) })}</span>}
    </span>
  );
}

/** The message for a failed post action. */
export function usePostErrorText() {
  const { t } = useI18n();
  return (error: PostSaveError) =>
    error === "dates"
      ? t("mod.posts.errors.dates", { days: postLimits.maxOpenDays })
      : error === "locked"
        ? t("mod.posts.errors.locked")
        : error === "inUse"
          ? t("mod.posts.errors.inUse")
          : t(`mod.errors.${error}`);
}

/** Runs one post action at a time, like useModActions (see useActionRunner). */
export function usePostActions() {
  const errorText = usePostErrorText();
  return useActionRunner<PostActionResult>((result) => errorText(result.error));
}
