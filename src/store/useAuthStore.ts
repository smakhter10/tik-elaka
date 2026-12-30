/**
 * Centralized Supabase Auth + player account state (Phase 9B).
 * A single shared Supabase client is created lazily by services/supabase.ts;
 * this store subscribes once, restores the persisted session, and keeps
 * profile/stats/deck caches scoped to the current account.
 */
import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseClient, isOnlineTransportReady, isSupabaseConfigured } from "../services/supabase";
import {
  createCloudDeck as createCloudDeckRpc,
  deleteCloudDeck as deleteCloudDeckRpc,
  ensureMyProfile,
  exchangeOAuthCode,
  fetchCloudDecks,
  fetchMyStats,
  fetchRecentMatches,
  saveCloudDeck as saveCloudDeckRpc,
  signInWithGoogle as signInWithGoogleRpc,
  signOutClient,
  updateMyProfile,
  type CreateDeckRpcInput,
  type DeckRpcResult,
  type SaveDeckRpcInput,
} from "../services/accountBackend";
import {
  EMPTY_STATS,
  validateProfileInput,
  type AccountError,
  type PlayerProfile,
  type PlayerStats,
  type ProfileInput,
  type RecentMatch,
} from "../services/account";
import {
  buildAuthCallbackUrl,
  cleanAuthCallbackUrl,
  readAuthCallbackParams,
  stripAuthCallbackFromLocation,
} from "../services/authUrl";
import { useDeckLibrary } from "./useDeckLibrary";

export type CallbackStatus = "idle" | "processing" | "success" | "error";

export interface AuthUser {
  id: string;
}

export interface AuthState {
  configured: boolean;
  initialized: boolean;
  loading: boolean;
  signingIn: boolean;
  signingOut: boolean;

  user: AuthUser | null;
  session: Session | null;
  profile: PlayerProfile | null;
  profileLoading: boolean;
  profileError: string | null;

  signInError: string | null;
  authError: string | null;

  stats: PlayerStats | null;
  statsLoading: boolean;
  statsError: string | null;
  recentMatches: RecentMatch[];
  matchesLoading: boolean;
  matchesError: string | null;
  decksLoading: boolean;
  decksError: string | null;

  callbackStatus: CallbackStatus;
  callbackMessage: string | null;

  initAuth: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  completeAuthCallback: (search: string) => Promise<{ ok: boolean; error: string }>;
  signOut: () => Promise<void>;
  saveProfile: (input: ProfileInput) => Promise<{ ok: boolean; profile?: PlayerProfile; error?: AccountError }>;
  refreshProfile: () => Promise<void>;
  refreshStats: () => Promise<void>;
  refreshCloudDecks: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  clearAuthError: () => void;
}

/* ------------------------------------------------------------------ */
/* Module-level single-flight state                                    */
/* ------------------------------------------------------------------ */

let initPromise: Promise<void> | null = null;
let authSubscription: { unsubscribe: () => void } | null = null;
let callbackPromise: Promise<{ ok: boolean; error: string }> | null = null;
let accountEpoch = 0;
let authReady = false;
let accountLoad: { userId: string; epoch: number; promise: Promise<void> } | null = null;

const IDLE_ACCOUNT = {
  profile: null,
  profileLoading: false,
  profileError: null,
  stats: null,
  statsLoading: false,
  statsError: null,
  recentMatches: [] as RecentMatch[],
  matchesLoading: false,
  matchesError: null,
  decksLoading: false,
  decksError: null,
};

function currentUserId(): string | null {
  return useAuthStore.getState().user?.id ?? null;
}

function isCurrentUser(userId: string, epoch: number): boolean {
  return epoch === accountEpoch && currentUserId() === userId;
}

function clearAccountCaches(): void {
  useDeckLibrary.getState().clearCloudDecks();
  useAuthStore.setState({ ...IDLE_ACCOUNT });
}

function sessionUser(session: Session | null): AuthUser | null {
  const id = session?.user?.id;
  return typeof id === "string" && id.length > 0 ? { id } : null;
}

async function loadAccount(userId: string, epoch: number): Promise<void> {
  if (!isCurrentUser(userId, epoch)) return;

  // Mark loading synchronously so a concurrent auth event for the same user
  // cannot start a second account load.
  useAuthStore.setState({
    profileLoading: true,
    profileError: null,
    statsLoading: true,
    statsError: null,
    matchesLoading: true,
    matchesError: null,
    decksLoading: true,
    decksError: null,
  });
  useDeckLibrary.getState().setCloudLoading(userId);

  const client = await getSupabaseClient();
  if (!client || !isCurrentUser(userId, epoch)) {
    if (epoch === accountEpoch) {
      useAuthStore.setState({ profileLoading: false, statsLoading: false, matchesLoading: false, decksLoading: false });
      useDeckLibrary.getState().setCloudError(userId);
    }
    return;
  }

  const [profileRes, decksRes, statsRes, matchesRes] = await Promise.all([
    ensureMyProfile(client),
    fetchCloudDecks(client, userId),
    fetchMyStats(client),
    fetchRecentMatches(client, userId),
  ]);

  if (!isCurrentUser(userId, epoch)) return;

  if (decksRes.error) {
    useDeckLibrary.getState().setCloudError(userId);
    useAuthStore.setState({ decksLoading: false, decksError: decksRes.error.message });
  } else {
    useDeckLibrary.getState().setCloudDecks(userId, decksRes.decks);
    useAuthStore.setState({ decksLoading: false, decksError: null });
  }

  const profilePatch = profileRes.profile
    ? { profile: profileRes.profile, profileError: null as string | null }
    : { profile: null, profileError: profileRes.error?.message ?? "Could not load your player profile." };

  useAuthStore.setState({
    ...profilePatch,
    profileLoading: false,
    stats: statsRes.error ? null : (statsRes.stats ?? EMPTY_STATS),
    statsLoading: false,
    statsError: statsRes.error?.message ?? null,
    recentMatches: matchesRes.error ? [] : matchesRes.matches,
    matchesLoading: false,
    matchesError: matchesRes.error?.message ?? null,
  });
}

/** Single-flight account load so callers can await the same in-flight fetch. */
function loadAccountOnce(userId: string, epoch: number): Promise<void> {
  if (!isCurrentUser(userId, epoch)) return Promise.resolve();
  if (accountLoad && accountLoad.userId === userId && accountLoad.epoch === epoch) return accountLoad.promise;
  const promise = loadAccount(userId, epoch).finally(() => {
    if (accountLoad?.promise === promise) accountLoad = null;
  });
  accountLoad = { userId, epoch, promise };
  return promise;
}

async function applySession(session: Session | null): Promise<void> {
  const nextUser = sessionUser(session);
  const previousUser = currentUserId();

  if (nextUser?.id === previousUser) {
    if (!nextUser) {
      useAuthStore.setState({ session: null, loading: false, initialized: true });
      return;
    }
    useAuthStore.setState({ session });
    const st = useAuthStore.getState();
    if (!st.profile && !st.profileLoading) {
      await loadAccountOnce(nextUser.id, accountEpoch);
    } else if (accountLoad && accountLoad.userId === nextUser.id && accountLoad.epoch === accountEpoch) {
      await accountLoad.promise;
    }
    return;
  }

  const epoch = ++accountEpoch;
  clearAccountCaches();

  if (!nextUser) {
    useAuthStore.setState({
      user: null,
      session: null,
      loading: false,
      initialized: true,
    });
    return;
  }

  useAuthStore.setState({
    user: nextUser,
    session,
    loading: false,
    initialized: true,
    signInError: null,
    authError: null,
  });
  await loadAccountOnce(nextUser.id, epoch);
}

function handleAuthEvent(session: Session | null): void {
  // Initial state is established by getSession(); ignore auth events emitted while
  // initialization is still in flight so a transient empty event cannot sign out a restored session.
  if (!authReady) return;
  // Same account token refresh only updates the session reference.
  const nextId = sessionUser(session)?.id ?? null;
  if (nextId !== null && nextId === currentUserId()) {
    useAuthStore.setState({ session });
    return;
  }
  void applySession(session);
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export const useAuthStore = create<AuthState>((set, get) => ({
  configured: false,
  initialized: false,
  loading: true,
  signingIn: false,
  signingOut: false,

  user: null,
  session: null,
  profile: null,
  profileLoading: false,
  profileError: null,

  signInError: null,
  authError: null,

  stats: null,
  statsLoading: false,
  statsError: null,
  recentMatches: [],
  matchesLoading: false,
  matchesError: null,
  decksLoading: false,
  decksError: null,

  callbackStatus: "idle",
  callbackMessage: null,

  initAuth: async () => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      // VITE_ONLINE_ENABLED=false is a kill switch for all online/account features.
      if (!isSupabaseConfigured() || !isOnlineTransportReady()) {
        set({ configured: false, initialized: true, loading: false, user: null, session: null });
        return;
      }
      let client = null;
      try {
        client = await getSupabaseClient();
      } catch {
        client = null;
      }
      if (!client) {
        // Offline or the lazy auth chunk could not be loaded: single-player remains available.
        set({ configured: false, initialized: true, loading: false, user: null, session: null });
        return;
      }
      set({ configured: true, loading: true });
      if (!authSubscription) {
        const { data } = client.auth.onAuthStateChange((_event, session) => {
          // Supabase requires auth calls to stay outside this callback.
          setTimeout(() => handleAuthEvent(session ?? null), 0);
        });
        authSubscription = data.subscription;
      }
      try {
        const { data } = await client.auth.getSession();
        authReady = true;
        await applySession(data?.session ?? null);
      } catch {
        authReady = true;
        await applySession(null);
      }
    })();
    return initPromise;
  },

  signInWithGoogle: async () => {
    if (get().signingIn) return;
    // A new sign-in attempt starts a fresh callback exchange when Google redirects back.
    callbackPromise = null;
    set({ signInError: null, authError: null, signingIn: true });
    try {
      if (!isSupabaseConfigured() || !isOnlineTransportReady()) {
        set({ signingIn: false, signInError: "Online accounts are not configured in this build. You can keep playing as a guest." });
        return;
      }
      const client = await getSupabaseClient();
      if (!client) {
        set({ signingIn: false, signInError: "Online accounts are unavailable right now. You can keep playing as a guest." });
        return;
      }
      const origin = typeof window === "undefined" ? "http://localhost:5173" : window.location.origin;
      const result = await signInWithGoogleRpc(client, buildAuthCallbackUrl(origin));
      set({ signingIn: false, signInError: result.error?.message ?? null });
    } catch {
      set({ signingIn: false, signInError: "Google sign-in could not be started. Try again." });
    }
  },

  completeAuthCallback: async (search: string) => {
    if (callbackPromise) return callbackPromise;
    callbackPromise = (async () => {
      set({ callbackStatus: "processing", callbackMessage: null, authError: null });
      const params = readAuthCallbackParams(search);
      const fail = (message: string) => {
        stripAuthCallbackFromLocation();
        set({ callbackStatus: "error", callbackMessage: message, authError: message });
        return { ok: false, error: message };
      };

      if (params.error) {
        return fail(
          params.error === "access_denied"
            ? "Google sign-in was cancelled. You can try again or keep playing as a guest."
            : "Google sign-in could not be completed. Try again.",
        );
      }
      if (!params.code) {
        return fail("The sign-in callback is missing its authorization code. Start sign-in again.");
      }

      await get().initAuth();
      const client = await getSupabaseClient().catch(() => null);
      if (!client) {
        return fail("Online accounts are unavailable right now. You can keep playing as a guest.");
      }

      const exchanged = await exchangeOAuthCode(client, params.code);
      // The code is single-use and must not stay in the address bar after this attempt.
      stripAuthCallbackFromLocation();
      if (exchanged.error) {
        set({ callbackStatus: "error", callbackMessage: exchanged.error.message, authError: exchanged.error.message });
        return { ok: false, error: exchanged.error.message };
      }

      try {
        const { data } = await client.auth.getSession();
        await applySession(data?.session ?? null);
      } catch {
        // onAuthStateChange will still deliver the restored session.
      }
      set({ callbackStatus: "success", callbackMessage: null, authError: null });
      return { ok: true, error: "" };
    })();
    return callbackPromise;
  },

  signOut: async () => {
    if (get().signingOut) return;
    set({ signingOut: true, authError: null, signInError: null });
    try {
      const client = await getSupabaseClient().catch(() => null);
      if (client) await signOutClient(client);
    } finally {
      await applySession(null);
      set({
        signingOut: false,
        signingIn: false,
        callbackStatus: "idle",
        callbackMessage: null,
        authError: null,
      });
    }
  },

  saveProfile: async (input) => {
    const validated = validateProfileInput(input);
    if (!validated.ok) {
      return { ok: false, error: { code: "INVALID_PROFILE", message: validated.error } };
    }
    const userId = currentUserId();
    if (!userId) {
      return { ok: false, error: { code: "NOT_AUTHENTICATED", message: "Sign in with Google to edit your profile." } };
    }
    const epoch = accountEpoch;
    const client = await getSupabaseClient().catch(() => null);
    if (!client) {
      return { ok: false, error: { code: "NOT_CONFIGURED", message: "Online accounts are unavailable right now." } };
    }
    const result = await updateMyProfile(client, {
      ...validated.value,
      completeOnboarding: true,
    });
    if (!isCurrentUser(userId, epoch)) {
      return { ok: false, error: { code: "NOT_AUTHENTICATED", message: "Your account changed while saving. Sign in again." } };
    }
    if (result.error || !result.profile) {
      const error = result.error ?? { code: "UNKNOWN" as const, message: "Could not save your profile right now. Try again." };
      if (error.code !== "USERNAME_TAKEN" && error.code !== "INVALID_PROFILE") {
        set({ profileError: error.message });
      }
      return { ok: false, error };
    }
    set({ profile: result.profile, profileError: null });
    return { ok: true, profile: result.profile };
  },

  refreshProfile: async () => {
    const userId = currentUserId();
    if (!userId) return;
    const epoch = accountEpoch;
    const client = await getSupabaseClient().catch(() => null);
    if (!client || !isCurrentUser(userId, epoch)) return;
    set({ profileLoading: true, profileError: null });
    const result = await ensureMyProfile(client);
    if (!isCurrentUser(userId, epoch)) return;
    set({
      profileLoading: false,
      profile: result.profile ?? get().profile,
      profileError: result.error?.message ?? null,
    });
  },

  refreshStats: async () => {
    const userId = currentUserId();
    if (!userId) return;
    const epoch = accountEpoch;
    const client = await getSupabaseClient().catch(() => null);
    if (!client || !isCurrentUser(userId, epoch)) return;
    set({ statsLoading: true, statsError: null, matchesLoading: true, matchesError: null });
    const [statsRes, matchesRes] = await Promise.all([fetchMyStats(client), fetchRecentMatches(client, userId)]);
    if (!isCurrentUser(userId, epoch)) return;
    set({
      stats: statsRes.error ? get().stats : (statsRes.stats ?? EMPTY_STATS),
      statsLoading: false,
      statsError: statsRes.error?.message ?? null,
      recentMatches: matchesRes.error ? get().recentMatches : matchesRes.matches,
      matchesLoading: false,
      matchesError: matchesRes.error?.message ?? null,
    });
  },

  refreshCloudDecks: async () => {
    const userId = currentUserId();
    if (!userId) return;
    const epoch = accountEpoch;
    const client = await getSupabaseClient().catch(() => null);
    if (!client || !isCurrentUser(userId, epoch)) return;
    set({ decksLoading: true, decksError: null });
    useDeckLibrary.getState().setCloudLoading(userId);
    const result = await fetchCloudDecks(client, userId);
    if (!isCurrentUser(userId, epoch)) return;
    if (result.error) {
      useDeckLibrary.getState().setCloudError(userId);
      set({ decksLoading: false, decksError: result.error.message });
    } else {
      useDeckLibrary.getState().setCloudDecks(userId, result.decks);
      set({ decksLoading: false, decksError: null });
    }
  },

  refreshAccount: async () => {
    const userId = currentUserId();
    if (!userId) return;
    await loadAccountOnce(userId, accountEpoch);
  },

  clearAuthError: () => set({ signInError: null, authError: null, callbackMessage: null }),

  /* Cloud deck mutations are scoped to the current account and keep local data intact. */
}));

/* ------------------------------------------------------------------ */
/* Cloud deck actions (separate exports keep the store interface tidy)  */
/* ------------------------------------------------------------------ */

export async function createCloudDeckAction(input: CreateDeckRpcInput): Promise<DeckRpcResult> {
  const userId = currentUserId();
  if (!userId) {
    return { status: "ERROR", deck: null, error: { code: "NOT_AUTHENTICATED", message: "Sign in to save cloud decks." } };
  }
  const client = await getSupabaseClient().catch(() => null);
  if (!client) {
    return { status: "ERROR", deck: null, error: { code: "NOT_CONFIGURED", message: "Online accounts are unavailable right now." } };
  }
  const result = await createCloudDeckRpc(client, input);
  if (result.deck && currentUserId() === userId) {
    useDeckLibrary.getState().upsertCloudDeck(userId, result.deck);
  }
  return result;
}

export async function saveCloudDeckAction(input: SaveDeckRpcInput): Promise<DeckRpcResult> {
  const userId = currentUserId();
  if (!userId) {
    return { status: "ERROR", deck: null, error: { code: "NOT_AUTHENTICATED", message: "Sign in to save cloud decks." } };
  }
  const client = await getSupabaseClient().catch(() => null);
  if (!client) {
    return { status: "ERROR", deck: null, error: { code: "NOT_CONFIGURED", message: "Online accounts are unavailable right now." } };
  }
  const result = await saveCloudDeckRpc(client, input);
  if (result.deck && currentUserId() === userId) {
    useDeckLibrary.getState().upsertCloudDeck(userId, result.deck);
  }
  return result;
}

export async function deleteCloudDeckAction(input: { id: string; expectedRevision: number }): Promise<DeckRpcResult> {
  const userId = currentUserId();
  if (!userId) {
    return { status: "ERROR", deck: null, error: { code: "NOT_AUTHENTICATED", message: "Sign in to manage cloud decks." } };
  }
  const client = await getSupabaseClient().catch(() => null);
  if (!client) {
    return { status: "ERROR", deck: null, error: { code: "NOT_CONFIGURED", message: "Online accounts are unavailable right now." } };
  }
  const result = await deleteCloudDeckRpc(client, input);
  if (currentUserId() === userId) {
    const library = useDeckLibrary.getState();
    if (result.status === "DELETED") library.removeCloudDeck(userId, input.id);
    // A delete conflict returns the newer cloud row: cache it so "Load latest"
    // and later saves use its current revision instead of conflicting again.
    else if (result.deck) library.upsertCloudDeck(userId, result.deck);
  }
  return result;
}

/** Test-only reset of the auth store and single-flight module state. */
export function resetAuthStoreForTests(): void {
  authSubscription?.unsubscribe();
  authSubscription = null;
  initPromise = null;
  callbackPromise = null;
  authReady = false;
  accountLoad = null;
  accountEpoch += 1;
  useDeckLibrary.getState().clearCloudDecks();
  useAuthStore.setState({
    configured: false,
    initialized: false,
    loading: true,
    signingIn: false,
    signingOut: false,
    user: null,
    session: null,
    ...IDLE_ACCOUNT,
    signInError: null,
    authError: null,
    callbackStatus: "idle",
    callbackMessage: null,
  });
}

export { cleanAuthCallbackUrl };
