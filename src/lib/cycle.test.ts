import { describe, expect, it } from "vitest";
import { hasVoted, pendingOverrides, withOwnVote } from "./votes";
import { cycleDaysLeft, inTop, votesNeeded, type CycleInfo, type IdeaItem } from "./youth";

/*
 * The ranking, the 3 month window, the tie rule and closing a cycle run in the database and are checked by
 * supabase/checks/phase-5.sql. These tests cover what the app computes itself.
 */

function idea(id: string, counted: number | null, total = counted ?? 0, rank = 1, eligible = true): IdeaItem {
  return {
    id,
    shortId: id,
    title: `Idé ${id}`,
    description: null,
    category: "annat",
    place: null,
    status: "new",
    statusReason: null,
    councilReply: null,
    handledBy: null,
    outcome: null,
    statusChangedAt: null,
    postedAt: "2026-12-01T10:00:00Z",
    totalVotes: total,
    cycle: counted === null ? null : { counted, rank, eligible },
    isSeed: false,
  };
}

describe("cycle countdown (calendar months in Stockholm)", () => {
  it("counts the days to the 1st of next month", () => {
    expect(cycleDaysLeft(new Date("2026-12-15T12:00:00+01:00"))).toBe(17);
    expect(cycleDaysLeft(new Date("2026-12-01T00:00:00+01:00"))).toBe(31);
  });

  it("is 1 on the last day of the month, until midnight Stockholm time", () => {
    expect(cycleDaysLeft(new Date("2026-12-31T00:00:00+01:00"))).toBe(1);
    expect(cycleDaysLeft(new Date("2026-12-31T23:59:00+01:00"))).toBe(1);
  });

  it("starts the new cycle at midnight Stockholm time, not UTC", () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Stockholm: a new 31 day cycle.
    expect(cycleDaysLeft(new Date("2026-12-31T23:30:00Z"))).toBe(31);
    // 22:30 UTC on 31 Dec is still 31 Dec in Stockholm.
    expect(cycleDaysLeft(new Date("2026-12-31T22:30:00Z"))).toBe(1);
  });

  it("handles summer time, short months and leap years", () => {
    expect(cycleDaysLeft(new Date("2027-06-30T23:30:00+02:00"))).toBe(1);
    expect(cycleDaysLeft(new Date("2027-06-30T22:30:00Z"))).toBe(31); // 00:30 on 1 July in Stockholm
    expect(cycleDaysLeft(new Date("2027-03-28T12:00:00+02:00"))).toBe(4); // the day clocks go forward
    expect(cycleDaysLeft(new Date("2027-02-01T12:00:00+01:00"))).toBe(28);
    expect(cycleDaysLeft(new Date("2028-02-01T12:00:00+01:00"))).toBe(29);
  });
});

describe("top 5 hints on the deck card", () => {
  const info = (cutoffVotes: number | null): CycleInfo => ({ daysLeft: 10, topN: 5, minVotes: 10, leaderVotes: 30, cutoffVotes });

  it("is in the top 5 only when eligible and ranked 1 to 5", () => {
    expect(inTop(idea("a", 12, 12, 5), info(12))).toBe(true);
    expect(inTop(idea("a", 12, 12, 6), info(12))).toBe(false);
    expect(inTop(idea("a", 4, 4, 2, false), info(null))).toBe(false);
    expect(inTop(idea("a", null), info(null))).toBe(false);
  });

  it("needs at least the minimum of 10 votes", () => {
    expect(votesNeeded(idea("a", 3), info(null))).toBe(7);
    expect(votesNeeded(idea("a", 0), info(null))).toBe(10);
  });

  it("needs one more than the 5th place, because ties go to the idea that got there first", () => {
    expect(votesNeeded(idea("a", 12, 12, 6), info(14))).toBe(3);
    expect(votesNeeded(idea("a", 14, 14, 6), info(14))).toBe(1);
  });

  it("never says 0 votes needed", () => {
    expect(votesNeeded(idea("a", 20, 20, 6), info(14))).toBe(1);
  });
});

describe("own vote shown before the data reloads", () => {
  const none = new Set<string>();
  const votedA = new Set(["a"]);

  it("follows the loaded votes when nothing changed in this visit", () => {
    expect(hasVoted("a", votedA, {})).toBe(true);
    expect(hasVoted("b", votedA, {})).toBe(false);
    expect(withOwnVote(idea("a", 5), votedA, {})).toEqual(idea("a", 5));
  });

  it("adds one to the total and the counted votes after voting", () => {
    const shown = withOwnVote(idea("a", 9, 20), none, { a: true });
    expect(hasVoted("a", none, { a: true })).toBe(true);
    expect(shown.totalVotes).toBe(21);
    expect(shown.cycle?.counted).toBe(10);
  });

  it("takes one away after unvoting", () => {
    const shown = withOwnVote(idea("a", 10, 20), votedA, { a: false });
    expect(hasVoted("a", votedA, { a: false })).toBe(false);
    expect(shown.totalVotes).toBe(19);
    expect(shown.cycle?.counted).toBe(9);
  });

  it("does not count twice when the loaded data already has the vote", () => {
    expect(withOwnVote(idea("a", 10, 20), votedA, { a: true }).totalVotes).toBe(20);
  });

  it("changes only the total for an idea outside the cycle", () => {
    const shown = withOwnVote(idea("a", null, 7), none, { a: true });
    expect(shown.totalVotes).toBe(8);
    expect(shown.cycle).toBeNull();
  });

  it("keeps only the changes the reloaded data does not show yet", () => {
    expect(pendingOverrides(new Set(["a"]), { a: true, b: true, c: false })).toEqual({ b: true });
  });
});
