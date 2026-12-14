import "server-only";

/*
 * Supabase settings, read only on the server.
 * Values come from .env.local (see README). The app runs without them;
 * a clear error is thrown only when database code is actually called.
 */

export class MissingEnvError extends Error {
  constructor(name: string) {
    super(`Missing environment variable ${name}. Add it to .env.local (see README).`);
    this.name = "MissingEnvError";
  }
}

function read(name: string, fallback?: string): string {
  const value = process.env[name] ?? (fallback ? process.env[fallback] : undefined);
  if (!value) throw new MissingEnvError(name);
  return value;
}

export function supabaseEnv() {
  return {
    url: read("SUPABASE_URL"),
    /** Publishable key, or the legacy anon key. */
    publishableKey: read("SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"),
  };
}

export function supabaseSecretKey(): string {
  /** Secret key, or the legacy service role key. */
  return read("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
}

export function hasSupabaseEnv(): boolean {
  return Boolean(
    process.env.SUPABASE_URL &&
      (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY),
  );
}
