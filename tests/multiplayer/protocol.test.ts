import { describe, expect, it } from "vitest";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { applyCommand, resolveNext } from "../../src/engine/gameEngine";
import { createMatch } from "../../src/engine/gameState";
import type { GameEvent, MatchState, Side } from "../../src/engine/types";
import {
  ONLINE_MATCH_STATUSES,
  PRIVATE_ROOM_CODE_ALPHABET,
  assertMatchTransition,
  bothTurnSubmissionsLocked,
  buildPlayerVisibleMatchState,
  canTransitionMatchStatus,
  checkOnlineVersion,
  classifySupabaseKey,
  createCommandId,
  createOnlineDeckSnapshot,
  decideResync,
  evaluateTurnLock,
  eventVisibility,
  isExpectedRevision,
  isOnlineFeatureEnabled,
  isTerminalMatchStatus,
  isValidCommandId,
  isValidRevision,
  matchChannelTopic,
  millisecondsUntilDeadline,
  nextStateRevision,
  normalizePlannedActions,
  normalizeSupabaseUrl,
  planningDeadlineFrom,
  resolveSupabaseConfig,
  toOnlineGameplayEvents,
  visibleEventsForSide,
  type OnlineGameplayEvent,
  type OnlineMatchPlayer,
  type OnlineMatchSummary,
  type TurnLockContext,
  type TurnSubmission,
  type OnlineSettings,
  type ReconnectionState,
} from "../../src/multiplayer";
import { getSupabaseClient, isSupabaseConfigured } from "../../src/services/supabase";

const NOW = Date.parse("2026-12-28T10:00:00.000Z");
const NOW_ISO = new Date(NOW).toISOString();
const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const GUARDIAN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SHADOW_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function base64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function fakeJwt(role: string): string {
  return `${base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${base64Url(JSON.stringify({ role, iss: "supabase" }))}.signature`;
}

function startedV3Match(seed = 1234): MatchState {
  const created = createMatch(
    { rules: "V3", guardianDeck: [...V3_STARTER_DECKS.GUARDIAN], shadowDeck: [...V3_STARTER_DECKS.SHADOW] },
    seed,
  );
  const started = applyCommand(created, { type: "START_MATCH" });
  expect(started.error).toBeUndefined();
  return started.state;
}

const matchSummary: OnlineMatchSummary = {
  matchId: MATCH_ID,
  matchType: "PRIVATE",
  rulesVersion: "3.1",
  contentVersion: "1.0.0",
  status: "PLANNING",
  currentTurn: 1,
  stateRevision: 2,
  planningDeadline: "2026-12-28T10:00:45.000Z",
  presentationDeadline: null,
  winnerSide: null,
  winnerPlayerId: null,
  resultReason: null,
  createdAt: NOW_ISO,
  startedAt: NOW_ISO,
  completedAt: null,
  lastActivityAt: NOW_ISO,
};

const seats: OnlineMatchPlayer[] = [
  {
    matchId: MATCH_ID,
    playerId: GUARDIAN_ID,
    faction: "GUARDIAN",
    participationStatus: "ACTIVE",
    acknowledgedRevision: 2,
    joinedAt: NOW_ISO,
    lastSeenAt: NOW_ISO,
  },
  {
    matchId: MATCH_ID,
    playerId: SHADOW_ID,
    faction: "SHADOW",
    participationStatus: "ACTIVE",
    acknowledgedRevision: 1,
    joinedAt: NOW_ISO,
    lastSeenAt: NOW_ISO,
  },
];

const identities = {
  [GUARDIAN_ID]: { userId: GUARDIAN_ID, username: "guardian_1", displayName: "Guardian One", avatarAssetId: "TE-001" },
  [SHADOW_ID]: { userId: SHADOW_ID, username: "shadow_1", displayName: "Shadow One", avatarAssetId: null },
};

describe("Supabase configuration boundary", () => {
  it("stays disabled when the environment has no Supabase variables", async () => {
    expect(resolveSupabaseConfig({})).toBeNull();
    expect(isSupabaseConfigured({})).toBe(false);
    expect(isOnlineFeatureEnabled({})).toBe(false);
    expect(await getSupabaseClient({})).toBeNull();
  });

  it("rejects privileged, placeholder, malformed and non-https configurations", () => {
    const validUrl = "https://myproject.supabase.co";
    expect(resolveSupabaseConfig({ VITE_SUPABASE_URL: validUrl, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_abcdefghijklmnop" })).toBeNull();
    expect(resolveSupabaseConfig({ VITE_SUPABASE_URL: validUrl, VITE_SUPABASE_PUBLISHABLE_KEY: fakeJwt("service_role") })).toBeNull();
    expect(resolveSupabaseConfig({ VITE_SUPABASE_URL: validUrl, VITE_SUPABASE_PUBLISHABLE_KEY: "your-publishable-key-here" })).toBeNull();
    expect(resolveSupabaseConfig({ VITE_SUPABASE_URL: "http://myproject.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop" })).toBeNull();
    expect(resolveSupabaseConfig({ VITE_SUPABASE_URL: validUrl, VITE_SUPABASE_PUBLISHABLE_KEY: "random-not-a-key" })).toBeNull();
    expect(classifySupabaseKey("sb_secret_abcdefghijklmnop")).toMatchObject({ ok: false, reason: "PRIVILEGED" });
    expect(classifySupabaseKey(fakeJwt("service_role"))).toMatchObject({ ok: false, reason: "PRIVILEGED" });
    expect(normalizeSupabaseUrl("https://user:pass@myproject.supabase.co")).toBeNull();
    expect(normalizeSupabaseUrl("https://myproject.supabase.co?x=1")).toBeNull();
    expect(resolveSupabaseConfig({ VITE_SUPABASE_URL: "https://exampleproject.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop" })).toBeNull();
  });

  it("accepts publishable keys and legacy anon JWTs, with https or loopback http", () => {
    const publishable = resolveSupabaseConfig({
      VITE_SUPABASE_URL: "https://myproject.supabase.co/",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop",
    });
    expect(publishable).toEqual({
      url: "https://myproject.supabase.co",
      publishableKey: "sb_publishable_abcdefghijklmnop",
      keyKind: "publishable",
      onlineEnabled: true,
    });

    const legacy = resolveSupabaseConfig({
      VITE_SUPABASE_URL: "http://127.0.0.1:54321",
      VITE_SUPABASE_ANON_KEY: fakeJwt("anon"),
      VITE_ONLINE_ENABLED: "false",
    });
    expect(legacy).toMatchObject({ url: "http://127.0.0.1:54321", keyKind: "anon", onlineEnabled: false });
    expect(isOnlineFeatureEnabled({ VITE_SUPABASE_URL: "https://myproject.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop", VITE_ONLINE_ENABLED: "off" })).toBe(false);
  });
});

describe("multiplayer lifecycle and version compatibility", () => {
  it("defines the six online statuses and allows only forward transitions", () => {
    expect([...ONLINE_MATCH_STATUSES]).toEqual([
      "WAITING_FOR_PLAYERS", "PLANNING", "RESOLVING", "PRESENTATION", "COMPLETED", "ABANDONED",
    ]);
    expect(canTransitionMatchStatus("WAITING_FOR_PLAYERS", "PLANNING")).toBe(true);
    expect(canTransitionMatchStatus("PLANNING", "RESOLVING")).toBe(true);
    expect(canTransitionMatchStatus("RESOLVING", "PRESENTATION")).toBe(true);
    expect(canTransitionMatchStatus("PRESENTATION", "PLANNING")).toBe(true);
    expect(canTransitionMatchStatus("PRESENTATION", "COMPLETED")).toBe(true);
    expect(canTransitionMatchStatus("PRESENTATION", "ABANDONED")).toBe(true);
    expect(canTransitionMatchStatus("WAITING_FOR_PLAYERS", "COMPLETED")).toBe(false);
    expect(canTransitionMatchStatus("COMPLETED", "PLANNING")).toBe(false);
    expect(canTransitionMatchStatus("ABANDONED", "PLANNING")).toBe(false);
    expect(isTerminalMatchStatus("COMPLETED")).toBe(true);
    expect(isTerminalMatchStatus("PRESENTATION")).toBe(false);
    expect(() => assertMatchTransition("PLANNING", "COMPLETED")).toThrow(/Invalid online match transition/);
  });

  it("pins online matches to Combat V3.1 and content 1.0.0", () => {
    expect(checkOnlineVersion({ rulesVersion: "3.1", contentVersion: "1.0.0" })).toEqual({ compatible: true });
    expect(checkOnlineVersion({ rulesVersion: "3.0", contentVersion: "1.0.0" })).toEqual({ compatible: false, reason: "RULES_VERSION_MISMATCH" });
    expect(checkOnlineVersion({ rulesVersion: "3.1", contentVersion: "2.0.0" })).toEqual({ compatible: false, reason: "CONTENT_VERSION_MISMATCH" });
    expect(checkOnlineVersion({ rulesVersion: null, contentVersion: "1.0.0" })).toEqual({ compatible: false, reason: "INVALID_VERSION" });
  });
});

describe("revision, command identity and deadline helpers", () => {
  it("tracks state revisions safely", () => {
    expect(isValidRevision(0)).toBe(true);
    expect(isValidRevision(-1)).toBe(false);
    expect(isValidRevision(1.5)).toBe(false);
    expect(nextStateRevision(4)).toBe(5);
    expect(() => nextStateRevision(-1)).toThrow(RangeError);
    expect(isExpectedRevision(5, 5)).toBe(true);
    expect(isExpectedRevision(6, 5)).toBe(false);
  });

  it("creates and validates unique command UUIDs", () => {
    const id = createCommandId();
    expect(isValidCommandId(id)).toBe(true);
    expect(createCommandId()).not.toBe(id);
    expect(isValidCommandId("00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(isValidCommandId("not-a-uuid")).toBe(false);
    expect(() => createCommandId(() => "bad")).toThrow();
  });

  it("computes server deadlines and channel topics", () => {
    const deadline = planningDeadlineFrom(NOW, 45);
    expect(deadline).toBe("2026-12-28T10:00:45.000Z");
    expect(millisecondsUntilDeadline(deadline, NOW)).toBe(45_000);
    expect(millisecondsUntilDeadline(deadline, NOW + 60_000)).toBe(0);
    expect(millisecondsUntilDeadline(null, NOW)).toBeNull();
    expect(() => planningDeadlineFrom(NOW, 0)).toThrow(RangeError);
    expect(matchChannelTopic(MATCH_ID)).toBe(`match:${MATCH_ID}`);
    expect(() => matchChannelTopic("not-a-match")).toThrow();
  });

  it("decides how to recover after reconnects without unnecessary snapshots", () => {
    expect(decideResync({ revision: 5, lastEventSequence: 20 }, { revision: 5, latestSequence: 20, earliestAvailableSequence: 10 })).toEqual({ mode: "UP_TO_DATE" });
    expect(decideResync({ revision: 4, lastEventSequence: 18 }, { revision: 5, latestSequence: 20, earliestAvailableSequence: 10 })).toEqual({ mode: "FETCH_EVENTS", afterSequence: 18 });
    expect(decideResync({ revision: 4, lastEventSequence: 5 }, { revision: 8, latestSequence: 30, earliestAvailableSequence: 10 })).toMatchObject({ mode: "FULL_SNAPSHOT", reason: "EVENTS_PRUNED" });
    expect(decideResync({ revision: 9, lastEventSequence: 30 }, { revision: 8, latestSequence: 30, earliestAvailableSequence: 10 })).toMatchObject({ mode: "FULL_SNAPSHOT", reason: "CURSOR_AHEAD" });
    expect(decideResync({ revision: 4, lastEventSequence: 20 }, { revision: 5, latestSequence: 20, earliestAvailableSequence: 10 })).toMatchObject({ mode: "FULL_SNAPSHOT", reason: "REVISION_MISMATCH" });

    const cursor: ReconnectionState = { matchId: MATCH_ID, knownRevision: 4, lastEventSequence: 18, pendingCommandId: createCommandId(), updatedAt: NOW_ISO };
    expect(cursor.knownRevision).toBe(4);
  });
});

describe("player-visible projection redaction", () => {
  function buildFor(state: MatchState, viewerId: string, side: Side) {
    return buildPlayerVisibleMatchState({
      match: { ...matchSummary, status: "PLANNING" },
      viewerId,
      seats,
      identities,
      state,
      serverTime: NOW_ISO,
      latestEventSequence: 7,
    });
  }

  it("omits opponent hands, queues, deck orders, seed, RNG state and concealed locations", () => {
    // Find an opening where Shadow can queue an affordable card, then queue it secretly.
    let state: MatchState | null = null;
    let shadowCard: { instanceId: string; definitionId: string } | undefined;
    for (let seed = 1; seed <= 40 && !state; seed++) {
      const candidate = startedV3Match(seed);
      const affordable = candidate.players.SHADOW.hand.find((card) => (getV3CardDefinition(card.definitionId, "SHADOW")?.energy ?? 99) <= 1);
      if (affordable) {
        state = candidate;
        shadowCard = affordable;
      }
    }
    expect(state).not.toBeNull();
    expect(shadowCard).toBeDefined();
    const queued = applyCommand(state!, { type: "QUEUE_PLAY", side: "SHADOW", cardInstanceId: shadowCard!.instanceId, lane: 2 });
    expect(queued.error).toBeUndefined();
    state = queued.state;

    const guardianProjection = buildFor(state, GUARDIAN_ID, "GUARDIAN");
    const serialized = JSON.stringify(guardianProjection);

    expect(guardianProjection.view.side).toBe("GUARDIAN");
    expect(guardianProjection.view.hand.map((card) => card.instanceId)).toEqual(state.players.GUARDIAN.hand.map((card) => card.instanceId));
    for (const hiddenCard of state.players.SHADOW.hand) {
      expect(serialized).not.toContain(hiddenCard.instanceId);
    }
    expect(serialized).not.toContain("rngState");
    expect(serialized).not.toContain("\"seed\"");
    expect(serialized).not.toContain("\"deck\"");
    expect(serialized).not.toContain("deck_snapshot");
    expect(serialized).not.toContain("cardIds");
    expect(serialized).not.toContain("email");
    expect(guardianProjection.view.ownQueue).toEqual([]);
    expect(guardianProjection.planning.opponentSubmitted).toBe(false);
    expect(guardianProjection.planning.submitted).toBe(false);
    expect(guardianProjection.opponent).toMatchObject({ userId: SHADOW_ID, username: "shadow_1", faction: "SHADOW" });

    // Concealed locations never expose their definition IDs in the view.
    for (const lane of guardianProjection.view.lanes) {
      if (!lane.location.revealed) expect(lane.location.definitionId).toBeNull();
    }

    const shadowProjection = buildFor(state, SHADOW_ID, "SHADOW");
    expect(shadowProjection.view.ownQueue).toEqual([{ cardInstanceId: shadowCard!.instanceId, lane: 2 }]);
    expect(shadowProjection.planning.submitted).toBe(false);
    expect(shadowProjection.view.hand.map((card) => card.instanceId)).toEqual(state.players.SHADOW.hand.map((card) => card.instanceId));
  });

  it("reveals only locked state and never the opponent's plan after lock", () => {
    // Search deterministic seeds for an opening hand where Shadow can afford a turn-1 play.
    let state: MatchState | null = null;
    let shadowCard: { instanceId: string; definitionId: string } | undefined;
    for (let seed = 1; seed <= 40 && !state; seed++) {
      const candidate = startedV3Match(seed);
      const affordable = candidate.players.SHADOW.hand.find((card) => (getV3CardDefinition(card.definitionId, "SHADOW")?.energy ?? 99) <= 1);
      if (affordable) {
        state = candidate;
        shadowCard = affordable;
      }
    }
    expect(state).not.toBeNull();
    expect(shadowCard).toBeDefined();
    const queued = applyCommand(state!, { type: "QUEUE_PLAY", side: "SHADOW", cardInstanceId: shadowCard!.instanceId, lane: 1 });
    expect(queued.error).toBeUndefined();
    state = queued.state;
    const lockedResult = applyCommand(state!, { type: "LOCK_PLAN", side: "SHADOW" });
    expect(lockedResult.error).toBeUndefined();
    state = lockedResult.state;

    const guardian = buildFor(state, GUARDIAN_ID, "GUARDIAN");
    expect(guardian.view.locked.SHADOW).toBe(true);
    expect(guardian.planning.opponentSubmitted).toBe(true);
    expect(guardian.view.ownQueue).toEqual([]);
    expect(JSON.stringify(guardian)).not.toContain(shadowCard!.instanceId);

    const shadow = buildFor(state, SHADOW_ID, "SHADOW");
    expect(shadow.view.ownQueue).toEqual([{ cardInstanceId: shadowCard!.instanceId, lane: 1 }]);
    expect(shadow.planning.submitted).toBe(true);
  });

  it("rejects building a projection for a non-participant", () => {
    const state = startedV3Match(5);
    expect(() => buildFor(state, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", "GUARDIAN")).toThrow(/not a seated participant/);
  });

  it("tags event visibility and filters private events per side", () => {
    const events: GameEvent[] = [
      { id: 1, turn: 1, type: "TURN_STARTED", message: "Turn 1" },
      { id: 2, turn: 1, type: "PLAN_CHANGED", message: "Queued", privateTo: "SHADOW", actor: "SHADOW" },
      { id: 3, turn: 1, type: "PLAN_LOCKED", message: "Locked", privateTo: "GUARDIAN", actor: "GUARDIAN" },
      { id: 4, turn: 1, type: "CARD_DRAWN", message: "Draw", privateTo: "GUARDIAN" },
    ];
    expect(events.map(eventVisibility)).toEqual(["PUBLIC", "SHADOW", "GUARDIAN", "GUARDIAN"]);
    const rows: OnlineGameplayEvent[] = toOnlineGameplayEvents(MATCH_ID, events, { startSequence: 10, stateRevision: 3, createdAt: NOW_ISO });
    expect(rows.map((row) => row.sequence)).toEqual([10, 11, 12, 13]);
    expect(rows.every((row) => row.stateRevision === 3 && row.turnNumber === 1)).toBe(true);
    expect(visibleEventsForSide(rows, "GUARDIAN").map((row) => row.sequence)).toEqual([10, 12, 13]);
    expect(visibleEventsForSide(rows, "SHADOW").map((row) => row.sequence)).toEqual([10, 11]);
    expect(() => toOnlineGameplayEvents(MATCH_ID, events, { startSequence: 0, stateRevision: 1, createdAt: NOW_ISO })).toThrow(RangeError);
  });
});

describe("deck snapshots and turn submission gate", () => {
  it("validates deck snapshots with the Combat V3.1 deck validator and pins versions", () => {
    const snapshot = createOnlineDeckSnapshot({
      deckId: "deck-1",
      name: "  Guardian Starter  ",
      faction: "GUARDIAN",
      cardIds: V3_STARTER_DECKS.GUARDIAN,
    });
    expect(snapshot).toEqual({
      deckId: "deck-1",
      name: "Guardian Starter",
      faction: "GUARDIAN",
      cardIds: [...V3_STARTER_DECKS.GUARDIAN],
      rulesVersion: "3.1",
      contentVersion: "1.0.0",
    });
    expect(createOnlineDeckSnapshot({ deckId: "deck-1", name: "Wrong faction", faction: "GUARDIAN", cardIds: V3_STARTER_DECKS.SHADOW })).toBeNull();
    expect(createOnlineDeckSnapshot({ deckId: "deck-1", name: "Short", faction: "GUARDIAN", cardIds: V3_STARTER_DECKS.GUARDIAN.slice(1) })).toBeNull();
    expect(createOnlineDeckSnapshot({ deckId: "deck-1", name: "   ", faction: "GUARDIAN", cardIds: V3_STARTER_DECKS.GUARDIAN })).toBeNull();
  });

  it("sanitizes untrusted action arrays", () => {
    expect(normalizePlannedActions([{ cardInstanceId: "c0", lane: 1, extra: "dropped", side: "SHADOW" }])).toEqual([{ cardInstanceId: "c0", lane: 1 }]);
    expect(normalizePlannedActions([])).toEqual([]);
    expect(normalizePlannedActions([{ cardInstanceId: "c0", lane: 3 }])).toBeNull();
    expect(normalizePlannedActions([{ cardInstanceId: "", lane: 0 }])).toBeNull();
    expect(normalizePlannedActions("not-an-array")).toBeNull();
    expect(normalizePlannedActions(Array.from({ length: 13 }, (_, i) => ({ cardInstanceId: `c${i}`, lane: 0 })))).toBeNull();
  });

  function context(state: MatchState, overrides: Partial<TurnLockContext> = {}): TurnLockContext {
    return {
      playerId: GUARDIAN_ID,
      side: "GUARDIAN",
      request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [], commandId: createCommandId() },
      match: { matchId: MATCH_ID, status: "PLANNING", stateRevision: 2, currentTurn: 1, planningDeadline: "2026-12-28T10:00:45.000Z" },
      authoritativeState: state,
      existingOwn: null,
      commandIdTakenByAnother: false,
      nowMs: NOW,
      ...overrides,
    };
  }

  function locked(state: MatchState, actions: { cardInstanceId: string; lane: 0 | 1 | 2 }[], commandId = createCommandId(), overrides: Partial<TurnSubmission> = {}): TurnSubmission {
    return { matchId: MATCH_ID, playerId: GUARDIAN_ID, turnNumber: 1, actions, locked: true, commandId, submittedAt: NOW_ISO, lockedAt: NOW_ISO, ...overrides };
  }

  it("accepts a legal passed plan and returns normalized actions", () => {
    const state = startedV3Match(11);
    const decision = evaluateTurnLock(context(state));
    expect(decision).toMatchObject({ outcome: "ACCEPT", actions: [] });
  });

  it("enforces Energy through the shared engine validator on a real turn 2 planning window", () => {
    let state = startedV3Match(21);
    state = applyCommand(state, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    state = applyCommand(state, { type: "LOCK_PLAN", side: "SHADOW" }).state;
    expect(state.phase).toBe("RESOLVE");
    let guard = 0;
    while (!(state.turn === 2 && state.phase === "PLAN") && guard++ < 40) {
      state = resolveNext(state).state;
    }
    expect(state.turn).toBe(2);
    expect(state.phase).toBe("PLAN");
    expect(state.players.GUARDIAN.energy).toBe(2);

    const hand = state.players.GUARDIAN.hand;
    const affordable = hand.find((card) => (getV3CardDefinition(card.definitionId, "GUARDIAN")?.energy ?? 99) <= 2);
    const expensive = hand.find((card) => (getV3CardDefinition(card.definitionId, "GUARDIAN")?.energy ?? 0) > 2);
    expect(affordable).toBeDefined();
    expect(expensive).toBeDefined();

    const turn2Match = { matchId: MATCH_ID, status: "PLANNING" as const, stateRevision: 5, currentTurn: 2, planningDeadline: "2026-12-28T10:00:45.000Z" };
    if (affordable) {
      const ok = evaluateTurnLock(context(state, {
        match: turn2Match,
        request: { matchId: MATCH_ID, turnNumber: 2, expectedRevision: 5, actions: [{ cardInstanceId: affordable.instanceId, lane: 1, junk: true } as unknown as { cardInstanceId: string; lane: 0 }], commandId: createCommandId() },
      }));
      expect(ok).toMatchObject({ outcome: "ACCEPT", actions: [{ cardInstanceId: affordable.instanceId, lane: 1 }] });
    }
    if (expensive) {
      const denied = evaluateTurnLock(context(state, {
        match: turn2Match,
        request: { matchId: MATCH_ID, turnNumber: 2, expectedRevision: 5, actions: [{ cardInstanceId: expensive.instanceId, lane: 0 }], commandId: createCommandId() },
      }));
      expect(denied).toMatchObject({ outcome: "REJECT", error: "ILLEGAL_PLAN" });
      if (denied.outcome === "REJECT") expect(denied.validationErrors?.join(" ")).toMatch(/Insufficient Energy/);
    }
  });

  it("treats identical retries as idempotent duplicates and conflicting command reuse as errors", () => {
    const state = startedV3Match(12);
    const commandId = createCommandId();
    const accepted = evaluateTurnLock(context(state, { request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [], commandId } }));
    expect(accepted.outcome).toBe("ACCEPT");

    const existing = locked(state, [], commandId);
    expect(evaluateTurnLock(context(state, { existingOwn: existing, request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 0, actions: [], commandId } }))).toMatchObject({ outcome: "DUPLICATE", submission: existing });
    expect(evaluateTurnLock(context(state, { existingOwn: existing, request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [{ cardInstanceId: "c0", lane: 0 }], commandId } }))).toMatchObject({ outcome: "REJECT", error: "COMMAND_ID_CONFLICT" });
    expect(evaluateTurnLock(context(state, { existingOwn: existing, request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [], commandId: createCommandId() } }))).toMatchObject({ outcome: "REJECT", error: "SUBMISSION_LOCKED" });
    expect(evaluateTurnLock(context(state, { commandIdTakenByAnother: true }))).toMatchObject({ outcome: "REJECT", error: "COMMAND_ID_CONFLICT" });
  });

  it("rejects stale, out-of-phase, expired and illegal submissions", () => {
    const state = startedV3Match(13);
    expect(evaluateTurnLock(context(state, { match: { matchId: MATCH_ID, status: "PLANNING", stateRevision: 3, currentTurn: 1, planningDeadline: "2026-12-28T10:00:45.000Z" }, request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [], commandId: createCommandId() } }))).toMatchObject({ outcome: "REJECT", error: "REVISION_CONFLICT" });
    expect(evaluateTurnLock(context(state, { match: { matchId: MATCH_ID, status: "RESOLVING", stateRevision: 2, currentTurn: 1, planningDeadline: null } }))).toMatchObject({ outcome: "REJECT", error: "MATCH_NOT_PLANNING" });
    expect(evaluateTurnLock(context(state, { request: { matchId: MATCH_ID, turnNumber: 2, expectedRevision: 2, actions: [], commandId: createCommandId() } }))).toMatchObject({ outcome: "REJECT", error: "TURN_MISMATCH" });
    expect(evaluateTurnLock(context(state, { nowMs: NOW + 45_000 }))).toMatchObject({ outcome: "REJECT", error: "DEADLINE_EXPIRED" });
    expect(evaluateTurnLock(context(state, { request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [{ cardInstanceId: "c999", lane: 0 }], commandId: createCommandId() } }))).toMatchObject({ outcome: "REJECT", error: "ILLEGAL_PLAN" });
    expect(evaluateTurnLock(context(state, { request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: "bad", commandId: createCommandId() } }))).toMatchObject({ outcome: "REJECT", error: "INVALID_REQUEST" });
  });

  it("rejects duplicate-card plans and unaffordable turn-1 plans through the shared engine validator", () => {
    const state = startedV3Match(14);
    const card = state.players.GUARDIAN.hand[0];
    const duplicate = evaluateTurnLock(context(state, { request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [{ cardInstanceId: card.instanceId, lane: 0 }, { cardInstanceId: card.instanceId, lane: 1 }], commandId: createCommandId() } }));
    expect(duplicate).toMatchObject({ outcome: "REJECT", error: "ILLEGAL_PLAN" });
    if (duplicate.outcome === "REJECT") expect(duplicate.validationErrors?.join(" ")).toMatch(/Duplicate card/);

    // Turn 1 has 1 Energy; a plan costing more than 1 Energy must be refused.
    const expensive = state.players.GUARDIAN.hand.find((held) => (getV3CardDefinition(held.definitionId, "GUARDIAN")?.energy ?? 0) > 1);
    expect(expensive).toBeDefined();
    if (expensive) {
      const unaffordable = evaluateTurnLock(context(state, { request: { matchId: MATCH_ID, turnNumber: 1, expectedRevision: 2, actions: [{ cardInstanceId: expensive.instanceId, lane: 0 }], commandId: createCommandId() } }));
      expect(unaffordable).toMatchObject({ outcome: "REJECT", error: "ILLEGAL_PLAN" });
    }
  });

  it("detects when both players have locked the active turn", () => {
    const rows = [
      { turnNumber: 1, locked: true },
      { turnNumber: 1, locked: true },
      { turnNumber: 2, locked: false },
    ];
    expect(bothTurnSubmissionsLocked(rows, 1)).toBe(true);
    expect(bothTurnSubmissionsLocked(rows, 2)).toBe(false);
    expect(bothTurnSubmissionsLocked([rows[0]], 1)).toBe(false);
  });

  it("keeps protocol settings and room code alphabet aligned with SQL constraints", () => {
    const settings: OnlineSettings = {
      onlineEnabled: true, matchmakingEnabled: true, privateRoomsEnabled: true,
      maxConcurrentMatchesPerPlayer: 1, maxActiveMatches: 200, planningSeconds: 45, presentationSeconds: 10,
      roomTtlMinutes: 15, queueTtlSeconds: 90, eventRetentionDays: 14, idleAbandonHours: 24,
    };
    expect(settings.onlineEnabled).toBe(true);
    expect(PRIVATE_ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(PRIVATE_ROOM_CODE_ALPHABET).not.toMatch(/[01OI]/);
    expect(new RegExp(`^[A-HJ-NP-Z2-9]{6}$`).test("ABC234")).toBe(true);
  });
});
