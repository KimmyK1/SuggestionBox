"use client";

import { useState, type CSSProperties } from "react";
import { features } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Fact, ReplyBox } from "@/components/ui/Boxes";
import { VoteButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { StatusTimeline } from "@/components/ui/Timeline";
import { Tag } from "@/components/ui/Tag";
import { statusTone } from "@/components/youth/status";
import { SampleTag, SheetBack, SheetBody } from "@/components/youth/Chrome";
import { ShareButton } from "@/components/youth/ShareButton";
import { routes, useYouth } from "@/components/youth/YouthContext";
import { categoryOf, pick, placeName, shortDate, type IdeaItem } from "@/lib/youth";
import { departmentOf, hasDepartment } from "@/lib/departments";

/*
 * Idea detail (brief 5.4): hero, facts, Om idén, status timeline (phase 14b), council reply or note, vote button.
 * NEW at the bottom: "Anmäl idén" (decision Q8), not on the person's own ideas.
 */
export function IdeaDetailSheet({ idea: opened }: { idea: IdeaItem }) {
  const { t, tp, locale, dict } = useI18n();
  const { closeSheet, data, openEvent, signedIn, whenSignedIn, voted, live, setVote, openReport, reported, myIdeas } = useYouth();
  // The newest loaded version of the idea (votes and rank change while the sheet is open), plus the own vote.
  const loaded = [...data.competing, ...data.madeIt, ...data.notNow].find((i) => i.id === opened.id);
  const idea = live(loaded ?? opened);
  const isVoted = voted(idea.id);
  /* The vote number bumps when the person votes or takes the vote back (design .num.bump). */
  const [bumps, setBumps] = useState(0);
  const toggleVote = () => {
    // Signed out the button always means "vote": after sign-in an earlier vote simply stays.
    if (!signedIn) {
      whenSignedIn(() => {
        setBumps((n) => n + 1);
        void setVote(idea, true);
      });
      return;
    }
    setBumps((n) => n + 1);
    void setVote(idea, !isVoted);
  };
  // Planerad ideas link to their upcoming event, when there is one (owner decision 2026-12-15).
  const event = idea.status === "planned" ? data.events.find((e) => e.ideaShortId === idea.shortId) : undefined;
  const cat = categoryOf(idea.category);
  const place = placeName(idea.place, locale);
  const reply = pick(idea.councilReply, locale);
  const reason = pick(idea.statusReason, locale);
  // Who handles the idea (phase 15): "Skickad till Parkavdelningen" from Skickad till ungdomsrådet on, and the reply
  // says who answered. Annat has no name ("Skickad vidare").
  const department = departmentOf(idea.handledBy);
  const departmentName = t(`departments.${department.key}.inline` as Parameters<typeof t>[0]);
  const sentTo = department.other ? t("sentOther") : t("sentTo", { d: departmentName });
  const replyLabel = department.other ? t("replyOther") : t("replyFrom", { d: departmentName });
  const competing = idea.cycle !== null && (idea.status === "new" || idea.status === "under_review");
  const rank = competing && idea.cycle?.eligible ? idea.cycle.rank : null;

  return (
    <>
      <SheetBack onClose={closeSheet} action={<ShareButton path={routes.idea(idea.shortId)} title={idea.title} />} />
      <SheetBody>
        <div className="rounded-hero px-[18px] pt-[18px] pb-5 text-white" style={{ background: cat.color } as CSSProperties}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tag tone="category" onColour icon={cat.icon} iconSize={14}>
              {t(`categories.${idea.category}`)}
            </Tag>
            <span className="flex gap-1.5">
              <SampleTag isSeed={idea.isSeed} onColour />
              <Tag tone={statusTone[idea.status]} onColour={statusTone[idea.status] !== "default"}>
                {t(`status.${idea.status}`)}
              </Tag>
            </span>
          </div>
          <h2 className="mt-3.5 mb-2 text-detail-title text-balance">{idea.title}</h2>
          {place && (
            <div className="flex items-center gap-1.5 text-[14px] leading-normal font-medium">
              <Icon name="pin" size={16} />
              {place}
            </div>
          )}
        </div>

        <div className="my-4 grid grid-cols-2 gap-2">
          <Fact
            value={
              <span key={bumps} className={bumps > 0 ? "inline-block animate-vote-bump" : undefined}>
                {idea.totalVotes}
              </span>
            }
            label={rank ? `${t(idea.totalVotes === 1 ? "votesWord_one" : "votesWord_other")} · #${rank}` : t(idea.totalVotes === 1 ? "votesWord_one" : "votesWord_other")} />
          <Fact value={shortDate(idea.postedAt, dict.months)} label={t("posted")} />
        </div>

        {idea.description && (
          <>
            <h3 className="mt-1 mb-2 text-label">{t("about")}</h3>
            <p className="text-para text-(color:--color-body)">{idea.description}</p>
          </>
        )}

        <h3 className="mt-[18px] mb-2 text-label">{t("statusLabel")}</h3>
        <StatusTimeline
          status={idea.status}
          labels={{
            posted: t("steps.posted"),
            review: t("steps.review"),
            council: t("steps.council"),
            decision: idea.status === "not_now" ? t("steps.notNow") : t("steps.decision"),
            done: t("steps.done"),
          }}
          notes={{
            posted: t("timeline.posted"),
            review: t("timeline.review"),
            council: t("timeline.council"),
            decision: idea.status === "not_now" ? t("timeline.notNow") : t("timeline.decision"),
            done: t("timeline.done"),
          }}
        />

        {hasDepartment(idea.status) && (
          <p className="mt-3 flex items-center gap-2 text-[14px] leading-normal font-semibold text-indigo-tag">
            <Icon name="right" size={16} stroke={2.2} className="flex-none" />
            {sentTo}
          </p>
        )}

        {idea.status === "not_now" && reason && (
          <div className="mt-3.5 rounded-box border border-line bg-soft px-3.5 py-[13px] text-info">
            <b className="mb-[3px] block text-[12px] leading-normal font-bold">{t("notNowWhy")}</b>
            {reason}
          </div>
        )}

        {reply ? (
          <ReplyBox label={replyLabel}>{reply}</ReplyBox>
        ) : (
          idea.status !== "not_now" && <p className="mt-4 text-note text-muted">{t("noReply")}</p>
        )}

        {event && (
          <button
            type="button"
            onClick={() => openEvent(event.id)}
            className="mt-3 flex cursor-pointer items-center gap-1 text-[13px] leading-normal font-semibold text-primary"
          >
            {t("seeEvent")}
            <Icon name="chev" size={16} stroke={2.2} />
          </button>
        )}

        {competing && (
          <div className="mt-5 flex items-center justify-between gap-3">
            <span className="text-[13px] leading-normal font-medium text-muted">
              {t("cycle", { days: tp("days", data.cycle.daysLeft) }).replace(/<\/?b>/g, "")}
            </span>
            <VoteButton on={isVoted} onClick={toggleVote}>
              {isVoted ? t("voted") : t("vote")}
            </VoteButton>
          </div>
        )}

        {features.reports && !myIdeas?.some((i) => i.id === idea.id) && (
          <div className="mt-6 flex justify-center border-t border-line pt-2">
            {reported(idea.id) ? (
              <span className="inline-flex min-h-11 items-center gap-1.5 text-[13px] leading-normal font-semibold text-muted">
                <Icon name="check" size={16} stroke={2.2} />
                {t("report.done")}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => openReport(idea)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[13px] leading-normal font-semibold text-muted"
              >
                <Icon name="flag" size={16} stroke={2} />
                {t("report.button")}
              </button>
            )}
          </div>
        )}
      </SheetBody>
    </>
  );
}
