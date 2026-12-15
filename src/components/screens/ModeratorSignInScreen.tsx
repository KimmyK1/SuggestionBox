"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { moderator } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { CodeInput, ErrorLine, FieldLabel, TextInput } from "@/components/ui/Fields";
import { moderatorPaths } from "@/lib/moderatorAccess";
import type { ModAuthError, ModAuthResult, SecondFactorStep } from "@/lib/moderator";
import {
  acceptInvite,
  chooseModeratorPassword,
  moderatorSecondFactor,
  moderatorSignIn,
  moderatorSignOut,
  moderatorVerifyCode,
} from "@/server/moderator/authActions";

/*
 * Moderator sign-in and welcome (NEW, brief 5.15). One component for both pages, because they share the
 * two-factor steps: sign-in is email and password, then the code (or setting up the authenticator app the
 * first time). The welcome page starts with the invite link and choosing a password.
 */

type Step =
  | { step: "email" }
  | { step: "invite"; tokenHash: string | null }
  | { step: "password" }
  | { step: "loading" }
  | Exclude<SecondFactorStep, { step: "password" } | { step: "done" }>;

export function ModeratorSignInScreen({
  mode,
  initial,
  tokenHash,
}: {
  mode: "signIn" | "welcome";
  /** "secondFactor": a password session without the second factor, for example after a reload. */
  initial: "email" | "secondFactor" | "invite";
  tokenHash?: string | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [step, setStep] = useState<Step>(
    initial === "secondFactor" ? { step: "loading" } : initial === "invite" ? { step: "invite", tokenHash: tokenHash ?? null } : { step: "email" },
  );
  const [error, setError] = useState<ModAuthError | null>(null);
  const [busy, setBusy] = useState(false);

  const handle = useCallback((result: ModAuthResult) => {
    if (!result.ok) {
      setError(result.error);
      if (result.error === "session") setStep({ step: "email" });
      return;
    }
    setError(null);
    const next = result.next;
    if (next.step === "done") {
      setStep({ step: "loading" });
      router.replace(moderatorPaths.queue);
      router.refresh();
    } else {
      setStep(next);
    }
  }, [router]);

  const run = async (action: () => Promise<ModAuthResult>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await action().catch((): ModAuthResult => ({ ok: false, error: "generic" }));
    setBusy(false);
    handle(result);
  };

  useEffect(() => {
    if (initial !== "secondFactor") return;
    let alive = true;
    moderatorSecondFactor()
      .catch((): ModAuthResult => ({ ok: false, error: "generic" }))
      .then((result) => alive && handle(result));
    return () => {
      alive = false;
    };
  }, [initial, handle]);

  const errorText = error
    ? t(`mod.errors.${error}`, { min: moderator.passwordMin })
    : null;

  return (
    <div className="grid min-h-dvh place-items-center bg-page px-4 py-10 text-ink">
      <div className="w-full max-w-[420px] rounded-sheet border border-line bg-sheet px-7 pt-7 pb-6">
        <div className="mb-6 text-[20px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">
          {t("app.name")}
          <small className="mt-[3px] block text-[12px] leading-normal font-bold tracking-normal text-wordmark-sub">
            {t("mod.area")}
          </small>
        </div>

        {step.step === "loading" && <p className="text-[14px] text-muted">{t("mod.signIn.loading")}</p>}

        {step.step === "email" && mode === "signIn" && (
          <EmailForm busy={busy} onSubmit={(email, password) => run(() => moderatorSignIn({ email, password }))} />
        )}

        {step.step === "email" && mode === "welcome" && (
          <Intro title={t("mod.welcome.title")} sub={t("mod.welcome.missingLink")} />
        )}

        {step.step === "invite" && (
          <>
            <Intro title={t("mod.welcome.title")} sub={step.tokenHash ? t("mod.welcome.sub") : t("mod.welcome.missingLink")} />
            {step.tokenHash && (
              <Button className="w-full" disabled={busy} onClick={() => run(() => acceptInvite({ tokenHash: step.tokenHash ?? "" }))}>
                {busy ? t("mod.welcome.busy") : t("mod.welcome.continue")}
              </Button>
            )}
          </>
        )}

        {step.step === "password" && (
          <PasswordForm busy={busy} onSubmit={(password, repeat) => run(() => chooseModeratorPassword({ password, repeat }))} />
        )}

        {step.step === "code" && (
          <CodeForm
            title={t("mod.signIn.codeTitle")}
            sub={t("mod.signIn.codeSub")}
            busy={busy}
            invalid={error === "badCode"}
            onSubmit={(code) => run(() => moderatorVerifyCode({ code }))}
          />
        )}

        {step.step === "setup" && (
          <CodeForm
            title={t("mod.signIn.setupTitle")}
            sub={t("mod.signIn.setupSub")}
            busy={busy}
            invalid={error === "badCode"}
            onSubmit={(code) => run(() => moderatorVerifyCode({ code }))}
          >
            <div className="mb-4 flex flex-col items-center gap-3 rounded-box border border-line bg-surface p-4">
              {/* The QR code is an SVG data URL made by Supabase for this account; next/image cannot load data URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={step.qrCode} alt={t("mod.signIn.qrAlt")} width={176} height={176} className="h-44 w-44" />
              <p className="text-center text-[12.5px] leading-normal text-muted">{t("mod.signIn.secretLabel")}</p>
              <code className="rounded-sm-btn bg-soft px-2.5 py-1.5 font-mono text-[13px] font-bold tracking-[0.06em] break-all select-all">
                {step.secret}
              </code>
            </div>
          </CodeForm>
        )}

        <ErrorLine message={errorText} />

        {(step.step === "code" || step.step === "setup") && (
          <form action={moderatorSignOut} className="mt-1">
            <button type="submit" className="min-h-11 cursor-pointer text-[13.5px] font-bold text-primary">
              {t("mod.signIn.other")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function Intro({ title, sub }: { title: string; sub: string }) {
  return (
    <>
      <h1 className="text-sheet-title">{title}</h1>
      <p className="mt-2 mb-5 text-[14px] leading-[1.5] text-(color:--color-body)">{sub}</p>
    </>
  );
}

function EmailForm({ busy, onSubmit }: { busy: boolean; onSubmit: (email: string, password: string) => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(email, password);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Intro title={t("mod.signIn.title")} sub={t("mod.signIn.sub")} />
      <FieldLabel htmlFor="mod-email">{t("mod.signIn.email")}</FieldLabel>
      <TextInput id="mod-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <FieldLabel htmlFor="mod-password" className="mt-4">
        {t("mod.signIn.password")}
      </FieldLabel>
      <TextInput
        id="mod-password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      <Button type="submit" className="mt-5 w-full" disabled={busy || !email || !password}>
        {busy ? t("mod.signIn.busy") : t("mod.signIn.submit")}
      </Button>
    </form>
  );
}

function PasswordForm({ busy, onSubmit }: { busy: boolean; onSubmit: (password: string, repeat: string) => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(password, repeat);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Intro title={t("mod.welcome.passwordTitle")} sub={t("mod.welcome.passwordSub", { min: moderator.passwordMin })} />
      <FieldLabel htmlFor="mod-new-password">{t("mod.welcome.password")}</FieldLabel>
      <TextInput
        id="mod-new-password"
        type="password"
        autoComplete="new-password"
        minLength={moderator.passwordMin}
        maxLength={moderator.passwordMax}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <FieldLabel htmlFor="mod-repeat-password" className="mt-4">
        {t("mod.welcome.repeat")}
      </FieldLabel>
      <TextInput
        id="mod-repeat-password"
        type="password"
        autoComplete="new-password"
        maxLength={moderator.passwordMax}
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Button type="submit" className="mt-5 w-full" disabled={busy || !password || !repeat}>
        {busy ? t("mod.welcome.saveBusy") : t("mod.welcome.save")}
      </Button>
    </form>
  );
}

function CodeForm({
  title,
  sub,
  busy,
  invalid,
  onSubmit,
  children,
}: {
  title: string;
  sub: string;
  busy: boolean;
  invalid: boolean;
  onSubmit: (code: string) => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const change = (value: string) => {
    setCode(value);
    if (value.length === 6 && !busy) onSubmit(value);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) onSubmit(code);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Intro title={title} sub={sub} />
      {children}
      <CodeInput id="mod-code" value={code} onChange={change} length={6} label={t("mod.signIn.codeLabel")} invalid={invalid} disabled={busy} />
      <Button type="submit" className="mt-5 w-full" disabled={busy || code.length !== 6}>
        {busy ? t("mod.signIn.verifyBusy") : t("mod.signIn.verify")}
      </Button>
    </form>
  );
}
