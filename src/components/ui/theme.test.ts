import { describe, expect, it } from "vitest";
import { isModeratorPath, startTheme, themeBootScript } from "./theme";

/** Runs the real boot script against a fake page and returns the theme it leaves. */
function boot(pathname: string, saved: string | null, storageBlocked = false): string | undefined {
  const dataset: Record<string, string> = { theme: "dark" }; // as rendered by the server
  const localStorage = {
    getItem: () => {
      if (storageBlocked) throw new Error("blocked");
      return saved;
    },
  };
  new Function("location", "localStorage", "document", themeBootScript)({ pathname }, localStorage, { documentElement: { dataset } });
  return dataset.theme;
}

describe("start theme (owner, phase 14)", () => {
  it("youth pages start dark; a saved light choice wins", () => {
    expect(startTheme("/", null)).toBe("dark");
    expect(startTheme("/topplista", "light")).toBe("light");
    expect(startTheme("/events/abc", "dark")).toBe("dark");
  });
  it("the moderator area is always light", () => {
    for (const path of ["/moderator", "/moderator/ko", "/moderator/login"]) {
      expect(isModeratorPath(path)).toBe(true);
      expect(startTheme(path, "dark")).toBe("light");
    }
    expect(isModeratorPath("/moderatorer")).toBe(false);
  });
  it("the boot script does the same before the first paint", () => {
    expect(boot("/", null)).toBe("dark");
    expect(boot("/", "light")).toBeUndefined();
    expect(boot("/moderator/ko", "dark")).toBeUndefined();
    expect(boot("/moderator", null, true)).toBeUndefined();
    expect(boot("/", null, true)).toBe("dark");
    expect(boot("/moderatorer", null)).toBe("dark");
  });
});
