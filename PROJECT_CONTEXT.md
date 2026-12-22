# Tin Elaka — Project Context

> Snapshot for continuing development (written 2026-12-22). No gameplay code, UI or artwork was
> changed when this file was created. For live status and next steps see `PROGRESS.md`.

## 1. What the project is

**Tin Elaka: Season One — The Awakening** is an original, browser-first, single-player, deterministic
strategy card-battle prototype inspired by Bengali mythology and culture. The player picks a faction
(**Guardian** = Alokjoti, **Shadow** = Chhayabahini), builds a 12-card deck from 36 shared Echoes, and
fights a local Normal-heuristic bot over six turns across three lanes and 18 progressively revealed
Locations. Stack: React 18 + Vite 5 + TypeScript (strict) + Zustand 5 + Tailwind (legacy screens) +
scoped hand-written CSS (cards/battlefield) + Lucide icons + locally bundled Fontsource fonts
(Bangers, Space Grotesk). Tests: Vitest + Playwright. No server, network calls, accounts or analytics.

### Authoritative documents (do not contradict)

| File | Role |
|---|---|
| `docs/GAMEPLAY_RULEBOOK.md` | Gameplay source of truth: rules, timing, 36 Echoes, 18 Locations |
| `docs/TECHNICAL_ARCHITECTURE.md` | Technical boundaries: pure engine, store boundary, determinism, persistence |
| `docs/IMPLEMENTATION_STATUS.md` | Phase log, decisions D1–D14 and U1–U17, deferred scope |
| `docs/BALANCE_REPORT.md` + `docs/simulation-results.json` | Provisional bot-vs-bot balance analysis (proposed tuning O1–O4 only, never applied) |
| `README.md` | Setup, commands, controls, structure, verification snapshot |
| `.opencode/skills/tin-elaka-*` | Five project skills: engine, card-design, location-design, balance, testing |

Note: `README.md` and `IMPLEMENTATION_STATUS.md` predate the `components/battlefield/` rework and the
card `variant` props (see `PROGRESS.md`).

## 2. Commands

```
npm run dev        # Vite dev server http://localhost:5173 (+ /vfx-preview.html dev lab)
npm run build      # tsc --noEmit + vite build -> dist/ (entries: index.html, showcase.html, battlefield-preview.html, vfx-preview.html)
npm run typecheck  # strict tsc, no emit
npm run lint       # ESLint flat config
npm test           # Vitest: 9 files / 178 tests (data, engine, AI, preferences, store, vfx)
npm run test:e2e   # Playwright: builds + previews on http://localhost:4173 (22 tests)
npm run sim        # scripts/simulate.ts: 3 x 1,000 deterministic bot matches; writes docs/simulation-results.json
```

Dev-only VFX lab: `/vfx-preview.html` (built as its own entry from `vfx-preview.html` +
`src/vfx-preview-main.tsx`, never imported by the production app).

Environment: Windows PowerShell; use `cmd /c "npm ..."` if `npm.ps1` is blocked. Vite dev server
ignores `artworks/**` (large masters). **The directory is not a git repository** (`git` unavailable);
`.gitignore` exists.

## 3. Architecture and data flow

```
screens (React)  ->  store/useAppStore.ts (Zustand)  ->  engine/* (pure TS)  ->  data/*.json
      ^                        |                                    |
      |                        +-- services/preferences.ts (localStorage)
      |                        +-- ai/normalBot.ts (redacted view only)
      +-- receives redacted PlayerView, ownPlan, log, derived UI state
```

- **Engine (`src/engine/`)** is pure deterministic TypeScript: no React, DOM, clocks or `Math.random`.
  Seeded serializable PRNG (`rng.ts`). Same seed + commands = identical events/state/result.
  - `types.ts` data contracts (definitions, instances, state, effects, commands, events, `PlayerView`).
  - `gameState.ts` `createMatch`, `getPlayerView` (redaction), `getEventsForSide`.
  - `gameEngine.ts` `applyCommand` (`QUEUE_PLAY`, `REMOVE_PLAY`, `REORDER_PLAN`, `LOCK_PLAN`, `PASS`,
    `CONCEDE`) and `resolveNext` (alternating resolution, one card at a time).
  - `validator.ts` `validatePlan` shared by human and bot; `combat.ts`, `movement.ts`, `effects.ts`,
    `locations.ts`, `scoring.ts`, `helpers.ts`.
  - `planning.ts` **pure UI-side planning helpers** added for the battlefield: `PlanEntry`,
    `planCost`, `planningEnergy`, `getLaneLegality`, `getReservedSlots`, `freeSlotsFor`. Mirrors the
    engine validator for previews only; every action still goes through `applyCommand`.
- **Data (`src/data/`)**: `characters.json` (36 Echoes, `TE-001`…), `locations.json` (18, `TE-L01`…),
  `starterDecks.json` (one approved 12-card deck), `index.ts` lookups (`getCardDefinition`,
  `getLocationDefinition`, `CHARACTERS`, `LOCATIONS`, `STARTER_DECK`), `validate.ts` shared validator
  (`isValidDeck`, definition integrity), `artwork.ts` definition-ID → artwork URL mapping.
- **AI (`src/ai/`)**: `randomBot.ts` (legal-plan bot for tests/sim), `normalBot.ts` (heuristic practice
  bot, only ever sees its own redacted `PlayerView`), `simulate.ts` (batch helpers).
- **Store (`src/store/useAppStore.ts`)**: the only holder of raw `MatchState`. Exposes `view`
  (`PlayerView`), `ownPlan`, `log` (side-filtered, `PLAN_CHANGED` removed), `recentIds`, `prefs`,
  `decks`, UI flags (`selectedCardId`, `hoverLane` (legacy, unused by new battlefield), `inspector`,
  `errorMessage`, `timerDeadline`, `timerRemainingMs`, `confirmConcede`), and all actions.
  - Resolution playback: `STEP_DELAY_MS = 700` (0 under `prefers-reduced-motion`) calling
    `_resolveStep` → `resolveNext`; `skipResolution` loops to the next PLAN/finish. Outcomes are
    engine-determined; timing never affects results.
  - Timer: UI-only `PLAN_TIME_MS = 25_000`; armed only while human is unlocked in PLAN; timeout locks
    latest valid queue or passes. No engine `TIMEOUT` command.
  - Bot: Normal bot plans after the human commits, then both plans resolve via the same engine path.
  - On `FINISHED`, store switches `screen` to `"results"`.
- **Persistence (`src/services/preferences.ts`)**: only `tin-elaka.prefs.v1`
  (`{version:1, faction, timerEnabled, mirrorDeck}`) and `tin-elaka.decks.v1` (last valid 12-card deck
  per faction). Corrupt/invalid values fall back to defaults (Guardian, starter deck, timer off,
  mirror off). Match state is never persisted; refresh mid-match returns to Home.
- **Seeds**: `/?seed=N` forces a deterministic match seed; each rematch increments it. Without
  `?seed`, a time-based seed is chosen once at match start (outside the engine).
- **`utils/describe.ts`**: derived human-readable text for sides/factions/triggers/effects/lanes
  (`SIDE_LABEL`, `FACTION_TITLE`, `FACTION_BLURB`, `describeEffects`, `describeLaneLead`).
- **`src/App.tsx`**: `screen === "battle"` renders `<BattleScreen />` full-viewport (no site header or
  footer); Home / Deck Builder / How to Play / Results render inside the Tailwind shell + `Header`.
  Standalone `showcase.html` → `src/showcase-main.tsx` → `CardShowcase`.

## 4. Gameplay mechanics (summary; rulebook is authoritative)

- 12 distinct Echoes per deck from all 36; both sides may use the same deck; faction skins share
  mechanics. Shuffle, 4 opening cards, draw 1 at start of turns 2–6 (empty deck = no draw, no penalty).
- 3 lanes, each with a Location and 4 physical slots per side (24 total). Locations are sampled without
  replacement, positions shuffled, reveal order randomized. One Location reveals at the start of turns
  1, 2 and 3; concealed lanes are still playable and have no modifier/identity leak.
- Initiative is random at start (from seed) and alternates each turn.
- Six turns. Prepare sets Energy = turn number (+bonuses). Plan secretly queues plays (card + lane)
  in order; only total printed Energy and slot capacity (including own reservations) matter. Lock (or
  pass with an empty queue) commits: cards leave hand into pending, Energy is spent, each pending play
  reserves a slot. Both locked → Resolve.
- Resolve alternates initiative side first, one card at a time; each resolves completely before the
  next. Release reservation → place in first free physical slot → placement modifiers (Pearl Shield,
  Above the Clouds) → entry ability → origin Location post-play trigger. No basic attacks; no
  mid-resolution queue edits; no entry replay on movement.
- End of turn: surviving Echo end-of-turn abilities by ascending deployment sequence (oldest first),
  then active Location end-of-turn effects left to right (common pre-effect snapshot, initiative side
  first). TE-L04 / TE-L13 / TE-L16 first pulse deferred to end of turn 2 or 3 per D12.
- Tokens (Blank Echo) are 1/1, costless, no entry ability, occupy slots and respect reservations.
- Final scoring after turn 6: lane score = surviving current Power (+ final bonuses TE-L02, TE-L07);
  lane ties broken by surviving current HP; still tied = neutral. More lanes claimed wins; equal claims
  = draw. Concession awards the win to the opponent.
- Key rulings D1–D14 (seed order, first free slot, oldest/newest, movement tie-break left, snapshot
  targeting, Bhashar Alok immunity, Chhayaraj cap 12, Chanchal printed Power copy, tokens, empty deck,
  Energy, deferred turn-2 timing, once-per-side counters, placement modifiers before entry) are in
  `docs/IMPLEMENTATION_STATUS.md` §3 and enforced by tests.

## 5. Source map

```
src/
  App.tsx, main.tsx, showcase-main.tsx, vfx-preview-main.tsx, fonts.ts, index.css
  engine/      types, rng, helpers, combat, movement, effects, locations, scoring,
               gameState, validator, gameEngine, planning (UI preview helpers)
  data/        characters.json, locations.json, starterDecks.json, index.ts, validate.ts, artwork.ts, vfx.ts
  ai/          randomBot.ts, normalBot.ts, simulate.ts
  services/    preferences.ts
  store/       useAppStore.ts
  utils/       describe.ts
  hooks/       useMediaQuery.ts
  components/  Header, Modal, Inspector, EventLog, LaneColumn*, UnitChip*   (*legacy, unused by battle now)
  components/cards/       reusable card UI kit (see §6)
  components/battlefield/ Between the Realms battlefield UI (see §7)
  components/vfx/         reusable sprite VFX + feedback system (see §8)
  screens/     HomeScreen, DeckBuilderScreen, BattleScreen, HowToPlayScreen, ResultsScreen
```

- **Legacy screens still in use**: Home, Deck Builder, How to Play, Results use Tailwind panels and
  text-only card rows. Deck Builder uses legacy `Inspector` (desktop sidebar + mobile `Modal`); Results
  uses legacy `EventLog`. No artwork is wired into these screens yet.
- **`components/LaneColumn.tsx` and `components/UnitChip.tsx`** are no longer imported anywhere (the
  battlefield was replaced); `Inspector` is still used by Deck Builder and `battlefield/InspectorModal`;
  `EventLog` is still used by Results.

## 6. Card UI kit (`src/components/cards/`)

- `CharacterCard.tsx` — data-driven `<button>` (2:3 art, Energy medallion, Power/HP `StatBadge`s,
  Bangers name with auto-fit, ability name, selected/disabled states, one-shot HP/Power feedback,
  artwork fallback). `variant?: "default" | "battlefield"`: `default` for showcase/hand, `battlefield`
  compact overrides in `cards.css` for tiny on-board slots. Emits `data-testid`, `data-card-id`,
  `data-definition-id`, `data-faction`, `data-variant`, `data-selected`, `data-disabled`.
- `LocationCard.tsx` — landscape 3:2, `revealed` flag (false renders only a decorative seal, no
  `<img>`/name/ability), `variant="battlefield"` fills with artwork + Bangers name plate and no
  permanent ability text (inspection opens details). `testId`, `onSelect`, `actionLabel`.
- `CardBack.tsx` — Guardian/Shadow card backs from `public/artworks/card-backs/` (used in HUD for
  opponent hand count).
- `CardDetailModal.tsx` — full-card detail dialog (portal, focus trap, Escape/backdrop, focus restore,
  scroll lock).
- `StatBadge.tsx`, `ornaments.tsx`, `useFitText.ts` (`useFitSingleLine`, `useFitToPanel`), `types.ts`
  (`CharacterCardData`, `LocationCardData`, `artworkUrl`, `CARD_BACK_ARTWORK`), `index.ts`, `cards.css`.
- `CardShowcase.tsx`, `showcaseData.ts` — dev preview page `/showcase.html` (5 test characters, size
  matrix 120/160/220/280 px, flip, unrevealed location, stress tests, modal).
- All sizing is container-query based (`container-type: inline-size`, `cqw` units); reduced-motion
  rules disable animations.

## 7. Battlefield UI (`src/components/battlefield/` + `screens/BattleScreen.tsx`)

"Between the Realms" full-viewport arena (`position: fixed; inset: 0`, CSS scoped under `.bf` in
`battlefield.css`, grid `HUD / main / dock`). Background is one of two original WebPs
(`between-the-realms-desktop.webp` 16:9 vs `between-the-realms-mobile.webp` 9:16) chosen by an
orientation media query. Purely presentational: all authoritative state arrives as props derived from
the redacted `PlayerView`; every action calls an engine-backed store callback.

| File | Responsibility |
|---|---|
| `Battlefield.tsx` | Root layout, prompt text, lane legality + reserved slots via `planning.ts`, hover/active lane, error alert, dock (queue summary, energy, hand, controls), queue/settings popovers, turn flash, notice banner |
| `MatchHUD.tsx` | Player/opponent identity, opponent concealed hand count with `CardBack`s, turn `n / 6`, phase label, initiative, optional timer, settings button |
| `BattlefieldLane.tsx` | One lane column: opponent zone, lane score chips around the `LocationCard`, player zone |
| `DeploymentZone.tsx` | 4 fixed slots per side: deployed `CharacterCard` (with `recent` highlight), queued/committed reserved cards in their future physical slot with order tag, empty legal slots (`+` on next free), player-only deploy button overlay + illegality reason |
| `PlayerHand.tsx` | Hand of `CharacterCard`s (default variant), selected state, queued/committed order tag, "Need N" unaffordable tag, Details button opening `CardDetailModal`; clicking a queued card removes it |
| `EnergyIndicator.tsx` | Circular Energy medallion showing remaining / budget and planned spend |
| `TurnControls.tsx` | Lock Turn (primary; shows Pass or play count), Undo, Concede; Skip Resolution during RESOLVE; Plan Locked waiting state |
| `PlanQueuePopover.tsx` | Ordered plan list: up/down reorder, remove, Clear plan, Pass (discard queue); read-only when committed |
| `SettingsMenu.tsx` | HUD gear popover toggling timer and mirror-deck prefs (persisted) |
| `EffectNotification.tsx` | Transient banner for the latest visible resolution event (engine message verbatim) |
| `LocationScore.tsx`, `FactionEmblem.tsx` | Lane score chip (emblem, side, score, lead glow); inline SVG sun-and-lotus / crescent-and-mirror emblems |
| `BattlefieldBackground.tsx` | Desktop/mobile background `<img>` pair + vignette/scrims |
| `InspectorModal.tsx` | Wraps legacy `Inspector` in legacy `Modal` (`inspector-modal`) for units and revealed locations |
| `battlefieldData.ts` | `PHASE_LABEL`, `HIDDEN_LOCATION_CARD` (no leak), `blankEchoArtworkUrl` inline SVG token art, `cardDataForUnit`, `cardDataForDefinitionId`, `revealedLocationDefinition`, `locationCardData` |
| `previewData.ts` | Dev mock scenarios for `battlefield-preview.html` (`battlefieldPreview` Rollup input; dev-only) |
| `battlefield.css` | ~2,450 lines of scoped arena styles: desktop-first, breakpoints at 720px width, short-height variants, portrait orientation, reduced-motion |

`BattleScreen.tsx` wires store state to `Battlefield`, owns the timer interval, derives the transient
notice from newly appended visible log entries (`NOTICE_EVENT_TYPES`, `NOTICE_MS = 2600`), ignores the
store's `selectCard` inspector side effect (selecting a hand card does **not** open a modal), and
renders `InspectorModal`, `CardDetailModal` (hand details) and the concede `Modal` (`concede-dialog`,
`cancel-concede`, `confirm-concede`). There is currently **no in-battle event log panel**; the full log
is shown on the Results screen.

Important test-facing data attributes: `battlefield`, `turn-indicator`, `phase-indicator`,
`initiative-indicator`, `opponent-hand`, `opponent-status`, `timer`, `lane-{n}`, `location-{n}`,
`unit-{instanceId}`, `slot-{SIDE}-{lane}-{slot}`, `reserved-{cardInstanceId}`,
`reserved-order-{cardInstanceId}`, `deploy-lane-{lane}`, `hand-card-{instanceId}`,
`inspect-hand-{instanceId}`, `queue-summary`, `plan-queue-panel`, `queue-item-{id}`, `queue-up-{id}`,
`queue-down-{id}`, `queue-remove-{id}`, `clear-plan`, `pass-turn`, `lock-turn`, `undo`, `concede`,
`skip-resolution`, `energy-medallion`, `energy-indicator`, `battle-prompt`, `battle-error`,
`effect-notification`, `inspector-modal`, `battle-settings`, `settings-panel`, `settings-timer`,
`settings-mirror`, `battlefield-bg-desktop`, `battlefield-bg-mobile`.

## 8. VFX system (`src/components/vfx/`, `src/data/vfx.ts`)

Reusable, sprite-based gameplay VFX built in **Phase 1: standalone test page only — NOT yet integrated
into gameplay** (pending visual approval; no screen, store action or engine file imports it). The dev
lab is `/vfx-preview.html` (`vfx-preview.html` → `src/vfx-preview-main.tsx` → `VfxDevPage`; extra
Rollup input `vfxPreview` in `vite.config.ts`). Production app never references it.

| File | Responsibility |
|---|---|
| `src/data/vfx.ts` | Typed registry transcribed 1:1 from `artworks/vfx/manifest.json`: `damage-impact` (4×4, 256px frames, 16 frames, 25ms/frame, 400ms, fps 40) and `healing` (same grid, 50ms/frame, 800ms, fps 20); both transparent, `loop: false`, anchor 0.5/0.5. `getVfxEffect`, `VFX_DEFAULT_SCALE = 1.4` |
| `spriteFrames.ts` | Pure, framework-free math: `frameRect`, `frameBackgroundPosition` (percentage sprite technique: `background-size: 400% 400%` + `col/(cols-1)`, `row/(rows-1)` → exact, no seams, no measurement), `sheetBackgroundSize`, `frameIndexAt` (elapsed-time, speed-scaled, clamped to last frame, `null` when done — play once, never wraps), `playedFrames`, `preloadImage` (resolves `false` on error) |
| `SpriteEffect.tsx` | rAF renderer: preloads/decodes sheet, starts at frame 0, writes `backgroundPosition` straight to the DOM node via ref (zero React rerenders per frame), calls `onComplete` exactly once, cancels rAF on unmount/re-key. Props: `effectId`, `playbackId` (fresh id = replay), `speed`, `size` (number px or CSS length e.g. `calc(var(--te-vfx-scale) * 100%)`), `anchor`, `offset`, `onComplete` |
| `CardEffectsOverlay.tsx` | `position: absolute; inset: 0` layer inside a positioned card wrapper: `pointer-events: none`, `overflow: visible` (not clipped by card body), `z-index: 40`; renders one `SpriteEffect` per playback; `--te-vfx-scale` (default 1.4) sizes effect to ~140% of card width; exposes `VfxPlayback` type |
| `CardFeedback.tsx` | CSS feedback wrapper around any card-sized child. Props: `items` (`CardFeedbackItem {id, kind: "damage"|"heal", amount}`), `shakeEnabled`, `floatsEnabled`, `glowEnabled`, `onExpired(id)`, `testId`. Adds alternating `te-card-feedback--shake-a/b` (420ms) on damage and `--glow-a/b` (760ms, emerald `drop-shadow` + brightness) on heal; renders floating numbers (`−N` damage U+2212 / `+N` heal, Bangers). Floats fade themselves out via `onAnimationEnd → onExpired`. Shake is skipped entirely under `prefers-reduced-motion` |
| `vfx.css` | All `.te-sprite-effect` / `.te-vfx-*` / `.te-card-feedback*` styles + reduced-motion overrides. Shake/glow keyframes are duplicated (`-a`/`-b`) so consecutive triggers restart reliably |
| `VfxDevPage.tsx` + `vfx-dev.css` | Dev lab: Bonbibi, Chhayaraj, Tahsaan Guardian, Tahsaan Shadow over `BattlefieldBackground`; buttons Damage −1/−3/−5, Heal +1/+3/+5, Reset Health, Simultaneous (−5 then +3, net −2); isolated mock HP (no store/engine); tuning: size 75–200%, speed 0.5×–2×, X/Y offsets ±100px, shake/floats/glow toggles; responsive previews at 80/120/160/280px; every trigger plays on the main stage (if selected) and on all 4 responsive instances of the selected card |

Feedback design (verified visually on real cards):

- **Damage**: card shake + CharacterCard's built-in red hit vignette + HP badge pulse (`te-fx-damage`/
  `te-fx-heal` live in `cards.css`) + red floating number (`#ff7d72`) with a dark outline.
- **Healing**: emerald glow (`drop-shadow` follows rounded silhouette) + HP badge pulse + green float
  (`#57e894`).
- **Float legibility fix (important)**: floats are rendered with `-webkit-text-stroke: 0.14em #1a0508;
  paint-order: stroke fill; text-shadow` and `font-size: clamp(17px, 15cqw, 48px)`. The keyframes hold
  `opacity: 1` from 12% to 55% (≈108ms–495ms of 900ms) before fading, so the number is fully readable
  over bright artwork and during the red/orange burst. (An earlier all-ease fade peaked at opacity 1 for
  only ~126ms and looked "invisible" in mid-play screenshots — it was a contrast/timing issue, not a
  paint bug.) Reduced-motion float = static (translateX centering only, no rise/scale), same hold.
- **z-order**: sprite layer `z-index: 40`; floats container `z-index: 50`; both `pointer-events: none`.
- **Reduced motion**: `prefers-reduced-motion: reduce` → no shake, floats fade in place, glow and sprite
  playback remain. Because `src/index.css` has an unlayered `* { animation-duration: 0.001ms !important }`
  reset, `vfx.css` re-asserts readable lifetimes with specificity-boosted overrides (`.te-card-feedback
  .te-vfx-float { animation-duration: 900ms !important }`, `.te-card-feedback.te-card-feedback--glow-a/b
  { animation-duration: 760ms !important }`) — feedback is essential, not decoration.
- **Test hooks**: `vfx-dev-page`, `vfx-target-{main-<uid>|w80|w120|w160|w280}`,
  `vfx-target-…-feedback`, `vfx-dmg-{1,3,5}`, `vfx-heal-{1,3,5}`, `vfx-reset`, `vfx-simultaneous`,
  `vfx-size-slider`, `vfx-speed-slider`, `vfx-offset-x`, `vfx-offset-y`, `vfx-toggle-{shake,floats,glow}`,
  `vfx-overlay`, `sprite-effect-{damage-impact|healing}` (`data-playback-id`, `data-frame-width`),
  `vfx-float`, `[data-shaking="true"]`, `[data-glowing="true"]`.
- **Not integrated**: wiring `CardFeedback`/`CardEffectsOverlay` into `BattleScreen`/`DeploymentZone` and
  deriving trigger amounts from engine events is explicitly deferred until the visuals are approved.

## 9. Artwork and assets

- **`artworks/`** — original masters and downloads (never imported by app code; ignored by Vite watcher).
  Top-level groups: `characters/{guardian,shadow}` (70 WebP/PNG), `locations` (18 + `location-unrevealed.webp`),
  `card-backs`, `battlefields`, `branding`, `emblems`, `effects`, `factions`, `favicon`, `icons`
  (stat icons + `icons/abilities/*`), `loading`, `menu`, `results`, `tokens`, `vfx/` (`manifest.json` +
  `damage-impact/`, `healing/` sprite sheets/frames/previews as delivered), and `downloads/`
  (17 packs, each with `masters/`, `webp/` and `manifest.json`; includes reference images).
- **`public/artworks/`** — only what the app serves, copied byte-identically (94 files):
  `characters/guardian` (35), `characters/shadow` (35), `locations` (18), `card-backs` (2),
  `battlefields` (2), `vfx/damage-impact/damage-impact-sprite-sheet.webp` and
  `vfx/healing/healing-sprite-sheet.webp` (2; SHA-256 identical to `artworks/vfx/` originals). Vite
  copies `public/` into `dist/`.
- **Mapping (`src/data/artwork.ts`, `src/data/vfx.ts`)**: `artworkUrl()` respects `import.meta.env.BASE_URL`;
  `CHARACTER_ARTWORK`, `LOCATION_ARTWORK`, `BATTLEFIELD_ARTWORK`; `characterArtworkUrl(id, faction)`
  falls back to the other faction's art when one side has no original (TE-001 is Guardian-only, TE-002
  is Shadow-only); `locationArtworkUrl(id)`; `VFX_EFFECTS[id].sheetUrl`. `CharacterCard`/`LocationCard`
  show an "Artwork unavailable" fallback on load error.
- **Not yet wired into any UI**: menu, factions, branding/logo/icon, results, loading, favicon, tokens
  (`blank-echo-*.webp`), effects (`deployment-*.webp`), emblems, stat/ability icons,
  `location-unrevealed.webp` (the card kit uses its own inline seal instead).

## 10. Testing map

- `tests/data/definitions.test.ts` (6) — 36 cards, 18 locations, stable IDs, starter deck, validator rejections.
- `tests/engine/core.test.ts` (24) — setup, determinism, reveals, schedule, validation, resolution, scoring, privacy, full bot matches.
- `tests/engine/characters.test.ts` (39) — every Echo ability incl. edge cases.
- `tests/engine/locations.test.ts` (45) — every Location handler, counters, deferred timing, final bonuses.
- `tests/engine/rules.test.ts` (14) — end-of-turn order, reservations, immutability, privacy, seeded invariants + replay determinism.
- `tests/ai/bots.test.ts` (8) — legality, hidden-info independence, determinism, Normal vs Random strength.
- `tests/ui/preferences.test.ts` (7) and `tests/ui/store.test.ts` (13) — jsdom persistence and store flows (timer, resolve steps, concede, rematch, deck rules).
- `tests/vfx/sprite.test.ts` (22) — registry/manifest metadata, frame rects and percentage positions (no seams/overlap), elapsed-time frame index incl. speed/clamp/no-wrap, 16-frame order at 0.5×/1×/2×, preload resolve-false/true.
- `tests/e2e/practice.spec.ts` (6 Playwright tests) — desktop full match, How to Play, timer/skip, keyboard-only, mobile touch, persistence/refresh safety.
- `tests/e2e/vfx.spec.ts` (16 Playwright tests) — lab renders (roster, 4 responsive sizes, loaded/absolute background), damage once + mock HP + cleanup + sheet 200, healing ~800ms + clamps, damage clamp/reset, simultaneous (−5/+3), live frame advance, float hold + outline legibility, reduced-motion readable lifetimes (no shake, static fade float ~900ms, glow ~760ms), size scale 140%→200%, 0.5× speed stretch, Shadow card + repeated playback, overlays don't block clicks, toggles, mobile no-overflow, shake under `no-preference`, production isolation.
- `scripts/simulate.ts` — 3 suites × 1,000 matches with telemetry; exits non-zero on error, replay mismatch or non-6-turn match.
- Still no tests targeting `components/battlefield/*`, `components/cards/*` (components), or `engine/planning.ts`.
- Ad-hoc Playwright probe/QA scripts (`scripts/_*.mjs`) are temporary and not part of any npm script (to be deleted after QA).

## 11. Design conventions and gotchas

- Never mutate match state in React; never let animation timing influence outcomes. The engine is the
  only authority. Bot only sees redacted `PlayerView`.
- No gameplay/data/rulebook value changes without explicit approval (D1–D14, starter deck, stats,
  capacities, six-turn length).
- New battlefield code is CSS-scoped under `.bf` so it cannot leak into the Tailwind screens; the card
  kit is scoped under `.te-*` and container-query driven. Legacy screens still use Tailwind tokens in
  `src/index.css`.
- Icons are Lucide React; no CDN or external requests; fonts imported once via `src/fonts.ts` in all
  entries (production, showcase, vfx-preview).
- VFX must stay presentation-only: never feed animation timing back into gameplay. Sprite playback is
  elapsed-time based (refresh-rate independent) and pure helpers live in `spriteFrames.ts`. Reuse the
  existing Bangers/Space Grotesk fonts; do not restyle `CharacterCard` for VFX (feedback wraps it).
- Cross-entry CSS: `index.css`'s reduced-motion reset is unlayered and `!important`; any essential
  feedback animation that must stay readable under `prefers-reduced-motion` needs a higher-specificity
  override in `vfx.css` (see §8).
- Do not read/load binary artwork into context unnecessarily; reference by path. `node_modules/`,
  `dist/`, `test-results/` are ignored/derived. `dist/` was rebuilt during the VFX verification run
  (includes `vfx-preview.html` and 94 `public/artworks/` files).
- Text encodings: some em-dashes/arrows in `package.json`, `index.html`, `docs/BALANCE_REPORT.md` show
  mojibake (`â€”`) from earlier edits; source TS/TSX files are UTF-8. Avoid "fixing" unrelated files
  during focused tasks unless asked.
