/*
 * Which onboarding overlay the youth app shows. The welcome card comes first, right before the onboarding starts:
 * before the language step on a first visit, and before the guided tour when it is started again from Settings.
 * The tour waits until no sheet is open, so a shared idea link opened on a first visit is read first; the welcome
 * card before it waits too.
 */

export type OnboardingStep = "welcome" | "language" | "tour" | null;

export type OnboardingState = {
  /** The language step has been done on this device. */
  onboarded: boolean;
  /** The guided tour has been finished or skipped on this device. */
  tourSeen: boolean;
  /** The tour was started again from Settings. */
  replay: boolean;
  /** The welcome card's button was pressed for this run of the onboarding. */
  welcomed: boolean;
  /** A sheet is open. */
  sheetOpen: boolean;
};

export function onboardingStep({ onboarded, tourSeen, replay, welcomed, sheetOpen }: OnboardingState): OnboardingStep {
  const next = !onboarded ? "language" : (!tourSeen || replay) && !sheetOpen ? "tour" : null;
  if (next && !welcomed) return "welcome";
  return next;
}
