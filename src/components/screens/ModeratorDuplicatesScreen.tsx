"use client";

import { useOptimistic, useState } from "react";
import { merging, retention } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { MergeConfirm, MergePicker, useMergeSelection } from "@/components/moderator/MergeParts";
import { selectionOf } from "@/lib/merge";
import { Card, formatDateTime, ModDialog, PageHeader, RowButton, StatusLine, useModActions } from "@/components/moderator/ModUi";
import { Button } from "@/components/ui/Button";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { DuplicateGroup, DuplicateIdea, DuplicatesData, QueueCounts, RecentMerge } from "@/lib/moderator";
import { dismissDuplicates, mergeIdeas, undoMerge } from "@/server/moderator/actions";
import { QueueTabLinks } from "./ModeratorQueueScreen";

/*
 * Kö, tab Dubbletter (NEW, brief 5.9, plan N1-25 to N1-28 and N1-36). No merge screens exist in the design file;
 * built from the moderator tokens. Each suggestion is a card: how alike, the combined count (nobody counted
 * twice), every idea with Behåll and Ta med, then Avfärda or Slå ihop (confirmed in a dialog, where the kept
 * idea's text can be changed). Below: merges of the last 7 days, with Ångra for admins.
 */

type Dialog =
  | { kind: "merge"; main: DuplicateIdea; others: DuplicateIdea[] }
  | { kind: "undo"; merge: RecentMerge }
  | null;

export function ModeratorDuplicatesScreen({
  data,
  counts,
  isAdmin,
  basePath = moderatorPaths.queue,
}: {
  data: DuplicatesData;
  counts: QueueCounts;
  isAdmin: boolean;
  basePath?: string;
}) {
  const { t } = useI18n();
  const { act, busy, message } = useModActions();
  const [dialog, setDialog] = useState<Dialog>(null);
  const dialogError = message?.tone === "error" ? message.text : null;
  /* A dismissed suggestion leaves at once; it comes back if the action fails (useActionRunner). */
  const [leaving, leave] = useOptimistic<ReadonlySet<string>, string>(new Set(), (prev, key) => new Set([...prev, key]));
  const groups = data.groups.filter((g) => !leaving.has(g.key));

  return (
    <>
      <PageHeader title={t("mod.queue.title")} intro={t("mod.queue.intro.duplicates")}>
        <QueueTabLinks basePath={basePath} current="duplicates" counts={counts} />
      </PageHeader>

      <div className="mb-3 flex min-h-10 items-center">
        <StatusLine message={message?.text ?? null} tone={message?.tone} />
      </div>

      {groups.length === 0 ? (
        <Card>
          <p className="px-5 py-10 text-center text-[14px] font-semibold text-muted">{t("mod.duplicates.empty")}</p>
        </Card>
      ) : (
        <ul className="space-y-4">
          {groups.map((group) => (
            <li key={group.key}>
              <GroupCard
                group={group}
                busy={busy}
                onMerge={(main, others) => setDialog({ kind: "merge", main, others })}
                onDismiss={(ids) => act(group.key, () => dismissDuplicates({ ids }), t("mod.queue.done.dismissed"), () => leave(group.key))}
              />
            </li>
          ))}
        </ul>
      )}
      {data.groups.length >= merging.groupsShown && (
        <p className="mt-3 text-[13px] text-muted">{t("mod.duplicates.showing", { n: data.groups.length })}</p>
      )}

      <RecentMerges merges={data.recentMerges} isAdmin={isAdmin} busy={busy} onUndo={(merge) => setDialog({ kind: "undo", merge })} />

      <ModDialog open={dialog?.kind === "merge"} title={t("mod.mergeDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "merge" && (
          <MergeConfirm
            key={dialog.main.id}
            main={dialog.main}
            others={dialog.others}
            problem={null}
            busy={busy}
            error={dialogError}
            onCancel={() => setDialog(null)}
            onConfirm={async (text) => {
              const ok = await act(
                dialog.main.id,
                () => mergeIdeas({ mainId: dialog.main.id, otherIds: dialog.others.map((o) => o.id), text }),
                t("mod.queue.done.merged"),
              );
              if (ok) setDialog(null);
            }}
          />
        )}
      </ModDialog>

      <ModDialog open={dialog?.kind === "undo"} title={t("mod.undoDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "undo" && (
          <div>
            <MergeSummary merge={dialog.merge} />
            <p className="mt-3 text-[14px] leading-[1.45] text-(color:--color-body)">{t("mod.undoDialog.body")}</p>
            {dialogError && (
              <p role="alert" className="mt-3 text-[13px] font-semibold text-red">
                {dialogError}
              </p>
            )}
            <div className="mt-5 flex gap-2.5">
              <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
                {t("mod.cancel")}
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  const ok = await act(dialog.merge.id, () => undoMerge({ mergeId: dialog.merge.id }), t("mod.queue.done.undone"));
                  if (ok) setDialog(null);
                }}
              >
                {busy ? t("mod.busy") : t("mod.undoDialog.confirm")}
              </Button>
            </div>
          </div>
        )}
      </ModDialog>
    </>
  );
}

function GroupCard({
  group,
  busy,
  onMerge,
  onDismiss,
}: {
  group: DuplicateGroup;
  busy: boolean;
  onMerge: (main: DuplicateIdea, others: DuplicateIdea[]) => void;
  onDismiss: (ids: string[]) => void;
}) {
  const { t, tp } = useI18n();
  const ideas = [group.main, ...group.members];
  const { mainId, included, pickMain, toggle } = useMergeSelection(
    group.main.id,
    group.members.map((m) => m.id),
  );
  const { main, others, problem } = selectionOf(ideas, mainId, included);
  // The combined count was computed for the whole suggestion, so it shows only while every idea is included.
  const whole = main !== null && others.length === ideas.length - 1;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <span className="rounded-full bg-tag-neutral px-2.5 py-0.5 text-[12px] font-bold text-muted">
          {t("mod.duplicates.similarity", { n: Math.round(group.similarity * 100) })}
        </span>
        {whole && (
          <span className="text-[13px] text-muted">
            <strong className="text-[14px] text-ink">{tp("mod.duplicates.combined", group.combinedVotes)}</strong>
            {" · "}
            {t("mod.duplicates.combinedNote")}
          </span>
        )}
      </div>
      <MergePicker name={`keep-${group.key}`} ideas={ideas} mainId={mainId} included={included} onMain={(id) => pickMain(id, ideas)} onToggle={toggle} />
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-2.5">
        {problem === "noOthers" && <span className="mr-auto text-[13px] font-semibold text-muted">{t("mod.mergeDialog.problems.noOthers")}</span>}
        <RowButton disabled={busy || others.length === 0} onClick={() => onDismiss([mainId, ...others.map((o) => o.id)])}>
          {t("mod.duplicates.dismiss")}
        </RowButton>
        <RowButton tone="primary" disabled={busy || problem !== null} onClick={() => main && onMerge(main, others)}>
          {t("mod.queue.merge")}
        </RowButton>
      </div>
    </Card>
  );
}

function MergeSummary({ merge }: { merge: RecentMerge }) {
  const { t } = useI18n();
  return (
    <dl className="rounded-sm-btn bg-soft px-3.5 py-2.5 text-[13.5px] leading-[1.45]">
      <dt className="font-bold text-muted">{t("mod.duplicates.keptLabel")}</dt>
      <dd className="mb-1.5 font-bold">{merge.main?.title ?? t("mod.duplicates.missing")}</dd>
      <dt className="font-bold text-muted">{t("mod.duplicates.mergedLabel")}</dt>
      {merge.others.map((o) => (
        <dd key={o.shortId}>{o.title}</dd>
      ))}
    </dl>
  );
}

function RecentMerges({
  merges,
  isAdmin,
  busy,
  onUndo,
}: {
  merges: readonly RecentMerge[];
  isAdmin: boolean;
  busy: boolean;
  onUndo: (merge: RecentMerge) => void;
}) {
  const { t, locale } = useI18n();
  const days = retention.mergeUndoDays;
  return (
    <section className="mt-9" aria-labelledby="recent-merges">
      <h2 id="recent-merges" className="text-[18px] leading-[1.2] font-extrabold">
        {t("mod.duplicates.recentTitle")}
      </h2>
      <p className="mt-1 mb-3 text-[14px] text-muted">{t("mod.duplicates.recentIntro", { days })}</p>
      <Card className="overflow-x-auto">
        {merges.length === 0 ? (
          <p className="px-5 py-8 text-center text-[14px] font-semibold text-muted">{t("mod.duplicates.recentEmpty", { days })}</p>
        ) : (
          <table className="w-full min-w-[760px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.log.columns.time")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.log.columns.who")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.duplicates.keptLabel")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.duplicates.mergedLabel")}</th>
                {isAdmin && <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.queue.columns.actions")}</th>}
              </tr>
            </thead>
            <tbody>
              {merges.map((m) => (
                <tr key={m.id} className="border-b border-line align-top last:border-b-0">
                  <td className="py-3 pr-4 pl-4 whitespace-nowrap text-muted">{formatDateTime(m.decidedAt, locale)}</td>
                  <td className="py-3 pr-4 font-semibold whitespace-nowrap">{m.decidedBy ?? t("mod.log.unknownActor")}</td>
                  <td className="max-w-[280px] py-3 pr-4">
                    {m.main ? (
                      <a href={`/i/${m.main.shortId}`} target="_blank" rel="noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
                        {m.main.title}
                      </a>
                    ) : (
                      <span className="text-muted">{t("mod.duplicates.missing")}</span>
                    )}
                  </td>
                  <td className="max-w-[320px] py-3 pr-4">
                    <ul className="space-y-0.5">
                      {m.others.map((o) => (
                        <li key={o.shortId}>{o.title}</li>
                      ))}
                    </ul>
                  </td>
                  {isAdmin && (
                    <td className="py-3 pr-4 text-right">
                      <RowButton disabled={busy} onClick={() => onUndo(m)}>
                        {t("mod.duplicates.undo")}
                      </RowButton>
                      <div className="mt-1 text-[12px] whitespace-nowrap text-muted">
                        {t("mod.duplicates.undoUntil", { date: formatDateTime(m.undoUntil, locale) })}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </section>
  );
}
