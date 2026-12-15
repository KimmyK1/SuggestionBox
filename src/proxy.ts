import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { limits } from "@/config/app";

/*
 * Runs before every page and action request:
 * 1. Refreshes the sign-in session cookies (Supabase access tokens are short-lived).
 * 2. Ends a session that started more than limits.sessionDays ago (brief 5.6). Supabase Free cannot
 *    time-box sessions, so the app does it. The sign-in time is the token's "amr" timestamp, which
 *    stays the same when the token is refreshed.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-"));
  if (!url || !key || !hasSession) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  try {
    const { data } = await supabase.auth.getClaims();
    const times = (data?.claims?.amr ?? []).flatMap((entry) =>
      typeof entry === "object" && typeof entry.timestamp === "number" ? [entry.timestamp] : [],
    );
    if (times.length > 0) {
      const signedInAt = Math.min(...times);
      const ageDays = (Date.now() / 1000 - signedInAt) / 86400;
      if (ageDays > limits.sessionDays) await supabase.auth.signOut({ scope: "local" });
    }
  } catch {
    // Supabase unreachable (for example a paused project). Let the page render; it shows its own error.
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
