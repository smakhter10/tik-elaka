import { describe, expect, it } from "vitest";
import { V3_STARTER_DECKS } from "../../src/data/combatV3";
import { initializeAuthoritativeMatch, toStoredEventDrafts } from "../../src/multiplayer/server/combat";
import {
  createSupabaseMatchStore,
  type SupabaseLikeClient,
} from "../../src/multiplayer/server/supabaseStore";

/**
 * Local/mocked adapter tests: these exercise the Supabase service-role adapter's
 * RPC parameter/response mapping without a live Supabase project. They do not
 * validate SQL execution, RLS or real Realtime delivery.
 */

const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const GUARDIAN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SHADOW_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const COMMAND_ID = "22222222-2222-4222-8222-222222222222";
const NOW_ISO = "2026-12-29T10:00:00.000Z";

type RpcHandler = (params: Record<string, unknown> | undefined) => unknown;

class MockSupabaseClient implements SupabaseLikeClient {
  readonly rpcCalls: Array<{ fn: string; params: Record<string, unknown> | undefined }> = [];
  readonly handlers = new Map<string, RpcHandler>();
  readonly tables: Record<string, unknown[]> = {};
  authUser: { id: string } | null = { id: GUARDIAN_ID };
  authError: unknown = null;

  async rpc(fn: string, params?: Record<string, unknown>) {
    this.rpcCalls.push({ fn, params });
    const handler = this.handlers.get(fn);
    if (!handler) return { data: {}, error: null };
    return { data: handler(params), error: null };
  }

  from(table: string) {
    const rows = this.tables[table] ?? [];
    let filtered = rows.slice();
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filtered = filtered.filter((row) => (row as Record<string, unknown>)[column] === value);
        return builder;
      },
      maybeSingle: async () => ({ data: filtered[0] ?? null, error: null }),
    };
    return builder;
  }

  auth = {
    getUser: async (_jwt?: string) =>
      this.authError || !this.authUser
        ? { data: { user: null }, error: this.authError ?? { message: "invalid" } }
        : { data: { user: { id: this.authUser.id } }, error: null },
  };
}

function initializedState() {
  return initializeAuthoritativeMatch({
    guardianDeck: [...V3_STARTER_DECKS.GUARDIAN],
    shadowDeck: [...V3_STARTER_DECKS.SHADOW],
    seed: 424242,
  });
}

function snapshotRpcResponse() {
  const initialized = initializedState();
  return {
    status: "OK",
    match: {
      matchId: MATCH_ID,
      matchType: "PRIVATE",
      rulesVersion: "3.1",
      contentVersion: "1.0.0",
      status: "PLANNING",
      currentTurn: 1,
      stateRevision: 1,
      planningDeadline: "2026-12-29T10:00:45+00:00",
      presentationDeadline: null,
      winnerSide: null,
      winnerPlayerId: null,
      resultReason: null,
      createdAt: "2026-12-29T10:00:00.123456+00:00",
      startedAt: "2026-12-29T10:00:00.123456+00:00",
      completedAt: null,
      lastActivityAt: "2026-12-29T10:00:00.123456+00:00",
    },
    seats: [
      {
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        faction: "GUARDIAN",
        participationStatus: "ACTIVE",
        acknowledgedRevision: 0,
        joinedAt: "2026-12-29T10:00:00.123456+00:00",
        lastSeenAt: "2026-12-29T10:00:00.123456+00:00",
        deckSnapshot: { deckId: "deck-1", name: "Starter", faction: "GUARDIAN", cardIds: [...V3_STARTER_DECKS.GUARDIAN] },
      },
      {
        matchId: MATCH_ID,
        playerId: SHADOW_ID,
        faction: "SHADOW",
        participationStatus: "ACTIVE",
        acknowledgedRevision: 0,
        joinedAt: "2026-12-29T10:00:00.123456+00:00",
        lastSeenAt: "2026-12-29T10:00:00.123456+00:00",
        deckSnapshot: { deckId: "deck-2", name: "Starter", faction: "SHADOW", cardIds: [...V3_STARTER_DECKS.SHADOW] },
      },
    ],
    state: initialized.state,
    identities: {
      [GUARDIAN_ID]: { userId: GUARDIAN_ID, username: "guardian_1", displayName: "Guardian One", avatarAssetId: null },
    },
    submissions: [
      {
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        turnNumber: 1,
        actions: [{ cardInstanceId: "c1", lane: 0, junk: "dropped" }],
        locked: true,
        commandId: COMMAND_ID,
        submittedAt: "2026-12-29T10:00:01+00:00",
        lockedAt: "2026-12-29T10:00:01+00:00",
      },
    ],
    latestEventSequence: 9,
    earliestEventSequence: 1,
    resolutionRange: { turnNumber: 2, fromSequence: 7, toSequence: 9 },
    concessionCommandId: null,
  };
}

describe("Supabase service-role store adapter (mocked client)", () => {
  it("authenticates through auth.getUser and rejects missing or invalid sessions", async () => {
    const client = new MockSupabaseClient();
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
    });
    expect(await store.authenticate("valid-token")).toBe(GUARDIAN_ID);
    client.authUser = null;
    expect(await store.authenticate("expired-token")).toBeNull();
    client.authUser = { id: GUARDIAN_ID };
    client.authError = { message: "bad jwt" };
    expect(await store.authenticate("bad-token")).toBeNull();
    expect(await store.authenticate("")).toBeNull();
  });

  it("maps authoritative snapshots and normalizes SQL timestamps", async () => {
    const client = new MockSupabaseClient();
    client.handlers.set("get_match_server_snapshot", () => snapshotRpcResponse());
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
    });
    const snapshot = await store.loadMatch(MATCH_ID);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.match).toMatchObject({
      matchId: MATCH_ID,
      status: "PLANNING",
      currentTurn: 1,
      stateRevision: 1,
      planningDeadline: "2026-12-29T10:00:45.000Z",
      createdAt: "2026-12-29T10:00:00.123Z",
      completedAt: null,
    });
    expect(snapshot!.seats).toHaveLength(2);
    expect(snapshot!.seats[0]!.deckSnapshot.cardIds).toHaveLength(12);
    expect(snapshot!.submissions[0]!.actions).toEqual([{ cardInstanceId: "c1", lane: 0 }]);
    expect(snapshot!.resolutionRange).toEqual({ turnNumber: 2, fromSequence: 7, toSequence: 9 });
    expect(snapshot!.latestEventSequence).toBe(9);
    expect(snapshot!.concessionCommandId).toBeNull();
    client.handlers.set("get_match_server_snapshot", () => ({ status: "NOT_FOUND" }));
    expect(await store.loadMatch("missing")).toBeNull();
  });

  it("passes only normalized drafts and the server seed-free state to create_authoritative_match", async () => {
    const client = new MockSupabaseClient();
    client.handlers.set("create_authoritative_match", () => ({ status: "CREATED" }));
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
    });
    const initialized = initializedState();
    const events = toStoredEventDrafts(initialized.events);
    const createInput: Parameters<typeof store.createMatch>[0] = {
      matchId: MATCH_ID,
      rulesVersion: "3.1",
      contentVersion: "1.0.0",
      matchType: "PRIVATE",
      seats: [
        {
          playerId: GUARDIAN_ID,
          faction: "GUARDIAN",
          deckSnapshot: { deckId: "deck-1", name: "Starter", faction: "GUARDIAN", cardIds: [...V3_STARTER_DECKS.GUARDIAN], rulesVersion: "3.1", contentVersion: "1.0.0" },
        },
        {
          playerId: SHADOW_ID,
          faction: "SHADOW",
          deckSnapshot: { deckId: "deck-2", name: "Starter", faction: "SHADOW", cardIds: [...V3_STARTER_DECKS.SHADOW], rulesVersion: "3.1", contentVersion: "1.0.0" },
        },
      ],
      state: initialized.state,
      events,
      planningDeadline: "2026-12-29T10:00:45.000Z",
      nowIso: NOW_ISO,
    };
    const result = await store.createMatch(createInput);
    expect(result.status).toBe("CREATED");
    const call = client.rpcCalls.find((entry) => entry.fn === "create_authoritative_match")!;
    expect(call.params).toMatchObject({
      p_match_id: MATCH_ID,
      p_rules_version: "3.1",
      p_content_version: "1.0.0",
      p_match_type: "PRIVATE",
      p_guardian_id: GUARDIAN_ID,
      p_shadow_id: SHADOW_ID,
      p_planning_deadline: "2026-12-29T10:00:45.000Z",
      p_now: NOW_ISO,
    });
    expect("p_seed" in call.params!).toBe(false);
    expect("p_rng_state" in call.params!).toBe(false);
    const eventPayloads = call.params!.p_events as Array<Record<string, unknown>>;
    expect(eventPayloads).toHaveLength(events.length);
    expect(eventPayloads[0]).toMatchObject({
      turnNumber: events[0]!.turnNumber,
      visibility: events[0]!.visibility,
      eventType: events[0]!.eventType,
    });
    client.handlers.set("create_authoritative_match", () => ({ status: "EXISTS" }));
    expect((await store.createMatch(createInput)).status).toBe("EXISTS");
  });

  it("maps turn-lock RPC responses and safe rejection codes", async () => {
    const client = new MockSupabaseClient();
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
    });
    const submissionRow = {
      matchId: MATCH_ID,
      playerId: GUARDIAN_ID,
      turnNumber: 1,
      actions: [],
      locked: true,
      commandId: COMMAND_ID,
      submittedAt: "2026-12-29T10:00:01+00:00",
      lockedAt: "2026-12-29T10:00:01+00:00",
    };
    client.handlers.set("lock_online_turn_submission", () => ({
      status: "LOCKED",
      bothLocked: true,
      stateRevision: 1,
      submission: submissionRow,
    }));
    const locked = await store.lockSubmission({
      matchId: MATCH_ID,
      playerId: GUARDIAN_ID,
      turnNumber: 1,
      expectedRevision: 1,
      actions: [],
      commandId: COMMAND_ID,
      nowIso: NOW_ISO,
    });
    expect(locked).toMatchObject({
      status: "LOCKED",
      bothLocked: true,
      stateRevision: 1,
      submission: { actions: [], submittedAt: "2026-12-29T10:00:01.000Z", lockedAt: "2026-12-29T10:00:01.000Z" },
    });
    const call = client.rpcCalls[0]!;
    expect(call.fn).toBe("lock_online_turn_submission");
    expect(call.params).toMatchObject({
      p_match_id: MATCH_ID,
      p_player_id: GUARDIAN_ID,
      p_turn: 1,
      p_expected_revision: 1,
      p_actions: [],
      p_command_id: COMMAND_ID,
      p_now: NOW_ISO,
    });

    client.handlers.set("lock_online_turn_submission", () => ({ status: "TURN_MISMATCH", stateRevision: 2 }));
    expect(
      await store.lockSubmission({
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        turnNumber: 1,
        expectedRevision: 1,
        actions: [],
        commandId: COMMAND_ID,
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "REJECT", error: "TURN_MISMATCH", stateRevision: 2 });

    // Unknown internal statuses are mapped to a safe generic error.
    client.handlers.set("lock_online_turn_submission", () => ({ status: "SOME_INTERNAL_FAILURE" }));
    expect(
      await store.lockSubmission({
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        turnNumber: 1,
        expectedRevision: 1,
        actions: [],
        commandId: COMMAND_ID,
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "REJECT", error: "SERVER_ERROR" });
  });

  it("maps claim, commit and presentation acknowledgement lifecycle responses", async () => {
    const client = new MockSupabaseClient();
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
    });

    client.handlers.set("claim_match_resolution", () => ({
      status: "CLAIMED",
      stateRevision: 1,
      turnNumber: 1,
      resumed: false,
    }));
    expect(
      await store.claimResolution({
        matchId: MATCH_ID,
        expectedRevision: 1,
        ownerToken: COMMAND_ID,
        nowMs: Date.parse(NOW_ISO),
        leaseSeconds: 30,
      }),
    ).toEqual({ status: "CLAIMED", stateRevision: 1, turnNumber: 1, resumed: false });
    expect(client.rpcCalls[0]!.params).toMatchObject({
      p_owner: COMMAND_ID,
      p_now: NOW_ISO,
      p_lease_seconds: 30,
    });

    client.handlers.set("claim_match_resolution", () => ({ status: "ALREADY_RESOLVED", stateRevision: 2, matchStatus: "PRESENTATION" }));
    expect(
      await store.claimResolution({
        matchId: MATCH_ID,
        expectedRevision: 1,
        ownerToken: COMMAND_ID,
        nowMs: Date.parse(NOW_ISO),
        leaseSeconds: 30,
      }),
    ).toEqual({ status: "ALREADY_RESOLVED", stateRevision: 2, matchStatus: "PRESENTATION" });

    client.handlers.set("commit_match_resolution", () => ({
      status: "COMMITTED",
      stateRevision: 2,
      fromSequence: 10,
      toSequence: 22,
      turnNumber: 1,
    }));
    const state = initializedState().state;
    expect(
      await store.commitResolution({
        matchId: MATCH_ID,
        ownerToken: COMMAND_ID,
        expectedRevision: 1,
        newState: state,
        events: [],
        resolvedTurn: 1,
        presentationDeadline: "2026-12-29T10:00:10.000Z",
        result: null,
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "COMMITTED", stateRevision: 2, fromSequence: 10, toSequence: 22 });

    client.handlers.set("commit_match_resolution", () => ({
      status: "LOST_CLAIM",
      stateRevision: 2,
      matchStatus: "PRESENTATION",
    }));
    expect(
      await store.commitResolution({
        matchId: MATCH_ID,
        ownerToken: COMMAND_ID,
        expectedRevision: 1,
        newState: state,
        events: [],
        resolvedTurn: 1,
        presentationDeadline: "2026-12-29T10:00:10.000Z",
        result: null,
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "LOST_CLAIM", stateRevision: 2, matchStatus: "PRESENTATION" });

    client.handlers.set("ack_match_presentation", () => ({
      status: "PLANNING",
      duplicate: false,
      stateRevision: 3,
      currentTurn: 2,
      planningDeadline: "2026-12-29T10:01:00+00:00",
    }));
    expect(
      await store.ackPresentation({
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        revision: 2,
        commandId: COMMAND_ID,
        planningDeadline: "2026-12-29T10:01:00.000Z",
        nowIso: NOW_ISO,
      }),
    ).toEqual({
      status: "PLANNING",
      duplicate: false,
      stateRevision: 3,
      currentTurn: 2,
      planningDeadline: "2026-12-29T10:01:00.000Z",
    });

    client.handlers.set("ack_match_presentation", () => ({
      status: "COMPLETED",
      duplicate: true,
      stateRevision: 13,
      currentTurn: 6,
      completedAt: "2026-12-29T10:05:00+00:00",
      winnerSide: "DRAW",
      winnerPlayerId: null,
      resultReason: "LANES",
    }));
    expect(
      await store.ackPresentation({
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        revision: 12,
        commandId: COMMAND_ID,
        planningDeadline: "2026-12-29T10:05:00.000Z",
        nowIso: NOW_ISO,
      }),
    ).toEqual({
      status: "COMPLETED",
      duplicate: true,
      stateRevision: 13,
      currentTurn: 6,
      completedAt: "2026-12-29T10:05:00.000Z",
      winnerSide: "DRAW",
      winnerPlayerId: null,
      resultReason: "LANES",
    });

    client.handlers.set("ack_match_presentation", () => ({ status: "REVISION_CONFLICT", stateRevision: 4 }));
    expect(
      await store.ackPresentation({
        matchId: MATCH_ID,
        playerId: GUARDIAN_ID,
        revision: 2,
        commandId: COMMAND_ID,
        planningDeadline: "2026-12-29T10:01:00.000Z",
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "REJECT", error: "REVISION_CONFLICT", stateRevision: 4 });
  });

  it("maps concession, event-stream and settings queries", async () => {
    const client = new MockSupabaseClient();
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
    });
    const state = initializedState().state;
    const result = {
      winner: "GUARDIAN" as const,
      reason: "CONCESSION" as const,
      lanes: [],
      claimed: { GUARDIAN: 0, SHADOW: 0 },
      concededBy: "SHADOW" as const,
    };
    client.handlers.set("complete_match_concession", () => ({
      status: "COMMITTED",
      stateRevision: 2,
      fromSequence: 10,
      toSequence: 10,
      winnerSide: "GUARDIAN",
      winnerPlayerId: GUARDIAN_ID,
      resultReason: "CONCESSION",
      completedAt: NOW_ISO,
      concededBy: "SHADOW",
    }));
    expect(
      await store.completeConcession({
        matchId: MATCH_ID,
        playerId: SHADOW_ID,
        expectedRevision: 1,
        commandId: COMMAND_ID,
        newState: state,
        events: [],
        result,
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "COMMITTED", stateRevision: 2, fromSequence: 10, toSequence: 10 });
    client.handlers.set("complete_match_concession", () => ({ status: "MATCH_ALREADY_FINISHED", stateRevision: 13 }));
    expect(
      await store.completeConcession({
        matchId: MATCH_ID,
        playerId: SHADOW_ID,
        expectedRevision: 13,
        commandId: COMMAND_ID,
        newState: state,
        events: [],
        result,
        nowIso: NOW_ISO,
      }),
    ).toEqual({ status: "REJECT", error: "MATCH_ALREADY_FINISHED", stateRevision: 13 });

    client.handlers.set("fetch_authorized_match_events", () => ({
      status: "OK",
      events: [
        {
          matchId: MATCH_ID,
          sequence: 3,
          turnNumber: 1,
          visibility: "GUARDIAN",
          stateRevision: 1,
          event: { id: 3, type: "CARD_DRAWN", turn: 1, message: "draw" },
          createdAt: "2026-12-29T10:00:01+00:00",
        },
      ],
      latestSequence: 9,
      earliestAvailableSequence: 1,
      hasMore: true,
    }));
    const events = await store.fetchEvents({ matchId: MATCH_ID, actorId: GUARDIAN_ID, afterSequence: 0, limit: 2 });
    expect(events).toEqual({
      status: "OK",
      events: [
        {
          matchId: MATCH_ID,
          sequence: 3,
          turnNumber: 1,
          visibility: "GUARDIAN",
          stateRevision: 1,
          event: { id: 3, type: "CARD_DRAWN", turn: 1, message: "draw" },
          createdAt: "2026-12-29T10:00:01.000Z",
        },
      ],
      latestSequence: 9,
      earliestAvailableSequence: 1,
      hasMore: true,
    });
    client.handlers.set("fetch_authorized_match_events", () => ({ status: "NOT_A_PARTICIPANT" }));
    expect(await store.fetchEvents({ matchId: MATCH_ID, actorId: "stranger", afterSequence: 0, limit: 2 })).toEqual({
      status: "NOT_A_PARTICIPANT",
    });

    client.tables.online_settings = [
      {
        id: 1,
        online_enabled: true,
        matchmaking_enabled: false,
        private_rooms_enabled: true,
        max_concurrent_matches_per_player: 2,
        max_active_matches: 100,
        planning_seconds: 30,
        presentation_seconds: 8,
        room_ttl_minutes: 10,
        queue_ttl_seconds: 60,
        event_retention_days: 7,
        idle_abandon_hours: 12,
      },
    ];
    expect(await store.getSettings()).toEqual({
      onlineEnabled: true,
      matchmakingEnabled: false,
      privateRoomsEnabled: true,
      maxConcurrentMatchesPerPlayer: 2,
      maxActiveMatches: 100,
      planningSeconds: 30,
      presentationSeconds: 8,
      roomTtlMinutes: 10,
      queueTtlSeconds: 60,
      eventRetentionDays: 7,
      idleAbandonHours: 12,
    });
    client.tables.online_settings = [];
    expect((await store.getSettings()).planningSeconds).toBe(45);
  });

  it("broadcasts public sync signals to the private match topic with the service-role key", async () => {
    const client = new MockSupabaseClient();
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init: init ?? {} });
      return new Response("{}", { status: 202 });
    }) as typeof fetch;
    const store = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co/",
      serviceRoleKey: "service-role-test",
      fetchImpl,
    });
    await store.publishSignal(MATCH_ID, {
      type: "TURN_LOCKED",
      matchId: MATCH_ID,
      revision: 1,
      turnNumber: 1,
      side: "GUARDIAN",
      lockedAt: NOW_ISO,
      planningDeadline: "2026-12-29T10:00:45.000Z",
      serverTime: NOW_ISO,
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("https://example.supabase.co/realtime/v1/api/broadcast");
    const headers = requests[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer service-role-test");
    expect(headers.apikey).toBe("service-role-test");
    const body = JSON.parse(String(requests[0]!.init.body));
    expect(body).toEqual({
      messages: [
        {
          topic: `match:${MATCH_ID}`,
          event: "match_sync",
          private: true,
          payload: {
            type: "TURN_LOCKED",
            matchId: MATCH_ID,
            revision: 1,
            turnNumber: 1,
            side: "GUARDIAN",
            lockedAt: NOW_ISO,
            planningDeadline: "2026-12-29T10:00:45.000Z",
            serverTime: NOW_ISO,
          },
        },
      ],
    });
    // A failed broadcast surfaces as an error so the operation wrapper can ignore it safely.
    const failingFetch = (async () => new Response("nope", { status: 503 })) as typeof fetch;
    const failingStore = createSupabaseMatchStore(client, {
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service-role-test",
      fetchImpl: failingFetch,
    });
    await expect(
      failingStore.publishSignal(MATCH_ID, {
        type: "TURN_LOCKED",
        matchId: MATCH_ID,
        revision: 1,
        turnNumber: 1,
        side: "GUARDIAN",
        lockedAt: NOW_ISO,
        planningDeadline: null,
        serverTime: NOW_ISO,
      }),
    ).rejects.toThrow(/Realtime broadcast failed/);
  });
});
