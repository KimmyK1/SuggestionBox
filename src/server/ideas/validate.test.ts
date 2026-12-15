import { describe, expect, it } from "vitest";
import { parseIdea } from "./validate";

/* Server-side validation of a new idea (brief 5.5, decision Q2). */

const ok = {
  title: "Grillplats i parken",
  description: "",
  category: "ute",
  place: null,
  wantsToHelp: false,
  promptId: null,
};

describe("parseIdea", () => {
  it("accepts a normal idea and turns an empty description into null", () => {
    expect(parseIdea(ok)).toEqual({ ...ok, description: null });
  });
  it("trims the title and joins whitespace and line breaks into single spaces", () => {
    expect(parseIdea({ ...ok, title: "  Grill \n\n plats\t i parken  " })?.title).toBe("Grill plats i parken");
  });
  it("keeps line breaks in the description but no more than one empty line", () => {
    expect(parseIdea({ ...ok, description: "Rad ett\r\n\r\n\r\n\r\nRad två  " })?.description).toBe("Rad ett\n\nRad två");
  });
  it("removes control characters", () => {
    expect(parseIdea({ ...ok, title: "Grill\u0000plats\u0007 nu" })?.title).toBe("Grill plats nu");
  });
  it("needs a title of 4 to 60 characters", () => {
    expect(parseIdea({ ...ok, title: "Bio" })).toBeNull();
    expect(parseIdea({ ...ok, title: "   Bio    " })).toBeNull();
    expect(parseIdea({ ...ok, title: "Bion" })).not.toBeNull();
    expect(parseIdea({ ...ok, title: "a".repeat(60) })).not.toBeNull();
    expect(parseIdea({ ...ok, title: "a".repeat(61) })).toBeNull();
  });
  it("counts an emoji as one character, like the database", () => {
    expect(parseIdea({ ...ok, title: "⚽".repeat(60) })).not.toBeNull();
    expect(parseIdea({ ...ok, description: "😀".repeat(280) })).not.toBeNull();
    expect(parseIdea({ ...ok, description: "😀".repeat(281) })).toBeNull();
  });
  it("allows a description of up to 280 characters", () => {
    expect(parseIdea({ ...ok, description: "x".repeat(280) })).not.toBeNull();
    expect(parseIdea({ ...ok, description: "x".repeat(281) })).toBeNull();
  });
  it("needs a category and a place from the config lists", () => {
    expect(parseIdea({ ...ok, category: null })).toBeNull();
    expect(parseIdea({ ...ok, category: "fotboll" })).toBeNull();
    expect(parseIdea({ ...ok, place: "hela" })?.place).toBe("hela");
    expect(parseIdea({ ...ok, place: "Hela Bromma" })).toBeNull();
  });
  it("only links a question by a real id", () => {
    expect(parseIdea({ ...ok, promptId: "not-an-id" })).toBeNull();
    expect(parseIdea({ ...ok, promptId: "3f2b8c1e-7a4d-4e5f-9a6b-1c2d3e4f5a6b" })).not.toBeNull();
  });
  it("rejects missing or wrongly typed fields", () => {
    expect(parseIdea({ ...ok, wantsToHelp: "yes" })).toBeNull();
    expect(parseIdea(null)).toBeNull();
    expect(parseIdea("Grillplats")).toBeNull();
  });
});
