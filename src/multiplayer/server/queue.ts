import { createCommandId, isUuid } from "../helpers";
import { STARTER_DECK_IDS } from "../rooms";
import { otherSide } from "../../engine/helpers";
import { createOnlineDeckSnapshot } from "../submission";
import type { AuthoritativeSeatAssignment } from "../protocol";
import type { QueueEntry } from "../queue";
import { generateServerSeed } from "./combat";
import { handleCreateMatch, type MatchApiHandlerResult, type MatchApiRequestInput, type MatchCreationStore } from "./operations";
import { getBattleDeck } from "./rooms";
import { isQuickMatchOpponent } from "./quickMatchOpponent";
import type { MatchStore } from "./store";
import { draftPayload, type SupabaseLikeClient } from "./supabaseStore";

const errors: Record<string, [number, string]> = {
  INVALID_REQUEST: [400, "Check your matchmaking selection."],
  UNAUTHENTICATED: [401, "Sign in to search for a battle."],
  PROFILE_REQUIRED: [403, "Complete your player profile before searching."],
  ONLINE_DISABLED: [503, "Quick Match is currently unavailable."],
  MAINTENANCE: [503, "New online battles are paused for maintenance."],
  RATE_LIMITED: [429, "Too many search requests. Try again shortly."],
  BUSY: [503, "Online battles are at capacity. Try again shortly."],
  ALREADY_IN_ROOM: [409, "Leave your private room before starting Quick Match."],
  INVALID_DECK: [409, "Choose a valid deck for this faction."],
  DECK_CHANGED: [409, "A saved deck changed. Choose your deck again."],
  SERVER_ERROR: [500, "Could not reach matchmaking. Try again."],
};
function fail(code: string): MatchApiHandlerResult {
  const [httpStatus, message] = errors[code] ?? errors.SERVER_ERROR!;
  return { httpStatus, body: { ok: false, error: code, message } };
}

interface Pair {
  matchId: string;
  shadowTicket?: string;
  guardian: AuthoritativeSeatAssignment;
  shadow: AuthoritativeSeatAssignment;
}
interface QueueRow { error?: string; entry?: QueueEntry; matchId?: string; pair?: Pair | null }

export async function handleQueueRequest(
  client: SupabaseLikeClient, store: MatchStore, input: MatchApiRequestInput, serviceKey: string,
): Promise<MatchApiHandlerResult> {
  const success = (row: QueueRow) => ({
    httpStatus: 200, body: { ok: true, entry: row.entry, matchId: row.matchId },
  });
  try {
    if (!input.accessToken || input.accessToken === serviceKey) return fail("UNAUTHENTICATED");
    const actor = await store.authenticate(input.accessToken);
    if (!actor || isQuickMatchOpponent(actor)) return fail("UNAUTHENTICATED");
    if (!input.request || typeof input.request !== "object" || Array.isArray(input.request)) return fail("INVALID_REQUEST");
    const request = input.request as Record<string, unknown>;
    if (typeof request.action !== "string" || !["join", "status", "renew", "cancel"].includes(request.action)) {
      return fail("INVALID_REQUEST");
    }
    const params: Record<string, unknown> = { p_actor: actor, p_action: request.action };
    const getDeck = (deckId: string, playerId: string) => getBattleDeck(store, deckId, playerId);
    if (request.action === "join") {
      const budget = await client.rpc("take_queue_admission", { p_actor: actor });
      if (budget.error) return fail("SERVER_ERROR");
      if (budget.data === false) return fail("RATE_LIMITED");
      if ((request.side !== "GUARDIAN" && request.side !== "SHADOW") || !isUuid(request.deckId)) return fail("INVALID_DECK");
      const deck = await getDeck(request.deckId, actor);
      if (!deck || deck.faction !== request.side || !createOnlineDeckSnapshot(deck)) return fail("INVALID_DECK");
      const revision = request.deckId === STARTER_DECK_IDS[request.side] ? null : request.deckRevision;
      if (revision !== null && (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1)) {
        return fail("INVALID_DECK");
      }
      Object.assign(params, { p_side: request.side, p_deck: request.deckId, p_deck_revision: revision });
    }

    const { data, error } = await client.rpc("casual_queue", params);
    if (error?.code === "P9101") return fail("MAINTENANCE");
    if (error || !data) return fail("SERVER_ERROR");
    const row: QueueRow = data;
    if (row.error) return fail(row.error);
    let pair = row.pair;
    if (!pair && row.entry && Date.parse(row.entry.serverTime) - Date.parse(row.entry.queuedAt) >= 12_000) {
      const fallback = await client.rpc("quick_match_fallback", { p_actor: actor });
      const candidate = fallback.data;
      if (fallback.error && !["PGRST202", "42883"].includes(fallback.error.code ?? "")) return fail("SERVER_ERROR");
      if (isUuid(candidate?.matchId) && isUuid(candidate?.opponentId) && isQuickMatchOpponent(candidate.opponentId)) {
        const side = row.entry.side;
        const human = { playerId: actor, deckId: row.entry.deckId };
        const opponent = { playerId: candidate.opponentId, deckId: STARTER_DECK_IDS[otherSide(side)] };
        pair = { matchId: candidate.matchId, guardian: side === "GUARDIAN" ? human : opponent,
          shadow: side === "SHADOW" ? human : opponent };
      }
    }
    if (!pair) return success(row);
    const pairing = pair;
    const settings = await store.getSettings();
    if (!settings.onlineEnabled || !settings.matchmakingEnabled) return fail("ONLINE_DISABLED");
    if (settings.admissionsEnabled === false) return fail("MAINTENANCE");

    let queueError: string | undefined;
    const queueStore: MatchCreationStore = {
      getDeckForOwner: getDeck,
      getProfile: (playerId) => store.getProfile(playerId),
      loadMatch: (matchId) => store.loadMatch(matchId),
      publishSignal: (matchId, message) => store.publishSignal(matchId, message),
      async createMatch(match) {
        const guardian = match.seats.find((seat) => seat.faction === "GUARDIAN")!;
        const shadow = match.seats.find((seat) => seat.faction === "SHADOW")!;
        const shared = {
          p_match_id: pairing.matchId, p_actor: actor,
          p_rules_version: match.rulesVersion, p_content_version: match.contentVersion,
          p_guardian_deck: guardian.deckSnapshot, p_shadow_deck: shadow.deckSnapshot,
          p_state: match.state, p_events: draftPayload(match.events),
        };
        const result = pairing.shadowTicket
          ? await client.rpc("start_casual_match", { ...shared, p_shadow_ticket: pairing.shadowTicket,
            p_guardian_id: guardian.playerId, p_shadow_id: shadow.playerId })
          : await client.rpc("start_quick_match_fallback", { ...shared,
            p_opponent: guardian.playerId === actor ? shadow.playerId : guardian.playerId });
        if (result.data?.status === "EXISTS" || result.data?.status === "CREATED") return { status: result.data.status };
        queueError = result.data?.error ?? (result.error?.code === "P9101" ? "MAINTENANCE" : "SERVER_ERROR");
        throw new Error("Queue start did not commit");
      },
    };
    const now = Date.now();
    const result = await handleCreateMatch(queueStore, { ...pair, matchType: "MATCHMAKING" }, now,
      new Date(now).toISOString(), settings, { generateId: createCommandId, generateSeed: generateServerSeed })
      .catch(() => fail(queueError ?? "SERVER_ERROR"));
    if (result.httpStatus === 200) return success({ matchId: pair.matchId });
    if (queueError === "QUEUE_CHANGED") {
      // A cancel, another claim or an expiry won the race. Rehydrate the
      // caller's current entry without sending candidate details to either player.
      const current = await client.rpc("casual_queue", { p_actor: actor, p_action: "status" });
      if (current.error || !current.data) return fail("SERVER_ERROR");
      return current.data.error ? fail(current.data.error) : success(current.data);
    }
    if (result.httpStatus === 400 || queueError === "DECK_CHANGED") return fail("DECK_CHANGED");
    return fail(queueError ?? "SERVER_ERROR");
  } catch {
    return fail("SERVER_ERROR");
  }
}
