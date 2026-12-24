import { playUiSound } from "../audio/gameAudioBinding";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Check, Minus, Plus, Search, Trash2, X } from "lucide-react";
import { CardBack, CardDetailModal, CharacterCard } from "../components/cards";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { cardDataForDefinitionId, characterCardData } from "../components/battlefield/battlefieldData";
import { CHARACTERS } from "../data/index";
import { V3_CHARACTERS, getCharacterIdentity, getFactionCardDefinition } from "../data/combatV3";
import { deckProblem, practiceRules } from "../services/practiceRules";
import { DeckSummary } from "../components/DeckSummary";
import { Modal } from "../components/Modal";
import { useAppStore } from "../store/useAppStore";
import { STARTER, starterDeck, useDeckLibrary, type SavedDeck } from "../store/useDeckLibrary";
import type { CardDefinition, Side, V3CardDefinition } from "../engine/types";

type Sort = "name" | "energy" | "attack" | "hp";
const editorQuery = "(max-width: 750px), (max-height: 500px) and (orientation: landscape)";
function watchEditorSize(onChange: () => void) {
  const query = window.matchMedia(editorQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const smallEditor = () => window.matchMedia(editorQuery).matches;

const CollectionPortrait = memo(function CollectionPortrait({ definition, faction, lazy, onInspect }: {
  definition: CardDefinition | V3CardDefinition;
  faction: Side;
  lazy: boolean;
  onInspect: (id: string) => void;
}) {
  const data = characterCardData(definition, faction);
  return <CharacterCard {...data} lazyArtwork={lazy} deferNameFit
    onSelect={() => onInspect(data.id)} testId={`details-${data.id}`} />;
});

export function DeckBuilderScreen({ onReturnToSetup }: { onReturnToSetup?: () => void }) {
  const side = useAppStore((s) => s.prefs.faction);
  const setFaction = useAppStore((s) => s.setFaction);
  const startMatch = useAppStore((s) => s.startMatch);
  const active = useAppStore((s) => s.hasActiveMatch);
  const error = useAppStore((s) => s.errorMessage);
  const { decks, selected, save, remove, select } = useDeckLibrary();
  const rules = practiceRules();
  const starter = starterDeck(side, rules);
  const initial = decks.find((deck) => deck.id === selected[side]);
  const [editingId, setEditingId] = useState(initial?.id);
  const [name, setName] = useState(initial?.name ?? "");
  const [cards, setCards] = useState<string[]>(initial?.cards ?? [...starter.cards]);
  const [preview, setPreview] = useState<Side>(side);
  const [search, setSearch] = useState("");
  const [energy, setEnergy] = useState("");
  const [ability, setAbility] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [inspected, setInspected] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SavedDeck | null>(null);
  const [notice, setNotice] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState<SavedDeck | "new" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const compact = useSyncExternalStore(watchEditorSize, smallEditor, () => false);
  const heading = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const container = layout.current;
    if (compact || !container) return;
    const sizeEditor = () => {
      const top = Math.ceil(container.getBoundingClientRect().top + window.scrollY);
      container.style.setProperty("--deck-start-y", `${top}px`);
    };
    sizeEditor();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sizeEditor) : undefined;
    if (heading.current) observer?.observe(heading.current);
    window.addEventListener("resize", sizeEditor);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sizeEditor);
      container.style.removeProperty("--deck-start-y");
    };
  }, [compact]);
  const problem = deckProblem(cards, side, rules);
  const valid = !problem;
  const saved = decks.find((deck) => deck.id === editingId);
  const clean = !!saved && saved.name === name.trim() && saved.cards.join("/") === cards.join("/");
  const dirty = saved ? !clean : name.length > 0 || cards.join("/") !== starter.cards.join("/");
  const detail = inspected ? cardDataForDefinitionId(inspected, preview, rules) : null;
  const filterCount = Number(!!energy) + Number(!!ability) + Number(sort !== "name");
  const canSave = valid && !!name.trim() && !clean;
  const deckStatus = `${cards.length}/12 · ${valid ? "Ready" : rules ? "Needs changes" : "Incomplete"}`;
  const saveHint = new Set(cards).size !== cards.length ? "Remove duplicate Echoes." :
    !valid ? (rules ? problem : "Add 12 distinct Echoes to save or practice.") :
    clean ? "Saved." : !name.trim() ? "Enter a deck name to save." : "Unsaved changes.";
  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const pool = rules ? V3_CHARACTERS.filter((card) => card.faction === preview) : CHARACTERS;
    return pool.map((def) => {
      const id = "identityId" in def ? def.identityId : def.id;
      return { def, id, name: getCharacterIdentity(id)?.name ?? id };
    }).filter(({ def, name }) => {
      if (!name.toLocaleLowerCase().includes(query) || (energy && def.energy !== Number(energy))) return false;
      if (!ability) return true;
      const effect = def.ability;
      return "timings" in effect ? effect.timings.some((timing) => timing === (ability === "COMBAT" ? "COMBAT_START" : ability)) :
        ability === "COMBAT" ? !!effect.combatBonuses?.length : effect.trigger === ability && !!effect.effects.length;
    }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : a.def[sort] - b.def[sort] || a.name.localeCompare(b.name));
  }, [search, energy, ability, sort, preview, rules]);

  function changeFaction(faction: Side) {
    if (rules && faction !== side) {
      if (active) return;
      setFaction(faction);
      if (!dirty && !saved) openDeck(starterDeck(faction, rules));
      setNotice("");
    }
    setInspected(null);
    setPreview(faction);
  }

  function openDeck(deck: SavedDeck | "new") {
    setEditingId(deck === "new" || deck.id === STARTER.id ? undefined : deck.id);
    setName(deck === "new" || deck.id === STARTER.id ? "" : deck.name);
    setCards(deck === "new" ? [] : [...deck.cards]);
    setNotice("");
  }

  function changeDeck(deck: SavedDeck | "new") {
    if (dirty) setPendingOpen(deck);
    else openDeck(deck);
  }

  function toggleCard(id: string) {
    const removing = cards.includes(id);
    if (!removing && (cards.length >= 12 || !getFactionCardDefinition(id, side, rules))) return;
    playUiSound("select");
    setCards((before) => before.includes(id) ? before.filter((card) => card !== id) : before.length < 12 ? [...before, id] : before);
    setNotice("");
  }

  function saveDeck() {
    if (problem) return;
    const deck = save(name, cards, editingId);
    if (!deck) return;
    setEditingId(deck.id);
    setName(deck.name);
    playUiSound("select");
    select(side, deck.id);
    setNotice(`Saved ${deck.name} and selected it for practice.`);
  }

  function clearFilters() {
    setSearch("");
    setEnergy("");
    setAbility("");
    setSort("name");
  }

  const controls = (
    <div className="te-deck-editor__body">
      <div className="te-deck-editor__scroll">
      <div className="te-deck-fields">
        <div className="te-actions">
          <button type="button" className="te-action te-action--quiet" onClick={() => changeDeck("new")}><Plus aria-hidden="true" /> New</button>
          <button type="button" className="te-action te-action--quiet" data-testid="reset-starter"
            onClick={() => changeDeck(starter)}>Copy Starter</button>
        </div>
        {decks.length > 0 && <label className="te-field">Saved deck<select value={editingId ?? ""} onChange={(event) => {
          const deck = decks.find((item) => item.id === event.target.value);
          if (deck) changeDeck(deck);
        }}>
          <option value="" disabled>Open a saved deck</option>
          {decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
        </select></label>}
        <label className="te-field">Deck name<input value={name} maxLength={48} placeholder="Name your deck"
          onChange={(event) => { setName(event.target.value); setNotice(""); }} /></label>
        <DeckSummary cards={cards} side={side} rules={rules} showCount={false} />
      </div>
      <ol className="te-deck-list" data-testid="deck-list">
        {cards.map((id) => {
          const identity = getCharacterIdentity(id);
          const def = getFactionCardDefinition(id, side, rules);
          const label = identity?.name ?? id;
          return <li key={id} data-testid={`deck-card-${id}`}>
            <span className="te-cost">{def?.energy ?? "–"}</span><span>{label}{!def && " · Unavailable"}</span>
            <button className="te-icon-action" type="button" aria-label={`Remove ${label} from deck`}
              data-testid={`deck-remove-${id}`} onClick={() => toggleCard(id)}><X aria-hidden="true" /></button>
          </li>;
        })}
      </ol>
      </div>
      <footer className="te-deck-footer">
        <p className="te-deck-notice" role="status">{notice || saveHint}</p>
        <div className="te-deck-editor__controls">
          <button type="button" className={canSave ? "te-action te-action--primary" : "te-action"}
            disabled={!canSave} onClick={saveDeck}>Save Deck</button>
          <button type="button" className={canSave ? "te-action" : "te-action te-action--primary"}
            data-testid="deck-start-match" disabled={!valid || active}
            onClick={() => startMatch(cards, true)}>Practice with This Deck</button>
          {clean && saved && selected[side] !== saved.id && (
            <button type="button" className="te-action te-action--quiet" onClick={() => {
              select(side, saved.id); setNotice("Selected for practice.");
            }}>Select for Practice</button>
          )}
          {saved && <button type="button" className="te-action te-action--quiet" onClick={() => setConfirmDelete(saved)}>
            <Trash2 aria-hidden="true" /> Delete Deck
          </button>}
        </div>
      </footer>
    </div>
  );

  return (
    <section className="te-screen te-collection" data-rules={rules}>
      <AmbientEffects preset="deck" />
      <div className="te-page-heading te-team-heading" ref={heading}>
        <h1 ref={title} tabIndex={-1}>Deck Builder</h1>
        {onReturnToSetup && <button type="button" className="te-action te-action--quiet"
          onClick={() => dirty ? setLeaving(true) : onReturnToSetup()}>Back to match setup</button>}
      </div>
      {error && <p className="te-error" role="alert">{error}</p>}
      <div className="te-collection__layout" data-compact={compact} ref={layout}>
        <section className="te-gallery" aria-labelledby="collection-title">
          <div className="te-filter-panel">
            <div className="te-team-heading">
              <h2 id="collection-title">Echo Collection</h2>
              <div role="group" aria-label={rules ? "Deck faction" : "Artwork preview"} className="te-segmented">
                {(["GUARDIAN", "SHADOW"] as const).map((faction) => (
                  <button key={faction} type="button" aria-pressed={preview === faction} onClick={() => changeFaction(faction)}
                    disabled={!!rules && active && faction !== side}
                    data-faction={faction}>{faction === "GUARDIAN" ? "Guardian" : "Shadow"}</button>
                ))}
              </div>
            </div>
            <div className="te-filters">
              <label className="te-filter-search"><span className="sr-only">Search</span><span className="te-search"><Search aria-hidden="true" />
                <input type="search" value={search} placeholder="Search Echoes" onChange={(event) => setSearch(event.target.value)} />
              </span></label>
              <button type="button" className="te-action te-action--quiet te-filter-toggle" aria-expanded={filtersOpen}
                aria-controls="secondary-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                Filters{filterCount ? ` (${filterCount})` : ""}
              </button>
              <div className="te-filter-secondary" id="secondary-filters" data-open={filtersOpen}>
              <label>Energy<select aria-label="Energy" value={energy} onChange={(event) => setEnergy(event.target.value)}>
                <option value="">Any cost</option>{[1, 2, 3, 4, 5, 6].map((cost) => <option key={cost}>{cost}</option>)}
              </select></label>
              <label>Ability timing<select aria-label="Ability timing" value={ability} onChange={(event) => setAbility(event.target.value)}>
                <option value="">Any timing</option><option value="ON_DEPLOY">On deploy</option>
                <option value="COMBAT">Basic combat</option><option value="ON_DAMAGE_SURVIVED">Damage reaction</option>
                <option value="END_OF_TURN">End of turn</option>
              </select></label>
              <label>Sort by<select aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                <option value="name">Name</option><option value="energy">Energy</option><option value="attack">Attack</option><option value="hp">HP</option>
              </select></label>
              </div>
            </div>
            <p className="te-filter-result" aria-live="polite">
              {shown.length} of {rules ? 35 : CHARACTERS.length} Echoes{cards.length >= 12 && " · Deck full. Remove an Echo to add another."}
            </p>
          </div>
          <div className="te-card-grid">
            {shown.map(({ def, id, name: cardName }, index) => {
              const added = cards.includes(id);
              return (
                <article key={id} data-testid={`pool-card-${id}`} className="te-pool-card" data-added={added}>
                  <CollectionPortrait definition={def} faction={preview} lazy={index >= 4} onInspect={setInspected} />
                  <button className="te-action te-action--quiet te-pool-card__add" type="button" disabled={!added && cards.length >= 12}
                    aria-label={`${added ? "Remove" : "Add"} ${cardName}`} data-testid={`${added ? "remove" : "add"}-${id}`}
                    onClick={() => toggleCard(id)}>
                    {added ? <><Minus aria-hidden="true" /> Remove <span className="te-in-deck"><Check aria-hidden="true" /> In deck</span></>
                      : cards.length >= 12 ? "Deck full" : <><Plus aria-hidden="true" /> Add</>}
                  </button>
                </article>
              );
            })}
          </div>
          {shown.length === 0 && <div className="te-filter-empty">
            <p>No Echoes match these filters.</p>
            <button type="button" className="te-action" onClick={clearFilters}>Clear filters</button>
          </div>}
        </section>
        <aside className="te-panel te-deck-editor" aria-label="Selected deck" data-open={editorOpen}>
          <div className="te-deck-editor__heading">
            <CardBack faction={side} flipAnimation={false} />
            <div><h2>{saved?.name ?? "Your Deck"}</h2><p data-testid="deck-count">{deckStatus}</p></div>
            {compact && <button type="button" className="te-action te-deck-editor__toggle"
              aria-haspopup="dialog" aria-expanded={editorOpen}
              onClick={() => setEditorOpen(true)}>Manage Deck</button>}
          </div>
          {!compact && controls}
        </aside>
      </div>
      {compact && editorOpen && !confirmDelete && !pendingOpen && (
        <Modal titleId="deck-edit-heading" title="Manage Deck" className="te-deck-sheet" closeLabel="Close Deck"
          onClose={() => setEditorOpen(false)}>
          <p className="te-deck-sheet__status">{deckStatus}</p>
          {controls}
        </Modal>
      )}
      {leaving && <Modal titleId="deck-leave-heading" title="Discard unsaved changes?" onClose={() => setLeaving(false)}>
        <div className="te-actions">
          <button type="button" className="te-action" onClick={() => setLeaving(false)}>Keep Editing</button>
          <button type="button" className="te-action te-action--danger" onClick={onReturnToSetup}>Discard Changes</button>
        </div>
      </Modal>}

      <CardDetailModal card={detail} onClose={() => setInspected(null)} />
      {confirmDelete && (
        <Modal titleId="delete-deck-title" title={`Delete ${confirmDelete.name}?`} onClose={() => setConfirmDelete(null)}>
          <p>The saved deck will be removed from this browser.</p>
          <div className="te-actions"><button className="te-action" type="button" onClick={() => setConfirmDelete(null)}>Keep Deck</button>
            <button className="te-action te-action--danger" type="button" onClick={() => {
              remove(confirmDelete.id); setConfirmDelete(null); openDeck(starter);
            }}>Delete Deck</button></div>
        </Modal>
      )}
      {pendingOpen && (
        <Modal titleId="discard-draft-title" title="Discard unsaved changes?" onClose={() => setPendingOpen(null)}>
          <div className="te-actions"><button className="te-action" type="button" onClick={() => setPendingOpen(null)}>Keep Editing</button>
            <button className="te-action te-action--danger" type="button" onClick={() => {
              openDeck(pendingOpen); setPendingOpen(null);
            }}>Discard Changes</button></div>
        </Modal>
      )}
    </section>
  );
}
