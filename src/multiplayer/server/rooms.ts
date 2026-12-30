import { V3_STARTER_DECKS } from "../../data/combatV3";
import { createCommandId, isUuid } from "../helpers";
import { createOnlineDeckSnapshot } from "../submission";
import { normalizeRoomCode, ROOM_ALPHABET, ROOM_CODE, STARTER_DECK_IDS, type PrivateRoom } from "../rooms";
import { handleCreateMatch, type MatchApiHandlerResult, type MatchApiRequestInput, type MatchCreationStore } from "./operations";
import { generateServerSeed } from "./combat";
import { draftPayload, type SupabaseLikeClient } from "./supabaseStore";
import type { MatchStore } from "./store";

const ERRORS: Record<string, [number, string]> = {
  INVALID_REQUEST: [400, "Check your room request and try again."],
  UNAUTHENTICATED: [401, "Sign in to play a private battle."],
  PROFILE_REQUIRED: [403, "Complete your player profile to play online."],
  HOST_ONLY: [403, "Only the room host can start the battle."],
  ROOM_NOT_FOUND: [404, "You are no longer in this room."],
  INVALID_CODE: [404, "This room code is invalid, expired or already used."],
  ROOM_FULL: [409, "This room already has two players."],
  ROOM_CLOSED: [409, "This room has closed or expired."],
  ALREADY_IN_ROOM: [409, "Leave your current room before joining a different one."],
  ALREADY_QUEUED: [409, "Cancel Quick Match before entering a private room."],
  NOT_READY: [409, "Both players need to choose decks and be ready."],
  UNREADY_TO_SWAP: [409, "Both players must cancel Ready before swapping factions."],
  SELECT_DECK: [409, "Both players must join and choose a deck before they can ready up."],
  INVALID_DECK: [409, "Choose a valid deck for your faction."],
  DECK_CHANGED: [409, "A saved deck has changed. Select the deck again before readying up."],
  ROOM_CHANGED: [409, "The room changed. Check both players are ready and try again."],
  ACTIVE_MATCH: [409, "One of these accounts already has an active battle."],
  BUSY: [503, "Online battles are at capacity. Try again shortly."],
  ONLINE_DISABLED: [503, "Private battles are currently disabled."],
  MAINTENANCE: [503, "New online battles are paused for maintenance."],
  RATE_LIMITED: [429, "Too many room requests. Try again in a minute."],
  SERVER_ERROR: [500, "Couldn't reach the room. Try again."],
};

function failure(error: string): MatchApiHandlerResult {
  const code = Object.hasOwn(ERRORS, error) ? error : "SERVER_ERROR";
  const [httpStatus, message] = ERRORS[code]!;
  return { httpStatus, body: { ok: false, error: code, message } };
}

export function generateRoomCode(cryptoApi = globalThis.crypto): string {
  // The unambiguous alphabet has length 32, which divides the byte range.
  return Array.from(cryptoApi.getRandomValues(new Uint8Array(6)),
    (byte) => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join("");
}

interface RoomRow {
  error?: string;
  room?: PrivateRoom;
  matchId?: string;
  hostDeck?: string;
  guestDeck?: string;
}

export async function getBattleDeck(store: MatchStore, deckId: string, owner: string) {
  const side = (["GUARDIAN", "SHADOW"] as const).find((faction) => STARTER_DECK_IDS[faction] === deckId);
  return side ? { deckId, name: "The Awakening Starter", faction: side, cardIds: [...V3_STARTER_DECKS[side]] }
    : await store.getDeckForOwner(deckId, owner);
}

export async function handleRoomRequest(
  client: SupabaseLikeClient,
  store: MatchStore,
  input: MatchApiRequestInput,
  serviceKey: string,
): Promise<MatchApiHandlerResult> {
  try {
    if (!input.accessToken || input.accessToken === serviceKey) return failure("UNAUTHENTICATED");
    const actor = await store.authenticate(input.accessToken);
    if (!actor) return failure("UNAUTHENTICATED");
    if (!input.request || typeof input.request !== "object" || Array.isArray(input.request)) return failure("INVALID_REQUEST");
    const req = input.request as Record<string, unknown>;
    const action = req.action;
    if (typeof action !== "string" || !["create", "join", "resume", "get", "deck", "faction", "ready", "leave", "start"].includes(action)) {
      return failure("INVALID_REQUEST");
    }
    const params: Record<string, unknown> = { p_actor: actor, p_action: action };
    if (action === "join") {
      const code = typeof req.code === "string" ? normalizeRoomCode(req.code) : "";
      if (!ROOM_CODE.test(code)) return failure("INVALID_CODE");
      params.p_code = code;
    } else if (action !== "create" && action !== "resume") {
      if (!isUuid(req.roomId)) return failure("INVALID_REQUEST");
      params.p_room_id = req.roomId;
    }

    const getDeck = (deckId: string, owner: string) => getBattleDeck(store, deckId, owner);
    if (action === "faction" || action === "deck") {
      if (req.side !== "GUARDIAN" && req.side !== "SHADOW") return failure("INVALID_REQUEST");
      params.p_side = req.side;
    }
    if (action === "deck") {
      if (!isUuid(req.deckId)) return failure("INVALID_DECK");
      const deck = await getDeck(req.deckId, actor);
      if (!deck || deck.faction !== req.side || !createOnlineDeckSnapshot(deck)) return failure("INVALID_DECK");
      if (req.deckId !== STARTER_DECK_IDS[deck.faction] &&
          (typeof req.deckRevision !== "number" || !Number.isSafeInteger(req.deckRevision) || req.deckRevision < 1)) {
        return failure("INVALID_DECK");
      }
      params.p_deck = req.deckId;
      params.p_deck_revision = req.deckRevision ?? null;
    }
    if (action === "ready") {
      if (typeof req.ready !== "boolean") return failure("INVALID_REQUEST");
      params.p_ready = req.ready;
    }

    let row: RoomRow = {};
    for (let attempt = 0; attempt < (action === "create" ? 4 : 1); attempt++) {
      if (action === "create") params.p_code = generateRoomCode();
      const { data, error } = await client.rpc("private_room_api", params);
      if (error?.code === "P9001") return failure("ALREADY_QUEUED");
      if (error?.code === "P9101") return failure("MAINTENANCE");
      if (error || !data) return failure("SERVER_ERROR");
      row = data;
      if (row.error !== "CODE_COLLISION") break;
    }
    if (row.error) return failure(row.error);
    if (action !== "start" || !row.room || row.room.matchId) {
      return { httpStatus: 200, body: { ok: true, room: row.room, matchId: row.matchId ?? row.room?.matchId ?? undefined } };
    }

    const room = row.room;
    const guardian = room.players.find((player) => player.faction === "GUARDIAN");
    const shadow = room.players.find((player) => player.faction === "SHADOW");
    const deckFor = (id: string) => id === room.hostId ? row.hostDeck : row.guestDeck;
    if (!guardian || !shadow || !deckFor(guardian.userId) || !deckFor(shadow.userId)) return failure("NOT_READY");

    let startError: string | undefined;
    const roomStore: MatchCreationStore = {
      getProfile: (playerId) => store.getProfile(playerId),
      getDeckForOwner: getDeck,
      loadMatch: (matchId) => store.loadMatch(matchId),
      publishSignal: (matchId, message) => store.publishSignal(matchId, message),
      async createMatch(match) {
        const guardianSeat = match.seats.find((seat) => seat.faction === "GUARDIAN")!;
        const shadowSeat = match.seats.find((seat) => seat.faction === "SHADOW")!;
        const { data, error } = await client.rpc("start_private_room", {
          p_room_id: room.id, p_actor: actor, p_revision: room.revision,
          p_rules_version: match.rulesVersion, p_content_version: match.contentVersion,
          p_guardian_id: guardianSeat.playerId, p_shadow_id: shadowSeat.playerId,
          p_guardian_deck: guardianSeat.deckSnapshot, p_shadow_deck: shadowSeat.deckSnapshot,
          p_state: match.state, p_events: draftPayload(match.events),
        });
        if (data?.status === "CREATED" || data?.status === "EXISTS") return { status: data.status };
        startError = data?.error ?? (error?.code === "P9101" ? "MAINTENANCE" : error ? "SERVER_ERROR" : "ROOM_CHANGED");
        throw new Error("Room start rejected");
      },
    };
    const now = Date.now();
    const settings = await store.getSettings();
    if (!settings.onlineEnabled || !settings.privateRoomsEnabled) return failure("ONLINE_DISABLED");
    if (settings.admissionsEnabled === false) return failure("MAINTENANCE");
    const result = await handleCreateMatch(roomStore, {
      matchId: room.id,
      guardian: { playerId: guardian.userId, deckId: deckFor(guardian.userId) },
      shadow: { playerId: shadow.userId, deckId: deckFor(shadow.userId) },
    }, now, new Date(now).toISOString(), settings, {
      generateId: createCommandId,
      generateSeed: generateServerSeed,
    }).catch(() => failure(startError ?? "SERVER_ERROR"));
    if (result.httpStatus !== 200) return failure(startError ?? (result.httpStatus === 400 ? "DECK_CHANGED" : "SERVER_ERROR"));
    // The trusted creation response contains a seat's view. Return only the
    // match ID, so each player must request their own projection with their JWT.
    return { httpStatus: 200, body: { ok: true, matchId: room.id } };
  } catch {
    return failure("SERVER_ERROR");
  }
}
