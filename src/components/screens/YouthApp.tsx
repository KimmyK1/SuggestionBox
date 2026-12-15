"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/i18n/I18nProvider";
import type { IdeaItem, Question, YouthData } from "@/lib/youth";
import { AppHeader, BottomNav, Sheet, Toast } from "@/components/youth/Chrome";
import { useOnboarded } from "@/components/youth/stores";
import {
  YouthContext,
  locationFromPath,
  pathFor,
  routes,
  type Tab,
  type VoteMode,
  type YouthContextValue,
} from "@/components/youth/YouthContext";
import { Onboarding } from "./Onboarding";
import { SettingsSheet } from "./SettingsSheet";
import { VoteScreen } from "./VoteScreen";
import { QuestionsScreen } from "./QuestionsScreen";
import { EventsScreen } from "./EventsScreen";
import { MineScreen } from "./MineScreen";
import { IdeaDetailSheet } from "./IdeaDetailSheet";
import { QuestionSheet } from "./QuestionSheet";

/*
 * The youth app shell: header, the four tabs, bottom navigation, sheets, toast and onboarding.
 * Mobile: fills the viewport. Desktop: a centred 430px column on the page background (brief 7.5).
 */

type SheetState =
  | { kind: "detail"; idea: IdeaItem; pushed: boolean }
  | { kind: "question"; question: Question }
  | { kind: "settings" };

const SHEET_MS = 380;
const TOAST_MS = 2000;

export function YouthApp({ data, children }: { data: YouthData; children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const [initial] = useState(() => locationFromPath(pathname) ?? { tab: "vote" as Tab, mode: "deck" as VoteMode });
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [voteMode, setVoteMode] = useState<VoteMode>(initial.mode);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toastState, setToastState] = useState({ message: "", on: false });
  const [deckSeen, setDeckSeen] = useState<readonly string[]>([]);
  const [eventFocus, setEventFocus] = useState<string | null>(null);
  const [onboarded, setOnboarded] = useOnboarded();
  const [replay, setReplay] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const sheetRef = useRef<SheetState | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const closeTimer = useRef(0);
  const toastTimer = useRef(0);

  const showOnboarding = !onboarded || replay;

  const showSheet = useCallback((next: SheetState) => {
    window.clearTimeout(closeTimer.current);
    if (!sheetRef.current) returnFocus.current = document.activeElement as HTMLElement | null;
    sheetRef.current = next;
    setSheet(next);
    setSheetOpen(false);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setSheetOpen(true);
        rootRef.current?.querySelector<HTMLElement>("[role=dialog] [data-autofocus]")?.focus({ preventScroll: true });
      }),
    );
  }, []);

  /* Slides the sheet out, then removes it. */
  const hideSheet = useCallback(() => {
    if (!sheetRef.current) return;
    sheetRef.current = null;
    setSheetOpen(false);
    returnFocus.current?.focus({ preventScroll: true });
    returnFocus.current = null;
    closeTimer.current = window.setTimeout(() => setSheet(null), SHEET_MS);
  }, []);

  const closeSheet = useCallback(() => {
    const current = sheetRef.current;
    if (current?.kind === "detail") {
      if (current.pushed) {
        // The detail added a history entry. Going back closes it (see the popstate listener).
        window.history.back();
        return;
      }
      window.history.replaceState(null, "", pathFor(tab, voteMode));
    }
    hideSheet();
  }, [hideSheet, tab, voteMode]);

  const openDetail = useCallback(
    (idea: IdeaItem, options?: { fromUrl?: boolean }) => {
      const pushed = !options?.fromUrl;
      if (pushed) window.history.pushState(null, "", routes.idea(idea.shortId));
      showSheet({ kind: "detail", idea, pushed });
    },
    [showSheet],
  );

  const goTab = useCallback(
    (next: Tab, mode?: VoteMode) => {
      const nextMode = mode ?? voteMode;
      const path = pathFor(next, nextMode);
      if (window.location.pathname !== path) window.history.pushState(null, "", path);
      if (next !== tab) mainRef.current?.scrollTo({ top: 0 });
      setTab(next);
      setVoteMode(nextMode);
    },
    [tab, voteMode],
  );

  const openEvent = useCallback(
    (eventId: string) => {
      // The detail's history entry (/i/...) becomes /events, so Back returns to where the detail was opened from.
      window.history.replaceState(null, "", pathFor("events", voteMode));
      returnFocus.current = null;
      hideSheet();
      if (tab !== "events") mainRef.current?.scrollTo({ top: 0 });
      setTab("events");
      setEventFocus(eventId);
    },
    [hideSheet, tab, voteMode],
  );
  const clearEventFocus = useCallback(() => setEventFocus(null), []);

  const toast = useCallback((message: string) => {
    window.clearTimeout(toastTimer.current);
    setToastState({ message, on: true });
    toastTimer.current = window.setTimeout(() => setToastState((s) => ({ ...s, on: false })), TOAST_MS);
  }, []);

  /* Phase 3 opens the sign-in sheet here (brief 5.6). Until then there is no account to sign in with. */
  const requireSignIn = useCallback(() => {}, []);

  const replayOnboarding = useCallback(() => {
    hideSheet();
    window.setTimeout(() => setReplay(true), 250);
  }, [hideSheet]);

  /* Back and forward buttons: follow the URL. */
  useEffect(() => {
    const onPop = () => {
      const path = window.location.pathname;
      const loc = locationFromPath(path);
      if (loc) {
        setTab(loc.tab);
        setVoteMode(loc.mode);
        if (sheetRef.current?.kind === "detail") hideSheet();
        return;
      }
      const shortId = path.startsWith("/i/") ? decodeURIComponent(path.slice(3)) : null;
      if (shortId && !sheetRef.current) {
        const all = [...data.competing, ...data.madeIt, ...data.notNow];
        const idea = all.find((i) => i.shortId === shortId);
        if (idea) showSheet({ kind: "detail", idea, pushed: true });
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [data, hideSheet, showSheet]);

  /* Escape closes the open sheet (the onboarding overlay handles its own keys). */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && sheetRef.current && !showOnboarding) closeSheet();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeSheet, showOnboarding]);

  useEffect(
    () => () => {
      window.clearTimeout(closeTimer.current);
      window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const covered = Boolean(sheet) || showOnboarding;
  const openQuestions = data.polls.filter((q) => !q.closed).length;

  const value = useMemo<YouthContextValue>(
    () => ({
      data,
      signedIn: false,
      tab,
      voteMode,
      goTab,
      covered,
      openDetail,
      openQuestion: (question) => showSheet({ kind: "question", question }),
      openSettings: () => showSheet({ kind: "settings" }),
      openEvent,
      eventFocus,
      clearEventFocus,
      closeSheet,
      toast,
      requireSignIn,
      replayOnboarding,
      deckSeen,
      setDeckSeen,
    }),
    [data, tab, voteMode, goTab, covered, openDetail, showSheet, openEvent, eventFocus, clearEventFocus, closeSheet, toast, requireSignIn, replayOnboarding, deckSeen],
  );

  return (
    <YouthContext.Provider value={value}>
      <div className="flex min-h-dvh justify-center bg-page">
        <div ref={rootRef} className="relative flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-bg text-ink">
          <div inert={covered} className="contents">
            <AppHeader onSettings={value.openSettings} />
            <main ref={mainRef} className="no-scrollbar flex flex-1 flex-col overflow-x-hidden overflow-y-auto px-5 pt-4 pb-5">
              {tab === "vote" && <VoteScreen />}
              {tab === "questions" && <QuestionsScreen />}
              {tab === "events" && <EventsScreen />}
              {tab === "mine" && <MineScreen />}
            </main>
            <BottomNav tab={tab} openQuestions={openQuestions} onTab={(next) => goTab(next)} onAdd={requireSignIn} />
          </div>
          <Toast message={toastState.message} on={toastState.on} />
          {sheet && (
            <Sheet
              open={sheetOpen}
              full={sheet.kind !== "settings"}
              onClose={closeSheet}
              label={sheet.kind === "settings" ? t("settings") : sheet.kind === "detail" ? sheet.idea.title : t("nav.questions")}
            >
              {sheet.kind === "detail" && <IdeaDetailSheet idea={sheet.idea} />}
              {sheet.kind === "question" && <QuestionSheet question={sheet.question} />}
              {sheet.kind === "settings" && <SettingsSheet />}
            </Sheet>
          )}
          {showOnboarding && (
            <Onboarding
              onDone={() => {
                setOnboarded(true);
                setReplay(false);
              }}
            />
          )}
          {children}
        </div>
      </div>
    </YouthContext.Provider>
  );
}
