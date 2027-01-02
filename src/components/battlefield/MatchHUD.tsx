import { useText } from "../../i18n/useText";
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
  const t = useText();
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
      ? t(view.pendingCount[botSide] === 1 ? "locked — {count} card committed" : "locked — {count} cards committed", { count: view.pendingCount[botSide] })
      : view.locked[botSide]
        ? t("locked")
        : t("waiting");

  return (
    <header className="bf-hud" aria-label={t("Match status")}>
      <div className="bf-hud__side bf-hud__side--player" data-side={humanSide}>
        {humanAvatar && <img className="bf-hud__avatar" src={humanAvatar} alt="" />}
        <FactionEmblem side={humanSide} className="bf-hud__emblem" />
        <span className="bf-hud__identity">
          <span className="bf-hud__name" title={human && `@${human.username}`}>{human ? `@${human.username}` : t(SIDE_LABEL[humanSide])}</span>
          <span className="bf-hud__tag">
            {t("You")} · {t(FACTION_TITLE[humanSide])}
          </span>
        </span>
      </div>

      <div className="bf-hud__center">
        <div className="bf-hud__turn">
          <span className="bf-hud__turn-label">{t("Turn")}</span>
          <span className="bf-hud__turn-value" data-testid="turn-indicator">
            {view.turn} / 6
          </span>
        </div>

        <span
          className="bf-hud__phase"
          data-phase={view.phase}
          data-testid="phase-indicator"
        >
          {t(PHASE_LABEL[view.phase] ?? view.phase)}
        </span>

        <span
          className="bf-hud__initiative"
          data-side={view.initiative}
          data-testid="initiative-indicator"
          aria-label={`Initiative: ${t(SIDE_LABEL[view.initiative])} ${
            view.initiative === humanSide ? "(you)" : "(opponent)"
          }`}
        >
          <FactionEmblem side={view.initiative} className="bf-hud__init-emblem" />
          <span className="bf-hud__init-label">{t("Initiative")}</span>
          <span className="bf-hud__init-side">
            {t(SIDE_LABEL[view.initiative])}
            {" " + t(view.initiative === humanSide ? "(you)" : "(opponent)")}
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
          <span className="bf-hud__name" title={opponent && `@${opponent.username}`}>{opponent ? `@${opponent.username}` : t(SIDE_LABEL[botSide])}</span>
          <span className="bf-hud__tag" data-testid="opponent-status">
            <span className="bf-hud__tag-prefix">{t("Opponent")} · </span>{t("Plan:")} {botPlanLabel}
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
