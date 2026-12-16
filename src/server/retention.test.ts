import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Account deletion and the retention job (plan S3): every deletion goes through public.delete_youth_account, and
 * the app itself never runs the real job. These read the source, like the moderator guard test.
 */

const src = join(__dirname, "..");
const read = (path: string) => readFileSync(join(src, path), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("account deletion", () => {
  const auth = read("server/auth/actions.ts");

  it("the youth app deletes accounts only through delete_youth_account", () => {
    expect(auth).toContain('rpc("delete_youth_account", { p_user: userId, p_dry_run: false })');
    expect(auth).not.toContain("deleteUser(");
  });

  it("Radera konto and leaving the consent screen both use it", () => {
    expect(auth.match(/await deleteYouthAccount\(/g)?.length).toBe(2);
  });

  it("only a deletion the database confirms counts as done", () => {
    expect(auth).toContain('?.result === "deleted"');
  });

  it("nothing else in the app deletes auth users, apart from undoing a half-made staff invite", () => {
    const users = files(src).filter((f) => readFileSync(f, "utf8").includes("deleteUser("));
    expect(users.map((f) => f.slice(src.length + 1).replace(/\\/g, "/"))).toEqual(["server/moderator/actions.ts"]);
    const invite = read("server/moderator/actions.ts");
    expect(invite.match(/deleteUser\(/g)?.length).toBe(1);
    expect(invite).toContain("Never leave a half-made account behind.");
  });
});

describe("the retention job from the app", () => {
  it("the app only ever asks for a dry run", () => {
    let found = 0;
    for (const file of files(src)) {
      const text = readFileSync(file, "utf8");
      if (!text.includes(`"run_retention"`)) continue;
      found += 1;
      expect(text, file).toContain('rpc("run_retention", retentionJobArgs(true))');
      expect(text, file).not.toMatch(/retentionJobArgs\(\s*false/);
      expect(text, file).not.toMatch(/p_dry_run:\s*false[^}]*run_retention|run_retention[^}]*p_dry_run:\s*false/);
    }
    expect(found).toBe(1);
  });

  it("only admins can read the overview, and only the admin page loads it", () => {
    expect(read("server/moderator/retentionData.ts")).toContain('if (staff.role !== "admin") throw');
    const users = files(join(src, "app")).filter((f) => readFileSync(f, "utf8").includes("getRetentionOverview"));
    expect(users.map((f) => f.slice(src.length + 1).replace(/\\/g, "/"))).toEqual(["app/(moderator)/moderator/(area)/admin/page.tsx"]);
  });
});
