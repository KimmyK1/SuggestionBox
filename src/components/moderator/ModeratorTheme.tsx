"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { storageKeys } from "@/config/app";
import {
  applyTheme,
  moderatorDefaultTheme,
  moderatorTheme,
  savedModeratorTheme,
  savedTheme,
  setThemeAttribute,
  startTheme,
  type Theme,
} from "@/components/ui/theme";

/*
 * The moderator area's theme (phase 17): light by default, dark when the moderator turns on Mörkt läge in the
 * settings menu. The choice is saved on the device under its own key, apart from the youth app's. A full page
 * load already starts in the right theme from the boot script; this covers moving here from another page in the
 * same visit (and the review pages under /dev), and gives the youth app its own theme back when leaving.
 */

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/* The choice made in this visit: it still holds when storage is blocked and nothing could be saved. */
let visitChoice: Theme | null = null;

const readChoice = (): Theme => visitChoice ?? moderatorTheme(savedModeratorTheme());

/** The moderator's theme and a setter that switches and saves it. The server render is light, like the default. */
export function useModeratorTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, readChoice, () => moderatorDefaultTheme);
  return [
    theme,
    (next) => {
      visitChoice = next;
      applyTheme(next, storageKeys.modTheme);
      listeners.forEach((listener) => listener());
    },
  ];
}

export function ModeratorTheme() {
  useLayoutEffect(() => {
    setThemeAttribute(readChoice());
    return () => setThemeAttribute(startTheme(window.location.pathname, savedTheme(), savedModeratorTheme()));
  }, []);
  return null;
}
