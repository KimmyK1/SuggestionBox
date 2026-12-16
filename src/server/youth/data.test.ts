import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/client", () => ({ createAdminClient: () => null, createUserClient: () => null }));

const { toQuestion } = await import("./data");

/* How the server builds a poll for young people (plan O4-1, O4-5). */

const now = new Date("2026-12-16T12:00:00Z");

const row = {
  id: "00000000-0000-4000-a000-000000000011",
  kind: "poll",
  source: "kom",
  title: "Var känner du dig otrygg?",
  title_en: "Where do you feel unsafe?",
  body: null,
  body_en: null,
  answer_type: "choice" as const,
  options: [
    { sv: "Brommaplan", en: "Brommaplan" },
    { sv: "I parker", en: "In parks" },
  ],
  scale_low: null,
  scale_high: null,
  scale_low_en: null,
  scale_high_en: null,
  what_next: "Svaren används 2027.",
  what_next_en: "The answers are used in 2027.",
  est_seconds: 30,
  opens_at: "2026-12-01T08:00:00Z",
  closes_at: "2026-12-20T22:59:00Z",
  status: "published",
  is_seed: false,
};
const counts = (a: number, b: number) => [
  { post_id: row.id, value: 0, answers: a },
  { post_id: row.id, value: 1, answers: b },
];
const mine = { post_id: row.id, choice_index: 1, scale_value: null };

describe("toQuestion", () => {
  it("keeps English when every text has it", () => {
    const q = toQuestion(row, now, []);
    expect(q.title.en).toBe("Where do you feel unsafe?");
    expect(q.whatNext?.en).toBe("The answers are used in 2027.");
  });
  it("shows the whole post in Swedish when one English text is missing", () => {
    const q = toQuestion({ ...row, what_next_en: null }, now, []);
    expect(q.title).toEqual({ sv: "Var känner du dig otrygg?", en: null });
    expect(q.options.map((o) => o.en)).toEqual([null, null]);
    expect(q.whatNext).toEqual({ sv: "Svaren används 2027.", en: null });
  });
  it("treats plain string options (no English) as missing English", () => {
    const q = toQuestion({ ...row, options: ["Brommaplan", "I parker"] }, now, []);
    expect(q.title.en).toBeNull();
  });
  it("sends no counts under the minimum, only that there are too few", () => {
    const q = toQuestion(row, now, counts(1, 3), mine);
    expect(q.results).toBeNull();
    expect(q.fewAnswers).toBe(true);
  });
  it("sends the counts from the minimum", () => {
    const q = toQuestion(row, now, counts(2, 3), mine);
    expect(q.results).toEqual([2, 3]);
    expect(q.fewAnswers).toBe(false);
  });
  it("closed polls follow the same minimum", () => {
    const q = toQuestion({ ...row, status: "closed" }, now, counts(1, 1));
    expect(q.results).toBeNull();
    expect(q.fewAnswers).toBe(true);
  });
  it("an open poll not answered shows neither counts nor the note", () => {
    const q = toQuestion(row, now, counts(10, 10));
    expect(q.results).toBeNull();
    expect(q.fewAnswers).toBe(false);
  });
});

describe("toQuestion, multiple choice (phase 14)", () => {
  const multiRow = { ...row, answer_type: "multi" as const };
  // 3 people answered; together they picked 7 options.
  const rows = (a: number, b: number, people: number) => [
    { post_id: row.id, value: 0, answers: a, respondents: people },
    { post_id: row.id, value: 1, answers: b, respondents: people },
  ];
  const mineMulti = { post_id: row.id, choice_index: null, choice_indexes: [0, 1], scale_value: null };

  it("reads the person's own options", () => {
    const q = toQuestion(multiRow, now, rows(5, 4, 6), mineMulti);
    expect(q.myAnswer).toEqual({ kind: "multi", values: [0, 1] });
  });
  it("counts people, not picked options, for the minimum", () => {
    const q = toQuestion(multiRow, now, rows(3, 3, 4), mineMulti);
    expect(q.results).toBeNull();
    expect(q.fewAnswers).toBe(true);
  });
  it("sends the counts and the number of people from the minimum", () => {
    const q = toQuestion(multiRow, now, rows(5, 4, 6), mineMulti);
    expect(q.results).toEqual([5, 4]);
    expect(q.respondents).toBe(6);
  });
});
