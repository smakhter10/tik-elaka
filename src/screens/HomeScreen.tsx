import { useAppStore } from "../store/useAppStore";
import type { Side } from "../engine/types";
import { isValidDeck } from "../data/validate";
import { FACTION_BLURB, FACTION_TITLE, SIDE_LABEL } from "../utils/describe";

const FACTIONS: Side[] = ["GUARDIAN", "SHADOW"];

const FACTION_STYLE: Record<Side, string> = {
  GUARDIAN: "border-emerald-600 bg-emerald-50/80 hover:bg-emerald-50",
  SHADOW: "border-violet-600 bg-violet-50/80 hover:bg-violet-50",
};

const FACTION_BADGE: Record<Side, string> = {
  GUARDIAN: "bg-emerald-700 text-white",
  SHADOW: "bg-violet-700 text-white",
};

export function HomeScreen() {
  const prefs = useAppStore((s) => s.prefs);
  const decks = useAppStore((s) => s.decks);
  const hasActiveMatch = useAppStore((s) => s.hasActiveMatch);
  const matchTurn = useAppStore((s) => s.matchTurn);
  const errorMessage = useAppStore((s) => s.errorMessage);
  const setFaction = useAppStore((s) => s.setFaction);
  const setTimerEnabled = useAppStore((s) => s.setTimerEnabled);
  const setMirrorDeck = useAppStore((s) => s.setMirrorDeck);
  const resetDeckToStarter = useAppStore((s) => s.resetDeckToStarter);
  const startMatch = useAppStore((s) => s.startMatch);
  const goTo = useAppStore((s) => s.goTo);
  const dismissError = useAppStore((s) => s.dismissError);

  const deck = decks[prefs.faction];
  const deckValid = isValidDeck(deck);

  return (
    <div className="space-y-6">
      <section className="panel overflow-hidden">
        <div className="bg-gradient-to-br from-stone-900 via-stone-800 to-emerald-950 px-6 py-8 text-stone-100 sm:px-10">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
            Season One — The Awakening
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
            Tin Elaka
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-stone-300 sm:text-base">
            A quick, strategic card battle in a mythical Bangladesh. Alokjoti and Chhayabahini
            fight for control of three locations over six turns. Queue your Echoes in secret,
            unlock their abilities, and claim at least two lanes before the final bell.
          </p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-stone-200">
            <span className="rounded-full bg-white/10 px-3 py-1">36 Echoes</span>
            <span className="rounded-full bg-white/10 px-3 py-1">18 Locations</span>
            <span className="rounded-full bg-white/10 px-3 py-1">6 Turns</span>
            <span className="rounded-full bg-white/10 px-3 py-1">12-card decks</span>
            <span className="rounded-full bg-white/10 px-3 py-1">Practice vs Normal bot</span>
          </div>
        </div>
      </section>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span>{errorMessage}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismissError}>
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section aria-labelledby="faction-heading" className="panel p-5">
          <h2 id="faction-heading" className="text-lg font-bold text-stone-900">
            1. Choose your faction
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Both factions share the same 36 Echo identities and identical rules. Your faction
            decides which side of the board you command.
          </p>
          {hasActiveMatch ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              A match is in progress. Finish or concede it before switching factions.
            </p>
          ) : null}
          <div
            role="radiogroup"
            aria-labelledby="faction-heading"
            className="mt-4 grid gap-3 sm:grid-cols-2"
          >
            {FACTIONS.map((side) => {
              const selected = prefs.faction === side;
              const sideDeck = decks[side];
              return (
                <button
                  key={side}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`faction-${side}`}
                  disabled={hasActiveMatch && !selected}
                  onClick={() => setFaction(side)}
                  className={`rounded-xl border-2 p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? `${FACTION_STYLE[side]} ring-2 ring-stone-900 ring-offset-2`
                      : "border-stone-300 bg-white hover:bg-stone-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`badge ${FACTION_BADGE[side]}`}>{SIDE_LABEL[side]}</span>
                    {selected ? (
                      <span className="badge bg-stone-900 text-white">Selected</span>
                    ) : null}
                  </div>
                  <div className="mt-2 text-lg font-extrabold text-stone-900">
                    {FACTION_TITLE[side]}
                  </div>
                  <p className="mt-1 text-xs leading-snug text-stone-600">
                    {FACTION_BLURB[side]}
                  </p>
                  <p className="mt-3 text-xs font-semibold text-stone-700">
                    Deck: {sideDeck.length}/12 {isValidDeck(sideDeck) ? "ready" : "incomplete"}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="mt-5 rounded-xl border border-stone-200 bg-stone-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-stone-900">
                  Your {SIDE_LABEL[prefs.faction]} deck
                </h3>
                <p className="text-xs text-stone-600">
                  {deckValid
                    ? "12 distinct Echoes — ready for battle."
                    : `${deck.length}/12 cards — a deck needs exactly 12 distinct Echoes.`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={resetDeckToStarter}
                  data-testid="home-starter-deck"
                >
                  Use Starter Deck
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => goTo("deck")}
                  data-testid="open-deck-builder"
                >
                  Edit Deck
                </button>
              </div>
            </div>
          </div>
        </section>

        <div className="space-y-6">
          <section aria-labelledby="settings-heading" className="panel p-5">
            <h2 id="settings-heading" className="text-lg font-bold text-stone-900">
              2. Practice settings
            </h2>
            <div className="mt-3 space-y-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-stone-200 bg-white p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                  checked={prefs.timerEnabled}
                  onChange={(e) => setTimerEnabled(e.target.checked)}
                  data-testid="timer-toggle"
                />
                <span>
                  <span className="block text-sm font-semibold text-stone-900">
                    Optional 25-second planning timer
                  </span>
                  <span className="block text-xs leading-snug text-stone-600">
                    Practice starts untimed. When enabled, the timer runs only while you plan. On
                    timeout your current queue is committed, or you pass if it is empty.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-stone-200 bg-white p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                  checked={prefs.mirrorDeck}
                  onChange={(e) => setMirrorDeck(e.target.checked)}
                  data-testid="mirror-toggle"
                />
                <span>
                  <span className="block text-sm font-semibold text-stone-900">
                    Opponent mirrors your deck
                  </span>
                  <span className="block text-xs leading-snug text-stone-600">
                    By default the Normal bot plays the approved 12-card starter deck. Enable this
                    to have it use the same deck as you (the starter deck is always the baseline).
                  </span>
                </span>
              </label>
            </div>
          </section>

          <section aria-labelledby="start-heading" className="panel p-5">
            <h2 id="start-heading" className="text-lg font-bold text-stone-900">
              3. Enter the battlefield
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              You command <strong>{SIDE_LABEL[prefs.faction]}</strong> ({FACTION_TITLE[prefs.faction]}).
              The Normal bot commands {prefs.faction === "GUARDIAN" ? "Shadow" : "Guardian"}.
            </p>
            {!deckValid ? (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                Your deck is incomplete ({deck.length}/12). Edit it in the Deck Builder to unlock
                the battlefield.
              </p>
            ) : null}
            <div className="mt-4 flex flex-col gap-2">
              {hasActiveMatch ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary px-4 py-3 text-base"
                    onClick={() => goTo("battle")}
                    data-testid="resume-match"
                  >
                    Resume Match{matchTurn !== null ? ` (Turn ${matchTurn})` : ""}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={startMatch}
                    data-testid="start-match"
                  >
                    Start New Match
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary px-4 py-3 text-base"
                  onClick={startMatch}
                  disabled={!deckValid}
                  data-testid="start-match"
                >
                  Start Practice Match
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => goTo("howto")}
              >
                How to Play
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
