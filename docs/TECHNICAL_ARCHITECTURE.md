# Tin Elaka — Technical Architecture v1.0

Status: Approved prototype architecture. Target: Season One / The Awakening.
Audience: OpenCode coding agent and maintainers.

## 1. Instructions for the coding agent

Read this document and [GAMEPLAY_RULEBOOK.md](./GAMEPLAY_RULEBOOK.md) completely before implementation. They are the source of truth for the prototype. The rulebook owns gameplay, character and location rules; this document owns the technical boundaries. Do not substitute generic card-game mechanics or redesign the approved rules. Identify unresolved ambiguities before implementation and document decisions. Work in small, runnable milestones, run the required tests before advancing, and report failures honestly. Do not generate final art or add online services yet.

The goal is a web-browser experiment: demonstrate whether players enjoy repeated matches, using functional placeholders before commissioning or generating visuals. The target audiences are Bangladeshi young people aged 16–30. Character identities and locations are original fantasy adaptations; do not use commercial game assets or recognizable real-person artwork until permissions are addressed.

## 2. Locked stack

| Layer | Choice |
|---|---|
| Language | TypeScript, strict mode |
| UI | React + Vite |
| Styling | Tailwind CSS; simple accessible placeholder styles |
| Application state | Zustand |
| Game rules | Custom dependency-light pure TypeScript engine |
| Data | JSON definitions with stable IDs, validated at startup and in tests |
| Bot | Local TypeScript deterministic heuristic; no LLM or external API |
| Motion | CSS and Motion, where needed; basic transitions only |
| Persistence | Browser localStorage for deck preferences/settings only |
| Tests | Vitest (logic), Playwright (browser journeys) |
| Tooling | npm, Git, GitHub; ESLint and TypeScript type checking |
| Deployment | Static build; local testing first, Netlify as a candidate |

Use compatible stable dependency versions available in the development environment, pin through the lockfile, and record the actual versions in the README. Do not add a server, database, API key, auth provider, paid dependency, Unity, Unreal, or graphics engine to the MVP. No external services are needed to play against the bot.

## 3. Architectural boundaries

```mermaid
flowchart TD
 UI[React screens and components] --> Store[Zustand application controller]
 Store --> Engine[Pure TypeScript game engine]
 Engine --> Data[Validated card/location definitions]
 Bot[Local bot] --> Engine
 Store --> Bot
 Engine --> Events[Ordered game events]
 Events --> Store
 Store --> UI
 Store --> Prefs[Local deck/settings persistence]
```

The rules engine must be importable and executable in Node without React, Zustand, DOM, storage, animation, timing, networking or global randomness. It is the only authority for match state and legal actions. UI sends commands and presents projections; never mutate card HP, turn counters or scores directly in React. Animation timing must not change results. The bot proposes commands through the same validator as the human.

### Suggested repository layout

```text
tin-elaka/
  docs/
    TECHNICAL_ARCHITECTURE.md
    GAMEPLAY_RULEBOOK.md
    IMPLEMENTATION_STATUS.md
  public/assets/{characters,locations,sounds,effects}/
  src/
    engine/
      types.ts
      gameEngine.ts       # state transitions and orchestration
      gameState.ts        # creation and projections
      turnManager.ts
      combatSystem.ts
      abilitySystem.ts
      locationSystem.ts
      scoringSystem.ts
      validator.ts
      random.ts
      events.ts
    data/
      characters.json
      locations.json
      starterDecks.json
      validate.ts
    abilities/           # typed effect registry and complex handlers
    ai/                  # bot, heuristic, legal-plan enumeration
    store/               # Zustand app controller
    components/
    screens/
    services/            # local preferences; later transport boundary
    types/
    hooks/
    utils/
    App.tsx
    main.tsx
  tests/
    engine/
    data/
    simulations/
    e2e/
  package.json
  package-lock.json
  README.md
```

Adapt names if necessary, but maintain the boundaries. Avoid a monolithic engine file or circular imports.

## 4. Data contracts

Define types before implementing systems. Use integer Energy, Power and HP. Printed definitions are immutable; instances retain independent mutable match stats. IDs are stable across seasons; do not renumber retired IDs.

```ts
type Side = "GUARDIAN" | "SHADOW";
type LaneIndex = 0 | 1 | 2;
type Phase = "REVEAL" | "PREPARE" | "PLAN" | "RESOLVE" | "END_TURN" | "FINISHED";

interface CardDefinition {
  id: string;
  name: string;
  inspiration: string;
  energy: number;
  power: number;
  hp: number;
  ability: AbilityDefinition;
  assets: { guardian: string | null; shadow: string | null };
}

interface CardInstance {
  instanceId: string;
  definitionId: string | null; // null for blank Echo
  owner: Side;
  lane: LaneIndex;
  slot: number;
  deploymentSequence: number;
  power: number;
  hp: number;
  maxHp: number;
  flags: Record<string, number | boolean>;
}

interface PlannedPlay {
  cardInstanceId: string; // unique hand card ID
  lane: LaneIndex;
}

interface PlayerState {
  deck: string[];       // ordered card identity IDs, private
  hand: HandCard[];     // unique instance IDs + identity, private
  queue: PlannedPlay[]; // private until each card resolves
  energy: number;
  locked: boolean;
  nextTurnBonusEnergy: number;
}
```

Implement remaining types explicitly: HandCard, AbilityDefinition, typed discriminated Effect/Trigger/Target unions, LocationDefinition, LocationState (ID, revealed, revealTurn, per-side counters), MatchState, Result, Command, GameEvent, PlayerView. MatchState holds both players, three lanes with four fixed slots per side, reservations from pending queues, turn/phase/initiative, seeded RNG state, next deployment sequence, event sequence, rule version and result. Move preserves the card's instance identity and deployment sequence. Pending hand cards must retain their immutable definition ID after leaving the hand; use a pending record and explicit zone tracking rather than trying to look up removed hand entries.

A character JSON example:

```json
{
  "id": "TE-037",
  "name": "Hamza Dhrubo",
  "inspiration": "Hamza Choudhury",
  "energy": 6,
  "power": 7,
  "hp": 8,
  "ability": {
    "name": "Midfield Dominion",
    "trigger": "ON_DEPLOY",
    "effects": [
      {"type": "ADD_POWER", "target": "OTHER_ALLIES_HERE", "value": 2},
      {"type": "ADD_MAX_AND_CURRENT_HP", "target": "OTHER_ALLIES_HERE", "value": 1}
    ]
  },
  "assets": {"guardian": null, "shadow": null}
}
```

Define location JSON similarly (stable ID, fantasy name, real-world inspiration, ability name, description, typed triggers/effects or registered handler ID, asset null). Generate all 36 and 18 entries exactly from the rulebook appendices. Do not interpret ability prose dynamically or execute arbitrary scripts from JSON. Use declarative typed common effects and explicit tested handlers for conditional/multi-stage abilities. Fail validation for unknown IDs, handlers, triggers, invalid stats, duplicate identities and incomplete records.

## 5. Engine contract and events

Suggested public API (names may differ):
- createMatch(config, seed) -> MatchState
- getPlayerView(state, side) -> PlayerView
- validatePlan(state, side, plays) -> structured validation result
- applyCommand(state, command) -> { state, events, error? }
- resolveNext(state) -> { state, events } or atomic equivalent
- getLaneScores(state) -> both sides' current scores
- resolveFinalScores(state) -> Result

Commands: START_MATCH, SET_PLAN/QUEUE_PLAY, REMOVE_PLAY, REORDER_PLAN, LOCK_PLAN, PASS/TIMEOUT, CONCEDE. Reject wrong-phase, wrong-owner, invalid lane, hand ID, duplicate card, occupied/reserved-capacity, insufficient-Energy and locked-plan commands without modifying state. Committing a plan must be atomic. Use a seeded serializable PRNG and unbiased selection/shuffles; no Math.random or wall-clock dependency inside rules. Scope RNG streams or sequence consistently; same seed, input commands and content version must reproduce the same outcome.

Typed events: TURN_STARTED, LOCATION_REVEALED, CARD_DRAWN, PLAN_LOCKED, CARD_DEPLOYED, ABILITY_TRIGGERED, POWER_CHANGED, HP_CHANGED, DAMAGE_PREVENTED, CHARACTER_MOVED, TOKEN_SUMMONED, CHARACTER_REMOVED, ENERGY_CHANGED, LOCATION_TRIGGERED, SCORE_UPDATED, TURN_ENDED, MATCH_FINISHED. Include monotonic event IDs, turn, source, targets and before/after values when relevant. Keep private draw/queue data out of the opponent-facing event stream. Playback animations must consume these events, not cause additional state transitions. Support skip/reduced-motion and final state synchronization after any interruption.

Implement placement, post-play, damage, movement, end-of-turn, scoring and reservation rules exactly as the rulebook specifies. Test each effect. No automatic attacks or manual attack button.

## 6. State, hidden information and AI

Store keeps UI-only state (selected card, lane hover, pending animation, preferences) separate from the engine state; it invokes engine commands and subscribes to result/event projections. The bot and UI use a side-specific view: opponent hand count but not card IDs, no hidden location ID/background, no opponent pending plan, no unrevealed draw order or seed. Public gameplay history is allowed. Never pass raw full match state into the heuristic or reveal it in normal UI/debug logs; local browser play cannot prevent a determined user inspecting memory, so true anti-cheat is deferred to server authority.

The Normal bot enumerates legal ordered plans (including pass) within a bounded search budget, simulates its own candidate moves against public board information using the shared engine/effect routines or a sanitized approximation, then scores expected lane coverage, Power, HP, resource efficiency and useful effects. It can model unknown locations as neutral and opponents as unknown; do not peek at their real plans. Use a seeded tie-break. A random legal-plan bot is useful for automated simulations. Keep computation responsive; use bounded enumeration and move it to a Web Worker only if profiling warrants it. Do not call an AI API.

## 7. UI and persistence

Required screens: Home, Deck Builder, Practice Battlefield, How to Play, Match Results. Provide an editable 12-card deck, faction choice, starter deck, all cards initially unlocked, available Energy, hand, turn and initiative, three lanes with hidden/revealed names and effects, four slots per side, current Power and HP, preview and choose destination, queue order, undo/reorder before lock, pass/Lock Turn, effect log, result reason, concede and rematch. Ensure touch, keyboard, and desktop interactions; click/tap selection must work even if drag/drop is implemented. Provide readable small-card stats and a detail inspector. Use simple distinct Guardian/Shadow labels and CSS colors; no final illustration generation. Include reduced-motion support.

Persist only validated user prefs/settings and deck IDs under versioned keys. Invalid or unavailable data falls back to defaults; no secrets or match state in user preferences. Allow local browser refresh without crashing. The initial practice mode can restart a match upon reload; do not claim resumable online sessions. No accounts, shop, collection unlocks, payment or ranked UI.

## 8. Implementation milestones / acceptance gates

1. Scaffold React/TS/Vite/Tailwind/Zustand + Vitest/Playwright. Set up strict typecheck, lint, unit test, browser test and build scripts. Establish types, JSON schema validation and deterministic RNG.
2. Pure engine: setup, draw, Energy, phase transitions, legal plans, reservation, alternating initiative/queue, placement and six-turn finish. Run unit tests headlessly without React.
3. Combat, reusable effects, six starter locations TE-L01–06; test damage prevention, death, healing, token and movement interactions; implement all 36 card and remaining 12 location definitions from the rulebook.
4. Build accessible functional placeholder UI; deck builder, private queues, stats, progressive reveals, result, log and rematch; no visual polish scope creep.
5. Implement fair Normal bot and random simulation bot, preferences and optional practice timer.
6. Test all card/location definitions and interactions, replay determinism, randomized invariants, complete browser matches, responsive layouts. Fix failures and run build.
7. Deliver runnable static prototype and README. Record implemented vs deferred features, exact commands and test results in IMPLEMENTATION_STATUS.md. User tests gameplay before art or online work.

Suggested npm scripts: dev, build, preview, typecheck, lint, test, test:watch, test:e2e. Node/browser installation and exact package commands should be documented for the actual selected versions. Tests must not depend on network service or current time.

### Required tests

- Definition integrity: 36 distinct cards, 18 distinct locations, stable ID reference, valid 12 unique starter cards.
- Same seed + same plans => same snapshots, event sequence and final result. Different seeds explore choices.
- Draws, empty deck, Energy reset/bonus, invalid actions no mutation, queue visibility and initiative alternation, both pass, queue exhaustion.
- Slot reservation survives summons/movement; full lanes block effects; moving never repeats deployment.
- All abilities individually tested, plus mixed interactions and one-time flags.
- All locations individually tested, including hidden inactivity, late turn-2 triggers, protection, bonus scoring and final HP tie.
- Random generated legal/invalid plans: no negative Power/HP/Energy, no duplicate occupancy, no capacity violations, max HP bounds, all cards remain in exactly one zone, six turns finish.
- End-to-end: edit deck, play six turns against bot, view result, rematch, concede; use a fixed test seed. Verify input works at desktop and mobile viewport sizes and with reduced motion. Check console errors.
- Run typecheck, lint, tests and production build before declaring complete; report any skipped/failed tests.

## 9. Future migration (not MVP)

Extract engine into a shared package if needed. Use a Node.js/TypeScript authoritative server and WebSockets/Socket.IO for online rooms and matchmaking; Supabase Auth/PostgreSQL are candidates for player data and progression. Clients send intents, only receive redacted state/events, and cannot decide damage or victory. Add server-side timers, reconnection, idempotent commands, rate limits and replay logs then. Do not add server packages or authentication to the current prototype.

Resonance, ranked mode, progression, cosmetics, real-person artwork, sound design and cinematic animations are explicitly deferred. Static local play should require no paid runtime infrastructure; third-party hosting/AI coding costs and limits are separate.

## 10. Documentation discipline

Use the Markdown specs as the implementation contract, not a suggestion to invent new gameplay. Update implementation status as milestones finish. If a skill suggests a different stack, rule or scope, the approved specs win. Do not install third-party agent skills, execute remote scripts or transmit project data without reviewing their contents and obtaining approval where needed.
