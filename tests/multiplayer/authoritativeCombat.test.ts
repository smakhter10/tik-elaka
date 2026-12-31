import { describe, expect, it, vi } from "vitest";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { applyCommand, resolveNext } from "../../src/engine/gameEngine";
import { createMatch, getPlayerView } from "../../src/engine/gameState";
import type { GameEvent, MatchState, PlannedPlay, Side } from "../../src/engine/types";
import {
  createCommandId,
  type MatchApiOperation,
  type MatchEventsResponse,
  type MatchSyncResponse,
  type OnlineErrorCode,
  type OnlineErrorResponse,
  type OnlineGameplayEvent,
  type PlayerVisibleMatchState,
  type PresentationAckResponse,
  type ResolveTurnResponse,
  type SubmitTurnResponse,
  type ConcedeMatchResponse,
  type CreateMatchResponse,
} from "../../src/multiplayer";
import {
  concedeAuthoritativeMatch,
  draftsToOnlineEvents,
  generateServerSeed,
  initializeAuthoritativeMatch,
  resolveAuthoritativeTurn,
  toStoredEventDrafts,
} from "../../src/multiplayer/server/combat";
import { InMemoryMatchStore } from "../../src/multiplayer/server/memoryStore";
import {
  handleMatchApiRequest,
  type MatchApiHandlerOptions,
  type MatchApiHandlerResult,
} from "../../src/multiplayer/server/operations";
import type { MatchStore } from "../../src/multiplayer/server/store";

const NOW = Date.parse("2026-12-29T10:00:00.000Z");
const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const GUARDIAN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SHADOW_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STRANGER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GUARDIAN_DECK_ID = "d1111111-1111-4111-8111-111111111111";
const SHADOW_DECK_ID = "d2222222-2222-4222-8222-222222222222";
const WRONG_DECK_ID = "d3333333-3333-4333-8333-333333333333";
const SHORT_DECK_ID = "d4444444-4444-4444-8444-444444444444";
const SHADOW_ALT_DECK_ID = "d5555555-5555-4555-8555-555555555555";
const GUARDIAN_TOKEN = "token-guardian";
const MATCH_CREATION_KEY = "test-only-match-creation-key";
const SHADOW_TOKEN = "token-shadow";
const STRANGER_TOKEN = "token-stranger";
const SERVER_SEED = 424242;

type Caller = (
  operation: MatchApiOperation | string,
  request: unknown,
  token?: string | null,
) => Promise<MatchApiHandlerResult>;

interface TestEnv {
  store: InMemoryMatchStore;
  call: Caller;
  clock: { now: number };
  handlerOptions: MatchApiHandlerOptions;
}

function makeEnv(options: { seed?: number; clock?: { now: number }; leaseSeconds?: number } = {}): TestEnv {
  const store = new InMemoryMatchStore({
    tokens: {
      [GUARDIAN_TOKEN]: GUARDIAN_ID,
      [SHADOW_TOKEN]: SHADOW_ID,
      [STRANGER_TOKEN]: STRANGER_ID,
    },
    profiles: [
      { userId: GUARDIAN_ID, username: "guardian_1", displayName: "Guardian One", avatarAssetId: "TE-001" },
      { userId: SHADOW_ID, username: "shadow_1", displayName: "Shadow One", avatarAssetId: null },
      { userId: STRANGER_ID, username: "stranger_1", displayName: "Stranger One", avatarAssetId: null },
    ],
    decks: [
      {
        deckId: GUARDIAN_DECK_ID,
        ownerId: GUARDIAN_ID,
        name: "Guardian Starter",
        faction: "GUARDIAN",
        cardIds: [...V3_STARTER_DECKS.GUARDIAN],
      },
      {
        deckId: SHADOW_DECK_ID,
        ownerId: SHADOW_ID,
        name: "Shadow Starter",
        faction: "SHADOW",
        cardIds: [...V3_STARTER_DECKS.SHADOW],
      },
      {
        deckId: WRONG_DECK_ID,
        ownerId: GUARDIAN_ID,
        name: "Wrong Faction",
        faction: "SHADOW",
        cardIds: [...V3_STARTER_DECKS.SHADOW],
      },
      {
        deckId: SHORT_DECK_ID,
        ownerId: GUARDIAN_ID,
        name: "Short",
        faction: "GUARDIAN",
        cardIds: V3_STARTER_DECKS.GUARDIAN.slice(1),
      },
      {
        deckId: SHADOW_ALT_DECK_ID,
        ownerId: SHADOW_ID,
        name: "Shadow Starter Alt",
        faction: "SHADOW",
        cardIds: [...V3_STARTER_DECKS.SHADOW],
      },
    ],
  });
  const clock = options.clock ?? { now: NOW };
  let idCounter = 0x100;
  const generateId = () => {
    idCounter += 1;
    return `99999999-9999-4999-8999-${idCounter.toString(16).padStart(12, "0")}`;
  };
  const handlerOptions: MatchApiHandlerOptions = {
    matchCreationKey: MATCH_CREATION_KEY,
    now: () => clock.now,
    generateId,
    generateSeed: () => options.seed ?? SERVER_SEED,
    leaseSeconds: options.leaseSeconds ?? 30,
  };
  const call: Caller = (operation, request, token = operation === "create-match" ? MATCH_CREATION_KEY : GUARDIAN_TOKEN) =>
    handleMatchApiRequest(
      store,
      { operation, request, accessToken: token },
      handlerOptions,
    );
  return { store, call, clock, handlerOptions };
}

function createRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    matchId: MATCH_ID,
    guardian: { playerId: GUARDIAN_ID, deckId: GUARDIAN_DECK_ID },
    shadow: { playerId: SHADOW_ID, deckId: SHADOW_DECK_ID },
    matchType: "PRIVATE",
    ...overrides,
  };
}

function okBody<T>(result: MatchApiHandlerResult): Extract<T, { ok: true }> {
  expect(result.httpStatus).toBe(200);
  const body = result.body as T & { ok: boolean };
  expect(body.ok).toBe(true);
  return body as Extract<T, { ok: true }>;
}

function expectError(
  result: MatchApiHandlerResult,
  code: OnlineErrorCode,
  httpStatus?: number,
): OnlineErrorResponse {
  const body = result.body as OnlineErrorResponse;
  expect(body.ok).toBe(false);
  expect(body.error).toBe(code);
  if (httpStatus !== undefined) expect(result.httpStatus).toBe(httpStatus);
  // Errors must never leak authoritative state, RNG or deck snapshots.
  const serialized = JSON.stringify(result.body);
  expect(serialized).not.toMatch(/rngState|rng_state|deckSnapshot|deck_snapshot|cardIds|"seed"/);
  return body;
}

async function createMatchOnServer(
  env: TestEnv,
  request = createRequest(),
): Promise<Extract<CreateMatchResponse, { ok: true }>> {
  return okBody<CreateMatchResponse>(await env.call("create-match", request));
}

async function syncState(
  env: TestEnv,
  token: string,
  request: Record<string, unknown> = { matchId: MATCH_ID },
): Promise<Extract<MatchSyncResponse, { ok: true }>> {
  return okBody<MatchSyncResponse>(await env.call("match-sync", request, token));
}

async function fetchAllEvents(env: TestEnv, token: string): Promise<OnlineGameplayEvent[]> {
  const all: OnlineGameplayEvent[] = [];
  let after = 0;
  for (let page = 0; page < 20; page++) {
    const body = okBody<MatchEventsResponse>(
      await env.call("match-events", { matchId: MATCH_ID, afterSequence: after, limit: 500 }, token),
    );
    all.push(...body.events);
    if (!body.hasMore) break;
    const last = all[all.length - 1];
    if (!last || last.sequence <= after) break;
    after = last.sequence;
  }
  return all;
}

/** Picks a deterministic legal plan using only the player's own visible state. */
function planFromView(state: PlayerVisibleMatchState, side: Side): PlannedPlay[] {
  const view = state.view;
  let energy = view.energy[side];
  const laneUsed: Record<0 | 1 | 2, number> = {
    0: view.lanes[0].units[side].filter(Boolean).length,
    1: view.lanes[1].units[side].filter(Boolean).length,
    2: view.lanes[2].units[side].filter(Boolean).length,
  };
  const plays: PlannedPlay[] = [];
  for (const card of view.hand) {
    if (plays.length >= 2) break;
    const def = getV3CardDefinition(card.definitionId, side);
    if (!def || def.energy > energy) continue;
    const lane = ([0, 1, 2] as const).find((candidate) => laneUsed[candidate] < 4);
    if (lane === undefined) continue;
    plays.push({ cardInstanceId: card.instanceId, lane });
    energy -= def.energy;
    laneUsed[lane] += 1;
  }
  return plays;
}

function offlineStart(seed: number): { state: MatchState; events: GameEvent[] } {
  const created = createMatch(
    {
      rules: "V3",
      guardianDeck: [...V3_STARTER_DECKS.GUARDIAN],
      shadowDeck: [...V3_STARTER_DECKS.SHADOW],
    },
    seed,
  );
  const started = applyCommand(created, { type: "START_MATCH" });
  if (started.error) throw new Error(started.error);
  return { state: started.state, events: started.events };
}

function offlineResolveTurn(
  state: MatchState,
  guardianActions: readonly PlannedPlay[],
  shadowActions: readonly PlannedPlay[],
): { state: MatchState; events: GameEvent[] } {
  let current = state;
  const events: GameEvent[] = [];
  const actionsBySide: Record<Side, readonly PlannedPlay[]> = {
    GUARDIAN: guardianActions,
    SHADOW: shadowActions,
  };
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    for (const play of actionsBySide[side]) {
      const queued = applyCommand(current, {
        type: "QUEUE_PLAY",
        side,
        cardInstanceId: play.cardInstanceId,
        lane: play.lane,
      });
      if (queued.error) throw new Error(`offline queue failed: ${queued.error}`);
      current = queued.state;
      events.push(...queued.events);
    }
  }
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    const locked = applyCommand(current, { type: "LOCK_PLAN", side });
    if (locked.error) throw new Error(`offline lock failed: ${locked.error}`);
    current = locked.state;
    events.push(...locked.events);
  }
  let guard = 0;
  while (current.phase === "RESOLVE") {
    if (guard++ > 5000) throw new Error("offline resolution did not terminate");
    const step = resolveNext(current);
    current = step.state;
    events.push(...step.events);
  }
  return { state: current, events };
}

function expectedVisibleEvents(
  allEvents: readonly GameEvent[],
  side: Side,
): Array<{ sequence: number; event: GameEvent; visibility: string }> {
  return allEvents
    .map((event, index) => ({ sequence: index + 1, event, visibility: eventVisibility(event) }))
    .filter((row) => row.visibility === "PUBLIC" || row.visibility === side);
}

function eventVisibility(event: Pick<GameEvent, "privateTo">): string {
  return event.privateTo ?? "PUBLIC";
}

describe("authoritative match initialization", () => {
  it("authenticates every protected operation and rejects unknown operations", async () => {
    const env = makeEnv();
    expectError(await env.call("match-sync", { matchId: MATCH_ID }, null), "UNAUTHENTICATED", 401);
    expectError(await env.call("match-sync", { matchId: MATCH_ID }, "bad-token"), "UNAUTHENTICATED", 401);
    expectError(await env.call("create-match", createRequest(), null), "UNAUTHENTICATED", 401);
    expectError(await env.call("submit-turn", { matchId: MATCH_ID }, null), "UNAUTHENTICATED", 401);
    expectError(await env.call("resolve-turn", { matchId: MATCH_ID, turnNumber: 1 }, null), "UNAUTHENTICATED", 401);
    expectError(await env.call("presentation-ack", { matchId: MATCH_ID }, null), "UNAUTHENTICATED", 401);
    expectError(await env.call("concede", { matchId: MATCH_ID }, null), "UNAUTHENTICATED", 401);
    expectError(await env.call("not-an-operation", {}, GUARDIAN_TOKEN), "INVALID_REQUEST", 400);
    expectError(await env.call("match-sync", "not-an-object", GUARDIAN_TOKEN), "INVALID_REQUEST", 400);
  });

  it("honors the online kill switch", async () => {
    const env = makeEnv();
    env.store.setSettings({ onlineEnabled: false });
    expectError(await env.call("create-match", createRequest()), "ONLINE_DISABLED", 503);
  });

  it("accepts match creation only with a configured server credential", async () => {
    const env = makeEnv();
    for (const token of [GUARDIAN_TOKEN, SHADOW_TOKEN, STRANGER_TOKEN]) {
      expectError(await env.call("create-match", createRequest(), token), "FORBIDDEN", 403);
    }
    expectError(await handleMatchApiRequest(env.store, {
      operation: "create-match",
      request: createRequest(),
      accessToken: MATCH_CREATION_KEY,
    }), "FORBIDDEN", 403);
    expect(await env.store.loadMatch(MATCH_ID)).toBeNull();
    await createMatchOnServer(env);
    expectError(await env.call("match-sync", { matchId: MATCH_ID }, MATCH_CREATION_KEY), "FORBIDDEN", 403);
    expect((await syncState(env, SHADOW_TOKEN)).state.match.matchId).toBe(MATCH_ID);
  });

  it("validates distinct users, deck ownership, faction and deck rules", async () => {
    const env = makeEnv();
    expectError(
      await env.call(
        "create-match",
        createRequest({ shadow: { playerId: GUARDIAN_ID, deckId: SHADOW_DECK_ID } }),
      ),
      "INVALID_REQUEST",
      400,
    );
    expectError(
      await env.call(
        "create-match",
        createRequest({ shadow: { playerId: GUARDIAN_ID, deckId: GUARDIAN_DECK_ID } }),
      ),
      "INVALID_REQUEST",
      400,
    );
    // Guardian cannot use a deck owned by Shadow (ownership is checked per seat).
    expectError(
      await env.call(
        "create-match",
        createRequest({ shadow: { playerId: SHADOW_ID, deckId: GUARDIAN_DECK_ID } }),
      ),
      "INVALID_REQUEST",
      400,
    );
    // Faction of deck must match the seat.
    expectError(
      await env.call(
        "create-match",
        createRequest({ guardian: { playerId: GUARDIAN_ID, deckId: WRONG_DECK_ID } }),
      ),
      "INVALID_REQUEST",
      400,
    );
    // Deck must pass Combat V3.1 validation.
    expectError(
      await env.call(
        "create-match",
        createRequest({ guardian: { playerId: GUARDIAN_ID, deckId: SHORT_DECK_ID } }),
      ),
      "INVALID_REQUEST",
      400,
    );
    // Unsupported version is rejected before any state is created.
    expectError(
      await env.call("create-match", createRequest({ rulesVersion: "3.0" })),
      "VERSION_MISMATCH",
      409,
    );
    expect(await env.call("match-sync", { matchId: MATCH_ID })).toMatchObject({
      httpStatus: 404,
      body: { ok: false, error: "MATCH_NOT_FOUND" },
    });
  });

  it("initializes with a server seed, ignores client seed/deck order and returns a redacted projection", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    const created = await createMatchOnServer(
      env,
      createRequest({
        // Neither field is accepted by the server contract.
        seed: 1,
        deckOrder: ["TE-002"],
        state: { hacked: true },
      }),
    );
    expect(created.duplicate).toBe(false);
    expect(created.matchId).toBe(MATCH_ID);

    const reference = offlineStart(SERVER_SEED);
    const guardianView = getPlayerView(reference.state, "GUARDIAN");

    expect(created.state.match).toMatchObject({
      matchId: MATCH_ID,
      status: "PLANNING",
      currentTurn: 1,
      stateRevision: 1,
      matchType: "PRIVATE",
      rulesVersion: "3.1",
      contentVersion: "1.0.0",
      winnerSide: null,
      resultReason: null,
    });
    expect(created.state.match.planningDeadline).toBe("2026-12-29T10:00:45.000Z");
    expect(created.state.view).toEqual(guardianView);
    expect(created.state.planning).toMatchObject({
      turnNumber: 1,
      submitted: false,
      opponentSubmitted: false,
    });
    expect(created.state.opponent).toMatchObject({
      userId: SHADOW_ID,
      username: "shadow_1",
      faction: "SHADOW",
    });

    const serialized = JSON.stringify(created);
    expect(serialized).not.toContain("rngState");
    expect(serialized).not.toContain("\"seed\"");
    expect(serialized).not.toContain("\"deck\"");
    expect(serialized).not.toContain("deckSnapshot");
    expect(serialized).not.toContain("cardIds");
    expect(serialized).not.toContain("email");
    for (const hiddenCard of reference.state.players.SHADOW.hand) {
      expect(serialized).not.toContain(hiddenCard.instanceId);
    }
    for (const lane of reference.state.lanes) {
      if (!lane.location.revealed) {
        expect(serialized).not.toContain(lane.location.definitionId);
      }
    }

    // Shadow receives its own hand and only public details about Guardian.
    const shadowSync = await syncState(env, SHADOW_TOKEN);
    expect(shadowSync.state.view).toEqual(getPlayerView(reference.state, "SHADOW"));
    expect(shadowSync.state.view.hand.map((card) => card.instanceId)).toEqual(
      reference.state.players.SHADOW.hand.map((card) => card.instanceId),
    );
    expect(JSON.stringify(shadowSync.state)).not.toContain('"seed"');
    expect(shadowSync.state.view.handCount.GUARDIAN).toBe(4);
    expect(shadowSync.state.opponent).toMatchObject({ userId: GUARDIAN_ID, faction: "GUARDIAN" });
  });

  it("prevents duplicate initialization and rejects match id reuse with different seats or decks", async () => {
    const env = makeEnv();
    const first = await createMatchOnServer(env);
    expect(first.duplicate).toBe(false);
    const second = await createMatchOnServer(env);
    expect(second.duplicate).toBe(true);
    expect(second.state.match.stateRevision).toBe(1);
    expect(second.state.view).toEqual(first.state.view);

    expectError(
      await env.call(
        "create-match",
        createRequest({ shadow: { playerId: SHADOW_ID, deckId: SHADOW_ALT_DECK_ID } }),
      ),
      "COMMAND_ID_CONFLICT",
      409,
    );
    // Player sessions cannot use create-match to probe match ids.
    expectError(
      await env.call("create-match", createRequest(), STRANGER_TOKEN),
      "FORBIDDEN",
      403,
    );
  });

  it("initializes a match when the server omits matchId", async () => {
    const env = makeEnv();
    const request = createRequest();
    delete request.matchId;
    const created = await createMatchOnServer(env, request);
    expect(created.matchId).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.matchId).not.toBe(MATCH_ID);
  });
});

describe("authoritative six-turn integration and engine parity", () => {
  it("runs a full six-turn match online identically to an offline replay with real combat and events", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    const created = await createMatchOnServer(env);
    const offlineInitial = offlineStart(SERVER_SEED);
    const offlineAllEvents: GameEvent[] = [...offlineInitial.events];
    let offlineState = offlineInitial.state;
    let expectedRevision = 1;

    expect(created.state.match.stateRevision).toBe(expectedRevision);
    const initialGuardianEvents = await fetchAllEvents(env, GUARDIAN_TOKEN);
    const initialShadowEvents = await fetchAllEvents(env, SHADOW_TOKEN);
    expect(initialGuardianEvents.map((row) => ({ sequence: row.sequence, event: row.event }))).toEqual(
      expectedVisibleEvents(offlineAllEvents, "GUARDIAN").map((row) => ({
        sequence: row.sequence,
        event: row.event,
      })),
    );
    expect(initialShadowEvents.map((row) => ({ sequence: row.sequence, event: row.event }))).toEqual(
      expectedVisibleEvents(offlineAllEvents, "SHADOW").map((row) => ({
        sequence: row.sequence,
        event: row.event,
      })),
    );
    expect(initialGuardianEvents.every((row) => row.stateRevision === 1)).toBe(true);

    const guardianCommandIds: string[] = [];
    const submittedActions: PlannedPlay[][] = [];

    for (let turn = 1; turn <= 6; turn++) {
      const guardianSync = await syncState(env, GUARDIAN_TOKEN);
      const shadowSync = await syncState(env, SHADOW_TOKEN);
      expect(guardianSync.state.match).toMatchObject({
        status: "PLANNING",
        currentTurn: turn,
        stateRevision: expectedRevision,
      });
      expect(guardianSync.state.view).toEqual(getPlayerView(offlineState, "GUARDIAN"));
      expect(shadowSync.state.view).toEqual(getPlayerView(offlineState, "SHADOW"));
      expect(guardianSync.state.planning).toMatchObject({
        turnNumber: turn,
        submitted: false,
        opponentSubmitted: false,
      });

      const guardianPlan = planFromView(guardianSync.state, "GUARDIAN");
      const shadowPlan = planFromView(shadowSync.state, "SHADOW");
      const guardianCommand = createCommandId();
      guardianCommandIds.push(guardianCommand);
      submittedActions.push(guardianPlan);

      // Guardian locks first.
      const guardianLock = okBody<SubmitTurnResponse>(
        await env.call(
          "submit-turn",
          {
            matchId: MATCH_ID,
            turnNumber: turn,
            expectedRevision: expectedRevision,
            actions: guardianPlan,
            commandId: guardianCommand,
            // Spoofed identity fields must be ignored; the seat comes from the JWT.
            playerId: SHADOW_ID,
            side: "SHADOW",
            energy: 99,
          },
          GUARDIAN_TOKEN,
        ),
      );
      expect(guardianLock).toMatchObject({
        ok: true,
        status: "LOCKED",
        duplicate: false,
        resolved: false,
        stateRevision: expectedRevision,
        turnNumber: turn,
      });
      expect(guardianLock.submission).toMatchObject({
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        turnNumber: turn,
        locked: true,
        commandId: guardianCommand,
        actions: guardianPlan,
      });
      expect(await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: turn,
          expectedRevision: expectedRevision,
          actions: guardianPlan,
          commandId: guardianCommand,
          playerId: SHADOW_ID,
        },
        STRANGER_TOKEN,
      )).toMatchObject({ httpStatus: 403, body: { error: "NOT_A_PARTICIPANT" } });

      // Idempotent retry of the same lock returns the same submission without resolving.
      const guardianRetry = okBody<SubmitTurnResponse>(
        await env.call(
          "submit-turn",
          {
            matchId: MATCH_ID,
            turnNumber: turn,
            expectedRevision: expectedRevision,
            actions: guardianPlan,
            commandId: guardianCommand,
          },
          GUARDIAN_TOKEN,
        ),
      );
      expect(guardianRetry).toMatchObject({
        ok: true,
        duplicate: true,
        resolved: false,
        stateRevision: expectedRevision,
        turnNumber: turn,
      });
      expect(guardianRetry.submission.actions).toEqual(guardianPlan);

      // Guardian sees its own locked plan; Shadow only learns that Guardian locked.
      const guardianAfterLock = await syncState(env, GUARDIAN_TOKEN);
      expect(guardianAfterLock.state.planning).toMatchObject({
        submitted: true,
        opponentSubmitted: false,
      });
      expect(guardianAfterLock.state.view.ownQueue).toEqual(guardianPlan);
      const shadowAfterGuardianLock = await syncState(env, SHADOW_TOKEN);
      expect(shadowAfterGuardianLock.state.planning).toMatchObject({
        submitted: false,
        opponentSubmitted: true,
      });
      expect(shadowAfterGuardianLock.state.view.ownQueue).toEqual([]);
      const shadowSerialized = JSON.stringify(shadowAfterGuardianLock.state);
      for (const play of guardianPlan) {
        expect(shadowSerialized).not.toContain(`"${play.cardInstanceId}"`);
      }
      // No resolution happened before both locked.
      expect(shadowAfterGuardianLock.state.match.status).toBe("PLANNING");
      expect(shadowAfterGuardianLock.state.match.stateRevision).toBe(expectedRevision);

      // Shadow locks; the second lock triggers exactly one resolution.
      const shadowCommand = createCommandId();
      const shadowLock = okBody<SubmitTurnResponse>(
        await env.call(
          "submit-turn",
          {
            matchId: MATCH_ID,
            turnNumber: turn,
            expectedRevision: expectedRevision,
            actions: shadowPlan,
            commandId: shadowCommand,
          },
          SHADOW_TOKEN,
        ),
      );
      expect(shadowLock).toMatchObject({
        ok: true,
        duplicate: false,
        resolved: true,
        turnNumber: turn,
      });
      const resolvedRevision = expectedRevision + 1;
      expect(shadowLock.stateRevision).toBe(resolvedRevision);

      // Repeating a locked submission after resolution is idempotent and never re-resolves.
      const shadowRetry = okBody<SubmitTurnResponse>(
        await env.call(
          "submit-turn",
          {
            matchId: MATCH_ID,
            turnNumber: turn,
            expectedRevision: expectedRevision,
            actions: shadowPlan,
            commandId: shadowCommand,
          },
          SHADOW_TOKEN,
        ),
      );
      expect(shadowRetry).toMatchObject({
        ok: true,
        duplicate: true,
        resolved: true,
        stateRevision: resolvedRevision,
      });
      // resolve-turn is also idempotent for an already-resolved revision.
      const resolveRetry = okBody<ResolveTurnResponse>(
        await env.call(
          "resolve-turn",
          { matchId: MATCH_ID, turnNumber: turn, expectedRevision: expectedRevision },
          GUARDIAN_TOKEN,
        ),
      );
      expect(resolveRetry).toMatchObject({
        ok: true,
        resolved: false,
        status: "PRESENTATION",
        stateRevision: resolvedRevision,
        resolution: null,
      });

      // Offline replay uses the same seed, plans and fixed command order.
      const offlineTurn = offlineResolveTurn(offlineState, guardianPlan, shadowPlan);
      offlineState = offlineTurn.state;
      offlineAllEvents.push(...offlineTurn.events);

      // Server state matches the offline engine state through each player's redacted view.
      const presentationGuardian = await syncState(env, GUARDIAN_TOKEN);
      const presentationShadow = await syncState(env, SHADOW_TOKEN);
      expect(presentationGuardian.state.match).toMatchObject({
        status: "PRESENTATION",
        currentTurn: turn,
        stateRevision: resolvedRevision,
        presentationDeadline: "2026-12-29T10:00:10.000Z",
      });
      expect(presentationGuardian.state.view).toEqual(getPlayerView(offlineState, "GUARDIAN"));
      expect(presentationShadow.state.view).toEqual(getPlayerView(offlineState, "SHADOW"));
      expect(presentationGuardian.state.presentation).toMatchObject({
        revision: resolvedRevision,
        turnNumber: turn,
        acknowledged: false,
      });
      expect(presentationGuardian.state.latestEventSequence).toBe(offlineAllEvents.length);
      expect(presentationGuardian.state.presentation?.fromSequence).toBeLessThanOrEqual(
        presentationGuardian.state.presentation?.toSequence ?? 0,
      );
      expect(presentationGuardian.state.view.locked.GUARDIAN).toBe(
        presentationGuardian.state.planning.submitted || offlineState.players.GUARDIAN.locked,
      );

      // Stored events match offline ordering, engine payloads and per-side visibility.
      const guardianEvents = await fetchAllEvents(env, GUARDIAN_TOKEN);
      const shadowEvents = await fetchAllEvents(env, SHADOW_TOKEN);
      const expectedGuardian = expectedVisibleEvents(offlineAllEvents, "GUARDIAN");
      const expectedShadow = expectedVisibleEvents(offlineAllEvents, "SHADOW");
      expect(guardianEvents.map((row) => ({ sequence: row.sequence, event: row.event }))).toEqual(
        expectedGuardian.map((row) => ({ sequence: row.sequence, event: row.event })),
      );
      expect(shadowEvents.map((row) => ({ sequence: row.sequence, event: row.event }))).toEqual(
        expectedShadow.map((row) => ({ sequence: row.sequence, event: row.event })),
      );
      expect(guardianEvents.every((row) => row.visibility === "PUBLIC" || row.visibility === "GUARDIAN")).toBe(true);
      expect(shadowEvents.every((row) => row.visibility === "PUBLIC" || row.visibility === "SHADOW")).toBe(true);
      expect(guardianEvents.filter((row) => row.sequence > 0 && row.stateRevision === resolvedRevision).length)
        .toBeGreaterThan(0);
      // Sequences and event ids are strictly increasing.
      for (const list of [guardianEvents, shadowEvents]) {
        for (let i = 1; i < list.length; i++) {
          expect(list[i]!.sequence).toBeGreaterThan(list[i - 1]!.sequence);
          expect(list[i]!.event.id).toBeGreaterThan(list[i - 1]!.event.id);
        }
      }

      // Presentation acknowledgement: first waits, duplicate is idempotent, second advances.
      const guardianAckId = createCommandId();
      const firstAck = okBody<PresentationAckResponse>(
        await env.call(
          "presentation-ack",
          { matchId: MATCH_ID, revision: resolvedRevision, commandId: guardianAckId },
          GUARDIAN_TOKEN,
        ),
      );
      expect(firstAck).toMatchObject({
        ok: true,
        duplicate: false,
        acknowledged: true,
        status: "PRESENTATION",
        stateRevision: resolvedRevision,
      });
      const duplicateAck = okBody<PresentationAckResponse>(
        await env.call(
          "presentation-ack",
          { matchId: MATCH_ID, revision: resolvedRevision, commandId: guardianAckId },
          GUARDIAN_TOKEN,
        ),
      );
      expect(duplicateAck).toMatchObject({ ok: true, duplicate: true, status: "PRESENTATION" });

      const shadowAck = okBody<PresentationAckResponse>(
        await env.call(
          "presentation-ack",
          { matchId: MATCH_ID, revision: resolvedRevision, commandId: createCommandId() },
          SHADOW_TOKEN,
        ),
      );
      expect(shadowAck.ok).toBe(true);
      expect(shadowAck.stateRevision).toBe(resolvedRevision + 1);
      if (turn < 6) {
        expect(shadowAck).toMatchObject({
          status: "PLANNING",
          duplicate: false,
          planningDeadline: "2026-12-29T10:00:45.000Z",
        });
        expectedRevision = resolvedRevision + 1;
      } else {
        expect(shadowAck).toMatchObject({
          status: "COMPLETED",
          duplicate: false,
          planningDeadline: null,
        });
      }
    }

    // Final persisted outcome is recorded once and matches the engine's final scores.
    const finalSync = await syncState(env, GUARDIAN_TOKEN);
    const offlineResult = offlineState.result;
    expect(offlineResult).not.toBeNull();
    expect(offlineResult?.reason).toBe("LANES");
    const expectedWinnerPlayer =
      offlineResult!.winner === "DRAW"
        ? null
        : offlineResult!.winner === "GUARDIAN"
          ? GUARDIAN_ID
          : SHADOW_ID;
    expect(finalSync.state.match).toMatchObject({
      status: "COMPLETED",
      currentTurn: 6,
      stateRevision: 13,
      winnerSide: offlineResult!.winner,
      winnerPlayerId: expectedWinnerPlayer,
      resultReason: "LANES",
      planningDeadline: null,
      presentationDeadline: null,
    });
    expect(finalSync.state.match.completedAt).toBe("2026-12-29T10:00:00.000Z");
    expect(finalSync.state.view.result).toEqual(offlineResult);
    expect(finalSync.state.presentation).toBeNull();
    expect(finalSync.state.viewer.participationStatus).toBe("COMPLETED");
    expect(finalSync.state.opponent?.participationStatus).toBe("COMPLETED");

    const finalGuardianEvents = await fetchAllEvents(env, GUARDIAN_TOKEN);
    const finalShadowEvents = await fetchAllEvents(env, SHADOW_TOKEN);
    expect(finalGuardianEvents).toHaveLength(expectedVisibleEvents(offlineAllEvents, "GUARDIAN").length);
    expect(finalShadowEvents).toHaveLength(expectedVisibleEvents(offlineAllEvents, "SHADOW").length);
    for (const list of [finalGuardianEvents, finalShadowEvents]) {
      expect(list.filter((row) => row.event.type === "MATCH_FINISHED")).toHaveLength(1);
      expect(list.filter((row) => row.event.type === "CARD_DEPLOYED").length).toBeGreaterThan(0);
      expect(
        list.filter((row) => row.event.type === "ATTACK_POOL" || row.event.type === "DAMAGE_DEALT").length,
      ).toBeGreaterThan(0);
      expect(list.filter((row) => row.event.type === "TURN_ENDED")).toHaveLength(6);
    }

    // Concession after completion is rejected and cannot overwrite the stored result.
    expectError(
      await env.call(
        "concede",
        { matchId: MATCH_ID, commandId: createCommandId(), expectedRevision: 13 },
        SHADOW_TOKEN,
      ),
      "MATCH_ALREADY_FINISHED",
      409,
    );
    const afterRejectedConcede = await syncState(env, SHADOW_TOKEN);
    expect(afterRejectedConcede.state.match.stateRevision).toBe(13);
    expect(afterRejectedConcede.state.match.winnerSide).toBe(offlineResult!.winner);

    // Broadcasts carry public signals only (no hands, decks, actions or seeds).
    const signalJson = JSON.stringify(env.store.publishedSignals);
    expect(signalJson).not.toContain("actions");
    expect(signalJson).not.toContain("cardIds");
    expect(signalJson).not.toContain("rngState");
    expect(signalJson).not.toContain('"seed"');
    for (const commandId of guardianCommandIds) {
      expect(signalJson).not.toContain(commandId);
    }
    const resolvedSignals = env.store.publishedSignals.filter(
      (entry) => entry.message.type === "TURN_RESOLVED",
    );
    expect(resolvedSignals).toHaveLength(6);
    expect(resolvedSignals.map((entry) => entry.message.type)).toEqual([
      "TURN_RESOLVED",
      "TURN_RESOLVED",
      "TURN_RESOLVED",
      "TURN_RESOLVED",
      "TURN_RESOLVED",
      "TURN_RESOLVED",
    ]);
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "MATCH_COMPLETED"),
    ).toHaveLength(1);

    // Sanity: plans submitted across the match were not all empty, so this exercised real combat.
    expect(submittedActions.some((actions) => actions.length > 0)).toBe(true);
  });
});

describe("turn submission validation and authorization", () => {
  async function submittedSetup() {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    const guardianSync = await syncState(env, GUARDIAN_TOKEN);
    const shadowSync = await syncState(env, SHADOW_TOKEN);
    return { env, guardianSync, shadowSync };
  }

  it("rejects wrong turn, stale revision, non-UUID command ids and expired deadlines without mutating state", async () => {
    const { env } = await submittedSetup();
    const base = {
      matchId: MATCH_ID,
      turnNumber: 1,
      expectedRevision: 1,
      actions: [],
      commandId: createCommandId(),
    };
    expectError(
      await env.call("submit-turn", { ...base, turnNumber: 2 }, GUARDIAN_TOKEN),
      "TURN_MISMATCH",
      409,
    );
    expectError(
      await env.call("submit-turn", { ...base, expectedRevision: 0 }, GUARDIAN_TOKEN),
      "REVISION_CONFLICT",
      409,
    );
    expectError(
      await env.call("submit-turn", { ...base, commandId: "not-a-uuid" }, GUARDIAN_TOKEN),
      "INVALID_REQUEST",
      400,
    );
    expectError(
      await env.call("submit-turn", { ...base, turnNumber: 7 }, GUARDIAN_TOKEN),
      "INVALID_REQUEST",
      400,
    );
    expectError(
      await env.call("submit-turn", { ...base, actions: "bad" }, GUARDIAN_TOKEN),
      "INVALID_REQUEST",
      400,
    );
    // State did not change after rejected requests.
    const afterErrors = await syncState(env, GUARDIAN_TOKEN);
    expect(afterErrors.state.match.stateRevision).toBe(1);
    expect(afterErrors.state.planning.submitted).toBe(false);

    // A valid submission still works with the server clock at the deadline boundary.
    env.clock.now = NOW + 45_000;
    expectError(
      await env.call("submit-turn", { ...base, commandId: createCommandId() }, GUARDIAN_TOKEN),
      "DEADLINE_EXPIRED",
      409,
    );
    const afterDeadline = await syncState(env, GUARDIAN_TOKEN);
    expect(afterDeadline.state.planning.submitted).toBe(false);
  });

  it("enforces hand ownership, energy, duplicate deployments, lane limits and strips junk fields", async () => {
    const { env, guardianSync, shadowSync } = await submittedSetup();
    const guardianView = guardianSync.state.view;
    const shadowCard = shadowSync.state.view.hand[0]!;

    // Card from the opponent's hand is rejected.
    const opponentCardError = expectError(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [{ cardInstanceId: shadowCard.instanceId, lane: 0 }],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
      "ILLEGAL_PLAN",
      422,
    );
    expect(opponentCardError.validationErrors?.length).toBeGreaterThan(0);

    // Nonexistent card id is rejected.
    expectError(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [{ cardInstanceId: "c999", lane: 0 }],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
      "ILLEGAL_PLAN",
      422,
    );

    // Duplicate deployment of one hand card is rejected.
    const anyCard = guardianView.hand[0]!;
    expectError(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [
            { cardInstanceId: anyCard.instanceId, lane: 0 },
            { cardInstanceId: anyCard.instanceId, lane: 1 },
          ],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
      "ILLEGAL_PLAN",
      422,
    );

    // Invalid lane value is rejected at shape validation.
    expectError(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [{ cardInstanceId: anyCard.instanceId, lane: 3 }],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
      "INVALID_REQUEST",
      400,
    );

    // Unaffordable card is rejected using the authoritative Energy value.
    const expensive = guardianView.hand.find(
      (card) => (getV3CardDefinition(card.definitionId, "GUARDIAN")?.energy ?? 0) > guardianView.energy.GUARDIAN,
    );
    if (expensive) {
      expectError(
        await env.call(
          "submit-turn",
          {
            matchId: MATCH_ID,
            turnNumber: 1,
            expectedRevision: 1,
            actions: [{ cardInstanceId: expensive.instanceId, lane: 0 }],
            commandId: createCommandId(),
          },
          GUARDIAN_TOKEN,
        ),
        "ILLEGAL_PLAN",
        422,
      );
    }

    // None of the rejected submissions locked anything; a legal submission succeeds.
    const affordable = guardianView.hand.find(
      (card) => (getV3CardDefinition(card.definitionId, "GUARDIAN")?.energy ?? 99) <= guardianView.energy.GUARDIAN,
    );
    const accepted = okBody<SubmitTurnResponse>(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: affordable
            ? [{ cardInstanceId: affordable.instanceId, lane: 1, extra: "dropped", side: "SHADOW" }]
            : [],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
    );
    expect(accepted.submission.actions).toEqual(
      affordable ? [{ cardInstanceId: affordable.instanceId, lane: 1 }] : [],
    );
  });

  it("rejects planning into a full lane", async () => {
    const base = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(base);
    const baseSync = await syncState(base, GUARDIAN_TOKEN);
    const guardianView = baseSync.state.view;
    const card = guardianView.hand[0]!;

    // Purely local harness: present an authoritative state where lane 1 already holds 4 Guardian units.
    const wrapped: MatchStore = {
      ...base.store,
      authenticate: (token) => base.store.authenticate(token),
      getSettings: () => base.store.getSettings(),
      getProfile: (id) => base.store.getProfile(id),
      getDeckForOwner: (deckId, ownerId) => base.store.getDeckForOwner(deckId, ownerId),
      createMatch: (input) => base.store.createMatch(input),
      loadMatch: async (matchId) => {
        const snapshot = await base.store.loadMatch(matchId);
        if (!snapshot) return snapshot;
        snapshot.state.players.GUARDIAN.energy = 10;
        const template = snapshot.state.players.GUARDIAN.hand.find(
          (handCard) => handCard.instanceId === card.instanceId,
        )!;
        for (let slot = 0; slot < 4; slot++) {
          snapshot.state.lanes[1].units.GUARDIAN[slot] = {
            instanceId: `filler-${slot}`,
            definitionId: template.definitionId,
            owner: "GUARDIAN",
            lane: 1,
            slot,
            deploymentSequence: 100 + slot,
            deploymentTurn: 1,
            origin: "HAND",
            attack: 1,
            hp: 1,
            maxHp: 1,
            flags: {},
          };
        }
        return snapshot;
      },
      lockSubmission: (input) => base.store.lockSubmission(input),
      claimResolution: (input) => base.store.claimResolution(input),
      commitResolution: (input) => base.store.commitResolution(input),
      ackPresentation: (input) => base.store.ackPresentation(input),
      completeConcession: (input) => base.store.completeConcession(input),
      fetchEvents: (input) => base.store.fetchEvents(input),
      publishSignal: (matchId, message) => base.store.publishSignal(matchId, message),
    };

    const call: Caller = (operation, request, token = GUARDIAN_TOKEN) =>
      handleMatchApiRequest(wrapped, { operation, request, accessToken: token }, base.handlerOptions);

    const fullLaneError = expectError(
      await call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [{ cardInstanceId: card.instanceId, lane: 1 }],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
      "ILLEGAL_PLAN",
      422,
    );
    expect(fullLaneError.validationErrors?.join(" ")).toMatch(/capacity exceeded/i);

    // The same card in an open lane is accepted.
    const openLane = okBody<SubmitTurnResponse>(
      await call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [{ cardInstanceId: card.instanceId, lane: 2 }],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
    );
    expect(openLane.submission.actions).toEqual([{ cardInstanceId: card.instanceId, lane: 2 }]);
  });

  it("keeps locked submissions immutable and enforces command id conflicts and idempotency", async () => {
    const { env } = await submittedSetup();
    // Turn 1 has 1 Energy; empty plans keep this test independent of starter-deck costs.
    const commandId = createCommandId();
    const actions: Array<{ cardInstanceId: string; lane: 0 | 1 | 2 }> = [];
    const request = {
      matchId: MATCH_ID,
      turnNumber: 1,
      expectedRevision: 1,
      actions,
      commandId,
    };
    const first = okBody<SubmitTurnResponse>(await env.call("submit-turn", request, GUARDIAN_TOKEN));
    expect(first.duplicate).toBe(false);

    // Same command id + same actions => idempotent duplicate.
    const duplicate = okBody<SubmitTurnResponse>(
      await env.call("submit-turn", request, GUARDIAN_TOKEN),
    );
    expect(duplicate).toMatchObject({ duplicate: true, resolved: false, stateRevision: 1 });
    expect(duplicate.submission.lockedAt).toBe(first.submission.lockedAt);

    // Same command id + different actions => conflict.
    expectError(
      await env.call(
        "submit-turn",
        { ...request, actions: [{ cardInstanceId: "c-conflict", lane: 1 }] },
        GUARDIAN_TOKEN,
      ),
      "COMMAND_ID_CONFLICT",
      409,
    );
    // New command id for an already locked turn => immutable.
    expectError(
      await env.call(
        "submit-turn",
        { ...request, commandId: createCommandId() },
        GUARDIAN_TOKEN,
      ),
      "SUBMISSION_LOCKED",
      409,
    );
    // Same command id reused by the other player => conflict.
    expectError(
      await env.call(
        "submit-turn",
        { ...request, actions: [] },
        SHADOW_TOKEN,
      ),
      "COMMAND_ID_CONFLICT",
      409,
    );
    // Same command id reused on the next turn is not possible until the turn advances;
    // stored plan remains unchanged.
    const after = await syncState(env, GUARDIAN_TOKEN);
    expect(after.state.view.ownQueue).toEqual(actions);
    expect(after.state.match.stateRevision).toBe(1);
  });

  it("blocks non-participants from every match operation", async () => {
    const { env, guardianSync } = await submittedSetup();
    const card = guardianSync.state.view.hand[0]!;
    for (const [operation, request] of [
      ["match-sync", { matchId: MATCH_ID }],
      ["match-events", { matchId: MATCH_ID }],
      [
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [{ cardInstanceId: card.instanceId, lane: 0 }],
          commandId: createCommandId(),
        },
      ],
      ["resolve-turn", { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1 }],
      ["presentation-ack", { matchId: MATCH_ID, revision: 1, commandId: createCommandId() }],
      ["concede", { matchId: MATCH_ID, expectedRevision: 1, commandId: createCommandId() }],
    ] as Array<[MatchApiOperation, Record<string, unknown>]>) {
      expectError(await env.call(operation, request, STRANGER_TOKEN), "NOT_A_PARTICIPANT", 403);
    }
    // An unauthenticated/missing token on protected operations returns 401.
    expectError(await env.call("match-sync", { matchId: MATCH_ID }, "nope"), "UNAUTHENTICATED", 401);
    // No state was mutated by strangers.
    const after = await syncState(env, GUARDIAN_TOKEN);
    expect(after.state.match).toMatchObject({ status: "PLANNING", stateRevision: 1 });
  });

  it("returns structured not-found and validation errors for malformed requests", async () => {
    const env = makeEnv();
    expectError(await env.call("match-sync", { matchId: "bad" }), "INVALID_REQUEST", 400);
    expectError(await env.call("match-events", { matchId: "bad" }), "INVALID_REQUEST", 400);
    expectError(await env.call("match-sync", { matchId: MATCH_ID }), "MATCH_NOT_FOUND", 404);
    expectError(
      await env.call("resolve-turn", { matchId: MATCH_ID, turnNumber: 0 }, GUARDIAN_TOKEN),
      "INVALID_REQUEST",
      400,
    );
    expectError(
      await env.call(
        "presentation-ack",
        { matchId: MATCH_ID, revision: 1, commandId: "bad" },
        GUARDIAN_TOKEN,
      ),
      "INVALID_REQUEST",
      400,
    );
    expectError(
      await env.call(
        "concede",
        { matchId: MATCH_ID, commandId: "bad" },
        GUARDIAN_TOKEN,
      ),
      "INVALID_REQUEST",
      400,
    );
  });
});

describe("concurrency, recovery and idempotent resolution", () => {
  it("resolves exactly once for simultaneous turn submissions", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    const guardianView = (await syncState(env, GUARDIAN_TOKEN)).state;
    const shadowView = (await syncState(env, SHADOW_TOKEN)).state;
    const guardianPlan = planFromView(guardianView, "GUARDIAN");
    const shadowPlan = planFromView(shadowView, "SHADOW");

    const [guardianResult, shadowResult] = await Promise.all([
      env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: guardianPlan,
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
      env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: shadowPlan,
          commandId: createCommandId(),
        },
        SHADOW_TOKEN,
      ),
    ]);
    const guardianBody = okBody<SubmitTurnResponse>(guardianResult);
    const shadowBody = okBody<SubmitTurnResponse>(shadowResult);
    expect(guardianBody.resolved || shadowBody.resolved).toBe(true);
    expect([guardianBody.resolved, shadowBody.resolved].filter(Boolean)).toHaveLength(1);

    const sync = await syncState(env, GUARDIAN_TOKEN);
    expect(sync.state.match).toMatchObject({
      status: "PRESENTATION",
      stateRevision: 2,
      currentTurn: 1,
    });
    // The second lock resolves immediately and only broadcasts the committed turn.
    expect(env.store.publishedSignals.filter((entry) => entry.message.type === "TURN_LOCKED")).toHaveLength(1);
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "TURN_RESOLVED"),
    ).toHaveLength(1);
    const events = await fetchAllEvents(env, GUARDIAN_TOKEN);
    const resolutionEvents = events.filter((row) => row.stateRevision === 2);
    expect(resolutionEvents.filter((row) => row.event.type === "PLAN_LOCKED")).toHaveLength(2);
    expect(resolutionEvents.filter((row) => row.event.type === "TURN_ENDED")).toHaveLength(1);

    const fetchEvents = vi.spyOn(env.store, "fetchEvents");
    try {
      const caughtUp = await syncState(env, GUARDIAN_TOKEN, { matchId: MATCH_ID, afterSequence: sync.latestSequence });
      expect(caughtUp.events).toEqual([]);
      expect(caughtUp.state.match.status).toBe("PRESENTATION");
      expect(fetchEvents).not.toHaveBeenCalled();
    } finally {
      fetchEvents.mockRestore();
    }

    // Repeating either command after resolution never produces a second resolution.
    const retry = okBody<SubmitTurnResponse>(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: guardianPlan,
          commandId: (guardianBody.submission.commandId),
        },
        GUARDIAN_TOKEN,
      ),
    );
    expect(retry).toMatchObject({ duplicate: true, resolved: true, stateRevision: 2 });
    expect((await fetchAllEvents(env, GUARDIAN_TOKEN)).length).toBe(events.length);
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "TURN_RESOLVED"),
    ).toHaveLength(1);
  });

  it("does not resolve before both plans are locked", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    const before = okBody<ResolveTurnResponse>(
      await env.call(
        "resolve-turn",
        { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1 },
        GUARDIAN_TOKEN,
      ),
    );
    expect(before).toMatchObject({
      ok: true,
      resolved: false,
      status: "PLANNING",
      stateRevision: 1,
      resolution: null,
    });

    okBody<SubmitTurnResponse>(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
    );
    const stillWaiting = okBody<ResolveTurnResponse>(
      await env.call(
        "resolve-turn",
        { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1 },
        SHADOW_TOKEN,
      ),
    );
    expect(stillWaiting).toMatchObject({ resolved: false, status: "PLANNING", stateRevision: 1 });
    const eventsLen = (await fetchAllEvents(env, GUARDIAN_TOKEN)).length;
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "TURN_RESOLVED"),
    ).toHaveLength(0);
    expect((await syncState(env, GUARDIAN_TOKEN)).state.latestEventSequence).toBe(eventsLen);
  });

  it("recovers from an interrupted resolution via lease expiry and commits once", async () => {
    const base = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(base);
    const guardianPlan = planFromView((await syncState(base, GUARDIAN_TOKEN)).state, "GUARDIAN");
    const shadowPlan = planFromView((await syncState(base, SHADOW_TOKEN)).state, "SHADOW");

    let failCommitOnce = true;
    const flaky: MatchStore = {
      authenticate: (token) => base.store.authenticate(token),
      getSettings: () => base.store.getSettings(),
      getProfile: (id) => base.store.getProfile(id),
      getDeckForOwner: (deckId, ownerId) => base.store.getDeckForOwner(deckId, ownerId),
      createMatch: (input) => base.store.createMatch(input),
      loadMatch: (matchId) => base.store.loadMatch(matchId),
      lockSubmission: (input) => base.store.lockSubmission(input),
      claimResolution: (input) => base.store.claimResolution(input),
      commitResolution: async (input) => {
        if (failCommitOnce) {
          failCommitOnce = false;
          throw new Error("simulated worker crash before commit");
        }
        return base.store.commitResolution(input);
      },
      ackPresentation: (input) => base.store.ackPresentation(input),
      completeConcession: (input) => base.store.completeConcession(input),
      fetchEvents: (input) => base.store.fetchEvents(input),
      publishSignal: (matchId, message) => base.store.publishSignal(matchId, message),
    };
    const call: Caller = (operation, request, token = GUARDIAN_TOKEN) =>
      handleMatchApiRequest(flaky, { operation, request, accessToken: token }, base.handlerOptions);

    okBody<SubmitTurnResponse>(
      await call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: guardianPlan,
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
    );
    // Second lock claims resolution, then the simulated crash surfaces as a safe server error.
    const crashed = await call(
      "submit-turn",
      {
        matchId: MATCH_ID,
        turnNumber: 1,
        expectedRevision: 1,
        actions: shadowPlan,
        commandId: createCommandId(),
      },
      SHADOW_TOKEN,
    );
    expect(crashed.httpStatus).toBe(500);
    expectError(crashed, "SERVER_ERROR", 500);

    const stuck = await base.store.loadMatch(MATCH_ID);
    expect(stuck?.match.status).toBe("RESOLVING");
    expect(stuck?.match.stateRevision).toBe(1);
    const eventsBeforeRecovery = (await fetchAllEvents(base, GUARDIAN_TOKEN)).length;

    // While the lease is live another worker gets BUSY and does not resolve.
    const busy = okBody<ResolveTurnResponse>(
      await call(
        "resolve-turn",
        { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1 },
        GUARDIAN_TOKEN,
      ),
    );
    expect(busy).toMatchObject({ ok: true, resolved: false, status: "RESOLVING", stateRevision: 1 });
    expect((await base.store.loadMatch(MATCH_ID))?.match.stateRevision).toBe(1);

    // After the lease expires a retrying participant takes over and commits.
    base.clock.now = NOW + 31_000;
    const recovered = okBody<ResolveTurnResponse>(
      await call(
        "resolve-turn",
        { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1 },
        SHADOW_TOKEN,
      ),
    );
    expect(recovered).toMatchObject({
      ok: true,
      resolved: true,
      status: "PRESENTATION",
      stateRevision: 2,
      turnNumber: 1,
    });
    expect(recovered.resolution).not.toBeNull();
    expect(recovered.resolution?.revision).toBe(2);
    expect(recovered.state.match.status).toBe("PRESENTATION");

    // A second recovery attempt (old revision) is idempotent and commits nothing new.
    const secondAttempt = okBody<ResolveTurnResponse>(
      await call(
        "resolve-turn",
        { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1 },
        GUARDIAN_TOKEN,
      ),
    );
    expect(secondAttempt).toMatchObject({ ok: true, resolved: false, status: "PRESENTATION", stateRevision: 2 });
    const syncAfterRecovery = await syncState(base, GUARDIAN_TOKEN);
    expect(syncAfterRecovery.state.match.stateRevision).toBe(2);
    const eventsAfterRecovery = await fetchAllEvents(base, GUARDIAN_TOKEN);
    expect(eventsAfterRecovery.length).toBeGreaterThan(eventsBeforeRecovery);
    expect(eventsAfterRecovery.filter((row) => row.event.type === "TURN_ENDED")).toHaveLength(1);
    expect(
      base.store.publishedSignals.filter((entry) => entry.message.type === "TURN_RESOLVED"),
    ).toHaveLength(1);

    // Completing the presentation still reaches the next turn normally.
    const firstAck = okBody<PresentationAckResponse>(
      await call(
        "presentation-ack",
        { matchId: MATCH_ID, revision: 2, commandId: createCommandId() },
        GUARDIAN_TOKEN,
      ),
    );
    expect(firstAck.status).toBe("PRESENTATION");
    const secondAck = okBody<PresentationAckResponse>(
      await call(
        "presentation-ack",
        { matchId: MATCH_ID, revision: 2, commandId: createCommandId() },
        SHADOW_TOKEN,
      ),
    );
    expect(secondAck).toMatchObject({ status: "PLANNING", stateRevision: 3 });
    expect((await syncState(base, SHADOW_TOKEN)).state.match.currentTurn).toBe(2);
  });

  it("completes a match by concession once and makes retries idempotent", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    const commandId = createCommandId();
    const conceded = okBody<ConcedeMatchResponse>(
      await env.call(
        "concede",
        { matchId: MATCH_ID, expectedRevision: 1, commandId },
        SHADOW_TOKEN,
      ),
    );
    expect(conceded).toMatchObject({
      ok: true,
      duplicate: false,
      stateRevision: 2,
      result: {
        matchId: MATCH_ID,
        winnerSide: "GUARDIAN",
        winnerPlayerId: GUARDIAN_ID,
        reason: "CONCESSION",
        concededBy: "SHADOW",
      },
    });
    expect(conceded.result.completedAt).toBe("2026-12-29T10:00:00.000Z");
    expect(conceded.result.result).toMatchObject({ winner: "GUARDIAN", reason: "CONCESSION", concededBy: "SHADOW" });
    expect(conceded.state.match).toMatchObject({
      status: "COMPLETED",
      stateRevision: 2,
      winnerSide: "GUARDIAN",
      winnerPlayerId: GUARDIAN_ID,
      resultReason: "CONCESSION",
      completedAt: "2026-12-29T10:00:00.000Z",
    });
    expect(conceded.state.view.phase).toBe("FINISHED");
    expect(conceded.state.view.result).toMatchObject({ winner: "GUARDIAN", reason: "CONCESSION" });
    expect(conceded.state.viewer.participationStatus).toBe("COMPLETED");
    expect(conceded.events.some((row) => row.event.type === "MATCH_FINISHED")).toBe(true);
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "MATCH_COMPLETED"),
    ).toHaveLength(1);

    // Retry with the same command id returns the same outcome without new events.
    const retried = okBody<ConcedeMatchResponse>(
      await env.call(
        "concede",
        { matchId: MATCH_ID, expectedRevision: 1, commandId },
        SHADOW_TOKEN,
      ),
    );
    expect(retried).toMatchObject({
      ok: true,
      duplicate: true,
      stateRevision: 2,
      events: [],
    });
    expect(retried.result.winnerSide).toBe("GUARDIAN");
    expect(retried.result.completedAt).toBe(conceded.result.completedAt);
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "MATCH_COMPLETED"),
    ).toHaveLength(1);

    // A different concession attempt from either player cannot forge another result.
    expectError(
      await env.call(
        "concede",
        { matchId: MATCH_ID, commandId: createCommandId() },
        GUARDIAN_TOKEN,
      ),
      "MATCH_ALREADY_FINISHED",
      409,
    );
    expectError(
      await env.call(
        "concede",
        { matchId: MATCH_ID, commandId: createCommandId() },
        SHADOW_TOKEN,
      ),
      "MATCH_ALREADY_FINISHED",
      409,
    );
    const events = await fetchAllEvents(env, GUARDIAN_TOKEN);
    expect(events.filter((row) => row.event.type === "MATCH_FINISHED")).toHaveLength(1);
    expect(events.every((row) => row.stateRevision === 2 || row.stateRevision === 1)).toBe(true);
  });

  it("rejects stale revisions on concession and lets only one of two simultaneous concessions complete", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    expectError(
      await env.call(
        "concede",
        { matchId: MATCH_ID, expectedRevision: 0, commandId: createCommandId() },
        SHADOW_TOKEN,
      ),
      "REVISION_CONFLICT",
      409,
    );

    const [guardianResult, shadowResult] = await Promise.all([
      env.call(
        "concede",
        { matchId: MATCH_ID, expectedRevision: 1, commandId: createCommandId() },
        GUARDIAN_TOKEN,
      ),
      env.call(
        "concede",
        { matchId: MATCH_ID, expectedRevision: 1, commandId: createCommandId() },
        SHADOW_TOKEN,
      ),
    ]);
    const statuses = [guardianResult.httpStatus, shadowResult.httpStatus].sort();
    expect(statuses).toEqual([200, 409]);
    const success = guardianResult.httpStatus === 200 ? guardianResult : shadowResult;
    const failure = guardianResult.httpStatus === 200 ? shadowResult : guardianResult;
    const successBody = okBody<ConcedeMatchResponse>(success);
    expect(successBody.duplicate).toBe(false);
    expect(successBody.stateRevision).toBe(2);
    expectError(failure, "MATCH_ALREADY_FINISHED", 409);

    const final = await syncState(env, GUARDIAN_TOKEN);
    expect(final.state.match.stateRevision).toBe(2);
    expect(final.state.match.status).toBe("COMPLETED");
    expect(
      env.store.publishedSignals.filter((entry) => entry.message.type === "MATCH_COMPLETED"),
    ).toHaveLength(1);
    const events = await fetchAllEvents(env, GUARDIAN_TOKEN);
    expect(events.filter((row) => row.event.type === "MATCH_FINISHED")).toHaveLength(1);
  });

  it("allows concession during presentation and blocks it while resolution is claimed", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    let releaseCommit = () => {};
    let notifyClaim = () => {};
    const controlCommit = new Promise<void>((resolve) => { releaseCommit = resolve; });
    const claimed = new Promise<void>((resolve) => { notifyClaim = resolve; });
    const realCommit = env.store.commitResolution.bind(env.store);
    vi.spyOn(env.store, "commitResolution").mockImplementationOnce(async (input) => {
      notifyClaim();
      await controlCommit;
      return realCommit(input);
    });
    okBody<SubmitTurnResponse>(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: [],
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
    );
    const shadowLock = env.call("submit-turn", {
      matchId: MATCH_ID, turnNumber: 1, expectedRevision: 1, actions: [],
      commandId: createCommandId(),
    }, SHADOW_TOKEN);
    await claimed;
    const commandId = createCommandId();
    try {
      const blocked = await env.call("concede", { matchId: MATCH_ID, commandId }, GUARDIAN_TOKEN);
      expect(blocked).toMatchObject({ httpStatus: 409, body: { error: "REVISION_CONFLICT" } });
    } finally {
      releaseCommit();
    }
    okBody<SubmitTurnResponse>(await shadowLock);
    const conceded = okBody<ConcedeMatchResponse>(
      await env.call(
        "concede",
        { matchId: MATCH_ID, expectedRevision: 2, commandId },
        GUARDIAN_TOKEN,
      ),
    );
    expect(conceded.result).toMatchObject({
      winnerSide: "SHADOW",
      winnerPlayerId: SHADOW_ID,
      reason: "CONCESSION",
      concededBy: "GUARDIAN",
    });
    expect(conceded.stateRevision).toBe(3);
    expect(conceded.state.match.status).toBe("COMPLETED");
  });
});

describe("privacy projections and event filtering", () => {
  it("filters event streams per seat and never exposes the opponent's hand or private events", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    const guardianSync = await syncState(env, GUARDIAN_TOKEN);
    const shadowSync = await syncState(env, SHADOW_TOKEN);

    const guardianPlan = planFromView(guardianSync.state, "GUARDIAN");
    const shadowPlan = planFromView(shadowSync.state, "SHADOW");
    // Ensure at least one private draw exists after resolution (turn 2 draws for both sides).
    okBody<SubmitTurnResponse>(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: guardianPlan,
          commandId: createCommandId(),
        },
        GUARDIAN_TOKEN,
      ),
    );
    okBody<SubmitTurnResponse>(
      await env.call(
        "submit-turn",
        {
          matchId: MATCH_ID,
          turnNumber: 1,
          expectedRevision: 1,
          actions: shadowPlan,
          commandId: createCommandId(),
        },
        SHADOW_TOKEN,
      ),
    );

    const guardianEvents = await fetchAllEvents(env, GUARDIAN_TOKEN);
    const shadowEvents = await fetchAllEvents(env, SHADOW_TOKEN);
    // Private events from the engine (draws / plan changes) are tagged with a side.
    const privateGuardian = guardianEvents.filter((row) => row.visibility === "GUARDIAN");
    const privateShadow = shadowEvents.filter((row) => row.visibility === "SHADOW");
    expect(guardianEvents.some((row) => row.visibility === "SHADOW")).toBe(false);
    expect(shadowEvents.some((row) => row.visibility === "GUARDIAN")).toBe(false);
    // Plan changes are private per side: each side sees only its own queue events.
    expect(
      guardianEvents.filter((row) => row.event.type === "PLAN_CHANGED" && row.visibility === "GUARDIAN").length,
    ).toBe(guardianPlan.length);
    expect(
      shadowEvents.filter((row) => row.event.type === "PLAN_CHANGED" && row.visibility === "SHADOW").length,
    ).toBe(shadowPlan.length);
    // The same global sequence numbers are visible only to the authorized seat.
    const guardianOnlySequences = new Set(privateGuardian.map((row) => row.sequence));
    const shadowOnlySequences = new Set(privateShadow.map((row) => row.sequence));
    expect(shadowEvents.some((row) => guardianOnlySequences.has(row.sequence))).toBe(false);
    expect(guardianEvents.some((row) => shadowOnlySequences.has(row.sequence))).toBe(false);
    // Private draw details from one side never appear in the opponent's payload.
    const guardianPrivateDraws = privateGuardian.filter((row) => row.event.type === "CARD_DRAWN");
    for (const draw of guardianPrivateDraws) {
      const drawnInstanceId = draw.event.data?.instanceId;
      if (typeof drawnInstanceId === "string") {
        // If the card is still only in hand (not publicly deployed), its instance id must stay hidden.
        const isPublicUnit = shadowEvents.some((row) => row.event.type === "CARD_DEPLOYED" && row.event.sourceId === drawnInstanceId);
        if (!isPublicUnit) {
          expect(JSON.stringify(shadowEvents)).not.toContain(`"${drawnInstanceId}"`);
        }
      }
    }
    // Sync state never contains the opponent's submitted actions, even after resolution.
    const afterGuardian = await syncState(env, GUARDIAN_TOKEN);
    const afterShadow = await syncState(env, SHADOW_TOKEN);
    expect(JSON.stringify(afterGuardian.state)).not.toContain('"deck"');
    expect(JSON.stringify(afterShadow.state)).not.toContain('"rngState"');
    expect(afterGuardian.state.view.hand.length).toBeGreaterThan(0);
    expect(afterShadow.state.view.hand.length).toBeGreaterThan(0);
  });

  it("does not reveal owner tokens, deck snapshots or internal fields in the visible state", async () => {
    const env = makeEnv({ seed: SERVER_SEED });
    await createMatchOnServer(env);
    const sync = await syncState(env, GUARDIAN_TOKEN);
    const serialized = JSON.stringify(sync);
    for (const secret of [
      "resolution_owner",
      "resolutionOwner",
      "resolutionLease",
      "deckSnapshot",
      "deck_snapshot",
      "concessionCommandId",
      "concession_command_id",
      "rngState",
      "rng_state",
      "seed",
      "cardIds",
    ]) {
      expect(serialized).not.toContain(secret);
    }
    // Only the viewer's own hand instance ids are present.
    const shadowHand = (await syncState(env, SHADOW_TOKEN)).state.view.hand;
    for (const card of shadowHand) {
      if (!guardianCardInstanceInHand(card.instanceId, sync.state)) {
        expect(serialized).not.toContain(`"${card.instanceId}"`);
      }
    }
    // Public summary has opponent lock status but no hidden plan/queue.
    expect(sync.state.planning.opponentSubmitted).toBe(false);
    expect(sync.state.view.locked).toEqual({ GUARDIAN: false, SHADOW: false });
  });

  function guardianCardInstanceInHand(instanceId: string, state: PlayerVisibleMatchState): boolean {
    return state.view.hand.some((card) => card.instanceId === instanceId);
  }
});

describe("server combat runtime primitives", () => {
  it("generates uint32 server seeds without accepting client seeds", () => {
    const seed = generateServerSeed();
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
    expect(() => initializeAuthoritativeMatch({
      guardianDeck: [...V3_STARTER_DECKS.GUARDIAN],
      shadowDeck: [...V3_STARTER_DECKS.SHADOW],
      seed: -1,
    })).toThrow(RangeError);
  });

  it("matches createMatch/START_MATCH and resolveNext exactly", () => {
    const reference = offlineStart(12345);
    const initialized = initializeAuthoritativeMatch({
      guardianDeck: [...V3_STARTER_DECKS.GUARDIAN],
      shadowDeck: [...V3_STARTER_DECKS.SHADOW],
      seed: 12345,
    });
    expect(initialized.state).toEqual(reference.state);
    expect(initialized.events).toEqual(reference.events);

    const guardianCard = reference.state.players.GUARDIAN.hand[0]!;
    const shadowCard = reference.state.players.SHADOW.hand[0]!;
    const resolved = resolveAuthoritativeTurn({
      state: reference.state,
      guardianActions: [{ cardInstanceId: guardianCard.instanceId, lane: 0 }],
      shadowActions: [{ cardInstanceId: shadowCard.instanceId, lane: 2 }],
    });
    const offline = offlineResolveTurn(
      reference.state,
      [{ cardInstanceId: guardianCard.instanceId, lane: 0 }],
      [{ cardInstanceId: shadowCard.instanceId, lane: 2 }],
    );
    expect(resolved.state).toEqual(offline.state);
    expect(resolved.events).toEqual(offline.events);
    expect(resolved.finished).toBe(false);
  });

  it("maps concession through the engine CONCEDE command and builds the online result", () => {
    const { state } = offlineStart(777);
    const conceded = concedeAuthoritativeMatch(state, "SHADOW");
    expect(conceded.state.phase).toBe("FINISHED");
    expect(conceded.state.result).toMatchObject({ winner: "GUARDIAN", reason: "CONCESSION", concededBy: "SHADOW" });
    expect(conceded.events.map((event) => event.type)).toEqual(["MATCH_FINISHED"]);
  });

  it("maps stored event drafts to sequenced transport rows with a validated cursor", () => {
    const { events } = offlineStart(99);
    const drafts = toStoredEventDrafts(events);
    const rows = draftsToOnlineEvents(MATCH_ID, drafts, {
      startSequence: 1,
      stateRevision: 1,
      createdAt: new Date(NOW).toISOString(),
    });
    expect(rows.map((row) => row.sequence)).toEqual(events.map((_, index) => index + 1));
    expect(rows.every((row) => row.matchId === MATCH_ID && row.stateRevision === 1)).toBe(true);
    expect(() => draftsToOnlineEvents(MATCH_ID, drafts, {
      startSequence: 0,
      stateRevision: 1,
      createdAt: new Date(NOW).toISOString(),
    })).toThrow(RangeError);
  });
});
