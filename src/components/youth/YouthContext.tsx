"use client";

import { createContext, useContext } from "react";
import type { Viewer } from "@/lib/auth";
import type { MyIdea } from "@/lib/ideas";
import type { EventItem, IdeaItem, Question, YouthData } from "@/lib/youth";
import type { RsvpAnswer } from "@/lib/events";
import type { AnswerInput, AnswerResult } from "@/lib/posts";

export type Tab = "vote" | "questions" | "events" | "mine";
export type VoteMode = "deck" | "board";

/* Youth routes. Tabs switch with the native history API, so switching is instant and the back button works. */
export const routes = {
  deck: "/",
  board: "/topplista",
  questions: "/fragor",
  events: "/events",
  mine: "/mina-ideer",
  idea: (shortId: string) => `/i/${shortId}`,
  /** Shared link to one event (phase 14). */
  event: (eventId: string) => `/events/${encodeURIComponent(eventId)}`,
} as const;

export function locationFromPath(path: string): { tab: Tab; mode: VoteMode } | null {
  const clean = path.replace(/\/+$/, "") || "/";
  // /events/[id] opens Events (its /kalender file is a download, never a page).
  if (/^\/events\/[^/]+$/.test(clean)) return { tab: "events", mode: "deck" };
  switch (clean) {
    case routes.deck:
      return { tab: "vote", mode: "deck" };
    case routes.board:
      return { tab: "vote", mode: "board" };
    case routes.questions:
      return { tab: "questions", mode: "deck" };
    case routes.events:
      return { tab: "events", mode: "deck" };
    case routes.mine:
      return { tab: "mine", mode: "deck" };
    default:
      return null;
  }
}

export function pathFor(tab: Tab, mode: VoteMode): string {
  if (tab === "vote") return mode === "board" ? routes.board : routes.deck;
  return routes[tab];
}

export type YouthContextValue = {
  data: YouthData;
  /** Signed in with a verified email and consent given (brief 5.6). */
  signedIn: boolean;
  /** The signed-in account (masked email) for Settings. */
  account: Viewer;
  tab: Tab;
  voteMode: VoteMode;
  goTab: (tab: Tab, mode?: VoteMode) => void;
  /** True while any sheet or the onboarding overlay covers the tabs. */
  covered: boolean;
  openDetail: (idea: IdeaItem, options?: { fromUrl?: boolean }) => void;
  openQuestion: (question: Question) => void;
  /** Polls with the answers given in this visit (until the loaded data has them). */
  polls: Question[];
  /** The newest version of a question: with the person's answer and results once given. */
  latestQuestion: (question: Question) => Question;
  /**
   * Sends a poll answer for the signed-in person (brief 5.10). If the session has ended, sign-in opens and the
   * answer is sent afterwards. Call only when signed in; use whenSignedIn around it.
   */
  submitAnswer: (question: Question, input: AnswerInput) => Promise<AnswerResult>;
  /** Closes any sheet and shows this event in Events, På gång ("Se eventet" in the idea detail). */
  openEvent: (eventId: string, options?: { fromUrl?: boolean }) => void;
  /** The event that openEvent asked Events to scroll to, until the card has done it. */
  eventFocus: string | null;
  clearEventFocus: () => void;
  openSettings: () => void;
  closeSheet: () => void;
  toast: (message: string) => void;
  /**
   * For buttons that need an account while signed out: opens the sign-in sheet.
   * Afterwards the person is back where they were (the same sheet, or the tab).
   */
  requireSignIn: () => void;
  /** Runs the action now when signed in, or after sign-in (for the actions added in later phases). */
  whenSignedIn: (action: () => void) => void;
  /**
   * Opens the New idea sheet (brief 5.5), signing in first when needed.
   * With a question id the idea answers that "Ungdomsrådet undrar…" question ("Svara").
   */
  openNewIdea: (promptId?: string | null) => void;
  /** Mina idéer: null until loaded for the signed-in person. */
  myIdeas: MyIdea[] | null;
  myIdeasFailed: boolean;
  loadMyIdeas: () => void;
  /** "Anmäl idén" (decision Q8): signs in first when needed, then opens the report sheet. */
  openReport: (idea: IdeaItem) => void;
  /** Whether the signed-in person has reported the idea in this visit. */
  reported: (ideaId: string) => boolean;
  /** Asks for confirmation, then deletes an own idea that is still Ny (decision Q24). */
  deleteIdea: (idea: MyIdea) => void;
  signOut: () => void;
  openPrivacy: () => void;
  /** Notiser: the email switches (brief 5.13, 5.14). Opens sign-in first when signed out. */
  openNotifications: () => void;
  openDeleteAccount: () => void;
  replayOnboarding: () => void;
  /** Deck cards passed in this visit (kept while switching tabs, like the design). */
  deckSeen: readonly string[];
  setDeckSeen: (seen: readonly string[]) => void;
  /** Whether the signed-in person has voted for the idea, including votes changed in this visit. */
  voted: (ideaId: string) => boolean;
  /** The idea with its vote numbers moved by the person's own vote until the data is loaded again. */
  live: (idea: IdeaItem) => IdeaItem;
  /**
   * Saves (on) or takes back (off) the signed-in person's vote, shown at once. Resolves to false when it failed
   * (the change is undone and a message shown). Call only when signed in; use whenSignedIn around it.
   */
  setVote: (idea: IdeaItem, on: boolean) => Promise<boolean>;
  /** The signed-in person's answer to an event, including answers given in this visit. Null signed out. */
  rsvpOf: (event: EventItem) => RsvpAnswer | null;
  /** Saves Ja or Nej to an event, shown at once. Call only when signed in; use whenSignedIn around it. */
  answerEvent: (event: EventItem, answer: RsvpAnswer) => Promise<void>;
};

export const YouthContext = createContext<YouthContextValue | null>(null);

export function useYouth(): YouthContextValue {
  const ctx = useContext(YouthContext);
  if (!ctx) throw new Error("useYouth must be used inside the youth app");
  return ctx;
}
