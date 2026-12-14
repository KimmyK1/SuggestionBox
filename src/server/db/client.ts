import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { supabaseEnv, supabaseSecretKey } from "./env";

/*
 * The browser never talks to the database. These clients exist only in
 * server components, server actions and route handlers.
 */

/**
 * Client acting as the signed-in user (or anon), with the session in cookies.
 * Row level security applies.
 */
export async function createUserClient(): Promise<SupabaseClient> {
  const { url, publishableKey } = supabaseEnv();
  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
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
