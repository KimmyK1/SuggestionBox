"use client";

import { useState } from "react";
import { categories, limits, retention } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { formatDateTime } from "@/components/moderator/ModUi";
import { Button } from "@/components/ui/Button";
import { Counter, FieldLabel, TextArea, TextInput } from "@/components/ui/Fields";
import { cn } from "@/components/ui/cn";
import { charCount } from "@/lib/ideas";
import { canMergeAway } from "@/lib/merge";
import type { DuplicateIdea } from "@/lib/moderator";

/*
 * Parts shared by the Dubbletter tab and the Slå ihop dialog (NEW, brief 5.9, plan N1-26 to N1-30).
 * No merge screens exist in the design file: built from the moderator tokens (list card border, mint and
 * amber tags, the pine primary). Each idea row has "Behåll" (radio, the kept idea) and "Ta med" (checkbox).
 */

type T = ReturnType<typeof useI18n>["t"];

function statusLabel(t: T, status: string) {
  return status === "new" || status === "under_review" ? t(`statusModerator.${status}`) : t(`status.${status}` as Parameters<T>[0]);
}

/** Category, status, votes, author handle, date, the top 5 mark and a link to the idea in the app. */
export function DuplicateMeta({ idea }: { idea: DuplicateIdea }) {
  const { t, tp, locale } = useI18n();
  const cat = categories.find((c) => c.key === idea.category);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-semibold text-muted">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: cat?.color }} />
        {t(`categories.${idea.category}` as Parameters<T>[0])}
      </span>
      <span>· {statusLabel(t, idea.status)}</span>
      <span className="font-bold text-ink">· {tp("votes", idea.totalVotes)}</span>
      <span className="font-mono">· {idea.authorHandle ? t("mod.user", { code: idea.authorHandle }) : t("mod.deletedUser")}</span>
      <span>· {formatDateTime(idea.postedAt, locale)}</span>
      <a href={`/i/${idea.shortId}`} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">
        · {t("mod.queue.open")}
      </a>
      {idea.inTopNow && (
        <span className="rounded-full bg-mint px-2 py-0.5 text-[11.5px] font-bold text-mint-text">{t("mod.duplicates.topNow")}</span>
      )}
    </div>
  );
}

/** Kept idea and included ideas. Changing the kept idea puts the previous one back among the included ones. */
export function useMergeSelection(initialMain: string, initialIncluded: readonly string[]) {
  const [mainId, setMainId] = useState(initialMain);
  const [included, setIncluded] = useState<ReadonlySet<string>>(() => new Set(initialIncluded));
  const [touched, setTouched] = useState(false);

  const pickMain = (id: string, ideas: readonly DuplicateIdea[]) => {
    const previous = ideas.find((i) => i.id === mainId);
    setIncluded((prev) => {
      const next = new Set(prev);
      next.delete(id);
      if (previous && previous.id !== id && canMergeAway(previous.status)) next.add(previous.id);
      return next;
    });
    setMainId(id);
    setTouched(true);
  };

  const toggle = (id: string) =>
    setIncluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return { mainId, setMainId, included, setIncluded, touched, pickMain, toggle };
}

/** The ideas of a suggestion or a search with Behåll and Ta med for each. */
export function MergePicker({
  name,
  ideas,
  mainId,
  included,
  onMain,
  onToggle,
  sourceId,
}: {
  /** Radio group name, unique on the page. */
  name: string;
  ideas: readonly DuplicateIdea[];
  mainId: string;
  included: ReadonlySet<string>;
  onMain: (id: string) => void;
  onToggle: (id: string) => void;
  /** The idea the dialog was opened from, marked "Den här idén". */
  sourceId?: string;
}) {
  const { t } = useI18n();
  return (
    <ul className="divide-y divide-line">
      {ideas.map((idea) => {
        const isMain = idea.id === mainId;
        const mergeable = canMergeAway(idea.status);
        return (
          <li key={idea.id} className={cn("flex gap-3 px-4 py-3", isMain && "bg-option-on")}>
            <div className="flex w-[104px] flex-none flex-col gap-1.5 pt-0.5 text-[13px] font-bold">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name={name}
                  checked={isMain}
                  onChange={() => onMain(idea.id)}
                  className="h-[18px] w-[18px] accent-(--color-primary)"
                />
                {t("mod.duplicates.keep")}
              </label>
              <label className={cn("flex items-center gap-2", isMain || !mergeable ? "cursor-not-allowed text-muted" : "cursor-pointer")}>
                <input
                  type="checkbox"
                  checked={isMain || (mergeable && included.has(idea.id))}
                  disabled={isMain || !mergeable}
                  onChange={() => onToggle(idea.id)}
                  className="h-[18px] w-[18px] accent-(--color-primary)"
                />
                {t("mod.duplicates.include")}
              </label>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] leading-[1.3] font-bold">{idea.title}</span>
                {isMain && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11.5px] font-bold text-on-primary">{t("mod.duplicates.kept")}</span>
                )}
                {idea.id === sourceId && !isMain && (
                  <span className="rounded-full bg-tag-neutral px-2 py-0.5 text-[11.5px] font-bold text-muted">{t("mod.mergeDialog.thisIdea")}</span>
                )}
                {!mergeable && (
                  <span title={t("mod.duplicates.onlyKeepHint")} className="rounded-full bg-amber-soft px-2 py-0.5 text-[11.5px] font-bold text-amber-text">
                    {t("mod.duplicates.onlyKeep")}
                  </span>
                )}
              </div>
              {idea.description && (
                <p className="mt-1 line-clamp-2 text-[13.5px] leading-[1.45] text-(color:--color-body)">{idea.description}</p>
              )}
              <DuplicateMeta idea={idea} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Last step of a merge: what will happen, an optional new text for the kept idea (same limits as Redigera,
 * the original goes to the log), and the buttons. Mount it with key={main.id} so the text follows the kept idea.
 */
export function MergeConfirm({
  main,
  others,
  problem,
  busy,
  error = null,
  onCancel,
  onConfirm,
}: {
  /** Why the last try failed (shown here, because the page behind the dialog is covered). */
  error?: string | null;
  main: DuplicateIdea | null;
  others: readonly DuplicateIdea[];
  problem: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (text: { title: string; description: string } | null) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(main?.title ?? "");
  const [description, setDescription] = useState(main?.description ?? "");
  const titleCount = charCount(title.trim());
  const textValid =
    !editing || (titleCount >= limits.ideaTitleMin && titleCount <= limits.ideaTitleMax && charCount(description) <= limits.ideaDescriptionMax);

  const problemText =
    problem === "noOthers" || problem === "noMain"
      ? t("mod.mergeDialog.problems.noOthers")
      : problem === "notNew" || problem === "mainSelected"
        ? t("mod.mergeDialog.problems.notNew")
        : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!problem && textValid) onConfirm(editing ? { title, description } : null);
      }}
    >
      {main && others.length > 0 && (
        <dl className="mb-3 rounded-sm-btn bg-soft px-3.5 py-2.5 text-[13.5px] leading-[1.45]">
          <dt className="font-bold text-muted">{t("mod.duplicates.kept")}</dt>
          <dd className="mb-1.5 font-bold">{main.title}</dd>
          <dt className="font-bold text-muted">{t("mod.duplicates.mergedLabel")}</dt>
          {others.map((o) => (
            <dd key={o.id}>{o.title}</dd>
          ))}
        </dl>
      )}
      <p className="text-[13.5px] leading-[1.45] text-(color:--color-body)">
        {t("mod.mergeDialog.what")} {t("mod.mergeDialog.undoNote", { days: retention.mergeUndoDays })}
      </p>

      {main && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-[14px] font-bold">
          <input
            type="checkbox"
            checked={editing}
            onChange={(e) => setEditing(e.target.checked)}
            className="h-[18px] w-[18px] accent-(--color-primary)"
          />
          {t("mod.mergeDialog.editText")}
        </label>
      )}
      {editing && (
        <div className="mt-2">
          <p className="mb-2 text-[13px] text-muted">{t("mod.mergeDialog.editNote")}</p>
          <FieldLabel htmlFor="merge-title">{t("mod.editDialog.titleLabel")}</FieldLabel>
          <TextInput id="merge-title" value={title} onChange={(e) => setTitle(e.target.value)} invalid={!textValid && titleCount > 0} />
          <Counter count={charCount(title)} max={limits.ideaTitleMax} />
          <FieldLabel htmlFor="merge-description" className="mt-2">
            {t("mod.editDialog.descriptionLabel")}
          </FieldLabel>
          <TextArea id="merge-description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Counter count={charCount(description)} max={limits.ideaDescriptionMax} />
        </div>
      )}

      {problemText && (
        <p className={cn("mt-3 text-[13px] font-semibold", problem === "noOthers" || problem === "noMain" ? "text-muted" : "text-red")}>
          {problemText}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-semibold text-red">
          {error}
        </p>
      )}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" disabled={busy || Boolean(problem) || !textValid}>
          {busy ? t("mod.busy") : t("mod.mergeDialog.confirm")}
        </Button>
      </div>
    </form>
  );
}
