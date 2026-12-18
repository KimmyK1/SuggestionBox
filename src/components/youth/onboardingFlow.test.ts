import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/en.json";
import sv from "@/i18n/sv.json";
import { createTranslator } from "@/i18n";
import { defaultLocale } from "@/config/app";
import { onboardingStep, type OnboardingState } from "./onboardingFlow";

/* The welcome card before the onboarding. */

const firstVisit: OnboardingState = { onboarded: false, tourSeen: false, replay: false, welcomed: false, sheetOpen: false };
const returning: OnboardingState = { onboarded: true, tourSeen: true, replay: false, welcomed: false, sheetOpen: false };

describe("welcome card", () => {
  it("shows before the onboarding on a first visit", () => {
    expect(onboardingStep(firstVisit)).toBe("welcome");
    // A shared idea link opened on a first visit: the welcome card still comes before the language step.
    expect(onboardingStep({ ...firstVisit, sheetOpen: true })).toBe("welcome");
  });

  it("starts the onboarding when the button is pressed", () => {
    expect(onboardingStep({ ...firstVisit, welcomed: true })).toBe("language");
    // After the language step the tour follows without a second welcome card.
    expect(onboardingStep({ ...firstVisit, welcomed: true, onboarded: true })).toBe("tour");
  });

  it("shows again when the onboarding is started from Settings", () => {
    expect(onboardingStep({ ...returning, replay: true })).toBe("welcome");
    expect(onboardingStep({ ...returning, replay: true, welcomed: true })).toBe("tour");
    // It waits for the Settings sheet to close, like the tour.
    expect(onboardingStep({ ...returning, replay: true, sheetOpen: true })).toBeNull();
  });

  it("is not shown once the onboarding is done", () => {
    expect(onboardingStep(returning)).toBeNull();
    expect(onboardingStep({ ...returning, welcomed: true })).toBeNull();
  });

  it("shows the text in the chosen language, Swedish by default", () => {
    const texts = (locale: "sv" | "en") => {
      const { t } = createTranslator(locale);
      return [t("welcome.title"), t("welcome.place"), t("welcome.text"), t("welcome.start")];
    };
    expect(defaultLocale).toBe("sv");
    expect(texts("sv")).toEqual([
      "Välkommen till Hear Me Out",
      "Bromma",
      "Här kan du som är 13 till 17 år dela dina idéer om vad du vill göra och se i Bromma.",
      "Kör igång",
    ]);
    expect(texts("en")).toEqual([
      "Welcome to Hear Me Out",
      "Bromma",
      "If you're 13 to 17, this is where you share your ideas for what you want to do and see in Bromma.",
      "Let's go",
    ]);
    for (const text of [...Object.values(sv.welcome), ...Object.values(en.welcome)]) expect(text).not.toMatch(/[\u2013\u2014]/);
  });

  it("is not part of the moderator area", () => {
    const root = join(__dirname, "..", "..");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    const moderatorFiles = [...files(join(root, "app", "(moderator)")), ...files(join(root, "components", "moderator"))];
    expect(moderatorFiles.length).toBeGreaterThan(0);
    const using = moderatorFiles.filter((f) => /WelcomeCard|YouthApp|onboardingFlow/.test(readFileSync(f, "utf8")));
    expect(using).toEqual([]);
    // The card is only shown by the youth app, which only the youth pages use.
    const youthAppUsers = files(join(root, "app")).filter((f) => readFileSync(f, "utf8").includes("<YouthApp"));
    expect(youthAppUsers.map((f) => f.split(/[\\/]app[\\/]/).pop())).toEqual([join("(youth)", "layout.tsx")]);
  });
});
