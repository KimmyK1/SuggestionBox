"use client";

import { useOptimistic, useState } from "react";
import { categories, limits, moderator, removeReasons } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { MergeSearchDialogBody } from "@/components/moderator/MergeDialog";
import {
  Card,
  formatDateTime,
  ModDialog,
  PageHeader,
  RowButton,
  StatusLine,
  TabLinks,
  useModActions,
} from "@/components/moderator/ModUi";
import { Button } from "@/components/ui/Button";
import { Counter, FieldLabel, TextArea, TextInput } from "@/components/ui/Fields";
import { Option } from "@/components/ui/Option";
import { charCount } from "@/lib/ideas";
import { moderatorPaths } from "@/lib/moderatorAccess";
import {
  duplicatesSlug,
  queueTabs,
  type MergeSearchResult,
  type QueueCounts,
  type QueueData,
  type QueueIdea,
  type QueueTab,
  type RemoveReasonKey,
} from "@/lib/moderator";
import { placeName } from "@/lib/youth";
import { approveIdea, editIdea, markReviewed, mergeIdeas, removeIdea } from "@/server/moderator/actions";

/*
 * Kö (NEW, brief 5.8, 5.9 and 5.15): tabs Ej granskat, Pausade, Anmälda and Dubbletter (its own screen).
 * Ej granskat: public ideas nobody has reviewed; mark one, the selected ones, or all shown as reviewed.
 * Pausade: ideas held by a hold rule; approve (optionally after editing) or remove.
 * Anmälda: public ideas with open reports; mark as reviewed (closes the reports, keeps the idea), edit or remove.
 * Public rows also have Slå ihop (plan N1-29). Authors and reporters are anonymous handles only.
 */

/** The four tabs of Kö. The Dubbletter count is shown only when it was computed. */
export function QueueTabLinks({ basePath, current, counts }: { basePath: string; current: QueueTab | "duplicates"; counts: QueueCounts }) {
  const { t } = useI18n();
  return (
    <TabLinks
      label={t("mod.queue.tabsLabel")}
      tabs={[
        ...queueTabs.map((q) => ({
          href: `${basePath}?flik=${q.slug}`,
          label: t(`mod.queue.tabs.${q.key}`),
          count: counts[q.key],
          current: q.key === current,
          tour: `mod-tab-${q.key}`,
        })),
        {
          href: `${basePath}?flik=${duplicatesSlug}`,
          label: t("mod.queue.tabs.duplicates"),
          count: counts.duplicates,
          current: current === "duplicates",
          tour: "mod-duplicates",
        },
      ]}
    />
  );
}

type Dialog = { kind: "edit"; idea: QueueIdea } | { kind: "remove"; idea: QueueIdea } | { kind: "merge"; idea: QueueIdea } | null;

export function ModeratorQueueScreen({
  queue,
  basePath = moderatorPaths.queue,
  search,
}: {
  queue: QueueData;
  basePath?: string;
  /** Development review page: sample results in the Slå ihop dialog. */
  search?: (input: { ideaId: string; query: string }) => Promise<MergeSearchResult>;
}) {
  const { t, tp, locale } = useI18n();
  const { act, busy, busyId, message } = useModActions();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog>(null);
  const { tab } = queue;
  /* Rows that an action is taking away leave at once; they come back if the action fails (useActionRunner). */
  const [leaving, leave] = useOptimistic<ReadonlySet<string>, readonly string[]>(new Set(), (prev, ids) => new Set([...prev, ...ids]));
  const items = queue.items.filter((i) => !leaving.has(i.id));
  const counts = { ...queue.counts, [tab]: Math.max(0, queue.counts[tab] - (queue.items.length - items.length)) };

  // Ids that are no longer in the list (handled here or by someone else) leave the selection.
  const shownSelected = items.filter((i) => selected.has(i.id)).map((i) => i.id);

  const markMany = (ids: string[]) =>
    act("bulk", () => markReviewed({ ids, closeReports: false }), tp("mod.queue.done.reviewed", ids.length), () => leave(ids)).then((ok) => {
      if (ok) setSelected(new Set());
    });

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allSelected = items.length > 0 && shownSelected.length === items.length;

  return (
    <>
      <PageHeader title={t("mod.queue.title")} intro={t(`mod.queue.intro.${tab}`)}>
        <QueueTabLinks basePath={basePath} current={tab} counts={counts} />
      </PageHeader>

      <div className="mb-3 flex min-h-10 flex-wrap items-center justify-between gap-3">
        <StatusLine message={message?.text ?? null} tone={message?.tone} />
        {tab === "unreviewed" && items.length > 0 && (
          <RowButton
            tone="primary"
            disabled={busy}
            onClick={() => markMany(shownSelected.length > 0 ? shownSelected : items.map((i) => i.id))}
          >
            {shownSelected.length > 0 ? t("mod.queue.markSelected", { n: shownSelected.length }) : t("mod.queue.markAll")}
          </RowButton>
        )}
      </div>

      <Card className="overflow-x-auto">
        {items.length === 0 ? (
          <p className="px-5 py-10 text-center text-[14px] font-semibold text-muted">{t(`mod.queue.empty.${tab}`)}</p>
        ) : (
          <table className="w-full min-w-[860px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                {tab === "unreviewed" && (
                  <th scope="col" className="w-10 py-2.5 pl-4">
                    <input
                      type="checkbox"
                      aria-label={t("mod.queue.selectAll")}
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.id)))}
                      className="h-[18px] w-[18px] accent-(--color-primary)"
                    />
                  </th>
                )}
                <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.queue.columns.idea")}</th>
                {tab === "held" && <th scope="col" className="py-2.5 pr-4">{t("mod.queue.columns.rule")}</th>}
                {tab === "reported" && <th scope="col" className="py-2.5 pr-4">{t("mod.queue.columns.reports")}</th>}
                <th scope="col" className="py-2.5 pr-4">{t("mod.queue.columns.author")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.queue.columns.posted")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.queue.columns.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((idea) => {
                const cat = categories.find((c) => c.key === idea.category);
                const place = placeName(idea.place, locale);
                const rowBusy = busy && (busyId === idea.id || busyId === "bulk");
                return (
                  <tr key={idea.id} className="border-b border-line align-top last:border-b-0">
                    {tab === "unreviewed" && (
                      <td className="py-3.5 pl-4">
                        <input
                          type="checkbox"
                          aria-label={t("mod.queue.select", { title: idea.title })}
                          checked={selected.has(idea.id)}
                          onChange={() => toggle(idea.id)}
                          className="mt-0.5 h-[18px] w-[18px] accent-(--color-primary)"
                        />
                      </td>
                    )}
                    <td className="max-w-[460px] py-3.5 pr-4 pl-4">
                      <div className="text-[15px] leading-[1.3] font-bold">{idea.title}</div>
                      {idea.description && (
                        <p className="mt-1 whitespace-pre-line text-[14px] leading-[1.45] text-(color:--color-body)">{idea.description}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-semibold text-muted">
                        <span className="inline-flex items-center gap-1.5">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: cat?.color }} />
                          {t(`categories.${idea.category}` as Parameters<typeof t>[0])}
                        </span>
                        {place && <span>· {place}</span>}
                        <span>· {idea.status === "new" || idea.status === "under_review" ? t(`statusModerator.${idea.status}`) : t(`status.${idea.status}` as Parameters<typeof t>[0])}</span>
                        {idea.visibility === "public" && (
                          <a href={`/i/${idea.shortId}`} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">
                            · {t("mod.queue.open")}
                          </a>
                        )}
                        {idea.mergedCount > 0 && <span>· {tp("mod.queue.mergedHere", idea.mergedCount)}</span>}
                      </div>
                    </td>
                    {tab === "held" && (
                      <td className="py-3.5 pr-4">
                        {idea.heldRule && (
                          <span className="rounded-full bg-amber-soft px-2.5 py-1 text-[12px] font-bold whitespace-nowrap text-amber-text">
                            {t(`mod.rules.${idea.heldRule}`)}
                          </span>
                        )}
                      </td>
                    )}
                    {tab === "reported" && (
                      <td className="max-w-[260px] py-3.5 pr-4">
                        <div className="font-bold">{tp("mod.queue.reportCount", idea.reports.length)}</div>
                        <ul className="mt-1 space-y-0.5 text-[12.5px] text-muted">
                          {idea.reports.map((r, n) => (
                            <li key={n}>
                              {r.reason ? t(`report.reasons.${r.reason}`) : t("mod.queue.noReason")}
                              {" · "}
                              {r.handle ? t("mod.user", { code: r.handle }) : t("mod.deletedUser")}
                            </li>
                          ))}
                        </ul>
                      </td>
                    )}
                    <td className="py-3.5 pr-4 font-mono text-[13px] font-medium whitespace-nowrap">
                      {idea.authorHandle ? t("mod.user", { code: idea.authorHandle }) : t("mod.deletedUser")}
                    </td>
                    <td className="py-3.5 pr-4 whitespace-nowrap text-muted">{formatDateTime(idea.createdAt, locale)}</td>
                    <td className="w-px py-3 pr-4 whitespace-nowrap">
                      <div className="flex justify-end gap-1.5">
                        {tab === "held" ? (
                          <RowButton
                            tone="primary"
                            disabled={busy}
                            onClick={() => act(idea.id, () => approveIdea({ id: idea.id }), t("mod.queue.done.approved"), () => leave([idea.id]))}
                          >
                            {t("mod.queue.approve")}
                          </RowButton>
                        ) : (
                          <RowButton
                            tone="primary"
                            disabled={busy}
                            onClick={() =>
                              act(
                                idea.id,
                                () => markReviewed({ ids: [idea.id], closeReports: tab === "reported" }),
                                tab === "reported" ? t("mod.queue.done.reportsClosed") : tp("mod.queue.done.reviewed", 1),
                                () => leave([idea.id]),
                              )
                            }
                          >
                            {t("mod.queue.markReviewed")}
                          </RowButton>
                        )}
                        <RowButton disabled={busy} onClick={() => setDialog({ kind: "edit", idea })}>
                          {t("mod.queue.edit")}
                        </RowButton>
                        {idea.visibility === "public" && (
                          <RowButton disabled={busy} onClick={() => setDialog({ kind: "merge", idea })}>
                            {t("mod.queue.merge")}
                          </RowButton>
                        )}
                        <RowButton tone="danger" disabled={busy} onClick={() => setDialog({ kind: "remove", idea })}>
                          {t("mod.queue.remove")}
                        </RowButton>
                      </div>
                      {rowBusy && <span className="sr-only">{t("mod.busy")}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {counts[tab] > items.length && (
        <p className="mt-3 text-[13px] text-muted">{t("mod.queue.showing", { shown: items.length, total: counts[tab] })}</p>
      )}

      <ModDialog open={dialog?.kind === "edit"} title={t("mod.editDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "edit" && (
          <EditForm
            idea={dialog.idea}
            busy={busy}
            onCancel={() => setDialog(null)}
            onSave={async (title, description) => {
              const ok = await act(dialog.idea.id, () => editIdea({ id: dialog.idea.id, title, description }), t("mod.queue.done.edited"));
              if (ok) setDialog(null);
            }}
          />
        )}
      </ModDialog>

      <ModDialog open={dialog?.kind === "merge"} title={t("mod.mergeDialog.title")} onClose={() => setDialog(null)} wide>
        {dialog?.kind === "merge" && (
          <MergeSearchDialogBody
            key={dialog.idea.id}
            ideaId={dialog.idea.id}
            busy={busy}
            error={message?.tone === "error" ? message.text : null}
            search={search}
            onCancel={() => setDialog(null)}
            onMerge={async (input) => {
              const ok = await act(dialog.idea.id, () => mergeIdeas(input), t("mod.queue.done.merged"), () => leave(input.otherIds));
              if (ok) setDialog(null);
            }}
          />
        )}
      </ModDialog>

      <ModDialog open={dialog?.kind === "remove"} title={t("mod.removeDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "remove" && (
          <RemoveForm
            idea={dialog.idea}
            busy={busy}
            onCancel={() => setDialog(null)}
            onRemove={(reason, note) => {
              const id = dialog.idea.id;
              setDialog(null);
              void act(id, () => removeIdea({ id, reason, note }), t("mod.queue.done.removed"), () => leave([id]));
            }}
          />
        )}
      </ModDialog>
    </>
  );
}

function EditForm({
  idea,
  busy,
  onCancel,
  onSave,
}: {
  idea: QueueIdea;
  busy: boolean;
  onCancel: () => void;
  onSave: (title: string, description: string) => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(idea.title);
  const [description, setDescription] = useState(idea.description ?? "");
  const titleCount = charCount(title.trim());
  const valid = titleCount >= limits.ideaTitleMin && titleCount <= limits.ideaTitleMax && charCount(description) <= limits.ideaDescriptionMax;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave(title, description);
      }}
    >
      <p className="mb-4 text-[14px] leading-[1.45] text-(color:--color-body)">{t("mod.editDialog.note")}</p>
      <FieldLabel htmlFor="mod-edit-title">{t("mod.editDialog.titleLabel")}</FieldLabel>
      <TextInput id="mod-edit-title" value={title} onChange={(e) => setTitle(e.target.value)} invalid={!valid && titleCount > 0} />
      <Counter count={charCount(title)} max={limits.ideaTitleMax} />
      <FieldLabel htmlFor="mod-edit-description" className="mt-2">
        {t("mod.editDialog.descriptionLabel")}
      </FieldLabel>
      <TextArea id="mod-edit-description" value={description} onChange={(e) => setDescription(e.target.value)} />
      <Counter count={charCount(description)} max={limits.ideaDescriptionMax} />
      {idea.visibility === "held" && <p className="mt-2 text-[13px] font-semibold text-amber-text">{t("mod.editDialog.heldNote")}</p>}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" disabled={busy || !valid}>
          {busy ? t("mod.busy") : t("mod.editDialog.save")}
        </Button>
      </div>
    </form>
  );
}

/** Ta bort: reason and note. Also used on Idéer. */
export function RemoveForm({
  idea,
  busy,
  onCancel,
  onRemove,
}: {
  idea: Pick<QueueIdea, "title" | "mergedCount">;
  busy: boolean;
  onCancel: () => void;
  onRemove: (reason: RemoveReasonKey, note: string) => void;
}) {
  const { t, tp } = useI18n();
  const [reason, setReason] = useState<RemoveReasonKey | null>(null);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (reason && charCount(note) <= moderator.removeNoteMax) onRemove(reason, note);
      }}
    >
      <p className="mb-4 text-[15px] leading-[1.4] font-bold">{idea.title}</p>
      {idea.mergedCount > 0 && (
        <p className="mb-4 rounded-sm-btn bg-amber-soft px-3 py-2 text-[13.5px] leading-[1.45] font-semibold text-amber-text">
          {tp("mod.removeDialog.hasMerged", idea.mergedCount)}
        </p>
      )}
      <div role="radiogroup" aria-label={t("mod.removeDialog.reason")}>
        <div className="mb-2 text-label">{t("mod.removeDialog.reason")}</div>
        {removeReasons.map((key) => (
          <Option key={key} on={reason === key} onClick={() => setReason(key)} className="mb-1.5 py-2.5 text-[14px]">
            {t(`removeReasons.${key}`)}
          </Option>
        ))}
      </div>
      <FieldLabel htmlFor="mod-remove-note" className="mt-3">
        {t("mod.removeDialog.note")}
      </FieldLabel>
      <TextArea id="mod-remove-note" className="h-20" value={note} onChange={(e) => setNote(e.target.value)} />
      <Counter count={charCount(note)} max={moderator.removeNoteMax} />
      <p className="mt-1 text-[13px] leading-normal text-muted">{t("mod.removeDialog.authorSees")}</p>
      {tried && !reason && (
        <p role="alert" className="mt-2 text-[13px] font-semibold text-red">
          {t("mod.removeDialog.pickReason")}
        </p>
      )}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" variant="secondary" className="border-red text-red" disabled={busy}>
          {busy ? t("mod.busy") : t("mod.removeDialog.confirm")}
        </Button>
      </div>
    </form>
  );
}
