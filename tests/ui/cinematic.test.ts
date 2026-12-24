import { describe, expect, it } from "vitest";
import { addUnit, baseState } from "../helpers";
import { LOCATIONS } from "../../src/data/index";
import type { GameEvent, MatchState, Side } from "../../src/engine/types";
import { getPlayerView } from "../../src/engine/gameState";
import { locationSummary } from "../../src/components/battlefield/locationSummary";
import { LOCATION_SUMMARIES } from "../../src/components/battlefield/locationCopy";
import { handGesture } from "../../src/components/battlefield/useHandDrag";
import { abilityImpact } from "../../src/store/abilityPresentation";
import { resolveTurnPlayback } from "../../src/store/combatPlayback";
import { sanitizePreferences } from "../../src/services/preferences";

function pending(state: MatchState, id: string, owner: Side = "GUARDIAN") {
  const unit = addUnit(state, owner, 0, id, { deploymentTurn: state.turn });
  state.phase = "RESOLVE";
  state.players.GUARDIAN.locked = state.players.SHADOW.locked = true;
  state.pendingEntries.push({
    definitionId: id, instanceId: unit.instanceId, lane: 0, owner, printedEnergy: 5,
  });
  return unit;
}

describe("cinematic presentation", () => {
  it("covers all 18 locations and keeps concealed data private", () => {
    expect(Object.keys(LOCATION_SUMMARIES).sort()).toEqual(LOCATIONS.map((loc) => loc.id).sort());
    const state = baseState({ locations: ["TE-L08", "TE-L16", "TE-L13"] });
    const ward = state.lanes[0].location;
    ward.counters.GUARDIAN = 1;
    const view = getPlayerView(state, "GUARDIAN");
    expect(locationSummary(view.lanes[0].location, 1)?.timing).toBe("G spent · S ready");
    expect(locationSummary({ ...view.lanes[1].location, definitionId: "TE-L16" }, 1)).toBeUndefined();
    expect(locationSummary({ ...view.lanes[1].location, revealed: true, revealTurn: 3, definitionId: "TE-L16" }, 3)?.timing)
      .toBe("End T3 & T5");
    expect(locationSummary({ ...view.lanes[2].location, revealed: true, revealTurn: 3, definitionId: "TE-L13" }, 4)?.timing)
      .toBe("Complete");
  });

  it("distinguishes short taps, horizontal touch scroll and deliberate drags", () => {
    expect(handGesture(3, 4, "mouse")).toBe("tap");
    expect(handGesture(26, 4, "mouse")).toBe("drag");
    expect(handGesture(26, 4, "touch")).toBe("scroll");
    expect(handGesture(4, -26, "touch")).toBe("drag");
    expect(handGesture(8, -3, "touch")).toBe("tap");
    expect(handGesture(9, 2, "pen")).toBe("drag");
  });

  it("groups actual multi-target healing once and preserves the engine outcome", () => {
    const state = baseState({ locations: ["TE-L15", "TE-L02", "TE-L03"] });
    const oldA = addUnit(state, "GUARDIAN", 0, "TE-022", { hp: 1, maxHp: 5 });
    const oldB = addUnit(state, "GUARDIAN", 0, "TE-027", { hp: 1, maxHp: 2 });
    addUnit(state, "GUARDIAN", 0, "TE-048");
    const source = pending(state, "TE-001");
    const animated = resolveTurnPlayback(state, "GUARDIAN", true);
    const instant = resolveTurnPlayback(state, "GUARDIAN", false);
    const reveals = animated.frames.filter((frame) => frame.spotlight?.stage === "reveal");
    expect(reveals).toHaveLength(1);
    expect(reveals[0]?.spotlight?.focus.source.instanceId).toBe(source.instanceId);
    expect(reveals[0]?.spotlight?.impacts.map((impact) => [impact.effect, impact.amount, impact.targets]))
      .toEqual([["heal", 2, [oldA.instanceId]], ["heal", 1, [oldB.instanceId]]]);
    expect(animated.frames.find((frame) => frame.spotlight?.stage === "effect")?.events).toHaveLength(2);
    expect(animated.state).toEqual(instant.state);
    expect(animated.events).toEqual(instant.events);
  });

  it("shows no fictional heal and reveals only the count of private opponent draws", () => {
    const state = baseState();
    pending(state, "TE-001");
    pending(state, "TE-027", "SHADOW");
    const frames = resolveTurnPlayback(state, "GUARDIAN", true).frames;
    expect(frames.some((frame) => frame.abilityWithoutChange)).toBe(true);
    const reveal = frames.find((frame) => frame.spotlight?.stage === "reveal");
    expect(reveal?.spotlight?.impacts).toEqual([expect.objectContaining({ effect: "draw", amount: 1, targets: [], actor: "SHADOW" })]);
    expect(frames.flatMap((frame) => frame.events).some((event) => event.privateTo === "SHADOW")).toBe(false);
  });

  it("retains move origin and destination, and uses event-time copy source and stats", () => {
    const state = baseState({ locations: ["TE-L15", "TE-L02", "TE-L03"] });
    const copy = pending(state, "TE-002", "SHADOW");
    const original = addUnit(state, "GUARDIAN", 0, "TE-041", { attack: 6 });
    const mover = pending(state, "TE-054");
    const frames = resolveTurnPlayback(state, "GUARDIAN", true).frames;
    const focuses = frames.filter((frame) => frame.spotlight?.stage === "reveal").map((frame) => frame.spotlight!);
    expect(focuses.find((spotlight) => spotlight.focus.source.instanceId === copy.instanceId)?.impacts)
      .toContainEqual(expect.objectContaining({ effect: "copy", copiedFrom: original.instanceId }));
    const move = focuses.find((spotlight) => spotlight.focus.source.instanceId === mover.instanceId);
    expect(move?.focus.source.lane).toBe(0);
    expect(move?.impacts).toContainEqual(expect.objectContaining({ effect: "move", from: 0, to: 1, targets: [mover.instanceId] }));
  });

  it("keeps a damage reaction separate when the original source is destroyed", () => {
    const state = baseState({ locations: ["TE-L15", "TE-L02", "TE-L03"] });
    const attacker = pending(state, "TE-004");
    attacker.hp = 1;
    const defender = addUnit(state, "SHADOW", 0, "TE-042", { hp: 4, maxHp: 4 });
    const result = resolveTurnPlayback(state, "GUARDIAN", true);
    const reveals = result.frames.filter((frame) => frame.spotlight?.stage === "reveal").map((frame) => frame.spotlight!);
    expect(reveals.map(({ focus }) => [focus.source.instanceId, focus.reaction])).toEqual([
      [attacker.instanceId, false], [defender.instanceId, true],
    ]);
    expect(reveals[0]?.impacts.flatMap((effect) => effect.targets)).toEqual([defender.instanceId]);
    expect(reveals[1]?.impacts.flatMap((effect) => effect.targets)).toEqual([attacker.instanceId]);
    expect(result.state.removed.some((unit) => unit.instanceId === attacker.instanceId)).toBe(true);
  });

  it.each([
    ["DAMAGE_PREVENTED", 3, 1, "protect", 2],
    ["POWER_CHANGED", 3, 1, "debuff", -2],
    ["POWER_CHANGED", 1, 3, "buff", 2],
    ["ENERGY_CHANGED", 1, 3, "energy", 2],
    ["TOKEN_SUMMONED", 0, 1, "summon", 1],
  ] as const)("formats authoritative %s feedback", (type, before, after, effect, amount) => {
    const event: GameEvent = { id: 1, turn: 1, type, before, after, message: "" };
    expect(abilityImpact(event)).toMatchObject({ effect, amount });
  });

  it("defaults cinematic reveals on and preserves explicit opt-out", () => {
    expect(sanitizePreferences({}).cinematicAbilities).not.toBe(false);
    expect(sanitizePreferences({ cinematicAbilities: false }).cinematicAbilities).toBe(false);
  });
});
