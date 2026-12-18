"use client";

import { Fragment, type CSSProperties } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { CutLine, CyclePill, RankBadge } from "@/components/ui/Badges";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProgressBar } from "@/components/ui/Bars";
import { RichText } from "@/components/ui/RichText";
import { Segmented } from "@/components/ui/Segmented";
import { Tag } from "@/components/ui/Tag";
import { SampleTag } from "@/components/youth/Chrome";
import { SwipeDeck } from "@/components/youth/SwipeDeck";
import { Rise, TabPane } from "@/components/motion/Appear";
import { statusTone } from "@/components/youth/status";
import { useYouth, type VoteMode } from "@/components/youth/YouthContext";
import { categoryOf, type IdeaItem } from "@/lib/youth";

const modeOrder: readonly VoteMode[] = ["deck", "board"];

/* Rösta tab: cycle pill, Swipa / Topplista, then the swipe deck or the ranked list (brief 5.2, 5.3). */
export function VoteScreen() {
  const { t, tp } = useI18n();
  const { data, voteMode, goTab } = useYouth();
  return (
    <>
      <CyclePill>
        <RichText text={t("cycle", { days: tp("days", data.cycle.daysLeft) })} />
      </CyclePill>
      <Segmented<VoteMode>
        label={t("nav.vote")}
        value={voteMode}
        onChange={(mode) => goTab("vote", mode)}
        className="mb-4"
        options={[
          { value: "deck", label: t("swipe"), icon: "layers" },
          { value: "board", label: t("board"), icon: "trophy" },
        ]}
      />
      <TabPane tab={voteMode} order={modeOrder} className="flex flex-1 flex-col">
        {voteMode === "deck" ? <SwipeDeck /> : <Leaderboard />}
      </TabPane>
    </>
  );
}

function Leaderboard() {
  const { t } = useI18n();
  const { data, live, openNewIdea } = useYouth();
  // Counted votes in the current cycle (Q16), with the person's own new vote shown before the list reloads.
  const competing = data.competing.map(live);
  // Sample ideas never count in the top 5 (phase 15): the database lists them after every real idea, and they get
  // their own section at the end.
  const real = competing.filter((i) => !i.isSeed);
  const samples = competing.filter((i) => i.isSeed);
  const eligible = real.filter((i) => i.cycle?.eligible);
  const waiting = real.filter((i) => !i.cycle?.eligible);
  const lead = Math.max(1, data.cycle.leaderVotes);
  const cutAt = Math.min(data.cycle.topN, eligible.length);

  if (data.competing.length === 0) {
    return (
      <EmptyState
        icon="vote"
        title={t("deckEmptyTitle")}
        body={t("boardEmpty")}
        actions={
          <Button small onClick={() => openNewIdea(null)}>
            {t("writeIdea")}
          </Button>
        }
      />
    );
  }

  return (
    <div>
      {eligible.map((idea, k) => (
        <Fragment key={idea.id}>
          {k === cutAt && <CutLine>{t("cut")}</CutLine>}
          <Rise index={k}>
            <BoardRow idea={idea} position={k + 1} top={k < data.cycle.topN} lead={lead} />
          </Rise>
        </Fragment>
      ))}
      {cutAt === eligible.length && waiting.length > 0 && <CutLine>{t("cut")}</CutLine>}
      {waiting.length > 0 && (
        <>
          <p className="mb-2.5 text-label text-muted">{t("minVotesNote", { n: data.cycle.minVotes })}</p>
          {waiting.map((idea, k) => (
            <Rise key={idea.id} index={eligible.length + k}>
              <BoardRow idea={idea} position={eligible.length + k + 1} lead={lead} />
            </Rise>
          ))}
        </>
      )}
      {samples.length > 0 && (
        <>
          <p className="mb-2.5 text-label text-muted">{t("sampleBoard")}</p>
          {samples.map((idea, k) => (
            <Rise key={idea.id} index={real.length + k}>
              <BoardRow idea={idea} position={real.length + k + 1} lead={lead} />
            </Rise>
          ))}
        </>
      )}
      <p className="mt-1 text-center text-note text-muted">{t("carry")}</p>
    </div>
  );
}

function BoardRow({ idea, position, top, lead }: { idea: IdeaItem; position: number; top?: boolean; lead: number }) {
  const { t, tp } = useI18n();
  const { openDetail } = useYouth();
  const cat = categoryOf(idea.category);
  const counted = idea.cycle?.counted ?? 0;
  return (
    <button
      type="button"
      onClick={() => openDetail(idea)}
      style={{ "--cc": cat.color } as CSSProperties}
      className="mb-2.5 flex w-full cursor-pointer items-start gap-3 rounded-list border border-line bg-surface px-4 py-3.5 text-left transition-[transform,border-color] duration-[120ms,200ms] hover:border-line-hover active:scale-[0.985]"
    >
      <RankBadge rank={position} color={cat.color} textColor={cat.text} top={top} />
      <div className="min-w-0 flex-1">
        <h3 className="text-list-title">{idea.title}</h3>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[13px] leading-normal font-medium text-muted">{tp("votes", counted)}</span>
          <span className="flex gap-1.5">
            <SampleTag isSeed={idea.isSeed} />
            {idea.status !== "new" && <Tag tone={statusTone[idea.status]}>{t(`status.${idea.status}`)}</Tag>}
          </span>
        </div>
        <ProgressBar value={counted / lead} fill="var(--cc)" className={top ? "mt-2! mb-0!" : "mt-2! mb-0! [&>i]:opacity-45"} />
      </div>
    </button>
  );
}
