import type { CSSProperties } from "react";
import { useAppStore, type LogEntry } from "../store/useAppStore";
import type { PlayerView } from "../engine/types";
import { SCREEN_ART } from "../data/screenArt";
import { locationArtworkUrl } from "../data/artwork";
import { getLocationDefinition } from "../data/index";
import { SIDE_LABEL, FACTION_TITLE } from "../utils/describe";
import { FactionEmblem } from "../components/battlefield/FactionEmblem";
import { EventLog } from "../components/EventLog";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { outcomeSummary, outcomeTitle } from "../store/matchConclusion";
import "./matchConclusion.css";

const resultPresets = { Victory: "victory", Defeat: "defeat", Draw: "draw" } as const;

export function ResultsScreen() {
  const view = useAppStore((s) => s.view);
  const log = useAppStore((s) => s.log);
  const matchSeed = useAppStore((s) => s.matchSeed);
  const error = useAppStore((s) => s.errorMessage);
  const revealMs = useAppStore((s) => s.resultRevealMs);
  const rematch = useAppStore((s) => s.rematch);
  const goTo = useAppStore((s) => s.goTo);
  return <MatchResults view={view} log={log} matchSeed={matchSeed} error={error} revealMs={revealMs} actions={<>
    <button type="button" className="te-action te-action--primary" data-testid="rematch" onClick={() => rematch(true)}>Rematch</button>
    <button type="button" className="te-action te-action--quiet" data-testid="results-edit-deck" onClick={() => goTo("deck")}>Edit Deck</button>
  </>} />;
}

export function MatchResults({ view, log, matchSeed = null, error, revealMs, actions }: {
  view: PlayerView | null;
  log: LogEntry[];
  matchSeed?: number | null;
  error?: string | null;
  revealMs: number;
  actions: React.ReactNode;
}) {
  const result = view?.result;
  if (!view || !result) return <section className="te-screen"><h1>No finished match</h1></section>;
  const side = view.side;
  const outcome = outcomeTitle(result, side);
  const reason = outcomeSummary(result, side);

  return (
    <section className="te-screen te-results">
      {revealMs > 0 && <div className="te-result-reveal" aria-hidden="true"
        style={{ "--te-result-reveal-ms": `${revealMs}ms` } as CSSProperties} />}
      <section className="te-result-hero" data-testid="results-panel" data-outcome={outcome}>
        <img src={SCREEN_ART.result[outcome]} alt="" className="te-scene-art" data-testid="result-artwork" />
        <AmbientEffects preset={resultPresets[outcome]} />
        <div className="te-result-hero__copy">
          <span className="te-result-faction"><FactionEmblem side={side} /> {FACTION_TITLE[side]} · {SIDE_LABEL[side]}</span>
          <h1 tabIndex={-1} data-testid="results-headline">{outcome}</h1>
          <p data-testid="results-reason">{reason}</p>
          <div className="te-result-claims">
            <span><FactionEmblem side="GUARDIAN" /> Guardian {result.claimed.GUARDIAN}</span>
            <span><FactionEmblem side="SHADOW" /> Shadow {result.claimed.SHADOW}</span>
          </div>
          <div className="te-actions te-result-actions">
            {actions}
          </div>
        </div>
      </section>
      {error && <p role="alert" className="te-error">{error}</p>}
      <h2>{result.reason === "CONCESSION" ? "Location scores at concession" : "Final location scores"}</h2>
      <div className="te-result-lanes">
        {result.lanes.map((lane) => {
          const id = view.lanes[lane.lane].location.definitionId;
          const location = id ? getLocationDefinition(id) : null;
          const art = id && locationArtworkUrl(id);
          return (
            <article className="te-result-lane" data-faction={lane.claimedBy} key={lane.lane} data-testid={`result-lane-${lane.lane}`}>
              <div className="te-result-lane__identity">
                {art && <img className="te-result-lane__art" src={art} alt="" />}
                <div>
                  <h3>{location?.name ?? `Concealed location ${lane.lane + 1}`}</h3>
                  <p data-testid={`result-lane-${lane.lane}-claimed`}>{lane.claimedBy === "NEUTRAL" ? "Neutral" : `${SIDE_LABEL[lane.claimedBy]} control`}</p>
                </div>
              </div>
              <div className="te-result-claims">
                <span><FactionEmblem side="GUARDIAN" /> Guardian <span data-testid={`result-lane-${lane.lane}-g-score`}>{lane.guardianScore}</span> HP</span>
                <span><FactionEmblem side="SHADOW" /> Shadow <span data-testid={`result-lane-${lane.lane}-s-score`}>{lane.shadowScore}</span> HP</span>
              </div>
            </article>
          );
        })}
      </div>
      <details className="te-result-log">
        <summary>Combat log {matchSeed !== null && <span>· Seed {matchSeed}</span>}</summary>
        <EventLog entries={log} showHeading={false} />
      </details>
    </section>
  );
}
