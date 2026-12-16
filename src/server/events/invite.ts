import "server-only";

import { z } from "zod";
import { isRsvpAnswer, type InviteLink, type InviteState, type InviteView } from "@/lib/events";
import { signInvite, verifyInvite } from "@/lib/inviteLinks";
import { createAdminClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { tokenSigningSecret } from "@/server/email/env";

/*
 * What the answer page (/mejl/svar) shows for a link from an invite email (plan Q1-8, Q2-7). Opening the page
 * changes nothing. A link with a wrong signature shows the same as an unknown one.
 */

type LookupRow = {
  state: InviteState;
  title: string;
  title_en: string | null;
  place: string | null;
  starts_at: string;
  ends_at: string | null;
  answer: string | null;
};


/** The link's parts when they are well formed and the signature matches, otherwise null. */
export function checkInviteLink(token: unknown, answer: unknown, signature: unknown): InviteLink | null {
  const id = z.uuid().safeParse(token);
  const secret = tokenSigningSecret();
  if (!id.success || !isRsvpAnswer(answer) || typeof signature !== "string" || !secret) return null;
  if (!verifyInvite(id.data, answer, signature, secret)) return null;
  return { token: id.data, answer, signatures: { yes: signInvite(id.data, "yes", secret), no: signInvite(id.data, "no", secret) } };
}

export async function lookupInvite(link: InviteLink | null): Promise<InviteView | "error"> {
  if (!link) return null;
  if (!hasSupabaseEnv()) return "error";
  try {
    const { data, error } = await createAdminClient().rpc("invite_lookup", { p_token: link.token }).maybeSingle<LookupRow>();
    if (error) throw error;
    if (!data) return null;
    return {
      state: data.state,
      title: data.title,
      titleEn: data.title_en,
      place: data.place,
      startsAt: data.starts_at,
      endsAt: data.ends_at,
      answer: isRsvpAnswer(data.answer) ? data.answer : null,
    };
  } catch (error) {
    console.warn(`[events] invite lookup failed: ${(error as Error).message}`);
    return "error";
  }
}
