import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { FactionEmblem } from "../components/battlefield/FactionEmblem";
import { CardBack } from "../components/cards";
import { DeckSummary } from "../components/DeckSummary";
import { SCREEN_ART } from "../data/screenArt";
import { deckProblem, practiceRules } from "../services/practiceRules";
import { FACTION_BLURB, FACTION_TITLE, SIDE_LABEL } from "../utils/describe";
import { useAppStore } from "../store/useAppStore";
import { starterDeck, useDeckLibrary } from "../store/useDeckLibrary";

export function SetupScreen({ showDeckChoice = false, onManageDecks }: {
  showDeckChoice?: boolean;
  onManageDecks: () => void;
}) {
  const [choosingDeck, setChoosingDeck] = useState(showDeckChoice);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [choosingDeck]);
  const side = useAppStore((s) => s.prefs.faction);
  const setFaction = useAppStore((s) => s.setFaction);
  const startMatch = useAppStore((s) => s.startMatch);
  const error = useAppStore((s) => s.errorMessage);
  const { decks, cloudDecks, selected, select } = useDeckLibrary();
  const rules = practiceRules();
  const starter = useMemo(() => starterDeck(side, rules), [side, rules]);
  // Cloud decks belong to one faction, so only offer those matching the chosen side.
  const candidates = useMemo(
    () => [starter, ...decks, ...cloudDecks.filter((deck) => !deck.faction || deck.faction === side)],
    [starter, decks, cloudDecks, side],
  );
  const deck = candidates.find((item) => item.id === selected[side]) ?? starter;
  const otherDecks = candidates.filter((item) => item.id !== deck.id);
  const problem = deckProblem(deck.cards, side, rules);

  return (
    <section className="te-screen te-setup" data-faction={side}>
      <div className="te-page-heading">
        <h1 ref={heading} tabIndex={-1}>{choosingDeck ? "Choose your deck" : "Choose your faction"}</h1>
        {choosingDeck ? <p><FactionEmblem side={side} className="te-inline-emblem" /> {FACTION_TITLE[side]} · {SIDE_LABEL[side]}</p> :
          <p>{rules ? "Combat V3 practice · Each faction has its own Echo abilities and exclusive leader." :
            "Both factions command the same Echoes and follow the same rules."}</p>}
      </div>
      {error && <p role="alert" className="te-error">{error}</p>}
      {choosingDeck ? (
        <div className="te-deck-chooser">
          <div className="te-deck-preview">
            <CardBack faction={side} flipAnimation={false} />
            <div>
              <h2>{deck.name}</h2>
              <p>{deck.cards.length}/12 Echoes · {problem ? "Needs changes" : "Ready"}</p>
              {rules && problem && <p role="status">{problem}</p>}
              <DeckSummary cards={deck.cards} showCount={false} side={side} rules={rules} />
              <button type="button" className="te-action te-action--primary" data-testid="start-match"
                disabled={!!problem} onClick={() => startMatch(deck.cards, true)}>
                Start Match <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
          {otherDecks.length > 0 && <fieldset className="te-choice-list">
            <legend>Switch deck</legend>
            {otherDecks.map((item) => (
              <button type="button" key={item.id} className="te-action"
                onClick={() => select(side, item.id)}>{item.name}{item.cloud ? " · Cloud" : ""}</button>
            ))}
          </fieldset>}
        </div>
      ) : (
        <div className="te-faction-grid" role="radiogroup" aria-label="Faction">
          {(["GUARDIAN", "SHADOW"] as const).map((faction) => (
            <label className="te-faction-card" key={faction} data-faction={faction}>
              <input type="radio" name="faction" checked={side === faction} data-testid={`faction-${faction}`}
                onChange={() => setFaction(faction)} />
              <img className="te-faction-card__art" src={SCREEN_ART.faction[faction]} alt="" />
              <span className="te-faction-card__name">
                <span className="te-faction-card__emblem"><FactionEmblem side={faction} /></span>
                <span><small>{SIDE_LABEL[faction]}</small><strong>{FACTION_TITLE[faction]}</strong></span>
              </span>
              <span className="te-faction-card__description">{rules
                ? faction === "GUARDIAN" ? "Bonbibi leads a formation built around protection, recovery and reinforcement."
                  : "Chhayaraj leads Echoes that pressure formations with direct damage, disruption and Life Drain."
                : FACTION_BLURB[faction].split(" Both")[0]}</span>
              {side === faction && <span className="te-faction-card__selected"><Check aria-hidden="true" /> Selected</span>}
            </label>
          ))}
          <AmbientEffects preset="factions" />
        </div>
      )}
      <div className="te-actions te-setup__actions">
        {choosingDeck ? (
          <>
            <button type="button" className="te-action te-action--quiet" onClick={() => setChoosingDeck(false)}>Change faction</button>
            <button type="button" className="te-action te-action--quiet" onClick={onManageDecks}>Manage decks</button>
          </>
        ) : (
          <button type="button" className="te-action te-action--primary" data-testid="choose-deck" onClick={() => setChoosingDeck(true)}>
            Choose Deck <ArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
