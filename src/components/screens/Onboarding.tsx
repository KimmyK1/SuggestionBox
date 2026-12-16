"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { type Locale } from "@/config/app";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/components/ui/cn";

/*
 * First visit (brief 5.1): the language step. Since phase 15 the guided tour (youth/Tour.tsx) follows it in place
 * of the four intro cards.
 */

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { t, setLocale } = useI18n();
  const [shown, setShown] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    cardRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, []);

  const chooseLanguage = (locale: Locale) => {
    if (closing.current) return;
    closing.current = true;
    setLocale(locale);
    setShown(false);
    window.setTimeout(onDone, 320);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ob-title"
      className={cn(
        "absolute inset-0 z-30 flex items-center justify-center bg-scrim-ob p-[18px] transition-opacity duration-300",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className={cn(
          "w-full max-w-[340px] outline-none rounded-ob border border-line bg-surface px-5 py-[18px] shadow-(--shadow-ob) dark:bg-sheet",
          "transition-transform duration-[420ms] ease-sheet",
          shown ? "transform-none" : "translate-y-3.5 scale-[0.97]",
        )}
      >
        <div className="flex min-h-[34px] items-center justify-between">
          <span className="text-[17px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">{t("app.name")}</span>
        </div>
        <h2 id="ob-title" className="mt-1 mb-2 text-ob-title text-balance">
          {t("obWel")}
        </h2>
        <p className="mb-[18px] text-[15px] leading-[1.5] text-muted">{t("obLang")}</p>
        {(["sv", "en"] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => chooseLanguage(l)}
            className="mb-2.5 flex w-full cursor-pointer items-center gap-3 rounded-btn border border-line bg-surface p-3.5 text-left text-[16px] leading-normal font-bold text-ink transition-[border-color,background-color,transform] duration-[200ms,200ms,120ms] hover:border-primary active:scale-[0.98]"
          >
            <span className="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-mint text-[12px] font-extrabold text-mint-text">
              {l.toUpperCase()}
            </span>
            <span className="flex-1">{t(`languages.${l}`)}</span>
            <Icon name="chev" size={18} stroke={2.2} />
          </button>
        ))}
      </div>
    </div>
  );
}
