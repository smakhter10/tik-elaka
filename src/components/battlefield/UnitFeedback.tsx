import { useText } from "../../i18n/useText";
import { useContext } from "react";
import { gameplayArt } from "../../data/gameplayArt";
import { getLocationDefinition } from "../../data/index";
import type { PlayerView, PublicUnit } from "../../engine/types";
import { CardEffectsOverlay, type VfxPlayback } from "../vfx/CardEffectsOverlay";
import { CombatPresentation } from "./combatPresentation";
import { abilityImpact, immuneTargets } from "../../store/abilityPresentation";

export function UnitFeedback({ unit, view, ghost }: { unit: PublicUnit; view: PlayerView; ghost: boolean }) {
  const t = useText();
  const { frame, speed } = useContext(CombatPresentation);
  const location = view.lanes[unit.lane].location;
  const handler = location.revealed && location.definitionId && getLocationDefinition(location.definitionId)?.handler;
  const immunity = handler === "TE-L09";
  const ward = handler === "TE-L08" && location.counters[unit.owner] === 0;
  const shield = !!unit.combat?.fullShield;
  const characterWard = unit.combat?.ward;
  const reactivated = unit.combat?.reactivatedThisTurn && !unit.combat.normalAttackUsedThisTurn && unit.hp > 0;
  const events = frame?.events.filter((event) =>
    event.sourceId === unit.instanceId || event.targetIds?.includes(unit.instanceId) ||
    (Array.isArray(event.data?.attackerIds) && event.data.attackerIds.includes(unit.instanceId)),
  ) ?? [];
  const attacking = events.some((e) => e.type === "ATTACK_POOL" ||
    (e.type === "ABILITY_TRIGGERED" && e.data?.trigger === "ON_DAMAGE_SURVIVED")) ||
    (frame?.basic?.stage === "pools" && frame.basic.pools.some(({ data }) =>
      Array.isArray(data?.attackerIds) && data.attackerIds.includes(unit.instanceId)));
  const ready = view.phase === "RESOLVE" && unit.origin === "HAND" && unit.hp > 0 &&
    (unit.combat ? !unit.combat.normalAttackUsedThisTurn && (reactivated || unit.deploymentTurn === view.turn)
      : !frame?.basicSpent && unit.deploymentTurn === view.turn);
  const appearance = events.find((e) =>
    e.type === "CARD_DEPLOYED" || ((e.type === "TOKEN_SUMMONED" || e.type === "CHARACTER_MOVED") && e.targetIds?.includes(unit.instanceId)));
  const targets = frame?.events.filter((event) => event.targetIds?.includes(unit.instanceId)) ?? [];
  const impacts = targets.flatMap((event) => {
    if (!view.rules && event.type === "DAMAGE_PREVENTED" && event.data?.basic === true) return [];
    const impact = abilityImpact(event);
    return impact && impact.targets.includes(unit.instanceId) ? [impact] : [];
  });
  const playbacks: VfxPlayback[] = impacts.flatMap(({ eventId, effect }) =>
    effect === "heal" || effect === "drain" || effect === "damage" ?
      [{ id: String(eventId), effectId: effect === "damage" ? "damage-impact" : "healing" }] : []);
  const blocked = impacts.filter(({ effect }) => effect === "protect").reduce((value, { amount }) => value + amount, 0);
  const immune = (frame?.events.some((event) => immuneTargets(event).includes(unit.instanceId)) ?? false) && !blocked;
  const mod = impacts.find(({ effect }) => effect === "buff" || effect === "debuff" || effect === "copy");
  const activating = events.some((event) => event.type === "ABILITY_TRIGGERED" && event.sourceId === unit.instanceId);
  const icon = gameplayArt("icons/abilities/protection-icon.webp");
  return <>
    <span className="bf-unit-status" data-attack={attacking ? "attacking" : ready ? "ready" : "spent"}
      data-ghost={ghost} data-appearance={appearance?.type}
      data-move={appearance?.type === "CHARACTER_MOVED" && !unit.combat
        ? Number(appearance.data?.from) < unit.lane ? "right" : "left" : undefined}
      data-protection={shield || immunity ? "immunity" : characterWard ? "character-ward" : ward ? "ward" : undefined}
      data-full-shield={shield || undefined}
      data-reactivated={!!reactivated || undefined}
      data-hit={blocked || immune ? "blocked" : undefined}
      data-modifier={mod && (mod.amount > 0 ? "up" : "down")}
      data-activation={activating || undefined}
      data-reaction={events.some((event) => event.type === "ABILITY_TRIGGERED" &&
        event.data?.trigger === "ON_DAMAGE_SURVIVED") || undefined}
      aria-label={attacking ? "Attacking" : ready ? "Basic attack ready" : "Basic attack unavailable"}>
      {(ward || immunity || shield || characterWard) && <span className="bf-unit-protection">
        <img alt={shield ? t("Full Shield") : immunity ? "Immune to HP damage" : characterWard ? "" : "Fortress Ward ready"} src={icon} />
        {characterWard && <strong aria-label={`Ward ${characterWard.amount}`}>{characterWard.amount}</strong>}
      </span>}
      {reactivated && <span className="bf-reactivation-badge" aria-label={t("Reactivated for basic combat")} title={t("Attacks again")}>↻</span>}
      {(unit.flags.reactionUsed === true || Object.values(unit.combat?.oncePerMatchFlags ?? {}).some(Boolean)) &&
        <img className="bf-reaction-spent" alt={t("Damage reaction spent")}
        src={gameplayArt("icons/abilities/reflection-icon.webp")} />}
    </span>
    {(blocked > 0 || immune || impacts.some(({ effect }) =>
      effect !== "protect" && effect !== "immune" && effect !== "move" && effect !== "summon")) &&
      <div className="bf-unit-float" key={frame?.events[0]?.id}>
        {blocked > 0 && <span data-kind="protection">{t("BLOCKED") + " "} {blocked}</span>}
        {immune && <span data-kind="protection">{t("IMMUNE")}</span>}
        {impacts.map(({ eventId, effect, amount }) => {
          switch (effect) {
            case "shield": return <span key={eventId} data-kind="protection">{t("PROTECTED")}</span>;
            case "ward": return <span key={eventId} data-kind="protection">{t("WARD") + " "} {amount}</span>;
            case "reactivate": return <span key={eventId} data-kind="reactivate">{t("ATTACKS AGAIN")}</span>;
            case "hp": return <span key={eventId} data-kind="max-hp">MAX HP +{amount}</span>;
            case "drain":
            case "heal": return <span key={eventId} data-kind="heal">+{amount} {" " + t("HP")}</span>;
            case "damage": return <span key={eventId} data-kind="damage">−{amount} {" " + t("HP")}</span>;
            case "copy":
            case "buff":
            case "debuff": return <span key={eventId} data-kind={amount > 0 ? "buff" : "debuff"}>
              {amount > 0 ? "↑ +" : "↓ −"}{Math.abs(amount)} {" " + t("ATK")}
            </span>;
            default: return null;
          }
        })}
      </div>}
    {playbacks.length > 0 && speed > 0 &&
      <CardEffectsOverlay playbacks={playbacks} speed={speed} sizeScale={1.15} />}
  </>;
}
