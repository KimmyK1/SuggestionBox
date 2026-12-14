"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { PageTitle } from "@/components/youth/Chrome";

/* Not built yet (phase 2, step 3): only the title and subtitle. */
export function QuestionsScreen() {
  const { t } = useI18n();
  return (
    <div className="animate-fade">
      <PageTitle title={t("qTitle")} sub={t("qSub")} />
    </div>
  );
}
