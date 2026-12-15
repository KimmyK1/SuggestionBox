"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { categories, eventColors, sources, type Locale } from "@/config/app";
import { Icon } from "@/components/ui/Icon";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

/*
 * Onboarding overlay (brief 5.1): language step, then steps 1 to 4 with small illustrations.
 * Arrow keys move between steps, Escape closes (not on the language step).
 */

const STEPS = 4;

const catColor = (key: string) => categories.find((c) => c.key === key)?.color ?? "";

/* Skeleton line (.sk). */
function Sk({ w, h = 7, color }: { w: string; h?: number; color?: string }) {
  return <span className="block rounded-full bg-line opacity-90" style={{ width: w, height: h, background: color }} />;
}

/* Small card in the illustrations (.mini). */
function Mini({ children, className, style }: { children: React.ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-input border border-line bg-surface px-3 py-2.5", className)} style={style}>
      {children}
    </div>
  );
}

function Art({ step }: { step: number }) {
  const { t, dict } = useI18n();
  if (step === 1) {
    return (
      <div className="relative h-full w-full">
        <div
          className="absolute top-2.5 left-[calc(50%-70px)] flex h-[120px] w-[118px] -rotate-[7deg] flex-col gap-[7px] rounded-[16px] p-3 opacity-85"
          style={{ background: catColor("sport") }}
        >
          <Sk w="55%" color="rgba(255,255,255,.5)" />
          <Sk w="80%" h={9} color="rgba(255,255,255,.35)" />
        </div>
        <div
          className="absolute top-2.5 left-[calc(50%-40px)] flex h-[120px] w-[118px] flex-col gap-[7px] rounded-[16px] p-3 shadow-(--shadow-art)"
          style={{ background: catColor("transport"), transform: "rotate(8deg) translateX(10px)" }}
        >
          <span className="absolute top-11 left-2.5 -rotate-[10deg] rounded-[7px] border-2 border-swipe-yes bg-white px-1.5 py-[3px] text-[11px] leading-normal font-extrabold tracking-[0.08em] text-swipe-yes">
            {t("yes")}
          </span>
          <Sk w="45%" color="rgba(255,255,255,.5)" />
          <Sk w="85%" h={10} color="rgba(255,255,255,.4)" />
          <Sk w="65%" h={10} color="rgba(255,255,255,.4)" />
          <b className="mt-auto text-[22px] leading-normal font-extrabold text-white">150</b>
        </div>
        <span className="absolute top-1/2 left-1 -mt-4 grid h-8 w-8 place-items-center rounded-full border border-line bg-surface text-red">
          <Icon name="left" size={18} stroke={2.4} />
        </span>
        <span className="absolute top-1/2 right-1 -mt-4 grid h-8 w-8 place-items-center rounded-full border border-line bg-surface text-swipe-yes">
          <Icon name="chev" size={18} stroke={2.4} />
        </span>
      </div>
    );
  }
  if (step === 2) {
    const fg = sources.find((s) => s.key === "fg");
    return (
      <Mini className="w-[200px]">
        <div className="flex items-center gap-2 text-[11px] leading-normal font-semibold text-muted">
          <i className="h-2 w-2 flex-none rounded-full" style={{ background: fg?.color }} />
          {t("sources.fg")}
        </div>
        <Sk w="90%" h={8} color="var(--color-ink)" />
        <Sk w="60%" h={8} color="var(--color-ink)" />
        <div className="h-[18px] rounded-[7px] border border-line" />
        <div className="h-[18px] rounded-[7px] border border-primary bg-primary" />
        <div className="h-[18px] rounded-[7px] border border-line" />
      </Mini>
    );
  }
  if (step === 3) {
    return (
      <div className="flex w-full items-center gap-3.5">
        <span className="grid h-14 w-14 flex-none place-items-center rounded-[18px] bg-primary text-on-primary shadow-(--shadow-bigplus)">
          <Icon name="plus" size={28} stroke={2.4} />
        </span>
        <Mini className="flex-1">
          <div className="flex items-center gap-1.5 text-[10.5px] leading-[1.2] font-bold text-primary">
            <Icon name="spark" size={14} stroke={2} className="flex-none" />
            <span>{t("gp")}</span>
          </div>
          <div className="flex flex-wrap gap-[5px]">
            {(["sport", "kultur", "social"] as const).map((key, i) => {
              const cat = categories.find((c) => c.key === key);
              return (
                <span
                  key={key}
                  style={{ "--cc": cat?.color, "--cc-text": cat?.text } as CSSProperties}
                  className={cn(
                    "rounded-full border px-[9px] py-1 text-[11px] leading-normal font-semibold",
                    i === 1 ? "border-[var(--cc)] bg-[var(--cc)] text-white" : "chip-tint text-on-tint",
                  )}
                >
                  {t(`categories.${key}`)}
                </span>
              );
            })}
          </div>
          <Sk w="85%" h={22} />
        </Mini>
      </div>
    );
  }
  const ev = eventColors[0];
  return (
    <div className="flex w-full items-start gap-3">
      <div
        className="flex h-14 w-[54px] flex-none flex-col items-center justify-center gap-[3px] rounded-date text-date"
        style={{ background: ev.color, color: ev.text }}
      >
        3<small className="text-[10px] leading-none font-bold uppercase" style={{ color: ev.month }}>{dict.months[11]}</small>
      </div>
      <Mini className="flex-1">
        <div className="flex items-center justify-between gap-2">
          <Sk w="40%" h={8} color="var(--color-ink)" />
          <span className="rounded-full bg-indigo-soft px-[7px] py-[3px] text-[10px] leading-normal font-bold whitespace-nowrap text-indigo-tag">
            {t("council")}
          </span>
        </div>
        <Sk w="80%" h={8} color="var(--color-ink)" />
        <div className="mt-2 grid grid-cols-5 gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className={cn("h-1 rounded-full", i < 2 ? "bg-primary" : i === 2 ? "bg-indigo" : "bg-step-todo")}
            />
          ))}
        </div>
      </Mini>
    </div>
  );
}

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { t, dict, setLocale } = useI18n();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(0);
  const [shown, setShown] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(id);
  }, []);

  // After a pointer choice, focus the card itself so no focus ring appears on the next step's
  // first button; after a key press (or on open), focus that button as before.
  const byPointer = useRef(false);
  useEffect(() => {
    const card = cardRef.current;
    const target = byPointer.current ? card : card?.querySelector<HTMLElement>("button");
    target?.focus({ preventScroll: true });
  }, [step]);

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    setShown(false);
    window.setTimeout(onDone, 320);
  };

  const chooseLanguage = (locale: Locale) => {
    setLocale(locale);
    go(1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && step > 0) close();
      else if (e.key === "ArrowRight" && step > 0 && step < STEPS) go(step + 1);
      else if (e.key === "ArrowLeft" && step > 1) go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const body = cn(dir > 0 && "animate-ob-fwd", dir < 0 && "animate-ob-back");
  const [title, text] = step > 0 ? dict.ob[step - 1] : ["", ""];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ob-title"
      onPointerDownCapture={() => {
        byPointer.current = true;
      }}
      onKeyDownCapture={() => {
        byPointer.current = false;
      }}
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
        {step === 0 ? (
          <>
            <div className="flex min-h-[34px] items-center justify-between">
              <span className="text-[17px] leading-none font-extrabold tracking-[-0.02em] text-wordmark">{t("app.name")}</span>
            </div>
            <div key={step} className={body}>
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
          </>
        ) : (
          <>
            <div className="flex min-h-[34px] items-center justify-between">
              <span className="text-[13px] leading-normal font-medium text-muted">{t("obStep", { a: step, b: STEPS })}</span>
              <button
                type="button"
                onClick={close}
                className="min-h-10 cursor-pointer border-0 bg-transparent px-0.5 py-2 text-[14px] leading-normal font-semibold text-muted hover:text-ink"
              >
                {t("obSkip")}
              </button>
            </div>
            <div key={step} className={body}>
              <div className="relative mt-1.5 mb-[18px] flex h-[168px] items-center justify-center overflow-hidden rounded-art bg-mint p-4">
                <Art step={step} />
              </div>
              <h2 id="ob-title" className="mt-1 mb-2 text-ob-title text-balance">
                {title}
              </h2>
              <p className="mb-[18px] text-[15px] leading-[1.5] text-muted">{text}</p>
            </div>
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex gap-1.5" aria-hidden="true">
                {Array.from({ length: STEPS }, (_, i) => (
                  <i
                    key={i}
                    className={cn(
                      "h-[7px] rounded-full transition-[width,background-color] duration-300",
                      i + 1 === step ? "w-5 bg-primary" : "w-[7px] bg-line",
                    )}
                  />
                ))}
              </div>
              <div className="flex gap-1.5">
                {step > 1 && (
                  <Button small variant="secondary" onClick={() => go(step - 1)}>
                    {t("obPrev")}
                  </Button>
                )}
                <Button small onClick={() => (step === STEPS ? close() : go(step + 1))}>
                  {step === STEPS ? t("obGo") : t("obNext")}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
