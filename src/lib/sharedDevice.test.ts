import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { limits, storageKeys } from "@/config/app";
import { onboardingStep } from "@/components/youth/onboardingFlow";
import {
  browserSessionOptions,
  cookieNumber,
  idleStep,
  isRemoval,
  sharedEndForgets,
  sharedVerdict,
  shouldRewriteSeen,
} from "./sharedDevice";

const now = Date.UTC(2026, 11, 16, 12, 0, 0);
const min = 60_000;

describe("sharedVerdict", () => {
  const seen = (m: number) => Math.floor((now - m * min) / 1000);
  it("goes on within the limits", () => {
    expect(sharedVerdict({ nowMs: now, seenSeconds: seen(29), hiddenMs: null })).toBe("ok");
    expect(sharedVerdict({ nowMs: now, seenSeconds: seen(1), hiddenMs: now - 4 * min })).toBe("ok");
  });
  it("ends at exactly 30 minutes without activity", () => {
    expect(limits.sharedIdleMinutes).toBe(30);
    expect(sharedVerdict({ nowMs: now, seenSeconds: seen(30), hiddenMs: null })).toBe("idle");
  });
  it("ends at exactly 5 minutes hidden", () => {
    expect(limits.sharedHiddenMinutes).toBe(5);
    expect(sharedVerdict({ nowMs: now, seenSeconds: seen(0), hiddenMs: now - 5 * min })).toBe("hidden");
  });
  it("treats a missing activity time as too old", () => {
    expect(sharedVerdict({ nowMs: now, seenSeconds: null, hiddenMs: null })).toBe("idle");
  });
});

describe("cookieNumber", () => {
  it("reads whole numbers only", () => {
    expect(cookieNumber("1765886400")).toBe(1765886400);
    expect(cookieNumber("1")).toBe(1);
    for (const bad of [undefined, "", "-5", "1e9", "12.5", "abc", "9".repeat(16)]) expect(cookieNumber(bad)).toBeNull();
  });
});

describe("shouldRewriteSeen", () => {
  it("rewrites when missing or a minute old", () => {
    expect(shouldRewriteSeen(now, null)).toBe(true);
    expect(shouldRewriteSeen(now, now / 1000 - 60)).toBe(true);
    expect(shouldRewriteSeen(now, now / 1000 - 59)).toBe(false);
  });
});

describe("cookie options", () => {
  it("drops maxAge and expires so the cookie ends with the browser", () => {
    expect(browserSessionOptions({ path: "/", maxAge: 34560000, expires: new Date(now), httpOnly: false })).toEqual({ path: "/", httpOnly: false });
  });
  it("knows a removal, which must keep maxAge 0", () => {
    expect(isRemoval({ maxAge: 0 }, "x")).toBe(true);
    expect(isRemoval({}, "")).toBe(true);
    expect(isRemoval({ maxAge: 100 }, "token")).toBe(false);
  });
});

describe("idleStep", () => {
  it("is active until the last minute, then warns with the seconds left, then ends", () => {
    expect(idleStep(now, now - 28 * min)).toEqual({ kind: "active" });
    expect(idleStep(now, now - 29 * min)).toEqual({ kind: "warn", secondsLeft: 60 });
    expect(idleStep(now, now - 29 * min - 30_500)).toEqual({ kind: "warn", secondsLeft: 30 });
    expect(idleStep(now, now - 30 * min)).toEqual({ kind: "end" });
  });
});

describe("end of a shared sign-in", () => {
  /* The device after a person has been through the onboarding and used the app. */
  const usedDevice = () =>
    new Map<string, string>([
      [storageKeys.onboarded, "1"],
      [storageKeys.tour, "1"],
      [storageKeys.skips, "{}"],
      [storageKeys.locale, "en"],
      [storageKeys.theme, "dark"],
      [storageKeys.sharedDevice, "1"],
    ]);
  const stepOn = (device: Map<string, string>) =>
    onboardingStep({
      onboarded: device.get(storageKeys.onboarded) === "1",
      tourSeen: device.get(storageKeys.tour) === "1",
      replay: false,
      welcomed: false,
      sheetOpen: false,
    });

  it("restarts the onboarding for the next person, starting with the welcome card", () => {
    const device = usedDevice();
    expect(stepOn(device)).toBeNull();
    for (const key of sharedEndForgets) device.delete(key);
    expect(stepOn(device)).toBe("welcome");
    expect(onboardingStep({ onboarded: false, tourSeen: false, replay: false, welcomed: true, sheetOpen: false })).toBe("language");
    expect(onboardingStep({ onboarded: true, tourSeen: false, replay: false, welcomed: true, sheetOpen: false })).toBe("tour");
  });

  it("keeps the language, the theme and the shared-device setting", () => {
    const device = usedDevice();
    for (const key of sharedEndForgets) device.delete(key);
    expect([...device.keys()].sort()).toEqual([storageKeys.locale, storageKeys.sharedDevice, storageKeys.theme].sort());
  });

  it("is only used when a shared sign-in ends, so a normal sign-out keeps the onboarding", () => {
    const app = readFileSync(join(__dirname, "..", "components", "screens", "YouthApp.tsx"), "utf8");
    const uses = [...app.matchAll(/sharedEndForgets/g)].map((m) => m.index);
    // The import and one use, inside endShared.
    expect(uses).toHaveLength(2);
    const endShared = app.indexOf("const endShared = useCallback(");
    const endSharedEnd = app.indexOf("}, []);", endShared);
    expect(uses[1]).toBeGreaterThan(endShared);
    expect(uses[1]).toBeLessThan(endSharedEnd);
    // endShared runs only for a shared sign-in.
    expect(app).toMatch(/if \(viewerRef\.current\.shared\) \{\s*endShared\(\);\s*return;/);
  });
});
