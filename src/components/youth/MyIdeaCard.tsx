"use client";

import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Icon } from "@/components/ui/Icon";
import { Tag } from "@/components/ui/Tag";
import { cn } from "@/components/ui/cn";
import { statusTone } from "@/components/youth/status";
import { SampleTag } from "@/components/youth/Chrome";
import type { MyIdea } from "@/lib/ideas";
import { categoryOf } from "@/lib/youth";
import { statusIcons } from "@/config/app";

/*
 * One of my ideas in Mina idéer, compact (phase 14b): category, title, status tag and a chevron, tinted with the
 * category colour. The progress steps are in the idea detail. Held ideas show "Granskas"; removed ideas show
 * "Borttagen" and the reason category (brief 5.12). A merged idea keeps its own title with the tag "Ihopslagen" and
 * shows the kept idea's status and combined count (plan N1-19). Tags sit on their own row and wrap if needed.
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
  const tag = merge ? (
    <>
      <Tag tone="indigo" icon={statusIcons.merged}>
        {t("mergedTag")}
      </Tag>
      {merge.kept && (
        <Tag tone={statusTone[merge.kept.status]} icon={statusIcons[merge.kept.status]}>
          {t(`status.${merge.kept.status}`)}
        </Tag>
      )}
    </>
  ) : removed ? (
    <Tag tone="neutral" icon={statusIcons.removed}>
      {t("removed")}
    </Tag>
  ) : idea.visibility === "held" ? (
    <Tag tone="amber" icon={statusIcons.held}>
      {t("checking")}
    </Tag>
  ) : (
    <Tag tone={statusTone[idea.status]} icon={statusIcons[idea.status]}>
      {t(`status.${idea.status}`)}
    </Tag>
  );

  const note = removed
    ? t("removedReason", { reason: t(`removeReasons.${idea.removedReason ?? "other"}`) })
    : merge
      ? `${t("mergedNote")}${merge.kept ? ` · ${tp("votes", merge.kept.totalVotes)}` : ""}`
      : null;

  const content: ReactNode = (
    <span className="flex gap-3">
      <span className="min-w-0 flex-1">
        <span className="text-on-tint flex items-center gap-1.5 text-[13px] leading-normal font-bold">
          <Icon name={cat.icon} size={15} className="flex-none" />
          {t(`categories.${idea.category}`)}
        </span>
        <span className="mt-1 block text-list-title">{idea.title}</span>
        {note && <span className="mt-1 block text-[13px] leading-[1.35] font-medium text-muted">{note}</span>}
        <span className={cn("mt-2 flex flex-wrap gap-1.5", onDelete && "pr-16")}>
          {tag}
          <SampleTag isSeed={idea.isSeed} />
        </span>
      </span>
      {onOpen && <Icon name="chev" size={20} stroke={2.2} className="text-on-tint mt-4 flex-none self-start" />}
    </span>
  );

  return (
    <div
      style={{ "--cc": cat.color, "--cc-text": cat.text } as CSSProperties}
      className="relative mb-2.5 rounded-list border tint-8 text-ink"
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="block w-full cursor-pointer rounded-list px-4 py-3.5 text-left transition-transform duration-[120ms] active:scale-[0.99]"
        >
          {content}
        </button>
      ) : (
        <div className="px-4 py-3.5">{content}</div>
      )}
      {/* On the tag row, outside the open button (a button cannot hold another). */}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="absolute right-2 bottom-1.5 min-h-11 cursor-pointer rounded-sm-btn px-2 text-[13px] leading-normal font-semibold text-red"
        >
          {t("deleteIdea")}
        </button>
      )}
    </div>
  );
}
