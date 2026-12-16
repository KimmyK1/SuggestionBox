import { describe, expect, it } from "vitest";
import { categories, statuses, stats as statsConfig } from "@/config/app";
import { buildStats, isoWeek, hideSmall, hideSmallGroup, parsePeriod, periodQuery, scaleMax, type RawStats } from "./stats";

describe("hideSmall", () => {
  it("shows 0 as 0", () => expect(hideSmall(0)).toBe(0));
  it("hides 1 to 4", () => {
    for (const n of [1, 2, 3, 4]) expect(hideSmall(n)).toBe("few");
  });
  it("shows 5 and up", () => {
    expect(hideSmall(5)).toBe(5);
    expect(hideSmall(120)).toBe(120);
  });
  it("uses the config limit", () => expect(statsConfig.minCount).toBe(5));
});

describe("hideSmallGroup", () => {
  it("hides only small values when no total is shown", () =>
    expect(hideSmallGroup([3, 7, 0, 12], false)).toEqual(["few", 7, 0, 12]));
  it("hides the smallest other value when one hidden value could be worked out from the total", () =>
    expect(hideSmallGroup([3, 9, 7, 12], true)).toEqual(["few", 9, "few", 12]));
  it("never uses a zero as the second hidden value", () =>
    expect(hideSmallGroup([2, 0, 8, 6], true)).toEqual(["few", 0, 8, "few"]));
  it("leaves the group alone when two or more values are already hidden", () =>
    expect(hideSmallGroup([2, 3, 9], true)).toEqual(["few", "few", 9]));
  it("leaves the group alone when nothing is hidden", () => expect(hideSmallGroup([5, 9, 0], true)).toEqual([5, 9, 0]));
  it("hides every non-zero value when the total is under 5", () =>
    expect(hideSmallGroup([1, 0, 2], true)).toEqual(["few", 0, "few"]));
  it("picks the first of two equal smallest values", () =>
    expect(hideSmallGroup([4, 6, 6], true)).toEqual(["few", "few", 6]));
  it("keeps the order and length", () => expect(hideSmallGroup([], true)).toEqual([]));
  it("cannot be undone by subtraction", () => {
    // Whatever the group, a total minus the shown values never gives back exactly one hidden value.
    const groups = [
      [3, 9, 7, 12],
      [1, 20],
      [4, 0, 0, 30],
      [2, 2, 50],
      [0, 0, 6],
    ];
    for (const g of groups) {
      const shown = hideSmallGroup(g, true);
      const hidden = shown.filter((v) => v === "few").length;
      expect(hidden === 0 || hidden >= 2).toBe(true);
    }
  });
});

describe("periods", () => {
  it("reads the period from the URL", () => {
    expect(parsePeriod("manader")).toBe("manader");
    expect(parsePeriod("veckor")).toBe("veckor");
    expect(parsePeriod("years")).toBe("veckor");
    expect(parsePeriod(undefined)).toBe("veckor");
    expect(parsePeriod(["manader"])).toBe("veckor");
  });
  it("asks for weeks or months", () => {
    expect(periodQuery("veckor")).toEqual({ unit: "week", buckets: statsConfig.weeks });
    expect(periodQuery("manader")).toEqual({ unit: "month", buckets: statsConfig.months });
  });
});

describe("isoWeek", () => {
  it("numbers weeks from Monday", () => {
    expect(isoWeek("2031-04-07")).toBe(15);
    expect(isoWeek("2026-12-14")).toBe(51);
  });
  it("puts the days around new year in the right week", () => {
    expect(isoWeek("2026-12-28")).toBe(53);
    expect(isoWeek("2027-01-04")).toBe(1);
    expect(isoWeek("2025-12-29")).toBe(1);
  });
});

describe("scaleMax", () => {
  it("counts hidden values as 5", () => expect(scaleMax(["few", 0])).toBe(5));
  it("uses the largest number", () => expect(scaleMax([3, 18, "few"])).toBe(18));
  it("is 0 for an empty chart", () => expect(scaleMax([0, 0])).toBe(0));
});

const raw: RawStats = {
  unit: "week",
  from: "2031-03-23T23:00:00+00:00",
  to: "2031-04-09T10:00:00+00:00",
  buckets: [
    { start: "2031-03-24", ideas: 12, votes: 40, answers: 6 },
    { start: "2031-03-31", ideas: 2, votes: 33, answers: 0 },
    { start: "2031-04-07", ideas: 6, votes: 4, answers: 3 },
  ],
  weeks: [
    { start: "2031-03-24", voters: 15 },
    { start: "2031-03-31", voters: 3 },
    { start: "2031-04-07", voters: 0 },
  ],
  totals: { ideas: 20, votes: 77, voters: 16, answers: 9, answerers: 7, done: 1, events: 0 },
  categories: [
    { key: "sport", count: 11 },
    { key: "kultur", count: 6 },
    { key: "ute", count: 3 },
  ],
  statuses: [
    { key: "new", count: 14 },
    { key: "accepted", count: 2 },
  ],
  top: [
    { id: "a", short_id: "aa", title: "Padel", category: "sport", status: "new", votes: 22 },
    { id: "b", short_id: "bb", title: "Bio", category: "kultur", status: "new", votes: 3 },
  ],
  polls: [
    {
      id: "p1",
      title: "Vilken dag?",
      title_en: "Which day?",
      answer_type: "choice",
      options: [{ sv: "Fredag", en: "Friday" }, "Lördag", { sv: "Söndag", en: null }],
      status: "published",
      opens_at: "2031-03-30T10:00:00+00:00",
      closes_at: "2031-04-20T10:00:00+00:00",
      answers: 14,
      counts: [
        { value: 0, count: 9 },
        { value: 1, count: 2 },
        { value: 2, count: 3 },
      ],
    },
    {
      id: "p2",
      title: "Hur nöjd?",
      answer_type: "scale",
      scale_low: "Inte alls",
      scale_high: "Mycket",
      scale_high_en: "Very",
      status: "closed",
      answers: 7,
      counts: [
        { value: 4, count: 7 },
      ],
    },
    { id: "p3", title: "Få svar", answer_type: "choice", options: ["A", "B"], status: "published", answers: 4, counts: [{ value: 0, count: 4 }] },
    { id: "p4", title: "Fritext", answer_type: "text", status: "published", answers: 30, counts: [] },
  ],
  events: [{ id: "e1", title: "Bowling", title_en: null, starts_at: "2031-04-01T16:00:00+00:00", yes: 12, no: 2 }],
};

describe("buildStats", () => {
  const now = new Date("2031-04-09T10:00:00Z");
  const s = buildStats(raw, "veckor", now);

  it("hides small totals", () =>
    expect(s.totals).toEqual({ ideas: 20, votes: 77, voters: 16, answers: 9, done: "few", events: 0 }));
  it("marks the current week", () => expect(s.ideas.map((p) => p.current)).toEqual([false, false, true]));
  it("hides a single small week and one more, since the weeks add up to the total", () =>
    expect(s.ideas.map((p) => p.value)).toEqual([12, "few", "few"]));
  it("hides small vote weeks the same way", () => expect(s.votes.map((p) => p.value)).toEqual([40, "few", "few"]));
  it("hides small voter weeks on their own (different people do not add up)", () =>
    expect(s.voters.map((p) => p.value)).toEqual([15, "few", 0]));
  it("lists every category in config order, with the second hidden value", () => {
    expect(s.categories.map((c) => c.key)).toEqual(categories.map((c) => c.key));
    const value = (key: string) => s.categories.find((c) => c.key === key)?.value;
    expect(["sport", "kultur", "ute"].map(value)).toEqual([11, "few", "few"]);
    expect(s.categories.filter((c) => !["sport", "kultur", "ute"].includes(c.key)).every((c) => c.value === 0)).toBe(true);
  });
  it("lists every status in config order", () => {
    expect(s.statuses.map((x) => x.key)).toEqual([...statuses]);
    expect(s.statuses.find((x) => x.key === "accepted")?.value).toBe("few");
    expect(s.statuses.find((x) => x.key === "new")?.value).toBe(14);
  });
  it("hides small vote counts on top ideas", () => expect(s.top.map((t) => t.votes)).toEqual([22, "few"]));
  it("shows choice poll options with labels in both languages", () => {
    const p = s.polls[0];
    expect(p.closed).toBe(false);
    expect(p.answers).toBe(14);
    expect(p.options?.map((o) => o.label)).toEqual([
      { sv: "Fredag", en: "Friday" },
      { sv: "Lördag", en: null },
      { sv: "Söndag", en: null },
    ]);
    // 2 and 3 are both under 5, so nothing more needs hiding.
    expect(p.options?.map((o) => o.value)).toEqual([9, "few", "few"]);
  });
  it("shows a scale poll with all five values and the end labels", () => {
    const p = s.polls[1];
    expect(p.closed).toBe(true);
    expect(p.options?.map((o) => o.value)).toEqual([0, 0, 0, 7, 0]);
    expect(p.options?.[0].label).toEqual({ sv: "1 · Inte alls", en: "1 · Inte alls" });
    expect(p.options?.[4].label).toEqual({ sv: "5 · Mycket", en: "5 · Very" });
    expect(p.options?.[2].label).toEqual({ sv: "3", en: null });
  });
  it("shows no options for a poll with fewer than 5 answers", () => {
    expect(s.polls[2].answers).toBe("few");
    expect(s.polls[2].options).toBeNull();
  });
  it("shows only the number of answers for a text poll", () => {
    expect(s.polls[3].answers).toBe(30);
    expect(s.polls[3].options).toBeNull();
  });
  it("hides small event answers", () => expect(s.events[0]).toMatchObject({ yes: 12, no: "few", title: { sv: "Bowling", en: null } }));
  it("never passes on an exact count under 5", () => {
    const numbers: number[] = [];
    JSON.stringify(s, (_key, value: unknown) => {
      if (typeof value === "number") numbers.push(value);
      return value;
    });
    expect(numbers.filter((n) => n >= 1 && n < 5)).toEqual([]);
  });
  it("refuses a result of the wrong shape", () => expect(() => buildStats({ unit: "day" }, "veckor", now)).toThrow());
});
