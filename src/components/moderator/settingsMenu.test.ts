import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { storageKeys } from "@/config/app";
import en from "@/i18n/en.json";
import sv from "@/i18n/sv.json";
import { applyTheme, startTheme, themeBootScript, type ThemeEnv } from "@/components/ui/theme";
import { forgetTourStep, tourInProgress } from "./ModTour";
import { settingsMenu, showModTour, type SettingsEvent } from "./settingsMenu";

/* The settings menu in the moderator sidebar and the moderator's dark mode (phase 17). */

/** A fake page: <html> as the server renders it (dark, the youth default) and a localStorage. */
function fakePage(saved: Record<string, string> = {}, opts: { blocked?: boolean; reducedMotion?: boolean } = {}) {
  const store = new Map(Object.entries(saved));
  const classes = new Set<string>();
  const timers: (() => void)[] = [];
  const storage = {
    getItem: (key: string) => {
      if (opts.blocked) throw new Error("blocked");
      return store.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (opts.blocked) throw new Error("blocked");
      store.set(key, value);
    },
  };
  const env: ThemeEnv = {
    root: { dataset: { theme: "dark" }, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    storage,
    reducedMotion: opts.reducedMotion ?? false,
    later: (fn) => timers.push(fn),
  };
  return { env, store, classes, timers, storage };
}

/** Runs the real boot script, as a reload of the page does, against the page's storage. */
function reload(pathname: string, storage: ThemeEnv["storage"]): string | undefined {
  const dataset: Record<string, string> = { theme: "dark" };
  new Function("location", "localStorage", "document", themeBootScript)({ pathname }, storage, { documentElement: { dataset } });
  return dataset.theme;
}

/** Sends several events from a closed menu and returns the last result and every effect on the way. */
function run(events: SettingsEvent[]) {
  let open = false;
  const effects = [];
  for (const event of events) {
    const result = settingsMenu(open, event);
    open = result.open;
    effects.push(...result.effects);
  }
  return { open, effects };
}

describe("settings menu", () => {
  it("opens from the settings button and moves the focus into it", () => {
    expect(settingsMenu(false, { type: "button" })).toEqual({ open: true, effects: [{ type: "focusPanel" }] });
  });
  it("closes from the button again, with Escape and on a click outside", () => {
    expect(run([{ type: "button" }, { type: "button" }]).open).toBe(false);
    expect(run([{ type: "button" }, { type: "outside" }]).open).toBe(false);
    const escaped = settingsMenu(true, { type: "escape" });
    expect(escaped.open).toBe(false);
    /* From the keyboard the focus goes back to the button, so the moderator is not lost in the page. */
    expect(escaped.effects).toEqual([{ type: "focusButton" }]);
  });
  it("does nothing on Escape or an outside click while closed", () => {
    expect(settingsMenu(false, { type: "escape" })).toEqual({ open: false, effects: [] });
    expect(settingsMenu(false, { type: "outside" })).toEqual({ open: false, effects: [] });
  });
  it("keeps the menu open while the dark mode switch is used", () => {
    expect(settingsMenu(true, { type: "dark", on: true })).toEqual({ open: true, effects: [{ type: "theme", theme: "dark" }] });
    expect(settingsMenu(true, { type: "dark", on: false })).toEqual({ open: true, effects: [{ type: "theme", theme: "light" }] });
  });
  it("Visa guiden igen closes the menu and starts the tour", () => {
    expect(settingsMenu(true, { type: "guide" })).toEqual({ open: false, effects: [{ type: "tour" }] });
  });
  it("has its texts in both languages and no language setting", () => {
    for (const dict of [sv, en]) {
      expect(dict.mod.settings.label.length).toBeGreaterThan(0);
      expect(dict.mod.settings.dark.length).toBeGreaterThan(0);
      expect(dict.mod.tour.again.length).toBeGreaterThan(0);
    }
    expect(sv.mod.settings).toEqual({ label: "Inställningar", dark: "Mörkt läge" });
    expect(en.mod.settings).toEqual({ label: "Settings", dark: "Dark mode" });
  });
  it("sits in the sidebar above Logga ut, in place of the old link", () => {
    const shell = readFileSync(new URL("./ModShell.tsx", import.meta.url), "utf8");
    const settingsAt = shell.indexOf("<ModSettings");
    expect(settingsAt).toBeGreaterThan(0);
    expect(settingsAt).toBeLessThan(shell.indexOf("moderatorSignOut}"));
    expect(shell).not.toContain('t("mod.tour.again")');
  });
  it("puts the panel after the button in the page order, so Tab goes from the button into it", () => {
    const menu = readFileSync(new URL("./ModSettings.tsx", import.meta.url), "utf8");
    expect(menu.indexOf("ref={buttonRef}")).toBeGreaterThan(0);
    expect(menu.indexOf("ref={buttonRef}")).toBeLessThan(menu.indexOf("ref={panelRef}"));
    expect(menu).toContain("aria-expanded={open}");
    expect(menu).toContain("<Switch"); // the shared switch, a button with role="switch" and aria-checked
  });
});

describe("Visa guiden igen from the menu", () => {
  it("shows the tour even after it has been seen", () => {
    expect(showModTour("auto", true)).toBe(false);
    expect(showModTour("replay", true)).toBe(true);
    expect(showModTour("auto", false)).toBe(true);
    expect(showModTour("off", false)).toBe(false);
  });
  it("starts from the first step", () => {
    forgetTourStep();
    expect(tourInProgress()).toBe(false);
  });
});

describe("moderator dark mode (phase 17)", () => {
  it("is light by default, also when the youth app is dark on the same device", () => {
    expect(startTheme("/moderator/ko", null, null)).toBe("light");
    expect(reload("/moderator/ko", fakePage().storage)).toBeUndefined();
    expect(reload("/moderator/ko", fakePage({ [storageKeys.theme]: "dark" }).storage)).toBeUndefined();
  });
  it("the switch turns dark mode on and off at once", () => {
    const page = fakePage();
    page.env.root.dataset.theme = undefined;
    applyTheme("dark", storageKeys.modTheme, page.env);
    expect(page.env.root.dataset.theme).toBe("dark");
    applyTheme("light", storageKeys.modTheme, page.env);
    expect(page.env.root.dataset.theme).toBeUndefined();
  });
  it("is remembered after a reload, on every moderator page", () => {
    const page = fakePage();
    applyTheme("dark", storageKeys.modTheme, page.env);
    expect(page.store.get(storageKeys.modTheme)).toBe("dark");
    for (const path of ["/moderator", "/moderator/ko", "/moderator/statistik", "/moderator/login", "/moderator/valkommen", "/moderator/nytt-losenord"]) {
      expect(reload(path, page.storage)).toBe("dark");
    }
    applyTheme("light", storageKeys.modTheme, page.env);
    expect(reload("/moderator/ko", page.storage)).toBeUndefined();
  });
  it("does not change the youth app's theme, and the youth choice does not change the moderator's", () => {
    const page = fakePage({ [storageKeys.theme]: "light" });
    applyTheme("dark", storageKeys.modTheme, page.env);
    expect(page.store.get(storageKeys.theme)).toBe("light");
    expect(reload("/", page.storage)).toBeUndefined();
    applyTheme("dark", storageKeys.theme, page.env);
    applyTheme("light", storageKeys.modTheme, page.env);
    expect(reload("/", page.storage)).toBe("dark");
    expect(reload("/moderator/ideer", page.storage)).toBeUndefined();
  });
  it("still switches when storage is blocked, and the next load is light", () => {
    const page = fakePage({}, { blocked: true });
    expect(() => applyTheme("dark", storageKeys.modTheme, page.env)).not.toThrow();
    expect(page.env.root.dataset.theme).toBe("dark");
    expect(reload("/moderator/ko", page.storage)).toBeUndefined();
  });
  it("animates the colours for 0.4s, and not at all with reduced motion", () => {
    const page = fakePage();
    applyTheme("dark", storageKeys.modTheme, page.env);
    expect(page.classes.has("theme-anim")).toBe(true);
    page.timers.forEach((fn) => fn());
    expect(page.classes.has("theme-anim")).toBe(false);

    const still = fakePage({}, { reducedMotion: true });
    applyTheme("dark", storageKeys.modTheme, still.env);
    expect(still.classes.has("theme-anim")).toBe(false);
    expect(still.timers).toHaveLength(0);
    expect(still.env.root.dataset.theme).toBe("dark");
  });
  it("the colour animation rule only applies without reduced motion", () => {
    const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
    const rule = css.indexOf(":root.theme-anim,");
    expect(css.lastIndexOf("@media (prefers-reduced-motion: no-preference)", rule)).toBeGreaterThan(rule - 200);
  });
});
