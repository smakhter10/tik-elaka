import type { GameEvent, LaneIndex, PublicUnit, Side } from "../engine/types";

export type EffectFamily = "heal" | "drain" | "damage" | "protect" | "shield" | "ward" |
  "reactivate" | "immune" | "buff" | "debuff" | "hp" | "move" | "summon" | "draw" | "energy" | "copy";

export interface AbilityImpact {
  eventId: number;
  effect: EffectFamily;
  targets: string[];
  amount: number;
  actor?: Side;
  from?: LaneIndex;
  to?: LaneIndex;
  copiedFrom?: string;
}

export interface AbilityFocus {
  id: number;
  source: PublicUnit;
  reaction: boolean;
  impacts: AbilityImpact[];
}

export interface SpotlightFrame {
  focus: AbilityFocus;
  stage: "reveal" | "effect";
  impacts: AbilityImpact[];
  exit: boolean;
}

export const SPOTLIGHT_REVEAL_MS = 1580;
export const SPOTLIGHT_RETURN_MS = 240;

export function immuneTargets(event: GameEvent): string[] {
  return event.type === "DAMAGE_RESOLVED" && event.data?.reason !== "damage" &&
    event.data?.reason !== "location" && (event.v3?.damage?.incoming ?? 0) > 0 &&
    Array.isArray(event.data?.immuneIds) ? event.data.immuneIds as string[] : [];
}

export function abilityImpact(event: GameEvent, copiedFrom?: string): AbilityImpact | undefined {
  const result = (effect: EffectFamily, amount = 1): AbilityImpact => ({
    eventId: event.id, effect, amount, actor: event.actor,
    targets: event.targetIds ?? [], copiedFrom: event.v3?.copiedFromId ?? copiedFrom,
  });
  const delta = (event.after ?? 0) - (event.before ?? 0);
  switch (event.type) {
    case "HP_CHANGED":
      if (!delta) return;
      if (event.data?.reason === "max-hp") return result("hp", delta);
      return result(delta > 0 ? event.v3?.drainFrom ? "drain" : "heal" : "damage", Math.abs(delta));
    case "DAMAGE_PREVENTED": {
      const blocked = Number(event.data?.prevented ?? -delta);
      return blocked > 0 ? result("protect", blocked) : undefined;
    }
    case "DAMAGE_RESOLVED": {
      const targets = immuneTargets(event);
      return targets.length ? { ...result("immune", targets.length), targets } : undefined;
    }
    case "SHIELD_CHANGED": return event.data?.action === "applied" ? result("shield") : undefined;
    case "WARD_CHANGED": return event.data?.action === "applied" ? result("ward", event.after) : undefined;
    case "REACTIVATED": return result("reactivate");
    case "POWER_CHANGED": return delta && event.data?.reason !== "expiry"
      ? result(copiedFrom || event.v3?.copiedFromId ? "copy" : delta > 0 ? "buff" : "debuff", delta) : undefined;
    case "CHARACTER_MOVED": return { ...result("move"), from: laneIndex(event.data?.from), to: laneIndex(event.data?.to) };
    case "TOKEN_SUMMONED": return result("summon");
    case "CARD_DRAWN": return result("draw");
    case "ENERGY_CHANGED": return delta > 0 ? result("energy", delta) : undefined;
    default: return;
  }
}

export function isMajorAbility(focus: AbilityFocus): boolean {
  if (!focus.source.combat) return true;
  const effects = new Set(focus.impacts.map(({ effect }) => effect));
  const targets = new Set(focus.impacts.flatMap(({ targets }) => targets));
  return focus.reaction || effects.has("shield") || effects.has("reactivate") ||
    focus.source.variantId === "TE-002:shadow" || targets.size > 1 || effects.size > 1;
}

function laneIndex(value: unknown): LaneIndex | undefined {
  return value === 0 || value === 1 || value === 2 ? value : undefined;
}

export function impactLabel(effect: EffectFamily, amount: number) {
  switch (effect) {
    case "heal": return `+${amount} HP restored`;
    case "drain": return `+${amount} HP from Life Drain`;
    case "damage": return `${amount} HP lost`;
    case "protect": return `${amount} damage blocked`;
    case "immune": return amount === 1 ? "Target immune" : `${amount} targets immune`;
    case "shield": return amount === 1 ? "Protected" : `${amount} allies protected`;
    case "ward": return `Ward ${amount}`;
    case "reactivate": return "Attacks again";
    case "hp": return `+${amount} max & current HP`;
    case "copy":
    case "buff":
    case "debuff": return `${amount > 0 ? "+" : ""}${amount} Attack`;
    case "move": return amount === 1 ? "1 Echo moved" : `${amount} Echoes moved`;
    case "summon": return amount === 1 ? "1 Echo summoned" : `${amount} Echoes summoned`;
    case "draw": return amount === 1 ? "1 card drawn" : `${amount} cards drawn`;
    case "energy": return `+${amount} Energy`;
  }
}
