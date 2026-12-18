"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, type FormEvent } from "react";
import { categories, departments, events as eventConfig, moderator, removeReasons, statuses, type Status } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, ModDialog, PageHeader, RowButton, StatusLine, useModActions } from "@/components/moderator/ModUi";
import { Button } from "@/components/ui/Button";
import { Counter, FieldLabel, TextArea, TextInput } from "@/components/ui/Fields";
import { Option } from "@/components/ui/Option";
import { Tag } from "@/components/ui/Tag";
import { cn } from "@/components/ui/cn";
import { statusTone } from "@/components/youth/status";
import { charCount } from "@/lib/ideas";
import { hasDepartment, isDepartmentKey } from "@/lib/departments";
import { moderatorPaths } from "@/lib/moderatorAccess";
import { ideaVisibilities, type IdeaFilters, type IdeasData, type ModIdea } from "@/lib/moderator";
import { removeIdea } from "@/server/moderator/actions";
import { setCouncilReply, setIdeaStatus } from "@/server/moderator/ideaActions";
import { RemoveForm } from "./ModeratorQueueScreen";
import { OutcomeFields } from "./ModeratorEventsScreen";

/*
 * Idéer (NEW, brief 5.15 point 2, plan P1-1 to P1-3, Q1-2, Q1-4): every idea with search and filters (in the
 * address), total votes, Ändra status (reason required for Inte just nu, outcome text for Klar), Ungdomsrådets svar,
 * Skapa event (Antagen and Planerad ideas) and Ta bort.
 * "preview" shows the screen on the review page: the dialogs open, but nothing is saved.
 */

type Dialog = { kind: "status" | "reply" | "remove"; idea: ModIdea } | null;

const select =
  "min-h-11 rounded-sm-btn border border-line bg-surface px-3 text-[14px] font-semibold text-ink focus:border-primary focus:outline-none";

export function filtersHref(filters: IdeaFilters, page = filters.page, base: string = moderatorPaths.ideas): string {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.status) params.set("status", filters.status);
  if (filters.category) params.set("kategori", filters.category);
  if (filters.visibility) params.set("synlighet", filters.visibility);
  if (page > 0) params.set("sida", String(page));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function ModeratorIdeasScreen({
  data,
  preview = false,
  basePath = moderatorPaths.ideas,
}: {
  data: IdeasData;
  preview?: boolean;
  /** Where the filters and pages link to (the review page passes its own address). */
  basePath?: string;
}) {
  const { t, tp, locale } = useI18n();
  const router = useRouter();
  const { act, busy, message } = useModActions();
  const [dialog, setDialog] = useState<Dialog>(null);
  const { filters, total, pageSize } = data;
  /* A new status shows at once; the saved row from the server replaces it (or it falls away if saving fails). */
  const [changed, change] = useOptimistic<Readonly<Record<string, Partial<ModIdea>>>, { id: string; patch: Partial<ModIdea> }>(
    {},
    (prev, { id, patch }) => ({ ...prev, [id]: { ...prev[id], ...patch } }),
  );
  const items = data.items.map((i) => (changed[i.id] ? { ...i, ...changed[i.id] } : i));
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const submitFilters = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (name: string) => {
      const v = form.get(name);
      return typeof v === "string" && v ? v : null;
    };
    router.push(
      filtersHref(
        {
          query: (value("q") ?? "").trim(),
          status: value("status"),
          category: value("kategori"),
          visibility: value("synlighet") as IdeaFilters["visibility"],
          page: 0,
        },
        0,
        basePath,
      ),
    );
  };

  const statusLabel = (status: string) =>
    status === "new" || status === "under_review" ? t(`statusModerator.${status}`) : (statuses as readonly string[]).includes(status) ? t(`status.${status as Status}`) : status;

  return (
    <>
      <PageHeader title={t("mod.ideas.title")} intro={t("mod.ideas.intro")} />

      <form onSubmit={submitFilters} data-tour="mod-ideas-filters" className="mb-4 flex flex-wrap items-end gap-3" role="search">
        <div className="w-[300px]">
          <FieldLabel htmlFor="ideas-q">{t("mod.ideas.search")}</FieldLabel>
          <TextInput id="ideas-q" name="q" defaultValue={filters.query} placeholder={t("mod.ideas.searchPh")} maxLength={100} />
        </div>
        <div>
          <FieldLabel htmlFor="ideas-status">{t("mod.ideas.filterLabels.status")}</FieldLabel>
          <select id="ideas-status" name="status" defaultValue={filters.status ?? ""} className={select}>
            <option value="">{t("mod.ideas.all")}</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor="ideas-category">{t("mod.ideas.filterLabels.category")}</FieldLabel>
          <select id="ideas-category" name="kategori" defaultValue={filters.category ?? ""} className={select}>
            <option value="">{t("mod.ideas.all")}</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {t(`categories.${c.key}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor="ideas-visibility">{t("mod.ideas.filterLabels.visibility")}</FieldLabel>
          <select id="ideas-visibility" name="synlighet" defaultValue={filters.visibility ?? ""} className={select}>
            <option value="">{t("mod.ideas.all")}</option>
            {ideaVisibilities.map((v) => (
              <option key={v} value={v}>
                {t(`mod.ideas.visibility.${v}`)}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" small className="min-h-11 px-5">
          {t("mod.ideas.filter")}
        </Button>
        {(filters.query || filters.status || filters.category || filters.visibility) && (
          <Link href={basePath} className="inline-flex min-h-11 items-center px-2 text-[14px] font-bold text-primary">
            {t("mod.ideas.clear")}
          </Link>
        )}
      </form>

      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[14px] font-semibold text-muted">{tp("mod.ideas.count", total)}</p>
        <StatusLine message={message?.text ?? null} tone={message?.tone} />
      </div>

      <Card className="overflow-x-auto" tour="mod-ideas-list">
        {items.length === 0 ? (
          <p className="px-5 py-10 text-center text-[14px] font-semibold text-muted">{t("mod.ideas.empty")}</p>
        ) : (
          <table className="w-full min-w-[920px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.ideas.columns.idea")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.ideas.columns.status")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.ideas.columns.votes")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.ideas.columns.posted")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.ideas.columns.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((idea) => {
                const isPublic = idea.visibility === "public";
                return (
                  <tr key={idea.id} className="border-b border-line align-top last:border-b-0">
                    <td className="max-w-[440px] py-3 pr-4 pl-4">
                      {isPublic ? (
                        <a href={`/i/${idea.shortId}`} target="_blank" rel="noreferrer" className="font-bold text-ink underline-offset-2 hover:underline">
                          {idea.title}
                        </a>
                      ) : (
                        <span className="font-bold">{idea.title}</span>
                      )}
                      {idea.description && <p className="mt-0.5 line-clamp-2 text-[13.5px] text-(color:--color-body)">{idea.description}</p>}
                      <p className="mt-1 text-[12.5px] text-muted">
                        {t(`categories.${idea.category as (typeof categories)[number]["key"]}`)}
                        {" · "}
                        {idea.authorHandle ? t("mod.user", { code: idea.authorHandle }) : t("mod.deletedUser")}
                      </p>
                      {idea.statusReason && idea.status === "not_now" && (
                        <p className="mt-1 text-[13px] text-(color:--color-body)">{t("mod.ideas.notNowReason", { reason: idea.statusReason })}</p>
                      )}
                      {idea.handledBy && hasDepartment(idea.status) && isDepartmentKey(idea.handledBy) && (
                        <p className="mt-1 text-[12.5px] font-semibold text-muted">
                          {t("mod.ideas.handledBy", { d: t(`departments.${idea.handledBy}.name` as Parameters<typeof t>[0]) })}
                        </p>
                      )}
                      {idea.councilReply && (
                        <p className="mt-1 text-[12.5px] font-semibold text-indigo-tag">{t("mod.ideas.hasReply")}</p>
                      )}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {isPublic ? (
                        <Tag tone={(statuses as readonly string[]).includes(idea.status) ? statusTone[idea.status as Status] : "neutral"}>
                          {statusLabel(idea.status)}
                        </Tag>
                      ) : (
                        <Tag tone={idea.visibility === "held" ? "amber" : "neutral"}>{t(`mod.ideas.visibility.${idea.visibility}`)}</Tag>
                      )}
                      {idea.visibility === "held" && idea.heldRule && (
                        <p className="mt-1.5 text-[12.5px] text-muted">{t("mod.ideas.heldRule", { rule: t(`mod.rules.${idea.heldRule}`) })}</p>
                      )}
                      {idea.visibility === "removed" && idea.removedReason && (
                        <p className="mt-1.5 text-[12.5px] text-muted">
                          {t("mod.ideas.removedReason", {
                            reason: (removeReasons as readonly string[]).includes(idea.removedReason)
                              ? t(`removeReasons.${idea.removedReason as (typeof removeReasons)[number]}`)
                              : idea.removedReason,
                          })}
                        </p>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-bold">{idea.totalVotes}</td>
                    <td className="py-3 pr-4 whitespace-nowrap text-muted">{formatDateTime(idea.createdAt, locale)}</td>
                    <td className="py-2.5 pr-4 text-right whitespace-nowrap">
                      {isPublic && (
                        <>
                          <RowButton className="mr-2" data-tour="mod-status" disabled={busy} onClick={() => setDialog({ kind: "status", idea })}>
                            {t("mod.ideas.changeStatus")}
                          </RowButton>
                          <RowButton className="mr-2" disabled={busy} onClick={() => setDialog({ kind: "reply", idea })}>
                            {t("mod.ideas.reply")}
                          </RowButton>
                          {(eventConfig.ideaStatuses as readonly string[]).includes(idea.status) && (
                            <Link
                              href={`${moderatorPaths.events}?ide=${idea.id}`}
                              className="mr-2 inline-flex min-h-9 items-center justify-center rounded-sm-btn border border-line bg-surface px-3 text-[13.5px] leading-normal font-bold whitespace-nowrap text-ink hover:border-line-hover"
                            >
                              {t("mod.ideas.createEvent")}
                            </Link>
                          )}
                        </>
                      )}
                      {idea.visibility !== "removed" && (
                        <RowButton tone="danger" disabled={busy} onClick={() => setDialog({ kind: "remove", idea })}>
                          {t("mod.ideas.remove")}
                        </RowButton>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {pages > 1 && (
        <nav className="mt-3 flex items-center gap-2" aria-label={t("mod.ideas.title")}>
          {filters.page > 0 && (
            <Link className="min-h-10 rounded-sm-btn border border-line bg-surface px-3.5 py-2 text-[14px] font-bold" href={filtersHref(filters, filters.page - 1, basePath)}>
              {t("mod.ideas.prev")}
            </Link>
          )}
          <span className="px-2 text-[14px] text-muted">{t("mod.ideas.page", { n: filters.page + 1, total: pages })}</span>
          {filters.page + 1 < pages && (
            <Link className="min-h-10 rounded-sm-btn border border-line bg-surface px-3.5 py-2 text-[14px] font-bold" href={filtersHref(filters, filters.page + 1, basePath)}>
              {t("mod.ideas.next")}
            </Link>
          )}
        </nav>
      )}

      <ModDialog open={dialog?.kind === "status"} title={t("mod.ideas.statusDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "status" && (
          <StatusForm
            idea={dialog.idea}
            busy={busy}
            onCancel={() => setDialog(null)}
            onSave={(status, reason, reasonEn, outcome, outcomeEn, handler) => {
              setDialog(null);
              if (preview) return;
              const id = dialog.idea.id;
              const patch: Partial<ModIdea> = {
                status,
                statusReason: reason || null,
                statusReasonEn: reasonEn || null,
                outcome: outcome || null,
                outcomeEn: outcomeEn || null,
                handledBy: handler || null,
              };
              void act(
                id,
                () => setIdeaStatus({ id, status, reason, reasonEn, outcome, outcomeEn, handler }),
                t("mod.ideas.statusDialog.saved"),
                () => change({ id, patch }),
              );
            }}
          />
        )}
      </ModDialog>

      <ModDialog open={dialog?.kind === "reply"} title={t("mod.ideas.replyDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "reply" && (
          <ReplyForm
            idea={dialog.idea}
            busy={busy}
            onCancel={() => setDialog(null)}
            onSave={async (reply, replyEn) => {
              if (preview) return setDialog(null);
              const ok = await act(dialog.idea.id, () => setCouncilReply({ id: dialog.idea.id, reply, replyEn }), t("mod.ideas.replyDialog.saved"));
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
            onRemove={async (reason, note) => {
              if (preview) return setDialog(null);
              const ok = await act(dialog.idea.id, () => removeIdea({ id: dialog.idea.id, reason, note }), t("mod.ideas.removed"));
              if (ok) setDialog(null);
            }}
          />
        )}
      </ModDialog>
    </>
  );
}

function StatusForm({
  idea,
  busy,
  onCancel,
  onSave,
}: {
  idea: ModIdea;
  busy: boolean;
  onCancel: () => void;
  onSave: (status: string, reason: string, reasonEn: string, outcome: string, outcomeEn: string, handler: string) => void;
}) {
  const { t } = useI18n();
  const canBeDone = (moderator.doneFrom as readonly string[]).includes(idea.status);
  // Klar is only offered for Antagen, Planerad and Klar ideas; Planerad only comes from an event (plan Q3-1).
  const options = moderator.settableStatuses.filter((s) => s !== "done" || canBeDone);
  const settable = options as readonly string[];
  // A Planerad idea keeps its status here; only who handles it can change (phase 15).
  const [status, setStatus] = useState<string>(settable.includes(idea.status) || idea.status === "planned" ? idea.status : "");
  // Who handles the idea (phase 15). Empty in the database shows as the first entry (Ungdomsrådet).
  const [handler, setHandler] = useState<string>(idea.handledBy && isDepartmentKey(idea.handledBy) ? idea.handledBy : departments[0].key);
  const showHandler = hasDepartment(status);
  // Left as Ungdomsrådet on an idea that has none: stays empty, so nothing new is logged.
  const handlerToSave = !idea.handledBy && handler === departments[0].key ? "" : handler;
  const [reason, setReason] = useState(idea.statusReason ?? "");
  const [reasonEn, setReasonEn] = useState(idea.statusReasonEn ?? "");
  const [outcome, setOutcome] = useState({ outcome: idea.outcome ?? "", outcomeEn: idea.outcomeEn ?? "" });
  const [tried, setTried] = useState(false);
  const needsReason = status === "not_now";
  const needsOutcome = status === "done";
  const missing = (needsReason && !reason.trim()) || (needsOutcome && !outcome.outcome.trim());
  const tooLong =
    charCount(reason) > moderator.statusReasonMax ||
    charCount(reasonEn) > moderator.statusReasonMax ||
    (needsOutcome && (charCount(outcome.outcome) > eventConfig.outcomeMax || charCount(outcome.outcomeEn) > eventConfig.outcomeMax));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (status && !missing && !tooLong)
          onSave(
            status,
            needsReason ? reason : "",
            needsReason ? reasonEn : "",
            needsOutcome ? outcome.outcome : "",
            needsOutcome ? outcome.outcomeEn : "",
            showHandler ? handlerToSave : "",
          );
      }}
    >
      <p className="mb-4 text-[15px] leading-[1.4] font-bold">{idea.title}</p>
      <div role="radiogroup" aria-label={t("mod.ideas.statusDialog.status")}>
        <div className="mb-2 text-label">{t("mod.ideas.statusDialog.status")}</div>
        {options.map((key) => (
          <Option key={key} on={status === key} onClick={() => setStatus(key)} className="mb-1.5 py-2.5 text-[14px]">
            {key === "new" || key === "under_review" ? t(`statusModerator.${key}`) : t(`status.${key}`)}
          </Option>
        ))}
      </div>
      {showHandler && (
        <>
          <FieldLabel htmlFor="status-handler" className="mt-3">
            {t("mod.ideas.statusDialog.handler")}
          </FieldLabel>
          <select id="status-handler" value={handler} onChange={(e) => setHandler(e.target.value)} className={cn(select, "w-full")}>
            {departments.map((d) => (
              <option key={d.key} value={d.key}>
                {t(`departments.${d.key}.name` as Parameters<typeof t>[0])}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[13px] leading-normal text-muted">{t("mod.ideas.statusDialog.handlerNote")}</p>
        </>
      )}
      {needsReason && (
        <>
          <FieldLabel htmlFor="status-reason" className="mt-3">
            {t("mod.ideas.statusDialog.reason")}
          </FieldLabel>
          <TextArea id="status-reason" className="h-20" value={reason} invalid={tried && missing} onChange={(e) => setReason(e.target.value)} />
          <Counter count={charCount(reason)} max={moderator.statusReasonMax} />
          <FieldLabel htmlFor="status-reason-en" className="mt-2">
            {t("mod.ideas.statusDialog.reasonEn")}
          </FieldLabel>
          <TextArea id="status-reason-en" className="h-16" value={reasonEn} onChange={(e) => setReasonEn(e.target.value)} />
          <Counter count={charCount(reasonEn)} max={moderator.statusReasonMax} />
        </>
      )}
      {needsOutcome && (
        <OutcomeFields
          outcome={outcome.outcome}
          outcomeEn={outcome.outcomeEn}
          invalid={tried && !outcome.outcome.trim()}
          onChange={(o, oEn) => setOutcome({ outcome: o, outcomeEn: oEn })}
        />
      )}
      <p className="mt-3 text-[13px] leading-normal text-muted">
        {idea.status === "planned" ? `${t("mod.ideas.statusDialog.plannedNote")} ` : ""}
        {canBeDone ? "" : `${t("mod.ideas.statusDialog.doneNote")} `}
        {t("mod.ideas.statusDialog.mail")}
      </p>
      {tried && missing && (
        <p role="alert" className="mt-2 text-[13px] font-semibold text-red">
          {needsOutcome ? t("mod.ideas.statusDialog.outcomeNeeded") : t("mod.ideas.statusDialog.reasonNeeded")}
        </p>
      )}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" disabled={busy || !status}>
          {t("mod.ideas.statusDialog.save")}
        </Button>
      </div>
    </form>
  );
}

function ReplyForm({
  idea,
  busy,
  onCancel,
  onSave,
}: {
  idea: ModIdea;
  busy: boolean;
  onCancel: () => void;
  onSave: (reply: string, replyEn: string) => void;
}) {
  const { t } = useI18n();
  const [reply, setReply] = useState(idea.councilReply ?? "");
  const [replyEn, setReplyEn] = useState(idea.councilReplyEn ?? "");
  const tooLong = charCount(reply) > moderator.councilReplyMax || charCount(replyEn) > moderator.councilReplyMax;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooLong) onSave(reply, replyEn);
      }}
    >
      <p className="mb-4 text-[15px] leading-[1.4] font-bold">{idea.title}</p>
      <FieldLabel htmlFor="council-reply">{t("mod.ideas.replyDialog.reply")}</FieldLabel>
      <TextArea id="council-reply" className="h-28" value={reply} onChange={(e) => setReply(e.target.value)} />
      <Counter count={charCount(reply)} max={moderator.councilReplyMax} />
      <FieldLabel htmlFor="council-reply-en" className="mt-2">
        {t("mod.ideas.replyDialog.replyEn")}
      </FieldLabel>
      <TextArea id="council-reply-en" className="h-24" value={replyEn} onChange={(e) => setReplyEn(e.target.value)} />
      <Counter count={charCount(replyEn)} max={moderator.councilReplyMax} />
      <p className={cn("mt-2 text-[13px] leading-normal text-muted")}>{t("mod.ideas.replyDialog.hint")}</p>
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" disabled={busy || tooLong}>
          {t("mod.ideas.replyDialog.save")}
        </Button>
      </div>
    </form>
  );
}
