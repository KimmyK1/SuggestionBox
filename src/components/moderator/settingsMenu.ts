import type { Theme } from "@/components/ui/theme";

/*
 * The settings menu in the moderator sidebar (phase 17): a gear button that opens a small panel with Mörkt läge
 * (a switch) and Visa guiden igen. The rules live here, apart from the component, so they can be tested.
 * The moderator area has no language setting, so the menu has none either.
 */

export type SettingsEvent =
  /** The settings button was pressed (mouse, Enter or Space). */
  | { type: "button" }
  /** Escape inside the panel or on the button. */
  | { type: "escape" }
  /** A click outside the button and the panel, or the focus moved out of them (Tab). */
  | { type: "outside" }
  /** The Mörkt läge switch. */
  | { type: "dark"; on: boolean }
  /** Visa guiden igen. */
  | { type: "guide" };

export type SettingsEffect =
  /** Switch and save the moderator theme. */
  | { type: "theme"; theme: Theme }
  /** Start the moderator tour again from the first step. */
  | { type: "tour" }
  /** Give the focus back to the settings button (the panel closed from the keyboard). */
  | { type: "focusButton" }
  /** Move the focus into the panel, to its first control (it just opened). */
  | { type: "focusPanel" };

export type SettingsResult = { open: boolean; effects: SettingsEffect[] };

export function settingsMenu(open: boolean, event: SettingsEvent): SettingsResult {
  switch (event.type) {
    case "button":
      return open ? { open: false, effects: [] } : { open: true, effects: [{ type: "focusPanel" }] };
    case "escape":
      return { open: false, effects: open ? [{ type: "focusButton" }] : [] };
    case "outside":
      return { open: false, effects: [] };
    case "dark":
      /* The menu stays open, so the moderator sees the switch move and can switch back. */
      return { open, effects: [{ type: "theme", theme: event.on ? "dark" : "light" }] };
    case "guide":
      /* The menu closes first: the tour lights up the page and makes the sidebar inert. */
      return { open: false, effects: [{ type: "tour" }] };
  }
}

/** Whether the moderator tour shows: always when started from the menu, otherwise only until it has been seen. */
export function showModTour(mode: "auto" | "replay" | "off", seen: boolean): boolean {
  return mode === "replay" || (mode === "auto" && !seen);
}
