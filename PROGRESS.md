# Tin Elaka — Progress

> Status snapshot written 2026-12-22, updated after the Phase 1 VFX work (dev-only VFX system + test
> page; no gameplay, engine or card changes). Architecture and file map: see `PROJECT_CONTEXT.md`.

## 1. Completed

### Original prototype (Phases 0–10, documented in `docs/IMPLEMENTATION_STATUS.md`)

- **Foundation**: Vite + React 18 + TS strict + Tailwind + ESLint + Vitest + Playwright; `npm` scripts
  for dev/build/preview/typecheck/lint/test/test:e2e/sim. (No git repo — `git` was unavailable.)
- **Pure deterministic engine** (`src/engine/`): seeded PRNG, match creation, redacted `PlayerView`,
  plan queue + slot reservations + shared `validatePlan`, alternating initiative-first resolution,
  placement modifiers/entry abilities/post-play triggers, damage prevention/mitigation/healing/death,
  movement, tokens, copying, end-of-turn ordering, deferred turn-2 timing, final scoring with HP
  tiebreak, winner/draw, concession, public/private events. Rulings D1–D14 recorded and tested.
- **Content** (`src/data/`): all 36 Echoes, 18 Locations, approved 12-card starter deck, lookup helpers
  and shared validator. Engine/data/rules unchanged since Phase 10.
- **Bots** (`src/ai/`): deterministic random legal bot and Normal heuristic practice bot; both use
  redacted views and the shared command/validator path.
- **App shell and flows**: Home (faction, timer, mirror-deck, starter deck), Deck Builder (36 pool,
  12-card deck rules, legacy inspector, persistence), How to Play, Results (headline, reason, lanes,
  seed, event log, rematch, edit deck). Store (`src/store/useAppStore.ts`) is the only raw-state holder;
  `src/services/preferences.ts` persists only `tin-elaka.prefs.v1` and `tin-elaka.decks.v1`.
- **Verification features**: `?seed=N` deterministic browser seeds, optional 25 s planning timer
  (paused outside PLAN), resolution playback with Skip, reduced-motion support, keyboard/touch flows.
- **Tests**: Vitest 8 files / 156 tests (data, engine, AI, preferences, store) + 6 Playwright e2e
  tests; deterministic simulation (`scripts/simulate.ts`, 3 × 1,000 matches) and `docs/BALANCE_REPORT.md`.
- **Reusable card UI kit** (`src/components/cards/`): `CharacterCard`, `LocationCard`, `CardBack`,
  `StatBadge`, `CardDetailModal`, `CardShowcase` (`/showcase.html`), ornaments, text auto-fit hooks,
  `cards.css`; CharacterCard readability refinement (large name, Energy medallion, Power/HP badges,
  double-digit handling, 12/12 tests at 120/160/220/280 px). Decision log U12–U17.

### Between the Realms battlefield rework (earlier work; not yet in README/status docs)

Replaced the battle presentation with a full-viewport illustrated arena while leaving engine, store
logic, bots, data and the other screens untouched.

- `src/components/battlefield/` — `Battlefield`, `BattlefieldBackground`, `MatchHUD`, `BattlefieldLane`,
  `DeploymentZone`, `PlayerHand`, `EnergyIndicator`, `TurnControls`, `PlanQueuePopover`,
  `SettingsMenu`, `EffectNotification`, `LocationScore`, `FactionEmblem`, `InspectorModal`,
  `battlefieldData`, `battlefield.css` (scoped under `.bf`, desktop-first with 720px/short-height/
  portrait breakpoints and reduced-motion rules).
- `src/screens/BattleScreen.tsx` rewired: store props in, engine-backed callbacks out; transient effect
  notice from new visible log entries; local hover lane; ignores `selectCard`'s legacy inspector side
  effect; renders `InspectorModal` (units / revealed locations), `CardDetailModal` (hand "Details")
  and the legacy concede dialog; full-viewport layout via `src/App.tsx` bypassing header/footer.
- `src/engine/planning.ts` — pure UI preview helpers mirroring the validator (`planCost`,
  `planningEnergy`, `getLaneLegality`, `getReservedSlots`, `freeSlotsFor`); no engine rules changed.
- Card kit extended with `variant="battlefield"` (compact on-field character tiles and art-first
  location cards) and `testId`/`actionLabel`/`data-definition-id` hooks; existing showcase styles kept.
- Artwork wired: `src/data/artwork.ts` (36 Echoes via 35 Guardian + 35 Shadow files with cross-faction
  fallback, 18 Locations, 2 battlefield backgrounds) and byte-identical copies under `public/artworks/`
  (92 files). Blank Echo tokens use an inline SVG placeholder; faction emblems are inline SVG;
  concealed Locations use the card kit's seal, so no hidden name/art/ability leaks.
- UI behaviour: CharacterCard hand (selected / queued / committed / unaffordable / Details), lane
  columns with opponent + player zones and score chips, queued/committed plays shown in their future
  physical slot with order tags, legal-lane glow + deploy overlay + illegality reasons, Energy
  medallion, plan queue popover (reorder/remove/clear/pass), HUD with opponent card-back count and
  settings popover, unit (recent-deploy highlight) and location inspection modals.

### Gameplay VFX system — Phase 1: reusable system + dev test page (most recent work)

Reusable sprite-based VFX built and verified on a dev-only test page. **Not integrated into gameplay
yet** — no screen, store action or engine file imports it; integration waits for visual sign-off.
Full architecture and file map: `PROJECT_CONTEXT.md` §8.

- **Assets**: `artworks/vfx/` WebP sheets copied byte-identically to
  `public/artworks/vfx/{damage-impact,healing}/…-sprite-sheet.webp` (SHA-256 verified, 94 files in
  `public/artworks/` total). Both atlases 1024×1024, 4×4 grid, 256px frames, 16 frames, row-major,
  transparent; damage 25ms/frame (400ms), healing 50ms/frame (800ms), play once. Originals untouched;
  no duplicates/conversions/GIF previews shipped.
- **Registry** `src/data/vfx.ts` transcribed 1:1 from `artworks/vfx/manifest.json`.
- **Renderer** `src/components/vfx/SpriteEffect.tsx` + pure `spriteFrames.ts`: elapsed-time (rAF
  timestamps, not tick count) frame selection, percentage sprite technique
  (`background-size: 400% 400%` + per-frame `background-position`), preload+decode before frame 0,
  play once + auto-remove + `onComplete`, rAF cancelled on unmount, DOM-ref frame writes (no React
  rerenders per frame), multiple simultaneous playbacks, refresh-rate independent, speed-scalable.
- **Overlay** `CardEffectsOverlay.tsx`: absolute over the target card, default 140% card width
  (`--te-vfx-scale`, configurable), `overflow: visible`, `z-index: 40`, `pointer-events: none`, never
  blocks card clicks, not clipped by the card body, artwork/stats remain visible.
- **Feedback** `CardFeedback.tsx` + `vfx.css`: damage = 420ms horizontal shake + CharacterCard's
  built-in red hit vignette/HP badge pulse (reused, card design untouched) + red floating number;
  healing = 760ms emerald glow + HP badge pulse + green floating number. Floats use Bangers, `−` is
  U+2212, alternate `-a/-b` keyframe names so consecutive triggers restart, expire via
  `onAnimationEnd`. `prefers-reduced-motion`: shake and float movement dropped, float fades in place
  with the same readable hold, glow/sprite remain (specificity-boosted `!important` overrides beat the
  global 0.001ms reduced-motion reset in `index.css`).
- **Legibility refinement**: mid-play screenshots first made floats look "invisible"; root cause was
  low contrast + a fade that peaked at opacity 1 for only ~126ms — not a paint bug. Floats now have a
  dark outline (`-webkit-text-stroke` + `paint-order: stroke fill`), brighter fills, `clamp(17px, 15cqw,
  48px)` sizing and a 900ms curve that holds opacity 1 from ~108ms to ~495ms. Verified on Guardian and
  Shadow cards at 80/120/160/280px.
- **Dev page** `/vfx-preview.html` (`vfx-preview.html` + `src/vfx-preview-main.tsx`, Rollup input
  `vfxPreview` in `vite.config.ts`; never imported by production): Bonbibi, Chhayaraj, Tahsaan
  Guardian, Tahsaan Shadow over the Between the Realms background; Damage −1/−3/−5, Heal +1/+3/+5,
  Reset Health, Simultaneous; isolated mock HP (Bonbibi 8, Chhayaraj 7, Tahsaan 5); size 75–200%,
  speed 0.5×–2×, X/Y offsets, shake/floats/glow toggles; responsive previews 80/120/160/280px.
- **Visual QA** (frozen/seeked timeline captures): all 16 frames of both atlases render at the right
  grid positions with no seams/adjacent-frame bleed; damage burst, heal swirls, badge pulse, red
  vignette, emerald glow and outlined floats all confirmed over Guardian and Shadow cards, at all four
  responsive widths, in simultaneous mode, and under reduced motion.
- **Tests added**: `tests/vfx/sprite.test.ts` (22 unit tests) + `tests/e2e/vfx.spec.ts` (16 Playwright
  tests: rendering, playback/cleanup, mock HP clamping, simultaneous, live frame advance, float
  legibility/outline, reduced-motion readable lifetimes, size scale, 0.5× speed, Shadow + repeated
  playback, non-blocking overlays, toggles, mobile overflow, shake under `no-preference`, production
  isolation).
- **Verification (2026-12-22, after the float fix)**: `npm run typecheck` pass; `npm run lint` pass;
  `npm test` 9 files / 178 tests pass; `npm run test:e2e` 22/22 pass (6 practice + 16 VFX, builds and
  previews on 4173); `npm run build` pass (4 HTML entries incl. `vfx-preview.html`; `dist/` holds 94
  artwork files with VFX sheets hash-identical to `artworks/vfx/`).

## 2. Unfinished / open items

### 0. VFX follow-ups (next, only after visual approval)

1. **Visual sign-off** on `/vfx-preview.html` (float style/size/colors, glow strength, shake amount,
   default 140% scale, timings).
2. **Gameplay integration (not started)**: wrap battlefield/deployed `CharacterCard`s with
   `CardFeedback` + `CardEffectsOverlay` in `DeploymentZone` (and possibly the inspected/hand card);
   derive triggers from engine resolution events and stat deltas; never let timings affect outcomes.
   Add integration e2e/visual tests when wired.
3. Optional: more effect registrations only by adding a `VfxEffectDef` + sheet copy (renderer is
   generic).

### A. Battlefield test coverage and documentation (verification already done)

1. **Build + e2e re-verified (2026-12-22)**: `npm run build` passes (4 HTML entries incl.
   `vfx-preview.html`; `dist/` contains the 92 battlefield-era artwork files + 2 VFX sheets), and
   `npm run test:e2e` is 22/22 green (6 `practice.spec.ts` + 16 `vfx.spec.ts`). The earlier stale
   in-battle `event-log` assertions in `practice.spec.ts` are no longer present / failing.
2. **No automated tests for the rework**: no unit tests for `engine/planning.ts` and no
   component/jsdom tests for `components/battlefield/*` or the card `battlefield` variants
   (hand selection/removal, lane legality, reservations, queue reorder, settings toggles, notice
   banner, hidden-location privacy in DOM, token rendering, reduced-motion). Existing e2e covers most
   journeys end-to-end.
3. **Visual/UX QA not persisted**: ad-hoc probe scripts and screenshots under the temp folder show
   partial desktop/mobile layout checks, but there is no persisted QA report across 1366×768 /
   390×844 / short-height / portrait viewports, nor a check of double-digit stats, 24-unit boards,
   long names, or all 36 artworks in the arena.

### B. Code and workflow cleanup

5. **Preview harness resolved**: `battlefield-preview.html` + `src/battlefield-preview-main.tsx` +
   `battlefieldPreview` Rollup input now exist (built into `dist/`, alongside `vfx-preview.html`).
6. **Temporary scripts**: deleted after the VFX QA pass (all `scripts/_*.mjs` probe/QA scripts,
   including the older battlefield ones); `scripts/simulate.ts` remains the only script. Temp
   screenshots under `C:/Users/User/AppData/Local/Temp/opencode/{vfx,bf}` were removed too.
7. **Legacy leftovers in store/components**: `hoverLane` / `setHoverLane` in `useAppStore.ts` are no
   longer read by the battlefield (it keeps local hover state); `components/LaneColumn.tsx` and
   `components/UnitChip.tsx` are unimported. Keep only if needed by planned work, otherwise clean up
   separately (low risk, no behaviour change).
8. **Docs drift**: `README.md` (Implemented, Project structure, Verification snapshot) and
   `docs/IMPLEMENTATION_STATUS.md` do not mention `components/battlefield/`, `engine/planning.ts`,
   the card `battlefield` variants, the new `public/artworks/` contents, or the battlefield rework
   phase log/decisions. `PROJECT_CONTEXT.md` + this file cover the gap until they are updated.
9. **Encoding noise**: mojibake (`â€”`, `â†’`, `Ã—`) in `package.json` description, `index.html`
   title/description, and `docs/BALANCE_REPORT.md`; cosmetic only, out of scope unless asked.

### C. Battlefield features not yet present / art not yet integrated

10. **In-battle event log / history**: removed during the rework; only a single transient notice banner
    and the end-of-match Results log exist. No way to review earlier events mid-match.
11. **Original asset packs not wired into the arena**: Blank Echo token uses inline SVG instead of
    `artworks/tokens/blank-echo-{guardian,shadow}.webp`; faction emblems are inline SVG instead of
    `artworks/emblems/*.webp`; concealed locations use the card-kit seal rather than
    `artworks/locations/location-unrevealed.webp`; deployment effects (`artworks/effects/*`), stat and
    ability icons (`artworks/icons/**`) are unused. None of these are in `public/artworks/` yet.
12. **Other screens still legacy**: Home, Deck Builder, How to Play and Results keep the Tailwind
    layout, text rows/legacy `Inspector`/`EventLog`; unused art packs include `menu/`, `factions/`,
    `branding/` (logo/game icon), `results/` (victory/defeat/draw), `loading/`, `favicon/`.
    `DeckBuilderScreen` still uses legacy `Inspector` (desktop sidebar + mobile modal).
13. **Motion/feedback depth**: resolution feedback is limited to CSS stat-change animations, recent-unit
    highlight, score key animation, turn flash and notice banner. No movement/deployment/targeting
    animation, ability-effect visuals, or audio (audio/cinematics explicitly deferred). Location cards
    on the field show no ability text (intentional; inspect opens `InspectorModal`).
14. **Content/tuning items open by design**: balance proposals O1–O4 in `docs/BALANCE_REPORT.md`
    (starter-deck low-cost curve, high draw rate, rare expensive Echoes, slight starter edge) are
    proposals only and require explicit approval; no human playtest metrics have been recorded yet.

### D. Explicitly deferred (out of prototype scope)

Multiplayer, matchmaking, ranked, accounts/auth, server/database, card packs, currency, payments,
progression, Resonance, collection, final artwork, cinematic animation, audio, monetization,
resumable/persisted matches, true anti-cheat (see README "Explicitly deferred").

## 3. Recommended next steps

1. **Get visual sign-off for VFX** by reviewing `/vfx-preview.html` (see §2.0) before any gameplay
   integration work.
2. **Lock in the rework with tests**: add `tests/engine/planning.test.ts` (energy, affordability,
   slot capacity with reservations, reserved slot mapping, locked/non-plan phases) and focused
   component tests for `Battlefield`/`DeploymentZone`/`PlayerHand`/`PlanQueuePopover` (privacy: no
   hidden location names or opponent cards in DOM; queue/undo/reorder wiring; unaffordable tag).
3. **Resolve the loose end**: decide on `previewData.ts` (add a `battlefield-preview.html` entry or
   delete it).
4. **Playtest and record evidence**: desktop + 390×844 touch + short-height/portrait passes; check full
   24-unit boards, double-digit stats, long names (Raba Jhakanaka), all 36/18 artworks, timer and
   reduced-motion. Log results here before making visual changes.
5. **Update existing docs**: fold the battlefield rework into `README.md` and
   `docs/IMPLEMENTATION_STATUS.md` (new decision entries for the presentational split, `variant`
   props, inline token/emblem fallbacks, test-facing attributes, and the stale-art/build notes).
6. **Then, in small reviewed steps**: wire remaining original art (tokens → emblems → unrevealed
   location → icons/effects) with byte-identical copies into `public/artworks/`; consider an
   in-battle log drawer; then migrate Home / Deck Builder / Results onto the card kit and art packs
   (one screen at a time, keeping existing test IDs/contracts stable).
7. **Only with explicit approval**: any balance tuning (O1–O4), card/location/rule changes, or new
   mechanics. Until then keep `src/engine`, `src/data/*.json`, the starter deck and D1–D14 untouched.

## 4. Guardrails for the next session

- Do not rebuild or redesign working systems; extend in place and keep changes scoped.
- Engine/data/rules are frozen without approval; every plan/action goes through `applyCommand`.
- Keep redaction and privacy: hidden locations, opponent hand/queue, and `PLAN_CHANGED` must never
  reach the DOM for the other side.
- Run `npm run typecheck`, `npm run lint`, `npm test` (and e2e/build when the change reaches UI) before
  claiming completion. Never load binary artwork needlessly or edit files under `artworks/`.
