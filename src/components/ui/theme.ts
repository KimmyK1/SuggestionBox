import { storageKeys } from "@/config/app";

export type Theme = "light" | "dark";

/**
 * Runs before the first paint (inline in <head>) so the page never flashes
 * the wrong theme. The youth app defaults to dark (owner, phase 14): <html> is
 * rendered with data-theme="dark", and only a saved "light" choice removes it.
 * The moderator area has its own choice (phase 17, the switch in its settings menu),
 * saved under its own key and light by default, so the youth app's choice saved on
 * the same device does not carry over, and the other way round.
 */
export const defaultTheme: Theme = "dark";
export const moderatorDefaultTheme: Theme = "light";

export const moderatorPath = "/moderator";

/** True for /moderator and every page below it. */
export function isModeratorPath(pathname: string): boolean {
  return pathname === moderatorPath || pathname.startsWith(`${moderatorPath}/`);
}

/** The youth app's theme from its saved value. */
export function youthTheme(saved: string | null): Theme {
  return saved === "light" ? "light" : defaultTheme;
}

/** The moderator area's theme from its saved value. */
export function moderatorTheme(saved: string | null): Theme {
  return saved === "dark" ? "dark" : moderatorDefaultTheme;
}

/** The theme a full page load starts in: the youth choice, or the moderator choice under /moderator. */
export function startTheme(pathname: string, saved: string | null, savedModerator: string | null = null): Theme {
  return isModeratorPath(pathname) ? moderatorTheme(savedModerator) : youthTheme(saved);
}

export const themeBootScript = `(function(){var p=location.pathname,m=p===${JSON.stringify(moderatorPath)}||p.indexOf(${JSON.stringify(`${moderatorPath}/`)})===0,t=null;try{t=localStorage.getItem(m?${JSON.stringify(storageKeys.modTheme)}:${JSON.stringify(storageKeys.theme)})}catch(e){}if(m?t!=="dark":t==="light")delete document.documentElement.dataset.theme})()`;

/** What theme.ts needs from the page; the browser's by default, a fake one in the tests. */
export type ThemeEnv = {
  root: { dataset: Record<string, string | undefined>; classList: { add(name: string): void; remove(name: string): void } };
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void } | null;
  /** Whether the person asked for reduced motion: then the colours switch at once. */
  reducedMotion: boolean;
  later: (fn: () => void, ms: number) => void;
};

function browserEnv(): ThemeEnv {
  let storage: ThemeEnv["storage"] = null;
  try {
    storage = window.localStorage;
  } catch {
    // Blocked storage (private mode or settings): read as nothing saved.
  }
  return {
    root: document.documentElement,
    storage,
    reducedMotion: typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    later: (fn, ms) => window.setTimeout(fn, ms),
  };
}

function readKey(key: string, env: ThemeEnv): string | null {
  try {
    return env.storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Sets the theme attribute without saving it or animating (moving between the two areas in one visit). */
export function setThemeAttribute(theme: Theme, env: ThemeEnv = browserEnv()) {
  if (theme === "dark") env.root.dataset.theme = "dark";
  else delete env.root.dataset.theme;
}

/** The youth app's theme saved on this device, or null. */
export function savedTheme(env: ThemeEnv = browserEnv()): string | null {
  return readKey(storageKeys.theme, env);
}

/** The moderator area's theme saved on this device, or null. */
export function savedModeratorTheme(env: ThemeEnv = browserEnv()): string | null {
  return readKey(storageKeys.modTheme, env);
}

/**
 * Switches theme with the 0.4s colour transition from the design file (none with reduced motion) and saves it
 * under the given key: the youth app's by default, storageKeys.modTheme for the moderator area.
 */
export function applyTheme(theme: Theme, key: string = storageKeys.theme, env: ThemeEnv = browserEnv()) {
  const animate = !env.reducedMotion;
  if (animate) env.root.classList.add("theme-anim");
  setThemeAttribute(theme, env);
  try {
    env.storage?.setItem(key, theme);
  } catch {
    // Storage can be blocked. The theme still applies for this visit.
  }
  if (animate) env.later(() => env.root.classList.remove("theme-anim"), 400);
}

export function currentTheme(env: ThemeEnv = browserEnv()): Theme {
  return env.root.dataset.theme === "dark" ? "dark" : "light";
}
