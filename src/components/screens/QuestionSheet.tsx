"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { pick, type Question } from "@/lib/youth";
import { SheetBack, SheetBody } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";

/* Question sheet. Not built yet (phase 2, step 3): only the back button and the question. */
export function QuestionSheet({ question }: { question: Question }) {
  const { locale } = useI18n();
  const { closeSheet } = useYouth();
  return (
    <>
      <SheetBack onClose={closeSheet} />
      <SheetBody>
        <h2 className="text-qs-title">{pick(question.title, locale)}</h2>
      </SheetBody>
    </>
  );
}
