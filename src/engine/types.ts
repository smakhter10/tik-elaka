/**
 * Tin Elaka — core type contracts.
 * Pure TypeScript, no React/DOM/clock/randomness dependencies.
 * Rulebook owns gameplay; architecture owns boundaries.
 */

export type Side = "GUARDIAN" | "SHADOW";
export type LaneIndex = 0 | 1 | 2;
export type Phase =
  | "REVEAL"
  | "PREPARE"
  | "PLAN"
  | "RESOLVE"
  | "END_TURN"
  | "FINISHED";

export interface Assets {
  guardian: string | null;
  shadow: string | null;
}

/* ------------------------------------------------------------------ */
/* Targeting, conditions, effects, triggers                            */
/* ------------------------------------------------------------------ */

export type Target =
  | "SELF"
  | "OTHER_ALLIES_HERE"
  | "ENEMIES_HERE"
  | "HIGHEST_HP_ENEMY_HERE"
  | "LOWEST_HP_ENEMY_HERE"
  | "HIGHEST_POWER_ENEMY_HERE"
  | "NEWEST_ENEMY_HERE"
  | "OLDEST_OTHER_ALLY_HERE"
  | "LOWEST_POWER_OTHER_ALLY_HERE"
  | "LOWEST_HP_OTHER_ALLY_HERE"
  | "MOST_INJURED_OTHER_ALLY_HERE"
  | "OLDEST_ALLY_AT_EACH_ADJACENT"
  | "LOWEST_POWER_ALLY_AT_EACH_OTHER_LOCATION";

export type Condition =
  | { type: "FEWER_ALLIES_HERE_THAN_ENEMIES" }
  | { type: "NO_OTHER_ALLY_HERE" }
  | { type: "OTHER_ALLY_HERE" }
  | { type: "LOCATION_SCORE_LOWER" }
  | { type: "ENEMY_PRESENT_HERE" }
  | { type: "ALLY_AT_ADJACENT" };

export type Effect =
  | { type: "ADD_POWER"; target: Target; value: number }
  | {
      type: "ADD_POWER_CAPPED";
      target: Target;
      value: number;
      cap: number;
      flagKey: string;
    }
  | { type: "REDUCE_POWER"; target: Target; value: number }
  | { type: "DAMAGE"; target: Target; value: number }
  | { type: "HEAL"; target: Target; value: number }
  | { type: "ADD_MAX_AND_CURRENT_HP"; target: Target; value: number }
  | { type: "DRAW"; value: number }
  | { type: "SUMMON_TOKEN"; count: number; power: number; hp: number }
  | {
      type: "MOVE";
      target: Target;
      mode: "LOWER_ADJACENT_SCORE" | "RIGHT";
      gainPowerIfMoved?: number;
    }
  | { type: "CONDITIONAL"; condition: Condition; then: Effect[] }
  | { type: "COPY_STRONGEST_ENEMY_POWER"; max: number }
  | { type: "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY" }
  | { type: "GAIN_POWER_PER_OTHER_ALLY"; max: number }
  | { type: "REDUCE_POWER_AND_DAMAGE"; target: Target; power: number; damage: number }
  | { type: "HEAL_AND_BUFF"; target: Target; heal: number; power: number }
  | { type: "NAHID_RALLY" };

export type Trigger = "ON_DEPLOY" | "ON_DAMAGE_SURVIVED" | "END_OF_TURN";

export interface AbilityDefinition {
  name: string;
  trigger: Trigger;
  effects: Effect[];
  /** Optional cap/flag bookkeeping for repeating end-of-turn growth. */
  cap?: number;
}

/* ------------------------------------------------------------------ */
/* Definitions (immutable)                                             */
/* ------------------------------------------------------------------ */

export interface CardDefinition {
  id: string;
  name: string;
  inspiration: string;
  energy: number;
  power: number;
  hp: number;
  ability: AbilityDefinition;
  assets: Assets;
}

export interface LocationDefinition {
  id: string;
  name: string;
  inspiration: string;
  lore: string;
  abilityName: string;
  description: string;
  /** Registered handler ID implemented in src/engine/locations.ts */
  handler: string;
  assets: Assets;
}

export interface StarterDeckDefinition {
  name: string;
  cards: string[];
}

/* ------------------------------------------------------------------ */
/* Runtime instances                                                   */
/* ------------------------------------------------------------------ */

export interface CardInstance {
  instanceId: string;
  /** null for blank Echo tokens */
  definitionId: string | null;
  owner: Side;
  lane: LaneIndex;
  slot: number;
  deploymentSequence: number;
  power: number;
  hp: number;
  maxHp: number;
  flags: Record<string, number | boolean>;
}

export interface HandCard {
  instanceId: string;
  definitionId: string;
}

export interface PlannedPlay {
  cardInstanceId: string;
  lane: LaneIndex;
}

export interface PendingPlay extends PlannedPlay {
  definitionId: string;
  owner: Side;
}

export interface PlayerState {
  side: Side;
  /** Ordered definition IDs, private. */
  deck: string[];
  hand: HandCard[];
  /** Secret plan before lock. */
  queue: PlannedPlay[];
  /** Committed, ordered plays awaiting resolution. */
  pending: PendingPlay[];
  energy: number;
  locked: boolean;
  nextTurnBonusEnergy: number;
}

export interface LocationState {
  definitionId: string;
  lane: LaneIndex;
  revealed: boolean;
  revealTurn: number;
  /** Once-per-side counters; start at reveal. */
  counters: Record<Side, number>;
  flags: Record<string, number | boolean>;
}

export interface LaneState {
  lane: LaneIndex;
  location: LocationState;
  /** 4 fixed physical slots per side per lane. */
  units: Record<Side, (CardInstance | null)[]>;
}

export interface ResultLane {
  lane: LaneIndex;
  guardianBaseScore: number;
  shadowBaseScore: number;
  guardianBonus: number;
  shadowBonus: number;
  guardianScore: number;
  shadowScore: number;
  guardianHp: number;
  shadowHp: number;
  claimedBy: Side | "NEUTRAL";
}

export interface Result {
  winner: Side | "DRAW";
  reason: "LANES" | "CONCESSION";
  lanes: ResultLane[];
  claimed: Record<Side, number>;
  concededBy?: Side;
}

export interface MatchConfig {
  guardianDeck: string[];
  shadowDeck: string[];
  /** Optional forced location IDs (tests). Length 3, physical lane order. */
  locationIds?: string[];
  /** Optional forced reveal order as physical lane indexes. */
  revealOrder?: LaneIndex[];
  /** Optional forced initial initiative (tests). */
  initialInitiative?: Side;
}

export interface MatchState {
  seed: number;
  rngState: number;
  contentVersion: string;
  ruleVersion: string;
  turn: number;
  phase: Phase;
  initiative: Side;
  players: Record<Side, PlayerState>;
  lanes: [LaneState, LaneState, LaneState];
  /** Physical lane revealed on turns 1, 2 and 3 respectively. */
  revealOrder: [LaneIndex, LaneIndex, LaneIndex];
  removed: CardInstance[];
  /** Public resolved-play history, newest last. */
  playHistory: Array<{
    side: Side;
    definitionId: string;
    lane: LaneIndex;
    turn: number;
  }>;
  nextDeploymentSequence: number;
  nextInstanceSeq: number;
  nextEventId: number;
  /** Whose pending play resolves next while in RESOLVE. */
  resolveTurn: Side;
  result: Result | null;
}

/* ------------------------------------------------------------------ */
/* Commands                                                            */
/* ------------------------------------------------------------------ */

export type Command =
  | { type: "START_MATCH" }
  | { type: "QUEUE_PLAY"; side: Side; cardInstanceId: string; lane: LaneIndex }
  | { type: "REMOVE_PLAY"; side: Side; cardInstanceId: string }
  | { type: "REORDER_PLAN"; side: Side; cardInstanceIds: string[] }
  | { type: "LOCK_PLAN"; side: Side }
  | { type: "PASS"; side: Side }
  | { type: "CONCEDE"; side: Side };

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export interface CommandResult {
  state: MatchState;
  events: GameEvent[];
  error?: string;
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

export type GameEventType =
  | "TURN_STARTED"
  | "LOCATION_REVEALED"
  | "CARD_DRAWN"
  | "PLAN_LOCKED"
  | "CARD_DEPLOYED"
  | "ABILITY_TRIGGERED"
  | "POWER_CHANGED"
  | "HP_CHANGED"
  | "DAMAGE_PREVENTED"
  | "CHARACTER_MOVED"
  | "TOKEN_SUMMONED"
  | "CHARACTER_REMOVED"
  | "ENERGY_CHANGED"
  | "LOCATION_TRIGGERED"
  | "SCORE_UPDATED"
  | "TURN_ENDED"
  | "MATCH_FINISHED"
  | "PLAN_CHANGED"
  | "INVALID_ACTION";

export interface GameEvent {
  id: number;
  turn: number;
  type: GameEventType;
  /** If set, only this side may see full detail. */
  privateTo?: Side;
  actor?: Side;
  sourceId?: string;
  targetIds?: string[];
  before?: number;
  after?: number;
  message: string;
  data?: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Player-facing projection (redacted)                                 */
/* ------------------------------------------------------------------ */

export interface PublicUnit {
  instanceId: string;
  definitionId: string | null;
  owner: Side;
  lane: LaneIndex;
  slot: number;
  deploymentSequence: number;
  power: number;
  hp: number;
  maxHp: number;
  flags: Record<string, number | boolean>;
  isToken: boolean;
}

export interface PublicLocation {
  definitionId: string | null;
  lane: LaneIndex;
  revealed: boolean;
  revealTurn: number;
  counters: Record<Side, number>;
  flags: Record<string, number | boolean>;
}

export interface PublicLane {
  lane: LaneIndex;
  location: PublicLocation;
  units: Record<Side, (PublicUnit | null)[]>;
  scores: Record<Side, number>;
}

export interface PlayerView {
  side: Side;
  turn: number;
  phase: Phase;
  initiative: Side;
  energy: Record<Side, number>;
  hand: HandCard[];
  deckCount: Record<Side, number>;
  handCount: Record<Side, number>;
  pendingCount: Record<Side, number>;
  /** Own locked queue (ids/lanes) only after lock. */
  ownQueue: PlannedPlay[];
  locked: Record<Side, boolean>;
  lanes: [PublicLane, PublicLane, PublicLane];
  /** Public history of resolved plays, newest last. */
  playHistory: Array<{ side: Side; definitionId: string; lane: LaneIndex; turn: number }>;
  result: Result | null;
}
