import { describe, expect, it } from "vitest";
import type { PostForm } from "@/lib/posts";
import { parseAnswer, parsePostForm } from "./validate";

/* The Frågor och inlägg form and youth answers (plan section O). */

const now = new Date("2026-12-16T12:00:00Z");
const id = "6f1c9a52-6a1e-4b8e-9a43-0c7f5c3b2d11";

const poll: PostForm = {
  kind: "poll",
  source: "kom",
  title: "  Vad tycker du om   parken? ",
  titleEn: "",
  body: "should be dropped",
  bodyEn: "",
  answerType: "choice",
  options: [
    { sv: "Ja", en: "Yes" },
    { sv: " ", en: "" },
    { sv: "Nej", en: "" },
  ],
  scaleLow: "dropped",
  scaleLowEn: "",
  scaleHigh: "",
  scaleHighEn: "",
  whatNext: "Vi läser\r\n\r\n\r\nallt.",
  whatNextEn: "",
  estSeconds: "",
  opensDate: "",
  opensTime: "",
  closesDate: "2026-12-23",
  closesTime: "23:59",
};

describe("parsePostForm", () => {
  it("cleans a choice poll, leaves out empty options and fields of other kinds", () => {
    const r = parsePostForm(poll, "draft", now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.title).toBe("Vad tycker du om parken?");
    expect(r.data.options).toEqual([{ sv: "Ja", en: "Yes" }, { sv: "Nej", en: null }]);
    expect(r.data.body).toBeNull();
    expect(r.data.scale_low).toBeNull();
    expect(r.data.what_next).toBe("Vi läser\n\nallt.");
    expect(r.data.opens_at).toBeNull();
    expect(r.data.closes_at).toBe("2026-12-23T22:59:00.000Z");
    expect(r.data.est_seconds).toBeNull();
  });
  it("needs 2 to 6 different options with a Swedish text", () => {
    expect(parsePostForm({ ...poll, options: [{ sv: "Ja", en: "" }] }, "draft", now)).toMatchObject({ ok: false, field: "options" });
    const seven = Array.from({ length: 7 }, (_, i) => ({ sv: `Val ${i}`, en: "" }));
    expect(parsePostForm({ ...poll, options: seven }, "draft", now)).toMatchObject({ ok: false, field: "options" });
    expect(parsePostForm({ ...poll, options: [{ sv: "Ja", en: "" }, { sv: "", en: "No" }] }, "draft", now)).toMatchObject({ ok: false, field: "options" });
    expect(parsePostForm({ ...poll, options: [{ sv: "Ja", en: "" }, { sv: "ja", en: "" }] }, "draft", now)).toMatchObject({ ok: false, field: "options" });
    expect(parsePostForm({ ...poll, options: [{ sv: "Ja", en: "" }, { sv: "x".repeat(81), en: "" }] }, "draft", now)).toMatchObject({ ok: false, field: "options" });
  });
  it("needs a title of 4 to 140 characters", () => {
    expect(parsePostForm({ ...poll, title: "Hej" }, "draft", now)).toMatchObject({ ok: false, field: "title" });
    expect(parsePostForm({ ...poll, title: "x".repeat(141) }, "draft", now)).toMatchObject({ ok: false, field: "title" });
    expect(parsePostForm({ ...poll, title: "x".repeat(140) }, "draft", now).ok).toBe(true);
  });
  it("refuses unknown kinds, answer types and sources", () => {
    expect(parsePostForm({ ...poll, kind: "nonsense" as PostForm["kind"] }, "draft", now)).toMatchObject({ ok: false, field: "kind" });
    expect(parsePostForm({ ...poll, answerType: "essay" as PostForm["answerType"] }, "draft", now)).toMatchObject({ ok: false, field: "kind" });
    expect(parsePostForm({ ...poll, source: "elsewhere" as PostForm["source"] }, "draft", now)).toMatchObject({ ok: false, field: "source" });
    expect(parsePostForm(null, "draft", now)).toMatchObject({ ok: false });
  });
  it("keeps the scale labels of a scale poll and no options", () => {
    const r = parsePostForm({ ...poll, answerType: "scale", scaleLow: "Inte alls", scaleHighEn: "A lot" }, "draft", now);
    expect(r.ok && r.data.options).toBeNull();
    expect(r.ok && [r.data.scale_low, r.data.scale_high_en]).toEqual(["Inte alls", "A lot"]);
    expect(parsePostForm({ ...poll, answerType: "scale", scaleLow: "x".repeat(41) }, "draft", now)).toMatchObject({ ok: false, field: "scale" });
  });
  it("an info post keeps its text and drops answers, Vad händer sen and ca N sek", () => {
    const r = parsePostForm({ ...poll, kind: "info", body: "Stängt på juldagen.", estSeconds: "30" }, "draft", now);
    expect(r.ok && [r.data.answer_type, r.data.options, r.data.body, r.data.what_next, r.data.est_seconds]).toEqual([
      null,
      null,
      "Stängt på juldagen.",
      null,
      null,
    ]);
    expect(parsePostForm({ ...poll, kind: "info", body: "x".repeat(601) }, "draft", now)).toMatchObject({ ok: false, field: "body" });
  });
  it("ca N sek is a whole number from 1 to 600", () => {
    expect(parsePostForm({ ...poll, estSeconds: "45" }, "draft", now)).toMatchObject({ ok: true, data: { est_seconds: 45 } });
    for (const bad of ["0", "601", "1.5", "abc", "-3"]) {
      expect(parsePostForm({ ...poll, estSeconds: bad }, "draft", now)).toMatchObject({ ok: false, field: "estSeconds" });
    }
  });
  it("needs a deadline in the future, after the opening and at most 120 days on", () => {
    expect(parsePostForm({ ...poll, closesDate: "" }, "draft", now)).toMatchObject({ ok: false, error: "dates", field: "closes" });
    expect(parsePostForm({ ...poll, closesDate: "2026-12-15" }, "draft", now)).toMatchObject({ ok: false, field: "closes" });
    expect(parsePostForm({ ...poll, opensDate: "2026-12-24", opensTime: "10:00" }, "draft", now)).toMatchObject({ ok: false, field: "closes" });
    expect(parsePostForm({ ...poll, closesDate: "2027-06-01" }, "draft", now)).toMatchObject({ ok: false, field: "closes" });
    expect(parsePostForm({ ...poll, opensDate: "2026-12-20", opensTime: "" }, "draft", now)).toMatchObject({ ok: false, field: "opens" });
    expect(parsePostForm({ ...poll, opensDate: "2026-12-20", opensTime: "09:00" }, "draft", now)).toMatchObject({
      ok: true,
      data: { opens_at: "2026-12-20T08:00:00.000Z" },
    });
  });
  it("an open post is checked against now, not against its old opening time", () => {
    expect(parsePostForm({ ...poll, opensDate: "2026-12-01", opensTime: "09:00" }, "open", now).ok).toBe(true);
  });
  it("a closed post's dates are not checked (the database keeps them)", () => {
    expect(parsePostForm({ ...poll, opensDate: "2026-11-01", opensTime: "09:00", closesDate: "2026-11-10" }, "closed", now).ok).toBe(true);
  });
});

describe("parseAnswer", () => {
  it("takes exactly one of choice, scale and text", () => {
    expect(parseAnswer({ postId: id, choice: 1 })).toEqual({ ok: true, postId: id, choice: 1, choices: null, scale: null, text: null });
    expect(parseAnswer({ postId: id, scale: 5 })).toMatchObject({ ok: true, scale: 5 });
    expect(parseAnswer({ postId: id })).toEqual({ ok: false, error: "invalid" });
    expect(parseAnswer({ postId: id, choice: 1, scale: 2 })).toEqual({ ok: false, error: "invalid" });
  });
  it("refuses values out of range and bad ids", () => {
    expect(parseAnswer({ postId: id, scale: 6 }).ok).toBe(false);
    expect(parseAnswer({ postId: id, scale: 0 }).ok).toBe(false);
    expect(parseAnswer({ postId: id, choice: -1 }).ok).toBe(false);
    expect(parseAnswer({ postId: id, choice: 1.5 }).ok).toBe(false);
    expect(parseAnswer({ postId: "not-an-id", choice: 1 }).ok).toBe(false);
  });
  it("cleans text answers; empty is 'empty', over 300 characters is refused", () => {
    expect(parseAnswer({ postId: id, text: "  Fler\u0000 kvällar  \r\n\r\n\r\ntack " })).toMatchObject({ ok: true, text: "Fler kvällar\n\ntack" });
    expect(parseAnswer({ postId: id, text: "   \n  " })).toEqual({ ok: false, error: "empty" });
    expect(parseAnswer({ postId: id, text: "x".repeat(301) })).toEqual({ ok: false, error: "invalid" });
    expect(parseAnswer({ postId: id, text: "😀".repeat(300) }).ok).toBe(true);
  });
});

describe("multiple choice (phase 14)", () => {
  it("keeps the options of a multiple-choice poll like a choice poll", () => {
    const r = parsePostForm({ ...poll, answerType: "multi" }, "draft", now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.answer_type).toBe("multi");
    expect(r.data.options).toEqual([{ sv: "Ja", en: "Yes" }, { sv: "Nej", en: null }]);
  });
  it("needs 2 to 6 options for a multiple-choice poll too", () => {
    expect(parsePostForm({ ...poll, answerType: "multi", options: [{ sv: "Ja", en: "" }] }, "draft", now)).toMatchObject({ ok: false, field: "options" });
  });
  it("takes several options, sorted and each once", () => {
    expect(parseAnswer({ postId: id, choices: [3, 0, 3] })).toEqual({ ok: true, postId: id, choice: null, choices: [0, 3], scale: null, text: null });
  });
  it("needs at least one option", () => {
    expect(parseAnswer({ postId: id, choices: [] })).toEqual({ ok: false, error: "empty" });
  });
  it("refuses options out of range and mixing with another answer", () => {
    expect(parseAnswer({ postId: id, choices: [-1] }).ok).toBe(false);
    expect(parseAnswer({ postId: id, choices: [1.5] }).ok).toBe(false);
    expect(parseAnswer({ postId: id, choices: [1], choice: 1 })).toEqual({ ok: false, error: "invalid" });
  });
});
