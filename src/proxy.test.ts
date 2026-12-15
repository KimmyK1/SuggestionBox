import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The request proxy in front of the moderator area (brief 4): Supabase is replaced by a fake that returns
 * the session and profile each test sets, so the real proxy code runs for every kind of visitor.
 */

type Claims = { sub: string; aal: string; amr: { method: string; timestamp: number }[] } | null;
const state: { claims: Claims; profile: { role: string; active: boolean } | null; signedOut: boolean } = {
  claims: null,
  profile: null,
  signedOut: false,
};

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }),
      signOut: async () => {
        state.signedOut = true;
        return { error: null };
      },
    },
  }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.profile, error: null }) }),
      }),
    }),
  }),
}));

const { proxy, config } = await import("./proxy");

const now = () => Math.floor(Date.now() / 1000);
const staffSession = (): Claims => ({
  sub: "11111111-1111-4111-8111-111111111111",
  aal: "aal2",
  amr: [
    { method: "password", timestamp: now() - 60 },
    { method: "totp", timestamp: now() - 30 },
  ],
});
const youthSession = (): Claims => ({
  sub: "22222222-2222-4222-8222-222222222222",
  aal: "aal1",
  amr: [{ method: "otp", timestamp: now() - 60 }],
});

function request(path: string, signedIn: boolean) {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    headers: signedIn ? { cookie: "sb-test-auth-token=x" } : {},
  });
}

/** What the visitor gets: a 404, a redirect to a path, or the page itself. */
async function outcome(path: string, signedIn = true): Promise<string> {
  const res = await proxy(request(path, signedIn));
  if (res.status === 404) return "404";
  const location = res.headers.get("location");
  if (location) return `redirect ${new URL(location).pathname}`;
  return "page";
}

beforeEach(() => {
  process.env.SUPABASE_URL = "http://supabase.test";
  process.env.SUPABASE_PUBLISHABLE_KEY = "publishable";
  process.env.SUPABASE_SECRET_KEY = "secret";
  state.claims = null;
  state.profile = null;
  state.signedOut = false;
});

const areaPaths = ["/moderator", "/moderator/ko", "/moderator/ko?flik=anmalda", "/moderator/logg", "/moderator/admin", "/moderator/nothing-here"];

describe("youth account on moderator routes", () => {
  beforeEach(() => {
    state.claims = youthSession();
    state.profile = { role: "youth", active: true };
  });
  it.each([...areaPaths, "/moderator/login", "/moderator/valkommen", "/moderator/valkommen?token_hash=abc"])("%s is a 404", async (path) => {
    expect(await outcome(path)).toBe("404");
  });
  it("the 404 is a rewrite to a path that does not exist, like any unknown address", async () => {
    const res = await proxy(request("/moderator/ko", true));
    expect(res.headers.get("x-middleware-rewrite")).toContain("/_hmo-not-found");
  });
  it("youth pages still work", async () => {
    expect(await outcome("/")).toBe("page");
    expect(await outcome("/mina-ideer")).toBe("page");
  });
});

describe("youth account with a password and two-factor added outside the app", () => {
  it("still gets a 404", async () => {
    state.claims = staffSession();
    state.profile = { role: "youth", active: true };
    expect(await outcome("/moderator/ko")).toBe("404");
  });
});

describe("signed-out visitor", () => {
  it.each(areaPaths)("%s goes to the sign-in", async (path) => {
    expect(await outcome(path, false)).toBe("redirect /moderator/login");
  });
  it("sees the sign-in page", async () => expect(await outcome("/moderator/login", false)).toBe("page"));
  it("sees the welcome page", async () => expect(await outcome("/moderator/valkommen", false)).toBe("page"));
});

describe("staff", () => {
  it("with password and two-factor gets the page", async () => {
    state.claims = staffSession();
    state.profile = { role: "moderator", active: true };
    expect(await outcome("/moderator/ko")).toBe("page");
  });
  it("without the second factor goes to the sign-in", async () => {
    state.claims = { ...staffSession()!, aal: "aal1", amr: [{ method: "password", timestamp: now() - 60 }] };
    state.profile = { role: "moderator", active: true };
    expect(await outcome("/moderator/ko")).toBe("redirect /moderator/login");
    expect(state.signedOut).toBe(false);
  });
  it("with an old session is signed out and goes to the sign-in", async () => {
    state.claims = { ...staffSession()!, amr: [{ method: "password", timestamp: now() - 13 * 3600 }, { method: "totp", timestamp: now() - 13 * 3600 }] };
    state.profile = { role: "admin", active: true };
    expect(await outcome("/moderator/ko")).toBe("redirect /moderator/login");
    expect(state.signedOut).toBe(true);
  });
  it("deactivated gets a 404", async () => {
    state.claims = staffSession();
    state.profile = { role: "moderator", active: false };
    expect(await outcome("/moderator/ko")).toBe("404");
    expect(await outcome("/moderator/login")).toBe("404");
  });
});

describe("matcher", () => {
  it("runs the proxy on every moderator route", () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/moderator", "/moderator/ko", "/moderator/login", "/moderator/admin"]) expect(pattern.test(path)).toBe(true);
  });
});
