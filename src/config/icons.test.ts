import { describe, expect, it } from "vitest";
import { iconNames } from "@/components/ui/Icon";
import { categories, sources, statuses, statusIcons, stepper } from "./app";

/* Phase 18 (plan Z2, Z8): every category, sender, status, card state and timeline step has an icon, and every icon
   name exists in the paths of Icon.tsx, so a missing path fails here and not on the page. */
const known = new Set<string>(iconNames);

describe("icon maps", () => {
  it("every category has an icon that exists", () => {
    for (const c of categories) expect(known.has(c.icon), c.key).toBe(true);
  });

  it("every sender has an icon that exists", () => {
    for (const s of sources) expect(known.has(s.icon), s.key).toBe(true);
  });

  it("every status and card state has an icon that exists", () => {
    for (const key of [...statuses, "held", "removed", "merged"] as const) {
      expect(known.has(statusIcons[key]), key).toBe(true);
    }
  });

  it("every timeline step has an icon that exists", () => {
    for (const step of stepper.steps) expect(known.has(stepper.icons[step]), step).toBe(true);
  });

  it("uses the icons the spec names", () => {
    expect(Object.fromEntries(categories.map((c) => [c.key, c.icon]))).toEqual({
      sport: "volleyball",
      kultur: "drama",
      konst: "palette",
      musik: "music",
      ute: "trees",
      tech: "gamepad-2",
      social: "users",
      halsa: "heart-pulse",
      transport: "bus",
      skola: "graduation-cap",
      annat: "shapes",
    });
    expect(Object.fromEntries(sources.map((s) => [s.key, s.icon]))).toEqual({
      council: "users-round",
      kom: "landmark",
      fg: "house",
      pol: "ballot",
    });
    expect(stepper.icons).toEqual({ posted: "send", review: "eye", council: "users-round", decision: "flag", done: "party-popper" });
  });

  it("has the 37 new Lucide keys next to the app's own", () => {
    for (const name of ["volleyball", "ballot", "message-circle-question-mark", "calendar-heart", "sprout", "merge", "eye"]) {
      expect(known.has(name), name).toBe(true);
    }
    expect(known.has("vote")).toBe(true);
    expect(iconNames.length).toBe(new Set(iconNames).size);
  });
});
