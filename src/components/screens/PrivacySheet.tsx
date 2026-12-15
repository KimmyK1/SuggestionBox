"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import { PrivacyText } from "@/components/youth/PrivacyText";

/* Settings, Integritet (brief 5.13, NEW): the same information text as the consent screen, without the checkbox. */
export function PrivacySheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <SheetTitle title={t("privacyText.title")} onClose={onClose} />
      <SheetBody>
        <PrivacyText />
      </SheetBody>
    </>
  );
}
