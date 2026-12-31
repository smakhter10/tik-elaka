import { describe, expect, it, vi } from "vitest";
import { V3_STARTER_DECKS } from "../../src/data/combatV3";
import { createCommandId } from "../../src/multiplayer/helpers";
import { STARTER_DECK_IDS } from "../../src/multiplayer/rooms";
import { InMemoryMatchStore } from "../../src/multiplayer/server/memoryStore";
import { handleCreateMatch, handleMatchApiRequest } from "../../src/multiplayer/server/operations";
import { handleQueueRequest } from "../../src/multiplayer/server/queue";
import type { SupabaseLikeClient } from "../../src/multiplayer/server/supabaseStore";

const human = "11111111-1111-4111-8111-111111111111";
const opponent = "14952d8e-8ccd-4fbd-b63f-000000000001";
const matchId = "22222222-2222-4222-8222-222222222222";
const now = Date.parse("2026-12-30T10:00:12.000Z");

describe("Quick Match fallback", () => {
  it("only requests an opponent after the wait threshold and never in place of a proposed player pairing", async () => {
    const store = new InMemoryMatchStore({ tokens: { player: human } });
    const entry = { queuedAt: new Date(now - 12_000).toISOString(),
      expiresAt: new Date(now + 78_000).toISOString(), serverTime: new Date(now - 1).toISOString() };
    let pair: unknown = null;
    const rpc = vi.fn(async (fn: string) => ({ data: fn === "random_casual_queue" ? { entry, pair } : null, error: null }));
    const client: SupabaseLikeClient = { rpc, from: vi.fn(), auth: { getUser: vi.fn() } };
    const status = () => handleQueueRequest(client, store, { operation: "casual-queue", accessToken: "player", request: { action: "status" } }, "server");
    expect(await status()).toMatchObject({ body: { ok: true, entry } });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["random_casual_queue"]);
    rpc.mockClear();
    entry.serverTime = new Date(now).toISOString();
    await status();
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["random_casual_queue", "random_casual_fallback"]);
    rpc.mockClear();
    pair = { matchId, shadowTicket: createCommandId(), guardian: { playerId: human, deckId: STARTER_DECK_IDS.GUARDIAN },
      shadow: { playerId: createCommandId(), deckId: STARTER_DECK_IDS.SHADOW } };
    await status();
    expect(rpc.mock.calls.map(([name]) => name)).not.toContain("random_casual_fallback");
  });

  it("sends both faction decks to the queue and commits the fallback's assigned Shadow seat", async () => {
    const guardian = { playerId: opponent, deckId: STARTER_DECK_IDS.GUARDIAN };
    const shadow = { playerId: human, deckId: STARTER_DECK_IDS.SHADOW };
    const store = new InMemoryMatchStore({ tokens: { player: human }, profiles: [
      { userId: human, username: "test_player", displayName: "Test Player", avatarAssetId: null },
      { userId: opponent, username: "NusratJahan", displayName: "Nusrat Jahan", avatarAssetId: null },
    ], decks: [
      { deckId: guardian.deckId, ownerId: opponent, faction: "GUARDIAN", name: "Starter", cardIds: [...V3_STARTER_DECKS.GUARDIAN] },
      { deckId: shadow.deckId, ownerId: human, faction: "SHADOW", name: "Starter", cardIds: [...V3_STARTER_DECKS.SHADOW] },
    ] });
    const rpc = vi.fn(async (name: string) => {
      if (name === "take_queue_admission") return { data: true, error: null };
      if (name === "random_casual_queue") return { data: { entry: {
        queuedAt: new Date(now - 12_000).toISOString(), serverTime: new Date(now).toISOString(),
      } }, error: null };
      if (name === "random_casual_fallback") return { data: { matchId, guardian, shadow }, error: null };
      if (name === "start_random_casual_match") {
        const created = await handleCreateMatch(store, { matchId, matchType: "MATCHMAKING", guardian, shadow },
          now, new Date(now).toISOString(), await store.getSettings(), { generateId: createCommandId, generateSeed: () => 42 });
        expect(created.httpStatus).toBe(200);
        return { data: { status: "CREATED" }, error: null };
      }
      throw new Error(`Unexpected RPC ${name}`);
    });
    const client: SupabaseLikeClient = { rpc, from: vi.fn(), auth: { getUser: vi.fn() } };
    expect(await handleQueueRequest(client, store, {
      operation: "casual-queue", accessToken: "player", request: { action: "join" },
    }, "server")).toMatchObject({ httpStatus: 200, body: { ok: true, matchId } });
    expect(rpc).toHaveBeenCalledWith("random_casual_queue", { p_actor: human, p_action: "join",
      p_guardian_deck: STARTER_DECK_IDS.GUARDIAN, p_guardian_revision: null,
      p_shadow_deck: STARTER_DECK_IDS.SHADOW, p_shadow_revision: null });
    expect(rpc).toHaveBeenCalledWith("start_random_casual_match", expect.objectContaining({
      p_guardian_id: opponent, p_shadow_id: human, p_shadow_ticket: null,
    }));
  });

  it("plays six authoritative turns with a single signed-in seat and acknowledges each presentation", async () => {
    const store = new InMemoryMatchStore({
      tokens: { player: human },
      profiles: [
        { userId: human, username: "test_player", displayName: "Test Player", avatarAssetId: null },
        { userId: opponent, username: "NusratJahan", displayName: "Nusrat Jahan", avatarAssetId: null },
      ],
      decks: [
        { deckId: STARTER_DECK_IDS.GUARDIAN, ownerId: human, faction: "GUARDIAN", name: "Starter", cardIds: [...V3_STARTER_DECKS.GUARDIAN] },
        { deckId: STARTER_DECK_IDS.SHADOW, ownerId: opponent, faction: "SHADOW", name: "Starter", cardIds: [...V3_STARTER_DECKS.SHADOW] },
      ],
    });
    const creation = await handleCreateMatch(store, { matchId, matchType: "MATCHMAKING",
      guardian: { playerId: human, deckId: STARTER_DECK_IDS.GUARDIAN },
      shadow: { playerId: opponent, deckId: STARTER_DECK_IDS.SHADOW },
    }, now, new Date(now).toISOString(), await store.getSettings(), { generateId: createCommandId, generateSeed: () => 424242 });
    expect(creation.httpStatus).toBe(200);
    const call = (operation: string, request: object) => handleMatchApiRequest(store,
      { operation, accessToken: "player", request }, { now: () => now, generateId: createCommandId });
    for (let turnNumber = 1; turnNumber <= 6; turnNumber++) {
      const before = (await store.loadMatch(matchId))!;
      expect(before.match).toMatchObject({ status: "PLANNING", currentTurn: turnNumber });
      const submission = { matchId, turnNumber, expectedRevision: before.match.stateRevision, actions: [], commandId: createCommandId() };
      expect(await call("submit-turn", submission)).toMatchObject({ httpStatus: 200, body: { resolved: true } });
      expect(await call("submit-turn", submission)).toMatchObject({ httpStatus: 200, body: { duplicate: true } });
      const after = (await store.loadMatch(matchId))!;
      expect(after.submissions.filter((row) => row.turnNumber === turnNumber)).toHaveLength(2);
      expect(await call("presentation-ack", { matchId, revision: after.match.stateRevision, commandId: createCommandId() }))
        .toMatchObject({ httpStatus: 200, body: { status: turnNumber === 6 ? "COMPLETED" : "PLANNING" } });
    }
    const final = (await store.loadMatch(matchId))!;
    expect(final.submissions.some((row) => row.playerId === opponent && row.actions.length > 0)).toBe(true);
    expect(final.match).toMatchObject({ status: "COMPLETED", resultReason: "LANES" });
    expect(await call("match-sync", { matchId })).toMatchObject({ httpStatus: 200,
      body: { state: { opponent: { username: "NusratJahan" } } } });
  });
});
