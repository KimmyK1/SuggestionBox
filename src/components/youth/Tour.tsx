"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { m, useReducedMotion } from "motion/react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { EASE_SOFT } from "@/components/motion/Appear";

/*
 * Guided tour (phase 15): after the language step, one thing at a time is lit up with a short text and Nästa.
 * The targets carry data-tour="..." (the swipe deck with its buttons, the + button and three tabs). A target that is
 * not on screen (an empty deck) only dims the app and shows the text in the middle.
 * Arrow keys move between steps, Escape skips. With reduced motion the light jumps instead of gliding.
 */

export const tourTargets = ["deck", "add", "questions", "events", "mine"] as const;

type Box = { x: number; y: number; w: number; h: number; r: number };

/* Room around each target. */
const PAD = { deck: 8, add: 4, questions: 4, events: 4, mine: 4 } as const;
const GAP = 12;
const EDGE = 12;
const CARD_MAX = 340;

const glide = { type: "spring", stiffness: 420, damping: 42, mass: 1 } as const;
const jump = { duration: 0 } as const;

export function Tour({ rootRef, onDone }: { rootRef: RefObject<HTMLDivElement | null>; onDone: () => void }) {
  const { t, dict } = useI18n();
  const still = Boolean(useReducedMotion());
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [frame, setFrame] = useState({ w: 0, h: 0, card: 0 });
  const [leaving, setLeaving] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const last = step === tourTargets.length - 1;
  const target = tourTargets[step];

  /* Follows the target every frame while the tour is open: tabs slide in and the deck settles after a change. */
  useEffect(() => {
    let id = 0;
    let seen = "";
    const tick = () => {
      const root = rootRef.current;
      if (root) {
        const r = root.getBoundingClientRect();
        const b = root.querySelector<HTMLElement>(`[data-tour="${target}"]`)?.getBoundingClientRect();
        const pad = PAD[target];
        const next =
          b && b.width > 0 && b.height > 0
            ? {
                x: b.left - r.left - pad,
                y: b.top - r.top - pad,
                w: b.width + pad * 2,
                h: b.height + pad * 2,
                /* The + button is round; the deck has the card's corners. */
                r: target === "add" ? (b.width + pad * 2) / 2 : target === "deck" ? 28 : 16,
              }
            : null;
        const card = cardRef.current?.offsetHeight ?? 0;
        const key = [r.width, r.height, card, next ? [next.x, next.y, next.w, next.h] : "-"].flat().join("|");
        if (key !== seen) {
          seen = key;
          setBox(next);
          setFrame({ w: r.width, h: r.height, card });
        }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [rootRef, target]);

  /* The main button of each step gets focus, so Enter moves on. */
  useEffect(() => {
    cardRef.current?.querySelector<HTMLElement>("[data-tour-next]")?.focus({ preventScroll: true });
  }, [step]);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    setLeaving(true);
    window.setTimeout(onDone, still ? 0 : 240);
  };

  const go = (next: number) => {
    if (next < 0) return;
    if (next >= tourTargets.length) finish();
    else setStep(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowLeft") go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* The text goes on the side of the target with room; when neither side has room it overlaps, kept on screen. */
  const width = Math.min(CARD_MAX, Math.max(0, frame.w - 32));
  let top = (frame.h - frame.card) / 2;
  let left = (frame.w - width) / 2;
  if (box) {
    const below = frame.h - (box.y + box.h) - GAP - EDGE;
    const above = box.y - GAP - EDGE;
    if (below >= frame.card) top = box.y + box.h + GAP;
    else if (above >= frame.card) top = box.y - GAP - frame.card;
    else top = below >= above ? frame.h - EDGE - frame.card : EDGE;
    left = Math.min(Math.max(box.x + box.w / 2 - width / 2, 16), frame.w - 16 - width);
  }
  const [title, text] = dict.tour[step];

  return (
    <m.div
      className="absolute inset-0 z-30"
      initial={{ opacity: 0 }}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ duration: 0.24, ease: "easeOut" }}
    >
      {/* Takes every tap, so nothing underneath reacts during the tour. */}
      <div aria-hidden="true" className="absolute inset-0" />
      {box ? (
        <m.div
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{ boxShadow: "0 0 0 3px var(--color-primary), 0 0 0 200vmax var(--color-scrim-tour)" }}
          initial={false}
          animate={{ left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.r }}
          transition={still ? jump : glide}
        />
      ) : (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-scrim-tour" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        /* Transparent (not hidden) until measured, so Nästa can take focus from the first frame. */
        className={cn("absolute", frame.card === 0 && "opacity-0")}
        style={{ top, left, width }}
      >
        <m.div
          key={step}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: EASE_SOFT }}
          className="rounded-ob border border-line bg-surface px-[18px] pt-3 pb-4 shadow-(--shadow-ob) dark:bg-sheet"
        >
          <div className="flex min-h-[34px] items-center justify-between">
            <span className="text-[13px] leading-normal font-medium text-muted">
              {t("obStep", { a: step + 1, b: tourTargets.length })}
            </span>
            <button
              type="button"
              onClick={finish}
              className="min-h-10 cursor-pointer border-0 bg-transparent px-0.5 py-2 text-[14px] leading-normal font-semibold text-muted hover:text-ink"
            >
              {t("obSkip")}
            </button>
          </div>
          <h2 id="tour-title" className="mb-1.5 text-[19px] leading-[1.25] font-extrabold tracking-[-0.01em] text-balance text-ink">
            {title}
          </h2>
          <p id="tour-text" className="mb-4 text-[14.5px] leading-[1.45] text-muted">
            {text}
          </p>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex gap-1.5" aria-hidden="true">
              {tourTargets.map((key, i) => (
                <i
                  key={key}
                  className={cn(
                    "h-[7px] rounded-full transition-[width,background-color] duration-300",
                    i === step ? "w-5 bg-primary" : "w-[7px] bg-line",
                  )}
                />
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
        </m.div>
      </div>
    </m.div>
  );
}
