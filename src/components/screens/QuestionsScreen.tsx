"use client";

import { useCallback, useState, type CSSProperties } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { DateBadge, SourceLine } from "@/components/ui/Badges";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Rise } from "@/components/motion/Appear";
import { CheckOption, Option } from "@/components/ui/Option";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { Tag } from "@/components/ui/Tag";
import { PageTitle, SampleTag } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";
import { splitQuestions, type AnswerInput } from "@/lib/posts";
import { pick, sourceOf, stockholmParts, type InfoPost, type Question } from "@/lib/youth";

type Filter = "open" | "done";

/*
 * Frågor tab (brief 5.10). Öppna: open polls the person has not answered. Besvarade: answered and closed polls
 * (as in the design). Info posts are pinned above both until they expire (decision Q28).
 */
export function QuestionsScreen() {
  const { t } = useI18n();
  const { data, polls, openNewIdea } = useYouth();
  const [filter, setFilter] = useState<Filter>("open");
  /* Polls answered in a card during this visit stay in Öppna, so they do not vanish under the finger (phase 14b). */
  const [answeredHere, setAnsweredHere] = useState<ReadonlySet<string>>(() => new Set());
  const markAnswered = useCallback((id: string) => setAnsweredHere((prev) => (prev.has(id) ? prev : new Set(prev).add(id))), []);
  const { open, done } = splitQuestions(polls);
  const list = filter === "open" ? polls.filter((q) => open.includes(q) || (answeredHere.has(q.id) && !q.closed)) : done;

  return (
    <div>
      <PageTitle title={t("qTitle")} sub={t("qSub")} icon="message-circle-question-mark" />
      {data.info.map((post) => (
        <InfoCard key={post.id} post={post} />
      ))}
      <Segmented<Filter>
        label={t("qTitle")}
        value={filter}
        onChange={setFilter}
        className="mb-4"
        options={[
          { value: "open", label: `${t("qOpen")} (${open.length})`, icon: "inbox" },
          { value: "done", label: `${t("qDone")} (${done.length})`, icon: "circle-check" },
        ]}
      />
      {list.length > 0 ? (
        /* Keyed by the filter too, so the list rises again when Öppna and Besvarade are switched. */
        list.map((q, k) => (
          <Rise key={`${filter}:${q.id}`} index={k}>
            <QuestionCard question={q} answeredHere={answeredHere.has(q.id)} onAnswering={markAnswered} />
          </Rise>
        ))
      ) : filter === "open" ? (
        <EmptyState
          icon="q"
          title={t("noneLeftTitle")}
          body={t("noneLeft")}
          actions={
            done.length > 0 ? (
              <Button small onClick={() => setFilter("done")}>
                {t("noneLeftAction")}
              </Button>
            ) : (
              <Button small onClick={() => openNewIdea(null)}>
                {t("writeIdea")}
              </Button>
            )
          }
        />
      ) : (
        <EmptyState
          icon="check"
          title={t("noneDoneTitle")}
          body={t("noneDone")}
          actions={
            <Button small onClick={() => setFilter("open")}>
              {t("noneDoneAction")}
            </Button>
          }
        />
      )}
    </div>
  );
}

/** "Stänger om 3 dagar", "Stänger i dag" or "Stängd". */
export function useClosesText() {
  const { t, tp } = useI18n();
  return (q: Question) => (q.closed ? t("closed") : q.daysLeft === null ? "" : q.daysLeft === 0 ? t("closesToday") : tp("closes", q.daysLeft));
}

function QuestionCard({
  question: q,
  answeredHere,
  onAnswering,
}: {
  question: Question;
  answeredHere: boolean;
  onAnswering: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const { openQuestion } = useYouth();
  const closes = useClosesText();
  const src = sourceOf(q.source);
  const answered = Boolean(q.myAnswer);
  // Open choice and multiple-choice polls are answered right in the card (phase 14b); the rest open the sheet.
  if (!q.closed && !answered && (q.answerType === "choice" || q.answerType === "multi")) {
    return <InlinePoll question={q} onAnswering={onAnswering} />;
  }
  // Results exist for choice and scale polls; a text answer is only ever seen by moderators.
  const action = q.closed || answered ? (q.answerType === "text" ? "" : t("seeRes")) : t("sec", { n: q.estSeconds });
  return (
    <button
      type="button"
      onClick={() => openQuestion(q)}
      style={{ "--cc": src.color, "--cc-text": src.text } as CSSProperties}
      className="tint-7 mb-2.5 block w-full cursor-pointer rounded-qcard border p-4 text-left transition-[transform,border-color] duration-[120ms,200ms] hover:border-line-hover active:scale-[0.985]"
    >
      <div className="flex items-center justify-between gap-2">
        <SourceLine name={t(`sources.${q.source}`)} source={q.source} />
        <SampleTag isSeed={q.isSeed} />
      </div>
      <h3 className="mt-2.5 mb-3 text-q-title tracking-[-0.005em] text-balance">{pick(q.title, locale)}</h3>
      {answered && answeredHere && (
        <p className="mb-2.5 flex items-center gap-1.5 text-[14px] leading-normal font-bold text-primary">
          <Icon name="check" size={16} stroke={2.6} />
          {t("thanks")}
        </p>
      )}
      <div className="flex items-center justify-between text-[13px] leading-normal font-semibold text-muted">
        <span>{q.closed ? closes(q) : answered ? t("answered") : closes(q)}</span>
        <span className="text-on-tint flex items-center gap-0.5 whitespace-nowrap">
          {action}
          <Icon name="chev" size={16} stroke={2.2} />
        </span>
      </div>
    </button>
  );
}

/**
 * Choice or multiple-choice poll answered in the card (phase 14b). A tap picks (and can be changed), then Skicka svar
 * sends, for both kinds. Signed out, sign-in opens first and the answer is sent afterwards. Answers are final (Q7).
 */
function InlinePoll({ question: q, onAnswering }: { question: Question; onAnswering: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { openQuestion, whenSignedIn, submitAnswer } = useYouth();
  const closes = useClosesText();
  const src = sourceOf(q.source);
  const multi = q.answerType === "multi";
  const [choice, setChoice] = useState<number | null>(null);
  const [picked, setPicked] = useState<readonly number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const titleId = `poll-${q.id}`;

  const send = (input: AnswerInput) => {
    if (busy) return;
    setError("");
    whenSignedIn(() => {
      setBusy(true);
      onAnswering(q.id);
      void submitAnswer(q, input).then((result) => {
        setBusy(false);
        // Signed out: sign-in opens and the answer is sent afterwards, so there is nothing to say here.
        if (!result.ok && result.error !== "signedOut") setError(t(`answerErrors.${result.error}`));
      });
    });
  };

  const tapChoice = (k: number) => {
    setError("");
    setChoice(k);
  };
  const sendPicked = () => {
    if (multi && picked.length > 0) send({ postId: q.id, choices: [...picked] });
    else if (!multi && choice !== null) send({ postId: q.id, choice });
    else setError(t("pickFirst"));
  };
  const togglePick = (k: number) => {
    setError("");
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k].sort((a, b) => a - b)));
  };

  return (
    <article
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      style={{ "--cc": src.color, "--cc-text": src.text } as CSSProperties}
      className="tint-7 mb-2.5 rounded-qcard border p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <SourceLine name={t(`sources.${q.source}`)} source={q.source} />
        <SampleTag isSeed={q.isSeed} />
      </div>
      <h3 id={titleId} className="mt-2.5 mb-1 text-q-title tracking-[-0.005em] text-balance">
        {pick(q.title, locale)}
      </h3>
      <p id={`${titleId}-hint`} className="mb-3 text-[13px] leading-normal font-medium text-muted">
        {multi ? t("multiHint") : t("tChoicePick")}
      </p>
      {multi ? (
        <div role="group" aria-labelledby={titleId} aria-describedby={`${titleId}-hint`}>
          {q.options.map((o, k) => (
            <CheckOption key={k} on={picked.includes(k)} onClick={() => togglePick(k)} disabled={busy} className="py-3">
              {pick(o, locale)}
            </CheckOption>
          ))}
        </div>
      ) : (
        <div role="radiogroup" aria-labelledby={titleId} aria-describedby={`${titleId}-hint`}>
          {q.options.map((o, k) => (
            <Option key={k} on={choice === k} onClick={() => tapChoice(k)} disabled={busy} className="py-3">
              {pick(o, locale)}
            </Option>
          ))}
        </div>
      )}
      <Button small className="mt-1 w-full" onClick={sendPicked} disabled={busy}>
        {busy ? t("sendingAnswer") : t("send")}
      </Button>
      <p role="alert" className="text-[13px] font-semibold text-red">
        {error}
      </p>
      <div className="mt-2 flex items-center justify-between text-[13px] leading-normal font-semibold text-muted">
        <span>{closes(q)}</span>
        <button
          type="button"
          onClick={() => openQuestion(q)}
          className="text-on-tint -mr-1 flex min-h-11 cursor-pointer items-center gap-0.5 px-1 whitespace-nowrap"
        >
          {t("qMore")}
          <Icon name="chev" size={16} stroke={2.2} />
        </button>
      </div>
    </article>
  );
}

/**
 * Info post (NEW, brief 5.10): built from the question card, with the source colour, an "Info" tag and the text.
 * Nothing to answer, so it is not a button.
 */
export function InfoCard({ post }: { post: InfoPost }) {
  const { t, locale, dict } = useI18n();
  const src = sourceOf(post.source);
  const body = pick(post.body, locale);
  const p = stockholmParts(post.publishedAt);
  return (
    <article
      style={{ "--cc": src.color, "--cc-text": src.text } as CSSProperties}
      className="tint-7 mb-2.5 flex gap-3 rounded-qcard border p-4"
    >
      {/* Date block (phase 14b): the publish date, tinted with the source colour. */}
      <DateBadge day={p.day} month={dict.months[p.month]} color={src.color} textColor={src.text} tinted />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <SourceLine name={t(`sources.${post.source}`)} source={post.source} />
          <span className="flex items-center gap-1.5">
            <SampleTag isSeed={post.isSeed} />
            <Tag tone="neutral" icon="info">
              {t("infoTag")}
            </Tag>
          </span>
        </div>
        <h3 className="mt-1.5 text-q-title tracking-[-0.005em] text-balance">{pick(post.title, locale)}</h3>
        {body && <p className="mt-1.5 text-info whitespace-pre-line text-(color:--color-body)">{body}</p>}
      </div>
    </article>
  );
}
