import { readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/en.json";
import sv from "@/i18n/sv.json";
import { areaTourPage, areaTourPaths, tourSteps } from "./tourSteps";

/* The moderator tour (phase 16) and the loading skeletons of the moderator pages. */

describe("moderator tour steps", () => {
  it("walks through every part of the area in sidebar order", () => {
    expect(tourSteps(true).map((s) => s.id)).toEqual([
      "queue",
      "unreviewed",
      "held",
      "reported",
      "duplicates",
      "ideas",
      "status",
      "top",
      "posts",
      "poll",
      "info",
      "events",
      "stats",
      "log",
      "admin",
    ]);
  });
  it("never shows the Admin step to a moderator who is not an admin", () => {
    expect(tourSteps(false).some((s) => s.page === "admin" || s.id === "admin")).toBe(false);
    expect(tourSteps(false)).toHaveLength(tourSteps(true).length - 1);
  });
  it("has a title and a text for every step in both languages", () => {
    for (const step of tourSteps(true)) {
      for (const dict of [sv, en]) {
        const [title, text] = dict.mod.tour.steps[step.id];
        expect(title.length).toBeGreaterThan(0);
        expect(text.length).toBeGreaterThan(0);
      }
    }
  });
  it("falls back to the sidebar link of the step's page while the page loads", () => {
    for (const step of tourSteps(true)) expect(step.targets.length).toBeGreaterThan(0);
    for (const step of tourSteps(true).filter((s) => s.id !== "queue")) expect(step.targets.length).toBeGreaterThan(1);
  });
  it("knows which page a path shows", () => {
    expect(areaTourPage("/moderator/ko")).toBe("queue");
    expect(areaTourPage("/moderator/fragor")).toBe("posts");
    expect(areaTourPage("/moderator/fragor/ny")).toBe("postNew");
    expect(areaTourPage("/moderator/fragor/00000000-0000-4000-8000-000000000001")).toBeNull();
    expect(areaTourPage("/moderator/admin")).toBe("admin");
    expect(areaTourPage("/moderator/login")).toBeNull();
    for (const [page, href] of Object.entries(areaTourPaths)) expect(areaTourPage(href.split("?")[0])).toBe(page);
  });
});

describe("moderator loading skeletons", () => {
  const area = join(__dirname, "..", "..", "app", "(moderator)", "moderator", "(area)");
  const pages: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name === "page.tsx" && dir !== area) pages.push(dir);
    }
  };
  walk(area);
  it("finds the moderator pages", () => expect(pages.length).toBeGreaterThanOrEqual(11));
  it.each(pages.map((p) => [p.slice(area.length)]))("%s has a loading.tsx", (dir) => {
    expect(existsSync(join(area, dir, "loading.tsx"))).toBe(true);
  });
});
