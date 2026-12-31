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
  | "HIGHEST_POWER_NEWLY_DEPLOYED_ENEMY_HERE"
  | "NEWEST_NEWLY_DEPLOYED_ENEMY_HERE"
  | "NEWLY_DEPLOYED_ENEMIES_HERE"
  | "NEWLY_DEPLOYED_OTHER_ALLIES_HERE"
  | "OLDEST_OTHER_NEWLY_DEPLOYED_ALLY_HERE"
  | "OLDEST_OTHER_ALLY_HERE"
  | "LOWEST_HP_OTHER_ALLY_HERE"
  | "MOST_INJURED_OTHER_ALLY_HERE"
  | "MOST_INJURED_ALLY_AT_EACH_ADJACENT"
  | "LOWEST_HP_ALLY_AT_EACH_OTHER_LOCATION";

export type Condition =
  | { type: "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE" }
  | { type: "NO_OTHER_ALLY_HERE" }
  | { type: "OTHER_ALLY_HERE" }
  | { type: "LOCATION_SCORE_LOWER" }
  | { type: "ENEMY_PRESENT_HERE" }
  | { type: "AT_LEAST_TWO_ENEMIES_HERE" }
  | { type: "AT_LEAST_TWO_OTHER_ALLIES_HERE" }
  | { type: "ALLY_AT_ADJACENT" };

export interface CombatBonus {
  condition: Condition;
  value: number;
}

export type Effect =
  | { type: "ADD_POWER"; target: Target; value: number }
  | { type: "REDUCE_POWER"; target: Target; value: number }
  | { type: "DAMAGE"; target: Target; value: number }
  | { type: "HEAL"; target: Target; value: number }
  | { type: "ADD_MAX_AND_CURRENT_HP"; target: Target; value: number }
  | {
      type: "ADD_MAX_AND_CURRENT_HP_CAPPED";
      target: Target;
      value: number;
      cap: number;
      flagKey: string;
    }
  | { type: "ADD_MAX_HP_AND_HEAL"; target: Target; maxHp: number; heal: number }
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
  | { type: "REDUCE_POWER_AND_DAMAGE"; target: Target; power: number; damage: number }
  | { type: "OVERFLOW_DAMAGE"; value: number };

export type Trigger = "ON_DEPLOY" | "ON_DAMAGE_SURVIVED" | "END_OF_TURN";

export interface AbilityDefinition {
  name: string;
  trigger: Trigger;
  effects: Effect[];
  /** Conditional Attack bonuses evaluated from the pre-basic-combat snapshot (§4.5.16). */
  combatBonuses?: CombatBonus[];
}

/* ------------------------------------------------------------------ */
/* Definitions (immutable)                                             */
/* ------------------------------------------------------------------ */

export interface CardDefinition {
  id: string;
  name: string;
  inspiration: string;
  energy: number;
  /** Combat V2: base Attack (v1 field name was "power"). */
  attack: number;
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

/** Combat V3 uses the original identity ID in decks and artwork mappings. */
export interface CharacterIdentity {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly lore: string;
  readonly inspiration: string;
  readonly artwork: Readonly<Record<Side, string | null>>;
}

export type V3DefinitionId = `${string}:${Lowercase<Side>}`;
export type V3AbilityId = `${V3DefinitionId}:ability`;
export type V3AbilityTiming = Trigger | "COMBAT_START";

export interface V3AbilityUsageLimit {
  readonly maxPerMatch: number;
  readonly countOn: "REACTION_QUEUED" | "REINFORCEMENT_APPLIED" | "POSITIVE_HP_LOSS";
}

/** Catalog metadata only. V3 ability execution has a separate migration phase. */
export interface V3AbilityDefinition {
  readonly id: V3AbilityId;
  readonly name: string;
  readonly description: string;
  readonly timings: readonly V3AbilityTiming[];
  readonly usageLimit?: V3AbilityUsageLimit;
}

export interface V3CardDefinition {
  readonly id: V3DefinitionId;
  readonly identityId: string;
  readonly faction: Side;
  readonly energy: number;
  readonly attack: number;
  readonly hp: number;
  readonly role: string;
  readonly artworkUrl: string;
  readonly ability: V3AbilityDefinition;
}

/* ------------------------------------------------------------------ */
/* Runtime instances                                                   */
/* ------------------------------------------------------------------ */

export type UnitOrigin = "HAND" | "SUMMON";

export interface CardInstance {
  variantId?: V3DefinitionId;
  combat?: V3CombatState;
  instanceId: string;
  /** null for blank Echo tokens */
  definitionId: string | null;
  owner: Side;
  lane: LaneIndex;
  slot: number;
  deploymentSequence: number;
  /** Turn the card entered the board (used for deployment-only attack eligibility). */
  deploymentTurn: number;
  /** Combat V2 §3: hand-deployed character or summoned token. */
  origin: UnitOrigin;
  /** Combat V2: current Attack (v1 field name was "power"). */
  attack: number;
  hp: number;
  maxHp: number;
  flags: Record<string, number | boolean>;
}

export interface V3CombatState {
  reactivatedThisTurn: boolean;
  normalAttackUsedThisTurn: boolean;
  /** Omit the baseline override to use printed Attack. */
  attackBaseline?: { value: number; expiresAtTurnEnd: number };
  attackModifiers: Array<{ amount: number; expiresAtTurnEnd: number }>;
  /** Older saved matches used an expiry. Presence now means unbroken protection. */
  fullShield?: true | { expiresAtTurnEnd: number };
  ward?: { amount: number; expiresAtTurnEnd?: number };
  oncePerMatchFlags: Partial<Record<V3AbilityId, boolean>>;
  abilityUses: Partial<Record<V3AbilityId, number>>;
}

/** V3 extends the same slot and HP model. Summons have no collectible definition. */
export type V3CardInstance = CardInstance & { combat: V3CombatState } & (
  | { origin: "HAND"; definitionId: string; variantId: V3DefinitionId }
  | { origin: "SUMMON"; definitionId: null; variantId?: never }
);

/** Authoritative HP results for future resolution and presentation consumers. */
export type V3AbilityHpResult =
  | { type: "REINFORCEMENT"; targetId: string; maxHpAdded: number; currentHpAdded: number }
  | { type: "LIFE_DRAIN"; damageTargetId: string; actualHpLost: number; healing?: { targetId: string; actualHpHealed: number } };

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

/** A successful hand placement awaiting its entry/post-play step. */
export interface PendingEntry {
  instanceId: string;
  definitionId: string;
  owner: Side;
  /** Original placement lane, retained for post-play triggers even after movement/death. */
  lane: LaneIndex;
  printedEnergy: number;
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
  reason: "LANES" | "CONCESSION" | "TIMEOUT";
  lanes: ResultLane[];
  claimed: Record<Side, number>;
  /** Total final location points when equal claims trigger the V3 tiebreaker. */
  locationPointsTiebreak?: Record<Side, number>;
  concededBy?: Side;
  timedOutSide?: Side;
}

export interface MatchConfig {
  /** Engine-only opt-in during migration. Browser matches use the default rules. */
  rules?: "V3";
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
  /** Ordered successful placements whose entry/post-play steps are pending. */
  pendingEntries: PendingEntry[];
  /** Whether automatic basic combat has run for the current turn. */
  combatResolved: boolean;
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
  | "ATTACK_POOL"
  | "POWER_CHANGED"
  | "HP_CHANGED"
  | "DAMAGE_DEALT"
  | "DAMAGE_PREVENTED"
  | "DAMAGE_RESOLVED"
  | "REACTIVATED"
  | "WARD_CHANGED"
  | "SHIELD_CHANGED"
  | "CHARACTER_MOVED"
  | "TOKEN_SUMMONED"
  | "CHARACTER_REMOVED"
  | "ENERGY_CHANGED"
  | "LOCATION_TRIGGERED"
  | "SCORE_UPDATED"
  | "TURN_ENDED"
  | "ONLINE_PLAYBACK"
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
  v3?: V3EventDetails;
}

export interface V3DamageAccounting {
  incoming: number;
  prevented: number;
  actualHpLost: number;
  overkill: number;
  unused: number;
}

export interface V3EventDetails {
  phase?: Phase;
  batchId?: number;
  sourceId?: string;
  sourceFaction?: Side;
  copiedFromId?: string;
  drainFrom?: { instanceId: string; lane: LaneIndex; slot: number; side: Side };
  abilityId?: V3AbilityId;
  sourceVariantId?: V3DefinitionId;
  sourceLane?: LaneIndex;
  targetVariantId?: V3DefinitionId;
  targetFaction?: Side;
  targetLane?: LaneIndex;
  damage?: V3DamageAccounting;
  prevention?: "FULL_SHIELD" | "LOCATION_IMMUNITY" | "LOCATION_WARD" | "CHARACTER_WARD";
}

/* ------------------------------------------------------------------ */
/* Player-facing projection (redacted)                                 */
/* ------------------------------------------------------------------ */

export interface PublicUnit {
  instanceId: string;
  variantId?: V3DefinitionId;
  combat?: V3CombatState;
  definitionId: string | null;
  owner: Side;
  lane: LaneIndex;
  slot: number;
  deploymentSequence: number;
  deploymentTurn: number;
  origin: UnitOrigin;
  /** Combat V2: current Attack (v1 field name was "power"). */
  attack: number;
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
  rules?: "V3";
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
