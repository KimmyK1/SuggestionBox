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
  acceptRecovery,
  chooseModeratorPassword,
  moderatorSecondFactor,
  moderatorSignIn,
  moderatorSignOut,
  moderatorVerifyCode,
  recoveryVerifyCode,
  requestPasswordReset,
  resetModeratorPassword,
} from "@/server/moderator/authActions";

/*
 * Moderator sign-in, welcome and new password (NEW, brief 5.15, decision P6-2). One component for the three pages,
 * because they share the two-factor steps: sign-in is email and password, then the code (or setting up the
 * authenticator app the first time). The welcome page starts with the invite link and choosing a password.
 * "Glömt lösenord" sends a reset link; the new password page asks for the code first when two-step verification
 * is set up, then the new password, and then the person signs in again.
 */

type Step =
  | { step: "email" }
  | { step: "invite"; tokenHash: string | null }
  | { step: "password" }
  | { step: "loading" }
  | { step: "forgot" }
  | { step: "forgotSent" }
  | { step: "reset"; tokenHash: string | null }
  | { step: "resetDone" }
  | Exclude<SecondFactorStep, { step: "password" } | { step: "done" } | { step: "resetDone" }>;

export function ModeratorSignInScreen({
  mode,
  initial,
  tokenHash,
}: {
  mode: "signIn" | "welcome" | "reset";
  /** "secondFactor": a password session without the second factor, for example after a reload. */
  initial: "email" | "secondFactor" | "invite" | "reset" | "forgot";
  tokenHash?: string | null;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [step, setStep] = useState<Step>(
    initial === "secondFactor"
      ? { step: "loading" }
      : initial === "invite"
        ? { step: "invite", tokenHash: tokenHash ?? null }
        : initial === "reset"
          ? { step: "reset", tokenHash: tokenHash ?? null }
          : initial === "forgot"
            ? { step: "forgot" }
            : { step: "email" },
  );
  const [error, setError] = useState<ModAuthError | null>(null);
  const [busy, setBusy] = useState(false);

  const handle = useCallback((result: ModAuthResult) => {
    if (!result.ok) {
      setError(result.error);
      if (result.error === "session") setStep({ step: "email" });
      if (result.error === "badReset") setStep({ step: "reset", tokenHash: null });
      return;
    }
    setError(null);
    const next = result.next;
    if (next.step === "resetDone") {
      setStep({ step: "resetDone" });
    } else if (next.step === "done") {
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
          <>
            <EmailForm busy={busy} onSubmit={(email, password) => run(() => moderatorSignIn({ email, password }))} />
            <button
              type="button"
              className="mt-2 min-h-11 cursor-pointer text-[13.5px] font-bold text-primary"
              onClick={() => {
                setError(null);
                setStep({ step: "forgot" });
              }}
            >
              {t("mod.signIn.forgot")}
            </button>
          </>
        )}

        {step.step === "forgot" && (
          <ForgotForm
            busy={busy}
            onSubmit={async (email) => {
              if (busy) return;
              setBusy(true);
              setError(null);
              const result = await requestPasswordReset({ email, locale }).catch(() => ({ ok: false as const, error: "generic" as const }));
              setBusy(false);
              if (result.ok) setStep({ step: "forgotSent" });
              else setError(result.error);
            }}
            onBack={() => {
              setError(null);
              setStep({ step: "email" });
            }}
          />
        )}

        {step.step === "forgotSent" && (
          <>
            <Intro title={t("mod.forgot.sentTitle")} sub={t("mod.forgot.sent")} />
            <p className="mb-4 text-[13.5px] leading-normal text-muted">{t("mod.forgot.lostBoth")}</p>
            <BackLink onClick={() => setStep({ step: "email" })} label={t("mod.forgot.back")} />
          </>
        )}

        {step.step === "reset" && (
          <>
            <Intro title={t("mod.reset.title")} sub={step.tokenHash ? t("mod.reset.sub") : t("mod.reset.missingLink")} />
            {step.tokenHash ? (
              <Button className="w-full" disabled={busy} onClick={() => run(() => acceptRecovery({ tokenHash: step.tokenHash ?? "" }))}>
                {busy ? t("mod.reset.busy") : t("mod.reset.continue")}
              </Button>
            ) : (
              <a href={moderatorPaths.login} className="inline-flex min-h-11 items-center text-[14px] font-bold text-primary">
                {t("mod.reset.toSignIn")}
              </a>
            )}
          </>
        )}

        {step.step === "resetDone" && (
          <>
            <Intro title={t("mod.reset.doneTitle")} sub={t("mod.reset.done")} />
            <a
              href={moderatorPaths.login}
              className="inline-flex min-h-[52px] w-full items-center justify-center rounded-btn bg-primary p-3.5 text-btn text-on-primary"
            >
              {t("mod.reset.toSignIn")}
            </a>
          </>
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
          <PasswordForm
            busy={busy}
            reset={mode === "reset"}
            onSubmit={(password, repeat) =>
              run(() => (mode === "reset" ? resetModeratorPassword({ password, repeat }) : chooseModeratorPassword({ password, repeat })))
            }
          />
        )}

        {step.step === "code" && (
          <CodeForm
            title={t("mod.signIn.codeTitle")}
            sub={mode === "reset" ? t("mod.reset.codeSub") : t("mod.signIn.codeSub")}
            busy={busy}
            invalid={error === "badCode"}
            onSubmit={(code) => run(() => (mode === "reset" ? recoveryVerifyCode({ code }) : moderatorVerifyCode({ code })))}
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
              {/* Always on white, so an authenticator app can read it in dark mode too (phase 17). */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={step.qrCode} alt={t("mod.signIn.qrAlt")} width={176} height={176} className="h-48 w-48 rounded-sm-btn bg-white p-2" />
              <p className="text-center text-[12.5px] leading-normal text-muted">{t("mod.signIn.secretLabel")}</p>
              <code className="rounded-sm-btn bg-soft px-2.5 py-1.5 font-mono text-[13px] font-bold tracking-[0.06em] break-all select-all">
                {step.secret}
              </code>
            </div>
          </CodeForm>
        )}

        <ErrorLine message={errorText} />

        {(step.step === "code" || step.step === "setup") && mode !== "reset" && (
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

function BackLink({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="min-h-11 cursor-pointer text-[13.5px] font-bold text-primary">
      {label}
    </button>
  );
}

function ForgotForm({ busy, onSubmit, onBack }: { busy: boolean; onSubmit: (email: string) => void; onBack: () => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim()) onSubmit(email);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Intro title={t("mod.forgot.title")} sub={t("mod.forgot.sub")} />
      <FieldLabel htmlFor="mod-forgot-email">{t("mod.signIn.email")}</FieldLabel>
      <TextInput id="mod-forgot-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <Button type="submit" className="mt-5 w-full" disabled={busy || !email.trim()}>
        {busy ? t("mod.forgot.busy") : t("mod.forgot.submit")}
      </Button>
      <div className="mt-2">
        <BackLink onClick={onBack} label={t("mod.forgot.back")} />
      </div>
    </form>
  );
}

function PasswordForm({
  busy,
  reset = false,
  onSubmit,
}: {
  busy: boolean;
  /** Glömt lösenord: other heading, same rules. */
  reset?: boolean;
  onSubmit: (password: string, repeat: string) => void;
}) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(password, repeat);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Intro
        title={reset ? t("mod.reset.title") : t("mod.welcome.passwordTitle")}
        sub={reset ? t("mod.reset.passwordSub", { min: moderator.passwordMin }) : t("mod.welcome.passwordSub", { min: moderator.passwordMin })}
      />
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
        {busy ? t(reset ? "mod.reset.saveBusy" : "mod.welcome.saveBusy") : t(reset ? "mod.reset.save" : "mod.welcome.save")}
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
