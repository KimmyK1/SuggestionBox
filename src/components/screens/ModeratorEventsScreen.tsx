"use client";

import { useState, type ReactNode } from "react";
import { events as eventConfig, statuses, type Status } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Card, formatDateTime, ModDialog, PageHeader, RowButton, StatusLine, useModActions } from "@/components/moderator/ModUi";
import { Button } from "@/components/ui/Button";
import { Counter, FieldLabel, Note, TextArea, TextInput } from "@/components/ui/Fields";
import { Tag } from "@/components/ui/Tag";
import { cn } from "@/components/ui/cn";
import { statusTone } from "@/components/youth/status";
import { parseEventForm, utcToStockholm, type EventFormError, type EventFormField, type EventFormInput } from "@/lib/events";
import { charCount } from "@/lib/ideas";
import type { EventsData, ModEvent } from "@/lib/moderator";
import { cancelEvent, markIdeaDone, saveEvent } from "@/server/moderator/eventActions";

/*
 * Events (NEW, brief 5.15 point 5, plan Q1-1 to Q1-4): Kommande, Tidigare and Inställda with the counts Ja, Nej and
 * Inget svar (counts only, decision Q22). Nytt event (from an Antagen or Planerad idea, or standalone), Redigera
 * and Ställ in before the event starts, Markera idén som Klar afterwards. "preview" shows the screen on the review
 * page: the dialogs open, but nothing is saved.
 */

type Dialog =
  | { kind: "form"; event: ModEvent | null; idea: string | null }
  | { kind: "cancel"; event: ModEvent }
  | { kind: "done"; event: ModEvent }
  | null;

const select =
  "min-h-12 w-full rounded-input border border-line bg-input px-3 text-[15px] font-semibold text-ink focus:border-primary focus:outline-none";

export function ModeratorEventsScreen({ data, preview = false }: { data: EventsData; preview?: boolean }) {
  const { t, tp } = useI18n();
  const { act, busy, message, setMessage } = useModActions();
  const [dialog, setDialog] = useState<Dialog>(data.preselectIdea ? { kind: "form", event: null, idea: data.preselectIdea } : null);

  return (
    <>
      <PageHeader title={t("mod.events.title")} intro={t("mod.events.intro")} tour="mod-events-page">
        <Button small className="min-h-11 px-5" disabled={busy} onClick={() => setDialog({ kind: "form", event: null, idea: null })}>
          {t("mod.events.new")}
        </Button>
      </PageHeader>
      <StatusLine message={message?.text ?? null} tone={message?.tone} />

      <EventSection id="ev-upcoming" title={t("mod.events.upcoming")} empty={t("mod.events.emptyUpcoming")} events={data.upcoming}>
        {(e) => (
          <>
            <RowButton className="mr-2" disabled={busy} onClick={() => setDialog({ kind: "form", event: e, idea: null })}>
              {t("mod.events.edit")}
            </RowButton>
            <RowButton tone="danger" disabled={busy} onClick={() => setDialog({ kind: "cancel", event: e })}>
              {t("mod.events.cancel")}
            </RowButton>
          </>
        )}
      </EventSection>

      <EventSection id="ev-past" title={t("mod.events.past")} empty={t("mod.events.emptyPast")} events={data.past}>
        {(e) =>
          e.idea && e.idea.isPublic && e.idea.status !== "done" ? (
            <RowButton tone="primary" disabled={busy} onClick={() => setDialog({ kind: "done", event: e })}>
              {t("mod.events.markDone")}
            </RowButton>
          ) : e.idea?.status === "done" ? (
            <span className="text-[13px] font-semibold text-muted">{t("mod.events.ideaDone")}</span>
          ) : null
        }
      </EventSection>

      {data.cancelled.length > 0 && (
        <details className="mt-2">
          <summary className="mb-3 inline-flex min-h-11 cursor-pointer items-center text-[15px] font-extrabold">
            {t("mod.events.cancelled")} ({data.cancelled.length})
          </summary>
          <EventSection id="ev-cancelled" title={t("mod.events.cancelled")} hideTitle empty={t("mod.events.emptyCancelled")} events={data.cancelled}>
            {() => null}
          </EventSection>
        </details>
      )}

      <ModDialog
        open={dialog?.kind === "form"}
        title={dialog?.kind === "form" && dialog.event ? t("mod.events.form.titleEdit") : t("mod.events.form.titleNew")}
        onClose={() => setDialog(null)}
        wide
      >
        {dialog?.kind === "form" && (
          <EventForm
            data={data}
            event={dialog.event}
            idea={dialog.idea}
            busy={busy}
            onCancel={() => setDialog(null)}
            onSave={async (form) => {
              if (preview) return setDialog(null);
              let invited = 0;
              let notified = 0;
              const ok = await act(
                dialog.event?.id ?? "new",
                async () => {
                  const result = await saveEvent({ event: dialog.event?.id ?? null, form });
                  if (result.ok) {
                    invited = result.invited;
                    notified = result.notified;
                  }
                  return result.ok ? { ok: true } : result;
                },
                dialog.event ? t("mod.events.form.saved") : t("mod.events.form.created"),
              );
              if (ok) {
                if (!dialog.event && invited > 0) setMessage({ text: tp("mod.events.form.createdInvited", invited), tone: "ok" });
                if (dialog.event && notified > 0) setMessage({ text: tp("mod.events.form.savedNotified", notified), tone: "ok" });
                setDialog(null);
              }
            }}
          />
        )}
      </ModDialog>

      <ModDialog open={dialog?.kind === "cancel"} title={t("mod.events.cancelDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "cancel" && (
          <>
            <p className="mb-2 text-[15px] leading-[1.4] font-bold">{dialog.event.title}</p>
            <p className="text-[14px] leading-normal text-(color:--color-body)">{t("mod.events.cancelDialog.body")}</p>
            {dialog.event.idea && <p className="mt-2 text-[14px] leading-normal text-(color:--color-body)">{t("mod.events.cancelDialog.bodyIdea")}</p>}
            <div className="mt-5 flex gap-2.5">
              <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
                {t("mod.events.cancelDialog.keep")}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                className="border-red text-red"
                onClick={async () => {
                  if (preview) return setDialog(null);
                  const ok = await act(dialog.event.id, () => cancelEvent({ event: dialog.event.id }), t("mod.events.cancelDialog.done"));
                  if (ok) setDialog(null);
                }}
              >
                {t("mod.events.cancelDialog.confirm")}
              </Button>
            </div>
          </>
        )}
      </ModDialog>

      <ModDialog open={dialog?.kind === "done"} title={t("mod.events.doneDialog.title")} onClose={() => setDialog(null)}>
        {dialog?.kind === "done" && dialog.event.idea && (
          <OutcomeForm
            title={dialog.event.idea.title}
            initial={{ outcome: "", outcomeEn: "" }}
            busy={busy}
            saveLabel={t("mod.events.doneDialog.save")}
            onCancel={() => setDialog(null)}
            onSave={async (outcome, outcomeEn) => {
              if (preview) return setDialog(null);
              const idea = dialog.event.idea!.id;
              const ok = await act(dialog.event.id, () => markIdeaDone({ idea, outcome, outcomeEn }), t("mod.events.doneDialog.saved"));
              if (ok) setDialog(null);
            }}
          />
        )}
      </ModDialog>
    </>
  );
}

function EventSection({
  id,
  title,
  hideTitle = false,
  empty,
  events,
  children,
}: {
  id: string;
  title: string;
  hideTitle?: boolean;
  empty: string;
  events: ModEvent[];
  children: (event: ModEvent) => ReactNode;
}) {
  const { t, tp, locale } = useI18n();
  return (
    <section className="mb-6" aria-labelledby={hideTitle ? undefined : id} aria-label={hideTitle ? title : undefined}>
      {!hideTitle && (
        <h2 id={id} className="mb-2 text-[17px] font-extrabold">
          {title}
        </h2>
      )}
      <Card className="overflow-x-auto">
        {events.length === 0 ? (
          <p className="px-5 py-8 text-center text-[14px] font-semibold text-muted">{empty}</p>
        ) : (
          <table className="w-full min-w-[880px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12.5px] font-bold text-muted">
                <th scope="col" className="py-2.5 pr-4 pl-4">{t("mod.events.columns.event")}</th>
                <th scope="col" className="py-2.5 pr-4">{t("mod.events.columns.when")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.events.columns.yes")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.events.columns.no")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.events.columns.noAnswer")}</th>
                <th scope="col" className="py-2.5 pr-4 text-right">{t("mod.events.columns.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => {
                const end = e.endsAt ? utcToStockholm(e.endsAt).time : null;
                return (
                  <tr key={e.id} className="border-b border-line align-top last:border-b-0">
                    <td className="max-w-[420px] py-3 pr-4 pl-4">
                      <span className="font-bold">{e.title}</span>
                      {e.place && <p className="mt-0.5 text-[13.5px] text-(color:--color-body)">{e.place}</p>}
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
                        {e.idea ? (
                          <>
                            {e.idea.isPublic ? (
                              <a href={`/i/${e.idea.shortId}`} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                                {t("mod.events.fromIdea", { title: e.idea.title })}
                              </a>
                            ) : (
                              <span>{t("mod.events.ideaGone")}</span>
                            )}
                            {(statuses as readonly string[]).includes(e.idea.status) && (
                              <Tag tone={statusTone[e.idea.status as Status]}>{e.idea.status === "under_review" ? t("statusModerator.under_review") : t(`status.${e.idea.status as Status}`)}</Tag>
                            )}
                          </>
                        ) : (
                          <span>{t("mod.events.standalone")}</span>
                        )}
                      </p>
                      {e.cancelledAt && (
                        <p className="mt-1 text-[12.5px] font-semibold text-red">{t("mod.events.cancelledOn", { date: formatDateTime(e.cancelledAt, locale) })}</p>
                      )}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {formatDateTime(e.startsAt, locale)}
                      {end && <span className="text-muted">{` - ${end}`}</span>}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-bold">{e.yes}</td>
                    <td className="py-3 pr-4 text-right font-mono font-bold">{e.no}</td>
                    <td className="py-3 pr-4 text-right">
                      {e.idea ? (
                        <>
                          <span className="font-mono font-bold">{e.noAnswer}</span>
                          <p className="text-[12px] text-muted">{tp("mod.events.invitedN", e.invited)}</p>
                        </>
                      ) : (
                        <span title={t("mod.events.noInvitesHint")} className="text-muted">
                          {t("mod.events.noInvites")}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right whitespace-nowrap">{children(e)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </section>
  );
}

function errorText(error: EventFormError | undefined, t: ReturnType<typeof useI18n>["t"]): string | null {
  if (!error) return null;
  if (error.field === "title" && error.kind === "missing") return t("mod.events.form.errors.titleMissing");
  if (error.kind === "tooLong") {
    const max = error.field === "title" || error.field === "titleEn" ? eventConfig.titleMax : error.field === "place" ? eventConfig.placeMax : eventConfig.descriptionMax;
    return t("mod.events.form.errors.tooLong", { max });
  }
  if (error.kind === "missing") return t("mod.events.form.errors.dateMissing");
  if (error.kind === "past") return t("mod.events.form.errors.datePast");
  if (error.kind === "tooFar") return t("mod.events.form.errors.dateTooFar", { days: eventConfig.maxDaysAhead });
  return t("mod.events.form.errors.endInvalid", { hours: eventConfig.maxDurationHours });
}

function EventForm({
  data,
  event,
  idea,
  busy,
  onCancel,
  onSave,
}: {
  data: EventsData;
  event: ModEvent | null;
  idea: string | null;
  busy: boolean;
  onCancel: () => void;
  onSave: (form: EventFormInput) => void;
}) {
  const { t } = useI18n();
  const start = event ? utcToStockholm(event.startsAt) : null;
  const [form, setForm] = useState<EventFormInput>(() => {
    const picked = data.ideas.find((i) => i.id === idea);
    return {
      idea: picked?.id ?? null,
      title: event?.title ?? picked?.title ?? "",
      titleEn: event?.titleEn ?? "",
      date: start?.date ?? "",
      time: start?.time ?? "",
      endTime: event?.endsAt ? utcToStockholm(event.endsAt).time : "",
      place: event?.place ?? "",
      description: event?.description ?? "",
      descriptionEn: event?.descriptionEn ?? "",
    };
  });
  const [tried, setTried] = useState(false);
  const parsed = parseEventForm(form, new Date());
  const errors = parsed.ok ? [] : parsed.errors;
  const errorFor = (field: EventFormField) => (tried ? errors.find((e) => e.field === field) : undefined);
  const set = (field: keyof EventFormInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const today = utcToStockholm(new Date()).date;

  const field = (name: EventFormField, label: string, input: ReactNode, extra?: ReactNode) => {
    const message = errorText(errorFor(name), t);
    return (
      <div>
        <FieldLabel htmlFor={`ev-${name}`}>{label}</FieldLabel>
        {input}
        {extra}
        {message && (
          <p id={`ev-${name}-err`} className="mt-1 text-[13px] font-semibold text-red">
            {message}
          </p>
        )}
      </div>
    );
  };
  const invalid = (name: EventFormField) => Boolean(errorFor(name));
  const described = (name: EventFormField) => (errorFor(name) ? `ev-${name}-err` : undefined);

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (parsed.ok) onSave(form);
      }}
    >
      <div className="mb-4">
        {event ? (
          <p className="text-[13.5px] leading-normal text-muted">
            {event.idea ? t("mod.events.form.ideaFixed", { title: event.idea.title }) : t("mod.events.form.ideaHintNone")}
          </p>
        ) : (
          <>
            <FieldLabel htmlFor="ev-idea">{t("mod.events.form.idea")}</FieldLabel>
            <select
              id="ev-idea"
              className={select}
              value={form.idea ?? ""}
              onChange={(e) => {
                const id = e.target.value || null;
                const picked = data.ideas.find((i) => i.id === id);
                setForm((f) => ({ ...f, idea: id, title: !f.title.trim() && picked ? picked.title : f.title }));
              }}
            >
              <option value="">{t("mod.events.form.ideaNone")}</option>
              {data.ideas.map((i) => (
                <option key={i.id} value={i.id}>
                  {`${i.title} (${i.status === "under_review" ? t("statusModerator.under_review") : t(`status.${i.status as Status}`)})`}
                </option>
              ))}
            </select>
            <Note>{form.idea ? t("mod.events.form.ideaHint") : data.ideas.length ? t("mod.events.form.ideaHintNone") : t("mod.events.form.noIdeas")}</Note>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {field(
          "title",
          t("mod.events.form.title"),
          <TextInput id="ev-title" value={form.title} invalid={invalid("title")} aria-describedby={described("title")} onChange={set("title")} />,
          <Counter count={charCount(form.title)} max={eventConfig.titleMax} />,
        )}
        {field(
          "titleEn",
          t("mod.events.form.titleEn"),
          <TextInput id="ev-titleEn" lang="en" value={form.titleEn} invalid={invalid("titleEn")} aria-describedby={described("titleEn")} onChange={set("titleEn")} />,
          <Counter count={charCount(form.titleEn)} max={eventConfig.titleMax} />,
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-x-4">
        {field(
          "date",
          t("mod.events.form.date"),
          <TextInput id="ev-date" type="date" min={today} value={form.date} invalid={invalid("date")} aria-describedby={described("date")} onChange={set("date")} />,
        )}
        {field(
          "time",
          t("mod.events.form.time"),
          <TextInput id="ev-time" type="time" value={form.time} invalid={invalid("time")} aria-describedby={described("time")} onChange={set("time")} />,
        )}
        {field(
          "endTime",
          t("mod.events.form.endTime"),
          <TextInput id="ev-endTime" type="time" value={form.endTime} invalid={invalid("endTime")} aria-describedby={described("endTime")} onChange={set("endTime")} />,
        )}
      </div>
      <Note className="mt-1.5">{t("mod.events.form.timeNote")}</Note>

      <div className="mt-3">
        {field(
          "place",
          t("mod.events.form.place"),
          <TextInput
            id="ev-place"
            value={form.place}
            placeholder={t("mod.events.form.placePh")}
            invalid={invalid("place")}
            aria-describedby={described("place")}
            onChange={set("place")}
          />,
          <Counter count={charCount(form.place)} max={eventConfig.placeMax} />,
        )}
      </div>

      <div className="mt-1 grid grid-cols-2 gap-x-4">
        {field(
          "description",
          t("mod.events.form.description"),
          <TextArea id="ev-description" className="h-24" value={form.description} invalid={invalid("description")} aria-describedby={described("description")} onChange={set("description")} />,
          <Counter count={charCount(form.description)} max={eventConfig.descriptionMax} />,
        )}
        {field(
          "descriptionEn",
          t("mod.events.form.descriptionEn"),
          <TextArea id="ev-descriptionEn" lang="en" className="h-24" value={form.descriptionEn} invalid={invalid("descriptionEn")} aria-describedby={described("descriptionEn")} onChange={set("descriptionEn")} />,
          <Counter count={charCount(form.descriptionEn)} max={eventConfig.descriptionMax} />,
        )}
      </div>

      {event && <p className={cn("mt-2 text-[13px] leading-normal text-muted")}>{t("mod.events.form.editNote")}</p>}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" disabled={busy}>
          {event ? t("mod.events.form.saveEdit") : t("mod.events.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** The outcome text for Klar (decision Q13). Used here and in Idéer, Ändra status. */
export function OutcomeFields({
  outcome,
  outcomeEn,
  onChange,
  invalid,
}: {
  outcome: string;
  outcomeEn: string;
  onChange: (outcome: string, outcomeEn: string) => void;
  invalid: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <FieldLabel htmlFor="outcome" className="mt-3">
        {t("mod.ideas.statusDialog.outcome")}
      </FieldLabel>
      <TextArea id="outcome" className="h-20" value={outcome} invalid={invalid} onChange={(e) => onChange(e.target.value, outcomeEn)} />
      <Counter count={charCount(outcome)} max={eventConfig.outcomeMax} />
      <FieldLabel htmlFor="outcome-en" className="mt-2">
        {t("mod.ideas.statusDialog.outcomeEn")}
      </FieldLabel>
      <TextArea id="outcome-en" lang="en" className="h-16" value={outcomeEn} onChange={(e) => onChange(outcome, e.target.value)} />
      <Counter count={charCount(outcomeEn)} max={eventConfig.outcomeMax} />
    </>
  );
}

function OutcomeForm({
  title,
  initial,
  busy,
  saveLabel,
  onCancel,
  onSave,
}: {
  title: string;
  initial: { outcome: string; outcomeEn: string };
  busy: boolean;
  saveLabel: string;
  onCancel: () => void;
  onSave: (outcome: string, outcomeEn: string) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(initial);
  const [tried, setTried] = useState(false);
  const missing = !value.outcome.trim();
  const tooLong = charCount(value.outcome) > eventConfig.outcomeMax || charCount(value.outcomeEn) > eventConfig.outcomeMax;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!missing && !tooLong) onSave(value.outcome, value.outcomeEn);
      }}
    >
      <p className="mb-1 text-[15px] leading-[1.4] font-bold">{title}</p>
      <OutcomeFields
        outcome={value.outcome}
        outcomeEn={value.outcomeEn}
        invalid={tried && missing}
        onChange={(outcome, outcomeEn) => setValue({ outcome, outcomeEn })}
      />
      {tried && missing && (
        <p role="alert" className="mt-2 text-[13px] font-semibold text-red">
          {t("mod.ideas.statusDialog.outcomeNeeded")}
        </p>
      )}
      <div className="mt-5 flex gap-2.5">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("mod.cancel")}
        </Button>
        <Button type="submit" disabled={busy || tooLong}>
          {saveLabel}
        </Button>
      </div>
    </form>
  );
}
