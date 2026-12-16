/* Email switches of a youth account (brief 5.14): own ideas, ideas voted for, event invites. All off by default. */
export type NotificationPrefs = { own: boolean; voted: boolean; events: boolean };

export const noNotifications: NotificationPrefs = { own: false, voted: false, events: false };

export type NotifyResult = { ok: true; prefs: NotificationPrefs } | { ok: false; error: "signedOut" | "generic" };

export function anyOn(prefs: NotificationPrefs): boolean {
  return prefs.own || prefs.voted || prefs.events;
}
