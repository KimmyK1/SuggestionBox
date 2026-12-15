/*
 * Voting (brief 5.2, 5.4, 5.7): shapes shared by the deck, the idea detail and the server actions,
 * plus the pure helpers that show a vote before the server has confirmed it. Safe to import anywhere.
 */

import type { IdeaItem } from "./youth";

export type VoteError = "signedOut" | "closed" | "notAllowed" | "notConfigured" | "generic";
export type VoteResult = { ok: true } | { ok: false; error: VoteError };

/** Votes changed in this visit that the loaded data does not show yet: idea id to voted or not. */
export type VoteOverrides = Readonly<Record<string, boolean>>;

/** Whether the person has voted for the idea, taking changes made in this visit into account. */
export function hasVoted(id: string, serverVoted: ReadonlySet<string>, overrides: VoteOverrides): boolean {
  return overrides[id] ?? serverVoted.has(id);
}

/**
 * The idea with its numbers moved by the person's own vote when it differs from the loaded data.
 * Both the total and the counted votes change by one (a new vote is always inside the window).
 * The rank stays as loaded until the data is loaded again.
 */
export function withOwnVote(idea: IdeaItem, serverVoted: ReadonlySet<string>, overrides: VoteOverrides): IdeaItem {
  const now = overrides[idea.id];
  if (now === undefined) return idea;
  const before = serverVoted.has(idea.id);
  if (now === before) return idea;
  const delta = now ? 1 : -1;
  return {
    ...idea,
    totalVotes: Math.max(0, idea.totalVotes + delta),
    cycle: idea.cycle ? { ...idea.cycle, counted: Math.max(0, idea.cycle.counted + delta) } : null,
  };
}

/** Overrides still needed once new data has loaded: only those the server does not show yet. */
export function pendingOverrides(serverVoted: ReadonlySet<string>, overrides: VoteOverrides): VoteOverrides {
  const left: Record<string, boolean> = {};
  for (const [id, voted] of Object.entries(overrides)) if (serverVoted.has(id) !== voted) left[id] = voted;
  return left;
}
