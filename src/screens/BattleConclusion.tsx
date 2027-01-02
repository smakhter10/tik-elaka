import { useText } from "../i18n/useText";
import { useEffect, useRef, type CSSProperties } from "react";
import { FastForward } from "lucide-react";
import type { Result, Side } from "../engine/types";
import { SCREEN_ART } from "../data/screenArt";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { outcomeSummary, outcomeTitle, type MatchConclusion } from "../store/matchConclusion";
import "./matchConclusion.css";

const atmosphere = { Victory: "victory", Defeat: "defeat", Draw: "draw" } as const;

export function BattleConclusion({ presentation, result, side, onSkip }: {
  presentation: MatchConclusion;
  result: Result;
  side: Side;
  onSkip: () => void;
}) {
  const t = useText();
  const outcome = outcomeTitle(result, side);
  const skip = useRef<HTMLButtonElement>(null);
  const reduced = presentation.reduced;
  const [, announcement, fade] = presentation.durations;
  const timing = {
    "--te-outcome-fade": `${fade}ms`,
    "--te-outcome-in": `${Math.round(announcement * .235)}ms`,
  } as CSSProperties;

  useEffect(() => {
    skip.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const art = new Image();
    art.src = SCREEN_ART.result[outcome];
    void art.decode().catch(() => undefined);
  }, [outcome]);

  return (
    <section className="bf-conclusion" data-stage={presentation.stage} data-outcome={outcome}
      data-static={reduced} data-testid="battle-conclusion" aria-label={t("Match conclusion")} style={timing}>
      {presentation.stage !== "settle" && <div className="bf-conclusion__veil">
        {!reduced && <AmbientEffects preset={atmosphere[outcome]} />}
        <div className="bf-conclusion__copy" role="status">
          <h1>{t(outcome)}</h1>
          <p>{outcomeSummary(result, side, t)}</p>
        </div>
      </div>}
      <div className="bf-conclusion__black" aria-hidden="true" />
      <button ref={skip} type="button" className="bf-conclusion__skip bf-mini-btn" onClick={onSkip}>
        <FastForward aria-hidden="true" /> {" " + t("Skip to results")}
      </button>
    </section>
  );
}
