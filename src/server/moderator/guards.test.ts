import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Source checks for the moderator area (brief 4): every moderator server action and page checks the role
 * on the server itself, and no youth screen links to the area. A new action or page without the check
 * makes this test fail.
 */

const root = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) files(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts")) out.push(path.replace(/\\/g, "/"));
  }
  return out;
}

/** Exported async functions and their bodies (up to the next export). */
function exportedFunctions(source: string): { name: string; body: string }[] {
  const parts = source.split(/\nexport async function /).slice(1);
  return parts.map((part) => ({ name: part.slice(0, part.indexOf("(")), body: part }));
}

describe("moderator server actions", () => {
  const source = read("server/moderator/actions.ts");
  const actions = exportedFunctions(source);
  const adminOnly = ["inviteModerator", "resendInvite", "resetTwoFactor", "setModeratorActive", "undoMerge"];

  it("is a server action file", () => expect(source.startsWith('"use server";')).toBe(true));
  it("has the expected actions", () =>
    expect(actions.map((a) => a.name).sort()).toEqual(
      [
        "approveIdea",
        "dismissDuplicates",
        "editIdea",
        "inviteModerator",
        "markReviewed",
        "mergeIdeas",
        "removeIdea",
        "resendInvite",
        "resetTwoFactor",
        "searchMergeIdeas",
        "setModeratorActive",
        "undoMerge",
      ].sort(),
    ));
  it.each(actions.map((a) => [a.name, a.body] as const))("%s checks the role before anything else", (name, body) => {
    const firstLine = body.split("\n").find((line, n) => n > 0 && line.trim() !== "")?.trim();
    const expected = adminOnly.includes(name)
      ? "const staff = await requireStaffAction({ admin: true });"
      : "const staff = await requireStaffAction();";
    expect(firstLine).toBe(expected);
    expect(body).toMatch(/if \(!staff\) return (fail\("session"\)|\{ ok: false, error: "session" \});/);
  });
  it("passes the checked account to the database, never an id from the client", () => {
    for (const { body } of actions) {
      if (body.includes(".rpc(\"mod_") || body.includes(".rpc(\"set_staff") || body.includes(".rpc(\"make_moderator")) {
        expect(body).toContain("p_actor: staff.userId");
      }
    }
  });
});

describe("moderator post actions (Frågor och inlägg)", () => {
  const source = read("server/moderator/postActions.ts");
  const actions = exportedFunctions(source);
  const adminOnly = ["unhideAnswer"];
  it("is a server action file", () => expect(source.startsWith('"use server";')).toBe(true));
  it("has the expected actions", () =>
    expect(actions.map((a) => a.name).sort()).toEqual(["closePost", "deletePost", "hideAnswer", "publishPost", "savePost", "unhideAnswer"]));
  it.each(actions.map((a) => [a.name, a.body] as const))("%s checks the role before anything else", (name, body) => {
    const firstLine = body.split("\n").find((line, n) => n > 0 && line.trim() !== "")?.trim();
    expect(firstLine).toBe(
      adminOnly.includes(name) ? "const staff = await requireStaffAction({ admin: true });" : "const staff = await requireStaffAction();",
    );
    expect(body).toContain('if (!staff) return { ok: false, error: "session" };');
  });
  it("passes the checked account to the database", () => {
    for (const { body } of actions) expect(body).toContain("p_actor: staff.userId");
  });
});

describe("moderator idea actions (Idéer, Månadens topp 5)", () => {
  const source = read("server/moderator/ideaActions.ts");
  const actions = exportedFunctions(source);
  it("is a server action file", () => expect(source.startsWith('"use server";')).toBe(true));
  it("has the expected actions", () => expect(actions.map((a) => a.name).sort()).toEqual(["sendTopFive", "setCouncilReply", "setIdeaStatus"]));
  it.each(actions.map((a) => [a.name, a.body] as const))("%s checks the role before anything else", (_name, body) => {
    const firstLine = body.split("\n").find((line, n) => n > 0 && line.trim() !== "")?.trim();
    expect(firstLine).toBe("const staff = await requireStaffAction();");
    expect(body).toMatch(/if \(!staff\) return (fail\("session"\)|\{ ok: false, error: "session" \});/);
    expect(body).toContain("p_actor: staff.userId");
  });
});

describe("moderator event actions (Events)", () => {
  const source = read("server/moderator/eventActions.ts");
  const actions = exportedFunctions(source);
  it("is a server action file", () => expect(source.startsWith('"use server";')).toBe(true));
  it("has the expected actions", () => expect(actions.map((a) => a.name).sort()).toEqual(["cancelEvent", "markIdeaDone", "saveEvent"]));
  it.each(actions.map((a) => [a.name, a.body] as const))("%s checks the role before anything else", (_name, body) => {
    const firstLine = body.split("\n").find((line, n) => n > 0 && line.trim() !== "")?.trim();
    expect(firstLine).toBe("const staff = await requireStaffAction();");
    expect(body).toMatch(/if \(!staff\) return (fail\("session"\)|\{ ok: false, error: "session" \});/);
    expect(body).toContain("p_actor: staff.userId");
  });
});

describe("youth event answers", () => {
  const source = read("server/events/actions.ts");
  it("verify the youth account in the app and never take a user id from the client", () => {
    expect(source).toContain("await youthAccount()");
    expect(source).toContain("p_user: account.userId");
    expect(source).not.toMatch(/p_user: input/);
  });
  it("check the signature of an answer link before the database is asked", () => {
    const body = source.slice(source.indexOf("export async function answerInvite"));
    expect(body.indexOf("verifyInvite(")).toBeGreaterThan(-1);
    expect(body.indexOf("verifyInvite(")).toBeLessThan(body.indexOf('rpc("rsvp_by_token"'));
  });
});

describe("youth answers", () => {
  const source = read("server/posts/actions.ts");
  it("verify the youth account and never take a user id from the client", () => {
    expect(source).toContain("await youthAccount()");
    expect(source).toContain("p_user: account.userId");
  });
});

describe("moderator sign-in actions", () => {
  const source = read("server/moderator/authActions.ts");
  const actions = exportedFunctions(source);
  it("are exactly the ones that start or end a session", () =>
    expect(actions.map((a) => a.name).sort()).toEqual(
      [
        "acceptInvite",
        "acceptRecovery",
        "chooseModeratorPassword",
        "moderatorSecondFactor",
        "moderatorSignIn",
        "moderatorSignOut",
        "moderatorVerifyCode",
        "recoveryVerifyCode",
        "requestPasswordReset",
        "resetModeratorPassword",
      ].sort(),
    ));
  it.each(actions.filter((a) => a.name !== "moderatorSignOut").map((a) => [a.name, a.body] as const))(
    "%s checks that the account is active staff",
    (_name, body) => expect(body).toContain("isActiveStaff("),
  );
});

describe("moderator pages", () => {
  const pages = files("app/(moderator)").filter((p) => p.endsWith("/page.tsx"));
  it("exist", () => expect(pages.length).toBeGreaterThanOrEqual(6));
  it.each(pages)("%s checks access on the server", (page) => {
    const source = read(page);
    const isOpenPage = page.includes("/login/") || page.includes("/valkommen/") || page.includes("/nytt-losenord/");
    expect(source).toMatch(isOpenPage ? /guardOpenPage\(\)|signInPageAccess\(\)/ : /await requireStaffPage\(/);
  });
  it("the admin page needs an admin", () => expect(read("app/(moderator)/moderator/(area)/admin/page.tsx")).toContain("requireStaffPage({ admin: true })"));
});

describe("youth screens", () => {
  const youthFiles = [...files("app/(youth)"), ...files("components/screens"), ...files("components/youth")].filter(
    (p) => !p.includes("/Moderator"),
  );
  it.each(youthFiles)("%s never links to the moderator area", (file) => {
    const source = read(file);
    expect(source).not.toMatch(/["'`]\/moderator/);
    expect(source).not.toContain("moderatorPaths");
    expect(source).not.toContain("server/moderator");
  });
});

describe("moderator guard (phase 16: one round trip, same checks)", () => {
  const source = read("server/moderator/guard.ts");
  const readSession = source.slice(source.indexOf("export async function readSession"), source.indexOf("const readStaffSession"));
  it("verifies the token's signature and asks the auth server, and both must agree on the user", () => {
    expect(readSession).toContain("supabase.auth.getClaims()");
    expect(readSession).toContain("supabase.auth.getUser()");
    expect(readSession).toContain("if (!user || claims.sub !== user.id) return signedOut;");
  });
  it("decides the role and two-factor rules on every call, sharing only the session read within a request", () => {
    expect(source).toContain("const readStaffSession = cache(readSession);");
    const check = source.slice(source.indexOf("async function check("), source.indexOf("export async function requireStaffPage"));
    expect(check).toContain("await readStaffSession()");
    expect(check).toContain("decideAccess(");
  });
});

describe("moderator actions answer with the new page (phase 16)", () => {
  const reads = ["searchMergeIdeas", "savePost"];
  const all = ["server/moderator/actions.ts", "server/moderator/ideaActions.ts", "server/moderator/postActions.ts", "server/moderator/eventActions.ts"].flatMap(
    (file) => exportedFunctions(read(file)),
  );
  it.each(all.filter((a) => !reads.includes(a.name)).map((a) => [a.name, a.body] as const))("%s calls refresh() only after the check", (_name, body) => {
    expect(body.indexOf("refresh();")).toBeGreaterThan(body.indexOf("if (!staff) return"));
  });
});
