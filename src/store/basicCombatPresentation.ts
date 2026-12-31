import type { GameEvent, LaneIndex, PlayerView, PublicUnit } from "../engine/types";
import type { CombatFrame } from "./combatPlayback";

export interface BasicCombatBeat {
  lane: LaneIndex;
  stage: "pools" | "strike" | "impact" | "destruction" | "scores";
  pools: GameEvent[];
}

export interface BasicCombatSample {
  event: GameEvent;
  view: PlayerView;
  ghost?: PublicUnit;
}

export function isBasicCombatEvent(event: GameEvent) {
  return event.type === "ATTACK_POOL" ||
    (event.type === "DAMAGE_PREVENTED" && event.data?.basic === true) ||
    (event.type === "HP_CHANGED" && event.data?.reason === "basic-combat") ||
    (event.type === "CHARACTER_REMOVED" && event.data?.cause === "basic-combat") ||
    (event.type === "DAMAGE_RESOLVED" && event.data?.reason === "basic-combat");
}

/** Re-stage the already resolved public batch without replaying combat commands. */
export function basicCombatFrames(samples: BasicCombatSample[], before: PlayerView): CombatFrame[] {
  const first = samples[0];
  if (!first) return [];
  const v3 = first.view.rules === "V3";
  const committed = samples.at(-1)!.view;
  let view: PlayerView = {
    ...first.view,
    // Prevention counters are consumed before the engine emits its first pool.
    lanes: first.view.lanes.map((lane) => ({
      ...lane, location: before.lanes[lane.lane].location,
    })) as PlayerView["lanes"],
  };
  const frames: CombatFrame[] = [];
  for (const lane of [0, 1, 2] as const) {
    const local = samples.filter(({ event }) => event.data?.lane === lane);
    const pools = local.map(({ event }) => event).filter((event) =>
      event.type === "ATTACK_POOL" && Array.isArray(event.data?.targetIds) && event.data.targetIds.length > 0);
    const settled = v3 ? committed.lanes[lane] : local.at(-1)?.view.lanes[lane];
    function stage(stage: BasicCombatBeat["stage"], duration: number, events: GameEvent[] = [],
      ghosts: PublicUnit[] = []) {
      frames.push({
        view, events, ghosts, duration, kind: "Basic combat", basicSpent: stage !== "pools" && stage !== "strike",
        basic: { lane, stage, pools }, logThrough: null,
      });
    }
    function setLane(next: PlayerView["lanes"][number]) {
      const lanes = [...view.lanes] as PlayerView["lanes"];
      lanes[lane] = next;
      view = { ...view, lanes };
    }

    if (!settled || !pools.length || (v3 && !pools.some((pool) => Number(pool.data?.amount) > 0))) {
      if (v3 && settled) setLane(settled);
      continue;
    }
    stage("pools", 475);
    stage("strike", 250, pools);
    const blocked = local.map(({ event }) => event).filter((event) => event.type === "DAMAGE_PREVENTED");
    const consumed = local.map(({ event }) => event).filter((event) =>
      event.type === "WARD_CHANGED" || event.type === "SHIELD_CHANGED");
    const immune = local.map(({ event }) => event).filter((event) =>
      event.type === "DAMAGE_RESOLVED" && (event.v3?.damage?.incoming ?? 0) > 0 &&
      Array.isArray(event.data?.immuneIds) && event.data.immuneIds.length > 0);
    const attackers = new Set(pools.flatMap((pool) => pool.data?.attackerIds as string[]));
    const damage = local.map(({ event }) => event).filter((event) => event.type === "HP_CHANGED");
    const guardian = damage.filter((event) => event.actor === "GUARDIAN");
    const shadow = damage.filter((event) => event.actor === "SHADOW");
    const count = Math.max(1, guardian.length, shadow.length);
    const blockBeat = (event: GameEvent) => {
      if (!v3) return 0;
      const attacks = event.actor === "GUARDIAN" ? guardian : shadow;
      const next = attacks.findIndex((hit) => hit.id > event.id);
      return next < 0 ? Math.max(0, attacks.length - 1) : next;
    };
    for (let index = 0; index < count; index++) {
      // The nth allocation from each incoming pool shares one impact beat.
      const impacts = [guardian[index], shadow[index]].filter((event): event is GameEvent => !!event);
      const prevention = blocked.filter((event) => blockBeat(event) === index);
      const broken = consumed.filter((event) => prevention.some((block) =>
        block.v3?.prevention === (event.type === "WARD_CHANGED" ? "CHARACTER_WARD" : "FULL_SHIELD") &&
        block.targetIds?.[0] === event.targetIds?.[0]));
      const hp = new Map(impacts.map((event) => [event.targetIds?.[0], event.after]));
      const applyHp = (unit: PublicUnit | null) => {
        if (!unit) return unit;
        const value = hp.get(unit.instanceId);
        if (!unit.combat) return value == null ? unit : { ...unit, hp: value };
        const wardSpent = broken.some((event) => event.type === "WARD_CHANGED" && event.targetIds?.includes(unit.instanceId));
        const shieldSpent = broken.some((event) => event.type === "SHIELD_CHANGED" && event.targetIds?.includes(unit.instanceId));
        return { ...unit, hp: value ?? unit.hp, combat: {
          ...unit.combat,
          ward: wardSpent ? undefined : unit.combat.ward,
          fullShield: shieldSpent ? undefined : unit.combat.fullShield,
          normalAttackUsedThisTurn: unit.combat.normalAttackUsedThisTurn || attackers.has(unit.instanceId),
        } };
      };
      const active = view.lanes[lane];
      setLane({
        ...active, location: settled.location,
        units: { GUARDIAN: active.units.GUARDIAN.map(applyHp), SHADOW: active.units.SHADOW.map(applyHp) },
      });
      stage("impact", count === 1 ? 445 : 400, [
        ...prevention, ...broken, ...(index === 0 ? immune : []), ...impacts,
      ]);
    }
    const removals = local.filter(({ event }) => event.type === "CHARACTER_REMOVED");
    if (removals.length) {
      setLane({ ...settled, scores: view.lanes[lane].scores });
      stage("destruction", 350, removals.map(({ event }) => event), removals.flatMap(({ ghost }) => ghost ? [ghost] : []));
    }
    setLane(settled);
    stage("scores", 260);
  }
  const last = frames.at(-1);
  if (last) last.logThrough = samples.at(-1)!.event.id;
  return frames;
}
