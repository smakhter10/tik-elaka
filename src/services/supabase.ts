/**
 * Lazy Supabase client boundary.
 * No network client is created (and @supabase/supabase-js is not downloaded) until
 * both VITE_SUPABASE_URL and a client-safe key are configured. Single-player never needs it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  resolveSupabaseConfig,
  type EnvRecord,
  type SupabaseClientConfig,
} from "../multiplayer/config";

function viteEnv(): EnvRecord {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    return env ?? {};
  } catch {
    return {};
  }
}

export function getSupabaseConfig(env: EnvRecord = viteEnv()): SupabaseClientConfig | null {
  return resolveSupabaseConfig(env);
}

export function isSupabaseConfigured(env: EnvRecord = viteEnv()): boolean {
  return getSupabaseConfig(env) !== null;
}

/** True when Supabase is connected, the client flag allows online play and the key is client-safe. */
export function isOnlineTransportReady(env: EnvRecord = viteEnv()): boolean {
  return resolveSupabaseConfig(env)?.onlineEnabled === true;
}

let cachedKey: string | null = null;
let cachedClient: Promise<SupabaseClient | null> | null = null;

/**
 * Lazily creates the shared client using only the publishable/anon key.
 * Returns null when Supabase is not configured, so callers can stay offline.
 */
export async function getSupabaseClient(
  env: EnvRecord = viteEnv(),
): Promise<SupabaseClient | null> {
  const config = getSupabaseConfig(env);
  if (!config) return null;

  const key = `${config.url}|${config.publishableKey}`;
  if (cachedClient && cachedKey === key) return cachedClient;

  cachedKey = key;
  cachedClient = import("@supabase/supabase-js")
    .then(({ createClient }) =>
      createClient(config.url, config.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // Phase 9B exchanges the PKCE code exactly once in AuthCallbackScreen.
          detectSessionInUrl: false,
          flowType: "pkce",
        },
      }),
    )
    .catch(() => {
      if (cachedKey === key) {
        cachedKey = null;
        cachedClient = null;
      }
      return null;
    });

  return cachedClient;
}

/** Test-only helper to clear the lazy client cache. */
export function resetSupabaseClientCache(): void {
  cachedKey = null;
  cachedClient = null;
}
