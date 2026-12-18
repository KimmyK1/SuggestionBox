import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categories, sources } from "@/config/app";
import { contrast, deltaE, mix, over } from "./contrast";

/* Palette C (Opal), phase 18: reads the token values from globals.css and checks the pairs in plan Z6, so a later
   colour edit cannot drop under WCAG AA unnoticed. */
const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

function block(start: string): Record<string, string> {
  const from = css.indexOf(start);
  const body = css.slice(from, css.indexOf("\n}\n", from));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const lightRaw = block("@theme static {");
const modes = {
  light: lightRaw,
  dark: { ...lightRaw, ...block(':root[data-theme="dark"] {') },
};
type Mode = keyof typeof modes;
const W = "#FFFFFF";

/** The value of a token in a mode, with var() followed and transparent colours painted over `bg`. */
function tok(mode: Mode, name: string, bg?: string): string {
  let v = modes[mode][name];
  if (v === undefined) throw new Error(`missing token ${name}`);
  const ref = v.match(/^var\(--color-([a-z0-9-]+)\)$/);
  if (ref) return tok(mode, ref[1], bg);
  if (v.startsWith("rgba")) {
    if (!bg) throw new Error(`${name} is transparent, a background is needed`);
    v = over(v, bg);
  }
  return v.toUpperCase();
}

const AA = 4.5;
const ICON = 3;

describe.each(["light", "dark"] as Mode[])("Opal palette, %s mode", (mode) => {
  const c = (name: string, bg?: string) => tok(mode, name, bg);
  const page = c("page");
  const surface = c("surface");
  const mx = c("mx");

  it.each([
    ["ink on page", "ink", "page"],
    ["body on surface", "body", "surface"],
    ["muted on surface", "muted", "surface"],
    ["muted on page", "muted", "page"],
    ["placeholder on input", "placeholder", "input"],
    ["step-todo-text on sheet", "step-todo-text", "sheet"],
    ["on-primary on primary", "on-primary", "primary"],
    ["seg-off on seg-track", "seg-off", "seg-track"],
    ["nav-off on nav", "nav-off", "nav"],
    ["red on surface", "red", "surface"],
    ["mint tag", "mint-text", "mint"],
    ["q-text on q-bg", "q-text", "q-bg"],
    ["q-body on q-bg", "q-body", "q-bg"],
    ["q-label on q-bg", "q-label", "q-bg"],
    ["on-toast on toast", "on-toast", "toast"],
  ])("%s passes AA", (_label, fg, bg) => {
    expect(contrast(c(fg), c(bg))).toBeGreaterThanOrEqual(AA);
  });

  it("the count on the current moderator tab and sidebar item passes AA (10% white over primary)", () => {
    expect(contrast(c("on-primary"), over("rgba(255, 255, 255, 0.1)", c("primary")))).toBeGreaterThanOrEqual(AA);
  });

  it("the tags on surfaces pass AA (neutral, amber, indigo)", () => {
    expect(contrast(c("muted"), c("tag-neutral", surface))).toBeGreaterThanOrEqual(AA);
    expect(contrast(c("amber-text"), c("amber-soft", surface))).toBeGreaterThanOrEqual(AA);
    expect(contrast(c("indigo-tag"), c("indigo-soft", surface))).toBeGreaterThanOrEqual(AA);
  });

  it("the Topp 5 banner passes AA, and its hourglass icon 3:1", () => {
    const pill = c("amber-soft", c("bg"));
    expect(contrast(c("cycle-text"), pill)).toBeGreaterThanOrEqual(AA);
    expect(contrast(c("cycle-bold"), pill)).toBeGreaterThanOrEqual(AA);
  });

  it("the three event date badges pass AA (day and month)", () => {
    for (const i of [0, 1, 2]) {
      const fill = c(`ev-${i}`);
      expect(contrast(c(`ev-${i}-text`), fill)).toBeGreaterThanOrEqual(AA);
      expect(contrast(c(`ev-${i}-month`, fill), fill)).toBeGreaterThanOrEqual(AA);
    }
  });

  describe.each(categories.map((k) => k.key))("category %s", (key) => {
    const fill = c(`cat-${key}`);
    const name = mode === "light" ? c(`cat-${key}-text`) : mix(fill, W, 0.5);

    it("white text passes AA on the fill and on a glass tag over it", () => {
      expect(contrast(W, fill)).toBeGreaterThanOrEqual(AA);
      expect(contrast(W, c("glass-tag", fill))).toBeGreaterThanOrEqual(AA);
    });

    it("the name and the card title pass AA on the tinted card, the chip and the rank badge", () => {
      for (const share of [0.07, 0.08, 0.14]) {
        expect(contrast(name, mix(fill, mx, share))).toBeGreaterThanOrEqual(AA);
      }
      expect(contrast(c("ink"), mix(fill, mx, 0.08))).toBeGreaterThanOrEqual(AA);
    });
  });

  it("category fills stay apart (Delta E 10 or more)", () => {
    const fills = categories.map((k) => c(`cat-${k.key}`));
    for (let i = 0; i < fills.length; i++) {
      for (let j = i + 1; j < fills.length; j++) {
        expect(deltaE(fills[i], fills[j]), `${categories[i].key} and ${categories[j].key}`).toBeGreaterThanOrEqual(10);
      }
    }
  });

  describe.each(sources.map((s) => s.key))("sender %s", (key) => {
    const card = mix(c(`src-${key}`), mx, 0.07);
    it("the sender icon has 3:1 on the surface and on its tinted card", () => {
      expect(contrast(c(`src-${key}-icon`), surface)).toBeGreaterThanOrEqual(ICON);
      expect(contrast(c(`src-${key}-icon`), card)).toBeGreaterThanOrEqual(ICON);
    });
    it("the sender name and a chosen source chip pass AA", () => {
      expect(contrast(c("muted"), card)).toBeGreaterThanOrEqual(AA);
      expect(contrast(c(`on-src-${key}`), c(`src-${key}`))).toBeGreaterThanOrEqual(AA);
    });
  });

  it("icons that carry meaning have 3:1 (label, tile, timeline)", () => {
    expect(contrast(c("muted"), surface)).toBeGreaterThanOrEqual(ICON);
    expect(contrast(c("mint-text"), c("mint"))).toBeGreaterThanOrEqual(ICON);
    expect(contrast(c("step-todo-text"), c("sheet"))).toBeGreaterThanOrEqual(ICON);
    expect(contrast(c("indigo"), c("indigo-soft", c("sheet")))).toBeGreaterThanOrEqual(ICON);
    expect(contrast(c("primary"), page)).toBeGreaterThanOrEqual(ICON);
  });
});

describe("Opal palette, the values the spec calls tightest", () => {
  it.each([
    ["dark placeholder on input", "dark", "placeholder", "input", 4.82],
    ["dark step-todo-text on sheet", "dark", "step-todo-text", "sheet", 5.11],
    ["light nav-off on nav", "light", "nav-off", "nav", 4.79],
    ["light step-todo-text on sheet", "light", "step-todo-text", "sheet", 4.81],
    ["light seg-off on seg-track", "light", "seg-off", "seg-track", 4.95],
    ["light muted on page", "light", "muted", "page", 5.08],
  ] as [string, Mode, string, string, number][])("%s is %f", (_label, mode, fg, bg, ratio) => {
    expect(contrast(tok(mode, fg), tok(mode, bg))).toBeCloseTo(ratio, 1);
  });

  it("Sport and Utomhus are the closest pair, at about 10.6", () => {
    expect(deltaE(tok("light", "cat-sport"), tok("light", "cat-ute"))).toBeCloseTo(10.6, 0);
  });
});
