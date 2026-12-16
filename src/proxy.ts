import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { limits, moderator, storageKeys } from "@/config/app";
import { browserSessionOptions, cookieNumber, isRemoval, sharedVerdict, shouldRewriteSeen } from "@/lib/sharedDevice";
import {
  decideAccess,
  moderatorPaths,
  moderatorRoute,
  openPageAllowed,
  parseAmr,
  type AccountProfile,
  type SessionClaims,
} from "@/lib/moderatorAccess";

/*
 * Runs before every page and action request:
 * 1. Refreshes the sign-in session cookies (Supabase access tokens are short-lived).
 * 2. Ends a session that started more than limits.sessionDays ago (brief 5.6). Supabase Free cannot
 *    time-box sessions, so the app does it. The sign-in time is the token's "amr" timestamp, which
 *    stays the same when the token is refreshed.
 * 3. Ends a shared-device sign-in (plan U4) after limits.sharedIdleMinutes without activity, or when the page was
 *    hidden for limits.sharedHiddenMinutes, and keeps its cookies ending with the browser.
 * 4. Protects the moderator area (brief 4): a youth account gets a 404 on every /moderator route, a signed-out
 *    visitor is sent to the moderator sign-in. Every moderator page and server action checks again on the server.
 */

const sharedCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/** A path that never exists, so the 404 looks exactly like the one for any other unknown address. */
const NOT_FOUND_PATH = "/_hmo-not-found";

function notFound(request: NextRequest): NextResponse {
  return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url), { status: 404 });
}

/** A redirect that keeps the cookies the session refresh (or sign-out) wrote on the normal response. */
function redirectKeeping(request: NextRequest, path: string, from: NextResponse): NextResponse {
  const target = NextResponse.redirect(new URL(path, request.url));
  for (const cookie of from.cookies.getAll()) target.cookies.set(cookie);
  return target;
}

async function readProfile(url: string, userId: string): Promise<AccountProfile> {
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data } = await admin.from("profiles").select("role, active").eq("id", userId).maybeSingle<{ role: string; active: boolean }>();
  return data ?? null;
}

export async function proxy(request: NextRequest) {
  const route = moderatorRoute(request.nextUrl.pathname);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-"));

  if (!url || !key || !hasSession) {
    // Signed out: the moderator pages (not the sign-in and welcome pages) send the visitor to the sign-in.
    if (route === "area") return NextResponse.redirect(new URL(moderatorPaths.login, request.url));
    return NextResponse.next();
  }

  // Shared sign-ins apply to the youth app only; a staff session is never one (moderator sign-in clears the cookie).
  const shared = route === null && request.cookies.get(storageKeys.sharedCookie)?.value === "1";
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, shared && !isRemoval(options, value) ? browserSessionOptions(options) : options);
        }
      },
    },
  });

  let claims: SessionClaims = null;
  try {
    const { data } = await supabase.auth.getClaims();
    const c = data?.claims;
    if (c?.sub) claims = { userId: c.sub, aal: typeof c.aal === "string" ? c.aal : null, amr: parseAmr(c.amr) };
    const times = claims?.amr.map((e) => e.timestamp) ?? [];
    if (times.length > 0) {
      const ageDays = (Date.now() / 1000 - Math.min(...times)) / 86400;
      if (ageDays > limits.sessionDays) {
        await supabase.auth.signOut({ scope: "local" });
        claims = null;
      }
    }
    if (shared && claims) {
      const nowMs = Date.now();
      const seen = cookieNumber(request.cookies.get(storageKeys.sharedSeenCookie)?.value);
      const verdict = sharedVerdict({ nowMs, seenSeconds: seen, hiddenMs: cookieNumber(request.cookies.get(storageKeys.sharedHiddenCookie)?.value) });
      if (verdict !== "ok") {
        const names = [storageKeys.sharedCookie, storageKeys.sharedSeenCookie, storageKeys.sharedHiddenCookie];
        for (const name of names) request.cookies.delete(name);
        // Revokes this session's refresh token and removes the session cookies (the page then renders signed out).
        await supabase.auth.signOut({ scope: "local" });
        claims = null;
        for (const name of names) response.cookies.delete(name);
      } else if (shouldRewriteSeen(nowMs, seen)) {
        response.cookies.set(storageKeys.sharedSeenCookie, String(Math.floor(nowMs / 1000)), sharedCookieOptions);
      }
    }
  } catch {
    // Supabase unreachable (for example a paused project). Youth pages show their own error;
    // moderator pages check again on the server and fail closed there.
    if (route === "area") return NextResponse.redirect(new URL(moderatorPaths.login, request.url));
    return response;
  }

  if (route === null) return response;

  if (!claims) {
    return route === "area" ? redirectKeeping(request, moderatorPaths.login, response) : response;
  }

  let profile: AccountProfile;
  try {
    profile = await readProfile(url, claims.userId);
  } catch {
    // Fail closed: without the profile nobody gets into the area.
    return route === "area" ? notFound(request) : response;
  }

  if (route !== "area") return openPageAllowed(claims, profile) ? response : notFound(request);

  const access = decideAccess({
    claims,
    profile,
    nowSeconds: Date.now() / 1000,
    sessionHours: moderator.sessionHours,
  });
  switch (access.kind) {
    case "allow":
      return response;
    case "notFound":
      return notFound(request);
    case "expired":
      await supabase.auth.signOut({ scope: "local" });
      return redirectKeeping(request, moderatorPaths.login, response);
    default:
      return redirectKeeping(request, moderatorPaths.login, response);
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
