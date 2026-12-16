/*
 * Share links (phase 14): the phone's share sheet through the Web Share API, with copying the link as the
 * fallback. Kept free of React so the order of tries can be tested.
 */

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export type ShareTarget = { url: string; title: string };

/** The parts of navigator that sharing uses, so tests can pass a stand-in. */
export type ShareNavigator = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

/** A full address for a path in this app, for example /i/AB12CD. */
export function shareUrl(origin: string, path: string): string {
  return new URL(path, origin).toString();
}

function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name: unknown }).name === "AbortError";
}

/**
 * Opens the share sheet when the browser has one. Closing the sheet counts as "cancelled" (no message).
 * Without a share sheet, or when it refuses, the link is copied instead. legacyCopy is the older way of
 * copying, for browsers (some in-app browsers) that block the clipboard API.
 */
export async function shareLink(
  target: ShareTarget,
  nav: ShareNavigator | undefined,
  legacyCopy?: (text: string) => boolean,
): Promise<ShareOutcome> {
  const data: ShareData = { title: target.title, url: target.url };
  if (nav?.share && (!nav.canShare || nav.canShare(data))) {
    try {
      await nav.share(data);
      return "shared";
    } catch (error) {
      if (isAbort(error)) return "cancelled";
      // NotAllowedError and similar: fall through to copying.
    }
  }
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(target.url);
      return "copied";
    } catch {
      // Blocked: try the older way below.
    }
  }
  try {
    if (legacyCopy?.(target.url)) return "copied";
  } catch {
    // Nothing more to try.
  }
  return "failed";
}

/** Copies text with a hidden text field and the browser's copy command (the older way). */
export function copyWithTextField(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  const active = document.activeElement as HTMLElement | null;
  field.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    field.remove();
    active?.focus({ preventScroll: true });
  }
  return ok;
}
