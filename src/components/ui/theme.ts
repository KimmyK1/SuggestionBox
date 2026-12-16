import { storageKeys } from "@/config/app";

export type Theme = "light" | "dark";

/**
 * Runs before the first paint (inline in <head>) so the page never flashes
 * the wrong theme. The youth app defaults to dark (owner, phase 14): <html> is
 * rendered with data-theme="dark", and only a saved "light" choice removes it.
 * The moderator area is always light (owner, phase 14): it has no theme switch,
 * so the youth app's choice saved on the same device does not carry over.
 */
export const defaultTheme: Theme = "dark";

export const moderatorPath = "/moderator";

/** True for /moderator and every page below it. */
export function isModeratorPath(pathname: string): boolean {
  return pathname === moderatorPath || pathname.startsWith(`${moderatorPath}/`);
}

/** The theme a full page load starts in. */
export function startTheme(pathname: string, saved: string | null): Theme {
  if (isModeratorPath(pathname)) return "light";
  return saved === "light" ? "light" : defaultTheme;
}

export const themeBootScript = `(function(){var p=location.pathname,m=p===${JSON.stringify(moderatorPath)}||p.indexOf(${JSON.stringify(`${moderatorPath}/`)})===0,t=null;try{t=localStorage.getItem(${JSON.stringify(storageKeys.theme)})}catch(e){}if(m||t==="light")delete document.documentElement.dataset.theme})()`;

/** Sets the theme attribute without saving it or animating (moving between the two areas in one visit). */
export function setThemeAttribute(theme: Theme) {
  if (theme === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
}

/** The theme saved on this device, or null. */
export function savedTheme(): string | null {
  try {
    return localStorage.getItem(storageKeys.theme);
  } catch {
    return null;
  }
}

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
