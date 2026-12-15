"use client";

import { useState } from "react";
import { privacy } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { CheckRow, ErrorLine } from "@/components/ui/Fields";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import { PrivacyText } from "@/components/youth/PrivacyText";
import { useTheme } from "@/components/youth/stores";
import type { AuthError, Viewer } from "@/lib/auth";
import { acceptConsent } from "@/server/auth/actions";

/*
 * Consent screen at first sign-in (brief 5.6 and section 9, NEW): the privacy text,
 * the required "Jag är 13 år eller äldre" checkbox and "Fortsätt". Shown again when the text's version changes.
 */
export function ConsentSheet({ onClose, onAccepted }: { onClose: () => void; onAccepted: (viewer: Viewer) => void }) {
  const { t, locale } = useI18n();
  const [theme] = useTheme();
  const [age, setAge] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    if (!age) {
      setError("ageRequired");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await acceptConsent({ ageConfirmed: true, locale, theme }).catch(() => ({ ok: false as const, error: "generic" as const }));
    setBusy(false);
    if (result.ok) onAccepted(result.viewer);
    else setError(result.error);
  };

  return (
    <>
      <SheetTitle title={t("privacyText.title")} onClose={onClose} />
      <SheetBody>
        <PrivacyText />
        <div className="mt-[18px]">
          <CheckRow
            checked={age}
            onChange={(on) => {
              setAge(on);
              if (on) setError(null);
            }}
            invalid={error === "ageRequired"}
          >
            {t("auth.ageCheck", { n: privacy.minAge })}
          </CheckRow>
        </div>
        <Button className="mt-3.5 w-full" onClick={submit} disabled={busy}>
          {t("auth.continue")}
        </Button>
        <ErrorLine message={error ? t(`auth.errors.${error}`) : null} />
      </SheetBody>
    </>
  );
}
