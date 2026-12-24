import { describe, expect, it } from "vitest";
import { combatSounds } from "../../src/audio/audioRouting";
import { getPlayerView } from "../../src/engine/gameState";
import type { GameEvent } from "../../src/engine/types";
import type { CombatFrame } from "../../src/store/combatPlayback";
import { addUnit, baseState } from "../helpers";

function event(id: number, type: GameEvent["type"], details: Partial<GameEvent> = {}): GameEvent {
  return { id, type, turn: 2, message: type, ...details };
}

function frame(events: GameEvent[]): CombatFrame {
  return {
    events, view: getPlayerView(baseState(), "GUARDIAN"), ghosts: [],
    kind: "Damage", duration: 400, basicSpent: true,
  };
}

describe("combat audio routing", () => {
  it("groups simultaneous actual damage and ignores bookkeeping and older events", () => {
    const presented = frame([
      event(1, "CARD_DEPLOYED"), event(2, "HP_CHANGED", { before: 4, after: 2, data: { reason: "basic-combat" } }),
      event(3, "DAMAGE_DEALT", { before: 4, after: 2 }),
      event(4, "HP_CHANGED", { before: 2, after: 0, data: { reason: "basic-combat" } }),
    ]);
    expect(combatSounds(presented, null, 1)).toEqual(["damage"]);
    expect(combatSounds(presented, null, 4)).toEqual([]);
  });

  it("separates healing, ward blocks, max HP, and Attack changes", () => {
    const presented = frame([
      event(1, "HP_CHANGED", { before: 4, after: 4, data: { reason: "heal" } }),
      event(2, "HP_CHANGED", { before: 4, after: 6, data: { reason: "heal" } }),
      event(3, "DAMAGE_PREVENTED", { before: 3, after: 1 }),
      event(4, "HP_CHANGED", { before: 4, after: 5, data: { reason: "max-hp" } }),
      event(5, "POWER_CHANGED", { before: 1, after: 3 }),
      event(6, "POWER_CHANGED", { before: 3, after: 1 }),
    ]);
    expect(combatSounds(presented, null, 0)).toEqual(["heal", "block", "buff", "debuff"]);
  });

  it("only cues visible draws and explicit bonus Energy on the local side", () => {
    const presented = frame([
      event(1, "CARD_DRAWN", { actor: "SHADOW", privateTo: "SHADOW" }),
      event(2, "CARD_DRAWN", { actor: "GUARDIAN", privateTo: "GUARDIAN" }),
      event(3, "ENERGY_CHANGED", { actor: "GUARDIAN", before: 3, after: 1 }),
      event(4, "ENERGY_CHANGED", { actor: "SHADOW", after: 4, data: { bonus: 1 } }),
      event(5, "ENERGY_CHANGED", { actor: "GUARDIAN", after: 4, data: { bonus: 1 } }),
      event(6, "LOCATION_REVEALED"),
      event(7, "ENERGY_CHANGED", { actor: "GUARDIAN", after: 5, data: { bonus: 0 } }),
    ]);
    expect(combatSounds(presented, null, 0)).toEqual(["draw", "energy", "reveal"]);
    expect(combatSounds(presented, null, 6)).toEqual([]);
  });

  it("cues entering Bhashar Alok and a fully blocked hit without an impact", () => {
    const position = baseState({ locations: ["TE-L09", "TE-L01", "TE-L04"] });
    const before = getPlayerView(position, "GUARDIAN");
    addUnit(position, "GUARDIAN", 0, "TE-027");
    const deployment = { ...frame([event(1, "CARD_DEPLOYED")]), view: getPlayerView(position, "GUARDIAN") };
    expect(combatSounds(deployment, before, 0)).toEqual(["deploy", "protection"]);
    const prevented = { ...deployment, events: [
      event(2, "ATTACK_POOL", { data: { amount: 3 } }),
      event(3, "DAMAGE_PREVENTED", { before: 3, after: 0 }),
      event(4, "DAMAGE_PREVENTED", { before: 1, after: 1 }),
    ] };
    expect(combatSounds(prevented, deployment.view, 1)).toEqual(["attack", "block"]);
  });

  it("routes abilities, movement, summons and destruction once per presentation", () => {
    const presented = frame([
      event(1, "ABILITY_TRIGGERED"), event(2, "LOCATION_TRIGGERED"),
      event(3, "CHARACTER_MOVED"), event(4, "TOKEN_SUMMONED"),
      event(5, "CHARACTER_REMOVED"), event(6, "CHARACTER_REMOVED"),
    ]);
    expect(combatSounds(presented, null, 0)).toEqual(["ability", "move", "summon", "destroy"]);
  });

  it("cues the special attack with its ability activation", () => {
    const presented = frame([
      event(1, "ABILITY_TRIGGERED", { data: { trigger: "ON_DAMAGE_SURVIVED" } }),
    ]);
    expect(combatSounds(presented, null, 0)).toEqual(["ability", "attack"]);
  });
});
