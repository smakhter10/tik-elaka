import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { Side } from "../engine/types";
import { FactionEmblem } from "../components/battlefield/FactionEmblem";
import { queueRequest } from "../multiplayer/client";
import { reconnectDelay } from "../multiplayer/timing";
import type { QueueAction, QueueEntry } from "../multiplayer/queue";
import { STARTER_DECK_IDS } from "../multiplayer/rooms";
import { usePrivateBroadcast } from "../multiplayer/usePrivateBroadcast";
import { deckProblem } from "../services/practiceRules";
import { useAppStore } from "../store/useAppStore";
import { starterDeck, useDeckLibrary } from "../store/useDeckLibrary";
import { FACTION_TITLE } from "../utils/describe";

export function QuickMatchPanel({ accountId, onMatch, onSearching }: {
  accountId: string;
  onMatch: (id: string) => void;
  onSearching: (searching: boolean) => void;
}) {
  const defaultSide = useAppStore((state) => state.prefs.faction);
  const [side, setSide] = useState<Side>(defaultSide);
  const [deckId, setDeckId] = useState("");
  const [entry, setEntry] = useState<QueueEntry | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [found, setFound] = useState<string | null>(null);
  const running = useRef(false);
  const active = useRef(false);
  const receivedAt = useRef(0);
  const library = useDeckLibrary((state) => state.cloudDecks);
  const owner = useDeckLibrary((state) => state.cloudOwnerId);
  const choices = [{ ...starterDeck(side, "V3"), id: STARTER_DECK_IDS[side] },
    ...(owner === accountId ? library.filter((deck) => deck.faction === side && !deckProblem(deck.cards, side, "V3")) : [])];
  const chosen = choices.find((deck) => deck.id === deckId) ?? choices[0]!;

  const request = useCallback(async (action: QueueAction) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      const result = await queueRequest(accountId, action);
      if (!active.current) return false;
      setError("");
      setFound(result.matchId ?? null);
      const value = result.entry ?? null;
      receivedAt.current = Date.now();
      setEntry(value);
      if (value) {
        setSide(value.side);
        setDeckId(value.deckId);
      }
      return !result.matchId;
    } catch (error) {
      if (active.current) setError(error instanceof Error ? error.message : "Could not reach matchmaking.");
      return false;
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }, [accountId]);

  useEffect(() => {
    active.current = true;
    void request({ action: "status" });
    return () => { active.current = false; };
  }, [request]);
  useEffect(() => {
    onSearching(!!entry || !!found || busy);
    return () => onSearching(false);
  }, [entry, found, busy, onSearching]);
  useEffect(() => {
    if (!found) return;
    const timer = window.setTimeout(() => onMatch(found), 180);
    return () => window.clearTimeout(timer);
  }, [found, onMatch]);

  usePrivateBroadcast(entry && !found ? `queue:${accountId}` : null,
    "queue_sync", () => void request({ action: "status" }));
  const expiry = entry?.expiresAt;
  const queuedAt = entry?.queuedAt;
  const serverTime = entry?.serverTime;
  useEffect(() => {
    if (!expiry || !queuedAt || !serverTime || found) return;
    const base = Date.parse(serverTime);
    const mark = receivedAt.current;
    const update = () => setElapsed(Math.max(0, Math.floor((base - Date.parse(queuedAt) + Date.now() - mark) / 1000)));
    update();
    const ticker = window.setInterval(update, 1000);
    const leaseLeft = Date.parse(expiry) - base;
    const timer = window.setTimeout(() => void request({ action: "renew" }), Math.max(1000, leaseLeft / 2));
    return () => { window.clearInterval(ticker); window.clearTimeout(timer); };
  }, [expiry, queuedAt, serverTime, found, request]);
  useEffect(() => {
    if (!queuedAt || found || error) return;
    const poll = window.setInterval(() => { if (navigator.onLine) void request({ action: "status" }); }, 3000);
    return () => window.clearInterval(poll);
  }, [queuedAt, found, error, request]);
  // Recover a missed match notification and renew a live lease after a reconnect.
  useEffect(() => {
    if (!entry || found || !error) return;
    let active = true;
    let attempt = 0;
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (navigator.onLine) await request({ action: "renew" });
        if (active && ++attempt < 6) schedule();
      }, reconnectDelay(attempt));
    };
    schedule();
    return () => { active = false; window.clearTimeout(timer); };
  }, [entry, found, error, request]);

  if (found) return <p className="te-queue-status" role="status">Opponent found. Opening battlefield…</p>;
  return <section className="te-private__selection te-queue" aria-label="Quick Match" data-faction={side}>
    <h2>Quick Match</h2>
    {error && <p className="te-error" role="alert">{error}</p>}
    {entry ? <>
      <div className="te-queue-status">
        <Search className="te-queue__search" aria-hidden="true" />
        <div><strong role="status">{error ? "Reconnecting to matchmaking" : "Searching for an opponent"}</strong>
          <span>{FACTION_TITLE[entry.side]} · {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
        </div>
      </div>
      <div className="te-actions">
        <button type="button" className="te-action" disabled={busy} onClick={() => void request({ action: "cancel" })}>Cancel Search</button>
        {elapsed >= 30 && <>
          <button type="button" className="te-action te-action--quiet" disabled={busy} onClick={() => {
            const next = entry.side === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
            void request({ action: "cancel" }).then((cancelled) => {
              if (cancelled) { setSide(next); setDeckId(""); }
            });
          }}>Change Faction</button>
        </>}
      </div>
    </> : <>
      <fieldset disabled={busy}>
        <legend>Faction</legend>
        <div className="te-actions">
          {(["GUARDIAN", "SHADOW"] as const).map((faction) => <button key={faction} type="button" className="te-action"
            aria-pressed={faction === side} onClick={() => { setSide(faction); setDeckId(""); }}>
            <FactionEmblem side={faction} />{FACTION_TITLE[faction]}
          </button>)}
        </div>
      </fieldset>
      <label htmlFor="quick-deck">Your deck</label>
      <select id="quick-deck" value={chosen.id} disabled={busy} onChange={(event) => setDeckId(event.target.value)}>
        {choices.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
      </select>
      <div className="te-actions">
        <button type="button" className="te-action te-action--primary" disabled={busy} onClick={() => {
          void request({ action: "join", side, deckId: chosen.id, deckRevision: chosen.revision ?? null });
        }}>Find Match</button>
      </div>
    </>}
  </section>;
}
