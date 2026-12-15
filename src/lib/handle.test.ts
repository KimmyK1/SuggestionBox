import { describe, expect, it } from "vitest";
import { handleCode } from "./handle";

const a = "4f9a2c3e-1111-4111-8111-111111111111";
const b = "4f9a2c3e-2222-4222-8222-222222222222";

describe("handleCode (anonymous handle for moderators)", () => {
  it("is the same for the same person", () => expect(handleCode(a, "secret", 4)).toBe(handleCode(a, "secret", 4)));
  it("is 4 upper-case hex characters", () => expect(handleCode(a, "secret", 4)).toMatch(/^[0-9A-F]{4}$/));
  it("differs between people", () => expect(handleCode(a, "secret", 4)).not.toBe(handleCode(b, "secret", 4)));
  it("depends on the server secret, so it cannot be computed from the id alone", () =>
    expect(handleCode(a, "secret", 8)).not.toBe(handleCode(a, "other", 8)));
});
