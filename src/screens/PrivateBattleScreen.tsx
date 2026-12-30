import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Copy, Link2, Swords } from "lucide-react";
import { Header } from "../components/Header";
import { OnlineLoading } from "../components/OnlineMatchArtwork";
import { FactionEmblem } from "../components/battlefield/FactionEmblem";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { DeckSummary } from "../components/DeckSummary";
import { SCREEN_ART } from "../data/screenArt";
import { otherSide } from "../engine/helpers";
import { roomRequest } from "../multiplayer/client";
import { invitationUrl, onlineRoute, rememberOnlineReturn, setOnlineRoute } from "../multiplayer/onlineRoute";
import { normalizeRoomCode, ROOM_CODE, STARTER_DECK_IDS, roomTopic, type PrivateRoom, type RoomAction, type RoomPlayer } from "../multiplayer/rooms";
import { usePrivateBroadcast } from "../multiplayer/usePrivateBroadcast";
import { avatarArtworkUrl } from "../services/account";
import { deckProblem } from "../services/practiceRules";
import { isOnlineTransportReady } from "../services/supabase";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { starterDeck, useDeckLibrary } from "../store/useDeckLibrary";
import { FACTION_TITLE } from "../utils/describe";
import { QuickMatchPanel } from "./QuickMatchPanel";
import "./privateBattle.css";

const OnlineBattle = lazy(() => import("./OnlineBattleScreen").then(({ OnlineBattleScreen }) => ({ default: OnlineBattleScreen })));

export function PrivateBattleScreen() {
  const goTo = useAppStore((state) => state.goTo);
  const { initialized, user, profile, profileLoading } = useAuthStore();
  const leave = () => { setOnlineRoute(false); goTo("home"); };
  if (!isOnlineTransportReady()) return <OnlineShell><h1>Private Battles</h1><p>Online play is unavailable.</p><button type="button" className="te-action" onClick={leave}>Main Menu</button></OnlineShell>;
  if (!initialized || (user && profileLoading && !profile)) return <OnlineShell><p role="status">Restoring your session…</p></OnlineShell>;
  if (!user || !profile?.onboardingCompleted) return (
    <OnlineShell>
      <h1>Private Battles</h1>
      <p>{user ? "Set up your player profile to enter a private battle." : "Sign in with Google to enter a private battle."}</p>
      <div className="te-actions">
        <button type="button" className="te-action te-action--primary" onClick={() => {
          rememberOnlineReturn();
          goTo(user ? "onboarding" : "auth");
        }}>{user ? "Set Up Profile" : "Sign In"}</button>
        <button type="button" className="te-action te-action--quiet" onClick={leave}>Main Menu</button>
      </div>
    </OnlineShell>
  );
  return <PrivateRoomLobby key={user.id} accountId={user.id} onExit={leave} />;
}

function OnlineShell({ children }: { children: React.ReactNode }) {
  return <div className="te-shell te-private">
    <Header />
    <main className="te-shell__main">
      <section className="te-screen te-private__content">
        <AmbientEffects preset="deck" />
        {children}
      </section>
    </main>
  </div>;
}

function savedMatch(accountId: string, matchId?: string | null): string | null {
  try {
    const key = `tin-elaka.active-battle.${accountId}`;
    if (matchId === null) sessionStorage.removeItem(key);
    else if (matchId) sessionStorage.setItem(key, matchId);
    return sessionStorage.getItem(key);
  } catch { return null; }
}

function PrivateRoomLobby({ accountId, onExit }: { accountId: string; onExit: () => void }) {
  const [code, setCode] = useState(() => onlineRoute().code);
  const [room, setRoom] = useState<PrivateRoom | null>(null);
  const [matchId, setMatchId] = useState<string | null>(() => savedMatch(accountId));
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [loading, setLoading] = useState(!matchId);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [mode, setMode] = useState<"quick" | "room">(() => new URLSearchParams(window.location.search).get("matchmaking") === "1" ? "quick" : "room");
  const [searching, setSearching] = useState(false);
  const live = useRef(false);
  const serial = useRef(0);
  const actionPending = useRef(false);
  const resyncAfterAction = useRef(false);
  const currentRoom = useRef<PrivateRoom | null>(null);
  const cloudDecks = useDeckLibrary((state) => state.cloudDecks);
  const cloudOwner = useDeckLibrary((state) => state.cloudOwnerId);
  const decksLoading = useAuthStore((state) => state.decksLoading);
  const decksError = useAuthStore((state) => state.decksError);
  const refreshCloudDecks = useAuthStore((state) => state.refreshCloudDecks);
  const enterMatch = useCallback((id: string) => {
    savedMatch(accountId, id);
    setMatchId(id);
    setOnlineRoute(true);
  }, [accountId]);

  function chooseMode(next: "quick" | "room") {
    const url = new URL(window.location.href);
    if (next === "quick") url.searchParams.set("matchmaking", "1");
    else url.searchParams.delete("matchmaking");
    window.history.replaceState(window.history.state, "", url);
    setMode(next);
  }

  const request = useCallback(async (action: RoomAction, foreground = false) => {
    if (foreground && actionPending.current) return;
    if (foreground) {
      actionPending.current = true;
      setBusy(true);
      setStarting(action.action === "start");
      setNotice("");
    }
    const order = ++serial.current;
    try {
      const result = await roomRequest(accountId, action);
      if (!live.current || order !== serial.current) return;
      if (foreground || action.action === "resume") setError("");
      const nextMatch = result.matchId ?? result.room?.matchId;
      if (nextMatch) {
        enterMatch(nextMatch);
      } else if (result.room || action.action === "leave" || action.action === "resume") {
        const next = result.room ?? null;
        if (next && currentRoom.current?.id === next.id && currentRoom.current.revision > next.revision) return;
        currentRoom.current = next;
        setRoom(next);
        if (action.action !== "resume" || next) setOnlineRoute(true);
      }
    } catch (err) {
      if (live.current && order === serial.current) {
        setError(err instanceof Error ? err.message : "Could not reach the room.");
      }
    } finally {
      if (live.current && order === serial.current) setLoading(false);
      if (foreground) {
        actionPending.current = false;
        if (live.current) { setBusy(false); setStarting(false); }
      }
    }
  }, [accountId, enterMatch]);

  useEffect(() => {
    live.current = true;
    if (!matchId) void request({ action: "resume" });
    return () => { live.current = false; };
    // Initial route recovery is scoped to the account by the keyed component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const isOpen = room?.status === "READY" || room?.status === "WAITING" || room?.status === "PREPARING";
  const refresh = useCallback(() => {
    if (actionPending.current) { resyncAfterAction.current = true; return; }
    const existing = currentRoom.current;
    void request(existing ? { action: "get", roomId: existing.id } : { action: "resume" });
  }, [request]);
  useEffect(() => {
    if (!busy && resyncAfterAction.current) {
      resyncAfterAction.current = false;
      refresh();
    }
  }, [busy, refresh]);
  const connection = usePrivateBroadcast(isOpen && !matchId && room ? roomTopic(room.topicId) : null, "room_sync", refresh, retryKey);
  const expiresAt = room?.expiresAt;
  useEffect(() => {
    if (!isOpen || !expiresAt || matchId) return;
    // One request at expiry; the server controls whether the invitation is open.
    const delay = Math.max(0, Date.parse(expiresAt) - Date.now()) + 150;
    const timer = window.setTimeout(refresh, delay);
    return () => window.clearTimeout(timer);
  }, [expiresAt, isOpen, matchId, refresh]);

  const toLobby = () => {
    savedMatch(accountId, null);
    currentRoom.current = null;
    setRoom(null);
    setMatchId(null);
    setLoading(true);
    void request({ action: "resume" });
  };
  if (matchId) return <Suspense fallback={<OnlineLoading title="Preparing the battlefield" />}>
    <OnlineBattle key={matchId} accountId={accountId} matchId={matchId} onReturn={toLobby} onExit={() => {
      savedMatch(accountId, null);
      onExit();
    }} />
  </Suspense>;

  const me = room?.players.find((player) => player.userId === accountId);
  const rival = room?.players.find((player) => player.userId !== accountId);
  const isHost = room?.hostId === accountId;
  const starter = me ? starterDeck(me.faction, "V3") : null;
  const deckChoices = me && starter
    ? [{ ...starter, id: STARTER_DECK_IDS[me.faction] }, ...(cloudOwner === accountId ? cloudDecks : [])
      .filter((deck) => deck.faction === me.faction && !deckProblem(deck.cards, me.faction, "V3"))] : [];
  const selected = deckChoices.find((deck) => deck.id === me?.deckId);
  const staleDeck = Boolean(selected && (selected.revision ?? null) !== me?.deckRevision);

  async function copy(value: string, message: string) {
    try { await navigator.clipboard.writeText(value); setNotice(message); }
    catch { setNotice("Copy is unavailable here. The room code is shown above."); }
  }

  return <OnlineShell>
    <div className="te-page-heading">
      <h1 tabIndex={-1}>Play Online</h1>
      {room && isOpen && <p role="status">{starting ? "Starting battle…" : room.status === "WAITING" ? "Waiting for an opponent" :
        room.status === "READY" ? isHost ? "Both players are ready" : "Waiting for the host to start" : "Choose your decks and ready up"}</p>}
    </div>
    {error && <p className="te-error" role="alert">{error}</p>}
    {loading && <p role="status">Checking for an active battle…</p>}
    {!loading && !isOpen && <nav className="te-actions te-private__modes" aria-label="Online mode">
      <button type="button" className="te-action" aria-pressed={mode === "room"} disabled={searching} onClick={() => chooseMode("room")}>Private Room</button>
      <button type="button" className="te-action" aria-pressed={mode === "quick"} onClick={() => chooseMode("quick")}>Quick Match</button>
    </nav>}
    {!loading && !isOpen && mode === "quick" && <QuickMatchPanel accountId={accountId} onMatch={enterMatch} onSearching={setSearching} />}
    {!loading && mode === "room" && (!room || !isOpen) && <div className="te-private__entry">
      {room && <p role="status">{room.status === "EXPIRED" ? "This invitation has expired." : "The host closed the room."}</p>}
      <button type="button" className="te-action te-action--primary" disabled={busy}
        onClick={() => void request({ action: "create" }, true)}><Swords size={18} aria-hidden="true" /> Create Room</button>
      <form onSubmit={(event) => { event.preventDefault(); void request({ action: "join", code }, true); }}>
        <label htmlFor="room-code">Room code</label>
        <div className="te-actions">
          <input id="room-code" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={6}
            value={code} onChange={(event) => setCode(normalizeRoomCode(event.target.value))} />
          <button type="submit" className="te-action" disabled={busy || !ROOM_CODE.test(code)}>Join Room</button>
        </div>
      </form>
    </div>}
    {room && isOpen && me && <div className="te-private__room" data-faction={me.faction}>
      <div className="te-private__invite">
        <div><span>Room code</span><strong>{room.code}</strong></div>
        <div className="te-actions">
          <button type="button" className="te-action" onClick={() => void copy(room.code, "Room code copied.")}><Copy size={16} aria-hidden="true" /> Copy Code</button>
          <button type="button" className="te-action" onClick={() => void copy(invitationUrl(room.code), "Invitation link copied.")}><Link2 size={16} aria-hidden="true" /> Copy Link</button>
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className="te-private__seats">
        <RoomSeat player={me} faction={me.faction} label="You" />
        <RoomSeat player={rival} faction={rival?.faction ?? otherSide(me.faction)} label="Opponent" />
      </div>
      <div className="te-private__selection">
        <fieldset disabled={busy || me.ready || rival?.ready}>
          <legend>Faction</legend>
          <div className="te-actions">
            {(["GUARDIAN", "SHADOW"] as const).map((side) => <button key={side} type="button" className="te-action"
              aria-pressed={side === me.faction} onClick={() => void request({ action: "faction", roomId: room.id, side }, true)}>
              <FactionEmblem side={side} /> {FACTION_TITLE[side]}
            </button>)}
          </div>
        </fieldset>
        <label htmlFor="room-deck">Your deck</label>
        <select id="room-deck" disabled={busy} value={selected?.id ?? ""}
          onChange={(event) => {
            const deck = deckChoices.find((item) => item.id === event.target.value);
            if (deck) void request({ action: "deck", roomId: room.id, side: me.faction,
              deckId: deck.id, deckRevision: deck.revision ?? null }, true);
          }}>
          <option value="" disabled>Choose a deck</option>
          {deckChoices.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
        </select>
        {staleDeck && selected && <button type="button" className="te-action" disabled={busy}
          onClick={() => void request({ action: "deck", roomId: room.id, side: me.faction,
            deckId: selected.id, deckRevision: selected.revision ?? null }, true)}>Use Updated Deck</button>}
        {decksLoading && <p role="status">Loading saved decks…</p>}
        {decksError && <button type="button" className="te-action te-action--quiet" onClick={() => void refreshCloudDecks()}>Retry saved decks</button>}
        {selected && <details><summary>View your Echoes</summary><DeckSummary cards={selected.cards} side={me.faction} rules="V3" /></details>}
      </div>
      <div className="te-actions">
        <button type="button" className="te-action" disabled={busy || (!me.ready && (!selected || !rival || staleDeck))}
          onClick={() => void request({ action: "ready", roomId: room.id, ready: !me.ready }, true)}>
          {me.ready ? "Cancel Ready" : "Ready"}
        </button>
        {isHost && <button type="button" className="te-action te-action--primary" disabled={busy || room.status !== "READY"}
          onClick={() => void request({ action: "start", roomId: room.id }, true)}>Start Battle</button>}
        <button type="button" className="te-action te-action--quiet" disabled={busy}
          onClick={() => void request({ action: "leave", roomId: room.id }, true)}>Leave Room</button>
        <button type="button" className="te-action te-action--quiet" disabled={busy} onClick={refresh}>Refresh Room</button>
      </div>
    </div>}
    {(error || (isOpen && connection === "disconnected")) && <div className="te-actions">
      {isOpen && connection === "disconnected" && <span role="status">Lobby updates disconnected.</span>}
      <button type="button" className="te-action" disabled={busy} onClick={() => {
        setError(""); setRetryKey((key) => key + 1); refresh();
      }}>Retry Connection</button>
    </div>}
    <div className="te-actions"><button type="button" className="te-action te-action--quiet" onClick={onExit}>Main Menu</button></div>
  </OnlineShell>;
}

function RoomSeat({ player, faction, label }: { player?: RoomPlayer; faction: RoomPlayer["faction"]; label: string }) {
  const avatar = avatarArtworkUrl(player?.avatarAssetId, faction);
  return <article className="te-private__seat" data-faction={faction}>
    <img className="te-private__seat-art" src={SCREEN_ART.faction[faction]} alt="" />
    <div className="te-private__seat-person">
      {avatar ? <img className="te-private__avatar" src={avatar} alt="" /> : <FactionEmblem side={faction} />}
      <div><small>{label} · {FACTION_TITLE[faction]}</small>
        <h2>{player?.displayName ?? "Open seat"}</h2>
        {player && <span>@{player.username}</span>}
      </div>
    </div>
    <div className="te-private__seat-deck"><span>{player?.deckName ?? (player ? "Choosing a deck" : "Share an invitation")}</span>
      {player?.ready && <strong>Ready</strong>}
    </div>
  </article>;
}
