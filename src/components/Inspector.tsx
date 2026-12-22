import type { CardDefinition, PlayerView, PublicUnit } from "../engine/types";
import { getCardDefinition, getLocationDefinition } from "../data/index";
import type { InspectorTarget } from "../store/useAppStore";
import { SIDE_LABEL, TRIGGER_LABEL, describeEffects } from "../utils/describe";

interface InspectorProps {
  target: InspectorTarget;
  view: PlayerView | null;
}

function findPublicUnit(view: PlayerView | null, instanceId: string): PublicUnit | null {
  if (!view) return null;
  for (const lane of view.lanes) {
    for (const side of ["GUARDIAN", "SHADOW"] as const) {
      for (const unit of lane.units[side]) {
        if (unit && unit.instanceId === instanceId) return unit;
      }
    }
  }
  return null;
}

function StatBox({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg bg-stone-100 px-2 py-1.5 text-center">
      <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">{label}</div>
      <div className="text-sm font-extrabold text-stone-900">{value}</div>
    </div>
  );
}

function CardBody({ def, unit }: { def: CardDefinition; unit?: PublicUnit }) {
  const modified =
    unit !== undefined &&
    (unit.power !== def.power || unit.hp !== def.hp || unit.maxHp !== def.hp);
  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-extrabold leading-tight text-stone-900">{def.name}</h3>
          <span className="badge shrink-0 bg-stone-900 text-white">{def.id}</span>
        </div>
        <p className="text-xs text-stone-500">{def.inspiration}</p>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <StatBox label="Energy" value={def.energy} />
        <StatBox label="Printed Power" value={def.power} />
        <StatBox label="Printed HP" value={def.hp} />
      </div>

      {unit ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950">
          <p className="font-bold">
            On the board ({SIDE_LABEL[unit.owner]}, lane {unit.lane + 1})
          </p>
          <p>
            Current: <strong>{unit.power} Power</strong>, <strong>{unit.hp}/{unit.maxHp} HP</strong>
            {modified ? " (modified from printed stats)" : " (printed stats)"}
          </p>
          {unit.flags.reactionUsed === true ? (
            <p>Second Act has already been used this match.</p>
          ) : null}
          {typeof unit.flags.jewelChorusBonus === "number" ? (
            <p>Jewel Chorus bonus so far: +{unit.flags.jewelChorusBonus} (maximum +3).</p>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2">
        <p className="text-sm font-bold text-stone-900">
          {def.ability.name}{" "}
          <span className="badge ml-1 bg-stone-200 align-middle text-stone-700">
            {TRIGGER_LABEL[def.ability.trigger]}
          </span>
        </p>
        <p className="mt-1 text-sm leading-snug text-stone-700">
          {describeEffects(def.ability.effects)}
        </p>
      </div>
    </div>
  );
}

function TokenBody({ unit }: { unit: PublicUnit }) {
  return (
    <div className="space-y-2.5">
      <div>
        <h3 className="text-lg font-extrabold leading-tight text-stone-900">Blank Echo</h3>
        <p className="text-xs text-stone-500">Summoned Echo token</p>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <StatBox label="Current Power" value={unit.power} />
        <StatBox label="Current HP" value={`${unit.hp}/${unit.maxHp}`} />
      </div>
      <p className="text-sm leading-snug text-stone-700">
        A blank Echo token. It has no printed Energy cost and no entry ability, occupies one slot,
        and counts as an ally for abilities and lane scores.
      </p>
    </div>
  );
}

export function Inspector({ target, view }: InspectorProps) {
  if (target.kind === "card") {
    const def = getCardDefinition(target.definitionId);
    if (!def) return <p className="text-sm text-stone-500">Unknown card.</p>;
    return <CardBody def={def} />;
  }

  if (target.kind === "unit") {
    const unit = findPublicUnit(view, target.instanceId);
    if (!unit) {
      return <p className="text-sm text-stone-500">That Echo is no longer on the board.</p>;
    }
    if (unit.definitionId === null) return <TokenBody unit={unit} />;
    const def = getCardDefinition(unit.definitionId);
    if (!def) return <p className="text-sm text-stone-500">Unknown card.</p>;
    return <CardBody def={def} unit={unit} />;
  }

  const loc = view?.lanes[target.lane].location;
  if (!loc || !loc.revealed || !loc.definitionId) {
    return (
      <div className="space-y-1.5">
        <h3 className="text-lg font-extrabold text-stone-900">Concealed location</h3>
        <p className="text-sm leading-snug text-stone-600">
          This location's name, ability and background remain hidden until it is revealed. One
          location is revealed at the start of each of turns 1, 2 and 3. Until then the lane is
          playable with no location effects.
        </p>
      </div>
    );
  }
  const def = getLocationDefinition(loc.definitionId);
  if (!def) return <p className="text-sm text-stone-500">Unknown location.</p>;
  const usedByEither = loc.counters.GUARDIAN > 0 || loc.counters.SHADOW > 0;
  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-extrabold leading-tight text-stone-900">{def.name}</h3>
          <span className="badge shrink-0 bg-stone-900 text-white">{def.id}</span>
        </div>
        <p className="text-xs text-stone-500">
          {def.inspiration} · Lane {target.lane + 1} · Revealed on turn {loc.revealTurn}
        </p>
      </div>
      <p className="text-sm italic leading-snug text-stone-600">{def.lore}</p>
      <div className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2">
        <p className="text-sm font-bold text-stone-900">{def.abilityName}</p>
        <p className="mt-1 text-sm leading-snug text-stone-700">{def.description}</p>
      </div>
      {usedByEither ? (
        <p className="text-xs text-stone-600">
          Once-per-side counter — Guardian: {loc.counters.GUARDIAN > 0 ? "used" : "unused"} ·
          Shadow: {loc.counters.SHADOW > 0 ? "used" : "unused"}
        </p>
      ) : null}
    </div>
  );
}
