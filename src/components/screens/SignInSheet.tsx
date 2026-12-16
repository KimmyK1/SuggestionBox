"use client";

import { useState, type FormEvent } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { ErrorLine, FieldLabel, Note, TextInput } from "@/components/ui/Fields";
import { Icon } from "@/components/ui/Icon";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import type { AuthError } from "@/lib/auth";
import { requestCode } from "@/server/auth/actions";
import { Switch } from "@/components/ui/Toggle";
import { useSharedDevice } from "@/components/youth/stores";
import { limits } from "@/config/app";

/*
 * Sign-in sheet, step 1 (brief 5.6, NEW): email field and "Skicka kod".
 * Opens when a signed-out person tries something that needs an account.
 */
export function SignInSheet({
  initialEmail,
  onClose,
  onSent,
}: {
  initialEmail: string;
  onClose: () => void;
  onSent: (email: string) => void;
}) {
  const { t, locale } = useI18n();
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<AuthError | null>(null);
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useSharedDevice();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await requestCode({ email, locale }).catch(() => ({ ok: false as const, error: "generic" as const }));
    setBusy(false);
    if (result.ok) onSent(email.trim().toLowerCase());
    else setError(result.error);
  };

  return (
    <>
      <SheetTitle title={t("auth.title")} onClose={onClose} />
      <SheetBody>
        <p className="mb-[18px] text-[15px] leading-[1.5] text-(color:--color-body)">{t("auth.intro")}</p>
        <form onSubmit={submit} noValidate>
          <FieldLabel htmlFor="signin-email">{t("auth.emailLabel")}</FieldLabel>
          <TextInput
            id="signin-email"
            type="email"
            inputMode="email"
            autoComplete={shared ? "off" : "email"}
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="send"
            placeholder={t("auth.emailPh")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            invalid={error === "invalidEmail"}
            aria-describedby="signin-error"
            data-initial-focus
          />
          <div className="mt-3.5 flex items-center gap-3 rounded-group border border-line bg-group px-4 py-3">
            <div className="flex-1">
              <p className="text-[15px] leading-normal font-bold">{t("auth.shared")}</p>
              <p className="mt-0.5 text-[13px] leading-[1.4] font-medium text-muted">
                {t("auth.sharedS", { min: limits.sharedIdleMinutes })}
              </p>
            </div>
            <Switch on={shared} onChange={setShared} label={t("auth.shared")} />
          </div>
          <div className="my-3.5 flex items-start gap-2.5 text-[13px] leading-[1.4] font-medium text-muted">
            <Icon name="lock" size={16} stroke={2} className="mt-px flex-none" />
            <span>{t("auth.emailNever")}</span>
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? t("auth.sending") : t("auth.sendCode")}
          </Button>
          <div id="signin-error">
            <ErrorLine message={error ? t(`auth.errors.${error}`) : null} />
          </div>
          <Note className="mt-0">{t("auth.ageNote")}</Note>
        </form>
      </SheetBody>
    </>
  );
}
