"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { eventColors } from "@/config/app";
import { DateBadge } from "@/components/ui/Badges";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { Tag } from "@/components/ui/Tag";
import { cn } from "@/components/ui/cn";
import { PageTitle, SampleTag } from "@/components/youth/Chrome";
import { ShareButton } from "@/components/youth/ShareButton";
import { routes, useYouth } from "@/components/youth/YouthContext";
import { calendarPath, type RsvpAnswer } from "@/lib/events";
import { monthYear, pick, stockholmParts, type EventItem, type IdeaItem } from "@/lib/youth";

type View = "up" | "done";

/* Events tab (brief 5.11): På gång (events with RSVP) and Blev av (done ideas plus Inte just nu). */
export function EventsScreen() {
  const { t } = useI18n();
  const [view, setView] = useState<View>("up");
  const { eventFocus } = useYouth();
  if (eventFocus && view !== "up") setView("up");
  return (
    <div className="animate-fade">
      <PageTitle title={t("nav.events")} sub={t("brSub")} />
      <Segmented<View>
        label={t("nav.events")}
        value={view}
        onChange={setView}
        className="mb-4"
        options={[
          { value: "up", label: t("up") },
          { value: "done", label: t("madeIt") },
        ]}
      />
      {view === "up" ? <Upcoming /> : <MadeIt />}
    </div>
  );
}

function Upcoming() {
  const { t } = useI18n();
  const { data } = useYouth();
  if (data.events.length === 0) return <Empty text={t("evEmpty")} />;
  return (
    <div className="animate-fade">
      {data.events.map((e, k) => (
        <EventCard key={e.id} event={e} colour={eventColors[k % eventColors.length]} />
      ))}
      <p className="mt-2 text-note text-muted">{t("calN")}</p>
    </div>
  );
}

function EventCard({ event: e, colour }: { event: EventItem; colour: (typeof eventColors)[number] }) {
  const { t, locale, dict } = useI18n();
  const p = stockholmParts(e.startsAt);
  const when = `${dict.weekdays[p.weekday]} ${p.hour}:${p.minute}`;
  const note = pick(e.description, locale);
  const { eventFocus, clearEventFocus, covered } = useYouth();
  const ref = useRef<HTMLDivElement>(null);
  // Opened through "Se eventet": once the closing sheet is gone (the tabs are inert until then),
  // bring this card into view and move focus to it.
  useEffect(() => {
    if (eventFocus !== e.id || covered) return;
    ref.current?.scrollIntoView({ block: "center" });
    ref.current?.focus({ preventScroll: true });
    clearEventFocus();
  }, [eventFocus, e.id, covered, clearEventFocus]);
  return (
    <div ref={ref} tabIndex={-1} aria-labelledby={`ev-${e.id}`} className="mb-2.5 rounded-list border border-line bg-surface px-4 py-3.5 outline-none">
      <div className="flex gap-3">
        <DateBadge day={p.day} month={dict.months[p.month]} color={colour.color} textColor={colour.text} monthColor={colour.month} />
        <div className="min-w-0 flex-1">
          <span className="text-[13px] leading-normal font-medium text-muted">{e.place ? `${when} · ${e.place}` : when}</span>
          <h3 id={`ev-${e.id}`} className="mt-0.5 mb-1.5 text-list-title">{pick(e.title, locale)}</h3>
          <div className="flex flex-wrap gap-1.5">
            {e.ideaShortId && <Tag tone="amber">{t("fromIdea")}</Tag>}
            <SampleTag isSeed={e.isSeed} />
          </div>
          {note && <p className="mt-1 text-note text-muted">{note}</p>}
        </div>
      </div>
      <RsvpRow event={e} />
      <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
        {/* .ics download (brief 5.11): built from the public event, nothing is stored. */}
        <a
          href={calendarPath(e.id)}
          download
          aria-label={t("addCalLabel", { title: pick(e.title, locale) })}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-btn border border-line-strong bg-surface p-2.5 text-btn text-ink transition-transform duration-[120ms] active:scale-[0.97]"
        >
          {t("addCal")}
        </a>
        <ShareButton path={routes.event(e.id)} title={pick(e.title, locale)} variant="block" className="px-4" />
      </div>
    </div>
  );
}

/*
 * NEW (brief 5.11): "Kommer du?" with Ja / Nej. Same track and pill as the segmented control.
 * No answer is selected until the person answers. Signed out, a press opens sign-in and the answer is saved
 * afterwards. The answer can be changed until the event starts (plan Q1-5).
 */
function RsvpRow({ event }: { event: EventItem }) {
  const { t } = useI18n();
  const { whenSignedIn, rsvpOf, answerEvent } = useYouth();
  const answer = rsvpOf(event);
  const press = (value: RsvpAnswer) => {
    if (value === answer) return;
    whenSignedIn(() => void answerEvent(event, value));
  };
  const options = [
    { value: "yes", label: t("rsvpYes") },
    { value: "no", label: t("rsvpNo") },
  ] as const;
  return (
    <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
      <span className="text-label">
        {t("rsvpQ")}
      </span>
      <div role="radiogroup" aria-label={t("rsvpQ")} className="relative flex w-[150px] flex-none rounded-seg bg-seg-track p-[3px]">
        {options.map((o) => {
          const on = answer === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => press(o.value)}
              className={cn(
                "relative z-[1] min-h-10 flex-1 cursor-pointer rounded-seg-pill border-0 p-[7px] text-[14px] leading-normal font-bold transition-colors duration-200",
                on ? "bg-primary text-on-primary" : "bg-transparent text-seg-off",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MadeIt() {
  const { t, locale, dict } = useI18n();
  const { data, openDetail } = useYouth();
  if (data.madeIt.length === 0 && data.notNow.length === 0) return <Empty text={t("madeItEmpty")} />;
  return (
    <div className="animate-fade">
      {data.madeIt.length === 0 && <Empty text={t("madeItEmpty")} />}
      {data.madeIt.map((i) => (
        <WinCard key={i.id} idea={i} tag={i.statusChangedAt ? monthYear(i.statusChangedAt, dict.months) : t("status.done")} outcome={pick(i.outcome, locale)} />
      ))}
      {data.notNow.length > 0 && (
        <>
          <h3 className="mt-[18px] mb-2 text-label">{t("notNow")}</h3>
          {data.notNow.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => openDetail(i)}
              className="mb-2.5 block w-full cursor-pointer rounded-list border border-line bg-surface px-4 py-3.5 text-left transition-[transform,border-color] duration-[120ms,200ms] hover:border-line-hover active:scale-[0.985]"
            >
              <span className="block [&>*+*]:ml-1.5">
                <Tag tone="neutral">{t("notNow")}</Tag>
                <SampleTag isSeed={i.isSeed} />
              </span>
              <h3 className="mt-2 text-list-title">{i.title}</h3>
              <span className="mt-1.5 flex items-center gap-1 text-[13px] leading-normal font-semibold text-primary">
                {t("why")}
                <Icon name="chev" size={16} stroke={2.2} />
              </span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

function WinCard({ idea, tag, outcome }: { idea: IdeaItem; tag: string; outcome: string | null }) {
  return (
    <div className="mb-2.5 rounded-list border border-success-line bg-success-soft px-4 py-3.5">
      <span className="block [&>*+*]:ml-1.5">
        <span className="rounded-full bg-primary px-2.5 py-[5px] text-[12px] leading-normal font-bold whitespace-nowrap text-on-primary">{tag}</span>
        <SampleTag isSeed={idea.isSeed} />
      </span>
      <h3 className="mt-2 text-list-title">{idea.title}</h3>
      {outcome && <p className="mt-1 text-[13px] leading-normal font-medium text-muted">{outcome}</p>}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-[13px] font-medium text-muted">{text}</p>;
}
