import { useText } from "../i18n/useText";
import { AbilityIcons } from "./cards/AbilityIcons";
import { InspectionStats } from "./cards/InspectionStats";
import type { CardDefinition, PlayerView, PublicUnit, Side, V3CardDefinition } from "../engine/types";
import { getLocationDefinition } from "../data/index";
import { locationArtworkUrl } from "../data/artwork";
import { getCharacterIdentity, getFactionCardDefinition } from "../data/combatV3";
import type { InspectorTarget } from "../store/useAppStore";
import { SIDE_LABEL } from "../utils/describe";
import { cardDataForUnit, characterCardData, locationSchedule } from "./battlefield/battlefieldData";
import "./panels.css";

function findPublicUnit(view: PlayerView, instanceId: string) {
  return view.lanes.flatMap(({ units }) => [...units.GUARDIAN, ...units.SHADOW])
    .find((unit) => unit?.instanceId === instanceId);
}

function revealedLocation(view: PlayerView, lane: 0 | 1 | 2) {
  const location = view.lanes[lane].location;
  return location.revealed && location.definitionId ? getLocationDefinition(location.definitionId) : undefined;
}

export function inspectionTitle(target: InspectorTarget, view: PlayerView): string {
  if (target.kind === "card") return getCharacterIdentity(target.definitionId)?.name ?? "Echo";
  if (target.kind === "location") return revealedLocation(view, target.lane)?.name ?? "Concealed location";
  const unit = findPublicUnit(view, target.instanceId);
  return unit ? cardDataForUnit(unit).name : "Echo";
}

function CardBody({ def, side, unit }: { def: CardDefinition | V3CardDefinition; side: Side; unit?: PublicUnit }) {
  const t = useText();
  const data = characterCardData(def, side, unit);
  const ability = data.rules === "V3" && "faction" in def ? def.ability : undefined;
  const uses = ability && unit?.combat?.abilityUses[ability.id];
  return (
    <div className="te-inspector" data-faction={unit?.owner}>
      <div className="te-inspector__identity">
        {unit && <img className="te-inspector__portrait" src={data.artworkUrl} alt="" />}
        <div>
          {unit && <p><strong>{t(SIDE_LABEL[unit.owner])}</strong> · Lane {unit.lane + 1}</p>}
          <InspectionStats energy={def.energy} attack={unit?.attack ?? def.attack} hp={unit?.hp ?? def.hp}
            maxHp={unit?.maxHp ?? def.hp} current={!!unit} />
        </div>
      </div>
      <div className="te-inspector__effect">
        <h4>{!data.rules && <AbilityIcons definitionId={data.id} />}{t(data.abilityName)}</h4>
        {data.timings && <p className="te-inspector__meta">{data.timings.split(" · ").map((timing) => t(timing)).join(" · ")}
          {data.role && ` · ${t(data.role)}`}</p>}
        <p>{t(data.abilityDescription)}</p>
        {!!uses && ability?.usageLimit && <p className="te-inspector__meta">{uses}/{ability.usageLimit.maxPerMatch} uses spent.</p>}
        {unit?.combat?.fullShield && <p className="te-inspector__meta">{t("Full Shield blocks the next eligible hit completely, then breaks.")}</p>}
        {unit?.combat?.ward && <p className="te-inspector__meta">{t("Ward") + " "} {unit.combat.ward.amount} absorbs damage from the next eligible hit.</p>}
        {unit?.combat?.reactivatedThisTurn && <p className="te-inspector__meta">{t("Reactivated for this turn’s basic combat.")}</p>}
        {unit?.flags.reactionUsed === true && <p className="te-inspector__meta">Second Act spent this match.</p>}
        {typeof unit?.flags.jewelChorusBonus === "number" &&
          <p className="te-inspector__meta">Jewel Chorus bonus +{unit.flags.jewelChorusBonus} / +3.</p>}
      </div>
      {unit && (unit.attack !== def.attack || unit.hp !== def.hp || unit.maxHp !== def.hp) &&
        <p className="te-inspector__meta">Printed stats · {def.attack} Attack · {def.hp} {" " + t("HP")}</p>}
      <p className="te-inspector__meta">{"inspiration" in def ? def.inspiration : data.lore} · {data.id}</p>
    </div>
  );
}

export function Inspector({ target, view }: { target: InspectorTarget; view: PlayerView }) {
  const t = useText();
  if (target.kind === "card") {
    const def = getFactionCardDefinition(target.definitionId, view.side, view.rules);
    return def ? <CardBody def={def} side={view.side} /> : <p>{t("Unknown card.")}</p>;
  }
  if (target.kind === "unit") {
    const unit = findPublicUnit(view, target.instanceId);
    if (!unit) return <p>{t("That Echo is no longer on the board.")}</p>;
    if (!unit.definitionId) return (
      <div className="te-inspector">
        <p>{t(SIDE_LABEL[unit.owner])} · Summoned token · Lane {unit.lane + 1}</p>
        <InspectionStats attack={unit.attack} hp={unit.hp} maxHp={unit.maxHp} current />
        <p>{t("A summoned Echo occupies one slot and counts as an ally for abilities and lane scores.")}</p>
      </div>
    );
    const def = getFactionCardDefinition(unit.definitionId, unit.owner, view.rules);
    return def ? <CardBody def={def} side={unit.owner} unit={unit} /> : <p>{t("Unknown card.")}</p>;
  }

  const loc = view.lanes[target.lane].location;
  const def = revealedLocation(view, target.lane);
  if (!def) return <p>{t("Playable before reveal. Concealed locations have no active location effect.")}</p>;
  const artwork = locationArtworkUrl(def.id);
  const schedule = locationSchedule(loc);
  const nextEffect = schedule.find((turn) => turn >= view.turn);
  return (
    <div className="te-inspector">
      <div className="te-inspector__identity">
        {artwork && <img className="te-inspector__art" src={artwork} alt="" />}
        <div>
          <p>{t("Lane") + " "} {target.lane + 1} · Revealed on turn {loc.revealTurn}</p>
          <p className="te-inspector__meta">{def.inspiration}</p>
        </div>
      </div>
      <div className="te-inspector__effect">
        <h4>{t(def.abilityName)}</h4>
        <p>{t(def.description)}</p>
        {def.handler === "TE-L08" && <p className="te-inspector__meta">
          {t("Guardian") + " "} {loc.counters.GUARDIAN > 0 ? t("spent") : t("ready")} · Shadow {loc.counters.SHADOW > 0 ? t("spent") : t("ready")}
        </p>}
        {def.handler === "TE-L09" && <p className="te-inspector__meta">{t("HP damage immunity active.")}</p>}
        {schedule.length > 0 && view.phase === "PLAN" && <p className="te-inspector__meta">
          {nextEffect === undefined ? "Scheduled effect complete." : `Next effect at the end of turn ${nextEffect}.`}
        </p>}
      </div>
      <p className="te-inspector__lore">{def.lore} <small>{def.id}</small></p>
    </div>
  );
}
