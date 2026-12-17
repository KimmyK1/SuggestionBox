"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

/*
 * Welcome card: a short hello right before the onboarding starts (the language step on a first visit, the guided
 * tour when started again from Settings). It does not explain the features; the onboarding does that.
 * Same card, scrim and entrance as the language step. With reduced motion it appears at once (globals.css).
 */

export function WelcomeCard({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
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

  const start = () => {
    if (closing.current) return;
    closing.current = true;
    setShown(false);
    window.setTimeout(onDone, 320);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
      aria-describedby="welcome-text"
      className={cn(
        "absolute inset-0 z-30 flex items-center justify-center bg-scrim-ob p-[18px] transition-opacity duration-300",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        ref={cardRef}
        className={cn(
          "w-full max-w-[340px] rounded-ob border border-line bg-surface px-5 py-[18px] text-center shadow-(--shadow-ob) dark:bg-sheet",
          "transition-transform duration-[420ms] ease-sheet",
          shown ? "transform-none" : "translate-y-3.5 scale-[0.97]",
        )}
      >
        <h2 id="welcome-title" className="mt-2 text-ob-title text-balance">
          {t("welcome.title")}
        </h2>
        <p className="mt-1 text-[15px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">{t("welcome.place")}</p>
        <p id="welcome-text" className="mt-3 mb-5 text-[15px] leading-[1.5] text-pretty text-muted">
          {t("welcome.text")}
        </p>
        <div className="flex">
          <Button onClick={start}>
            {t("welcome.start")}
          </Button>
        </div>
      </div>
    </div>
  );
}
