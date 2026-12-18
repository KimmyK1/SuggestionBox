"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type PointerEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { animate, m, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, type MotionStyle, type MotionValue } from "motion/react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Tag } from "@/components/ui/Tag";
import { ProgressBar } from "@/components/ui/Bars";
import { cn } from "@/components/ui/cn";
import { categoryOf, inTop, pick, placeName, votesNeeded, type IdeaItem, type Question } from "@/lib/youth";
import { SampleTag } from "./Chrome";
import { useSkips, useSwipeHintSeen } from "./stores";
import { useYouth } from "./YouthContext";

/*
 * Swipe deck (brief 5.2 and 7.7). Physics follow the design file: feedback from 14px, decision at 100px,
 * or a release faster than 0.55 px/ms after 30px.
 * Since phase 14b the card is moved by Motion values (x, y, fade), so a pointer move never renders React:
 * the card follows the finger, tilts with x, shows the Stöd or Hoppa stamp, flies out with the speed of the
 * release, and the card underneath settles into place. The round buttons and the arrow keys play the same
 * path. With reduced motion the card does not tilt, does not fly and does not spring: it fades.
 */

type DeckItem = { kind: "question"; id: string; question: Question } | { kind: "idea"; id: string; idea: IdeaItem };

const TH = 100;
const START = 14;
const FLING_SPEED = 0.55;
const FLING_MIN = 30;
const TAP_MOVE = 6;
const TAP_MS = 400;
/* Tilt per pixel of x, and the most the card turns. */
const TILT = 0.06;
const TILT_MAX = 20;
/* The fly out: the quickest and slowest it may take, and the speed it starts from at least (px/s). */
const FLY_MIN = 0.22;
const FLY_MAX = 0.4;
const FLY_SPEED = 1500;
const BUTTON_FLY = 0.46;
const FADE_ONLY = 0.2;
const EASE_OUT: [number, number, number, number] = [0.2, 0.85, 0.25, 1];

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const strength = (dx: number) => clamp((Math.abs(dx) - START) / (TH - START));

function vibrate() {
  try {
    navigator.vibrate?.(8);
  } catch {
    // Not supported everywhere. Nothing to do.
  }
}

/* The values the top card is drawn from. */
type CardMotion = {
  x: MotionValue<number>;
  y: MotionValue<number>;
  rotate: MotionValue<number>;
  fade: MotionValue<number>;
  yes: MotionValue<number>;
  no: MotionValue<number>;
};

export function SwipeDeck() {
  const { t } = useI18n();
  const { data, covered, voteMode, tab, deckSeen, setDeckSeen, openDetail, signedIn, whenSignedIn, openNewIdea, goTab, voted, live, setVote, toast } =
    useYouth();
  /* "Svara" and a tap on the council card open the New idea sheet linked to the question (brief 5.5). */
  const answer = useCallback(() => openNewIdea(data.councilQuestion?.id ?? null), [data.councilQuestion, openNewIdea]);
  const { skips, skip, clear } = useSkips();
  const [hintSeen, hideHint] = useSwipeHintSeen();
  const reduced = Boolean(useReducedMotion());
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);

  /* The card that is flying out (after a vote or a skip) stays in the deck until it is gone. */
  const [flying, setFlying] = useState<string | null>(null);

  /*
   * Ideas skipped in earlier visits, and ideas the person has voted for, are left out (brief 5.2).
   * Cards passed in this visit stay in the count.
   */
  const items = useMemo<DeckItem[]>(() => {
    const list: DeckItem[] = [];
    if (data.councilQuestion) list.push({ kind: "question", id: `q:${data.councilQuestion.id}`, question: data.councilQuestion });
    for (const idea of data.competing) {
      const passed = deckSeen.includes(idea.id) || flying === idea.id;
      if (!passed && (skips[idea.id] || voted(idea.id))) continue;
      list.push({ kind: "idea", id: idea.id, idea: live(idea) });
    }
    return list;
  }, [data, skips, deckSeen, flying, voted, live]);

  const pos = items.findIndex((item) => !deckSeen.includes(item.id));
  const current = pos >= 0 ? items[pos] : null;
  const next = pos >= 0 ? items[pos + 1] : undefined;

  /*
   * Motion values. Each top card has its own x, y and fade (TopCard), so a new card always starts at rest with
   * nothing left over from the card before. The deck keeps settle (lifts the card underneath into place while the
   * top card flies), rise (where the card underneath is drawn: 0 at rest, 1 where the top card sits) and the pull
   * on each round button.
   */
  const settle = useMotionValue(0);
  const rise = useMotionValue(0);
  const pullYes = useMotionValue(0);
  const pullNo = useMotionValue(0);
  const top = useRef<CardMotion | null>(null);
  const register = useCallback((values: CardMotion) => {
    top.current = values;
  }, []);

  const cardRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const armed = useRef(false);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);
  const later = useCallback((fn: () => void, ms: number) => void timers.current.push(window.setTimeout(fn, ms)), []);

  useMotionValueEvent(settle, "change", (s) => rise.set(Math.max(0.6 * strength(top.current?.x.get() ?? 0), s)));

  /* Every move of the top card: the card underneath, the buttons, and once past the decision line a stamp pop and a tick. */
  const onMove = useCallback(
    (v: number) => {
      const p = strength(v);
      rise.set(Math.max(0.6 * p, settle.get()));
      pullYes.set(v > 0 ? p : 0);
      pullNo.set(v < 0 ? p : 0);
      if (p >= 1 && !armed.current) {
        armed.current = true;
        const box = cardRef.current?.querySelector<HTMLElement>(`.deck-stamp[data-stamp="${v > 0 ? "y" : "n"}"] .deck-stamp-box`);
        if (box && !reducedRef.current) {
          box.classList.remove("pop");
          void box.offsetWidth;
          box.classList.add("pop");
        }
        vibrate();
      }
      if (p < 1) armed.current = false;
    },
    [rise, settle, pullYes, pullNo],
  );

  const springBack = useCallback(() => {
    const mv = top.current;
    if (!mv) return;
    if (reducedRef.current) {
      mv.x.jump(0);
      mv.y.jump(0);
      return;
    }
    // A little overshoot, like the design's cubic-bezier(.3,1.5,.45,1).
    animate(mv.x, 0, { type: "spring", stiffness: 520, damping: 26 });
    animate(mv.y, 0, { type: "spring", stiffness: 520, damping: 30 });
  }, []);

  /*
   * Signed out, a right swipe or "Stöd idén" on an idea springs back and opens sign-in (brief 5.2).
   * Once signed in, the vote is saved and the card flies out (flyRef, because the sign-in finishes later).
   */
  const needsSignIn = (dir: number) => dir > 0 && current?.kind === "idea" && !signedIn;
  const flyRef = useRef<(dir: 1 | -1, speed: number, fromButton: boolean, signedInNow?: boolean) => void>(() => {});
  const currentRef = useRef(current);
  useEffect(() => {
    currentRef.current = current;
  });

  const voteAfterSignIn = useCallback(
    (idea: IdeaItem) => {
      whenSignedIn(() => {
        // Still the card on top: fly it out with the vote. Otherwise only save the vote.
        if (currentRef.current?.id === idea.id) flyRef.current(1, 0, true, true);
        else {
          toast(t("backed", { t: idea.title }));
          void setVote(idea, true);
        }
      });
    },
    [setVote, t, toast, whenSignedIn],
  );

  /* speed: the release speed in px/ms (0 for the buttons and the arrow keys). */
  const fly = useCallback(
    (dir: 1 | -1, speed: number, fromButton: boolean, signedInNow = signedIn) => {
      const mv = top.current;
      if (!current || !mv || busy.current) return;
      const { x, y, fade } = mv;
      busy.current = true;
      hideHint();
      const still = reducedRef.current;

      if (dir > 0 && current.kind === "idea" && !signedInNow) {
        // A short nudge towards the side, back again, then sign-in.
        if (fromButton && !still) {
          animate(x, dir * 40, { duration: 0.14, ease: "easeOut" });
          later(springBack, 140);
        } else springBack();
        busy.current = false;
        voteAfterSignIn(current.idea);
        return;
      }

      const width = deckRef.current?.offsetWidth ?? 360;
      const target = dir * (width * 1.25 + 80);
      let dur: number;
      if (still) {
        dur = FADE_ONLY;
        animate(fade, 0, { duration: dur, ease: "easeOut" });
      } else if (fromButton) {
        // Same path as a swipe: out to the decision line (the stamp shows), then away.
        dur = BUTTON_FLY;
        animate(x, [x.get(), dir * TH * 0.95, target], { duration: dur, times: [0, 0.36, 1], ease: ["easeOut", [0.45, 0, 0.85, 0.5]] });
        animate(y, [y.get(), -6, -42], { duration: dur, times: [0, 0.36, 1], ease: ["easeOut", "easeIn"] });
        animate(fade, [1, 1, 0], { duration: dur, times: [0, 0.55, 1], ease: "easeIn" });
        animate(settle, 1, { duration: dur * 0.7, delay: dur * 0.3, ease: EASE_OUT });
      } else {
        // Momentum: the faster the release, the quicker it goes. The start of the curve keeps the finger's speed.
        const from = x.get();
        const px = Math.max(Math.abs(speed) * 1000, FLY_SPEED);
        dur = Math.max(FLY_MIN, Math.min(FLY_MAX, (2.2 * Math.abs(target - from)) / px));
        animate(x, target, { duration: dur, ease: [0.25, 0.55, 0.35, 1] });
        animate(y, y.get() - 34, { duration: dur, ease: "easeOut" });
        animate(fade, 0, { duration: dur, ease: [0.5, 0, 0.9, 0.4] });
        animate(settle, 1, { duration: dur, ease: EASE_OUT });
      }

      // The card stays in the deck while it flies, also when a skip or a vote would leave it out of the list.
      if (current.kind === "idea") setFlying(current.id);
      if (dir < 0 && current.kind === "idea") skip(current.idea.id);
      if (dir > 0 && current.kind === "idea") {
        // Saved in the background. The toast comes at once, like the design; a failure replaces it with a message.
        toast(t("backed", { t: current.idea.title }));
        void setVote(current.idea, true);
      }
      later(() => {
        // The deck values go back to rest and the next card is drawn in the same task, so no frame shows a mix.
        // The new top card brings its own values, at rest.
        settle.jump(0);
        rise.jump(0);
        pullYes.jump(0);
        pullNo.jump(0);
        armed.current = false;
        flushSync(() => {
          setDeckSeen([...deckSeen, current.id]);
          setFlying(null);
        });
        busy.current = false;
      }, dur * 1000);
    },
    [current, signedIn, springBack, voteAfterSignIn, skip, setVote, toast, t, setDeckSeen, deckSeen, later, hideHint, settle, rise, pullYes, pullNo],
  );
  useEffect(() => {
    flyRef.current = fly;
  }, [fly]);

  /* Pointer handling on the top card. */
  const drag = useRef({ down: false, sx: 0, sy: 0, x0: 0, y0: 0, t0: 0, dx: 0, lx: 0, lt: 0, vx: 0, mx: 0 });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const mv = top.current;
    if (!mv || busy.current || (e.target as HTMLElement).closest("button")) return;
    const { x, y } = mv;
    const c = e.currentTarget;
    const now = performance.now();
    x.stop();
    y.stop();
    // Picks the card up where a spring back left it.
    drag.current = { down: true, sx: e.clientX, sy: e.clientY, x0: e.clientX - x.get(), y0: e.clientY - y.get() / 0.18, t0: now, dx: x.get(), lx: e.clientX, lt: now, vx: 0, mx: 0 };
    c.dataset.lift = "1";
    c.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const mv = top.current;
    if (!d.down || !mv) return;
    d.dx = e.clientX - d.x0;
    d.mx = Math.max(d.mx, Math.abs(e.clientX - d.sx), Math.abs(e.clientY - d.sy));
    const now = performance.now();
    d.vx = ((e.clientX - d.lx) / Math.max(1, now - d.lt)) * 0.6 + d.vx * 0.4;
    d.lx = e.clientX;
    d.lt = now;
    mv.x.set(d.dx);
    mv.y.set((e.clientY - d.y0) * 0.18);
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d.down) return;
    d.down = false;
    delete e.currentTarget.dataset.lift;
    if (d.mx < TAP_MOVE && performance.now() - d.t0 < TAP_MS) {
      springBack();
      if (current?.kind === "idea") openDetail(current.idea);
      else answer();
      return;
    }
    const decided = Math.abs(d.dx) > TH || (Math.abs(d.vx) > FLING_SPEED && Math.abs(d.dx) > FLING_MIN);
    if (decided && !needsSignIn(d.dx)) fly(d.dx > 0 ? 1 : -1, d.vx, false);
    else {
      springBack();
      if (decided && current?.kind === "idea") {
        hideHint();
        voteAfterSignIn(current.idea);
      }
    }
  };

  /* Arrow keys, like the design. Not while a sheet or the guide is open, or while typing. */
  const active = tab === "vote" && voteMode === "deck" && !covered;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [role=radiogroup], [role=tablist]")) return;
      if (e.key === "ArrowRight") fly(1, 0, true);
      if (e.key === "ArrowLeft") fly(-1, 0, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, fly]);


  if (!current) {
    // Nothing left in the deck, or no ideas this month at all.
    const none = data.competing.length === 0 && !data.councilQuestion;
    return none ? (
      <EmptyState
        icon="vote"
        title={t("deckEmptyTitle")}
        body={t("deckEmpty")}
        actions={
          <Button small onClick={() => openNewIdea(null)}>
            {t("writeIdea")}
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon="done"
        title={t("caught")}
        body={t("caughtS")}
        actions={
          <>
            <Button small onClick={() => goTab("vote", "board")}>
              {t("seeBoard")}
            </Button>
            <Button
              small
              variant="secondary"
              onClick={() => {
                clear();
                setDeckSeen([]);
              }}
            >
              {t("restart")}
            </Button>
          </>
        }
      />
    );
  }

  const isQuestion = current.kind === "question";
  return (
    /* The deck has a maximum height and sits in the middle of the free space, so tall phones get no empty card middle. */
    <div className="flex flex-1 flex-col justify-center">
      {!hintSeen && (
        <p className="mb-3 flex flex-none animate-fade items-center justify-center gap-2 text-center text-[13px] leading-[1.35] font-semibold text-muted">
          <Icon name="left" size={16} stroke={2.2} className="flex-none" />
          {t("swipeHint")}
          <Icon name="chev" size={16} stroke={2.2} className="flex-none" />
        </p>
      )}
      {/* The guided tour (phase 15) lights up the card and its buttons together. */}
      <div data-tour="deck" className="flex max-h-[456px] min-h-[346px] flex-1 flex-col">
        <div ref={deckRef} className="deck relative mb-8 max-h-[360px] min-h-[250px] flex-1">
          {next && (
            /* The next card fades up into its place under the top card; rise then lifts it while the top card leaves. */
            <m.div
              key={`u:${next.id}`}
              className="pointer-events-none absolute inset-0"
              initial={{ opacity: 0, y: 18, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.38, ease: EASE_OUT }}
            >
              <DeckCard item={next} under rise={rise} />
            </m.div>
          )}
          <TopCard
            key={`c:${current.id}`}
            item={current}
            register={register}
            onMove={onMove}
            innerRef={cardRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onAnswer={answer}
          />
        </div>
        <div className="flex flex-none items-center justify-center gap-7">
          <RoundButton tone="skip" icon="x" label={t("skip")} onClick={() => fly(-1, 0, true)} pull={pullNo} />
          <p className="min-w-[56px] text-center text-[13px] leading-normal font-semibold text-muted tabular-nums" aria-live="polite">
            {t("of", { a: pos + 1, b: items.length })}
          </p>
          <RoundButton
            tone="yes"
            icon={isQuestion ? "right" : "heart"}
            label={isQuestion ? t("next") : t("backIt")}
            onClick={() => fly(1, 0, true)}
            pull={pullYes}
          />
        </div>
      </div>
    </div>
  );
}

/*
 * The top card with its own motion values, fresh for every card. x and y follow the finger or the fly out; the
 * tilt and the two stamps are read from x. With reduced motion the card does not tilt.
 */
function TopCard({
  register,
  onMove,
  ...props
}: Omit<CardProps, "motion" | "under" | "rise"> & { register: (values: CardMotion) => void; onMove: (x: number) => void }) {
  const still = Boolean(useReducedMotion());
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const fade = useMotionValue(1);
  const rotate = useTransform(x, (v) => (still ? 0 : Math.max(-TILT_MAX, Math.min(TILT_MAX, v * TILT))));
  const yes = useTransform(x, (v) => (v > 0 ? strength(v) : 0));
  const no = useTransform(x, (v) => (v < 0 ? strength(v) : 0));
  const values = useMemo<CardMotion>(() => ({ x, y, rotate, fade, yes, no }), [x, y, rotate, fade, yes, no]);
  useLayoutEffect(() => register(values), [register, values]);
  useMotionValueEvent(x, "change", onMove);
  return <DeckCard {...props} motion={values} />;
}

/*
 * Large round icon button under the deck (phase 14b). The label is for screen readers and the tooltip.
 * pull: how far the card is dragged towards this button's side; the button grows a little with it (phase 14b, step 2).
 */
function RoundButton({
  tone,
  icon,
  label,
  onClick,
  pull,
}: {
  tone: "skip" | "yes";
  icon: IconName;
  label: string;
  onClick: () => void;
  pull: MotionValue<number>;
}) {
  const scale = useTransform(pull, (p) => 1 + 0.14 * p);
  return (
    <m.span className="flex-none" style={{ scale }}>
      <RoundButtonInner tone={tone} icon={icon} label={label} onClick={onClick} />
    </m.span>
  );
}

function RoundButtonInner({ tone, icon, label, onClick }: { tone: "skip" | "yes"; icon: IconName; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "grid h-16 w-16 flex-none cursor-pointer place-items-center rounded-full border",
        "transition-[transform,background-color] duration-150 active:scale-90",
        tone === "skip"
          ? "border-line-strong bg-surface text-swipe-skip shadow-(--shadow-toggle) dark:text-red"
          : "border-transparent bg-primary text-on-primary shadow-(--shadow-plus) hover:bg-primary-hover",
      )}
    >
      <Icon name={icon} size={tone === "skip" ? 26 : 28} stroke={2.4} />
    </button>
  );
}

type CardProps = {
  item: DeckItem;
  /* The card underneath: drawn from rise, no stamps, not interactive. */
  under?: boolean;
  rise?: MotionValue<number>;
  /* The top card: drawn from the deck's motion values. */
  motion?: CardMotion;
  innerRef?: Ref<HTMLDivElement>;
  onAnswer?: () => void;
} & Pick<HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel">;

function DeckCard({ item, under, rise, motion, innerRef, onAnswer, ...pointer }: CardProps) {
  const { t, tp, locale } = useI18n();
  const { data } = useYouth();
  const fallback = useMotionValue(0);
  const r = rise ?? fallback;
  const underY = useTransform(r, (v) => 12 * (1 - v));
  const underScale = useTransform(r, (v) => 0.95 + 0.05 * v);
  const base =
    "deck-card absolute inset-0 flex flex-col rounded-card border p-[22px] cursor-grab active:cursor-grabbing " +
    "transition-shadow duration-[250ms]";
  const cls = `${base} ${under ? "deck-under" : "shadow-(--shadow-card) data-[lift]:shadow-(--shadow-card-drag)"}`;
  /* Motion style: the top card follows x, y, rotate and fade; the card underneath follows rise (opacity in CSS, --rise). */
  const moving = under
    ? ({ y: underY, scale: underScale, "--rise": r } as MotionStyle)
    : motion
      ? { x: motion.x, y: motion.y, rotate: motion.rotate, opacity: motion.fade }
      : {};

  if (item.kind === "question") {
    const q = item.question;
    const label = q.daysLeft === null ? t("councilAsks") : `${t("councilAsks")} · ${tp("daysLeft", q.daysLeft)}`;
    return (
      <m.div
        ref={innerRef}
        data-kind="question"
        aria-hidden={under || undefined}
        style={moving}
        className={`${cls} border-q-bg bg-q-bg text-q-text`}
        {...pointer}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.28] px-2.5 py-[5px] text-[12px] leading-normal font-bold whitespace-nowrap text-q-label">
            <Icon name="users-round" size={14} className="flex-none" />
            {label}
          </span>
          <SampleTag isSeed={q.isSeed} onColour />
        </div>
        <h2 className="deck-title mt-5 mb-2 shrink-0 text-q-card-title text-balance">{pick(q.title, locale)}</h2>
        <p className="text-[14px] leading-[1.45] text-q-body">{t("councilCardBody")}</p>
        <div className="mt-auto pt-4">
          <Button small tabIndex={under ? -1 : undefined} onClick={onAnswer}>
            {t("answer")}
          </Button>
        </div>
        {motion && <Fx yes={t("nx")} no={t("no")} motion={motion} />}
      </m.div>
    );
  }

  const idea = item.idea;
  const cat = categoryOf(idea.category);
  const place = placeName(idea.place, locale);
  const counted = idea.cycle?.counted ?? 0;
  const lead = Math.max(1, data.cycle.leaderVotes);
  return (
    <m.div
      ref={innerRef}
      data-kind="idea"
      aria-hidden={under || undefined}
      style={{ ...moving, "--cc": cat.color, background: "var(--cc)" } as MotionStyle}
      className={`${cls} border-transparent text-white`}
      {...pointer}
    >
      {/* Category badge (phase 18, plan Z5): decorative, the category tag carries the name. */}
      <span
        aria-hidden="true"
        className="absolute top-[18px] right-[18px] grid h-[54px] w-[54px] place-items-center rounded-full bg-glass-tag text-white"
      >
        <Icon name={cat.icon} size={27} stroke={1.9} />
      </span>
      <div className="flex flex-wrap items-center gap-1.5 pr-16">
        <Tag tone="category" onColour icon={cat.icon} iconSize={14}>
          {t(`categories.${idea.category}`)}
        </Tag>
        {place && (
          <Tag tone="category" onColour className="inline-flex items-center gap-1">
            <Icon name="pin" size={13} stroke={2.2} />
            {place}
          </Tag>
        )}
        {idea.cycle && !idea.isSeed && (
          <Tag tone="category" onColour>
            {t("rankM", { n: idea.cycle.rank })}
          </Tag>
        )}
        <SampleTag isSeed={idea.isSeed} onColour />
      </div>
      <h2 className="deck-title mt-5 shrink-0 text-q-card-title text-balance">{idea.title}</h2>
      <div className="mt-auto pt-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-vote tabular-nums">{counted}</div>
            <span className="text-[13px] leading-normal font-semibold">{t(counted === 1 ? "votesWord_one" : "votesWord_other")}</span>
          </div>
          <span className="pb-px text-right text-[13px] leading-[1.3] font-semibold">
            {idea.isSeed ? t("sampleNoTop") : inTop(idea, data.cycle) ? t("inTop") : tp("needs", votesNeeded(idea, data.cycle))}
          </span>
        </div>
        <ProgressBar onColour value={counted / lead} className="mb-0!" />
      </div>
      {motion && <Fx yes={t("yes")} no={t("no")} motion={motion} />}
    </m.div>
  );
}

/*
 * Drag feedback: a tint and a stamp for each side ("✓ STÖD" and "✕ HOPPA"), faded in by how far the card is dragged.
 * Opacity and scale only, each on its own layer, so they stay cheap on older tablets.
 */
function Fx({ yes, no, motion }: { yes: string; no: string; motion: CardMotion }) {
  const yesStamp = useTransform(motion.yes, (p) => Math.min(1, p * 1.4));
  const noStamp = useTransform(motion.no, (p) => Math.min(1, p * 1.4));
  const yesScale = useTransform(motion.yes, (p) => 0.85 + 0.15 * p);
  const noScale = useTransform(motion.no, (p) => 0.85 + 0.15 * p);
  return (
    <>
      <m.div className="deck-tint" data-tint="y" style={{ opacity: motion.yes }} />
      <m.div className="deck-tint" data-tint="n" style={{ opacity: motion.no }} />
      <m.div className="deck-stamp" data-stamp="y" aria-hidden="true" style={{ opacity: yesStamp, scale: yesScale, rotate: -9 }}>
        <span className="deck-stamp-box">
          <Icon name="check" size={20} stroke={2.8} />
          {yes}
        </span>
      </m.div>
      <m.div className="deck-stamp" data-stamp="n" aria-hidden="true" style={{ opacity: noStamp, scale: noScale, rotate: 9 }}>
        <span className="deck-stamp-box">
          <Icon name="x" size={18} stroke={2.8} />
          {no}
        </span>
      </m.div>
    </>
  );
}
