"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import type { TourPage, TourStep } from "./tourSteps";

/*
 * Tour for moderators (phase 15, made longer in phase 16): the first time a moderator opens the area, and again
 * from "Visa guiden igen" in the sidebar, always from the first step. It walks through every part of the area in
 * order (tourSteps.ts) and opens each step's page itself. Each step lights up its first target on the page; while
 * the page loads, the page's sidebar link is lit instead. The moderator area does not load Motion, so the light
 * moves with a CSS transition (none with reduced motion).
 */

type Box = { x: number; y: number; w: number; h: number };

const PAD = 6;
const GAP = 16;
const EDGE = 16;
const CARD_MAX = 360;

/*
 * The step of a tour that is still open, kept outside the component: if the frame is mounted anew while the tour
 * walks between pages (the review pages under /dev each have their own frame), the tour goes on where it was.
 * Only set in the browser, after a step shows; a full page load starts empty.
 */
let carriedStep: number | null = null;

/** Whether a tour was open when the frame was mounted anew. */
export function tourInProgress(): boolean {
  return carriedStep !== null;
}

/** "Visa guiden igen" always starts from the first step. */
export function forgetTourStep(): void {
  carriedStep = null;
}

export function ModTour({
  steps,
  page,
  paths,
  onDone,
}: {
  steps: readonly TourStep[];
  /** The page showing now. */
  page: TourPage | null;
  /** Where each page is; a page without a path is not opened (some review pages under /dev). */
  paths: Partial<Record<TourPage, string>>;
  /** finished: Kom igång on the last step (not Hoppa över or Escape). */
  onDone: (finished: boolean) => void;
}) {
  const { t, dict } = useI18n();
  const router = useRouter();
  const [step, setStep] = useState(() => Math.min(carriedStep ?? 0, steps.length - 1));
  const [box, setBox] = useState<Box | null>(null);
  const [frame, setFrame] = useState({ w: 0, h: 0, card: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const opened = useRef(-1);
  const current = steps[step];
  const last = step === steps.length - 1;
  const done = (finished: boolean) => {
    carriedStep = null;
    onDone(finished);
  };

  useEffect(() => {
    carriedStep = step;
  }, [step]);

  /* Opens the step's page once per step. Everything under the tour is inert, so the page only changes here. */
  useEffect(() => {
    if (opened.current === step) return;
    opened.current = step;
    const href = paths[current.page];
    if (href && page !== current.page) router.push(href);
  }, [step, current.page, page, paths, router]);

  /* Follows the target every frame: the page under it can change (a page loads, the window is resized). */
  useEffect(() => {
    let id = 0;
    let seen = "";
    let scrolled = false;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = () => {
      let el: HTMLElement | null = null;
      for (const key of current.targets) {
        const found = document.querySelector<HTMLElement>(`[data-tour="${key}"]`);
        const r = found?.getBoundingClientRect();
        if (found && r && r.width > 0 && r.height > 0) {
          el = found;
          break;
        }
      }
      let b = el?.getBoundingClientRect();
      // A target further down the page (for example Ändra status in the list) is scrolled into view once.
      if (el && b && !scrolled && el.dataset.tour === current.targets[0] && (b.top < 0 || b.bottom > window.innerHeight)) {
        scrolled = true;
        el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
        b = el.getBoundingClientRect();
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
  }, [current]);

  useEffect(() => {
    cardRef.current?.querySelector<HTMLElement>("[data-tour-next]")?.focus({ preventScroll: true });
  }, [step]);

  const go = (next: number) => {
    if (next < 0) return;
    if (next >= steps.length) done(true);
    else setStep(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done(false);
      else if (e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowLeft") go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* The text goes to the right of the target when there is room (the sidebar links), otherwise below it, or above it. */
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
      if (top + frame.card > frame.h - EDGE && box.y - GAP - frame.card >= EDGE) top = box.y - GAP - frame.card;
    }
    top = Math.min(Math.max(top, EDGE), frame.h - EDGE - frame.card);
    left = Math.min(Math.max(left, EDGE), frame.w - EDGE - width);
  }
  const [title, text] = dict.mod.tour.steps[current.id];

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
              onClick={() => done(false)}
              className="min-h-10 cursor-pointer border-0 bg-transparent px-0.5 py-2 text-[14px] font-semibold text-muted hover:text-ink"
            >
              {t("obSkip")}
            </button>
          </div>
          <div aria-hidden="true" className="mb-3 h-1 overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-soft motion-reduce:transition-none"
              style={{ width: `${((step + 1) / steps.length) * 100}%` }}
            />
          </div>
          <h2 className="mb-1.5 text-[19px] leading-[1.25] font-extrabold tracking-[-0.01em] text-ink">{title}</h2>
          <p id="mod-tour-text" className="mb-4 text-[14.5px] leading-[1.45] text-muted">
            {text}
          </p>
          <div className="flex items-center justify-end gap-1.5">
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
  );
}
