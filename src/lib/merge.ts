/*
 * Rules for merging duplicate ideas (brief 5.9, plan section N) that do not need the database.
 * Shared by the moderator server code and the moderator screens. Tested in merge.test.ts.
 */

/** An idea that may appear in a duplicate suggestion. */
export type MergeCandidate = {
  id: string;
  status: string;
  /** Distinct voters across the idea and the ideas merged into it. */
  totalVotes: number;
  postedAt: string;
};

/** Two ideas the database found similar. */
export type CandidatePair = { first: string; second: string; similarity: number };

export type DuplicateGroupPlan = { mainId: string; memberIds: string[]; similarity: number };

/** Only ideas that still compete (status Ny) can be merged away (plan N1-7). Any public idea can be kept. */
export function canMergeAway(status: string): boolean {
  return status === "new";
}

/**
 * Order for picking the kept idea: ideas that cannot be merged away first (they can only be kept),
 * then the most votes, then the oldest, then the id so the order is stable (plan N1-26).
 */
export function compareForMain(a: MergeCandidate, b: MergeCandidate): number {
  const fixed = Number(!canMergeAway(b.status)) - Number(!canMergeAway(a.status));
  if (fixed !== 0) return fixed;
  if (a.totalVotes !== b.totalVotes) return b.totalVotes - a.totalVotes;
  if (a.postedAt !== b.postedAt) return a.postedAt < b.postedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Turns similar pairs into suggestion groups. Each group is one kept idea and the ideas most similar to it
 * that can be merged away. An idea is in at most one group, so two suggestions never fight over an idea.
 * Pairs whose ideas are unknown (no longer public, merged meanwhile) are ignored.
 */
export function groupDuplicatePairs(
  pairs: readonly CandidatePair[],
  ideas: ReadonlyMap<string, MergeCandidate>,
  maxGroupSize: number,
  maxGroups: number,
): DuplicateGroupPlan[] {
  const neighbours = new Map<string, Map<string, number>>();
  const link = (from: string, to: string, similarity: number) => {
    const list = neighbours.get(from) ?? new Map<string, number>();
    list.set(to, Math.max(similarity, list.get(to) ?? 0));
    neighbours.set(from, list);
  };
  for (const p of pairs) {
    if (p.first === p.second || !ideas.has(p.first) || !ideas.has(p.second)) continue;
    link(p.first, p.second, p.similarity);
    link(p.second, p.first, p.similarity);
  }

  const order = [...neighbours.keys()].map((id) => ideas.get(id)!).sort(compareForMain);
  const used = new Set<string>();
  const groups: DuplicateGroupPlan[] = [];
  const memberLimit = Math.max(1, maxGroupSize - 1);

  for (const main of order) {
    if (used.has(main.id)) continue;
    const members = [...(neighbours.get(main.id) ?? new Map<string, number>())]
      .filter(([id]) => !used.has(id) && canMergeAway(ideas.get(id)!.status))
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, memberLimit);
    if (members.length === 0) continue;
    used.add(main.id);
    for (const [id] of members) used.add(id);
    groups.push({ mainId: main.id, memberIds: members.map(([id]) => id), similarity: Math.max(...members.map(([, s]) => s)) });
  }

  return groups
    .sort((a, b) => b.similarity - a.similarity || (a.mainId < b.mainId ? -1 : 1))
    .slice(0, Math.max(0, maxGroups));
}

export type MergeSelectionProblem = "noMain" | "noOthers" | "mainSelected" | "notNew";

/**
 * Checks a moderator's choice before it is sent: a kept idea, at least one other idea, the kept idea not
 * among the others, and every other idea still Ny. The database checks the same again.
 */
export function mergeSelectionProblem(
  main: MergeCandidate | null,
  others: readonly MergeCandidate[],
): MergeSelectionProblem | null {
  if (!main) return "noMain";
  if (others.length === 0) return "noOthers";
  if (others.some((o) => o.id === main.id)) return "mainSelected";
  if (others.some((o) => !canMergeAway(o.status))) return "notNew";
  return null;
}

/**
 * A moderator's choice as it will be sent: the kept idea, the included ideas that can be merged away (an idea that
 * is not Ny is never sent as one to merge away), and the problem with it, if any.
 */
export function selectionOf<T extends MergeCandidate>(ideas: readonly T[], mainId: string, included: ReadonlySet<string>) {
  const main = ideas.find((i) => i.id === mainId) ?? null;
  const others = ideas.filter((i) => i.id !== mainId && included.has(i.id) && canMergeAway(i.status));
  return { main, others, problem: mergeSelectionProblem(main, others) };
}

/** Proposed kept idea for a set of ideas (same order as the suggestions, compareForMain). */
export function proposedMain<T extends MergeCandidate>(ideas: readonly T[]): T | null {
  return [...ideas].sort(compareForMain)[0] ?? null;
}

/**
 * Slå ihop dialog, until the moderator picks the kept idea themselves: ticking or unticking an idea changes the
 * group, and the kept idea follows the proposal for the new group. The rest of the group stays included.
 */
export function toggleWithProposal<T extends MergeCandidate>(
  ideas: readonly T[],
  mainId: string,
  included: ReadonlySet<string>,
  toggledId: string,
): { mainId: string; included: Set<string> } {
  const next = new Set(included);
  if (next.has(toggledId)) next.delete(toggledId);
  else next.add(toggledId);
  const group = ideas.filter((i) => i.id === mainId || next.has(i.id));
  const best = proposedMain(group);
  if (!best) return { mainId, included: next };
  return { mainId: best.id, included: new Set(group.filter((i) => i.id !== best.id && canMergeAway(i.status)).map((i) => i.id)) };
}

/** Last moment an admin can undo a merge (the database refuses from this moment on). */
export function undoDeadline(decidedAt: string, days: number): Date {
  return new Date(new Date(decidedAt).getTime() + days * 24 * 60 * 60 * 1000);
}

/** True while a merge can still be undone (brief 5.9: within 7 days). */
export function canStillUndo(decidedAt: string, days: number, now: Date = new Date()): boolean {
  return now.getTime() < undoDeadline(decidedAt, days).getTime();
}

/**
 * The words the database splits text into (supabase/schema.sql, search_norm): lower case letters a to z,
 * digits, å ä ö é ü æ ø and the hyphen. Synonyms in config must be single words of these characters.
 */
export const searchWordPattern = /^[a-z0-9åäöéüæø-]+$/;
