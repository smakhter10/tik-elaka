import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { V3_STARTER_DECKS } from "../../src/data/combatV3";
import { handleMatchApiRequest } from "../../src/multiplayer/server/operations";
import { InMemoryMatchStore } from "../../src/multiplayer/server/memoryStore";

it("resolves a bounded local batch of 25 simultaneous six-turn matches exactly once", async () => {
  const slots = Array.from({ length: 25 }, () => ({
    matchId: randomUUID(),
    seats: (["GUARDIAN", "SHADOW"] as const).map((faction) => ({
      faction, playerId: randomUUID(), deckId: randomUUID(), token: randomUUID(),
    })),
  }));
  const players = slots.flatMap((slot) => slot.seats);
  const store = new InMemoryMatchStore({
    tokens: Object.fromEntries(players.map((seat) => [seat.token, seat.playerId])),
    profiles: players.map((seat, index) => ({
      userId: seat.playerId, displayName: `Test Echo ${index}`, username: `echo_${index}`, avatarAssetId: null,
    })),
    decks: players.map((seat) => ({
      deckId: seat.deckId, ownerId: seat.playerId, name: "Starter", faction: seat.faction,
      cardIds: [...V3_STARTER_DECKS[seat.faction]],
    })),
  });
  const serverKey = "synthetic-local-service";
  const invoke = async (operation: string, request: object, accessToken: string) => {
    const response = await handleMatchApiRequest(store, { operation, request, accessToken }, {
      matchCreationKey: serverKey, now: () => Date.UTC(2026, 0, 1), generateSeed: () => 2727,
    });
    expect(response.httpStatus).toBe(200);
  };
  await Promise.all(slots.map(({ matchId, seats: [guardian, shadow] }) =>
    invoke("create-match", { matchId, guardian, shadow }, serverKey)));
  for (let turn = 1; turn <= 6; turn++) {
    await Promise.all(slots.map(async ({ matchId, seats }) => {
      const open = (await store.loadMatch(matchId))!;
      expect(open.match.currentTurn).toBe(turn);
      await Promise.all(seats.map(({ token }) => invoke("submit-turn", {
        matchId, turnNumber: turn, expectedRevision: open.match.stateRevision, commandId: randomUUID(), actions: [],
      }, token)));
      const presented = (await store.loadMatch(matchId))!;
      expect(presented.match.status).toBe("PRESENTATION");
      expect(presented.match.stateRevision).toBe(open.match.stateRevision + 1);
      await Promise.all(seats.map(({ token }) => invoke("presentation-ack", {
        matchId, revision: presented.match.stateRevision, commandId: randomUUID(),
      }, token)));
    }));
  }
  for (const { matchId } of slots) expect((await store.loadMatch(matchId))?.match.status).toBe("COMPLETED");
});
