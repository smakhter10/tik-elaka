import type {
  CardInstance, GameEvent, LaneIndex, MatchState, Side, V3DamageAccounting, V3EventDetails,
} from "./types";
import { otherSide, pushEvent, removeUnit, unitLabel, unitsInLane } from "./helpers";
import { livingUnit, protectionEvent } from "./v3Actions";
import { v3Target } from "./v3Rules";

type Cause = "basic-combat" | "damage" | "overflow" | "location";
type Prevention = NonNullable<V3EventDetails["prevention"]>;
export interface DirectHit { targetId: string; amount: number }

interface Target {
  unit: CardInstance;
  hp: number;
  ward: number;
  shield: boolean;
  locationImmune: boolean;
}

interface Change {
  target: Target;
  type: "hp" | Prevention;
  before: number;
  after: number;
  ward?: number;
}

interface Hit {
  actor?: Side;
  lane?: LaneIndex;
  targetIds: string[];
  immuneIds: string[];
  result: V3DamageAccounting;
  changes: Change[];
}

/** One transaction for both factions' basic pools or a common-snapshot direct group. */
export class V3DamageBatch {
  readonly id: number;
  private readonly targets = new Map<string, Target>();
  private readonly spentLaneWards = new Map<string, { lane: LaneIndex; side: Side }>();
  private readonly hits: Hit[] = [];

  constructor(
    private readonly state: MatchState,
    private readonly events: GameEvent[],
    private readonly cause: Cause,
    private readonly source?: { id: string; side: Side; metadata: V3EventDetails },
  ) {
    this.id = state.nextEventId;
  }

  private snapshot(unit: CardInstance): Target {
    const found = this.targets.get(unit.instanceId);
    if (found) return found;
    const { location } = this.state.lanes[unit.lane];
    const { combat } = unit;
    const target: Target = {
      unit, hp: unit.hp,
      ward: combat?.ward?.amount ?? 0,
      shield: !!combat?.fullShield,
      locationImmune: location.revealed && location.definitionId === "TE-L09",
    };
    this.targets.set(unit.instanceId, target);
    return target;
  }

  private startHit(amount: number, targets: Target[], lane?: LaneIndex, actor = this.source?.side): Hit {
    const hit: Hit = {
      actor, lane, targetIds: targets.map(({ unit }) => unit.instanceId),
      immuneIds: targets.filter(({ locationImmune }) => locationImmune).map(({ unit }) => unit.instanceId),
      result: { incoming: Math.max(0, amount), prevented: 0, actualHpLost: 0, overkill: 0, unused: 0 },
      changes: [],
    };
    this.hits.push(hit);
    return hit;
  }

  private prevent(hit: Hit, target: Target, type: Prevention, before: number, after: number, ward?: number) {
    hit.result.prevented += before - after;
    hit.changes.push({ target, type, before, after, ward });
    return after;
  }

  private applyLaneWard(hit: Hit, target: Target, incoming: number): number {
    const { lane, owner: side } = target.unit;
    const { location } = this.state.lanes[lane];
    const key = `${lane}:${side}`;
    if (incoming <= 0 || !location.revealed || location.definitionId !== "TE-L08" ||
        location.counters[side] || this.spentLaneWards.has(key)) return incoming;
    this.spentLaneWards.set(key, { lane, side });
    return this.prevent(hit, target, "LOCATION_WARD", incoming, Math.max(0, incoming - 2));
  }

  private allocate(hit: Hit, target: Target, incoming: number): number {
    let remaining = incoming;
    if (remaining <= 0) return remaining;
    if (target.shield) {
      target.shield = false;
      return this.prevent(hit, target, "FULL_SHIELD", remaining, 0);
    }
    if (target.ward > 0) {
      remaining = this.prevent(hit, target, "CHARACTER_WARD", remaining,
        Math.max(0, remaining - target.ward), target.ward);
      target.ward = 0;
    }
    const taken = Math.min(target.hp, remaining);
    if (taken > 0) {
      const before = target.hp;
      target.hp -= taken;
      hit.changes.push({ target, type: "hp", before, after: target.hp });
      hit.result.actualHpLost += taken;
    }
    return remaining - taken;
  }

  directGroup(hits: readonly DirectHit[]): V3DamageAccounting[] {
    const ordered = [...new Map(hits.map((hit) => [hit.targetId, hit])).values()]
      .map((hit) => ({ ...hit, unit: livingUnit(this.state, hit.targetId) }))
      .sort((a, b) => (a.unit?.deploymentSequence ?? Infinity) - (b.unit?.deploymentSequence ?? Infinity));
    return ordered.map(({ unit, amount }) => {
      const target = unit && this.snapshot(unit);
      const hit = this.startHit(amount, target ? [target] : [], unit?.lane);
      const incoming = hit.result.incoming;
      if (!target || target.hp <= 0) {
        hit.result.unused = incoming;
        hit.targetIds = []; // An absent target identity is not a presentation target.
      } else if (target.locationImmune && incoming > 0) {
        this.prevent(hit, target, "LOCATION_IMMUNITY", incoming, 0);
      } else {
        hit.result.overkill = this.allocate(hit, target, target.shield ? incoming : this.applyLaneWard(hit, target, incoming));
      }
      return hit.result;
    });
  }

  overflow(actor: Side, lane: LaneIndex, amount: number): V3DamageAccounting {
    const targets = unitsInLane(this.state.lanes[lane], otherSide(actor)).filter(({ hp }) => hp > 0)
      .map((unit) => this.snapshot(unit));
    const hit = this.startHit(amount, targets, lane, actor);
    const vulnerable = targets.filter((target) => !target.locationImmune && target.hp > 0)
      .sort((a, b) => a.hp - b.hp || a.unit.deploymentSequence - b.unit.deploymentSequence);
    if (!vulnerable.length) {
      // Immunity skips overflow targets without spending any of the pool.
      hit.result.unused = hit.result.incoming;
      return hit.result;
    }
    const first = vulnerable[0]!;
    let remaining = first.shield ? hit.result.incoming : this.applyLaneWard(hit, first, hit.result.incoming);
    for (const target of vulnerable) {
      remaining = this.allocate(hit, target, remaining);
      if (remaining <= 0) break;
    }
    hit.result.overkill = remaining;
    return hit.result;
  }

  commit(): string[] {
    const { state, events, cause, source } = this;
    const metadata = { ...source?.metadata, batchId: this.id };
    for (const { lane, side } of this.spentLaneWards.values()) state.lanes[lane].location.counters[side] = 1;
    for (const target of this.targets.values()) {
      target.unit.hp = target.hp;
    }
    for (const { changes } of this.hits) for (const { ward, target, type } of changes) {
      if (!target.unit.combat) continue;
      if (ward) delete target.unit.combat.ward;
      if (type === "FULL_SHIELD") delete target.unit.combat.fullShield;
    }
    const damaged = new Set<string>();
    for (const hit of this.hits) {
      const common = { actor: hit.actor, sourceId: source?.id };
      for (const change of hit.changes) {
        const { unit } = change.target;
        const target = { ...common, targetIds: [unit.instanceId], before: change.before, after: change.after };
        const v3 = { ...metadata, ...v3Target(unit) };
        const amount = change.before - change.after;
        if (change.type === "hp") {
          damaged.add(unit.instanceId);
          const event = {
            ...target, message: `${unitLabel(unit)} took ${amount} damage`,
            data: { reason: cause, amount, lane: unit.lane }, v3,
          };
          pushEvent(state, events, { ...event, type: "HP_CHANGED" });
          pushEvent(state, events, { ...event, type: "DAMAGE_DEALT" });
        } else {
          pushEvent(state, events, {
            ...target, type: "DAMAGE_PREVENTED", message: `${amount} damage prevented`,
            data: { basic: cause === "basic-combat", lane: unit.lane, defenderSide: unit.owner, prevented: amount },
            v3: { ...v3, prevention: change.type },
          });
          if (change.ward) protectionEvent(state, events, unit, "WARD", change.ward, 0, "consumed", metadata);
          if (change.type === "FULL_SHIELD") protectionEvent(state, events, unit, "SHIELD", 1, 0, "consumed", metadata);
        }
      }
      pushEvent(state, events, {
        ...common, type: "DAMAGE_RESOLVED", targetIds: hit.targetIds,
        message: `${hit.result.actualHpLost} HP lost`,
        data: { reason: cause, lane: hit.lane, immuneIds: hit.immuneIds },
        v3: { ...metadata, damage: hit.result },
      });
    }
    for (const id of damaged) {
      const target = this.targets.get(id)!;
      if (target.hp === 0) removeUnit(state, events, target.unit, cause, metadata);
    }
    return [...damaged].filter((id) => livingUnit(state, id));
  }
}
