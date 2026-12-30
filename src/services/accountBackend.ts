/**
 * Typed Supabase adapters for Phase 9B accounts, profiles, stats and cloud decks.
 * Every function receives the shared client from services/supabase.ts; nothing here
 * creates another Supabase client, logs tokens or exposes the user's email.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateV3Deck } from "../data/combatV3";
import type { Side } from "../engine/types";
import { isUuid } from "../multiplayer/helpers";
import {
  DECK_NAME_MAX,
  type AccountError,
  type CloudDeck,
  type PlayerProfile,
  type PlayerStats,
  type RecentMatch,
  mapProfileError,
  sanitizeStats,
} from "./account";

type Client = SupabaseClient;

interface RpcError {
  code?: string | null;
  message?: string | null;
  status?: number;
}

function errorCode(error: unknown): string {
  const err = (error && typeof error === "object" ? error : {}) as RpcError;
  return typeof err.code === "string" ? err.code : "";
}

function errorStatus(error: unknown): number | undefined {
  const err = (error && typeof error === "object" ? error : {}) as RpcError;
  return typeof err.status === "number" ? err.status : undefined;
}

function isAuthError(code: string, status?: number): boolean {
  return code === "28000" || code === "PGRST301" || code === "PGRST302" || status === 401;
}

function isOfflineError(error: unknown, _code: string): boolean {
  if (error instanceof TypeError) return true;
  const err = (error && typeof error === "object" ? error : {}) as RpcError & { name?: unknown };
  const message = typeof err.message === "string" ? err.message : "";
  if (/fetch|network|offline|load failed|timed? ?out/i.test(message)) return true;
  if (errorStatus(error) === 0) return true;
  return err.name === "AuthRetryableFetchError";
}

function mapReadError(error: unknown, fallback: string): AccountError {
  const code = errorCode(error);
  const status = errorStatus(error);
  if (isAuthError(code, status)) {
    return { code: "NOT_AUTHENTICATED", message: "Your session has expired. Sign in again to refresh your account." };
  }
  if (isOfflineError(error, code)) {
    return { code: "OFFLINE", message: "Could not reach the server. Check your connection and try again." };
  }
  return { code: "UNKNOWN", message: fallback };
}

function mapDeckError(error: unknown): AccountError {
  const code = errorCode(error);
  const status = errorStatus(error);
  if (code === "22023" || code === "23514" || code === "23502" || code === "22P02") {
    return { code: "INVALID_DECK", message: "That deck isn't valid. Use 12 distinct Echoes for its faction." };
  }
  if (isAuthError(code, status)) {
    return { code: "NOT_AUTHENTICATED", message: "Your session has expired. Sign in again to sync decks." };
  }
  if (isOfflineError(error, code)) {
    return { code: "OFFLINE", message: "Could not reach the cloud. Your edits are still here." };
  }
  return { code: "UNKNOWN", message: "Cloud deck sync failed. Try again." };
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export async function signInWithGoogle(client: Client, redirectTo: string): Promise<{ error: AccountError | null }> {
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        queryParams: { prompt: "select_account" },
      },
    });
    if (!error) return { error: null };
    return {
      error: {
        code: isOfflineError(error, errorCode(error)) ? "OFFLINE" : "UNKNOWN",
        message: isOfflineError(error, errorCode(error))
          ? "Could not reach the sign-in service. Check your connection and try again."
          : "Google sign-in could not be started. Try again.",
      },
    };
  } catch (error) {
    return { error: mapProfileError(error) };
  }
}

export async function exchangeOAuthCode(client: Client, code: string): Promise<{ error: AccountError | null }> {
  if (typeof code !== "string" || code.length === 0) {
    return { error: { code: "UNKNOWN", message: "The sign-in callback is missing its authorization code." } };
  }
  try {
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) return { error: null };
    const codeValue = errorCode(error);
    const message = /expired|invalid|flow state/i.test(error.message ?? "")
      ? "This sign-in link has expired or was already used. Start sign-in again."
      : "Could not complete Google sign-in. Try again.";
    return {
      error: {
        code: isOfflineError(error, codeValue) ? "OFFLINE" : "UNKNOWN",
        message: isOfflineError(error, codeValue)
          ? "Could not reach the sign-in service. Check your connection and try again."
          : message,
      },
    };
  } catch (error) {
    return { error: mapProfileError(error) };
  }
}

export async function signOutClient(client: Client): Promise<void> {
  try {
    const { error } = await client.auth.signOut();
    if (error) await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  } catch {
    await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ */
/* Row mappers                                                         */
/* ------------------------------------------------------------------ */

function asRow(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return asRow(raw[0]);
  return typeof raw === "object" ? (raw as Record<string, unknown>) : null;
}

function isSide(value: unknown): value is Side {
  return value === "GUARDIAN" || value === "SHADOW";
}

export function mapProfileRow(raw: unknown): PlayerProfile | null {
  const row = asRow(raw);
  if (!row) return null;
  const userId = row.user_id ?? row.userId;
  if (typeof userId !== "string" || userId.length === 0) return null;
  const username = typeof row.username === "string" ? row.username : "";
  const displayName = typeof row.display_name === "string" ? row.display_name : (typeof row.displayName === "string" ? row.displayName : "");
  if (!username || !displayName) return null;
  const avatarRaw = row.avatar_asset_id ?? row.avatarAssetId;
  const onboardingRaw = row.onboarding_completed_at ?? row.onboardingCompletedAt;
  return {
    userId,
    username,
    displayName,
    avatarAssetId: typeof avatarRaw === "string" && avatarRaw.length > 0 ? avatarRaw : null,
    preferredFaction: isSide(row.preferred_faction) ? row.preferred_faction : "GUARDIAN",
    onboardingCompleted: typeof onboardingRaw === "string" && onboardingRaw.length > 0,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

export function mapCloudDeckRow(raw: unknown): CloudDeck | null {
  const row = asRow(raw);
  if (!row) return null;
  const id = row.id;
  const name = row.name;
  const faction = row.faction;
  const cardIds = row.card_ids ?? row.cardIds;
  const revision = row.revision;
  if (typeof id !== "string" || typeof name !== "string" || !isSide(faction)) return null;
  if (!Array.isArray(cardIds) || cardIds.some((card) => typeof card !== "string")) return null;
  const sourceLocalId = row.source_local_id ?? row.sourceLocalId;
  return {
    id,
    name,
    faction,
    cardIds: [...cardIds] as string[],
    revision: typeof revision === "number" && Number.isInteger(revision) && revision >= 1 ? revision : 1,
    sourceLocalId: typeof sourceLocalId === "string" && sourceLocalId.length > 0 ? sourceLocalId : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : "",
  };
}

export function mapStatsRow(raw: unknown): PlayerStats {
  return sanitizeStats(asRow(raw) ?? {});
}

/* ------------------------------------------------------------------ */
/* Profile and stats                                                   */
/* ------------------------------------------------------------------ */

export async function ensureMyProfile(client: Client): Promise<{ profile: PlayerProfile | null; error: AccountError | null }> {
  try {
    const { data, error } = await client.rpc("ensure_profile");
    if (error) return { profile: null, error: mapProfileError(error) };
    const profile = mapProfileRow(data);
    return profile
      ? { profile, error: null }
      : { profile: null, error: { code: "UNKNOWN", message: "Could not load your player profile." } };
  } catch (error) {
    return { profile: null, error: mapProfileError(error) };
  }
}

export interface UpdateProfileRpcInput {
  username: string;
  displayName: string;
  avatarAssetId: string | null;
  preferredFaction: Side;
  completeOnboarding?: boolean;
}

export async function updateMyProfile(
  client: Client,
  input: UpdateProfileRpcInput,
): Promise<{ profile: PlayerProfile | null; error: AccountError | null }> {
  try {
    const { data, error } = await client.rpc("update_my_profile", {
      p_username: input.username,
      p_display_name: input.displayName,
      p_avatar_asset_id: input.avatarAssetId,
      p_preferred_faction: input.preferredFaction,
      p_complete_onboarding: input.completeOnboarding !== false,
    });
    if (error) return { profile: null, error: mapProfileError(error) };
    const profile = mapProfileRow(data);
    return profile
      ? { profile, error: null }
      : { profile: null, error: { code: "UNKNOWN", message: "Profile saved, but the response could not be read. Refresh to check." } };
  } catch (error) {
    return { profile: null, error: mapProfileError(error) };
  }
}

export async function fetchMyStats(client: Client): Promise<{ stats: PlayerStats | null; error: AccountError | null }> {
  try {
    const { data, error } = await client.rpc("get_my_player_stats");
    if (error) return { stats: null, error: mapReadError(error, "Could not load your multiplayer record right now. Try again.") };
    return { stats: mapStatsRow(data), error: null };
  } catch (error) {
    return { stats: null, error: mapReadError(error, "Could not load your multiplayer record right now. Try again.") };
  }
}

export async function fetchRecentMatches(
  client: Client,
  userId: string,
): Promise<{ matches: RecentMatch[]; error: AccountError | null }> {
  if (!isUuid(userId)) return { matches: [], error: null };
  try {
    const history = await client.rpc("get_my_recent_online_matches");
    let rows: unknown[];
    // Support older backend deployments during staged frontend rollout.
    if (history.error?.code === "PGRST202") {
      const { data, error } = await client
      .from("match_players")
      .select("match_id, faction, joined_at, matches!inner(id, status, match_type, winner_side, result_reason, completed_at, created_at)")
      .eq("player_id", userId)
      .eq("matches.status", "COMPLETED")
      .order("joined_at", { ascending: false })
      .limit(10);
      if (error) return { matches: [], error: mapReadError(error, "Could not load recent matches right now. Try again.") };
      rows = Array.isArray(data) ? data : [];
    } else {
      if (history.error) return { matches: [], error: mapReadError(history.error, "Could not load recent matches right now. Try again.") };
      rows = Array.isArray(history.data) ? history.data : [];
    }
    const matches: RecentMatch[] = [];
    for (const item of rows) {
      const row = asRow(item);
      const match = asRow(row?.matches) ?? row;
      if (!row || !match) continue;
      const faction = row.faction;
      if (!isSide(faction)) continue;
      const winnerSide = match.winner_side === "DRAW" || isSide(match.winner_side) ? match.winner_side : null;
      const matchId = typeof row.match_id === "string" ? row.match_id : (typeof match.id === "string" ? match.id : "");
      if (!matchId) continue;
      matches.push({
        matchId,
        matchType: match.match_type === "MATCHMAKING" ? "MATCHMAKING" : "PRIVATE",
        faction,
        winnerSide,
        resultReason: match.result_reason === "CONCESSION" || match.result_reason === "LANES" ||
          match.result_reason === "TIMEOUT" ? match.result_reason : null,
        completedAt: typeof match.completed_at === "string" ? match.completed_at : null,
        outcome: winnerSide === "DRAW" ? "DRAW" : winnerSide === null ? "UNKNOWN" : winnerSide === faction ? "WIN" : "LOSS",
        ...(typeof row.opponent_username === "string" ? { opponent: {
          username: row.opponent_username,
          avatarAssetId: typeof row.opponent_avatar === "string" ? row.opponent_avatar : null,
        } } : {}),
        ...(Array.isArray(row.lane_scores) ? { laneScores: row.lane_scores.flatMap((value) => {
          const item = asRow(value);
          return item && typeof item.lane === "number" && typeof item.guardianScore === "number" &&
            typeof item.shadowScore === "number"
            ? [{ lane: item.lane, guardianScore: item.guardianScore, shadowScore: item.shadowScore }] : [];
        }) } : {}),
      });
    }
    return { matches, error: null };
  } catch (error) {
    return { matches: [], error: mapReadError(error, "Could not load recent matches right now. Try again.") };
  }
}

/* ------------------------------------------------------------------ */
/* Cloud decks                                                         */
/* ------------------------------------------------------------------ */

export async function fetchCloudDecks(
  client: Client,
  userId: string,
): Promise<{ decks: CloudDeck[]; error: AccountError | null }> {
  if (!isUuid(userId)) return { decks: [], error: null };
  try {
    const { data, error } = await client
      .from("player_decks")
      .select("id, owner_id, name, faction, card_ids, revision, source_local_id, created_at, updated_at")
      .eq("owner_id", userId)
      .order("updated_at", { ascending: false });
    if (error) return { decks: [], error: mapDeckError(error) };
    const decks = (Array.isArray(data) ? data : [])
      .map(mapCloudDeckRow)
      .filter((deck): deck is CloudDeck => deck !== null);
    return { decks, error: null };
  } catch (error) {
    return { decks: [], error: mapDeckError(error) };
  }
}

export interface DeckInput {
  name: string;
  faction: Side;
  cardIds: readonly string[];
}

function validateDeckInput(input: DeckInput): AccountError | null {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 1 || name.length > DECK_NAME_MAX) {
    return { code: "INVALID_DECK", message: "Enter a deck name of 1–48 characters." };
  }
  if (!isSide(input.faction)) {
    return { code: "INVALID_DECK", message: "Choose a valid faction for this deck." };
  }
  if (!Array.isArray(input.cardIds) || input.cardIds.some((id) => typeof id !== "string")) {
    return { code: "INVALID_DECK", message: "The deck must contain 12 Echo identities." };
  }
  if (!validateV3Deck(input.cardIds, input.faction).ok) {
    return { code: "INVALID_DECK", message: "That deck isn't valid for its faction. Use 12 distinct Echoes available to that faction." };
  }
  return null;
}

export type DeckRpcStatus =
  | "CREATED" | "EXISTS" | "SAVED" | "DELETED"
  | "CONFLICT" | "NAME_CONFLICT" | "FACTION_MISMATCH" | "NOT_FOUND"
  | "INVALID" | "ERROR";

export interface DeckRpcResult {
  status: DeckRpcStatus;
  deck: CloudDeck | null;
  error: AccountError | null;
}

function mapDeckRpcPayload(data: unknown): DeckRpcResult {
  const payload = asRow(data);
  const status = typeof payload?.status === "string" ? payload.status : "";
  const deck = mapCloudDeckRow(payload?.deck);
  switch (status) {
    case "CREATED":
    case "EXISTS":
    case "SAVED":
    case "DELETED":
      return { status, deck, error: null };
    case "CONFLICT":
      return { status: "CONFLICT", deck, error: null };
    case "NAME_CONFLICT":
      return { status: "NAME_CONFLICT", deck: null, error: { code: "INVALID_DECK", message: "You already have a cloud deck with that name. Rename this deck and try again." } };
    case "FACTION_MISMATCH":
      return { status: "FACTION_MISMATCH", deck: null, error: { code: "INVALID_DECK", message: "A cloud deck's faction can't be changed. Create a new deck for the other faction." } };
    case "NOT_FOUND":
      return { status: "NOT_FOUND", deck: null, error: { code: "UNKNOWN", message: "That cloud deck was not found in your account." } };
    case "ERROR": {
      const reason = payload?.error === "NAME_CONFLICT" ? "NAME_CONFLICT" : "ERROR";
      if (reason === "NAME_CONFLICT") {
        return { status: "NAME_CONFLICT", deck: null, error: { code: "INVALID_DECK", message: "You already have a cloud deck with that name. Rename this deck and try again." } };
      }
      return { status: "ERROR", deck: null, error: { code: "UNKNOWN", message: "Cloud deck sync failed. Try again." } };
    }
    default:
      return { status: "ERROR", deck: null, error: { code: "UNKNOWN", message: "Cloud deck sync failed. Try again." } };
  }
}

export interface CreateDeckRpcInput extends DeckInput {
  id: string;
  sourceLocalId?: string | null;
}

export async function createCloudDeck(client: Client, input: CreateDeckRpcInput): Promise<DeckRpcResult> {
  if (!isUuid(input.id)) {
    return { status: "INVALID", deck: null, error: { code: "INVALID_DECK", message: "Could not prepare a new cloud deck id." } };
  }
  const invalid = validateDeckInput(input);
  if (invalid) return { status: "INVALID", deck: null, error: invalid };
  const source = input.sourceLocalId?.trim() || null;
  if (source !== null && source.length > 128) {
    return { status: "INVALID", deck: null, error: { code: "INVALID_DECK", message: "The local deck identifier is too long to import." } };
  }
  try {
    const { data, error } = await client.rpc("create_player_deck", {
      p_id: input.id,
      p_name: input.name.trim(),
      p_faction: input.faction,
      p_card_ids: [...input.cardIds],
      p_source_local_id: source,
    });
    if (error) return { status: "ERROR", deck: null, error: mapDeckError(error) };
    return mapDeckRpcPayload(data);
  } catch (error) {
    return { status: "ERROR", deck: null, error: mapDeckError(error) };
  }
}

export interface SaveDeckRpcInput extends DeckInput {
  id: string;
  expectedRevision: number;
}

export async function saveCloudDeck(client: Client, input: SaveDeckRpcInput): Promise<DeckRpcResult> {
  if (!isUuid(input.id)) {
    return { status: "INVALID", deck: null, error: { code: "INVALID_DECK", message: "That cloud deck id is invalid." } };
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    return { status: "INVALID", deck: null, error: { code: "INVALID_DECK", message: "That cloud deck revision is invalid." } };
  }
  const invalid = validateDeckInput(input);
  if (invalid) return { status: "INVALID", deck: null, error: invalid };
  try {
    const { data, error } = await client.rpc("save_player_deck", {
      p_id: input.id,
      p_name: input.name.trim(),
      p_faction: input.faction,
      p_card_ids: [...input.cardIds],
      p_expected_revision: input.expectedRevision,
    });
    if (error) return { status: "ERROR", deck: null, error: mapDeckError(error) };
    return mapDeckRpcPayload(data);
  } catch (error) {
    return { status: "ERROR", deck: null, error: mapDeckError(error) };
  }
}

export async function deleteCloudDeck(
  client: Client,
  input: { id: string; expectedRevision: number },
): Promise<DeckRpcResult> {
  if (!isUuid(input.id) || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    return { status: "INVALID", deck: null, error: { code: "INVALID_DECK", message: "That cloud deck cannot be deleted right now." } };
  }
  try {
    const { data, error } = await client.rpc("delete_player_deck", {
      p_id: input.id,
      p_expected_revision: input.expectedRevision,
    });
    if (error) return { status: "ERROR", deck: null, error: mapDeckError(error) };
    return mapDeckRpcPayload(data);
  } catch (error) {
    return { status: "ERROR", deck: null, error: mapDeckError(error) };
  }
}
