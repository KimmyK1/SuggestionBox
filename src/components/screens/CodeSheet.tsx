"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { limits } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { BackButton, Button } from "@/components/ui/Button";
import { CodeInput, ErrorLine, Note } from "@/components/ui/Fields";
import { Icon } from "@/components/ui/Icon";
import { SheetBody, SheetTitle } from "@/components/youth/Chrome";
import type { AuthError, Viewer } from "@/lib/auth";
import { requestCode, verifyCode } from "@/server/auth/actions";
import { sharedDeviceChosen } from "@/components/youth/stores";

/*
 * Sign-in, step 2 (brief 5.6, NEW): 6 code boxes with paste, sends itself when all digits are in.
 * "Skicka ny kod" unlocks after limits.resendCodeAfterSeconds. The code is valid limits.codeValidMinutes.
 */
export function CodeSheet({
  email,
  onClose,
  onChangeEmail,
  onVerified,
  toast,
}: {
  email: string;
  onClose: () => void;
  onChangeEmail: () => void;
  onVerified: (viewer: Viewer) => void;
  toast: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const [code, setCode] = useState("");
  const [error, setError] = useState<AuthError | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(limits.resendCodeAfterSeconds);
  const lastTried = useRef("");

  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  const verify = useCallback(
    async (value: string) => {
      if (busy || value.length !== limits.codeLength) return;
      lastTried.current = value;
      setBusy(true);
      setError(null);
      const result = await verifyCode({ email, code: value, shared: sharedDeviceChosen() }).catch(() => ({ ok: false as const, error: "generic" as const }));
      setBusy(false);
      if (result.ok) onVerified(result.viewer);
      else setError(result.error);
    },
    [busy, email, onVerified],
  );

  const change = (value: string) => {
    setCode(value);
    if (error) setError(null);
    // Sends by itself once all digits are in (also after a paste), but not the same wrong code twice.
    if (value.length === limits.codeLength && value !== lastTried.current) void verify(value);
  };

  const resend = async () => {
    setWait(limits.resendCodeAfterSeconds);
    setError(null);
    const result = await requestCode({ email, locale }).catch(() => ({ ok: false as const, error: "generic" as const }));
    if (result.ok) {
      setCode("");
      lastTried.current = "";
      toast(t("auth.resent"));
    } else setError(result.error);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void verify(code);
  };

  return (
    <>
      <SheetTitle title={t("auth.codeTitle")} onClose={onClose} />
      <SheetBody>
        <p className="text-[15px] leading-[1.5] text-(color:--color-body)">{t("auth.codeSentTo", { n: limits.codeLength })}</p>
        <p className="mb-1 text-[15px] leading-[1.5] font-bold break-all">{email}</p>
        <p className="mb-[18px] text-[14px] leading-normal text-muted">{t("auth.codeValid", { min: limits.codeValidMinutes })}</p>
        <form onSubmit={submit} noValidate>
          <CodeInput
            id="signin-code"
            value={code}
            onChange={change}
            length={limits.codeLength}
            label={t("auth.codeLabel", { n: limits.codeLength })}
            invalid={error === "badCode"}
            disabled={busy}
          />
          <ErrorLine message={error ? t(`auth.errors.${error}`) : null} />
          <Button type="submit" className="mt-1.5 w-full" disabled={busy || code.length !== limits.codeLength}>
            {busy ? t("auth.verifying") : t("auth.verify")}
          </Button>
        </form>
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" small onClick={resend} disabled={wait > 0}>
            {wait > 0 ? t("auth.resendIn", { n: wait }) : t("auth.resend")}
          </Button>
          <BackButton onClick={onChangeEmail}>
            <Icon name="left" size={20} stroke={2.2} />
            {t("auth.changeEmail")}
          </BackButton>
        </div>
        <Note className="mt-3">{t("auth.spamHint")}</Note>
      </SheetBody>
    </>
  );
}
