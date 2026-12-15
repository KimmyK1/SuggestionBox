import { describe, expect, it } from "vitest";
import { decideAccess, moderatorRoute, openPageAllowed, parseAmr, type AmrEntry } from "./moderatorAccess";

const NOW = 1_800_000_000;
const HOURS = 12;
const user = "11111111-1111-4111-8111-111111111111";

const pw = (ago = 60): AmrEntry => ({ method: "password", timestamp: NOW - ago });
const totp = (ago = 30): AmrEntry => ({ method: "totp", timestamp: NOW - ago });
const otp = (ago = 60): AmrEntry => ({ method: "otp", timestamp: NOW - ago });

function decide(amr: AmrEntry[], aal: string | null, profile: { role: string; active: boolean } | null, needAdmin = false) {
  return decideAccess({ claims: { userId: user, aal, amr }, profile, nowSeconds: NOW, sessionHours: HOURS, needAdmin }).kind;
}

describe("decideAccess: youth accounts always get a 404", () => {
  const youth = { role: "youth", active: true };
  it("youth signed in with the email code", () => expect(decide([otp()], "aal1", youth)).toBe("notFound"));
  it("youth with a password and two-factor (added outside the app)", () => expect(decide([pw(), totp()], "aal2", youth)).toBe("notFound"));
  it("youth on an admin page", () => expect(decide([pw(), totp()], "aal2", youth, true)).toBe("notFound"));
  it("account without a profile", () => expect(decide([pw(), totp()], "aal2", null)).toBe("notFound"));
  it("unknown role", () => expect(decide([pw(), totp()], "aal2", { role: "owner", active: true })).toBe("notFound"));
});

describe("decideAccess: deactivated staff get a 404", () => {
  it("moderator", () => expect(decide([pw(), totp()], "aal2", { role: "moderator", active: false })).toBe("notFound"));
  it("admin", () => expect(decide([pw(), totp()], "aal2", { role: "admin", active: false })).toBe("notFound"));
});

describe("decideAccess: staff", () => {
  const mod = { role: "moderator", active: true };
  const admin = { role: "admin", active: true };
  it("no session goes to sign-in", () =>
    expect(decideAccess({ claims: null, profile: null, nowSeconds: NOW, sessionHours: HOURS }).kind).toBe("signIn"));
  it("password only needs the second factor", () => expect(decide([pw()], "aal1", mod)).toBe("secondFactor"));
  it("aal2 claimed without a totp entry still needs the second factor", () => expect(decide([pw()], "aal2", mod)).toBe("secondFactor"));
  it("totp entry with aal1 still needs the second factor", () => expect(decide([pw(), totp()], "aal1", mod)).toBe("secondFactor"));
  it("password and totp is allowed", () => expect(decide([pw(), totp()], "aal2", mod)).toBe("allow"));
  it("returns the role", () =>
    expect(decideAccess({ claims: { userId: user, aal: "aal2", amr: [pw(), totp()] }, profile: admin, nowSeconds: NOW, sessionHours: HOURS })).toEqual({
      kind: "allow",
      role: "admin",
    }));
  it("email code plus totp without the password is not enough", () => expect(decide([otp(), totp()], "aal2", mod)).toBe("expired"));
  it("invite link session is not enough", () => expect(decide([{ method: "invite", timestamp: NOW - 10 }], "aal1", mod)).toBe("expired"));
  it("session older than the limit has expired", () => expect(decide([pw(HOURS * 3600 + 1), totp()], "aal2", mod)).toBe("expired"));
  it("session exactly at the limit is still allowed", () => expect(decide([pw(HOURS * 3600), totp()], "aal2", mod)).toBe("allow"));
  it("the newest password sign-in counts", () => expect(decide([pw(HOURS * 3600 * 3), pw(60), totp()], "aal2", mod)).toBe("allow"));
  it("a sign-in time far in the future is refused", () => expect(decide([pw(-3600), totp()], "aal2", mod)).toBe("expired"));
  it("moderator on an admin page gets a 404", () => expect(decide([pw(), totp()], "aal2", mod, true)).toBe("notFound"));
  it("admin on an admin page is allowed", () => expect(decide([pw(), totp()], "aal2", admin, true)).toBe("allow"));
});

describe("moderatorRoute", () => {
  it.each([
    ["/moderator", "area"],
    ["/moderator/", "area"],
    ["/moderator/ko", "area"],
    ["/moderator/admin", "area"],
    ["/moderator/anything/deeper", "area"],
    ["/moderator/login", "signIn"],
    ["/moderator/login/", "signIn"],
    ["/moderator/valkommen", "welcome"],
    ["/moderatorx", null],
    ["/moderator-login", null],
    ["/", null],
    ["/i/abc", null],
  ])("%s is %s", (path, kind) => expect(moderatorRoute(path)).toBe(kind));
});

describe("openPageAllowed (sign-in and welcome pages)", () => {
  const claims = { userId: user, aal: "aal1", amr: [otp()] };
  it("signed out", () => expect(openPageAllowed(null, null)).toBe(true));
  it("youth gets a 404", () => expect(openPageAllowed(claims, { role: "youth", active: true })).toBe(false));
  it("deactivated staff gets a 404", () => expect(openPageAllowed(claims, { role: "moderator", active: false })).toBe(false));
  it("staff may open it", () => expect(openPageAllowed(claims, { role: "moderator", active: true })).toBe(true));
});

describe("parseAmr", () => {
  it("keeps well-formed entries only", () =>
    expect(parseAmr([{ method: "password", timestamp: 1 }, { method: 3 }, "x", null, { method: "totp", timestamp: "2" }])).toEqual([
      { method: "password", timestamp: 1 },
    ]));
  it("ignores a missing claim", () => expect(parseAmr(undefined)).toEqual([]));
});
