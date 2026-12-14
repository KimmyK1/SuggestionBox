import { storageKeys } from "@/config/app";

export type Theme = "light" | "dark";

/**
 * Runs before the first paint (inline in <head>) so the page never flashes
 * the wrong theme. Default is light (brief section 3).
 */
export const themeBootScript = `try{var t=localStorage.getItem(${JSON.stringify(storageKeys.theme)});if(t==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

/** Switches theme with the 0.4s colour transition from the design file. */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.add("theme-anim");
  if (theme === "dark") root.dataset.theme = "dark";
  else delete root.dataset.theme;
  try {
    localStorage.setItem(storageKeys.theme, theme);
  } catch {
    // Storage can be blocked. The theme still applies for this visit.
  }
  window.setTimeout(() => root.classList.remove("theme-anim"), 400);
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}
