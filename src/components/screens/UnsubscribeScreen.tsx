"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/config/app";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { unsubscribe } from "@/server/notifications/actions";

/*
 * Avsluta prenumeration (NEW, brief 5.14): one button, no sign-in. Built from the same tokens as the
 * sign-in sheets. "preview" shows a fixed state on the development review page and sends nothing.
 */

export type UnsubscribeState = "ask" | "busy" | "done" | "gone" | "error";

export function UnsubscribeScreen({
  token,
  lang,
  preview,
}: {
  token: string | null;
  lang: Locale | null;
  preview?: UnsubscribeState;
}) {
  const { t, locale, setLocale } = useI18n();
  const [state, setState] = useState<UnsubscribeState>(preview ?? (token ? "ask" : "gone"));

  /* The page opens in the email's language, once. */
  const langApplied = useRef(false);
  useEffect(() => {
    if (langApplied.current) return;
    langApplied.current = true;
    if (!preview && lang && lang !== locale) setLocale(lang);
  }, [preview, lang, locale, setLocale]);

  const press = async () => {
    if (!token || state === "busy" || preview) return;
    setState("busy");
    const result = await unsubscribe({ token }).catch(() => "error" as const);
    setState(result === "ok" ? "done" : result === "gone" ? "gone" : "error");
  };

  return (
    <div className={preview ? "text-ink" : "grid min-h-dvh place-items-center bg-page px-4 py-10 text-ink"}>
      <div className="w-full max-w-[420px] rounded-sheet border border-line bg-sheet px-7 pt-7 pb-6">
        <div className="mb-6 text-[20px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">
          {t("app.name")}
          <small className="mt-[3px] block text-[12px] leading-normal font-bold tracking-normal text-wordmark-sub">
            {t("app.area")}
          </small>
        </div>
        <h1 className="text-sheet-title">{state === "done" ? t("unsubscribe.doneTitle") : t("unsubscribe.title")}</h1>
        <p role="status" className="mt-2 mb-5 text-[14px] leading-[1.5] text-(color:--color-body)">
          {state === "done"
            ? t("unsubscribe.done")
            : state === "gone"
              ? t("unsubscribe.gone")
              : state === "error"
                ? t("unsubscribe.error")
                : t("unsubscribe.intro")}
        </p>
        {(state === "ask" || state === "busy" || state === "error") && token && (
          <Button className="w-full" disabled={state === "busy"} onClick={press}>
            {state === "busy" ? t("unsubscribe.busy") : t("unsubscribe.button")}
          </Button>
        )}
        <Link href="/" className="mt-4 inline-flex min-h-11 items-center text-[14px] font-bold text-primary">
          {t("unsubscribe.toApp")}
        </Link>
      </div>
    </div>
  );
}
