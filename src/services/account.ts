/**
 * Player accounts, profile validation and stats helpers (Phase 9B).
 * Pure, client-safe helpers only; Supabase I/O lives in accountBackend.ts.
 */
import { ALL_CHARACTER_IDS } from "../data/index";
import { characterArtworkUrl } from "../data/artwork";
import { getCharacterIdentity } from "../data/combatV3";
import type { Side } from "../engine/types";

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const DISPLAY_NAME_MAX = 32;
export const DECK_NAME_MAX = 48;
export const AVATAR_ASSET_IDS: readonly string[] = ALL_CHARACTER_IDS;

export interface PlayerProfile {
  userId: string;
  username: string;
  displayName: string;
  avatarAssetId: string | null;
  preferredFaction: Side;
  onboardingCompleted: boolean;
  updatedAt?: string | null;
}

export interface PlayerStats {
  completedMatches: number;
  wins: number;
  losses: number;
  draws: number;
  abandonedMatches: number;
  lastCompletedAt: string | null;
}

export type MatchOutcome = "WIN" | "LOSS" | "DRAW" | "UNKNOWN";

export interface RecentMatch {
  matchId: string;
  matchType: "PRIVATE" | "MATCHMAKING";
  faction: Side;
  winnerSide: Side | "DRAW" | null;
  resultReason: "LANES" | "CONCESSION" | "TIMEOUT" | null;
  completedAt: string | null;
  outcome: MatchOutcome;
  opponent?: { username: string; avatarAssetId: string | null };
  laneScores?: Array<{ lane: number; guardianScore: number; shadowScore: number }>;
}

export interface CloudDeck {
  id: string;
  name: string;
  faction: Side;
  cardIds: string[];
  revision: number;
  sourceLocalId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileInput {
  username: string;
  displayName: string;
  avatarAssetId: string | null;
  preferredFaction: Side;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

function isSide(value: unknown): value is Side {
  return value === "GUARDIAN" || value === "SHADOW";
}

export function validateUsername(raw: unknown): ValidationResult<string> {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length < USERNAME_MIN) return { ok: false, error: `Username must be at least ${USERNAME_MIN} characters.` };
  if (value.length > USERNAME_MAX) return { ok: false, error: `Username must be at most ${USERNAME_MAX} characters.` };
  if (!USERNAME_PATTERN.test(value)) {
    return { ok: false, error: "Use 3–20 letters, numbers or underscores only." };
  }
  return { ok: true, value };
}

export function validateDisplayName(raw: unknown): ValidationResult<string> {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length < 1) return { ok: false, error: "Enter a display name." };
  if (value.length > DISPLAY_NAME_MAX) return { ok: false, error: `Display name must be at most ${DISPLAY_NAME_MAX} characters.` };
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return { ok: false, error: "Display name contains unsupported characters." };
  }
  return { ok: true, value };
}

export function validateAvatarAssetId(raw: unknown): ValidationResult<string | null> {
  if (raw === null || raw === undefined || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string" || !AVATAR_ASSET_IDS.includes(raw)) {
    return { ok: false, error: "Choose one of the available character portraits." };
  }
  return { ok: true, value: raw };
}

export function validateFaction(raw: unknown): ValidationResult<Side> {
  if (!isSide(raw)) return { ok: false, error: "Choose Guardian or Shadow." };
  return { ok: true, value: raw };
}

export function validateProfileInput(input: ProfileInput): ValidationResult<ProfileInput> {
  const username = validateUsername(input.username);
  if (!username.ok) return username;
  const displayName = validateDisplayName(input.displayName);
  if (!displayName.ok) return displayName;
  const avatar = validateAvatarAssetId(input.avatarAssetId);
  if (!avatar.ok) return avatar;
  const faction = validateFaction(input.preferredFaction);
  if (!faction.ok) return faction;
  return {
    ok: true,
    value: {
      username: username.value,
      displayName: displayName.value,
      avatarAssetId: avatar.value,
      preferredFaction: faction.value,
    },
  };
}

export function avatarDisplayName(assetId: string | null | undefined): string | null {
  if (!assetId || !AVATAR_ASSET_IDS.includes(assetId)) return null;
  return getCharacterIdentity(assetId)?.name ?? assetId;
}

/** Resolves an existing character artwork ID for the selected faction (no new assets). */
export function avatarArtworkUrl(assetId: string | null | undefined, faction: Side): string | null {
  if (!assetId || !AVATAR_ASSET_IDS.includes(assetId)) return null;
  return characterArtworkUrl(assetId, faction);
}

export type ProfileField = "username" | "displayName" | "avatarAssetId" | "preferredFaction";

export function validateProfileField(field: ProfileField, value: unknown): ValidationResult<unknown> {
  switch (field) {
    case "username": return validateUsername(value);
    case "displayName": return validateDisplayName(value);
    case "avatarAssetId": return validateAvatarAssetId(value);
    case "preferredFaction": return validateFaction(value);
  }
}

/* ------------------------------------------------------------------ */
/* Error mapping                                                       */
/* ------------------------------------------------------------------ */

export type AccountErrorCode =
  | "USERNAME_TAKEN"
  | "INVALID_PROFILE"
  | "INVALID_DECK"
  | "NOT_AUTHENTICATED"
  | "OFFLINE"
  | "NOT_CONFIGURED"
  | "UNKNOWN";

export interface AccountError {
  code: AccountErrorCode;
  message: string;
}

interface ErrorLike {
  code?: unknown;
  message?: unknown;
  status?: unknown;
}

export function mapProfileError(error: unknown): AccountError {
  const err = (error && typeof error === "object" ? error : {}) as ErrorLike;
  const code = typeof err.code === "string" ? err.code : "";
  if (code === "23505") {
    return { code: "USERNAME_TAKEN", message: "That username is already taken. Try another one." };
  }
  if (code === "22023" || code === "23514" || code === "23502") {
    return { code: "INVALID_PROFILE", message: "That profile change isn't allowed. Check your username, display name and avatar." };
  }
  if (code === "28000" || code === "PGRST301" || code === "PGRST302" || err.status === 401) {
    return { code: "NOT_AUTHENTICATED", message: "Your session has expired. Sign in again to update your profile." };
  }
  if (err.status === undefined && code === "") {
    return { code: "OFFLINE", message: "Could not reach the server. Check your connection and try again." };
  }
  return { code: "UNKNOWN", message: "Could not save your profile right now. Try again." };
}

/* ------------------------------------------------------------------ */
/* Stats formatting (verified server values only)                      */
/* ------------------------------------------------------------------ */

export function winRatePercent(stats: Pick<PlayerStats, "completedMatches" | "wins">): number | null {
  if (!Number.isFinite(stats.completedMatches) || stats.completedMatches <= 0) return null;
  if (!Number.isFinite(stats.wins) || stats.wins < 0) return null;
  return Math.round((stats.wins / stats.completedMatches) * 100);
}

export function formatWinRate(stats: Pick<PlayerStats, "completedMatches" | "wins">): string {
  const percent = winRatePercent(stats);
  return percent === null ? "—" : `${percent}%`;
}

export function deriveMatchOutcome(faction: Side, winnerSide: Side | "DRAW" | null | undefined): MatchOutcome {
  if (winnerSide === "DRAW") return "DRAW";
  if (winnerSide === "GUARDIAN" || winnerSide === "SHADOW") {
    return winnerSide === faction ? "WIN" : "LOSS";
  }
  return "UNKNOWN";
}

export const EMPTY_STATS: PlayerStats = {
  completedMatches: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  abandonedMatches: 0,
  lastCompletedAt: null,
};

export function sanitizeStats(raw: unknown): PlayerStats {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const count = (key: string) => {
    const value = data[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
  };
  const last = data.lastCompletedAt ?? data.last_completed_at;
  return {
    completedMatches: count("completedMatches") || count("completed_matches"),
    wins: count("wins"),
    losses: count("losses"),
    draws: count("draws"),
    abandonedMatches: count("abandonedMatches") || count("abandoned_matches"),
    lastCompletedAt: typeof last === "string" && last.length > 0 ? last : null,
  };
}
