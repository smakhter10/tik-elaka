import { useText } from "../i18n/useText";
import { playUiSound } from "../audio/gameAudioBinding";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Check, CloudUpload, Loader2, Minus, Plus, Search, Trash2, X } from "lucide-react";
import { CardBack, CardDetailModal, CharacterCard } from "../components/cards";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { cardDataForDefinitionId, characterCardData } from "../components/battlefield/battlefieldData";
import { CHARACTERS } from "../data/index";
import { V3_CHARACTERS, getCharacterIdentity, getFactionCardDefinition } from "../data/combatV3";
import { deckProblem, practiceRules } from "../services/practiceRules";
import { DeckSummary } from "../components/DeckSummary";
import { Modal } from "../components/Modal";
import { newEntityId } from "../services/cloudDecks";
import type { CloudDeck } from "../services/account";
import { useAppStore } from "../store/useAppStore";
import {
  createCloudDeckAction,
  deleteCloudDeckAction,
  saveCloudDeckAction,
  useAuthStore,
} from "../store/useAuthStore";
import {
  cloudDeckAsSaved,
  STARTER,
  starterDeck,
  useDeckLibrary,
  type SavedDeck,
} from "../store/useDeckLibrary";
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

export function DeckBuilderScreen({ onReturnToSetup, collectionOnly = false }: { onReturnToSetup?: () => void; collectionOnly?: boolean }) {
  const t = useText();
  const side = useAppStore((s) => s.prefs.faction);
  const setFaction = useAppStore((s) => s.setFaction);
  const startMatch = useAppStore((s) => s.startMatch);
  const active = useAppStore((s) => s.hasActiveMatch);
  const error = useAppStore((s) => s.errorMessage);
  const { decks, selected, save, remove, select, cloudDecks } = useDeckLibrary();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? null;
  const refreshCloudDecks = useAuthStore((s) => s.refreshCloudDecks);
  const rules = practiceRules();
  const starter = starterDeck(side, rules);
  const libraryDecks = useMemo(() => [...decks, ...cloudDecks], [decks, cloudDecks]);
  const initial = libraryDecks.find((deck) => deck.id === selected[side]);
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
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ latest: CloudDeck; action: "save" | "delete" } | null>(null);
  const compact = useSyncExternalStore(watchEditorSize, smallEditor, () => false);
  const heading = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (userId) void refreshCloudDecks();
  }, [userId, refreshCloudDecks]);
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
  const saved = libraryDecks.find((deck) => deck.id === editingId);
  const clean = !!saved && saved.name === name.trim() && saved.cards.join("/") === cards.join("/");
  const dirty = saved ? !clean : name.length > 0 || cards.join("/") !== starter.cards.join("/");
  const detail = inspected ? cardDataForDefinitionId(inspected, preview, rules) : null;
  const filterCount = Number(!!energy) + Number(!!ability) + Number(sort !== "name");
  const canSave = valid && !!name.trim() && !clean;
  const canCloudSave = valid && !!name.trim() && !cloudBusy;
  const deckStatus = `${cards.length}/12 · ${t(valid ? "Ready" : rules ? "Needs changes" : "Incomplete")}`;
  const saveHint = new Set(cards).size !== cards.length ? "Remove duplicate Echoes." :
    !valid ? (rules ? problem : "Add 12 distinct Echoes to save or practice.") :
    clean ? "Saved." : !name.trim() ? "Enter a deck name to save." : "Unsaved changes.";
  const syncState = cloudBusy ? "saving" : cloudError ? "failed" :
    saved?.cloud ? (clean ? "cloud" : "dirty") : saved && clean ? "local" : "dirty";
  const syncLabel = cloudBusy ? "Saving" : cloudError ? "Sync failed" :
    saved?.cloud ? (clean ? "Cloud saved" : "Unsaved changes") : saved && clean ? "Saved locally" : "Unsaved changes";
  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const pool = rules ? V3_CHARACTERS.filter((card) => card.faction === preview) : CHARACTERS;
    return pool.map((def) => {
      const id = "identityId" in def ? def.identityId : def.id;
      const originalName = getCharacterIdentity(id)?.name ?? id;
      return { def, id, name: t(originalName), originalName };
    }).filter(({ def, name, originalName }) => {
      if ((!name.toLocaleLowerCase().includes(query) && !originalName.toLocaleLowerCase().includes(query)) ||
          (energy && def.energy !== Number(energy))) return false;
      if (!ability) return true;
      const effect = def.ability;
      return "timings" in effect ? effect.timings.some((timing) => timing === (ability === "COMBAT" ? "COMBAT_START" : ability)) :
        ability === "COMBAT" ? !!effect.combatBonuses?.length : effect.trigger === ability && !!effect.effects.length;
    }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : a.def[sort] - b.def[sort] || a.name.localeCompare(b.name));
  }, [search, energy, ability, sort, preview, rules, t]);

  function changeFaction(faction: Side) {
    if (collectionOnly) {
      setInspected(null);
      setPreview(faction);
      return;
    }
    if (saved?.cloud && faction !== side) {
      setNotice("This cloud deck keeps its faction. Start a new deck to build for the other faction.");
      return;
    }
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
    setCloudError(null);
    setCloudBusy(false);
    setConflict(null);
    if (deck !== "new" && deck.cloud && deck.faction) {
      setPreview(deck.faction);
      if (rules && deck.faction !== side && !active) setFaction(deck.faction);
    } else if (deck === "new" || deck.id === STARTER.id) {
      setPreview(side);
    }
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

  async function saveExistingCloud(cloud: SavedDeck, input: { name: string; cards: string[]; faction: Side }) {
    setCloudBusy(true);
    setCloudError(null);
    setNotice("");
    const result = await saveCloudDeckAction({
      id: cloud.id,
      expectedRevision: cloud.revision ?? 1,
      name: input.name.trim(),
      faction: input.faction,
      cardIds: input.cards,
    });
    setCloudBusy(false);
    if ((result.status === "SAVED" || result.status === "EXISTS") && result.deck) {
      playUiSound("select");
      setConflict(null);
      setEditingId(result.deck.id);
      setName(result.deck.name);
      setPreview(result.deck.faction);
      setNotice(`Cloud saved: ${result.deck.name}.`);
      return;
    }
    if (result.status === "CONFLICT" && result.deck) {
      setConflict({ latest: result.deck, action: "save" });
      setNotice("Cloud deck changed on another device. Choose which version to keep.");
      return;
    }
    const message = result.error?.message ?? "Cloud deck sync failed. Your edits are still here.";
    setCloudError(message);
    setNotice(message);
  }

  async function saveDeck() {
    if (problem) return;
    if (saved?.cloud && user) {
      await saveExistingCloud(saved, { name, cards: [...cards], faction: saved.faction ?? side });
      return;
    }
    const deck = save(name, cards, editingId);
    if (!deck) return;
    setEditingId(deck.id);
    setName(deck.name);
    setCloudError(null);
    playUiSound("select");
    select(side, deck.id);
    setNotice(`Saved ${deck.name} and selected it for practice.`);
  }

  async function saveToCloud() {
    if (problem || !canCloudSave || !user) return;
    const trimmed = name.trim();
    setCloudBusy(true);
    setCloudError(null);
    setNotice("");
    try {
      const linked = saved && !saved.cloud
        ? cloudDecks.find((deck) => deck.sourceLocalId === saved.id && deck.faction === side)
        : undefined;
      if (linked) {
        const result = await saveCloudDeckAction({
          id: linked.id,
          expectedRevision: linked.revision ?? 1,
          name: trimmed,
          faction: side,
          cardIds: [...cards],
        });
        if ((result.status === "SAVED" || result.status === "EXISTS") && result.deck) {
          playUiSound("select");
          setEditingId(result.deck.id);
          setName(result.deck.name);
          setPreview(result.deck.faction);
          select(side, result.deck.id);
          setNotice(`Cloud saved: ${result.deck.name}.`);
          return;
        }
        if (result.status === "CONFLICT" && result.deck) {
          setConflict({ latest: result.deck, action: "save" });
          setNotice("Cloud deck changed on another device. Choose which version to keep.");
          return;
        }
        const message = result.error?.message ?? "Cloud deck sync failed. Your edits are still here.";
        setCloudError(message);
        setNotice(message);
        return;
      }

      const result = await createCloudDeckAction({
        id: newEntityId(),
        name: trimmed,
        faction: side,
        cardIds: [...cards],
        sourceLocalId: saved && !saved.cloud ? saved.id : null,
      });
      if (result.deck && (result.status === "CREATED" || result.status === "EXISTS")) {
        playUiSound("select");
        const cloudFaction = result.deck.faction;
        setEditingId(result.deck.id);
        setName(result.deck.name);
        setPreview(cloudFaction);
        // An idempotent EXISTS can return the cloud copy linked earlier to this
        // local deck under its own faction; open it there rather than on the wrong side.
        if (rules && cloudFaction !== side && !active) setFaction(cloudFaction);
        select(cloudFaction, result.deck.id);
        setNotice(result.status === "CREATED"
          ? `Saved to cloud as ${result.deck.name}.`
          : `${result.deck.name} is already in your cloud decks. Save Deck to update it.`);
        return;
      }
      const message = result.error?.message ?? "Cloud deck sync failed. Your edits are still here.";
      setCloudError(message);
      setNotice(message);
    } finally {
      setCloudBusy(false);
    }
  }

  async function deleteCloud(cloud: SavedDeck) {
    setCloudBusy(true);
    setCloudError(null);
    const result = await deleteCloudDeckAction({ id: cloud.id, expectedRevision: cloud.revision ?? 1 });
    setCloudBusy(false);
    if (result.status === "DELETED") {
      setConfirmDelete(null);
      setConflict(null);
      openDeck(starterDeck(side, rules));
      setNotice("Cloud deck deleted. Local decks were not changed.");
      return;
    }
    if (result.status === "CONFLICT" && result.deck) {
      setConfirmDelete(null);
      setConflict({ latest: result.deck, action: "delete" });
      setNotice("Cloud deck changed on another device. Review the latest version before deleting.");
      return;
    }
    setConfirmDelete(null);
    const message = result.error?.message ?? "Cloud deck could not be deleted. Your local data is unchanged.";
    setCloudError(message);
    setNotice(message);
  }

  function openLatestCloud(latest: CloudDeck) {
    setConflict(null);
    openDeck(cloudDeckAsSaved(latest));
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
          <button type="button" className="te-action te-action--quiet" onClick={() => changeDeck("new")}><Plus aria-hidden="true" /> {" " + t("New")}</button>
          <button type="button" className="te-action te-action--quiet" data-testid="reset-starter"
            onClick={() => changeDeck(starter)}>{t("Copy Starter")}</button>
        </div>
        {libraryDecks.length > 0 && <label className="te-field">{t("Saved deck")}<select value={editingId ?? ""} onChange={(event) => {
          const deck = libraryDecks.find((item) => item.id === event.target.value);
          if (deck) changeDeck(deck);
        }}>
          <option value="" disabled>{t("Open a saved deck")}</option>
          {libraryDecks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}{deck.cloud ? " · Cloud" : ""}</option>)}
        </select></label>}
        <label className="te-field">{t("Deck name")}<input value={name} maxLength={48} placeholder={t("Name your deck")}
          onChange={(event) => { setName(event.target.value); setNotice(""); }} /></label>
        <DeckSummary cards={cards} side={side} rules={rules} showCount={false} />
      </div>
      <ol className="te-deck-list" data-testid="deck-list">
        {cards.map((id) => {
          const identity = getCharacterIdentity(id);
          const def = getFactionCardDefinition(id, side, rules);
          const label = t(identity?.name ?? id);
          return <li key={id} data-testid={`deck-card-${id}`}>
            <span className="te-cost">{def?.energy ?? "–"}</span><span>{label}{!def && " · Unavailable"}</span>
            <button className="te-icon-action" type="button" aria-label={`Remove ${label} from deck`}
              data-testid={`deck-remove-${id}`} onClick={() => toggleCard(id)}><X aria-hidden="true" /></button>
          </li>;
        })}
      </ol>
      </div>
      <footer className="te-deck-footer">
        <div className="te-deck-footer__status">
          <p className="te-deck-notice" role="status">{t(notice || saveHint || "")}</p>
          <p className="te-deck-sync" data-testid="deck-sync-status" data-state={syncState} aria-live="polite">{t(syncLabel)}</p>
        </div>
        <div className="te-deck-editor__controls">
          <button type="button" className={canSave ? "te-action te-action--primary" : "te-action"}
            disabled={!canSave || cloudBusy} onClick={() => void saveDeck()}>{t("Save Deck")}</button>
          {user && !saved?.cloud && (
            <button type="button" className="te-action" data-testid="save-to-cloud"
              disabled={!canCloudSave} onClick={() => void saveToCloud()}>
              {cloudBusy ? <Loader2 className="te-spin" aria-hidden="true" /> : <CloudUpload aria-hidden="true" />}
              {t(cloudBusy ? "Saving" : "Save to Cloud")}
            </button>
          )}
          <button type="button" className={canSave ? "te-action" : "te-action te-action--primary"}
            data-testid="deck-start-match" disabled={!valid || active}
            onClick={() => startMatch(cards, true)}>{t("Practice with This Deck")}</button>
          {clean && saved && selected[side] !== saved.id && (
            <button type="button" className="te-action te-action--quiet" onClick={() => {
              select(side, saved.id); setNotice("Selected for practice.");
            }}>{t("Select for Practice")}</button>
          )}
          {saved && <button type="button" className="te-action te-action--quiet" disabled={cloudBusy} onClick={() => setConfirmDelete(saved)}>
            <Trash2 aria-hidden="true" /> {" " + t("Delete Deck")}
          </button>}
        </div>
      </footer>
    </div>
  );

  return (
    <section className="te-screen te-collection" data-rules={rules}>
      <AmbientEffects preset="deck" />
      <div className="te-page-heading te-team-heading" ref={heading}>
        <h1 ref={title} tabIndex={-1}>{collectionOnly ? t("Card Collection") : t("Deck Builder")}</h1>
        {onReturnToSetup && <button type="button" className="te-action te-action--quiet"
          onClick={() => dirty ? setLeaving(true) : onReturnToSetup()}>{t("Back to match setup")}</button>}
      </div>
      {error && <p className="te-error" role="alert">{t(error)}</p>}
      <div className="te-collection__layout" data-compact={compact} data-gallery-only={collectionOnly} ref={layout}>
        <section className="te-gallery" aria-labelledby="collection-title">
          <div className="te-filter-panel">
            <div className="te-team-heading">
              <h2 id="collection-title">{t("Echo Collection")}</h2>
              <div role="group" aria-label={rules ? t("Deck faction") : t("Artwork preview")} className="te-segmented">
                {(["GUARDIAN", "SHADOW"] as const).map((faction) => (
                  <button key={faction} type="button" aria-pressed={preview === faction} onClick={() => changeFaction(faction)}
                    disabled={!collectionOnly && !!rules && active && faction !== side}
                    data-faction={faction}>{faction === "GUARDIAN" ? t("Guardian") : t("Shadow")}</button>
                ))}
              </div>
            </div>
            <div className="te-filters">
              <label className="te-filter-search"><span className="sr-only">{t("Search")}</span><span className="te-search"><Search aria-hidden="true" />
                <input type="search" value={search} placeholder={t("Search Echoes")} onChange={(event) => setSearch(event.target.value)} />
              </span></label>
              <button type="button" className="te-action te-action--quiet te-filter-toggle" aria-expanded={filtersOpen}
                aria-controls="secondary-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                {t("Filters")}{filterCount ? ` (${filterCount})` : ""}
              </button>
              <div className="te-filter-secondary" id="secondary-filters" data-open={filtersOpen}>
              <label>{t("Energy")}<select aria-label={t("Energy")} value={energy} onChange={(event) => setEnergy(event.target.value)}>
                <option value="">{t("Any cost")}</option>{[1, 2, 3, 4, 5, 6].map((cost) => <option key={cost}>{cost}</option>)}
              </select></label>
              <label>{t("Ability timing")}<select aria-label={t("Ability timing")} value={ability} onChange={(event) => setAbility(event.target.value)}>
                <option value="">{t("Any timing")}</option><option value="ON_DEPLOY">{t("On deploy")}</option>
                <option value="COMBAT">{t("Basic combat")}</option><option value="ON_DAMAGE_SURVIVED">{t("Damage reaction")}</option>
                <option value="END_OF_TURN">{t("End of turn")}</option>
              </select></label>
              <label>{t("Sort by")}<select aria-label={t("Sort by")} value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                <option value="name">{t("Name")}</option><option value="energy">{t("Energy")}</option><option value="attack">{t("Attack")}</option><option value="hp">{t("HP")}</option>
              </select></label>
              </div>
            </div>
            <p className="te-filter-result" aria-live="polite">
              {t("{shown} of {total} Echoes", { shown: shown.length, total: rules ? 35 : CHARACTERS.length })}
              {!collectionOnly && cards.length >= 12 && ` · ${t("Deck full. Remove an Echo to add another.")}`}
            </p>
          </div>
          <div className="te-card-grid">
            {shown.map(({ def, id, name: cardName }, index) => {
              const added = cards.includes(id);
              return (
                <article key={id} data-testid={`pool-card-${id}`} className="te-pool-card" data-added={added}>
                  <CollectionPortrait definition={def} faction={preview} lazy={index >= 4} onInspect={setInspected} />
                  {!collectionOnly && <button className="te-action te-action--quiet te-pool-card__add" type="button" disabled={!added && cards.length >= 12}
                    aria-label={`${t(added ? "Remove" : "Add")} ${cardName}`} data-testid={`${added ? "remove" : "add"}-${id}`}
                    onClick={() => toggleCard(id)}>
                    {added ? <><Minus aria-hidden="true" /> {" " + t("Remove") + " "} <span className="te-in-deck"><Check aria-hidden="true" /> {" " + t("In deck")}</span></>
                      : cards.length >= 12 ? t("Deck full") : <><Plus aria-hidden="true" /> {" " + t("Add")}</>}
                  </button>}
                </article>
              );
            })}
          </div>
          {shown.length === 0 && <div className="te-filter-empty">
            <p>{t("No Echoes match these filters.")}</p>
            <button type="button" className="te-action" onClick={clearFilters}>{t("Clear filters")}</button>
          </div>}
        </section>
        {!collectionOnly && <aside className="te-panel te-deck-editor" aria-label={t("Selected deck")} data-open={editorOpen}>
          <div className="te-deck-editor__heading">
            <CardBack faction={side} flipAnimation={false} />
            <div><h2>{saved?.name ?? t("Your Deck")}</h2><p data-testid="deck-count">{deckStatus}</p></div>
            {compact && <button type="button" className="te-action te-deck-editor__toggle"
              aria-haspopup="dialog" aria-expanded={editorOpen}
              onClick={() => setEditorOpen(true)}>{t("Manage Deck")}</button>}
          </div>
          {!compact && controls}
        </aside>}
      </div>
      {compact && editorOpen && !confirmDelete && !pendingOpen && (
        <Modal titleId="deck-edit-heading" title={t("Manage Deck")} className="te-deck-sheet" closeLabel="Close Deck"
          onClose={() => setEditorOpen(false)}>
          <p className="te-deck-sheet__status">{deckStatus}</p>
          {controls}
        </Modal>
      )}
      {leaving && <Modal titleId="deck-leave-heading" title={t("Discard unsaved changes?")} onClose={() => setLeaving(false)}>
        <div className="te-actions">
          <button type="button" className="te-action" onClick={() => setLeaving(false)}>{t("Keep Editing")}</button>
          <button type="button" className="te-action te-action--danger" onClick={onReturnToSetup}>{t("Discard Changes")}</button>
        </div>
      </Modal>}

      <CardDetailModal card={detail} onClose={() => setInspected(null)} />
      {confirmDelete && (
        <Modal titleId="delete-deck-title" title={`Delete ${confirmDelete.name}?`} onClose={() => { if (!cloudBusy) setConfirmDelete(null); }}>
          <p>{confirmDelete.cloud
            ? "This cloud deck will be removed from your account and stop syncing on your other devices. Local copies on this device are not deleted."
            : "The saved deck will be removed from this browser. Cloud decks in your account are not changed."}</p>
          <div className="te-actions"><button className="te-action" type="button" disabled={cloudBusy} onClick={() => setConfirmDelete(null)}>{t("Keep Deck")}</button>
            <button className="te-action te-action--danger" type="button" disabled={cloudBusy} onClick={() => {
              if (confirmDelete.cloud) {
                void deleteCloud(confirmDelete);
                return;
              }
              remove(confirmDelete.id); setConfirmDelete(null); openDeck(starter);
            }}>{cloudBusy ? "Deleting…" : t("Delete Deck")}</button></div>
        </Modal>
      )}
      {conflict && (
        <Modal titleId="cloud-conflict-title" title={t("Cloud deck changed on another device")} testId="cloud-conflict-modal"
          onClose={() => { if (!cloudBusy) setConflict(null); }}>
          <p>
            The cloud copy is now revision {conflict.latest.revision} (“{conflict.latest.name}”).
            Your edits on this device have not been overwritten.
          </p>
          <div className="te-actions">
            {conflict.action === "save" ? (
              <>
                <button type="button" className="te-action te-action--primary" disabled={cloudBusy || !valid || !name.trim()}
                  onClick={() => void saveExistingCloud(cloudDeckAsSaved(conflict.latest), {
                    name, cards: [...cards], faction: conflict.latest.faction,
                  })}>
                  {cloudBusy ? "Saving…" : "Keep My Edits & Overwrite"}
                </button>
                <button type="button" className="te-action" disabled={cloudBusy} onClick={() => openLatestCloud(conflict.latest)}>
                  {t("Load Latest Cloud Deck")}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="te-action te-action--danger" disabled={cloudBusy}
                  onClick={() => void deleteCloud(cloudDeckAsSaved(conflict.latest))}>
                  {cloudBusy ? "Deleting…" : "Delete Latest Cloud Deck"}
                </button>
                <button type="button" className="te-action" disabled={cloudBusy} onClick={() => openLatestCloud(conflict.latest)}>
                  {t("Keep Deck & Load Latest")}
                </button>
              </>
            )}
            <button type="button" className="te-action te-action--quiet" disabled={cloudBusy} onClick={() => setConflict(null)}>
              {t("Cancel")}
            </button>
          </div>
        </Modal>
      )}
      {pendingOpen && (
        <Modal titleId="discard-draft-title" title={t("Discard unsaved changes?")} onClose={() => setPendingOpen(null)}>
          <div className="te-actions"><button className="te-action" type="button" onClick={() => setPendingOpen(null)}>{t("Keep Editing")}</button>
            <button className="te-action te-action--danger" type="button" onClick={() => {
              openDeck(pendingOpen); setPendingOpen(null);
            }}>{t("Discard Changes")}</button></div>
        </Modal>
      )}
    </section>
  );
}
