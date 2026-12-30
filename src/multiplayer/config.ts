/**
 * Pure Supabase client configuration resolution.
 * Missing or placeholder values disable online features while single-player keeps working.
 * Only client-safe keys are accepted; privileged keys are always rejected.
 */

export type EnvRecord = Readonly<Record<string, unknown>>;
export type SupabaseKeyKind = "publishable" | "anon";

export interface SupabaseClientConfig {
  url: string;
  /** Publishable key (sb_publishable_…) or legacy anonymous JWT. Never a service-role key. */
  publishableKey: string;
  keyKind: SupabaseKeyKind;
  /** Client-side kill switch (VITE_ONLINE_ENABLED). Server settings are checked separately. */
  onlineEnabled: boolean;
}

export const SUPABASE_URL_ENV = "VITE_SUPABASE_URL";
export const SUPABASE_PUBLISHABLE_KEY_ENV = "VITE_SUPABASE_PUBLISHABLE_KEY";
export const SUPABASE_ANON_KEY_ENV = "VITE_SUPABASE_ANON_KEY";
export const ONLINE_ENABLED_ENV = "VITE_ONLINE_ENABLED";

const PLACEHOLDER_PATTERN = /(your[-_]|placeholder|changeme|example)/i;

function readString(env: EnvRecord, key: string): string | null {
  const raw = env[key];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function base64UrlDecode(segment: string): string | null {
  try {
    const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = globalThis.atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export type SupabaseKeyInspection =
  | { ok: true; kind: SupabaseKeyKind }
  | { ok: false; reason: "PLACEHOLDER" | "PRIVILEGED" | "UNRECOGNIZED" };

/** Accept only Supabase publishable keys or legacy anonymous JWTs. */
export function classifySupabaseKey(key: string): SupabaseKeyInspection {
  const trimmed = key.trim();
  if (trimmed.length < 16 || PLACEHOLDER_PATTERN.test(trimmed)) {
    return { ok: false, reason: "PLACEHOLDER" };
  }
  if (trimmed.startsWith("sb_secret_")) return { ok: false, reason: "PRIVILEGED" };
  if (trimmed.startsWith("sb_publishable_")) return { ok: true, kind: "publishable" };
  if (trimmed.startsWith("sb_")) return { ok: false, reason: "UNRECOGNIZED" };

  const parts = trimmed.split(".");
  if (parts.length === 3 && parts.every((part) => part.length > 0)) {
    const payloadText = base64UrlDecode(parts[1]);
    if (payloadText) {
      try {
        const payload = JSON.parse(payloadText) as Record<string, unknown>;
        if (payload.role === "anon") return { ok: true, kind: "anon" };
        if (payload.role === "service_role" || payload.role === "supabase_admin") {
          return { ok: false, reason: "PRIVILEGED" };
        }
        return { ok: false, reason: "UNRECOGNIZED" };
      } catch {
        return { ok: false, reason: "UNRECOGNIZED" };
      }
    }
  }
  return { ok: false, reason: "UNRECOGNIZED" };
}

/** Validate and normalize a Supabase project URL (https, or http only on loopback). */
export function normalizeSupabaseUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  const loopback =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash) return null;
  if (PLACEHOLDER_PATTERN.test(parsed.hostname)) return null;
  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${path === "/" ? "" : path}`;
}

/**
 * Returns null when the project is not connected yet or the configuration is unsafe.
 * Supports VITE_SUPABASE_PUBLISHABLE_KEY (preferred) and VITE_SUPABASE_ANON_KEY (legacy).
 */
export function resolveSupabaseConfig(env: EnvRecord): SupabaseClientConfig | null {
  const urlRaw = readString(env, SUPABASE_URL_ENV);
  const keyRaw =
    readString(env, SUPABASE_PUBLISHABLE_KEY_ENV) ?? readString(env, SUPABASE_ANON_KEY_ENV);
  if (!urlRaw || !keyRaw) return null;

  const url = normalizeSupabaseUrl(urlRaw);
  if (!url) return null;

  const inspection = classifySupabaseKey(keyRaw);
  if (!inspection.ok) return null;

  const flagRaw = readString(env, ONLINE_ENABLED_ENV);
  const onlineEnabled = flagRaw === null ? true : !/^(false|0|off|no)$/i.test(flagRaw);

  return { url, publishableKey: keyRaw, keyKind: inspection.kind, onlineEnabled };
}

export function isSupabaseConfigured(env: EnvRecord): boolean {
  return resolveSupabaseConfig(env) !== null;
}

export function isOnlineFeatureEnabled(env: EnvRecord): boolean {
  return resolveSupabaseConfig(env)?.onlineEnabled === true;
}
