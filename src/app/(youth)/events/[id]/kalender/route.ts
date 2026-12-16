import { z } from "zod";
import { buildIcs, icsFileName } from "@/lib/events";
import { createTranslator } from "@/i18n";
import { createUserClient } from "@/server/db/client";
import { hasSupabaseEnv } from "@/server/db/env";
import { appUrlOrNull } from "@/server/email/env";

/*
 * "Lägg till i kalendern" (brief 5.11, plan Q1-6): one public event as an .ics file. Read from the public view
 * as the visitor, so cancelled events and anything not public give a 404. Nothing is stored.
 */

type Row = { id: string; title: string; description: string | null; place: string | null; starts_at: string; ends_at: string | null };

export async function GET(request: Request, ctx: RouteContext<"/events/[id]/kalender">) {
  const { id } = await ctx.params;
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success || !hasSupabaseEnv()) return new Response("Not found", { status: 404 });
  const db = await createUserClient();
  const { data, error } = await db
    .from("public_events")
    .select("id, title, description, place, starts_at, ends_at")
    .eq("id", parsed.data)
    .maybeSingle<Row>();
  if (error) return new Response("Error", { status: 500 });
  if (!data) return new Response("Not found", { status: 404 });

  const origin = appUrlOrNull() ?? new URL(request.url).origin;
  const ics = buildIcs(
    { id: data.id, title: data.title, description: data.description, place: data.place, startsAt: data.starts_at, endsAt: data.ends_at },
    { host: new URL(origin).hostname, productName: createTranslator("sv").t("app.name"), now: new Date(), url: `${origin}/events` },
  );
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${icsFileName(data.title)}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
