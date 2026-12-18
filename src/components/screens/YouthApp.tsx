"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useI18n } from "@/i18n/I18nProvider";
import type { EventItem, IdeaItem, Question, YouthData } from "@/lib/youth";
import type { RsvpAnswer, RsvpResult } from "@/lib/events";
import type { Viewer } from "@/lib/auth";
import { cancelConsent, signOut as signOutAction } from "@/server/auth/actions";
import { AppHeader, BottomNav, SharedWarning, Sheet, Toast } from "@/components/youth/Chrome";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { TabPane } from "@/components/motion/Appear";
import { celebrate, installCelebrations } from "@/components/motion/celebrate";
import { useSharedSession, writeHiddenCookie } from "@/components/youth/useSharedSession";
import { useOnboarded, useTourSeen } from "@/components/youth/stores";
import { Tour } from "@/components/youth/Tour";
import { useSheetLayer } from "@/components/youth/useSheetLayer";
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
import { WelcomeCard } from "./WelcomeCard";
import { onboardingStep } from "@/components/youth/onboardingFlow";
import { sharedEndForgets } from "@/lib/sharedDevice";
import { SettingsSheet } from "./SettingsSheet";
import { VoteScreen } from "./VoteScreen";
import { QuestionsScreen } from "./QuestionsScreen";
import { EventsScreen } from "./EventsScreen";
import { MineScreen } from "./MineScreen";
import { IdeaDetailSheet } from "./IdeaDetailSheet";
import { QuestionSheet } from "./QuestionSheet";
import { SignInSheet } from "./SignInSheet";
import { CodeSheet } from "./CodeSheet";
import { ConsentSheet } from "./ConsentSheet";
import { NotifySheet } from "./NotifySheet";
import { PrivacySheet } from "./PrivacySheet";
import { DeleteAccountSheet } from "./DeleteAccountSheet";
import { NewIdeaSheet } from "./NewIdeaSheet";
import { DeleteIdeaSheet } from "./DeleteIdeaSheet";
import { ReportSheet } from "./ReportSheet";
import { emptyDraft, type IdeaDraft, type MyIdea } from "@/lib/ideas";
import { signedOutViewer } from "@/lib/auth";
import { getMyIdeas } from "@/server/ideas/actions";
import { castVote, removeVote } from "@/server/votes/actions";
import { answerQuestion } from "@/server/posts/actions";
import { setRsvp } from "@/server/events/actions";
import { questionBadge, withLocalAnswer, type AnswerInput, type AnswerResult, type LocalAnswers } from "@/lib/posts";
import { hasVoted, pendingOverrides, withOwnVote, type VoteOverrides, type VoteResult } from "@/lib/votes";

/*
 * The youth app shell: header, the four tabs, bottom navigation, sheets, toast and onboarding.
 * Mobile: fills the viewport. Desktop: a centred 430px column on the page background (brief 7.5).
 */

type SheetState =
  | { kind: "detail"; idea: IdeaItem; pushed: boolean }
  | { kind: "question"; question: Question }
  | { kind: "settings" }
  /** n: a new sheet every time it opens, so the confirmation of the last post is gone. */
  | { kind: "create"; n: number };

/* Sheets that slide up over the open sheet (or over the tabs): the sign-in flow (brief 5.6), the Settings pages
 * and the confirmation before deleting an own idea. */
type TopState =
  | { kind: "signin"; email: string }
  | { kind: "code"; email: string }
  | { kind: "consent" }
  | { kind: "privacy" }
  /** Email switches (brief 5.14). first: right after the consent screen; closing it finishes the sign-in. */
  | { kind: "notify"; first: boolean }
  | { kind: "delete" }
  | { kind: "deleteIdea"; idea: MyIdea }
  | { kind: "report"; idea: IdeaItem };

const TOAST_MS = 2000;
/* After a vote the deck and Topplista are loaded again, once the person stops voting for a moment. */
const REFRESH_AFTER_VOTE_MS = 1200;

/* sessionStorage flag: a shared sign-in just ended, show "Du är utloggad." after the reload. */
const SIGNED_OUT_FLAG = "hmo.signedOut";

export function YouthApp({ data, viewer: initialViewer, children }: { data: YouthData; viewer: Viewer; children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const [initial] = useState(() => locationFromPath(pathname) ?? { tab: "vote" as Tab, mode: "deck" as VoteMode });
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [voteMode, setVoteMode] = useState<VoteMode>(initial.mode);
  const [toastState, setToastState] = useState({ message: "", on: false });
  const [deckSeen, setDeckSeen] = useState<readonly string[]>([]);
  const [eventFocus, setEventFocus] = useState<string | null>(null);
  const [onboarded, setOnboarded] = useOnboarded();
  const [tourSeen, setTourSeen] = useTourSeen();
  const [replay, setReplay] = useState(false);
  /* The welcome card was passed for this run of the onboarding (not saved: it shows again whenever the onboarding starts). */
  const [welcomed, setWelcomed] = useState(false);
  const [viewer, setViewer] = useState<Viewer>(initialViewer);
  /* New idea draft: kept when the sheet closes or sign-in comes in between, cleared once posted (brief 5.5). */
  const [draft, setDraft] = useState<IdeaDraft>(emptyDraft);
  const createCount = useRef(0);
  const [myIdeas, setMyIdeas] = useState<MyIdea[] | null>(null);
  const [myIdeasFailed, setMyIdeasFailed] = useState(false);
  const myIdeasLoading = useRef(false);

  /*
   * Votes (brief 5.2, 5.4). The loaded data says which ideas the person has voted for; votes changed in this visit
   * are shown at once and kept until loaded data agrees with them.
   */
  const serverVoted = useMemo<ReadonlySet<string>>(() => new Set(data.votedIds), [data.votedIds]);
  const [votes, setVotes] = useState<{ base: ReadonlySet<string>; over: VoteOverrides }>({ base: serverVoted, over: {} });
  if (votes.base !== serverVoted) setVotes({ base: serverVoted, over: pendingOverrides(serverVoted, votes.over) });
  const voteOverrides = votes.base === serverVoted ? votes.over : pendingOverrides(serverVoted, votes.over);
  const refreshTimer = useRef(0);
  /* Poll answers sent in this visit (brief 5.10), shown at once and kept until the loaded data has them. */
  const [localAnswers, setLocalAnswers] = useState<LocalAnswers>({});
  /* Event answers given in this visit (brief 5.11), shown at once. */
  const [rsvpOver, setRsvpOver] = useState<Readonly<Record<string, RsvpAnswer>>>({});

  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const toastTimer = useRef(0);
  /* The action that waits for sign-in (later phases), run once signed in. */
  const pendingAction = useRef<(() => void) | null>(null);

  const base = useSheetLayer<SheetState>(rootRef, "base");
  const top = useSheetLayer<TopState>(rootRef, "top");
  const { show: showSheet, hide: hideSheet, ref: baseRef } = base;
  const { show: showTop, hide: hideTop, ref: topRef } = top;

  /* The welcome card and language step of a first visit can cover an open sheet; Escape leaves it alone then. */
  const showOnboarding = !onboarded;
  const viewerRef = useRef(viewer);
  /* finishSignIn, for closeTop (defined before it). */
  const finishRef = useRef<((next: Viewer) => void) | null>(null);
  /* Opened from the "Ändra inställningar" link in an email: the Notiser sheet waits for sign-in. */
  const notifyPending = useRef(false);

  /* Closes the top sheet. Leaving the consent screen signs out (and deletes an account that never gave consent). */
  const closeTop = useCallback(() => {
    const current = topRef.current;
    if (current?.kind === "notify" && current.first) {
      finishRef.current?.(viewerRef.current);
      return;
    }
    if (current?.kind === "consent") {
      setViewer((v) => ({ ...v, needsConsent: false, maskedEmail: null }));
      setMyIdeas(null); // the list belongs to the person who was signed in
      void cancelConsent();
    }
    pendingAction.current = null;
    hideTop();
  }, [hideTop, topRef]);

  const closeSheet = useCallback(() => {
    if (topRef.current) {
      closeTop();
      return;
    }
    const current = baseRef.current;
    if (current?.kind === "detail") {
      if (current.pushed) {
        // The detail added a history entry. Going back closes it (see the popstate listener).
        window.history.back();
        return;
      }
      window.history.replaceState(null, "", pathFor(tab, voteMode));
    }
    hideSheet();
  }, [baseRef, closeTop, hideSheet, tab, topRef, voteMode]);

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
    (eventId: string, options?: { fromUrl?: boolean }) => {
      // The detail's history entry (/i/...) becomes /events, so Back returns to where the detail was opened from.
      // A shared link (/events/[id]) keeps its address.
      if (!options?.fromUrl) window.history.replaceState(null, "", pathFor("events", voteMode));
      hideSheet({ restoreFocus: false });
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

  /*
   * Sign-in gate (brief 5.6). Signed in: runs the action. Signed out: opens the sign-in sheet over whatever is open
   * (or the consent screen if the code was entered but consent is missing). Closing it, or signing in, slides it away
   * and focus goes back to the button that was pressed.
   */
  useEffect(() => {
    viewerRef.current = viewer;
  }, [viewer]);
  const whenSignedIn = useCallback(
    (action?: () => void) => {
      const v = viewerRef.current;
      if (v.signedIn) {
        action?.();
        return;
      }
      pendingAction.current = action ?? null;
      showTop(v.needsConsent ? { kind: "consent" } : { kind: "signin", email: "" });
    },
    [showTop],
  );
  const requireSignIn = useCallback(() => whenSignedIn(), [whenSignedIn]);

  const finishSignIn = useCallback(
    (next: Viewer) => {
      setViewer(next);
      setMyIdeas(null); // the list belongs to the person who was signed in
      setLocalAnswers({});
      setRsvpOver({});
      viewerRef.current = next;
      if (next.needsConsent) {
        showTop({ kind: "consent" });
        return;
      }
      const action = pendingAction.current;
      pendingAction.current = null;
      notifyPending.current = false;
      hideTop();
      toast(t("auth.signedInToast"));
      router.refresh(); // the deck and the vote buttons depend on who is signed in
      action?.();
    },
    [hideTop, router, showTop, t, toast],
  );

  useEffect(() => {
    finishRef.current = finishSignIn;
  }, [finishSignIn]);

  /* After the consent screen (first sign-in): ask about emails once (brief 5.14), then finish signing in. */
  const consentAccepted = useCallback(
    (next: Viewer) => {
      setViewer(next);
      viewerRef.current = next;
      // The link from an email would open the same sheet again afterwards.
      if (notifyPending.current) pendingAction.current = null;
      showTop({ kind: "notify", first: true });
    },
    [showTop],
  );

  const openNotifications = useCallback(
    () => whenSignedIn(() => showTop({ kind: "notify", first: false })),
    [showTop, whenSignedIn],
  );

  /* "Ändra inställningar" in an email links to /?notiser=1: open Notiser (after sign-in if needed). */
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("notiser")) return;
    url.searchParams.delete("notiser");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    notifyPending.current = !viewerRef.current.signedIn;
    openNotifications();
  }, [openNotifications]);

  /*
   * Ends a shared-device sign-in (plan U4): Logga ut, inactivity or the app hidden too long. The device forgets
   * everything personal from the visit: the server session, skipped cards, and (by loading the app again) the
   * unsent idea draft, answers and votes shown, Mina idéer and the masked email. The onboarding starts again for the
   * next person (welcome card, language step, guide). Language, theme and the shared-device setting stay. The app
   * opens on Swipa with "Du är utloggad.".
   */
  const endShared = useCallback(() => {
    // If the sign-out request fails (no network), the next request ends the session in the proxy.
    writeHiddenCookie(1);
    try {
      for (const key of sharedEndForgets) localStorage.removeItem(key);
      sessionStorage.setItem(SIGNED_OUT_FLAG, "1");
    } catch {
      // Blocked storage: nothing was saved there either.
    }
    const leave = () => window.location.replace("/");
    void signOutAction().then(leave, leave);
  }, []);

  /* After a shared sign-in ended, the reloaded app says so once. */
  useEffect(() => {
    try {
      if (sessionStorage.getItem(SIGNED_OUT_FLAG) !== "1") return;
    } catch {
      return;
    }
    // Shown just after the app has appeared.
    const id = window.setTimeout(() => {
      try {
        sessionStorage.removeItem(SIGNED_OUT_FLAG);
      } catch {
        // Read a moment ago, so this does not fail in practice.
      }
      toast(t("auth.signedOutToast"));
    }, 300);
    return () => window.clearTimeout(id);
  }, [t, toast]);

  const signOut = useCallback(() => {
    if (viewerRef.current.shared) {
      endShared();
      return;
    }
    void signOutAction().then((result) => {
      if (result.ok) {
        setViewer(result.viewer);
        setMyIdeas(null); // the list belongs to the person who was signed in
        setVotes((v) => ({ ...v, over: {} }));
        setLocalAnswers({});
        setRsvpOver({});
        toast(t("auth.signedOutToast"));
        router.refresh();
      } else toast(t(`auth.errors.${result.error}`));
    });
  }, [endShared, router, t, toast]);

  const { warnSecondsLeft } = useSharedSession(viewer.shared && (viewer.signedIn || viewer.needsConsent), endShared);

  const accountDeleted = useCallback(
    (next: Viewer) => {
      setViewer(next);
      setMyIdeas(null); // the list belongs to the person who was signed in
      hideTop();
      hideSheet();
      setVotes((v) => ({ ...v, over: {} }));
      setLocalAnswers({});
      setRsvpOver({});
      toast(t("auth.deletedToast"));
      router.refresh();
    },
    [hideSheet, hideTop, router, t, toast],
  );

  /* Mina idéer: loaded once per sign-in, then kept up to date by posting and deleting. */
  const loadMyIdeas = useCallback(() => {
    if (myIdeasLoading.current) return;
    myIdeasLoading.current = true;
    setMyIdeasFailed(false);
    void getMyIdeas()
      .catch(() => ({ ok: false as const, error: "generic" as const }))
      .then((result) => {
        myIdeasLoading.current = false;
        if (result.ok) setMyIdeas(result.ideas);
        else setMyIdeasFailed(true);
      });
  }, []);

  const openNewIdea = useCallback(
    (promptId?: string | null) => {
      whenSignedIn(() => {
        // "Svara" links the draft to the question; "+" starts an idea that answers no question.
        setDraft((d) => ({ ...d, promptId: promptId ?? null }));
        createCount.current += 1;
        showSheet({ kind: "create", n: createCount.current });
      });
    },
    [showSheet, whenSignedIn],
  );

  /* After posting or deleting, the deck and Topplista are loaded again so they include (or drop) the idea. */
  const ideaPosted = useCallback(
    (idea: MyIdea) => {
      celebrate("post");
      setDraft(emptyDraft);
      setMyIdeas((list) => (list ? [idea, ...list] : list));
      router.refresh();
    },
    [router],
  );

  /* The session ended while the sheet was open: sign in again over the sheet, then post what was typed. */
  const signInAgain = useCallback(
    (retry: () => void) => {
      setViewer(signedOutViewer);
      setMyIdeas(null); // the list belongs to the person who was signed in
      viewerRef.current = signedOutViewer;
      whenSignedIn(retry);
    },
    [whenSignedIn],
  );

  /*
   * Saves a vote or takes it back for a signed-in person, showing it at once. On failure the change is undone
   * with a message; if the session has ended, sign-in opens and the vote is saved afterwards.
   */
  const setVoteRef = useRef<(idea: IdeaItem, on: boolean) => Promise<boolean>>(async () => false);
  const setVote = useCallback(
    async (idea: IdeaItem, on: boolean): Promise<boolean> => {
      setVotes((v) => ({ ...v, over: { ...v.over, [idea.id]: on } }));
      // At once, like the vote count and the toast (phase 14b); a failure undoes the vote with a message.
      if (on) celebrate("vote");
      const result: VoteResult = await (on ? castVote : removeVote)({ ideaId: idea.id }).catch(
        () => ({ ok: false, error: "generic" }) as const,
      );
      if (result.ok) {
        window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(() => router.refresh(), REFRESH_AFTER_VOTE_MS);
        return true;
      }
      setVotes((v) => {
        const over = { ...v.over };
        delete over[idea.id];
        return { ...v, over };
      });
      if (result.error === "signedOut") signInAgain(() => void setVoteRef.current(idea, on));
      else {
        toast(t(`voteErrors.${result.error}`));
        if (result.error === "closed") router.refresh();
      }
      return false;
    },
    [router, signInAgain, t, toast],
  );
  useEffect(() => {
    setVoteRef.current = setVote;
  }, [setVote]);
  /*
   * "Kommer du?" (brief 5.11, plan Q1-5): shown at once, undone with a message when it fails. If the session has
   * ended, sign-in opens and the answer is sent afterwards.
   */
  const answerEventRef = useRef<(event: EventItem, answer: RsvpAnswer) => Promise<void>>(async () => {});
  const answerEvent = useCallback(
    async (event: EventItem, answer: RsvpAnswer) => {
      const before = rsvpOver[event.id];
      setRsvpOver((o) => ({ ...o, [event.id]: answer }));
      const result: RsvpResult = await setRsvp({ eventId: event.id, answer }).catch(() => ({ ok: false, error: "generic" }) as const);
      if (result.ok) {
        toast(t(`rsvpSaved.${answer}`));
        return;
      }
      setRsvpOver((o) => {
        const next = { ...o };
        if (before) next[event.id] = before;
        else delete next[event.id];
        return next;
      });
      if (result.error === "signedOut") signInAgain(() => void answerEventRef.current(event, answer));
      else {
        toast(t(`rsvpErrors.${result.error}`));
        if (result.error === "closed") router.refresh();
      }
    },
    [router, rsvpOver, signInAgain, t, toast],
  );
  useEffect(() => {
    answerEventRef.current = answerEvent;
  }, [answerEvent]);
  const rsvpOf = useCallback((event: EventItem) => (viewer.signedIn ? (rsvpOver[event.id] ?? event.myAnswer) : null), [rsvpOver, viewer.signedIn]);

  const voted = useCallback((id: string) => hasVoted(id, serverVoted, voteOverrides), [serverVoted, voteOverrides]);
  const live = useCallback((idea: IdeaItem) => withOwnVote(idea, serverVoted, voteOverrides), [serverVoted, voteOverrides]);

  /* Poll answers (brief 5.10, plan O1-14 to O1-17). */
  const submitRef = useRef<(q: Question, input: AnswerInput) => Promise<AnswerResult>>(async () => ({ ok: false, error: "generic" }));
  const submitAnswer = useCallback(
    async (q: Question, input: AnswerInput): Promise<AnswerResult> => {
      const result: AnswerResult = await answerQuestion(input).catch(() => ({ ok: false, error: "generic" }) as const);
      if (result.ok) {
        celebrate("answer");
        setLocalAnswers((a) => ({ ...a, [q.id]: { myAnswer: result.myAnswer, results: result.results, fewAnswers: result.fewAnswers } }));
        router.refresh(); // the badge, the lists and the results for everyone else who answered
      } else if (result.error === "signedOut") signInAgain(() => void submitRef.current(q, input));
      else if (result.error === "closed") router.refresh();
      return result;
    },
    [router, signInAgain],
  );
  useEffect(() => {
    submitRef.current = submitAnswer;
  }, [submitAnswer]);
  const polls = useMemo(() => data.polls.map((q) => withLocalAnswer(q, localAnswers)), [data.polls, localAnswers]);
  const latestQuestion = useCallback(
    (q: Question) => polls.find((p) => p.id === q.id) ?? withLocalAnswer(q, localAnswers),
    [polls, localAnswers],
  );

  /* Duplicate hint (decision Q9): a vote for a similar idea instead of posting. */
  const voteInstead = useCallback((idea: IdeaItem) => setVote(idea, true), [setVote]);

  const seeMine = useCallback(() => {
    hideSheet({ restoreFocus: false });
    goTab("mine");
  }, [goTab, hideSheet]);

  const deleteIdea = useCallback((idea: MyIdea) => showTop({ kind: "deleteIdea", idea }), [showTop]);

  /* Reports sent in this visit, so the detail shows "Du har anmält idén" at once (one report per idea, Q8). */
  const [reportedIds, setReportedIds] = useState<ReadonlySet<string>>(() => new Set());
  const reported = useCallback((id: string) => reportedIds.has(id), [reportedIds]);
  const openReport = useCallback(
    (idea: IdeaItem) => whenSignedIn(() => showTop({ kind: "report", idea })),
    [showTop, whenSignedIn],
  );
  const ideaReported = useCallback(
    (id: string, message: string | null) => {
      setReportedIds((prev) => new Set(prev).add(id));
      hideTop();
      if (message) toast(message);
    },
    [hideTop, toast],
  );
  const ideaDeleted = useCallback(
    (id: string) => {
      setMyIdeas((list) => (list ? list.filter((i) => i.id !== id) : list));
      hideTop({ restoreFocus: false });
      toast(t("deletedIdeaToast"));
      router.refresh();
    },
    [hideTop, router, t, toast],
  );

  const replayOnboarding = useCallback(() => {
    hideSheet();
    window.setTimeout(() => {
      setWelcomed(false);
      setReplay(true);
    }, 250);
  }, [hideSheet]);
  const tourDone = useCallback(() => {
    setTourSeen();
    setReplay(false);
  }, [setTourSeen]);

  /* Back and forward buttons: follow the URL. */
  useEffect(() => {
    const onPop = () => {
      const path = window.location.pathname;
      const loc = locationFromPath(path);
      if (loc) {
        setTab(loc.tab);
        setVoteMode(loc.mode);
        if (baseRef.current?.kind === "detail") {
          if (topRef.current) closeTop();
          hideSheet();
        }
        return;
      }
      const shortId = path.startsWith("/i/") ? decodeURIComponent(path.slice(3)) : null;
      if (shortId && !baseRef.current) {
        const all = [...data.competing, ...data.madeIt, ...data.notNow];
        const idea = all.find((i) => i.shortId === shortId);
        if (idea) showSheet({ kind: "detail", idea, pushed: true });
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [baseRef, closeTop, data, hideSheet, showSheet, topRef]);

  /* Escape closes the topmost sheet (the onboarding overlay handles its own keys). */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (baseRef.current || topRef.current) && !showOnboarding) closeSheet();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [baseRef, closeSheet, showOnboarding, topRef]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  useEffect(() => installCelebrations(), []);
  useEffect(() => () => window.clearTimeout(refreshTimer.current), []);

  const sheet = base.state;
  const topSheet = top.state;
  /* The welcome card, then the language step (first visit) and the guided tour (phase 15, also started again from
     Settings). See youth/onboardingFlow.ts. */
  const step = onboardingStep({ onboarded, tourSeen, replay, welcomed, sheetOpen: Boolean(sheet || topSheet) });
  const showWelcome = step === "welcome";
  const showTour = step === "tour";
  const covered = Boolean(sheet || topSheet) || step !== null;
  /* The tour starts on Swipa, where its first step (the deck) is. */
  const tourStarted = useRef(false);
  useEffect(() => {
    if (showTour && !tourStarted.current && (tab !== "vote" || voteMode !== "deck")) goTab("vote", "deck");
    tourStarted.current = showTour;
  }, [showTour, tab, voteMode, goTab]);

  const sheetLabel = (s: SheetState | TopState): string => {
    switch (s.kind) {
      case "detail":
        return s.idea.title;
      case "question":
        return t("nav.questions");
      case "settings":
        return t("settings");
      case "signin":
        return t("auth.title");
      case "code":
        return t("auth.codeTitle");
      case "consent":
      case "privacy":
        return t("privacyText.title");
      case "notify":
        return t("notify.title");
      case "delete":
        return t("auth.deleteTitle");
      case "create":
        return t("newT");
      case "deleteIdea":
        return t("deleteIdeaTitle");
      case "report":
        return t("report.title");
    }
  };
  const openQuestions = questionBadge(polls);

  const value = useMemo<YouthContextValue>(
    () => ({
      data,
      signedIn: viewer.signedIn,
      account: viewer,
      tab,
      voteMode,
      goTab,
      covered,
      openDetail,
      openQuestion: (question) => showSheet({ kind: "question", question }),
      polls,
      latestQuestion,
      submitAnswer,
      openSettings: () => showSheet({ kind: "settings" }),
      openEvent,
      eventFocus,
      clearEventFocus,
      closeSheet,
      toast,
      requireSignIn,
      whenSignedIn,
      openNewIdea,
      myIdeas,
      myIdeasFailed,
      loadMyIdeas,
      openReport,
      reported,
      deleteIdea,
      signOut,
      openPrivacy: () => showTop({ kind: "privacy" }),
      openNotifications,
      openDeleteAccount: () => showTop({ kind: "delete" }),
      replayOnboarding,
      deckSeen,
      setDeckSeen,
      voted,
      live,
      setVote,
      rsvpOf,
      answerEvent,
    }),
    [rsvpOf, answerEvent, openNotifications, voted, live, setVote, polls, latestQuestion, submitAnswer, data, viewer, tab, voteMode, goTab, covered, openDetail, showSheet, showTop, openEvent, eventFocus, clearEventFocus, closeSheet, toast, requireSignIn, whenSignedIn, openNewIdea, myIdeas, myIdeasFailed, loadMyIdeas, openReport, reported, deleteIdea, signOut, replayOnboarding, deckSeen],
  );

  return (
    <YouthContext.Provider value={value}>
      <MotionProvider>
        <div data-app="youth" className="flex min-h-dvh justify-center bg-page">
          <div ref={rootRef} data-app-frame className="relative flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-bg text-ink">
            <div inert={covered} className="contents">
              <AppHeader onSettings={value.openSettings} onSharedSignOut={viewer.shared && viewer.signedIn ? signOut : undefined} />
              <main ref={mainRef} className="no-scrollbar flex flex-1 flex-col overflow-x-hidden overflow-y-auto px-5 pt-4 pb-5">
                <TabPane tab={tab} className="flex flex-1 flex-col">
                  {tab === "vote" && <VoteScreen />}
                  {tab === "questions" && <QuestionsScreen />}
                  {tab === "events" && <EventsScreen />}
                  {tab === "mine" && <MineScreen />}
                </TabPane>
              </main>
              <BottomNav tab={tab} openQuestions={openQuestions} onTab={(next) => goTab(next)} onAdd={() => openNewIdea(null)} />
            </div>
            <Toast message={toastState.message} on={toastState.on} />
            <SharedWarning secondsLeft={warnSecondsLeft} />
            {sheet && (
              <Sheet
                layer="base"
                open={base.open}
                covered={Boolean(topSheet)}
                full={sheet.kind !== "settings"}
                onClose={closeSheet}
                label={sheetLabel(sheet)}
              >
                {sheet.kind === "detail" && <IdeaDetailSheet idea={sheet.idea} />}
                {sheet.kind === "question" && <QuestionSheet question={sheet.question} />}
                {sheet.kind === "settings" && <SettingsSheet />}
                {sheet.kind === "create" && (
                  <NewIdeaSheet
                    key={sheet.n}
                    draft={draft}
                    onDraft={setDraft}
                    question={
                      draft.promptId && data.councilQuestion?.id === draft.promptId ? data.councilQuestion : null
                    }
                    onClose={closeSheet}
                    onPosted={ideaPosted}
                    onSeeMine={seeMine}
                    onSignedOut={signInAgain}
                    toast={toast}
                    onVote={voteInstead}
                  />
                )}
              </Sheet>
            )}
            {topSheet && (
              <Sheet layer="top" open={top.open} onClose={closeTop} label={sheetLabel(topSheet)}>
                {/* Steps change in place with a short fade, so the sheet never slides out and back in. */}
                <div key={topSheet.kind} className="flex min-h-0 animate-fade flex-col">
                  {topSheet.kind === "signin" && (
                    <SignInSheet
                      initialEmail={topSheet.email}
                      onClose={closeTop}
                      onSent={(email) => showTop({ kind: "code", email })}
                    />
                  )}
                  {topSheet.kind === "code" && (
                    <CodeSheet
                      key={topSheet.email}
                      email={topSheet.email}
                      onClose={closeTop}
                      onChangeEmail={() => showTop({ kind: "signin", email: topSheet.email })}
                      onVerified={finishSignIn}
                      toast={toast}
                    />
                  )}
                  {topSheet.kind === "consent" && <ConsentSheet onClose={closeTop} onAccepted={consentAccepted} />}
                  {topSheet.kind === "notify" && (
                    <NotifySheet
                      first={topSheet.first}
                      onClose={closeTop}
                      onDone={topSheet.first ? () => finishSignIn(viewerRef.current) : () => hideTop()}
                      toast={toast}
                    />
                  )}
                  {topSheet.kind === "privacy" && <PrivacySheet onClose={closeTop} />}
                  {topSheet.kind === "delete" && <DeleteAccountSheet onClose={closeTop} onDeleted={accountDeleted} />}
                  {topSheet.kind === "report" && <ReportSheet idea={topSheet.idea} onClose={closeTop} onDone={ideaReported} />}
                  {topSheet.kind === "deleteIdea" && (
                    <DeleteIdeaSheet idea={topSheet.idea} onClose={closeTop} onDeleted={ideaDeleted} />
                  )}
                </div>
              </Sheet>
            )}
            {showWelcome && <WelcomeCard onDone={() => setWelcomed(true)} />}
            {step === "language" && <Onboarding onDone={() => setOnboarded(true)} />}
            {showTour && <Tour rootRef={rootRef} onDone={tourDone} />}
            {children}
          </div>
        </div>
      </MotionProvider>
    </YouthContext.Provider>
  );
}
