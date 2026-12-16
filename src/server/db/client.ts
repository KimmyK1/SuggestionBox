import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { storageKeys } from "@/config/app";
import { browserSessionOptions, isRemoval } from "@/lib/sharedDevice";
import { supabaseEnv, supabaseSecretKey } from "./env";

/*
 * The browser never talks to the database. These clients exist only in
 * server components, server actions and route handlers.
 */

/**
 * Client acting as the signed-in user (or anon), with the session in cookies.
 * Row level security applies.
 * On a shared sign-in (plan U4) the session cookies end with the browser. `shared` decides it for a new
 * sign-in; otherwise the shared cookie of the request does.
 */
export async function createUserClient(opts: { shared?: boolean } = {}): Promise<SupabaseClient> {
  const { url, publishableKey } = supabaseEnv();
  const cookieStore = await cookies();
  const shared = opts.shared ?? cookieStore.get(storageKeys.sharedCookie)?.value === "1";

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, shared && !isRemoval(options, value) ? browserSessionOptions(options) : options);
          }
        } catch {
          // Server components cannot set cookies. The session is refreshed
          // in the request proxy and in server actions instead.
        }
      },
    },
  });
}

/**
 * Client with the secret key. Bypasses row level security, so every caller
 * must check the role itself. Never import this from client code.
 */
export function createAdminClient(): SupabaseClient {
  const { url } = supabaseEnv();
  return createClient(url, supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
