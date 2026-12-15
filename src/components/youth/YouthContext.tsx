"use client";

import { createContext, useContext } from "react";
import type { IdeaItem, Question, YouthData } from "@/lib/youth";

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
} as const;

export function locationFromPath(path: string): { tab: Tab; mode: VoteMode } | null {
  switch (path.replace(/\/+$/, "") || "/") {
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
  /** Sign-in arrives in phase 3. Until then every visitor is signed out. */
  signedIn: boolean;
  tab: Tab;
  voteMode: VoteMode;
  goTab: (tab: Tab, mode?: VoteMode) => void;
  /** True while any sheet or the onboarding overlay covers the tabs. */
  covered: boolean;
  openDetail: (idea: IdeaItem, options?: { fromUrl?: boolean }) => void;
  openQuestion: (question: Question) => void;
  /** Closes any sheet and shows this event in Events, På gång ("Se eventet" in the idea detail). */
  openEvent: (eventId: string) => void;
  /** The event that openEvent asked Events to scroll to, until the card has done it. */
  eventFocus: string | null;
  clearEventFocus: () => void;
  openSettings: () => void;
  closeSheet: () => void;
  toast: (message: string) => void;
  /** Actions that need an account (vote, post, answer, RSVP). Phase 3 opens the sign-in sheet here. */
  requireSignIn: () => void;
  replayOnboarding: () => void;
  /** Deck cards passed in this visit (kept while switching tabs, like the design). */
  deckSeen: readonly string[];
  setDeckSeen: (seen: readonly string[]) => void;
};

export const YouthContext = createContext<YouthContextValue | null>(null);

export function useYouth(): YouthContextValue {
  const ctx = useContext(YouthContext);
  if (!ctx) throw new Error("useYouth must be used inside the youth app");
  return ctx;
}
