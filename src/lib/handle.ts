import { createHmac } from "node:crypto";

/*
 * Anonymous handle for a youth account in the moderator area (brief 4): "Användare 4F9A".
 * A keyed hash of the user id, so the same person always has the same handle, but the handle cannot be
 * turned back into the id or the email. Pure, unit tested; the server passes its secret.
 */
export function handleCode(userId: string, secret: string, length: number): string {
  return createHmac("sha256", secret).update(`handle:${userId}`).digest("hex").slice(0, length).toUpperCase();
}
