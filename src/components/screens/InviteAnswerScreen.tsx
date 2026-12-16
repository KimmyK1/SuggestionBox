"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { inviteWhen } from "@/lib/email";
import type { InviteLink, InviteView, RsvpAnswer } from "@/lib/events";
import { answerInvite } from "@/server/events/actions";

/*
 * Svara på inbjudan (NEW, brief 5.14, plan Q1-8): the page the Ja and Nej links in an invite email open.
 * No sign-in. The answer from the link is the main button; the other answer is offered as a text button.
 * Built from the same tokens as the unsubscribe page. "preview" shows a fixed state on the review page.
 */

export type InviteAnswerState = "ask" | "busy" | "done" | "used" | "expired" | "gone" | "error";

export function InviteAnswerScreen({
  link,
  view,
  failed = false,
  lang,
  preview,
}: {
  link: InviteLink | null;
  view: InviteView;
  failed?: boolean;
  lang: Locale | null;
  preview?: { state: InviteAnswerState; saved?: RsvpAnswer };
}) {
  const { t, locale, setLocale } = useI18n();
  const initial: InviteAnswerState = failed ? "error" : !link || !view ? "gone" : view.state === "ok" ? "ask" : view.state;
  const [state, setState] = useState<InviteAnswerState>(preview?.state ?? initial);
  const [saved, setSaved] = useState<RsvpAnswer | null>(preview?.saved ?? null);

  /* The page opens in the email's language, once. */
  const langApplied = useRef(false);
  useEffect(() => {
    if (langApplied.current) return;
    langApplied.current = true;
    if (!preview && lang && lang !== locale) setLocale(lang);
  }, [preview, lang, locale, setLocale]);

  const press = async (answer: RsvpAnswer) => {
    if (!link || state === "busy" || preview) return;
    setState("busy");
    const result = await answerInvite({ token: link.token, answer, signature: link.signatures[answer] }).catch(
      () => ({ ok: false, error: "error" }) as const,
    );
    if (result.ok) {
      setSaved(result.answer);
      setState("done");
    } else setState(result.error === "invalid" ? "gone" : result.error);
  };

  const answerWord = (a: RsvpAnswer) => (a === "yes" ? t("invite.answerYes") : t("invite.answerNo"));
  const title = view ? (locale === "en" && view.titleEn ? view.titleEn : view.title) : null;
  const message =
    state === "done"
      ? `${saved === "no" ? t("invite.doneNo") : t("invite.doneYes")} ${t("invite.change")}`
      : state === "used"
        ? t("invite.used")
        : state === "expired"
          ? t("invite.expired")
          : state === "gone"
            ? t("invite.gone")
            : state === "error"
              ? t("invite.error")
              : t("invite.intro");
  const showEvent = view && title && state !== "gone";
  const main = link?.answer ?? "yes";
  const other: RsvpAnswer = main === "yes" ? "no" : "yes";

  return (
    <div className={preview ? "text-ink" : "grid min-h-dvh place-items-center bg-page px-4 py-10 text-ink"}>
      <div className="w-full max-w-[420px] rounded-sheet border border-line bg-sheet px-7 pt-7 pb-6">
        <div className="mb-6 text-[20px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">
          {t("app.name")}
          <small className="mt-[3px] block text-[12px] leading-normal font-bold tracking-normal text-wordmark-sub">{t("app.area")}</small>
        </div>
        <h1 className="text-sheet-title">{t("invite.title")}</h1>
        {showEvent && (
          <div className="mt-4 rounded-list border border-line bg-surface px-4 py-3.5">
            <h2 className="text-list-title">{title}</h2>
            <p className="mt-1 text-[14px] leading-normal font-medium text-muted">{inviteWhen(locale, view.startsAt, view.endsAt)}</p>
            {view.place && <p className="text-[14px] leading-normal font-medium text-muted">{view.place}</p>}
            {view.answer && state !== "done" && (
              <p className="mt-2 text-[13px] leading-normal font-semibold text-primary">{t("invite.current", { answer: answerWord(view.answer) })}</p>
            )}
          </div>
        )}
        <p role="status" className="mt-4 mb-5 text-[14px] leading-[1.5] text-(color:--color-body)">
          {message}
        </p>
        {(state === "ask" || state === "busy") && link && (
          <>
            <Button className="w-full" disabled={state === "busy"} onClick={() => press(main)}>
              {state === "busy" ? t("invite.busy") : main === "yes" ? t("invite.yes") : t("invite.no")}
            </Button>
            <button
              type="button"
              disabled={state === "busy"}
              onClick={() => press(other)}
              className="mt-2 inline-flex min-h-11 w-full cursor-pointer items-center justify-center text-[14px] font-bold text-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t("invite.other", { answer: answerWord(other) })}
            </button>
          </>
        )}
        <Link href="/events" className="mt-2 inline-flex min-h-11 items-center text-[14px] font-bold text-primary">
          {t("invite.toApp")}
        </Link>
      </div>
    </div>
  );
}
