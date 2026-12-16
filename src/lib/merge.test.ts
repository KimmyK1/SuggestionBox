import { describe, expect, it } from "vitest";
import { merging, retention, similarityThreshold, synonyms } from "@/config/app";
import {
  canMergeAway,
  canStillUndo,
  compareForMain,
  groupDuplicatePairs,
  mergeSelectionProblem,
  proposedMain,
  searchWordPattern,
  selectionOf,
  toggleWithProposal,
  undoDeadline,
  type CandidatePair,
  type MergeCandidate,
} from "./merge";

const idea = (id: string, status = "new", totalVotes = 0, postedAt = "2026-12-01T10:00:00Z"): MergeCandidate => ({
  id,
  status,
  totalVotes,
  postedAt,
});
const map = (...list: MergeCandidate[]) => new Map(list.map((i) => [i.id, i]));
const pair = (first: string, second: string, similarity = 0.5): CandidatePair => ({ first, second, similarity });

describe("canMergeAway", () => {
  it("only Ny ideas can be merged away", () => {
    expect(canMergeAway("new")).toBe(true);
    for (const s of ["under_review", "sent_to_council", "accepted", "not_now", "planned", "done"]) {
      expect(canMergeAway(s)).toBe(false);
    }
  });
});

describe("compareForMain", () => {
  it("prefers an idea that cannot be merged away", () => {
    const list = [idea("a", "new", 50), idea("b", "under_review", 1)].sort(compareForMain);
    expect(list[0].id).toBe("b");
  });
  it("then the most votes, then the oldest, then the id", () => {
    const list = [
      idea("d", "new", 3, "2026-12-02T00:00:00Z"),
      idea("c", "new", 3, "2026-12-01T00:00:00Z"),
      idea("b", "new", 7),
      idea("a", "new", 3, "2026-12-01T00:00:00Z"),
    ].sort(compareForMain);
    expect(list.map((i) => i.id)).toEqual(["b", "a", "c", "d"]);
  });
});

describe("groupDuplicatePairs", () => {
  it("makes one group around the idea with the most votes", () => {
    const ideas = map(idea("a", "new", 2), idea("b", "new", 9), idea("c", "new", 1));
    const groups = groupDuplicatePairs([pair("a", "b", 0.6), pair("b", "c", 0.4)], ideas, 6, 20);
    expect(groups).toEqual([{ mainId: "b", memberIds: ["a", "c"], similarity: 0.6 }]);
  });

  it("keeps an idea that has left the cycle and merges the Ny idea into it", () => {
    const ideas = map(idea("e", "under_review", 0), idea("d", "new", 30));
    expect(groupDuplicatePairs([pair("d", "e")], ideas, 6, 20)).toEqual([{ mainId: "e", memberIds: ["d"], similarity: 0.5 }]);
  });

  it("never suggests merging away an idea that is not Ny", () => {
    const ideas = map(idea("a", "new", 1), idea("b", "under_review"), idea("c", "done"));
    const groups = groupDuplicatePairs([pair("a", "b"), pair("a", "c")], ideas, 6, 20);
    expect(groups).toHaveLength(1);
    expect(groups[0].memberIds).toEqual(["a"]);
    for (const g of groups) for (const m of g.memberIds) expect(ideas.get(m)!.status).toBe("new");
  });

  it("puts each idea in at most one group", () => {
    const ideas = map(idea("a", "new", 5), idea("b", "new", 4), idea("c", "new", 3), idea("d", "new", 2));
    const groups = groupDuplicatePairs([pair("a", "b"), pair("c", "d"), pair("b", "c", 0.9)], ideas, 6, 20);
    const all = groups.flatMap((g) => [g.mainId, ...g.memberIds]);
    expect(new Set(all).size).toBe(all.length);
    expect(groups).toEqual([
      { mainId: "a", memberIds: ["b"], similarity: 0.5 },
      { mainId: "c", memberIds: ["d"], similarity: 0.5 },
    ]);
  });

  it("does not chain unrelated ideas through a middle one", () => {
    const ideas = map(idea("a", "new", 9), idea("b", "new", 1), idea("c", "new", 0));
    const groups = groupDuplicatePairs([pair("a", "b"), pair("b", "c")], ideas, 6, 20);
    expect(groups).toEqual([{ mainId: "a", memberIds: ["b"], similarity: 0.5 }]);
  });

  it("takes the most similar ideas first and respects the group size", () => {
    const ideas = map(idea("m", "new", 9), idea("x"), idea("y"), idea("z"));
    const groups = groupDuplicatePairs([pair("m", "x", 0.4), pair("m", "y", 0.8), pair("m", "z", 0.6)], ideas, 3, 20);
    expect(groups[0].memberIds).toEqual(["y", "z"]);
  });

  it("sorts groups by similarity and limits how many are shown", () => {
    const ideas = map(idea("a", "new", 2), idea("b"), idea("c", "new", 2), idea("d"));
    const groups = groupDuplicatePairs([pair("a", "b", 0.4), pair("c", "d", 0.9)], ideas, 6, 1);
    expect(groups).toEqual([{ mainId: "c", memberIds: ["d"], similarity: 0.9 }]);
  });

  it("ignores pairs with unknown ideas and an idea paired with itself", () => {
    const ideas = map(idea("a"), idea("b"));
    expect(groupDuplicatePairs([pair("a", "gone"), pair("a", "a")], ideas, 6, 20)).toEqual([]);
    expect(groupDuplicatePairs([], ideas, 6, 20)).toEqual([]);
  });

  it("uses the higher similarity when a pair comes twice", () => {
    const ideas = map(idea("a", "new", 1), idea("b"));
    expect(groupDuplicatePairs([pair("a", "b", 0.4), pair("b", "a", 0.7)], ideas, 6, 20)[0].similarity).toBe(0.7);
  });
});

describe("mergeSelectionProblem", () => {
  it("needs a kept idea and at least one other", () => {
    expect(mergeSelectionProblem(null, [idea("b")])).toBe("noMain");
    expect(mergeSelectionProblem(idea("a"), [])).toBe("noOthers");
  });
  it("refuses the kept idea among the others and ideas that are not Ny", () => {
    expect(mergeSelectionProblem(idea("a"), [idea("a")])).toBe("mainSelected");
    expect(mergeSelectionProblem(idea("a"), [idea("b", "sent_to_council")])).toBe("notNew");
  });
  it("accepts a kept idea in any status", () => {
    expect(mergeSelectionProblem(idea("a", "done"), [idea("b"), idea("c")])).toBeNull();
  });
});

describe("selectionOf", () => {
  const list = [idea("a", "new", 5), idea("b", "new", 2), idea("c", "sent_to_council", 9)];
  it("sends the kept idea and the included Ny ideas only", () => {
    const s = selectionOf(list, "a", new Set(["b", "c"]));
    expect(s.main?.id).toBe("a");
    expect(s.others.map((o) => o.id)).toEqual(["b"]);
    expect(s.problem).toBeNull();
  });
  it("never sends the kept idea as one to merge away", () => {
    const s = selectionOf(list, "c", new Set(["a", "c"]));
    expect(s.others.map((o) => o.id)).toEqual(["a"]);
  });
  it("reports nothing to merge and an unknown kept idea", () => {
    expect(selectionOf(list, "a", new Set()).problem).toBe("noOthers");
    expect(selectionOf(list, "x", new Set(["a"])).problem).toBe("noMain");
  });
});

describe("proposedMain and toggleWithProposal", () => {
  const source = idea("s", "new", 1);
  const big = idea("big", "new", 20);
  const council = idea("council", "sent_to_council", 3);
  const small = idea("small", "new", 0);
  const all = [source, big, council, small];
  it("proposes the idea that cannot be merged away, then the most votes", () => {
    expect(proposedMain(all)?.id).toBe("council");
    expect(proposedMain([source, big, small])?.id).toBe("big");
    expect(proposedMain([])).toBeNull();
  });
  it("ticking an idea with more votes makes it the kept idea and includes the source", () => {
    const next = toggleWithProposal(all, "s", new Set(), "big");
    expect(next.mainId).toBe("big");
    expect([...next.included]).toEqual(["s"]);
  });
  it("ticking an idea that has left the cycle keeps it", () => {
    const next = toggleWithProposal(all, "big", new Set(["s"]), "council");
    expect(next.mainId).toBe("council");
    expect([...next.included].sort()).toEqual(["big", "s"]);
  });
  it("unticking goes back to the proposal for the rest", () => {
    const next = toggleWithProposal(all, "big", new Set(["s", "small"]), "small");
    expect(next.mainId).toBe("big");
    expect([...next.included]).toEqual(["s"]);
  });
});

describe("undo window", () => {
  const decided = "2026-12-01T12:00:00Z";
  it("ends exactly 7 days after the merge", () => {
    expect(undoDeadline(decided, 7).toISOString()).toBe("2026-12-08T12:00:00.000Z");
    expect(canStillUndo(decided, 7, new Date("2026-12-08T11:59:59Z"))).toBe(true);
    expect(canStillUndo(decided, 7, new Date("2026-12-08T12:00:00Z"))).toBe(false);
  });
  it("uses the config value", () => expect(retention.mergeUndoDays).toBe(7));
});

describe("merge settings in config", () => {
  it("every synonym is one lower case word the database keeps whole", () => {
    for (const group of synonyms) {
      expect(group.length).toBeGreaterThanOrEqual(2);
      for (const word of group) expect(word).toMatch(searchWordPattern);
    }
  });
  it("no word is in two synonym groups", () => {
    const words = synonyms.flat();
    expect(new Set(words).size).toBe(words.length);
  });
  it("sensible limits", () => {
    expect(similarityThreshold).toBeGreaterThan(0);
    expect(similarityThreshold).toBeLessThan(1);
    expect(merging.maxGroupSize).toBeGreaterThanOrEqual(2);
    expect(merging.duplicateHintMax).toBe(2);
  });
});
