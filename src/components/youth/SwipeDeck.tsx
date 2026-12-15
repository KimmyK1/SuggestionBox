"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type PointerEvent, type Ref } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Tag } from "@/components/ui/Tag";
import { ProgressBar } from "@/components/ui/Bars";
import { categoryOf, inTop, pick, placeName, votesNeeded, type IdeaItem, type Question } from "@/lib/youth";
import { SampleTag } from "./Chrome";
import { useSkips } from "./stores";
import { useYouth } from "./YouthContext";

/*
 * Swipe deck (brief 5.2 and 7.7). Physics follow the design file exactly:
 * feedback from 14px, decision at 100px, or a release faster than 0.55 px/ms after 30px.
 * The drag is applied straight to the card element (no React render per pointer move).
 */

type DeckItem = { kind: "question"; id: string; question: Question } | { kind: "idea"; id: string; idea: IdeaItem };

const TH = 100;
const START = 14;
const FLING_SPEED = 0.55;
const FLING_MIN = 30;
const TAP_MOVE = 6;
const TAP_MS = 400;

const clamp = (v: number) => Math.max(0, Math.min(1, v));

function vibrate() {
  try {
    navigator.vibrate?.(8);
  } catch {
    // Not supported everywhere. Nothing to do.
  }
}

export function SwipeDeck() {
  const { t } = useI18n();
  const { data, covered, voteMode, tab, deckSeen, setDeckSeen, openDetail, signedIn, whenSignedIn, openNewIdea, goTab, voted, live, setVote, toast } =
    useYouth();
  /* "Svara" and a tap on the council card open the New idea sheet linked to the question (brief 5.5). */
  const answer = useCallback(() => openNewIdea(data.councilQuestion?.id ?? null), [data.councilQuestion, openNewIdea]);
  const { skips, skip, clear } = useSkips();

  /* The card that is flying out after a vote stays in the deck until it is gone. */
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

  const cardRef = useRef<HTMLDivElement>(null);
  const underRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const armed = useRef(false);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);
  const later = useCallback((fn: () => void, ms: number) => void timers.current.push(window.setTimeout(fn, ms)), []);

  /* Tint, stamp and the card underneath, for a drag of dx pixels. Returns the strength 0 to 1. */
  const feedback = useCallback((dx: number, withUnder: boolean) => {
    const c = cardRef.current;
    if (!c) return 0;
    const p = clamp((Math.abs(dx) - START) / (TH - START));
    const dir = dx > 0 ? "r" : "l";
    if (Math.abs(dx) > 2) c.dataset.dir = dir;
    const tint = c.querySelector<HTMLElement>(".deck-tint");
    const on = c.querySelector<HTMLElement>(`.deck-stamp[data-stamp="${dir === "r" ? "y" : "n"}"]`);
    const off = c.querySelector<HTMLElement>(`.deck-stamp[data-stamp="${dir === "r" ? "n" : "y"}"]`);
    if (tint) tint.style.opacity = String(p);
    if (on) {
      on.style.opacity = String(clamp(p * 1.4));
      on.style.transform = `scale(${0.85 + 0.15 * p}) rotate(var(--r))`;
    }
    if (off) off.style.opacity = "0";
    const u = underRef.current;
    if (withUnder && u) {
      u.style.transform = `translateY(${12 - 12 * p * 0.6}px) scale(${0.95 + 0.03 * p})`;
      u.style.opacity = String(0.7 + 0.2 * p);
    }
    if (p >= 1 && !armed.current && on) {
      armed.current = true;
      on.classList.remove("pop");
      void on.offsetWidth;
      on.classList.add("pop");
      vibrate();
    }
    if (p < 1) armed.current = false;
    return p;
  }, []);

  const resetFx = useCallback((smooth: boolean) => {
    const c = cardRef.current;
    if (!c) return;
    c.querySelectorAll<HTMLElement>(".deck-tint, .deck-stamp").forEach((n) => {
      n.style.transition = smooth ? "opacity .3s, transform .3s" : "";
      n.style.opacity = "0";
    });
    armed.current = false;
  }, []);

  const springBack = useCallback(() => {
    const c = cardRef.current;
    if (!c) return;
    c.style.transition = "transform .55s cubic-bezier(.3,1.5,.45,1)";
    c.style.transform = "";
    resetFx(true);
    const u = underRef.current;
    if (u) {
      u.style.transition = "transform .45s cubic-bezier(.2,.8,.2,1), opacity .45s";
      u.style.transform = "";
      u.style.opacity = "";
    }
  }, [resetFx]);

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

  const fly = useCallback(
    (dir: 1 | -1, speed: number, fromButton: boolean, signedInNow = signedIn) => {
      const c = cardRef.current;
      if (!c || !current || busy.current) return;
      busy.current = true;
      const blocked = dir > 0 && current.kind === "idea" && !signedInNow;

      const go = () => {
        if (blocked) {
          springBack();
          busy.current = false;
          voteAfterSignIn(current.idea);
          return;
        }
        feedback(dir * TH * 1.2, false);
        const dur = Math.max(0.3, 0.46 - Math.abs(speed) * 0.1);
        c.style.transition = `transform ${dur}s cubic-bezier(.25,.6,.3,1), opacity ${dur}s ease-in`;
        c.style.transform = `translate(${dir * 460}px, -30px) rotate(${dir * 24}deg)`;
        c.style.opacity = "0";
        const u = underRef.current;
        if (u) {
          u.classList.remove("deck-in");
          u.style.transition = "transform .42s cubic-bezier(.2,.85,.25,1), opacity .42s";
          u.style.transform = "none";
          u.style.opacity = "1";
        }
        if (dir < 0 && current.kind === "idea") skip(current.idea.id);
        if (dir > 0 && current.kind === "idea") {
          // Saved in the background. The toast comes at once, like the design; a failure replaces it with a message.
          setFlying(current.id);
          toast(t("backed", { t: current.idea.title }));
          void setVote(current.idea, true);
        }
        later(() => {
          busy.current = false;
          setDeckSeen([...deckSeen, current.id]);
          setFlying(null);
        }, dur * 1000);
      };

      if (fromButton) {
        c.querySelectorAll<HTMLElement>(".deck-tint, .deck-stamp").forEach((n) => (n.style.transition = "opacity .16s, transform .16s"));
        c.style.transition = "transform .16s cubic-bezier(.3,.7,.4,1)";
        c.style.transform = `translateX(${dir * 22}px) rotate(${dir * 2.5}deg)`;
        feedback(dir * TH, true);
        later(go, 170);
      } else go();
    },
    [current, signedIn, springBack, feedback, voteAfterSignIn, skip, setVote, toast, t, setDeckSeen, deckSeen, later],
  );
  useEffect(() => {
    flyRef.current = fly;
  }, [fly]);

  /* Pointer handling on the top card. */
  const drag = useRef({ down: false, x0: 0, y0: 0, t0: 0, dx: 0, dy: 0, lx: 0, lt: 0, vx: 0, mx: 0 });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (busy.current || (e.target as HTMLElement).closest("button")) return;
    const c = e.currentTarget;
    const now = performance.now();
    drag.current = { down: true, x0: e.clientX, y0: e.clientY, t0: now, dx: 0, dy: 0, lx: e.clientX, lt: now, vx: 0, mx: 0 };
    c.style.transition = "none";
    c.dataset.lift = "1";
    c.querySelectorAll<HTMLElement>(".deck-tint, .deck-stamp").forEach((n) => (n.style.transition = ""));
    const u = underRef.current;
    if (u) {
      u.classList.remove("deck-in");
      u.style.transition = "none";
    }
    c.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d.down) return;
    d.dx = e.clientX - d.x0;
    d.dy = e.clientY - d.y0;
    d.mx = Math.max(d.mx, Math.abs(d.dx), Math.abs(d.dy));
    const now = performance.now();
    d.vx = ((e.clientX - d.lx) / Math.max(1, now - d.lt)) * 0.6 + d.vx * 0.4;
    d.lx = e.clientX;
    d.lt = now;
    e.currentTarget.style.transform = `translate(${d.dx}px, ${d.dy * 0.18}px) rotate(${d.dx * 0.07}deg)`;
    feedback(d.dx, true);
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d.down) return;
    d.down = false;
    delete e.currentTarget.dataset.lift;
    if (d.mx < TAP_MOVE && performance.now() - d.t0 < TAP_MS) {
      e.currentTarget.style.transform = "";
      resetFx(false);
      if (current?.kind === "idea") openDetail(current.idea);
      else answer();
      return;
    }
    const decided = Math.abs(d.dx) > TH || (Math.abs(d.vx) > FLING_SPEED && Math.abs(d.dx) > FLING_MIN);
    if (decided && !needsSignIn(d.dx)) fly(d.dx > 0 ? 1 : -1, d.vx, false);
    else {
      springBack();
      if (decided && current?.kind === "idea") voteAfterSignIn(current.idea);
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
    return (
      <div className="flex flex-1 animate-fade flex-col items-center justify-center gap-2.5 p-5 text-center">
        <h3 className="text-[22px] leading-normal font-extrabold">{t("caught")}</h3>
        <p className="text-[13px] font-medium text-muted">{t("caughtS")}</p>
        <div className="mt-2 flex gap-2">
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
          <Button small onClick={() => goTab("vote", "board")}>
            {t("seeBoard")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="deck relative mb-4 min-h-[260px] flex-1">
        {next && <DeckCard key={`u:${next.id}`} item={next} under innerRef={underRef} />}
        <DeckCard
          key={`c:${current.id}`}
          item={current}
          innerRef={cardRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onAnswer={answer}
        />
      </div>
      <div className="flex flex-none gap-2.5">
        <Button variant="secondary" onClick={() => fly(-1, 0, true)}>
          {t("skip")}
        </Button>
        <Button onClick={() => fly(1, 0, true)}>{current.kind === "question" ? t("next") : t("backIt")}</Button>
      </div>
      <p className="mt-2.5 flex-none text-center text-[12px] leading-normal font-semibold text-muted" aria-live="polite">
        {t("of", { a: pos + 1, b: items.length })}
      </p>
    </>
  );
}

type CardProps = {
  item: DeckItem;
  under?: boolean;
  innerRef: Ref<HTMLDivElement>;
  onAnswer?: () => void;
} & Pick<HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel">;

function DeckCard({ item, under, innerRef, onAnswer, ...pointer }: CardProps) {
  const { t, tp, locale } = useI18n();
  const { data } = useYouth();
  const base =
    "deck-card absolute inset-0 flex flex-col rounded-card border p-[22px] cursor-grab active:cursor-grabbing " +
    "transition-shadow duration-[250ms]";
  const cls = `${base} ${under ? "deck-under deck-in" : "shadow-(--shadow-card) data-[lift]:shadow-(--shadow-card-drag)"}`;

  if (item.kind === "question") {
    const q = item.question;
    const label = q.daysLeft === null ? t("councilAsks") : `${t("councilAsks")} · ${tp("daysLeft", q.daysLeft)}`;
    return (
      <div
        ref={innerRef}
        data-kind="question"
        aria-hidden={under || undefined}
        className={`${cls} border-q-bg bg-q-bg text-q-text`}
        {...pointer}
      >
        <span className="text-[13px] leading-normal font-bold text-q-label">{label}</span>
        <h2 className="deck-title mt-4 mb-2 shrink-0 text-q-card-title text-balance">{pick(q.title, locale)}</h2>
        <p className="text-[14px] leading-[1.45] text-q-body">{t("councilCardBody")}</p>
        <SampleTag isSeed={q.isSeed} onColour className="mt-3 self-start" />
        <div className="mt-auto">
          <Button small tabIndex={under ? -1 : undefined} onClick={onAnswer}>
            {t("answer")}
          </Button>
        </div>
        <Fx yes={t("nx")} no={t("no")} />
      </div>
    );
  }

  const idea = item.idea;
  const cat = categoryOf(idea.category);
  const place = placeName(idea.place, locale);
  const counted = idea.cycle?.counted ?? 0;
  const lead = Math.max(1, data.cycle.leaderVotes);
  return (
    <div
      ref={innerRef}
      data-kind="idea"
      aria-hidden={under || undefined}
      style={{ "--cc": cat.color, background: "var(--cc)" } as CSSProperties}
      className={`${cls} border-transparent text-white`}
      {...pointer}
    >
      <div className="flex items-center justify-between gap-2">
        <Tag tone="category" onColour>
          {t(`categories.${idea.category}`)}
        </Tag>
        {idea.cycle && <span className="text-[13px] leading-normal font-semibold">{t("rankM", { n: idea.cycle.rank })}</span>}
      </div>
      <h2 className="deck-title mt-4 mb-2 shrink-0 text-card-title text-balance">{idea.title}</h2>
      {place && (
        <div className="flex items-center gap-1.5 text-[14px] leading-normal font-medium">
          <Icon name="pin" size={16} />
          {place}
        </div>
      )}
      <SampleTag isSeed={idea.isSeed} onColour className="mt-3 self-start" />
      <div className="mt-auto">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-vote tabular-nums">{counted}</div>
            <span className="text-[13px] leading-normal font-medium">{t(counted === 1 ? "votesWord_one" : "votesWord_other")}</span>
          </div>
          <span className="text-[13px] leading-normal font-medium">
            {inTop(idea, data.cycle) ? t("inTop") : tp("needs", votesNeeded(idea, data.cycle))}
          </span>
        </div>
        <ProgressBar onColour value={counted / lead} />
        <span className="flex items-center gap-1 text-[13px] leading-normal font-semibold">
          {t("tapMore")}
          <Icon name="chev" size={16} stroke={2.2} />
        </span>
      </div>
      <Fx yes={t("yes")} no={t("no")} />
    </div>
  );
}

function Fx({ yes, no }: { yes: string; no: string }) {
  return (
    <>
      <div className="deck-tint" />
      <div className="deck-stamp" data-stamp="y" aria-hidden="true">
        <Icon name="check" size={20} stroke={2.8} />
        {yes}
      </div>
      <div className="deck-stamp" data-stamp="n" aria-hidden="true">
        <Icon name="x" size={18} stroke={2.8} />
        {no}
      </div>
    </>
  );
}
