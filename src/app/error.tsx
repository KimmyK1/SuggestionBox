"use client";

import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";

/* Shown when a page or the youth data cannot be loaded (for example a paused or unreachable database). */
export default function YouthError({ reset }: { error: Error; reset: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh justify-center bg-page">
      <div className="flex h-dvh w-full max-w-[430px] flex-col items-center justify-center gap-2.5 bg-bg p-5 text-center text-ink">
        <h1 className="text-[22px] leading-normal font-extrabold">{t("loadErrorTitle")}</h1>
        <p className="text-[13px] leading-normal font-medium text-muted">{t("loadError")}</p>
        <Button small onClick={reset} className="mt-2">
          {t("retry")}
        </Button>
      </div>
    </div>
  );
}
