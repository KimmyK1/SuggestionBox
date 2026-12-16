"use client";

import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Stepper } from "@/components/ui/Stepper";
import { Tag } from "@/components/ui/Tag";
import { cn } from "@/components/ui/cn";
import { statusTone } from "@/components/youth/status";
import { SampleTag } from "@/components/youth/Chrome";
import type { MyIdea } from "@/lib/ideas";
import { categoryOf } from "@/lib/youth";

/*
 * One of my ideas (design "li tint2" in Mina idéer): category tint, the category name where the design had the
 * idea code (codes are removed, brief section 3), status tag, title and stepper.
 * Held ideas show "Granskas"; removed ideas show "Borttagen" and the reason category instead of the stepper (brief 5.12).
 * A merged idea keeps its own title with the tag "Ihopslagen" and shows the kept idea's status, stepper and
 * combined count (plan N1-19, NEW: no merged state in the design file).
 */
export function MyIdeaCard({
  idea,
  onOpen,
  onDelete,
}: {
  idea: MyIdea;
  /** Opens the detail. Only public ideas have one. */
  onOpen?: () => void;
  /** Shown while the idea is still Ny (decision Q24). */
  onDelete?: () => void;
}) {
  const { t, tp } = useI18n();
  const cat = categoryOf(idea.category);
  const removed = idea.visibility === "removed";
  const merge = idea.merge && !removed ? idea.merge : null;
  // Status and stepper of the idea this one now belongs to.
  const status = merge?.kept?.status ?? idea.status;
  const tag = merge ? (
    <>
      <Tag tone="indigo">{t("mergedTag")}</Tag>
      {merge.kept && <Tag tone={statusTone[merge.kept.status]}>{t(`status.${merge.kept.status}`)}</Tag>}
    </>
  ) : removed ? (
    <Tag tone="neutral">{t("removed")}</Tag>
  ) : idea.visibility === "held" ? (
    <Tag tone="amber">{t("checking")}</Tag>
  ) : (
    <Tag tone={statusTone[idea.status]}>{t(`status.${idea.status}`)}</Tag>
  );

  const content: ReactNode = (
    <>
      <span className="flex items-center justify-between gap-2.5">
        <span className="text-on-tint text-[14px] leading-normal font-bold">{t(`categories.${idea.category}`)}</span>
        <span className="flex gap-1.5">
          <SampleTag isSeed={idea.isSeed} />
          {tag}
        </span>
      </span>
      <span className="mt-2 block text-list-title">{idea.title}</span>
      {merge && (
        <span className="mt-1.5 block text-[13px] leading-normal font-medium text-muted">
          {t("mergedNote")}
          {merge.kept && ` · ${tp("votes", merge.kept.totalVotes)}`}
        </span>
      )}
      {removed ? (
        <span className="mt-1.5 block text-[13px] leading-normal font-medium text-muted">
          {t("removedReason", { reason: t(`removeReasons.${idea.removedReason ?? "other"}`) })}
        </span>
      ) : merge && !merge.kept ? null : (
        <span className="mt-3 block">
          <Stepper
            status={status}
            notNowLabel={t("steps.notNow")}
            labels={{
              posted: t("steps.posted"),
              review: t("steps.review"),
              council: t("steps.council"),
              decision: t("steps.decision"),
              done: t("steps.done"),
            }}
          />
        </span>
      )}
    </>
  );

  return (
    <div
      style={{ "--cc": cat.color, "--cc-text": cat.text } as CSSProperties}
      className="mb-2.5 rounded-list border tint-8 text-ink"
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="block w-full cursor-pointer rounded-list px-4 pt-3.5 pb-3.5 text-left transition-transform duration-[120ms] active:scale-[0.99]"
        >
          {content}
        </button>
      ) : (
        <div className={cn("px-4 pt-3.5", onDelete ? "pb-1" : "pb-3.5")}>{content}</div>
      )}
      {onDelete && (
        <div className={cn("flex justify-end px-2", onOpen ? "-mt-2.5 pb-1" : "pb-1")}>
          <button
            type="button"
            onClick={onDelete}
            className="min-h-11 cursor-pointer rounded-sm-btn px-2 text-[13px] leading-normal font-semibold text-red"
          >
            {t("deleteIdea")}
          </button>
        </div>
      )}
    </div>
  );
}
