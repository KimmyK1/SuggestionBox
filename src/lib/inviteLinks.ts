import { createHmac, timingSafeEqual } from "node:crypto";
import { events as eventConfig } from "@/config/app";
import type { RsvpAnswer } from "./events";

/*
 * Answer links in event invites (brief 5.14, plan Q1-8): /mejl/svar?t=<token>&a=yes|no&s=<signature>.
 * The token is a random id stored per person and event; the signature is an HMAC of token and answer with
 * TOKEN_SIGNING_SECRET, so a link cannot be changed into another answer or made up. Server code only
 * (the secret never reaches the browser).
 */

export const inviteAnswerPath = "/mejl/svar";

export function signInvite(token: string, answer: RsvpAnswer, secret: string): string {
  return createHmac("sha256", secret).update(`invite:${token}:${answer}`).digest("base64url").slice(0, eventConfig.signatureLength);
}

export function verifyInvite(token: string, answer: RsvpAnswer, signature: string, secret: string): boolean {
  const expected = Buffer.from(signInvite(token, answer, secret));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function inviteAnswerUrl(appUrl: string, token: string, answer: RsvpAnswer, secret: string, locale: string): string {
  const params = new URLSearchParams({ t: token, a: answer, s: signInvite(token, answer, secret), l: locale });
  return `${appUrl}${inviteAnswerPath}?${params.toString()}`;
}
