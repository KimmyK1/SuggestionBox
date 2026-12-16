"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

/*
 * Short tour for moderators (phase 15): four steps the first time a moderator opens the area, and again from
 * "Visa guiden igen" in the sidebar. Each step lights up its target (data-tour="..."), or the first fallback that is
 * on the page: the Dubbletter tab only exists on Kö, so that step falls back to the Kö link. The moderator area
 * does not load Motion, so the light moves with a CSS transition (none with reduced motion).
 */

const steps: readonly (readonly string[])[] = [
  ["mod-queue"],
  ["mod-duplicates", "mod-queue"],
  ["mod-ideas"],
  ["mod-top"],
];

type Box = { x: number; y: number; w: number; h: number };

const PAD = 6;
const GAP = 16;
const EDGE = 16;
const CARD_MAX = 360;

export function ModTour({ onDone }: { onDone: () => void }) {
  const { t, dict } = useI18n();
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [frame, setFrame] = useState({ w: 0, h: 0, card: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const last = step === steps.length - 1;

  /* Follows the target every frame: the page under it can change (Kö loads, the window is resized). */
  useEffect(() => {
    let id = 0;
    let seen = "";
    const tick = () => {
      let b: DOMRect | undefined;
      for (const key of steps[step]) {
        const r = document.querySelector<HTMLElement>(`[data-tour="${key}"]`)?.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) {
          b = r;
          break;
        }
      }
      const next = b ? { x: b.left - PAD, y: b.top - PAD, w: b.width + PAD * 2, h: b.height + PAD * 2 } : null;
      const card = cardRef.current?.offsetHeight ?? 0;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const key = [w, h, card, next ? [next.x, next.y, next.w, next.h] : "-"].flat().join("|");
      if (key !== seen) {
        seen = key;
        setBox(next);
        setFrame({ w, h, card });
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [step]);

  useEffect(() => {
    cardRef.current?.querySelector<HTMLElement>("[data-tour-next]")?.focus({ preventScroll: true });
  }, [step]);

  const go = (next: number) => {
    if (next < 0) return;
    if (next >= steps.length) onDone();
    else setStep(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
      else if (e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowLeft") go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* The text goes to the right of the target when there is room (the sidebar links), otherwise below it. */
  const width = Math.min(CARD_MAX, frame.w - EDGE * 2);
  let top = (frame.h - frame.card) / 2;
  let left = (frame.w - width) / 2;
  if (box) {
    if (frame.w - (box.x + box.w) - GAP - EDGE >= width) {
      left = box.x + box.w + GAP;
      top = box.y + box.h / 2 - frame.card / 2;
    } else {
      left = box.x;
      top = box.y + box.h + GAP;
    }
    top = Math.min(Math.max(top, EDGE), frame.h - EDGE - frame.card);
    left = Math.min(Math.max(left, EDGE), frame.w - EDGE - width);
  }
  const [title, text] = dict.mod.tour.steps[step];

  return (
    <div className="fixed inset-0 z-50 animate-fade">
      {/* Takes every click, so nothing underneath reacts during the tour. */}
      <div aria-hidden="true" className="absolute inset-0" />
      {box ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[14px] transition-[left,top,width,height] duration-300 ease-soft motion-reduce:transition-none"
          style={{
            left: box.x,
            top: box.y,
            width: box.w,
            height: box.h,
            boxShadow: "0 0 0 3px var(--color-primary), 0 0 0 200vmax var(--color-scrim-tour)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-scrim-tour" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("mod.tour.label")}
        aria-describedby="mod-tour-text"
        className={cn("absolute", frame.card === 0 && "opacity-0")}
        style={{ top, left, width }}
      >
        <div key={step} className="animate-fade rounded-ob border border-line bg-surface px-5 pt-3 pb-4 shadow-(--shadow-ob)">
          <div className="flex min-h-[34px] items-center justify-between">
            <span className="text-[13px] font-medium text-muted">{t("obStep", { a: step + 1, b: steps.length })}</span>
            <button
              type="button"
              onClick={onDone}
              className="min-h-10 cursor-pointer border-0 bg-transparent px-0.5 py-2 text-[14px] font-semibold text-muted hover:text-ink"
            >
              {t("obSkip")}
            </button>
          </div>
          <h2 className="mb-1.5 text-[19px] leading-[1.25] font-extrabold tracking-[-0.01em] text-ink">{title}</h2>
          <p id="mod-tour-text" className="mb-4 text-[14.5px] leading-[1.45] text-muted">
            {text}
          </p>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex gap-1.5" aria-hidden="true">
              {steps.map((_, i) => (
                <i key={i} className={cn("h-[7px] rounded-full", i === step ? "w-5 bg-primary" : "w-[7px] bg-line")} />
              ))}
            </div>
            <div className="flex gap-1.5">
              {step > 0 && (
                <Button small variant="secondary" onClick={() => go(step - 1)}>
                  {t("obPrev")}
                </Button>
              )}
              <Button small data-tour-next onClick={() => go(step + 1)}>
                {last ? t("obGo") : t("obNext")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
