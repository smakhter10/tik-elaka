import { useMemo } from "react";
import { useAppStore } from "../store/useAppStore";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { CHARACTERS, STARTER_DECK, getCardDefinition } from "../data/index";
import { isValidDeck } from "../data/validate";
import type { Side } from "../engine/types";
import { SIDE_LABEL, describeEffects } from "../utils/describe";
import { Inspector } from "../components/Inspector";
import { Modal } from "../components/Modal";

const FACTIONS: Side[] = ["GUARDIAN", "SHADOW"];

export function DeckBuilderScreen() {
  const prefs = useAppStore((s) => s.prefs);
  const decks = useAppStore((s) => s.decks);
  const hasActiveMatch = useAppStore((s) => s.hasActiveMatch);
  const inspector = useAppStore((s) => s.inspector);
  const setFaction = useAppStore((s) => s.setFaction);
  const addCardToDeck = useAppStore((s) => s.addCardToDeck);
  const removeCardFromDeck = useAppStore((s) => s.removeCardFromDeck);
  const resetDeckToStarter = useAppStore((s) => s.resetDeckToStarter);
  const clearDeck = useAppStore((s) => s.clearDeck);
  const inspect = useAppStore((s) => s.inspect);
  const startMatch = useAppStore((s) => s.startMatch);
  const goTo = useAppStore((s) => s.goTo);

  const isDesktop = useMediaQuery("(min-width: 1280px)");
  const side = prefs.faction;
  const deck = decks[side];
  const deckValid = isValidDeck(deck);
  const deckFull = deck.length >= 12;

  const costCurve = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const id of deck) {
      const def = getCardDefinition(id);
      if (!def) continue;
      counts[def.energy] = (counts[def.energy] ?? 0) + 1;
    }
    return [1, 2, 3, 4, 5, 6].map((cost) => ({ cost, count: counts[cost] ?? 0 }));
  }, [deck]);

  const isStarter = useMemo(() => {
    if (deck.length !== STARTER_DECK.length) return false;
    const set = new Set(deck);
    return STARTER_DECK.every((id) => set.has(id));
  }, [deck]);

  return (
    <div className="space-y-5">
      <section className="panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-stone-900">Deck Builder</h1>
            <p className="mt-1 max-w-2xl text-sm text-stone-600">
              All 36 Echoes are unlocked. A deck needs exactly 12 distinct identities — no
              duplicates. Both factions can use any Echo. Decks are saved in this browser only when
              they are valid.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => goTo("home")}>
              Back to Home
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={startMatch}
              disabled={!deckValid}
              data-testid="deck-start-match"
            >
              Start Practice Match
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-stone-500">
            Editing deck for
          </span>
          <div role="group" aria-label="Deck faction" className="inline-flex rounded-lg border border-stone-300 bg-white p-0.5">
            {FACTIONS.map((f) => {
              const active = side === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFaction(f)}
                  disabled={hasActiveMatch && !active}
                  aria-pressed={active}
                  data-testid={`deck-faction-${f}`}
                  className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? f === "GUARDIAN"
                        ? "bg-emerald-700 text-white"
                        : "bg-violet-700 text-white"
                      : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {SIDE_LABEL[f]}
                </button>
              );
            })}
          </div>
          <span
            data-testid="deck-count"
            className={`badge ${
              deckValid
                ? "bg-emerald-100 text-emerald-900"
                : "bg-amber-100 text-amber-900"
            }`}
          >
            {deck.length}/12 {deckValid ? "· Ready" : "· Incomplete"}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={resetDeckToStarter}
            data-testid="reset-starter"
          >
            Use Starter Deck
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={clearDeck}
            data-testid="clear-deck"
          >
            Clear
          </button>
          {isStarter ? (
            <span className="text-xs text-stone-500">Currently the approved starter deck.</span>
          ) : null}
        </div>
        {hasActiveMatch ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            A match is in progress. Deck changes apply to your next match; faction cannot be
            switched until the current match ends.
          </p>
        ) : null}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <section aria-labelledby="your-deck-heading" className="panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="your-deck-heading" className="text-lg font-bold text-stone-900">
                Your {SIDE_LABEL[side]} deck
              </h2>
              <div className="flex flex-wrap items-center gap-1 text-[11px] text-stone-600">
                <span className="font-semibold uppercase tracking-wide text-stone-500">Costs:</span>
                {costCurve.map(({ cost, count }) => (
                  <span
                    key={cost}
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      count > 0 ? "bg-stone-200 text-stone-800" : "bg-stone-100 text-stone-400"
                    }`}
                  >
                    {cost}: {count}
                  </span>
                ))}
              </div>
            </div>

            {deck.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-stone-300 px-3 py-6 text-center text-sm text-stone-500">
                Your deck is empty. Add Echoes from the pool below, or use the starter deck.
              </p>
            ) : (
              <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="deck-list">
                {deck.map((id, index) => {
                  const def = getCardDefinition(id);
                  if (!def) return null;
                  return (
                    <li
                      key={id}
                      data-testid={`deck-card-${id}`}
                      className="flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-2 py-1.5"
                    >
                      <span className="w-4 text-right text-[11px] font-bold text-stone-400">
                        {index + 1}
                      </span>
                      <span className="rounded bg-stone-900 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        {def.energy}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-900">
                        {def.name}
                      </span>
                      <span className="text-[11px] font-semibold text-stone-500">
                        {def.power}/{def.hp}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm px-1.5"
                        onClick={() => removeCardFromDeck(id)}
                        aria-label={`Remove ${def.name} from deck`}
                        data-testid={`deck-remove-${id}`}
                      >
                        ✕
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section aria-labelledby="pool-heading" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <h2 id="pool-heading" className="text-lg font-bold text-stone-900">
                Echo pool — all 36 characters
              </h2>
              <span className="text-xs text-stone-500">
                Select Details to inspect; Add / Remove to edit your deck.
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CHARACTERS.map((def) => {
                const inDeck = deck.includes(def.id);
                return (
                  <article
                    key={def.id}
                    data-testid={`pool-card-${def.id}`}
                    className={`panel flex flex-col gap-2 p-3 ${
                      inDeck ? "border-emerald-600 ring-1 ring-emerald-600" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded bg-stone-900 px-1.5 py-0.5 text-xs font-bold text-white"
                            title="Energy cost"
                          >
                            {def.energy}
                          </span>
                          <h3 className="truncate text-sm font-extrabold text-stone-900">
                            {def.name}
                          </h3>
                          {inDeck ? (
                            <span className="badge bg-emerald-100 text-emerald-900">In deck</span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-stone-500" title={def.inspiration}>
                          {def.id} · {def.inspiration}
                        </p>
                      </div>
                      <div className="shrink-0 text-right text-[11px] font-bold leading-4 text-stone-700">
                        <div title="Power">⚔ {def.power}</div>
                        <div title="HP">♥ {def.hp}</div>
                      </div>
                    </div>
                    <p className="text-xs leading-snug text-stone-700">
                      <span className="font-semibold text-stone-900">{def.ability.name}:</span>{" "}
                      {describeEffects(def.ability.effects)}
                    </p>
                    <div className="mt-auto flex gap-2 pt-1">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm flex-1"
                        onClick={() => inspect({ kind: "card", definitionId: def.id })}
                        aria-label={`Details for ${def.name}`}
                        data-testid={`details-${def.id}`}
                      >
                        Details
                      </button>
                      {inDeck ? (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm flex-1"
                          onClick={() => removeCardFromDeck(def.id)}
                          data-testid={`remove-${def.id}`}
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm flex-1"
                          onClick={() => addCardToDeck(def.id)}
                          disabled={deckFull}
                          data-testid={`add-${def.id}`}
                        >
                          {deckFull ? "Deck full" : "Add"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="hidden xl:block" aria-label="Card inspector">
          <div className="panel sticky top-4 p-4">
            <h2 className="section-title mb-3">Inspector</h2>
            {inspector ? (
              <Inspector target={inspector} view={null} />
            ) : (
              <p className="text-sm text-stone-500">
                Select <strong>Details</strong> on any Echo to inspect its stats and ability here.
              </p>
            )}
          </div>
        </aside>
      </div>

      {!isDesktop && inspector ? (
        <Modal titleId="deck-inspector-title" title="Echo details" onClose={() => inspect(null)} testId="inspector-modal">
          <Inspector target={inspector} view={null} />
        </Modal>
      ) : null}
    </div>
  );
}
