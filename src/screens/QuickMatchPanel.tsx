import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { Side } from "../engine/types";
import { queueRequest } from "../multiplayer/client";
import { reconnectDelay } from "../multiplayer/timing";
import type { QueueAction, QueueEntry } from "../multiplayer/queue";
import { STARTER_DECK_IDS } from "../multiplayer/rooms";
import { usePrivateBroadcast } from "../multiplayer/usePrivateBroadcast";
import { deckProblem } from "../services/practiceRules";
import { starterDeck, useDeckLibrary } from "../store/useDeckLibrary";
import { FACTION_TITLE } from "../utils/describe";

const FACTIONS = ["GUARDIAN", "SHADOW"] as const;

export function QuickMatchPanel({ accountId, onMatch, onSearching }: {
  accountId: string;
  onMatch: (id: string) => void;
  onSearching: (searching: boolean) => void;
}) {
  const [deckIds, setDeckIds] = useState<Record<Side, string>>(STARTER_DECK_IDS);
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
  const decks = FACTIONS.map((side) => {
    const starter = { ...starterDeck(side, "V3"), id: STARTER_DECK_IDS[side] };
    const options = [starter, ...(owner === accountId ? library.filter((deck) =>
      deck.faction === side && !deckProblem(deck.cards, side, "V3")) : [])];
    const selected = options.find((deck) => deck.id === deckIds[side]) ?? starter;
    return { side, options, choice: { deckId: selected.id, deckRevision: selected.revision ?? null } };
  });

  const request = useCallback(async (action: QueueAction) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const result = await queueRequest(accountId, action);
      if (!active.current) return;
      setError("");
      setFound(result.matchId ?? null);
      const value = result.entry ?? null;
      receivedAt.current = Date.now();
      setEntry(value);
    } catch (error) {
      if (active.current) setError(error instanceof Error ? error.message : "Could not reach matchmaking.");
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
    if (found) onMatch(found);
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

  if (found) return <p className="te-private__panel te-queue-status" role="status">Match found. Loading players…</p>;
  return <section className="te-private__panel te-queue" aria-label="Quick Match">
    {error && <p className="te-error" role="alert">{error}</p>}
    {entry ? <>
      <div className="te-queue-status">
        <Search className="te-queue__search" aria-hidden="true" />
        <div><strong role="status">{error ? "Reconnecting to matchmaking" : "Searching for an opponent"}</strong>
          <span>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
        </div>
      </div>
      <div className="te-actions">
        <button type="button" className="te-action" disabled={busy} onClick={() => void request({ action: "cancel" })}>Cancel Search</button>
      </div>
    </> : <>
      <p className="te-queue__description">Your faction is assigned at random when a match is found.</p>
      <div className="te-queue__launch">
        <button type="button" className="te-action te-action--primary" disabled={busy} onClick={() => {
          void request({ action: "join", decks: Object.fromEntries(decks.map(({ side, choice }) => [side, choice])) });
        }}>Find Match</button>
      </div>
      {decks.some(({ options }) => options.length > 1) && <details className="te-queue__decks">
        <summary>Decks by faction</summary>
        <div className="te-queue__deck-options">
          {decks.map(({ side, options, choice }) => <div key={side} className="te-private__deck">
            <label htmlFor={`quick-deck-${side}`}>{FACTION_TITLE[side]} deck</label>
            <select id={`quick-deck-${side}`} value={choice.deckId} disabled={busy} onChange={(event) => {
              const id = event.target.value;
              setDeckIds((current) => ({ ...current, [side]: id }));
            }}>
              {options.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
            </select>
          </div>)}
        </div>
      </details>}
    </>}
  </section>;
}
