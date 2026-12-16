"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { posts as postLimits } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Tag, type TagTone } from "@/components/ui/Tag";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { PostActionResult, PostPhase, PostSaveError } from "@/lib/posts";
import { formatDateTime } from "./ModUi";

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

/**
 * Runs one post action at a time (like useModActions in the queue): shows the result, sends an ended session to
 * the sign-in page and refreshes the page data afterwards.
 */
export function usePostActions() {
  const router = useRouter();
  const errorText = usePostErrorText();
  const [refreshing, startRefresh] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const act = async (
    key: string,
    action: () => Promise<PostActionResult>,
    done: (result: Extract<PostActionResult, { ok: true }>) => string,
  ): Promise<boolean> => {
    if (busyId) return false;
    setBusyId(key);
    setMessage(null);
    const result = await action().catch((): PostActionResult => ({ ok: false, error: "generic" }));
    setBusyId(null);
    if (result.ok) setMessage({ text: done(result), tone: "ok" });
    else if (result.error === "session") {
      router.replace(moderatorPaths.login);
      return false;
    } else setMessage({ text: errorText(result.error), tone: "error" });
    startRefresh(() => router.refresh());
    return result.ok;
  };

  return { act, busyId, busy: busyId !== null || refreshing, message, setMessage };
}
