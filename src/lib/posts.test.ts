import { describe, expect, it } from "vitest";
import { posts as postLimits } from "@/config/app";
import type { InfoPost, Question } from "@/lib/youth";
import {
  canDeletePost,
  countsFrom,
  defaultDeadline,
  englishComplete,
  formEnglishMissing,
  oneLanguage,
  shownResults,
  answerPicked,
  hasOptions,
  resultShares,
  type PostForm,
  isoToStockholmLocal,
  percentages,
  postLocks,
  postPhase,
  postTabFromSlug,
  postTabOf,
  questionBadge,
  resultLabels,
  splitQuestions,
  stockholmLocalToIso,
  withLocalAnswer,
} from "./posts";

/* Questions, polls and info posts (plan section O). */

const now = new Date("2026-12-16T12:00:00Z");

describe("postPhase", () => {
  const at = (opensAt: string | null, closesAt: string | null, status = "published") => postPhase({ status, opensAt, closesAt }, now);
  it("drafts are drafts whatever their dates", () => {
    expect(at("2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z", "draft")).toBe("draft");
  });
  it("a published post that opens later is scheduled", () => {
    expect(at("2026-12-17T00:00:00Z", "2026-12-20T00:00:00Z")).toBe("scheduled");
  });
  it("a published post between its dates is open", () => {
    expect(at("2026-12-10T00:00:00Z", "2026-12-20T00:00:00Z")).toBe("open");
    expect(at(null, "2026-12-20T00:00:00Z")).toBe("open");
  });
  it("a post past its deadline is closed without anyone closing it (O1-5)", () => {
    expect(at("2026-12-10T00:00:00Z", "2026-12-16T12:00:00Z")).toBe("closed");
  });
  it("closed by hand is closed", () => {
    expect(at("2026-12-10T00:00:00Z", "2026-12-20T00:00:00Z", "closed")).toBe("closed");
  });
});

describe("Stockholm date and time (O1-6)", () => {
  it("winter time is UTC+1", () => {
    expect(stockholmLocalToIso("2027-01-10", "12:00")).toBe("2027-01-10T11:00:00.000Z");
  });
  it("summer time is UTC+2", () => {
    expect(stockholmLocalToIso("2027-06-10", "12:00")).toBe("2027-06-10T10:00:00.000Z");
  });
  it("the day summer time starts and the day it ends", () => {
    expect(stockholmLocalToIso("2027-03-28", "12:00")).toBe("2027-03-28T10:00:00.000Z");
    expect(stockholmLocalToIso("2027-10-31", "12:00")).toBe("2027-10-31T11:00:00.000Z");
  });
  it("midnight and 23:59 stay on their own day", () => {
    expect(stockholmLocalToIso("2026-12-31", "23:59")).toBe("2026-12-31T22:59:00.000Z");
    expect(stockholmLocalToIso("2027-01-01", "00:00")).toBe("2026-12-31T23:00:00.000Z");
  });
  it("refuses dates and times that do not exist or are badly written", () => {
    expect(stockholmLocalToIso("2027-02-31", "12:00")).toBeNull();
    expect(stockholmLocalToIso("2027-13-01", "12:00")).toBeNull();
    expect(stockholmLocalToIso("2027-01-01", "24:00")).toBeNull();
    expect(stockholmLocalToIso("2027-01-01", "9:00")).toBeNull();
    expect(stockholmLocalToIso("1/1/2027", "09:00")).toBeNull();
    expect(stockholmLocalToIso("", "")).toBeNull();
  });
  it("goes back to the same date and time", () => {
    for (const [d, t] of [["2027-01-10", "08:05"], ["2027-07-01", "23:30"], ["2027-03-28", "03:30"], ["2027-10-31", "04:00"]]) {
      expect(isoToStockholmLocal(stockholmLocalToIso(d, t) as string)).toEqual({ date: d, time: t });
    }
  });
  it("the default deadline is the end of the day a week ahead", () => {
    expect(defaultDeadline(now)).toEqual({ date: "2026-12-23", time: "23:59" });
  });
});

function q(id: string, closed: boolean, answered: boolean): Question {
  return {
    id,
    kind: "poll",
    source: "kom",
    title: { sv: id, en: null },
    answerType: "choice",
    options: [{ sv: "A", en: null }, { sv: "B", en: null }],
    scaleLow: null,
    scaleHigh: null,
    whatNext: null,
    estSeconds: 10,
    daysLeft: closed ? null : 3,
    closed,
    results: closed || answered ? [1, 1] : null,
    fewAnswers: false,
    myAnswer: answered ? { kind: "choice", value: 0 } : null,
    isSeed: false,
  };
}

describe("Frågor lists and badge (O1-20, O1-21)", () => {
  const polls = [q("open", false, false), q("answered", false, true), q("closed", true, false), q("both", true, true)];
  it("Öppna holds open polls not answered; Besvarade answered or closed ones", () => {
    const { open, done } = splitQuestions(polls);
    expect(open.map((x) => x.id)).toEqual(["open"]);
    expect(done.map((x) => x.id)).toEqual(["answered", "closed", "both"]);
  });
  it("the badge counts open polls not answered, 0 when none", () => {
    expect(questionBadge(polls)).toBe(1);
    expect(questionBadge([q("x", true, false)])).toBe(0);
    expect(questionBadge([])).toBe(0);
  });
  it("an answer given in this visit moves the poll to Besvarade at once", () => {
    const local = { open: { myAnswer: { kind: "choice" as const, value: 1 }, results: [3, 4], fewAnswers: false } };
    const seen = polls.map((p) => withLocalAnswer(p, local));
    expect(questionBadge(seen)).toBe(0);
    expect(seen[0].results).toEqual([3, 4]);
    expect(seen[0].myAnswer).toEqual({ kind: "choice", value: 1 });
  });
  it("loaded data wins over the local answer once it has one", () => {
    const local = { answered: { myAnswer: { kind: "choice" as const, value: 1 }, results: [9, 9], fewAnswers: false } };
    expect(withLocalAnswer(polls[1], local)).toBe(polls[1]);
  });
  it("an answer with too few answers so far shows the note, not stale counts", () => {
    const local = { closed: { myAnswer: { kind: "choice" as const, value: 1 }, results: null, fewAnswers: true } };
    const seen = withLocalAnswer(q("closed", false, false), local);
    expect(seen.results).toBeNull();
    expect(seen.fewAnswers).toBe(true);
  });
});

describe("results minimum (O4-1)", () => {
  it("is a config value of 5", () => expect(postLimits.resultsMinAnswers).toBe(5));
  it("hides the counts under the minimum and says there are too few", () => {
    expect(shownResults([2, 2])).toMatchObject({ results: null, fewAnswers: true });
    expect(shownResults([0, 0, 0, 0, 0])).toMatchObject({ results: null, fewAnswers: true });
  });
  it("shows the counts from the minimum", () => {
    expect(shownResults([3, 2])).toMatchObject({ results: [3, 2], fewAnswers: false });
    expect(shownResults([4, 0], 4)).toMatchObject({ results: [4, 0], fewAnswers: false });
  });
  it("not allowed to see counts, or a text poll, is no results and no note", () => {
    expect(shownResults(null)).toMatchObject({ results: null, fewAnswers: false });
  });
});

describe("one language per post (O4-5)", () => {
  const en = (sv: string, e: string | null = sv + " (en)") => ({ sv, en: e });
  const full: Question = {
    ...q("p", false, false),
    title: en("Titel"),
    options: [en("A"), en("B")],
    whatNext: en("Sen"),
  };
  it("a post with every English text stays as it is", () => {
    expect(englishComplete(full)).toBe(true);
    expect(oneLanguage(full)).toBe(full);
  });
  it("a missing English title makes the whole post Swedish", () => {
    const post = oneLanguage({ ...full, title: en("Titel", null) });
    expect(post.title.en).toBeNull();
    expect(post.whatNext?.en).toBeNull();
    expect(post.options.every((o) => o.en === null)).toBe(true);
    expect(post.options.map((o) => o.sv)).toEqual(["A", "B"]);
  });
  it("a missing English Vad händer sen? makes the whole post Swedish (the reported mix)", () => {
    const post = oneLanguage({ ...full, whatNext: en("Sen", null) });
    expect(post.title).toEqual({ sv: "Titel", en: null });
  });
  it("one missing English option makes the whole post Swedish", () => {
    expect(englishComplete({ ...full, options: [en("A"), en("B", null)] })).toBe(false);
    expect(englishComplete({ ...full, options: [en("A"), en("B", "  ")] })).toBe(false);
  });
  it("only counts the texts the post uses", () => {
    // Scale labels on a choice poll and options on a scale poll are never shown.
    expect(englishComplete({ ...full, scaleLow: en("Låg", null) })).toBe(true);
    const scale: Question = { ...full, answerType: "scale", options: [en("X", null)], scaleLow: en("Låg"), scaleHigh: en("Hög") };
    expect(englishComplete(scale)).toBe(true);
    expect(englishComplete({ ...scale, scaleHigh: en("Hög", null) })).toBe(false);
    // No Vad händer sen? at all is fine.
    expect(englishComplete({ ...full, whatNext: null })).toBe(true);
  });
  it("info posts need the English body too", () => {
    const info: InfoPost = { id: "i", source: "fg", title: en("Stängt"), body: en("Text", null), publishedAt: "", isSeed: false };
    const shown = oneLanguage(info);
    expect(shown.title.en).toBeNull();
    expect(shown.body?.en).toBeNull();
    expect(oneLanguage({ ...info, body: null })).toEqual({ ...info, body: null });
  });
  it("does not add fields the post does not have", () => {
    const info: InfoPost = { id: "i", source: "fg", title: en("Stängt", null), body: null, publishedAt: "", isSeed: false };
    expect(Object.keys(oneLanguage(info)).sort()).toEqual(Object.keys(info).sort());
  });
});

describe("English note in the moderator form (O4-5)", () => {
  const form: PostForm = {
    kind: "poll",
    source: "kom",
    title: "Titel",
    titleEn: "Title",
    body: "",
    bodyEn: "",
    answerType: "choice",
    options: [{ sv: "A", en: "A" }, { sv: "B", en: "B" }, { sv: "", en: "" }],
    scaleLow: "",
    scaleLowEn: "",
    scaleHigh: "",
    scaleHighEn: "",
    whatNext: "Sen",
    whatNextEn: "Then",
    estSeconds: "",
    opensDate: "",
    opensTime: "",
    closesDate: "2026-12-23",
    closesTime: "23:59",
  };
  it("no note when every shown text has English (empty option rows do not count)", () => {
    expect(formEnglishMissing(form)).toBe(false);
  });
  it("a note for a missing English title, option or Vad händer sen?", () => {
    expect(formEnglishMissing({ ...form, titleEn: " " })).toBe(true);
    expect(formEnglishMissing({ ...form, options: [{ sv: "A", en: "" }, { sv: "B", en: "B" }] })).toBe(true);
    expect(formEnglishMissing({ ...form, whatNextEn: "" })).toBe(true);
  });
  it("only fields the kind and answer type use", () => {
    expect(formEnglishMissing({ ...form, answerType: "scale", options: [{ sv: "A", en: "" }], scaleLow: "Låg", scaleLowEn: "Low" })).toBe(false);
    expect(formEnglishMissing({ ...form, answerType: "scale", scaleHigh: "Hög" })).toBe(true);
    expect(formEnglishMissing({ ...form, kind: "info", body: "Text", bodyEn: "", whatNextEn: "" })).toBe(true);
    expect(formEnglishMissing({ ...form, kind: "info", body: "Text", bodyEn: "Text", whatNextEn: "" })).toBe(false);
    expect(formEnglishMissing({ ...form, kind: "council_question", options: [{ sv: "A", en: "" }] })).toBe(false);
  });
});

describe("results", () => {
  it("percentages always add up to 100", () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentages([42, 61, 37, 28, 19]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(percentages([0, 5])).toEqual([0, 100]);
    expect(percentages([0, 0])).toEqual([0, 0]);
  });
  it("counts land on the option index, or on 1 to 5 for a scale", () => {
    expect(countsFrom("choice", 3, [{ value: 2, answers: 4 }, { value: 0, answers: 1 }])).toEqual([1, 0, 4]);
    expect(countsFrom("scale", 0, [{ value: 1, answers: 2 }, { value: 5, answers: 3 }])).toEqual([2, 0, 0, 0, 3]);
  });
  it("values outside the options are left out, text polls have no counts", () => {
    expect(countsFrom("choice", 2, [{ value: 5, answers: 4 }, { value: -1, answers: 1 }])).toEqual([0, 0]);
    expect(countsFrom("text", 0, [{ value: 1, answers: 1 }])).toBeNull();
  });
  it("labels for options and for a scale with end labels", () => {
    expect(resultLabels("choice", ["Ja", "Nej"], null, null)).toEqual(["Ja", "Nej"]);
    expect(resultLabels("scale", [], "Inte alls", "Mycket")).toEqual(["1 · Inte alls", "2", "3", "4", "5 · Mycket"]);
    expect(resultLabels("scale", [], null, null)).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("moderator rules (O1-10 to O1-13, O1-24)", () => {
  it("drafts can change everything", () => {
    expect(postLocks("draft", 0)).toEqual({ kind: false, options: false, opens: false, closes: false });
  });
  it("after publishing the kind is locked, options only once answered", () => {
    expect(postLocks("scheduled", 0)).toEqual({ kind: true, options: false, opens: false, closes: false });
    expect(postLocks("open", 0)).toEqual({ kind: true, options: false, opens: true, closes: false });
    expect(postLocks("open", 3)).toEqual({ kind: true, options: true, opens: true, closes: false });
  });
  it("a closed post keeps both dates", () => {
    expect(postLocks("closed", 3)).toEqual({ kind: true, options: true, opens: true, closes: true });
  });
  it("delete only drafts and posts nobody answered or linked an idea to", () => {
    expect(canDeletePost("draft", 0, 0)).toBe(true);
    expect(canDeletePost("open", 0, 0)).toBe(true);
    expect(canDeletePost("closed", 1, 0)).toBe(false);
    expect(canDeletePost("open", 0, 2)).toBe(false);
  });
  it("list tabs", () => {
    expect(postTabFromSlug("utkast")).toBe("drafts");
    expect(postTabFromSlug("nonsense")).toBe("active");
    expect(postTabFromSlug(undefined)).toBe("active");
    expect(postTabOf("scheduled")).toBe("active");
    expect(postTabOf("closed")).toBe("closed");
  });
});

describe("multiple choice (phase 14)", () => {
  it("counts per option like a choice poll", () => {
    expect(countsFrom("multi", 3, [{ value: 0, answers: 4 }, { value: 2, answers: 5 }])).toEqual([4, 0, 5]);
  });
  it("shares are of the people who answered, so they can add up to more than 100", () => {
    expect(resultShares("multi", [6, 3, 9], 10)).toEqual([60, 30, 90]);
    expect(resultShares("multi", [1, 1], 0)).toEqual([0, 0]);
  });
  it("single choice shares still add up to 100", () => {
    expect(resultShares("choice", [1, 1, 1], 3)).toEqual(percentages([1, 1, 1]));
  });
  it("the minimum of 5 is about people, not picked options", () => {
    expect(shownResults([4, 4, 4], postLimits.resultsMinAnswers, 4)).toEqual({ results: null, fewAnswers: true, respondents: null });
    expect(shownResults([4, 4, 4], postLimits.resultsMinAnswers, 5)).toEqual({ results: [4, 4, 4], fewAnswers: false, respondents: 5 });
  });
  it("marks every option the person picked", () => {
    const mine = { kind: "multi" as const, values: [0, 2] };
    expect([0, 1, 2].map((k) => answerPicked(mine, k))).toEqual([true, false, true]);
    expect(answerPicked({ kind: "choice", value: 1 }, 1)).toBe(true);
    expect(answerPicked({ kind: "text" }, 0)).toBe(false);
    expect(answerPicked(null, 0)).toBe(false);
  });
  it("multiple-choice options need English like choice options", () => {
    expect(hasOptions("multi")).toBe(true);
    expect(hasOptions("scale")).toBe(false);
  });
});
