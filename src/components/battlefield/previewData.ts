/**
 * Development-preview mock data for the Between the Realms battlefield.
 *
 * This module is imported ONLY by the standalone /battlefield-preview.html
 * entry. It never touches the engine, the store or production gameplay data;
 * every scenario is a hand-built redacted PlayerView used to exercise visual
 * states (including stress cases that are slow to reach in a real match).
 */
import { getCardDefinition } from "../../data/index";
import type {
  HandCard,
  LaneIndex,
  PlayerView,
  PublicLane,
  PublicLocation,
  PublicUnit,
  Side,
} from "../../engine/types";
import type { PlanEntry } from "../../engine/planning";

export type PreviewScenarioId =
  | "empty-t1"
  | "two-revealed"
  | "three-revealed-mid"
  | "selected-legal"
  | "queued-order"
  | "nearly-full"
  | "full-24"
  | "long-names"
  | "low-energy"
  | "locked-waiting";

export interface PreviewScenarioMeta {
  id: PreviewScenarioId;
  label: string;
}

export const PREVIEW_SCENARIOS: PreviewScenarioMeta[] = [
  { id: "empty-t1", label: "Empty T1" },
  { id: "two-revealed", label: "Two revealed (T2)" },
  { id: "three-revealed-mid", label: "Three revealed mid-game (T4)" },
  { id: "selected-legal", label: "Selected card · legal highlights" },
  { id: "queued-order", label: "Queued cards · order indicators" },
  { id: "nearly-full", label: "Nearly full · mixed legality" },
  { id: "full-24", label: "Full 24-slot stress test" },
  { id: "long-names", label: "Long names + double-digit stats" },
  { id: "low-energy", label: "Low Energy / unaffordable" },
  { id: "locked-waiting", label: "Locked / waiting" },
];

export interface PreviewMockState {
  view: PlayerView;
  plan: PlanEntry[];
  selectedCardId: string | null;
  recentIds: string[];
  notice: { message: string; side: Side } | null;
}

interface UnitStats {
  attack?: number;
  hp?: number;
  maxHp?: number;
}

/** `[slot, definitionId (null = Blank Echo token), optional stat overrides]` */
type UnitSpec = [slot: number, definitionId: string | null, stats?: UnitStats];

const LOCATIONS = {
  bonchhaya: "TE-L01",
  golapDurbar: "TE-L07",
  nagarRekha: "TE-L04",
  neelHrod: "TE-L12",
  bijoyArena: "TE-L06",
  jolbon: "TE-L14",
  shomudroBandar: "TE-L18",
} as const;

function unitInstanceId(side: Side, lane: LaneIndex, slot: number, token: boolean): string {
  return `${token ? "t" : "u"}-${side}-${lane}-${slot}`;
}

function buildUnit(
  side: Side,
  lane: LaneIndex,
  slot: number,
  definitionId: string | null,
  stats?: UnitStats,
): PublicUnit {
  const isToken = definitionId === null;
  const def = definitionId ? getCardDefinition(definitionId) : undefined;
  if (definitionId !== null && !def) {
    throw new Error(`Preview mock references unknown card ${definitionId}`);
  }
  const baseAttack = def?.attack ?? 2;
  const baseHp = def?.hp ?? 2;
  return {
    instanceId: unitInstanceId(side, lane, slot, isToken),
    definitionId,
    owner: side,
    lane,
    slot,
    deploymentSequence: lane * 10 + slot + (side === "GUARDIAN" ? 1 : 2),
    deploymentTurn: 0,
    origin: isToken ? "SUMMON" : "HAND",
    attack: stats?.attack ?? baseAttack,
    hp: stats?.hp ?? baseHp,
    maxHp: stats?.maxHp ?? stats?.hp ?? baseHp,
    flags: {},
    isToken,
  };
}

function buildUnits(side: Side, lane: LaneIndex, specs: UnitSpec[]): (PublicUnit | null)[] {
  const slots: (PublicUnit | null)[] = [null, null, null, null];
  for (const [slot, definitionId, stats] of specs) {
    slots[slot] = buildUnit(side, lane, slot, definitionId, stats);
  }
  return slots;
}

function revealedLocation(lane: LaneIndex, definitionId: string, revealTurn: number): PublicLocation {
  return {
    definitionId,
    lane,
    revealed: true,
    revealTurn,
    counters: { GUARDIAN: 0, SHADOW: 0 },
    flags: {},
  };
}

function hiddenLocation(lane: LaneIndex): PublicLocation {
  return {
    definitionId: null,
    lane,
    revealed: false,
    revealTurn: 0,
    counters: { GUARDIAN: 0, SHADOW: 0 },
    flags: {},
  };
}

/** Combat V2 §9: preview lane scores mirror the real rule — surviving-HP sums. */
function laneHp(units: (PublicUnit | null)[]): number {
  return units.reduce((sum, unit) => sum + (unit ? unit.hp : 0), 0);
}

interface LaneInput {
  lane: LaneIndex;
  location: PublicLocation;
  guardian: UnitSpec[];
  shadow: UnitSpec[];
}

function buildLane({ lane, location, guardian, shadow }: LaneInput): PublicLane {
  const guardianUnits = buildUnits("GUARDIAN", lane, guardian);
  const shadowUnits = buildUnits("SHADOW", lane, shadow);
  return {
    lane,
    location,
    units: { GUARDIAN: guardianUnits, SHADOW: shadowUnits },
    scores: { GUARDIAN: laneHp(guardianUnits), SHADOW: laneHp(shadowUnits) },
  };
}

function makeHand(prefix: string, definitionIds: string[]): HandCard[] {
  return definitionIds.map((definitionId, index) => ({
    instanceId: `${prefix}-${index + 1}`,
    definitionId,
  }));
}

function queueFromHand(hand: HandCard[], picks: Array<[handIndex: number, lane: LaneIndex]>): PlanEntry[] {
  return picks.flatMap(([handIndex, lane]) => {
    const card = hand[handIndex];
    return card ? [{ cardInstanceId: card.instanceId, lane, definitionId: card.definitionId }] : [];
  });
}

interface BuildArgs {
  humanSide: Side;
  turn: number;
  initiative: Side;
  energy: Record<Side, number>;
  lanes: [PublicLane, PublicLane, PublicLane];
  hand: HandCard[];
  plan?: PlanEntry[];
  selectedCardId?: string | null;
  locked?: Partial<Record<Side, boolean>>;
  opponentHandCount?: number;
  pendingCount?: Partial<Record<Side, number>>;
  recentIds?: string[];
  notice?: { message: string; side: Side } | null;
  playHistory?: PlayerView["playHistory"];
}

function buildView({
  humanSide,
  turn,
  initiative,
  energy,
  lanes,
  hand,
  plan = [],
  selectedCardId = null,
  locked = {},
  opponentHandCount = 4,
  pendingCount = {},
  recentIds = [],
  notice = null,
  playHistory = [],
}: BuildArgs): PreviewMockState {
  const botSide: Side = humanSide === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
  const humanLocked = locked[humanSide] ?? false;
  const botLocked = locked[botSide] ?? false;
  const view: PlayerView = {
    side: humanSide,
    turn,
    phase: "PLAN",
    initiative,
    energy,
    hand,
    deckCount: { GUARDIAN: 7, SHADOW: 7 },
    handCount: {
      [humanSide]: hand.length,
      [botSide]: opponentHandCount,
    } as Record<Side, number>,
    pendingCount: {
      [humanSide]: pendingCount[humanSide] ?? (humanLocked ? plan.length : 0),
      [botSide]: pendingCount[botSide] ?? 0,
    } as Record<Side, number>,
    ownQueue: plan.map((item) => ({ cardInstanceId: item.cardInstanceId, lane: item.lane })),
    locked: {
      [humanSide]: humanLocked,
      [botSide]: botLocked,
    } as Record<Side, boolean>,
    lanes,
    playHistory,
    result: null,
  };
  return {
    view,
    plan,
    selectedCardId,
    recentIds,
    notice,
  };
}

/** Build the mock battlefield state for one preview scenario and player side. */
export function buildPreviewState(
  scenarioId: PreviewScenarioId,
  humanSide: Side,
): PreviewMockState {
  const botSide: Side = humanSide === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
  // Per-side unit specs let every scenario read the same from either faction.
  const forSide = (human: UnitSpec[], bot: UnitSpec[]): { guardian: UnitSpec[]; shadow: UnitSpec[] } =>
    humanSide === "GUARDIAN"
      ? { guardian: human, shadow: bot }
      : { guardian: bot, shadow: human };

  switch (scenarioId) {
    case "empty-t1": {
      const hand = makeHand("h1", ["TE-027", "TE-048", "TE-051", "TE-038"]);
      return buildView({
        humanSide,
        turn: 1,
        initiative: humanSide,
        energy: { GUARDIAN: 1, SHADOW: 1 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.nagarRekha, 1),
            guardian: [],
            shadow: [],
          }),
          buildLane({ lane: 1, location: hiddenLocation(1), guardian: [], shadow: [] }),
          buildLane({ lane: 2, location: hiddenLocation(2), guardian: [], shadow: [] }),
        ],
        hand,
        opponentHandCount: 4,
      });
    }

    case "two-revealed": {
      const hand = makeHand("h2", ["TE-051", "TE-027", "TE-054", "TE-040"]);
      const lane0 = forSide(
        [[0, "TE-027"]],
        [[0, "TE-048"]],
      );
      const lane1 = forSide(
        [[0, "TE-005"]],
        [[0, "TE-038"], [1, "TE-024"]],
      );
      return buildView({
        humanSide,
        turn: 2,
        initiative: botSide,
        energy: { GUARDIAN: 2, SHADOW: 2 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.nagarRekha, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.bonchhaya, 2),
            ...lane1,
          }),
          buildLane({ lane: 2, location: hiddenLocation(2), guardian: [], shadow: [] }),
        ],
        hand,
        opponentHandCount: 5,
        recentIds: [unitInstanceId(humanSide, 0, 0, false), unitInstanceId(botSide, 0, 0, false)],
        notice: { message: "Bonchhaya revealed at lane 2.", side: humanSide },
        playHistory: [
          { side: humanSide, definitionId: "TE-027", lane: 0, turn: 1 },
          { side: botSide, definitionId: "TE-048", lane: 0, turn: 1 },
        ],
      });
    }

    case "three-revealed-mid": {
      const hand = makeHand("h3", ["TE-042", "TE-005", "TE-020", "TE-027", "TE-001"]);
      const lane0 = forSide(
        [[0, "TE-038"], [1, "TE-005"]],
        [[0, "TE-006"], [1, "TE-004"]],
      );
      const lane1 = forSide(
        [[0, "TE-040"], [1, "TE-020"]],
        [[0, "TE-028"]],
      );
      const lane2 = forSide(
        [[0, "TE-033"]],
        [[0, "TE-052"], [1, "TE-039"], [2, "TE-051"]],
      );
      return buildView({
        humanSide,
        turn: 4,
        initiative: botSide,
        energy: { GUARDIAN: 4, SHADOW: 4 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.nagarRekha, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.shomudroBandar, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.bonchhaya, 3),
            ...lane2,
          }),
        ],
        hand,
        opponentHandCount: 5,
        recentIds: [unitInstanceId(botSide, 2, 0, false)],
        notice: { message: "Pritom Shoor's Beat Surge triggered.", side: botSide },
        playHistory: [
          { side: humanSide, definitionId: "TE-038", lane: 0, turn: 2 },
          { side: botSide, definitionId: "TE-006", lane: 0, turn: 2 },
          { side: humanSide, definitionId: "TE-040", lane: 1, turn: 3 },
          { side: botSide, definitionId: "TE-052", lane: 2, turn: 3 },
        ],
      });
    }

    case "selected-legal": {
      const hand = makeHand("h4", ["TE-038", "TE-005", "TE-001", "TE-027", "TE-033"]);
      const lane0 = forSide(
        [[0, "TE-027"]],
        [[0, "TE-048"]],
      );
      const lane1 = forSide(
        [[0, "TE-005"]],
        [],
      );
      const lane2 = forSide(
        [],
        [[0, "TE-052"]],
      );
      return buildView({
        humanSide,
        turn: 3,
        initiative: humanSide,
        energy: { GUARDIAN: 3, SHADOW: 3 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.nagarRekha, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.bonchhaya, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.shomudroBandar, 3),
            ...lane2,
          }),
        ],
        hand,
        selectedCardId: hand[0]?.instanceId ?? null,
        opponentHandCount: 4,
      });
    }

    case "queued-order": {
      const hand = makeHand("h5", ["TE-038", "TE-027", "TE-054", "TE-005", "TE-048"]);
      const plan = queueFromHand(hand, [
        [1, 0],
        [2, 1],
        [4, 2],
      ]);
      const lane0 = forSide(
        [[0, "TE-027"]],
        [[0, "TE-048"]],
      );
      const lane1 = forSide(
        [[0, "TE-005"]],
        [[0, "TE-038"], [1, "TE-024"]],
      );
      const lane2 = forSide(
        [],
        [[0, "TE-052"]],
      );
      return buildView({
        humanSide,
        turn: 4,
        initiative: humanSide,
        energy: { GUARDIAN: 4, SHADOW: 4 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.nagarRekha, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.bonchhaya, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.shomudroBandar, 3),
            ...lane2,
          }),
        ],
        hand,
        plan,
        opponentHandCount: 5,
      });
    }

    case "nearly-full": {
      const hand = makeHand("h6", ["TE-048", "TE-033", "TE-005", "TE-042", "TE-001"]);
      const plan = queueFromHand(hand, [
        [0, 0],
        [1, 1],
      ]);
      const lane0 = forSide(
        [[0, "TE-027"], [1, "TE-038"], [2, "TE-005"]],
        [[0, "TE-004"], [1, "TE-006"], [2, "TE-009"]],
      );
      const lane1 = forSide(
        [[0, "TE-040"], [1, "TE-020"], [2, "TE-051"]],
        [[0, "TE-028"], [1, "TE-024"], [2, "TE-039"], [3, "TE-046"]],
      );
      const lane2 = forSide(
        [[0, "TE-054"], [1, "TE-049"]],
        [[0, "TE-052"], [1, "TE-053"], [2, "TE-044"]],
      );
      return buildView({
        humanSide,
        turn: 5,
        initiative: botSide,
        energy: { GUARDIAN: 5, SHADOW: 5 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.golapDurbar, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.neelHrod, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.bijoyArena, 3),
            ...lane2,
          }),
        ],
        hand,
        plan,
        selectedCardId: hand[2]?.instanceId ?? null,
        opponentHandCount: 5,
      });
    }

    case "full-24": {
      const hand = makeHand("h7", ["TE-038", "TE-005", "TE-054"]);
      const lane0 = forSide(
        [[0, "TE-027"], [1, "TE-038"], [2, "TE-005"], [3, "TE-048"]],
        [[0, "TE-004"], [1, "TE-006"], [2, "TE-009"], [3, "TE-021"]],
      );
      const lane1 = forSide(
        [[0, "TE-040"], [1, "TE-020"], [2, "TE-051"], [3, "TE-054"]],
        [[0, "TE-028"], [1, "TE-024"], [2, "TE-039"], [3, "TE-046"]],
      );
      const lane2 = forSide(
        [[0, "TE-033"], [1, "TE-049"], [2, "TE-042"], [3, "TE-001", { attack: 7, hp: 9, maxHp: 10 }]],
        [[0, "TE-052"], [1, "TE-053"], [2, "TE-044"], [3, null, { attack: 4, hp: 4, maxHp: 4 }]],
      );
      return buildView({
        humanSide,
        turn: 6,
        initiative: humanSide,
        energy: { GUARDIAN: 6, SHADOW: 6 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.golapDurbar, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.neelHrod, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.jolbon, 3),
            ...lane2,
          }),
        ],
        hand,
        opponentHandCount: 6,
        recentIds: [unitInstanceId(botSide, 2, 3, true)],
        notice: { message: "Blank Echo summoned to lane 3.", side: botSide },
      });
    }

    case "long-names": {
      const hand = makeHand("h8", ["TE-033", "TE-037", "TE-044", "TE-002", "TE-001"]);
      const lane0 = forSide(
        [
          [0, "TE-033", { attack: 12, hp: 12, maxHp: 12 }],
          [1, "TE-037", { attack: 9, hp: 11, maxHp: 11 }],
        ],
        [
          [0, "TE-044", { attack: 10, hp: 14, maxHp: 14 }],
          [1, "TE-002", { attack: 11, hp: 10, maxHp: 10 }],
        ],
      );
      const lane1 = forSide(
        [[0, "TE-040", { attack: 8, hp: 12, maxHp: 12 }]],
        [[0, "TE-006", { attack: 12, hp: 8, maxHp: 8 }]],
      );
      const lane2 = forSide(
        [[0, "TE-005", { attack: 6, hp: 9, maxHp: 9 }]],
        [[0, "TE-051", { attack: 10, hp: 10, maxHp: 10 }]],
      );
      return buildView({
        humanSide,
        turn: 5,
        initiative: humanSide,
        energy: { GUARDIAN: 5, SHADOW: 5 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.bonchhaya, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.golapDurbar, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.shomudroBandar, 3),
            ...lane2,
          }),
        ],
        hand,
        selectedCardId: hand[0]?.instanceId ?? null,
        opponentHandCount: 5,
      });
    }

    case "low-energy": {
      const hand = makeHand("h9", ["TE-037", "TE-001", "TE-006", "TE-048", "TE-005"]);
      const lane0 = forSide(
        [[0, "TE-038"], [1, "TE-027"]],
        [[0, "TE-004"], [1, "TE-048"]],
      );
      const lane1 = forSide(
        [[0, "TE-040"]],
        [[0, "TE-028"], [1, "TE-039"]],
      );
      const lane2 = forSide(
        [[0, "TE-033"], [1, "TE-054"]],
        [[0, "TE-052"]],
      );
      return buildView({
        humanSide,
        turn: 6,
        initiative: botSide,
        energy: { GUARDIAN: 2, SHADOW: 2 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.nagarRekha, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.bonchhaya, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.shomudroBandar, 3),
            ...lane2,
          }),
        ],
        hand,
        selectedCardId: hand[0]?.instanceId ?? null,
        opponentHandCount: 4,
      });
    }

    case "locked-waiting": {
      const hand = makeHand("h10", ["TE-005", "TE-054", "TE-001", "TE-020"]);
      const plan: PlanEntry[] = [
        { cardInstanceId: "pending-1", lane: 0, definitionId: "TE-038" },
        { cardInstanceId: "pending-2", lane: 2, definitionId: "TE-005" },
      ];
      const lane0 = forSide(
        [[0, "TE-027"]],
        [[0, "TE-048"]],
      );
      const lane1 = forSide(
        [[0, "TE-040"], [1, "TE-020"]],
        [[0, "TE-028"]],
      );
      const lane2 = forSide(
        [[0, "TE-033"]],
        [[0, "TE-052"], [1, "TE-039"]],
      );
      return buildView({
        humanSide,
        turn: 5,
        initiative: humanSide,
        // The engine deducts committed Energy when the plan locks.
        energy: { GUARDIAN: 3, SHADOW: 5 },
        lanes: [
          buildLane({
            lane: 0,
            location: revealedLocation(0, LOCATIONS.golapDurbar, 1),
            ...lane0,
          }),
          buildLane({
            lane: 1,
            location: revealedLocation(1, LOCATIONS.neelHrod, 2),
            ...lane1,
          }),
          buildLane({
            lane: 2,
            location: revealedLocation(2, LOCATIONS.jolbon, 3),
            ...lane2,
          }),
        ],
        hand,
        plan,
        locked: { [humanSide]: true, [botSide]: false } as Partial<Record<Side, boolean>>,
        opponentHandCount: 5,
        pendingCount: { [humanSide]: plan.length, [botSide]: 0 } as Partial<Record<Side, number>>,
      });
    }

    default: {
      // Exhaustive fallback: keep TypeScript happy if a new id is added.
      return buildPreviewState("empty-t1", humanSide);
    }
  }
}
