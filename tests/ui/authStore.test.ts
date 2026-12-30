// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SupabaseClient } from "@supabase/supabase-js";

const supa = vi.hoisted(() => ({
  configured: false,
  online: true,
  client: null as SupabaseClient | null,
}));

vi.mock("../../src/services/supabase", () => ({
  isSupabaseConfigured: () => supa.configured,
  getSupabaseClient: async () => supa.client,
  isOnlineTransportReady: () => supa.configured && supa.online,
  getSupabaseConfig: () => null,
  resetSupabaseClientCache: () => {},
}));

import { STARTER_DECK } from "../../src/data/index";
import { V3_STARTER_DECKS } from "../../src/data/combatV3";
import { EMPTY_STATS } from "../../src/services/account";
import {
  IMPORT_CHOICE_KEY,
  hasChosenKeepLocal,
  rememberKeepLocalChoice,
} from "../../src/services/cloudDecks";
import {
  createCloudDeckAction,
  deleteCloudDeckAction,
  resetAuthStoreForTests,
  saveCloudDeckAction,
  useAuthStore,
} from "../../src/store/useAuthStore";
import { resetDeckLibraryForTests, useDeckLibrary } from "../../src/store/useDeckLibrary";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DECK_A = "11111111-1111-4111-8111-111111111111";
const DECK_B = "22222222-2222-4222-8222-222222222222";
const DECK_NEW = "33333333-3333-4333-8333-333333333333";
const GUARDIAN_DECK = [...V3_STARTER_DECKS.GUARDIAN];

const sessionA = { user: { id: USER_A }, access_token: "token-a" } as unknown as Session;
const sessionB = { user: { id: USER_B }, access_token: "token-b" } as unknown as Session;

function profileFor(userId: string, overrides: Record<string, unknown> = {}) {
  const short = userId.slice(0, 4);
  return {
    user_id: userId,
    username: `user_${short}`,
    display_name: `Player ${short}`,
    avatar_asset_id: null,
    preferred_faction: "GUARDIAN",
    onboarding_completed_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

function deckFor(userId: string, id: string, name: string, revision: number, sourceLocalId: string | null = null) {
  return {
    id,
    owner_id: userId,
    name,
    faction: "GUARDIAN",
    card_ids: GUARDIAN_DECK,
    revision,
    source_local_id: sourceLocalId,
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function makeFakeClient(options: {
  initialSession?: Session | null;
  exchangeSession?: Session | null;
  decksByUser?: Record<string, unknown[]>;
  matchesByUser?: Record<string, unknown[]>;
  statsByUser?: Record<string, unknown>;
  rpcOverride?: (name: string, params?: Record<string, unknown>) => Promise<{ data?: unknown; error?: unknown }> | undefined;
} = {}) {
  let currentSession: Session | null = options.initialSession ?? null;
  let activeUserId: string | null = currentSession?.user?.id ?? null;
  let authCallback: ((event: string, session: Session | null) => void) | null = null;
  const unsubscribe = vi.fn();

  const defaultRpc = (name: string, params?: Record<string, unknown>) => {
    if (name === "ensure_profile") {
      return Promise.resolve({ data: profileFor(activeUserId ?? USER_A), error: null });
    }
    if (name === "update_my_profile") {
      return Promise.resolve({
        data: profileFor(activeUserId ?? USER_A, {
          username: params?.p_username,
          display_name: params?.p_display_name,
          avatar_asset_id: params?.p_avatar_asset_id ?? null,
          preferred_faction: params?.p_preferred_faction,
        }),
        error: null,
      });
    }
    if (name === "get_my_recent_online_matches") {
      return { data: null, error: { code: "PGRST202", message: "RPC unavailable on older backend" } };
    }
    if (name === "get_my_player_stats") {
      return Promise.resolve({
        data: options.statsByUser?.[activeUserId ?? ""] ?? {
          completed_matches: 0, wins: 0, losses: 0, draws: 0, abandoned_matches: 0, last_completed_at: null,
        },
        error: null,
      });
    }
    return Promise.resolve({ data: null, error: null });
  };

  const rpc = vi.fn((name: string, params?: Record<string, unknown>) => {
    const override = options.rpcOverride?.(name, params);
    if (override) return override;
    return defaultRpc(name, params);
  });

  const from = vi.fn((table: string) => {
    let filterUser = "";
    const result = () => {
      if (table === "player_decks") return { data: options.decksByUser?.[filterUser] ?? [], error: null };
      if (table === "match_players") return { data: options.matchesByUser?.[filterUser] ?? [], error: null };
      return { data: [], error: null };
    };
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "limit"]) {
      chain[method] = () => chain;
    }
    chain.eq = (column: string, value: unknown) => {
      if (column === "owner_id" || column === "player_id") filterUser = String(value);
      return chain;
    };
    chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject);
    return chain;
  });

  const auth = {
    onAuthStateChange: vi.fn((callback: (event: string, session: Session | null) => void) => {
      authCallback = callback;
      return { data: { subscription: { unsubscribe } } };
    }),
    getSession: vi.fn(async () => ({ data: { session: currentSession }, error: null })),
    signInWithOAuth: vi.fn(async () => ({ data: { provider: "google", url: "https://accounts.google.com" }, error: null })),
    exchangeCodeForSession: vi.fn(async (code: string) => {
      if (code !== "one-time-code") return { data: null, error: { message: "invalid flow state" } };
      currentSession = options.exchangeSession ?? null;
      activeUserId = currentSession?.user?.id ?? null;
      return { data: { session: currentSession }, error: null };
    }),
    signOut: vi.fn(async (args?: { scope?: string }) => {
      if (args?.scope === "local") return { error: null };
      currentSession = null;
      activeUserId = null;
      return { error: null };
    }),
  };

  return {
    client: { auth, rpc, from } as unknown as SupabaseClient,
    auth,
    rpc,
    from,
    unsubscribe,
    defaultRpc,
    setActiveUser(userId: string | null) { activeUserId = userId; },
    emit(event: string, session: Session | null) {
      currentSession = session;
      activeUserId = session?.user?.id ?? null;
      authCallback?.(event, session);
    },
  };
}

const flush = async (times = 4) => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  supa.configured = false;
  supa.online = true;
  supa.client = null;
  localStorage.clear();
  resetDeckLibraryForTests();
  resetAuthStoreForTests();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("guest mode without backend", () => {
  it("keeps local decks and single-player usable when Supabase is not configured", async () => {
    const saved = useDeckLibrary.getState().save("Local Guard", [...STARTER_DECK]);
    expect(saved).not.toBeNull();

    await useAuthStore.getState().initAuth();
    let state = useAuthStore.getState();
    expect(state).toMatchObject({
      configured: false,
      initialized: true,
      loading: false,
      user: null,
      session: null,
      profile: null,
      stats: null,
      recentMatches: [],
    });

    await state.signInWithGoogle();
    state = useAuthStore.getState();
    expect(state.signingIn).toBe(false);
    expect(state.signInError).toContain("not configured");

    const callback = await state.completeAuthCallback("?code=one-time-code&state=s1");
    expect(callback.ok).toBe(false);
    expect(useAuthStore.getState().callbackStatus).toBe("error");
    expect(useDeckLibrary.getState().decks.map((deck) => deck.name)).toContain("Local Guard");
  });

  it("treats the VITE_ONLINE_ENABLED kill switch as guest mode even when Supabase keys exist", async () => {
    const fake = makeFakeClient({ initialSession: sessionA });
    supa.configured = true;
    supa.online = false;
    supa.client = fake.client;
    await useAuthStore.getState().initAuth();
    await flush();
    const state = useAuthStore.getState();
    expect(state).toMatchObject({ configured: false, initialized: true, user: null, session: null });
    expect(fake.auth.getSession).not.toHaveBeenCalled();
    expect(fake.auth.onAuthStateChange).not.toHaveBeenCalled();
  });

  it("remembers a keep-local import choice per account on this device", () => {
    expect(hasChosenKeepLocal(USER_A)).toBe(false);
    rememberKeepLocalChoice(USER_A);
    expect(localStorage.getItem(IMPORT_CHOICE_KEY)).toContain(USER_A);
    expect(hasChosenKeepLocal(USER_A)).toBe(true);
    expect(hasChosenKeepLocal(USER_B)).toBe(false);
  });
});

describe("auth session lifecycle", () => {
  it("restores a persisted session once, subscribes once and loads profile, decks and verified stats", async () => {
    const fake = makeFakeClient({
      initialSession: sessionA,
      decksByUser: { [USER_A]: [deckFor(USER_A, DECK_A, "Cloud Guard", 1, "local-guard")] },
      statsByUser: {
        [USER_A]: { completed_matches: 3, wins: 2, losses: 0, draws: 1, abandoned_matches: 0, last_completed_at: "2026-12-28T00:00:00Z" },
      },
      matchesByUser: {
        [USER_A]: [{
          match_id: DECK_B,
          faction: "GUARDIAN",
          joined_at: "2026-12-28T00:00:00Z",
          matches: {
            id: DECK_B, status: "COMPLETED", match_type: "MATCHMAKING",
            winner_side: "GUARDIAN", result_reason: "LANES", completed_at: "2026-12-28T00:10:00Z",
          },
        }],
      },
    });
    supa.configured = true;
    supa.client = fake.client;

    await Promise.all([useAuthStore.getState().initAuth(), useAuthStore.getState().initAuth()]);
    await flush();

    const state = useAuthStore.getState();
    expect(state.user).toEqual({ id: USER_A });
    expect(state.profile).toMatchObject({ userId: USER_A, username: "user_aaaa", displayName: "Player aaaa", onboardingCompleted: true });
    expect(state.profile).not.toHaveProperty("email");
    expect(JSON.stringify(state.profile)).not.toContain("token-a");
    expect(state.stats).toMatchObject({ completedMatches: 3, wins: 2, losses: 0, draws: 1 });
    expect(state.recentMatches).toHaveLength(1);
    expect(state.recentMatches[0]).toMatchObject({ outcome: "WIN", matchType: "MATCHMAKING", resultReason: "LANES" });
    expect(useDeckLibrary.getState().cloudOwnerId).toBe(USER_A);
    expect(useDeckLibrary.getState().cloudStatus).toBe("ready");
    expect(useDeckLibrary.getState().cloudDecks).toMatchObject([{ id: DECK_A, name: "Cloud Guard", revision: 1, sourceLocalId: "local-guard" }]);
    expect(fake.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(fake.auth.getSession).toHaveBeenCalledTimes(1);
    expect(fake.rpc).toHaveBeenCalledWith("ensure_profile");
    expect(fake.rpc).toHaveBeenCalledWith("get_my_player_stats");
    expect(fake.from).toHaveBeenCalledWith("player_decks");
    expect(fake.from).toHaveBeenCalledWith("match_players");
  });

  it("shows accurate empty stats until completed online matches exist", async () => {
    const fake = makeFakeClient({ initialSession: sessionA });
    supa.configured = true;
    supa.client = fake.client;
    await useAuthStore.getState().initAuth();
    await flush();
    const state = useAuthStore.getState();
    expect(state.stats).toEqual(EMPTY_STATS);
    expect(state.statsError).toBeNull();
    expect(state.recentMatches).toEqual([]);
    expect(state.matchesError).toBeNull();
  });

  it("clears account caches on sign out and loads the next account without stale data", async () => {
    const fake = makeFakeClient({
      initialSession: sessionA,
      decksByUser: {
        [USER_A]: [deckFor(USER_A, DECK_A, "A Deck", 1)],
        [USER_B]: [deckFor(USER_B, DECK_B, "B Deck", 2)],
      },
      statsByUser: {
        [USER_A]: { completed_matches: 2, wins: 1, losses: 1, draws: 0, abandoned_matches: 0, last_completed_at: null },
        [USER_B]: { completed_matches: 5, wins: 4, losses: 0, draws: 1, abandoned_matches: 0, last_completed_at: null },
      },
    });
    supa.configured = true;
    supa.client = fake.client;
    useDeckLibrary.getState().save("Local Keep", [...STARTER_DECK]);

    await useAuthStore.getState().initAuth();
    await flush();
    expect(useDeckLibrary.getState().cloudDecks.map((deck) => deck.name)).toEqual(["A Deck"]);

    await useAuthStore.getState().signOut();
    await flush();
    let state = useAuthStore.getState();
    expect(fake.auth.signOut).toHaveBeenCalled();
    expect(state.user).toBeNull();
    expect(state.profile).toBeNull();
    expect(state.stats).toBeNull();
    expect(state.recentMatches).toEqual([]);
    expect(useDeckLibrary.getState().cloudOwnerId).toBeNull();
    expect(useDeckLibrary.getState().cloudDecks).toEqual([]);
    expect(useDeckLibrary.getState().cloudStatus).toBe("idle");
    expect(useDeckLibrary.getState().decks.map((deck) => deck.name)).toContain("Local Keep");

    // Account switch through the auth listener.
    fake.emit("SIGNED_IN", sessionB);
    await flush(6);
    state = useAuthStore.getState();
    expect(state.user).toEqual({ id: USER_B });
    expect(state.profile).toMatchObject({ userId: USER_B, username: "user_bbbb" });
    expect(state.stats).toMatchObject({ completedMatches: 5, wins: 4, draws: 1 });
    expect(useDeckLibrary.getState().cloudOwnerId).toBe(USER_B);
    expect(useDeckLibrary.getState().cloudDecks.map((deck) => deck.name)).toEqual(["B Deck"]);
    expect(useDeckLibrary.getState().cloudDecks.some((deck) => deck.id === DECK_A)).toBe(false);
  });

  it("ignores late responses from a previous account after switching users", async () => {
    const pendingProfileA = deferred<{ data: unknown; error: unknown }>();
    const fake = makeFakeClient({
      initialSession: sessionA,
      decksByUser: {
        [USER_A]: [deckFor(USER_A, DECK_A, "A Deck", 1)],
        [USER_B]: [deckFor(USER_B, DECK_B, "B Deck", 1)],
      },
    });
    const baseRpc = fake.rpc.getMockImplementation();
    let firstEnsure = true;
    fake.rpc.mockImplementation((name: string, params?: Record<string, unknown>) => {
      if (name === "ensure_profile" && firstEnsure) {
        firstEnsure = false;
        return pendingProfileA.promise;
      }
      return baseRpc ? baseRpc(name, params) : Promise.resolve({ data: null, error: null });
    });
    supa.configured = true;
    supa.client = fake.client;

    const initA = useAuthStore.getState().initAuth();
    await flush();
    expect(firstEnsure).toBe(false);

    fake.emit("SIGNED_IN", sessionB);
    await flush(6);
    expect(useAuthStore.getState().user).toEqual({ id: USER_B });
    expect(useAuthStore.getState().profile).toMatchObject({ userId: USER_B, username: "user_bbbb" });

    pendingProfileA.resolve({ data: profileFor(USER_A, { username: "stale_a" }), error: null });
    await initA;
    await flush(6);

    const state = useAuthStore.getState();
    expect(state.user).toEqual({ id: USER_B });
    expect(state.profile).toMatchObject({ userId: USER_B, username: "user_bbbb" });
    expect(useDeckLibrary.getState().cloudOwnerId).toBe(USER_B);
    expect(useDeckLibrary.getState().cloudDecks.map((deck) => deck.id)).toEqual([DECK_B]);
  });
});

describe("OAuth callback handling", () => {
  it("exchanges the PKCE authorization code exactly once and strips callback params from the URL", async () => {
    window.history.replaceState({}, "", "/auth/callback?code=one-time-code&state=state-1&rules=v2");
    const fake = makeFakeClient({ initialSession: null, exchangeSession: sessionA });
    supa.configured = true;
    supa.client = fake.client;

    const first = useAuthStore.getState().completeAuthCallback(window.location.search);
    const second = useAuthStore.getState().completeAuthCallback(window.location.search);
    const [resultA, resultB] = await Promise.all([first, second]);
    await flush();

    expect(resultA).toEqual({ ok: true, error: "" });
    expect(resultB).toEqual(resultA);
    expect(fake.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(fake.auth.exchangeCodeForSession).toHaveBeenCalledWith("one-time-code");
    expect(useAuthStore.getState().callbackStatus).toBe("success");
    expect(useAuthStore.getState().user).toEqual({ id: USER_A });
    expect(useAuthStore.getState().profile).toMatchObject({ username: "user_aaaa" });
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("?rules=v2");
    expect(window.location.href).not.toContain("one-time-code");
    expect(window.location.href).not.toContain("state-1");
  });

  it("waits for the in-flight profile load before reporting callback success", async () => {
    window.history.replaceState({}, "", "/auth/callback?code=one-time-code");
    const fake = makeFakeClient({ initialSession: null, exchangeSession: sessionA });
    supa.configured = true;
    supa.client = fake.client;

    const profileGate = deferred<{ data: unknown; error: unknown }>();
    fake.rpc.mockImplementation((name: string, params?: Record<string, unknown>) => {
      if (name === "ensure_profile") return profileGate.promise;
      return fake.defaultRpc(name, params);
    });
    // The auth listener receives SIGNED_IN from the OAuth exchange while the
    // profile RPC is still pending; the callback must resolve only afterwards.
    fake.auth.exchangeCodeForSession.mockImplementation(async () => {
      fake.emit("SIGNED_IN", sessionA);
      return { data: { session: sessionA }, error: null };
    });

    let settled = false;
    const pending = useAuthStore.getState().completeAuthCallback(window.location.search);
    void pending.then(() => { settled = true; });
    await flush(6);
    expect(useAuthStore.getState().user).toEqual({ id: USER_A });
    expect(useAuthStore.getState().profile).toBeNull();
    expect(settled).toBe(false);

    profileGate.resolve({ data: profileFor(USER_A, { username: "callback_user" }), error: null });
    const result = await pending;
    expect(result).toEqual({ ok: true, error: "" });
    expect(useAuthStore.getState().profile).toMatchObject({ username: "callback_user" });
  });

  it("handles a cancelled Google sign-in without exchanging a code and cleans the URL", async () => {
    window.history.replaceState({}, "", "/auth/callback?error=access_denied&state=state-2");
    const fake = makeFakeClient({ initialSession: null });
    supa.configured = true;
    supa.client = fake.client;

    const result = await useAuthStore.getState().completeAuthCallback(window.location.search);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("cancelled");
    expect(fake.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(useAuthStore.getState().callbackStatus).toBe("error");
    expect(useAuthStore.getState().user).toBeNull();
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("");
  });

  it("reports an expired or reused callback code as an error instead of signing in", async () => {
    window.history.replaceState({}, "", "/auth/callback?code=expired-code");
    const fake = makeFakeClient({ initialSession: null });
    supa.configured = true;
    supa.client = fake.client;

    const result = await useAuthStore.getState().completeAuthCallback(window.location.search);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("expired or was already used");
    expect(fake.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user).toBeNull();
    expect(window.location.href).not.toContain("expired-code");
  });
});

describe("profile edits", () => {
  it("validates before RPC, surfaces username conflicts and saves valid profile changes", async () => {
    const fake = makeFakeClient({ initialSession: sessionA });
    supa.configured = true;
    supa.client = fake.client;
    await useAuthStore.getState().initAuth();
    await flush();
    const original = useAuthStore.getState().profile;

    const baseRpc = fake.rpc.getMockImplementation();
    fake.rpc.mockImplementation((name: string, params?: Record<string, unknown>) => {
      if (name === "update_my_profile") {
        return Promise.resolve({ data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } });
      }
      return baseRpc ? baseRpc(name, params) : Promise.resolve({ data: null, error: null });
    });

    const conflict = await useAuthStore.getState().saveProfile({
      username: "taken_name", displayName: "New Name", avatarAssetId: "TE-001", preferredFaction: "GUARDIAN",
    });
    expect(conflict.ok).toBe(false);
    expect(conflict.error?.code).toBe("USERNAME_TAKEN");
    expect(conflict.error?.message).toContain("already taken");
    expect(useAuthStore.getState().profile).toEqual(original);
    const updateCalls = fake.rpc.mock.calls.filter(([name]) => name === "update_my_profile");
    expect(updateCalls).toHaveLength(1);

    const invalid = await useAuthStore.getState().saveProfile({
      username: "x", displayName: "New Name", avatarAssetId: "TE-001", preferredFaction: "GUARDIAN",
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.error?.code).toBe("INVALID_PROFILE");
    expect(fake.rpc.mock.calls.filter(([name]) => name === "update_my_profile")).toHaveLength(1);

    fake.rpc.mockImplementation((name: string, params?: Record<string, unknown>) => {
      if (name === "update_my_profile") {
        return Promise.resolve({
          data: profileFor(USER_A, {
            username: params?.p_username,
            display_name: params?.p_display_name,
            avatar_asset_id: params?.p_avatar_asset_id,
            preferred_faction: params?.p_preferred_faction,
          }),
          error: null,
        });
      }
      return baseRpc ? baseRpc(name, params) : Promise.resolve({ data: null, error: null });
    });

    const saved = await useAuthStore.getState().saveProfile({
      username: "New_Name", displayName: "New Name", avatarAssetId: "TE-002", preferredFaction: "SHADOW",
    });
    expect(saved.ok).toBe(true);
    expect(useAuthStore.getState().profile).toMatchObject({
      userId: USER_A, username: "New_Name", displayName: "New Name", avatarAssetId: "TE-002", preferredFaction: "SHADOW",
    });
    expect(useAuthStore.getState().profile).not.toHaveProperty("email");
  });
});

describe("cloud deck actions", () => {
  it("resolves revision conflicts explicitly and keeps state on network failure", async () => {
    const fake = makeFakeClient({
      initialSession: sessionA,
      decksByUser: { [USER_A]: [deckFor(USER_A, DECK_A, "Cloud Guard", 1)] },
    });
    supa.configured = true;
    supa.client = fake.client;
    await useAuthStore.getState().initAuth();
    await flush();

    const baseRpc = fake.rpc.getMockImplementation();
    fake.rpc.mockImplementation((name: string, params?: Record<string, unknown>) => {
      if (name === "save_player_deck" && params?.p_expected_revision === 1) {
        return Promise.resolve({ data: { status: "CONFLICT", deck: deckFor(USER_A, DECK_A, "Cloud Guard", 2) }, error: null });
      }
      if (name === "save_player_deck" && params?.p_expected_revision === 2) {
        return Promise.resolve({ data: { status: "SAVED", deck: deckFor(USER_A, DECK_A, "Cloud Guard", 3) }, error: null });
      }
      if (name === "create_player_deck") {
        return Promise.resolve({ data: { status: "CREATED", deck: deckFor(USER_A, DECK_NEW, "New Cloud", 1) }, error: null });
      }
      if (name === "delete_player_deck") {
        if (params?.p_id === DECK_A && params?.p_expected_revision === 3) {
          return Promise.resolve({ data: { status: "CONFLICT", deck: deckFor(USER_A, DECK_A, "Changed Elsewhere", 4) }, error: null });
        }
        return Promise.resolve({ data: { status: "DELETED" }, error: null });
      }
      return baseRpc ? baseRpc(name, params) : Promise.resolve({ data: null, error: null });
    });

    const conflict = await saveCloudDeckAction({
      id: DECK_A, expectedRevision: 1, name: "Cloud Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
    });
    expect(conflict.status).toBe("CONFLICT");
    expect(conflict.deck?.revision).toBe(2);
    expect(useDeckLibrary.getState().cloudDecks.find((deck) => deck.id === DECK_A)?.revision).toBe(2);

    const saved = await saveCloudDeckAction({
      id: DECK_A, expectedRevision: 2, name: "Cloud Guard", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
    });
    expect(saved.status).toBe("SAVED");
    expect(useDeckLibrary.getState().cloudDecks.find((deck) => deck.id === DECK_A)?.revision).toBe(3);

    const created = await createCloudDeckAction({
      id: DECK_NEW, name: "New Cloud", faction: "GUARDIAN", cardIds: GUARDIAN_DECK, sourceLocalId: null,
    });
    expect(created.status).toBe("CREATED");
    expect(useDeckLibrary.getState().cloudDecks.some((deck) => deck.id === DECK_NEW)).toBe(true);

    const deleted = await deleteCloudDeckAction({ id: DECK_NEW, expectedRevision: 1 });
    expect(deleted.status).toBe("DELETED");
    expect(useDeckLibrary.getState().cloudDecks.some((deck) => deck.id === DECK_NEW)).toBe(false);

    // A delete conflict refreshes the cached cloud row so loading/saving the latest revision works.
    const deleteConflict = await deleteCloudDeckAction({ id: DECK_A, expectedRevision: 3 });
    expect(deleteConflict.status).toBe("CONFLICT");
    expect(useDeckLibrary.getState().cloudDecks.find((deck) => deck.id === DECK_A)).toMatchObject({
      name: "Changed Elsewhere", revision: 4,
    });

    // Responses scoped to another cached account are ignored.
    const beforeWrongOwner = useDeckLibrary.getState().cloudDecks;
    useDeckLibrary.getState().upsertCloudDeck(USER_B, {
      id: DECK_B, name: "Not Mine", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
      revision: 1, sourceLocalId: null, createdAt: "", updatedAt: "",
    });
    expect(useDeckLibrary.getState().cloudDecks).toEqual(beforeWrongOwner);

    // Network failure returns OFFLINE and leaves cloud rows and local decks intact.
    useDeckLibrary.getState().save("Local Keep", [...STARTER_DECK]);
    fake.rpc.mockImplementation((name: string, params?: Record<string, unknown>) => {
      if (name === "save_player_deck") return Promise.reject(new TypeError("Failed to fetch"));
      return baseRpc ? baseRpc(name, params) : Promise.resolve({ data: null, error: null });
    });
    const beforeFailure = useDeckLibrary.getState().cloudDecks;
    const failed = await saveCloudDeckAction({
      id: DECK_A, expectedRevision: 3, name: "Edited Offline", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
    });
    expect(failed.status).toBe("ERROR");
    expect(failed.error?.code).toBe("OFFLINE");
    expect(useDeckLibrary.getState().cloudDecks).toEqual(beforeFailure);
    expect(useDeckLibrary.getState().decks.map((deck) => deck.name)).toContain("Local Keep");
  });

  it("rejects cloud actions for guests without contacting the backend", async () => {
    const result = await createCloudDeckAction({
      id: DECK_NEW, name: "Guest Deck", faction: "GUARDIAN", cardIds: GUARDIAN_DECK,
    });
    expect(result.status).toBe("ERROR");
    expect(result.error?.code).toBe("NOT_AUTHENTICATED");
    expect(useDeckLibrary.getState().cloudDecks).toEqual([]);
  });
});
