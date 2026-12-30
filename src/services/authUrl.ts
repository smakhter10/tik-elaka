/**
 * Pure OAuth callback/redirect URL helpers (PKCE).
 * Tokens and authorization codes are never logged or retained in page URLs.
 */

export const AUTH_CALLBACK_PATH = "/auth/callback";

/** Authorization-code callback parameters that must be stripped after consumption. */
const CONSUMED_PARAMS = [
  "code",
  "state",
  "error",
  "error_description",
  "error_code",
  "error_uri",
  "type",
  "access_token",
  "refresh_token",
  "expires_in",
  "expires_at",
  "token_type",
  "provider_token",
  "provider_refresh_token",
];

export function buildAuthCallbackUrl(origin: string): string {
  const trimmed = origin.replace(/\/+$/, "");
  return `${trimmed}${AUTH_CALLBACK_PATH}`;
}

export function isAuthCallbackPath(pathname: string): boolean {
  if (typeof pathname !== "string") return false;
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return normalized === AUTH_CALLBACK_PATH;
}

export interface AuthCallbackParams {
  code: string | null;
  error: string | null;
  errorDescription: string | null;
}

export function readAuthCallbackParams(search: string): AuthCallbackParams {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return { code: null, error: null, errorDescription: null };
  }
  const code = params.get("code");
  const error = params.get("error");
  const description = params.get("error_description");
  return {
    code: code && code.length > 0 ? code : null,
    error: error && error.length > 0 ? error : null,
    errorDescription: description && description.length > 0 ? description : null,
  };
}

/**
 * Returns a cleaned relative URL: callback params (including any tokens) are removed,
 * unrelated query parameters such as ?rules=v2 are preserved, and /auth/callback
 * becomes the app root so refreshing no longer replays the consumed code.
 */
export function cleanAuthCallbackUrl(href: string): string {
  let url: URL;
  try {
    url = new URL(href, "http://localhost");
  } catch {
    return "/";
  }
  for (const key of CONSUMED_PARAMS) url.searchParams.delete(key);
  const search = url.searchParams.toString();
  const path = isAuthCallbackPath(url.pathname) ? "/" : url.pathname;
  return `${path}${search ? `?${search}` : ""}`;
}

/** Removes consumed OAuth parameters from the visible address bar without reloading. */
export function stripAuthCallbackFromLocation(): void {
  if (typeof window === "undefined" || !window.history || typeof window.history.replaceState !== "function") return;
  try {
    const next = cleanAuthCallbackUrl(window.location.href);
    window.history.replaceState(window.history.state, "", next);
  } catch {
    // Address bar cleanup is best-effort; the stored code is already single-use.
  }
}
