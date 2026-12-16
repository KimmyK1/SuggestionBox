/*
 * Sign-in types shared by the server actions and the youth app.
 * The full email address never reaches the browser after sign-in: only the masked form does.
 */

export type Viewer = {
  /** Signed in with a verified email and the current consent given. */
  signedIn: boolean;
  /** Signed in, but the consent screen (brief 5.6) has not been completed for the current version. */
  needsConsent: boolean;
  /** For example k***@g***.com. Null when signed out. */
  maskedEmail: string | null;
  /** Signed in on a shared device (plan U4): ends after inactivity, with Logga ut in the header. */
  shared: boolean;
};

export const signedOutViewer: Viewer = { signedIn: false, needsConsent: false, maskedEmail: null, shared: false };

export type AuthError = "invalidEmail" | "tooMany" | "sendFailed" | "badCode" | "ageRequired" | "notConfigured" | "generic";

export type AuthResult = { ok: true; viewer: Viewer } | { ok: false; error: AuthError };

/** k***@g***.com: first letter of the name and of the domain, then the last part of the domain. */
export function maskEmail(email: string): string {
  const [name = "", domain = ""] = email.split("@");
  const parts = domain.split(".");
  const tld = parts.length > 1 ? parts[parts.length - 1] : "";
  const host = parts[0] ?? "";
  return `${name.slice(0, 1)}***@${host.slice(0, 1)}***${tld ? `.${tld}` : ""}`;
}
