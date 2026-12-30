import { CardBack } from "../cards";
import { FACTION_TITLE, SIDE_LABEL } from "../../utils/describe";
import type { PlayerView, Side } from "../../engine/types";
import type { PublicPlayerIdentity } from "../../multiplayer/protocol";
import { avatarArtworkUrl } from "../../services/account";
import { FactionEmblem } from "./FactionEmblem";
import { PHASE_LABEL } from "./battlefieldData";
import { SettingsMenu, type BattlefieldSettings } from "./SettingsMenu";
import { useContext } from "react";
import { CombatPresentation } from "./combatPresentation";

interface MatchHUDProps {
  view: PlayerView;
  humanSide: Side;
  botSide: Side;
  identities?: Partial<Record<Side, PublicPlayerIdentity>>;
  timerSeconds: number | null;
  settings: BattlefieldSettings | null;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
}

const MAX_MINI_BACKS = 5;

/**
 * Compact top bar: player faction identity, opponent faction identity and
 * concealed hand count (faction card backs only), turn, phase, initiative,
 * optional planning timer and the settings button.
 */
export function MatchHUD({
  view,
  humanSide,
  botSide,
  identities,
  timerSeconds,
  settings,
  settingsOpen,
  onSettingsOpenChange,
}: MatchHUDProps) {
  const { frame } = useContext(CombatPresentation);
  const draw = frame?.events.find((event) => event.type === "CARD_DRAWN" && event.actor === botSide);
  const opponentHand = view.handCount[botSide];
  const miniBacks = Math.min(opponentHand, MAX_MINI_BACKS);
  const human = identities?.[humanSide];
  const opponent = identities?.[botSide];
  const humanAvatar = avatarArtworkUrl(human?.avatarAssetId, humanSide);
  const opponentAvatar = avatarArtworkUrl(opponent?.avatarAssetId, botSide);

  const botPlanLabel =
    view.pendingCount[botSide] > 0
      ? `locked — ${view.pendingCount[botSide]} card${view.pendingCount[botSide] === 1 ? "" : "s"} committed`
      : view.locked[botSide]
        ? "locked"
        : "waiting";

  return (
    <header className="bf-hud" aria-label="Match status">
      <div className="bf-hud__side bf-hud__side--player" data-side={humanSide}>
        {humanAvatar && <img className="bf-hud__avatar" src={humanAvatar} alt="" />}
        <FactionEmblem side={humanSide} className="bf-hud__emblem" />
        <span className="bf-hud__identity">
          <span className="bf-hud__name" title={human && `@${human.username}`}>{human ? `@${human.username}` : SIDE_LABEL[humanSide]}</span>
          <span className="bf-hud__tag">
            You · {FACTION_TITLE[humanSide]}
          </span>
        </span>
      </div>

      <div className="bf-hud__center">
        <div className="bf-hud__turn">
          <span className="bf-hud__turn-label">Turn</span>
          <span className="bf-hud__turn-value" data-testid="turn-indicator">
            {view.turn} / 6
          </span>
        </div>

        <span
          className="bf-hud__phase"
          data-phase={view.phase}
          data-testid="phase-indicator"
        >
          {PHASE_LABEL[view.phase] ?? view.phase}
        </span>

        <span
          className="bf-hud__initiative"
          data-side={view.initiative}
          data-testid="initiative-indicator"
          aria-label={`Initiative: ${SIDE_LABEL[view.initiative]} ${
            view.initiative === humanSide ? "(you)" : "(opponent)"
          }`}
        >
          <FactionEmblem side={view.initiative} className="bf-hud__init-emblem" />
          <span className="bf-hud__init-label">Initiative</span>
          <span className="bf-hud__init-side">
            {SIDE_LABEL[view.initiative]}
            {view.initiative === humanSide ? " (you)" : " (opponent)"}
          </span>
        </span>

        {timerSeconds !== null ? (
          <span
            className="bf-hud__timer"
            data-testid="timer"
            data-low={timerSeconds <= (identities ? 10 : 5) ? "true" : "false"}
            role="timer"
            aria-label={`Planning time remaining: ${timerSeconds} seconds`}
          >
            {timerSeconds}s
          </span>
        ) : null}
      </div>

      <div className="bf-hud__side bf-hud__side--opponent" data-side={botSide}>
        <span
          key={draw?.id ?? "opponent-hand"}
          className="bf-hud__hand"
          data-drawn={!!draw}
          role="img"
          aria-label={`Opponent hand: ${opponentHand} concealed card${opponentHand === 1 ? "" : "s"}`}
          data-testid="opponent-hand"
        >
          <span className="bf-hud__mini-backs" aria-hidden="true">
            {Array.from({ length: miniBacks }, (_, index) => (
              <CardBack
                key={index}
                faction={botSide}
                flipAnimation={false}
                className="bf-hud__mini-back"
              />
            ))}
          </span>
          <span className="bf-hud__hand-count" aria-hidden="true">
            ×{opponentHand}
          </span>
        </span>
        <span className="bf-hud__identity">
          <span className="bf-hud__name" title={opponent && `@${opponent.username}`}>{opponent ? `@${opponent.username}` : SIDE_LABEL[botSide]}</span>
          <span className="bf-hud__tag" data-testid="opponent-status">
            <span className="bf-hud__tag-prefix">Opponent · </span>Plan: {botPlanLabel}
          </span>
        </span>
        <FactionEmblem side={botSide} className="bf-hud__emblem" />
        {opponentAvatar && <img className="bf-hud__avatar" src={opponentAvatar} alt="" />}
      </div>

      {settings ? (
        <SettingsMenu
          settings={settings}
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
        />
      ) : null}
    </header>
  );
}
