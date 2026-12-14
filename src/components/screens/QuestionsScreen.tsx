"use client";

import { useState, type CSSProperties } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { SourceLine } from "@/components/ui/Badges";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { PageTitle, SampleTag } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";
import { pick, sourceOf, type Question } from "@/lib/youth";

type Filter = "open" | "done";

/*
 * Frågor tab (brief 5.10). Signed out, "Besvarade" holds the closed polls.
 * From phase 8 it also holds the polls the user has answered.
 */
export function QuestionsScreen() {
  const { t } = useI18n();
  const { data } = useYouth();
  const [filter, setFilter] = useState<Filter>("open");
  const open = data.polls.filter((q) => !q.closed);
  const done = data.polls.filter((q) => q.closed);
  const list = filter === "open" ? open : done;

  return (
    <div className="animate-fade">
      <PageTitle title={t("qTitle")} sub={t("qSub")} />
      <Segmented<Filter>
        label={t("qTitle")}
        value={filter}
        onChange={setFilter}
        className="mb-4"
        options={[
          { value: "open", label: `${t("qOpen")} (${open.length})` },
          { value: "done", label: `${t("qDone")} (${done.length})` },
        ]}
      />
      {list.length > 0 ? (
        list.map((q) => <QuestionCard key={q.id} question={q} />)
      ) : (
        <p className="py-10 text-center text-[13px] font-medium text-muted">{t("noneLeft")}</p>
      )}
    </div>
  );
}

/** "Stänger om 3 dagar", "Stänger i dag" or "Stängd". */
export function useClosesText() {
  const { t, tp } = useI18n();
  return (q: Question) => (q.closed ? t("closed") : q.daysLeft === null ? "" : q.daysLeft === 0 ? t("closesToday") : tp("closes", q.daysLeft));
}

function QuestionCard({ question: q }: { question: Question }) {
  const { t, locale } = useI18n();
  const { openQuestion } = useYouth();
  const closes = useClosesText();
  const src = sourceOf(q.source);
  return (
    <button
      type="button"
      onClick={() => openQuestion(q)}
      style={{ "--cc": src.color, "--cc-text": src.text } as CSSProperties}
      className="tint-7 mb-2.5 block w-full cursor-pointer rounded-qcard border p-4 text-left transition-[transform,border-color] duration-[120ms,200ms] hover:border-line-hover active:scale-[0.985]"
    >
      <div className="flex items-center justify-between gap-2">
        <SourceLine name={t(`sources.${q.source}`)} color={src.color} />
        <SampleTag isSeed={q.isSeed} />
      </div>
      <h3 className="mt-2.5 mb-3 text-q-title tracking-[-0.005em] text-balance">{pick(q.title, locale)}</h3>
      <div className="flex items-center justify-between text-[13px] leading-normal font-semibold text-muted">
        <span>{closes(q)}</span>
        <span className="text-on-tint flex items-center gap-0.5 whitespace-nowrap">
          {q.closed ? t("seeRes") : t("sec", { n: q.estSeconds })}
          <Icon name="chev" size={16} stroke={2.2} />
        </span>
      </div>
    </button>
  );
}
