"use client";

import type { CSSProperties } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { SourceLine } from "@/components/ui/Badges";
import { ResultBar } from "@/components/ui/Bars";
import { InfoBox } from "@/components/ui/Boxes";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Option, ScaleButtons } from "@/components/ui/Option";
import { SampleTag, SheetBack, SheetBody } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";
import { pick, sourceOf, type Question } from "@/lib/youth";
import { useClosesText } from "./QuestionsScreen";

/*
 * Question sheet (brief 5.10), read only in phase 2: answering needs an account (phase 3 and 8),
 * so every answer control asks for sign-in. Closed polls show their results to everyone.
 */
export function QuestionSheet({ question: q }: { question: Question }) {
  const { t, tp, locale } = useI18n();
  const { closeSheet, requireSignIn } = useYouth();
  const closes = useClosesText();
  const src = sourceOf(q.source);
  const whatNext = pick(q.whatNext, locale);
  const total = q.results?.reduce((a, b) => a + b, 0) ?? 0;

  const label = (k: number) => {
    if (q.answerType !== "scale") return pick(q.options[k], locale);
    if (k === 0 && q.scaleLow) return `1 · ${q.scaleLow}`;
    if (k === 4 && q.scaleHigh) return `5 · ${q.scaleHigh}`;
    return String(k + 1);
  };

  return (
    <>
      <SheetBack onClose={closeSheet} />
      <SheetBody>
        <div className="tint-9 mb-[18px] rounded-qcard border p-4" style={{ "--cc": src.color } as CSSProperties}>
          <div className="flex items-center justify-between gap-2">
            <SourceLine name={t(`sources.${q.source}`)} color={src.color} />
            <SampleTag isSeed={q.isSeed} />
          </div>
          <h2 className="mt-3 mb-1.5 text-qs-title tracking-[-0.015em] text-balance">{pick(q.title, locale)}</h2>
          <p className="text-[13px] font-medium text-muted">{closes(q)}</p>
        </div>

        {q.closed ? (
          q.results && total > 0 ? (
            <>
              <p className="mb-3 text-[13px] font-medium text-muted">{tp("answersN", total)}</p>
              {q.results.map((v, k) => (
                <ResultBar key={k} label={label(k)} value={`${Math.round((v / total) * 100)}%`} share={v / total} />
              ))}
            </>
          ) : null
        ) : (
          <>
            {q.answerType === "choice" &&
              q.options.map((o, k) => (
                <Option key={k} on={false} onClick={requireSignIn}>
                  {pick(o, locale)}
                </Option>
              ))}
            {q.answerType === "scale" && (
              <>
                <ScaleButtons value={null} onChange={requireSignIn} label={pick(q.title, locale)} />
                <div className="mt-2 flex justify-between text-[13px] font-medium text-muted">
                  <span>{q.scaleLow}</span>
                  <span>{q.scaleHigh}</span>
                </div>
              </>
            )}
            {q.answerType === "text" && (
              <textarea
                readOnly
                onFocus={requireSignIn}
                maxLength={300}
                placeholder={t("qPh")}
                aria-label={pick(q.title, locale)}
                className="h-[112px] w-full resize-none rounded-textarea border border-line bg-input px-3.5 py-[13px] text-[16px] leading-[1.45] text-ink"
              />
            )}
            <div className="my-3.5 flex items-start gap-2.5 text-[13px] leading-[1.4] font-medium text-muted">
              <Icon name="lock" size={16} stroke={2} className="mt-px flex-none" />
              <span>{t("anonQ")}</span>
            </div>
            <Button className="w-full" onClick={requireSignIn}>
              {t("send")}
            </Button>
            {/* Error line (.err): space kept as in the design; sending errors fill it once answers are saved (phase 8). */}
            <p role="alert" className="mt-2 min-h-[18px] text-[13px] font-semibold text-red" />
          </>
        )}

        {whatNext && <InfoBox label={t("nextQ")}>{whatNext}</InfoBox>}
      </SheetBody>
    </>
  );
}
