import { describe, expect, it, vi } from "vitest";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import type { LaneIndex, Side } from "../../src/engine/types";
import { getPlayerView } from "../../src/engine/gameState";
import { ROOM_CODE, STARTER_DECK_IDS } from "../../src/multiplayer/rooms";
import { visibleEventsForSide } from "../../src/multiplayer/projection";
import { draftsToOnlineEvents, initializeAuthoritativeMatch, resolveAuthoritativeTurn, toStoredEventDrafts } from "../../src/multiplayer/server/combat";
import { InMemoryMatchStore } from "../../src/multiplayer/server/memoryStore";
import { generateRoomCode, handleRoomRequest } from "../../src/multiplayer/server/rooms";
import type { SupabaseLikeClient } from "../../src/multiplayer/server/supabaseStore";
import type { CombatFrame } from "../../src/store/combatPlayback";

const actor = "11111111-1111-4111-8111-111111111111";
const rival = "22222222-2222-4222-8222-222222222222";
const roomId = "33333333-3333-4333-8333-333333333333";
const serviceKey = "fixture-service";

function fixture() {
  const store = new InMemoryMatchStore({
    tokens: { "player-token": actor },
    profiles: [actor, rival].map((userId, i) => ({ userId, username: `echo_${i}`, displayName: `Echo ${i}`, avatarAssetId: null })),
  });
  const rpc = vi.fn();
  const client: SupabaseLikeClient = { rpc, auth: { getUser: vi.fn() }, from: vi.fn() };
  const requestRoom = (request: unknown, token: string | null = "player-token") =>
    handleRoomRequest(client, store, { operation: "private-room", request, accessToken: token }, serviceKey);
  return { store, rpc, requestRoom };
}

describe("Phase 9D private-room Edge boundary", () => {
  it("requires a player session and ignores a caller-supplied actor", async () => {
    const { requestRoom, rpc } = fixture();
    await expect(requestRoom({ action: "resume" }, null)).resolves.toMatchObject({ httpStatus: 401 });
    await expect(requestRoom({ action: "resume" }, serviceKey)).resolves.toMatchObject({ httpStatus: 401 });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: {}, error: null });
    await requestRoom({ action: "join", code: " abC234 ", actor: rival });
    expect(rpc).toHaveBeenCalledWith("private_room_api", { p_action: "join", p_code: "ABC234", p_actor: actor });
  });

  it("generates unambiguous six-character codes and retries a collision", async () => {
    const { requestRoom, rpc } = fixture();
    expect(generateRoomCode()).toMatch(ROOM_CODE);
    rpc.mockResolvedValueOnce({ data: { error: "CODE_COLLISION" }, error: null });
    rpc.mockResolvedValueOnce({ data: { room: { code: "ABC234" } }, error: null });
    await expect(requestRoom({ action: "create", code: "ABCD23" })).resolves.toMatchObject({ httpStatus: 200 });
    expect(rpc).toHaveBeenCalledTimes(2);
    for (const call of rpc.mock.calls) expect(call[1].p_code).toMatch(ROOM_CODE);
  });

  it("rejects a deck ID for the other faction before issuing a write", async () => {
    const { requestRoom, rpc } = fixture();
    await expect(requestRoom({ action: "deck", side: "SHADOW", roomId, deckId: STARTER_DECK_IDS.GUARDIAN })).resolves.toMatchObject({
      httpStatus: 409, body: { error: "INVALID_DECK" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("starts through the trusted creation routine and returns only the ID", async () => {
    const { requestRoom, rpc, store } = fixture();
    rpc.mockImplementation(async (name, args) => {
      if (name === "private_room_api") return {
        data: { room: { id: roomId, revision: 6, hostId: actor, players: [
          { userId: actor, faction: "SHADOW" }, { userId: rival, faction: "GUARDIAN" },
        ] }, hostDeck: STARTER_DECK_IDS.SHADOW, guestDeck: STARTER_DECK_IDS.GUARDIAN }, error: null,
      };
      expect(name).toBe("start_private_room");
      expect(args).toMatchObject({ p_room_id: roomId, p_revision: 6, p_actor: actor, p_guardian_id: rival, p_shadow_id: actor });
      const result = await store.createMatch({
        matchId: roomId, matchType: "PRIVATE", rulesVersion: args.p_rules_version,
        contentVersion: args.p_content_version, state: args.p_state, events: args.p_events,
        planningDeadline: new Date(Date.now() + 60_000).toISOString(), nowIso: new Date().toISOString(),
        seats: [
          { playerId: rival, faction: "GUARDIAN", deckSnapshot: args.p_guardian_deck },
          { playerId: actor, faction: "SHADOW", deckSnapshot: args.p_shadow_deck },
        ],
      });
      return { data: result, error: null };
    });
    await expect(requestRoom({ action: "start", roomId, seed: 0, guardian: actor })).resolves.toEqual({
      httpStatus: 200, body: { ok: true, matchId: roomId },
    });
  });
});

describe("online authoritative combat playback", () => {
  it("preserves canonical engine results and sends only the viewer's frames", () => {
    const { state } = initializeAuthoritativeMatch({
      guardianDeck: V3_STARTER_DECKS.GUARDIAN, shadowDeck: V3_STARTER_DECKS.SHADOW, seed: 424242,
    });
    const cheapPlay = (side: Side, lane: LaneIndex) => {
      const card = getPlayerView(state, side).hand.find((item) => getV3CardDefinition(item.definitionId, side)?.energy === 1);
      return card ? [{ cardInstanceId: card.instanceId, lane }] : [];
    };
    const input = { state, guardianActions: cheapPlay("GUARDIAN", 0), shadowActions: cheapPlay("SHADOW", 0) };
    const ordinary = resolveAuthoritativeTurn(input);
    const online = resolveAuthoritativeTurn({ ...input, includePlayback: true });
    expect(online.state).toEqual(ordinary.state);
    expect(online.events.filter((event) => event.type !== "ONLINE_PLAYBACK")).toEqual(ordinary.events);
    const rows = draftsToOnlineEvents(roomId, toStoredEventDrafts(online.events), {
      startSequence: 1, stateRevision: 2, createdAt: new Date(0).toISOString(),
    });
    for (const side of ["SHADOW", "GUARDIAN"] as const) {
      const allowed = visibleEventsForSide(rows, side);
      const records = allowed.filter(({ event }) => event.type === "ONLINE_PLAYBACK");
      expect(records).toHaveLength(1);
      expect(records[0]?.visibility).toBe(side);
      const frames = records[0]?.event.data?.frames as CombatFrame[];
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.every(({ view }) => view.side === side && !("rngState" in view) && !("seed" in view))).toBe(true);
      expect(frames.flatMap((frame) => frame.events)
        .every((event) => !event.privateTo || event.privateTo === side)).toBe(true);
    }
  });
});
