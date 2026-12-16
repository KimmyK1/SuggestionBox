import { NextResponse } from "next/server";
import { emailPaths } from "@/lib/email";
import { unsubscribeWithToken } from "@/server/notifications/unsubscribe";

/*
 * One-click unsubscribe (RFC 8058) for the mail program's own button: the List-Unsubscribe header points here
 * and the mail program sends a POST. A GET (someone opening the address) goes to the page with the button
 * instead, so link checkers that open links never unsubscribe anyone (plan P4-2).
 */

export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const result = await unsubscribeWithToken(token);
  return new Response(null, { status: result === "error" ? 500 : 200 });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const target = new URL(emailPaths.unsubscribePage, url);
  const token = url.searchParams.get("t");
  if (token) target.searchParams.set("t", token);
  return NextResponse.redirect(target, 303);
}
