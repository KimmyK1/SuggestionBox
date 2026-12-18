"use client";

import { useState, type CSSProperties } from "react";
import { limits } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { SourceLine } from "@/components/ui/Badges";
import { ResultBar } from "@/components/ui/Bars";
import { InfoBox } from "@/components/ui/Boxes";
import { Button } from "@/components/ui/Button";
import { Counter } from "@/components/ui/Fields";
import { Icon } from "@/components/ui/Icon";
import { CheckOption, Option, ScaleButtons } from "@/components/ui/Option";
import { SampleTag, SheetBack, SheetBody } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";
import { charCount } from "@/lib/ideas";
import { answerPicked, resultShares, type AnswerInput } from "@/lib/posts";
import { pick, sourceOf, type Question } from "@/lib/youth";
import { useClosesText } from "./QuestionsScreen";

/*
 * Question sheet (brief 5.10). Open and not answered: the answer controls, the privacy line and Skicka svar
 * (sign-in first when needed). Answered: the thank-you box and, for choice and scale polls, the result bars with
 * the person's own answer marked (plan O1-17). Closed: the results for everyone. Answers cannot be changed (Q7).
 * Multiple choice (phase 14): checkboxes, and each bar is the share of the people who picked that option.
 */
export function QuestionSheet({ question }: { question: Question }) {
  const { t, tp, locale } = useI18n();
  const { closeSheet, whenSignedIn, latestQuestion, submitAnswer } = useYouth();
  const closes = useClosesText();
  const q = latestQuestion(question);
  const src = sourceOf(q.source);
  const whatNext = pick(q.whatNext, locale);
  const [choice, setChoice] = useState<number | null>(null);
  const [picked, setPicked] = useState<readonly number[]>([]);
  const togglePick = (k: number) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k].sort((a, b) => a - b)));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const multi = q.answerType === "multi";
  // People who answered. For multiple choice the counts add up to more than that, so the server sends it.
  const total = (multi ? q.respondents : null) ?? q.results?.reduce((a, b) => a + b, 0) ?? 0;
  const shares = q.results ? resultShares(q.answerType, q.results, total) : [];
  const done = q.closed || Boolean(q.myAnswer);

  const label = (k: number) => {
    if (q.answerType !== "scale") return pick(q.options[k], locale);
    const low = pick(q.scaleLow, locale);
    const high = pick(q.scaleHigh, locale);
    if (k === 0 && low) return `1 · ${low}`;
    if (k === 4 && high) return `5 · ${high}`;
    return String(k + 1);
  };
  /** Whether bar k is the person's own answer: the option index, or the scale value 1 to 5 minus one. */
  const isMine = (k: number) => answerPicked(q.myAnswer, q.answerType === "scale" ? k + 1 : k);

  const send = () => {
    if (busy) return;
    const input: AnswerInput | null =
      q.answerType === "choice" && choice !== null
        ? { postId: q.id, choice }
        : multi && picked.length > 0
          ? { postId: q.id, choices: [...picked] }
          : q.answerType === "scale" && choice !== null
          ? { postId: q.id, scale: choice }
          : q.answerType === "text" && text.trim()
            ? { postId: q.id, text }
            : null;
    if (!input) {
      setError(q.answerType === "text" ? t("writeFirst") : t("pickFirst"));
      return;
    }
    setError("");
    whenSignedIn(() => {
      setBusy(true);
      void submitAnswer(q, input).then((result) => {
        setBusy(false);
        // Signed out: sign-in opens and the answer is sent afterwards, so there is nothing to say here.
        if (!result.ok && result.error !== "signedOut") setError(t(`answerErrors.${result.error}`));
      });
    });
  };

  return (
    <>
      <SheetBack onClose={closeSheet} />
      <SheetBody>
        <div className="tint-9 mb-[18px] rounded-qcard border p-4" style={{ "--cc": src.color } as CSSProperties}>
          <div className="flex items-center justify-between gap-2">
            <SourceLine name={t(`sources.${q.source}`)} source={q.source} />
            <SampleTag isSeed={q.isSeed} />
          </div>
          <h2 className="mt-3 mb-1.5 text-qs-title tracking-[-0.015em] text-balance">{pick(q.title, locale)}</h2>
          <p className="text-[13px] font-medium text-muted">{closes(q)}</p>
        </div>

        {done ? (
          <>
            {q.myAnswer && (
              <InfoBox label={t("thanks")} className="mt-0 mb-4">
                {q.myAnswer.kind === "text" ? t("txtThanks") : t("anonQ")}
              </InfoBox>
            )}
            {q.results && total > 0 && (
              <div aria-live="polite">
                <p className="mb-3 text-[13px] font-medium text-muted">{multi ? tp("peopleN", total) : tp("answersN", total)}</p>
                {q.results.map((v, k) => (
                  <ResultBar key={k} label={label(k)} value={`${shares[k]}%`} share={v / total} mine={isMine(k)} />
                ))}
                {multi && <p className="mb-3 text-[13px] leading-[1.45] font-medium text-muted">{t("multiResultsNote")}</p>}
              </div>
            )}
            {q.fewAnswers && (
              <p aria-live="polite" className="mb-3 text-[13px] leading-[1.45] font-medium text-muted">
                {q.closed ? t("resultsTooFew") : t("resultsLater")}
              </p>
            )}
          </>
        ) : (
          <>
            {multi && (
              <div role="group" aria-label={pick(q.title, locale)} aria-describedby={`multi-hint-${q.id}`}>
                <p id={`multi-hint-${q.id}`} className="mb-2.5 text-[13px] font-medium text-muted">
                  {t("multiHint")}
                </p>
                {q.options.map((o, k) => (
                  <CheckOption key={k} on={picked.includes(k)} onClick={() => togglePick(k)} disabled={busy}>
                    {pick(o, locale)}
                  </CheckOption>
                ))}
              </div>
            )}
            {q.answerType === "choice" && (
              <div role="radiogroup" aria-label={pick(q.title, locale)}>
                {q.options.map((o, k) => (
                  <Option key={k} on={choice === k} onClick={() => setChoice(k)} disabled={busy}>
                    {pick(o, locale)}
                  </Option>
                ))}
              </div>
            )}
            {q.answerType === "scale" && (
              <>
                <ScaleButtons value={choice} onChange={(n) => setChoice(n)} label={pick(q.title, locale)} />
                <div className="mt-2 flex justify-between text-[13px] font-medium text-muted">
                  <span>{pick(q.scaleLow, locale)}</span>
                  <span>{pick(q.scaleHigh, locale)}</span>
                </div>
              </>
            )}
            {q.answerType === "text" && (
              <>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={limits.textAnswerMax * 2}
                  placeholder={t("qPh")}
                  aria-label={pick(q.title, locale)}
                  aria-invalid={charCount(text) > limits.textAnswerMax || undefined}
                  disabled={busy}
                  className="h-[112px] w-full resize-none rounded-textarea border border-line bg-input px-3.5 py-[13px] text-[16px] leading-[1.45] text-ink transition-colors duration-200 placeholder:text-placeholder focus:border-primary"
                />
                <Counter count={charCount(text)} max={limits.textAnswerMax} />
              </>
            )}
            <div className="my-3.5 flex items-start gap-2.5 text-[13px] leading-[1.4] font-medium text-muted">
              <Icon name="lock" size={16} stroke={2} className="mt-px flex-none" />
              <span>{t("anonQ")}</span>
            </div>
            <Button
              className="w-full"
              onClick={send}
              disabled={busy || (q.answerType === "text" && charCount(text) > limits.textAnswerMax)}
            >
              {busy ? t("sendingAnswer") : t("send")}
            </Button>
            {/* Error line (.err), with its space kept as in the design. */}
            <p role="alert" className="mt-2 min-h-[18px] text-[13px] font-semibold text-red">
              {error}
            </p>
          </>
        )}

        {whatNext && <InfoBox label={t("nextQ")}>{whatNext}</InfoBox>}
      </SheetBody>
    </>
  );
}
