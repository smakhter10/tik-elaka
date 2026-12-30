import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { V3_STARTER_DECKS } from "../../src/data/combatV3";
import { STARTER_DECK } from "../../src/data/index";
import {
  EMPTY_STATS,
  avatarArtworkUrl,
  avatarDisplayName,
  deriveMatchOutcome,
  formatWinRate,
  mapProfileError,
  sanitizeStats,
  validateAvatarAssetId,
  validateDisplayName,
  validateFaction,
  validateProfileInput,
  validateUsername,
  winRatePercent,
} from "../../src/services/account";
import {
  createCloudDeck,
  deleteCloudDeck,
  ensureMyProfile,
  exchangeOAuthCode,
  fetchCloudDecks,
  fetchMyStats,
  fetchRecentMatches,
  mapCloudDeckRow,
  mapProfileRow,
  saveCloudDeck,
  signInWithGoogle,
  updateMyProfile,
} from "../../src/services/accountBackend";
import {
  buildAuthCallbackUrl,
  cleanAuthCallbackUrl,
  isAuthCallbackPath,
  readAuthCallbackParams,
} from "../../src/services/authUrl";
import {
  importLocalDecks,
  importableLocalDecks,
  inferDeckFaction,
  newEntityId,
} from "../../src/services/cloudDecks";

const GUARDIAN_DECK = [...V3_STARTER_DECKS.GUARDIAN];
const SHADOW_DECK = [...V3_STARTER_DECKS.SHADOW];
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DECK_ID = "22222222-2222-4222-8222-222222222222";

interface ChainCall { method: string; args: unknown[] }

function makeChain(result: { data: unknown; error: unknown }, calls: ChainCall[] = []) {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "limit"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

function fakeClient(options: {
  rpc?: (name: string, params?: Record<string, unknown>) => Promise<{ data?: unknown; error?: unknown }>;
  from?: (table: string, calls: ChainCall[]) => { data: unknown; error: unknown };
  auth?: Record<string, unknown>;
}) {
  const calls: ChainCall[] = [];
  return {
    calls,
    client: {
      rpc: vi.fn((name: string, params?: Record<string, unknown>) =>
        options.rpc ? options.rpc(name, params) : Promise.resolve({ data: null, error: null })),
      from: vi.fn((table: string) => {
        calls.push({ method: "from", args: [table] });
        return makeChain(options.from ? options.from(table, calls) : { data: [], error: null }, calls);
      }),
      auth: options.auth ?? {},
    } as unknown as SupabaseClient,
  };
}

const profileRow = {
  user_id: USER_ID,
  username: "jolpor_07",
  display_name: "Jolpor",
  avatar_asset_id: "TE-001",
  preferred_faction: "GUARDIAN",
  onboarding_completed_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
  email: "private@example.com",
};

const deckRow = {
  id: DECK_ID,
  owner_id: USER_ID,
  name: "River Guard",
  faction: "GUARDIAN",
  card_ids: GUARDIAN_DECK,
  revision: 2,
  source_local_id: "local-1",
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
};

describe("profile validation", () => {
  it("accepts 3–20 letter/number/underscore usernames and trims whitespace", () => {
    expect(validateUsername("  abc ")).toEqual({ ok: true, value: "abc" });
    expect(validateUsername("Player_01")).toEqual({ ok: true, value: "Player_01" });
    expect(validateUsername("a".repeat(20)).ok).toBe(true);
  });

  it("rejects short, long and invalid usernames", () => {
    expect(validateUsername("ab").ok).toBe(false);
    expect(validateUsername("a".repeat(21)).ok).toBe(false);
    expect(validateUsername("has space").ok).toBe(false);
    expect(validateUsername("bad-name").ok).toBe(false);
    expect(validateUsername("ümlaut").ok).toBe(false);
    expect(validateUsername(null).ok).toBe(false);
  });

  it("validates display names and rejects control characters", () => {
    expect(validateDisplayName("  Jolpor  ")).toEqual({ ok: true, value: "Jolpor" });
    expect(validateDisplayName("").ok).toBe(false);
    expect(validateDisplayName("   ").ok).toBe(false);
    expect(validateDisplayName("a".repeat(33)).ok).toBe(false);
    expect(validateDisplayName("bad\u0007name").ok).toBe(false);
  });

  it("accepts only existing character artwork IDs as avatars or null", () => {
    expect(validateAvatarAssetId(null)).toEqual({ ok: true, value: null });
    expect(validateAvatarAssetId("")).toEqual({ ok: true, value: null });
    expect(validateAvatarAssetId("TE-001")).toEqual({ ok: true, value: "TE-001" });
    expect(validateAvatarAssetId("TE-999").ok).toBe(false);
    expect(validateAvatarAssetId("../avatars/x.png").ok).toBe(false);
    expect(avatarDisplayName("TE-001")).toBeTruthy();
    expect(avatarArtworkUrl("TE-001", "GUARDIAN")).toContain("TE-001");
    // Existing character art falls back to the other faction's original portrait, never a new asset.
    expect(avatarArtworkUrl("TE-001", "SHADOW")).toContain("TE-001");
    expect(avatarArtworkUrl("TE-999", "GUARDIAN")).toBeNull();
  });

  it("requires a faction and validates complete profile input", () => {
    expect(validateFaction("GUARDIAN")).toEqual({ ok: true, value: "GUARDIAN" });
    expect(validateFaction("SHADOW")).toEqual({ ok: true, value: "SHADOW" });
    expect(validateFaction("PIRATE").ok).toBe(false);
    expect(validateProfileInput({
      username: "jolpor_07",
      displayName: "Jolpor",
      avatarAssetId: "TE-002",
      preferredFaction: "SHADOW",
    })).toEqual({
      ok: true,
      value: { username: "jolpor_07", displayName: "Jolpor", avatarAssetId: "TE-002", preferredFaction: "SHADOW" },
    });
    expect(validateProfileInput({
      username: "bad name",
      displayName: "Jolpor",
      avatarAssetId: "TE-002",
      preferredFaction: "SHADOW",
    }).ok).toBe(false);
  });

  it("maps database errors without leaking raw database details", () => {
    expect(mapProfileError({ code: "23505", message: "duplicate key value" })).toMatchObject({ code: "USERNAME_TAKEN" });
    expect(mapProfileError({ code: "23505" }).message).toContain("already taken");
    expect(mapProfileError({ code: "22023" }).code).toBe("INVALID_PROFILE");
    expect(mapProfileError({ code: "28000" }).code).toBe("NOT_AUTHENTICATED");
    expect(mapProfileError({ status: 401 }).code).toBe("NOT_AUTHENTICATED");
    expect(mapProfileError(new TypeError("Failed to fetch")).code).toBe("OFFLINE");
    expect(mapProfileError({ code: "XX000", status: 500 }).code).toBe("UNKNOWN");
  });
});

describe("stats helpers", () => {
  it("computes win rate only from verified completed match numbers", () => {
    expect(winRatePercent(EMPTY_STATS)).toBeNull();
    expect(formatWinRate(EMPTY_STATS)).toBe("—");
    expect(formatWinRate({ completedMatches: 3, wins: 2 })).toBe("67%");
    expect(formatWinRate({ completedMatches: 4, wins: 4 })).toBe("100%");
    expect(winRatePercent({ completedMatches: 0, wins: 5 })).toBeNull();
  });

  it("sanitizes server stats and never invents values", () => {
    expect(sanitizeStats({ completed_matches: 3, wins: 2, losses: 0, draws: 1, abandoned_matches: 1, last_completed_at: "2026-12-28T00:00:00Z" })).toEqual({
      completedMatches: 3,
      wins: 2,
      losses: 0,
      draws: 1,
      abandonedMatches: 1,
      lastCompletedAt: "2026-12-28T00:00:00Z",
    });
    expect(sanitizeStats({ completedMatches: -2, wins: "9", losses: NaN })).toEqual(EMPTY_STATS);
    expect(sanitizeStats(null)).toEqual(EMPTY_STATS);
  });

  it("derives match outcomes from the recorded side and winner", () => {
    expect(deriveMatchOutcome("GUARDIAN", "GUARDIAN")).toBe("WIN");
    expect(deriveMatchOutcome("GUARDIAN", "SHADOW")).toBe("LOSS");
    expect(deriveMatchOutcome("SHADOW", "DRAW")).toBe("DRAW");
    expect(deriveMatchOutcome("SHADOW", null)).toBe("UNKNOWN");
  });
});

describe("OAuth callback URL helpers", () => {
  it("builds the callback URL without duplicating slashes", () => {
    expect(buildAuthCallbackUrl("https://tin.example/")).toBe("https://tin.example/auth/callback");
    expect(buildAuthCallbackUrl("http://localhost:5173")).toBe("http://localhost:5173/auth/callback");
    expect(isAuthCallbackPath("/auth/callback")).toBe(true);
    expect(isAuthCallbackPath("/auth/callback/")).toBe(true);
    expect(isAuthCallbackPath("/account")).toBe(false);
  });

  it("reads callback parameters and strips authorization codes/tokens while keeping unrelated params", () => {
    expect(readAuthCallbackParams("?code=abc&state=s1")).toEqual({ code: "abc", error: null, errorDescription: null });
    expect(readAuthCallbackParams("?error=access_denied&error_description=Cancelled")).toEqual({
      code: null, error: "access_denied", errorDescription: "Cancelled",
    });
    expect(readAuthCallbackParams("")).toEqual({ code: null, error: null, errorDescription: null });

    expect(cleanAuthCallbackUrl("https://tin.example/auth/callback?code=abc&state=s1&rules=v2")).toBe("/?rules=v2");
    expect(cleanAuthCallbackUrl("https://tin.example/auth/callback?access_token=secret&refresh_token=r#frag")).toBe("/");
    expect(cleanAuthCallbackUrl("https://tin.example/account?code=abc")).toBe("/account");
  });

  it("declares a Vercel rewrite so direct /auth/callback navigation serves the app", () => {
    const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as {
      rewrites?: Array<{ source: string; destination: string }>;
    };
    expect(vercel.rewrites).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "/auth/callback", destination: "/index.html" }),
    ]));
  });
});

describe("local deck import helpers", () => {
  const sharedDeck = ["TE-004", "TE-005", "TE-006", "TE-009", "TE-017", "TE-018", "TE-020", "TE-021", "TE-022", "TE-024", "TE-027", "TE-028"];

  it("infers a deck faction only for legal V3 decks and honors a preferred side for shared decks", () => {
    expect(inferDeckFaction(GUARDIAN_DECK)).toBe("GUARDIAN");
    expect(inferDeckFaction(SHADOW_DECK)).toBe("SHADOW");
    expect(inferDeckFaction(sharedDeck)).toBe("GUARDIAN");
    expect(inferDeckFaction(sharedDeck, "SHADOW")).toBe("SHADOW");
    expect(inferDeckFaction(["TE-001", "TE-002"])).toBeNull();
    expect(inferDeckFaction(STARTER_DECK.filter((id, index) => index < 5))).toBeNull();
  });

  it("lists only legal local decks not already imported or linked to a cloud deck", () => {
    const local = [
      { id: "local-guard", name: "Local Guard", cards: GUARDIAN_DECK },
      { id: "local-imported", name: "Imported", cards: SHADOW_DECK },
      { id: "local-invalid", name: "Old", cards: STARTER_DECK.slice(0, 8) },
      { id: "local-shared", name: "Shared", cards: sharedDeck },
    ];
    const result = importableLocalDecks(
      local,
      { SHADOW: "local-shared" },
      [{ sourceLocalId: "local-imported" }],
    );
    expect(result.map((deck) => [deck.id, deck.faction])).toEqual([
      ["local-guard", "GUARDIAN"],
      ["local-shared", "SHADOW"],
    ]);
    expect(result[0].cards).toEqual(GUARDIAN_DECK);
  });

  it("marks each deck successful only after backend confirmation and supports retrying failures", async () => {
    const decks = importableLocalDecks([
      { id: "local-1", name: "First", cards: GUARDIAN_DECK },
      { id: "local-2", name: "Second", cards: SHADOW_DECK },
      { id: "local-3", name: "Third", cards: GUARDIAN_DECK },
    ], {}, []);
    const progress: string[] = [];
    let index = 0;
    const ids = ["id-1", "id-2", "id-3", "id-4"];
    const created: Array<{ name: string; sourceLocalId: string; id: string }> = [];
    const firstPass = await importLocalDecks(decks, async (input) => {
      created.push({ name: input.name, sourceLocalId: input.sourceLocalId, id: input.id });
      index += 1;
      if (index === 1) return { status: "CREATED", deck: { id: input.id }, error: null };
      if (index === 2) return { status: "ERROR", deck: null, error: { message: "Could not reach the cloud. Your edits are still here." } };
      if (index === 3) return { status: "EXISTS", deck: { id: "existing" }, error: null };
      return { status: "ERROR", deck: null, error: null };
    }, {
      newId: () => ids.shift() as string,
      onProgress: (deckId, status) => progress.push(`${deckId}:${status}`),
    });
    expect(firstPass.map((outcome) => outcome.status)).toEqual(["imported", "failed", "exists"]);
    expect(firstPass[1].error).toContain("Could not reach");
    expect(firstPass.every((outcome, i) => created[i].sourceLocalId === decks[i].id)).toBe(true);
    expect(created[0].id).not.toBe(created[1].id);
    expect(progress).toEqual([
      "local-1:importing", "local-1:imported",
      "local-2:importing", "local-2:failed",
      "local-3:importing", "local-3:exists",
    ]);

    // Retry only the failed deck; a network throw is reported as failed, not success.
    const retry = await importLocalDecks([decks[1]], async () => {
      throw new TypeError("Failed to fetch");
    }, { newId: () => ids.shift() as string });
    expect(retry[0]).toMatchObject({ status: "failed", error: expect.stringContaining("local deck is unchanged") });

    const recovered = await importLocalDecks([decks[1]], async (input) => ({
      status: "CREATED", deck: { id: input.id }, error: null,
    }), { newId: () => ids.shift() as string });
    expect(recovered[0].status).toBe("imported");
    expect(newEntityId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("Supabase account backend adapters", () => {
  it("maps profile rows without exposing an email even if one were present", () => {
    const mapped = mapProfileRow(profileRow);
    expect(mapped).toEqual({
      userId: USER_ID,
      username: "jolpor_07",
      displayName: "Jolpor",
      avatarAssetId: "TE-001",
      preferredFaction: "GUARDIAN",
      onboardingCompleted: true,
      updatedAt: "2026-12-28T00:00:00Z",
    });
    expect(JSON.stringify(mapped)).not.toContain("private@example.com");
    expect("email" in (mapped as object)).toBe(false);
    expect(mapProfileRow([])).toBeNull();
    expect(mapProfileRow({ user_id: USER_ID, username: "", display_name: "" })).toBeNull();
  });

  it("maps cloud deck rows with revision defaults and compact card arrays", () => {
    const mapped = mapCloudDeckRow(deckRow);
    expect(mapped).toMatchObject({ id: DECK_ID, name: "River Guard", faction: "GUARDIAN", revision: 2, sourceLocalId: "local-1" });
    expect(mapped?.cardIds).toEqual(GUARDIAN_DECK);
    expect(mapCloudDeckRow({ ...deckRow, revision: 0 })).toMatchObject({ revision: 1 });
    expect(mapCloudDeckRow({ ...deckRow, card_ids: "TE-001" })).toBeNull();
  });

  it("ensures and updates the caller profile through RPCs", async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === "ensure_profile") return { data: profileRow, error: null };
      if (name === "update_my_profile") return { data: { ...profileRow, display_name: "Updated", onboarding_completed_at: "2026-12-29T00:00:00Z" }, error: null };
      return { data: null, error: null };
    });
    const { client } = fakeClient({ rpc });
    const ensured = await ensureMyProfile(client);
    expect(ensured.profile?.displayName).toBe("Jolpor");
    expect(ensured.error).toBeNull();
    expect(rpc).toHaveBeenCalledWith("ensure_profile", undefined);

    const updated = await updateMyProfile(client, {
      username: "jolpor_07",
      displayName: "Updated",
      avatarAssetId: "TE-001",
      preferredFaction: "GUARDIAN",
    });
    expect(updated.profile?.displayName).toBe("Updated");
    expect(rpc).toHaveBeenCalledWith("update_my_profile", {
      p_username: "jolpor_07",
      p_display_name: "Updated",
      p_avatar_asset_id: "TE-001",
      p_preferred_faction: "GUARDIAN",
      p_complete_onboarding: true,
    });
  });

  it("surfaces a concurrent username conflict as USERNAME_TAKEN", async () => {
    const { client } = fakeClient({
      rpc: async () => ({ data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } }),
    });
    const result = await updateMyProfile(client, {
      username: "taken", displayName: "Taken", avatarAssetId: null, preferredFaction: "GUARDIAN",
    });
    expect(result.profile).toBeNull();
    expect(result.error).toMatchObject({ code: "USERNAME_TAKEN" });
  });

  it("scopes deck and match-history queries to the signed-in user id", async () => {
    const fromCalls: string[] = [];
    const { client, calls } = fakeClient({
      rpc: async () => ({ data: null, error: { code: "PGRST202", message: "RPC unavailable on older backend" } }),
      from: (table) => {
        fromCalls.push(table);
        if (table === "player_decks") return { data: [deckRow], error: null };
        return {
          data: [{
            match_id: "33333333-3333-4333-8333-333333333333",
            faction: "GUARDIAN",
            joined_at: "2026-12-28T00:00:00Z",
            matches: { id: "33333333-3333-4333-8333-333333333333", status: "COMPLETED", match_type: "MATCHMAKING", winner_side: "GUARDIAN", result_reason: "LANES", completed_at: "2026-12-28T00:10:00Z" },
          }],
          error: null,
        };
      },
    });
    const decks = await fetchCloudDecks(client, USER_ID);
    expect(decks.decks).toHaveLength(1);
    expect(decks.decks[0].revision).toBe(2);
    expect(calls.some((call) => call.method === "eq" && call.args[0] === "owner_id" && call.args[1] === USER_ID)).toBe(true);

    const history = await fetchRecentMatches(client, USER_ID);
    expect(history.matches).toHaveLength(1);
    expect(history.matches[0]).toMatchObject({ outcome: "WIN", matchType: "MATCHMAKING", resultReason: "LANES" });
    expect(calls.some((call) => call.method === "eq" && call.args[0] === "player_id" && call.args[1] === USER_ID)).toBe(true);
    expect(calls.some((call) => call.method === "eq" && call.args[0] === "matches.status" && call.args[1] === "COMPLETED")).toBe(true);
    expect(fromCalls).toEqual(["player_decks", "match_players"]);

    // Invalid user ids short-circuit without issuing a query.
    const before = calls.filter((call) => call.method === "from").length;
    expect((await fetchCloudDecks(client, "not-a-uuid")).decks).toEqual([]);
    expect((await fetchRecentMatches(client, "not-a-uuid")).matches).toEqual([]);
    expect(calls.filter((call) => call.method === "from").length).toBe(before);
  });

  it("reads bounded match history with the opponent and verified lane scores", async () => {
    const { client, calls } = fakeClient({
      rpc: async () => ({ error: null, data: [{
        match_id: "33333333-3333-4333-8333-333333333333", faction: "SHADOW",
        match_type: "PRIVATE", winner_side: "DRAW", result_reason: "LANES",
        completed_at: "2026-12-28T00:10:00Z", opponent_username: "verified_opponent",
        opponent_avatar: "TE-001", lane_scores: [{ lane: 0, guardianScore: 8, shadowScore: 8 }],
      }] }),
    });
    const result = await fetchRecentMatches(client, USER_ID);
    expect(result.error).toBeNull();
    expect(result.matches[0]).toMatchObject({
      outcome: "DRAW", opponent: { username: "verified_opponent" },
      laneScores: [{ lane: 0, guardianScore: 8, shadowScore: 8 }],
    });
    expect(calls.some((call) => call.method === "from")).toBe(false);
  });

  it("returns verified server stats and empty-state values", async () => {
    let payload: unknown = { completed_matches: 0, wins: 0, losses: 0, draws: 0, abandoned_matches: 0, last_completed_at: null };
    let failure: { code?: string; status?: number; message?: string } | null = null;
    const { client } = fakeClient({
      rpc: async (name) => {
        expect(name).toBe("get_my_player_stats");
        return failure ? { data: null, error: failure } : { data: payload, error: null };
      },
    });
    expect((await fetchMyStats(client)).stats).toEqual(EMPTY_STATS);
    payload = { completed_matches: 4, wins: 3, losses: 1, draws: 0, abandoned_matches: 2, last_completed_at: "2026-12-28T00:00:00Z" };
    expect((await fetchMyStats(client)).stats).toMatchObject({ completedMatches: 4, wins: 3, losses: 1, draws: 0 });

    failure = { code: "XX000", status: 500, message: "boom" };
    const failed = await fetchMyStats(client);
    expect(failed.stats).toBeNull();
    expect(failed.error).toMatchObject({ code: "UNKNOWN", message: "Could not load your multiplayer record right now. Try again." });

    failure = { status: 401 };
    expect((await fetchMyStats(client)).error?.code).toBe("NOT_AUTHENTICATED");
  });

  it("validates deck input before calling the cloud deck RPCs", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const { client } = fakeClient({ rpc });
    const invalid = await createCloudDeck(client, {
      id: DECK_ID, name: "Bad", faction: "GUARDIAN", cardIds: ["TE-001"], sourceLocalId: "local-1",
    });
    expect(invalid.status).toBe("INVALID");
    expect(rpc).not.toHaveBeenCalled();

    const wrongFaction = await saveCloudDeck(client, {
      id: DECK_ID, name: "Bad", faction: "GUARDIAN", cardIds: SHADOW_DECK, expectedRevision: 1,
    });
    expect(wrongFaction.status).toBe("INVALID");
    expect(rpc).not.toHaveBeenCalled();

    expect((await saveCloudDeck(client, {
      id: DECK_ID, name: "Bad", faction: "GUARDIAN", cardIds: GUARDIAN_DECK, expectedRevision: 0,
    })).status).toBe("INVALID");
    expect((await deleteCloudDeck(client, { id: DECK_ID, expectedRevision: 0 })).status).toBe("INVALID");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps create/save/delete RPC responses including conflicts and name clashes", async () => {
    let response: { data?: unknown; error?: unknown } = { data: null, error: null };
    const rpc = vi.fn(async () => response);
    const { client } = fakeClient({ rpc });

    response = { data: { status: "CREATED", deck: deckRow }, error: null };
    const created = await createCloudDeck(client, {
      id: DECK_ID, name: "River Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK, sourceLocalId: "local-1",
    });
    expect(created.status).toBe("CREATED");
    expect(created.deck?.revision).toBe(2);
    expect(rpc).toHaveBeenLastCalledWith("create_player_deck", {
      p_id: DECK_ID, p_name: "River Guard", p_faction: "GUARDIAN", p_card_ids: GUARDIAN_DECK, p_source_local_id: "local-1",
    });

    response = { data: { status: "CONFLICT", deck: { ...deckRow, revision: 3, name: "Newer" } }, error: null };
    const conflict = await saveCloudDeck(client, {
      id: DECK_ID, name: "River Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK, expectedRevision: 2,
    });
    expect(conflict.status).toBe("CONFLICT");
    expect(conflict.deck?.revision).toBe(3);
    expect(rpc).toHaveBeenCalledWith("save_player_deck", {
      p_id: DECK_ID, p_name: "River Guard", p_faction: "GUARDIAN", p_card_ids: GUARDIAN_DECK, p_expected_revision: 2,
    });

    response = { data: { status: "NAME_CONFLICT" }, error: null };
    const nameConflict = await saveCloudDeck(client, {
      id: DECK_ID, name: "River Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK, expectedRevision: 2,
    });
    expect(nameConflict.status).toBe("NAME_CONFLICT");
    expect(nameConflict.error?.code).toBe("INVALID_DECK");

    response = { data: { status: "DELETED" }, error: null };
    expect((await deleteCloudDeck(client, { id: DECK_ID, expectedRevision: 3 })).status).toBe("DELETED");
    expect(rpc).toHaveBeenCalledWith("delete_player_deck", { p_id: DECK_ID, p_expected_revision: 3 });

    response = { data: { status: "ERROR", error: "ID_CONFLICT" }, error: null };
    expect((await createCloudDeck(client, {
      id: DECK_ID, name: "River Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
    })).status).toBe("ERROR");
  });

  it("maps network failures to OFFLINE and auth failures to NOT_AUTHENTICATED", async () => {
    const offline = fakeClient({ rpc: async () => { throw new TypeError("Failed to fetch"); } }).client;
    const offlineSave = await saveCloudDeck(offline, {
      id: DECK_ID, name: "River Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK, expectedRevision: 1,
    });
    expect(offlineSave.status).toBe("ERROR");
    expect(offlineSave.error?.code).toBe("OFFLINE");

    const unauth = fakeClient({ rpc: async () => ({ data: null, error: { code: "28000", message: "not authenticated" } }) }).client;
    const unauthDeck = await createCloudDeck(unauth, {
      id: DECK_ID, name: "River Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
    });
    expect(unauthDeck.error?.code).toBe("NOT_AUTHENTICATED");
  });

  it("starts Google OAuth with PKCE redirect params and exchanges a code exactly once per call", async () => {
    const signInWithOAuth = vi.fn(async () => ({ data: { provider: "google", url: "https://accounts.google.com" }, error: null }));
    const exchangeCodeForSession = vi.fn(async () => ({ data: {}, error: null }));
    const signOut = vi.fn(async () => ({ error: null }));
    const { client } = fakeClient({ auth: { signInWithOAuth, exchangeCodeForSession, signOut } });

    expect((await signInWithGoogle(client, "https://tin.example/auth/callback")).error).toBeNull();
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "https://tin.example/auth/callback", queryParams: { prompt: "select_account" } },
    });
    expect((await exchangeOAuthCode(client, "one-time-code")).error).toBeNull();
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(exchangeCodeForSession).toHaveBeenCalledWith("one-time-code");
    expect((await exchangeOAuthCode(client, "")).error?.message).toContain("missing");
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });
});
