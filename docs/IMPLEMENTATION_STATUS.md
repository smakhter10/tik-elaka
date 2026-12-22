# Tin Elaka — Implementation Status & Roadmap

> Living document. Updated at the end of every phase. Source of truth for
> progress, decisions, test results and known issues.
>
> Approved specs: `docs/TECHNICAL_ARCHITECTURE.md` (v1.0) and
> `docs/GAMEPLAY_RULEBOOK.md` (v1.0). The rulebook owns gameplay; the
> architecture owns boundaries. Neither is changed here without approval.

---

## 1. Environment snapshot (Phase 0)

| Item | Result |
|---|---|
| Working directory | `E:\AI shenanigans\Tin Elaka` |
| Node.js | v24.19.0 ✅ |
| npm | 11.17.0 ✅ (must be invoked via `cmd /c npm`; PowerShell script execution is disabled) |
| git | **Not installed / not on PATH** ❌ — repository could not be initialized |
| Existing source | None (clean project) |
| Docs | `docs/TECHNICAL_ARCHITECTURE.md` (233 lines), `docs/GAMEPLAY_RULEBOOK.md` (605 lines) ✅ |
| Skills | All five present under `.opencode/skills/*/SKILL.md` ✅ |

### Skills verified (loaded via native skill tool)

- `tin-elaka-engine` — deterministic TS match engine, turn machine, combat, reservations, scoring, events.
- `tin-elaka-card-design` — 36 character JSON definitions, typed effects, targeting, tokens, starter decks.
- `tin-elaka-location-design` — 18 TE-L locations, progressive reveal, timing overrides, scoring effects.
- `tin-elaka-balance` — deterministic simulations, telemetry, initiative/card/location analysis.
- `tin-elaka-testing` — Vitest/Playwright test matrix, determinism, privacy and browser verification.

---

## 2. Implementation roadmap

Sequential phases with acceptance gates. A phase is complete only when its
gate passes and this file is updated.

> **Current status: all phases complete (0–10) except the optional `git init`,
> which is blocked because git is not installed on this machine.** Final
> verification: typecheck, lint, 156 unit tests, 6 Playwright e2e tests,
> production build, and a 3,000-match deterministic simulation all pass.

### Phase 0 — Inspection & planning (this phase)
- [x] Inspect project, read both specs, verify five skills.
- [x] Record environment constraints (npm invocation, missing git).
- [x] Create `.gitignore`, this status file, roadmap, ambiguity log.
- [ ] Git init — blocked (git unavailable). Prepared `.gitignore`; recommend installing Git and running `git init` later.

### Phase 1 — Foundation
- [x] `package.json` with approved stack + lockfile; `tsconfig` strict; Vite; Tailwind; ESLint; Vitest; Playwright.
- [x] Modular `src/` layout per architecture §3.
- [x] Core TypeScript contracts (CardDefinition, CardInstance, PlayerState, MatchState, LocationDefinition, LocationState, Ability/Effect/Trigger/Target, Command, GameEvent, Result).
- [x] `npm run dev` boots a placeholder app; `typecheck`, `lint`, `test`, `build` scripts exist.

### Phase 2 — Core engine
- [x] Match creation, seeded shuffle, opening hands, draws, energy, six turns, 3 locations, progressive reveal, secret queues, validation, commit, reservations, alternating initiative, end-of-turn, scoring, HP tiebreak, win/loss/draw, concede, restart.
- [x] A full match runs headlessly in Vitest with no React/browser.

### Phase 3 — Abilities & combat
- [x] Reusable typed effect/trigger/target system; damage prevention/mitigation; healing caps; max HP; movement; draws; bonus energy; summon tokens; power copy; conditional/once-only; end-of-turn; final scoring bonuses.
- [x] Shared targeting + effect ordering; dedicated handlers only where needed.

### Phase 4 — Characters
- [x] All 36 characters from Appendix A with exact stats/abilities.
- [x] Per-ability tests incl. edge cases/interactions.

### Phase 5 — Locations
- [x] All 18 locations from Appendix B; reveal inactivity; deferred turn-2 triggers; once-per-side; final bonuses; concealed privacy.
- [x] Starter six first, then remaining twelve; tests for each.

### Phase 6 — Battlefield UI
- [x] React battlefield connected to engine: lanes/slots, hand, energy, turn/initiative, stats, inspectors, selection, order, undo, lock, pass, concede, log, results, rematch.
- [x] Click/tap; desktop + mobile; reduced motion; placeholder styling.

### Phase 7 — Deck builder & navigation
- [x] Home, Deck Builder, Practice Battlefield, How to Play, Match Results.
- [x] 12 distinct of 36; starter deck; local persistence; inspect abilities.

### Phase 8 — Bot
- [x] Random legal bot (testing) + Normal heuristic bot (practice); same validator; no hidden info.
- [x] UI practice mode uses Normal bot through the same command path; optional 25 s planning timer.

### Phase 9 — Testing & simulation
- [x] Full test matrix; deterministic simulation batch (3,000 matches across 3 suites); telemetry; report seeds/results; no fabricated data.

### Phase 10 — Delivery
- [x] Typecheck, lint, unit, data, sim, Playwright, build; fix bugs; README + status; runnable static build.

---

## 3. Specification ambiguity & decision log

The rulebook is authoritative. Where it is silent on an implementation detail,
the following decisions are applied consistently and are **not** gameplay
changes. Any item that would change approved gameplay is flagged for approval
instead of being silently chosen.

| # | Topic | Decision | Gameplay change? |
|---|---|---|---|
| D1 | Seed stream ordering | Deterministic order: guardian shuffle → shadow shuffle → starting initiative → select 3 locations without replacement → assign physical lanes → reveal order. Single serializable PRNG. | No |
| D2 | "First free slot" | Lowest physical slot index 0–3 on that side of the lane. | No |
| D3 | "Oldest" / "newest" | Lowest / highest `deploymentSequence`. | No |
| D4 | Movement "lower friendly score" | Compare current-Power sums of candidate adjacent lanes; left wins ties; if chosen lane full → fail without fallback (except Last Train, which simply does not move). | No |
| D5 | Group/two-side effects | Snapshot both sides' eligible targets from a common pre-effect state, then apply initiative-side first. | No |
| D6 | Bhashar Alok immunity | Blocks all HP damage; Power reduction/movement still apply. | No |
| D7 | Chhayaraj | New Power = min(strongest enemy current Power here, 12) only if greater than own. | No |
| D8 | Chanchal | "Strongest other ally" = highest current Power; copies that unit's **printed** Power only if higher. | No |
| D9 | Tokens | Blank 1/1 Echoes, occupy a slot, no printed cost, no entry trigger, respect reservations. | No |
| D10 | Empty deck | No draw, no penalty. | No |
| D11 | Energy | Turn N sets Energy = N (+ explicit bonus); unspent Energy cleared each turn. | No |
| D12 | Scheduled turn-2 locations | A location revealed on turn 1 or 2 fires its "turn 2" event at end of turn 2; revealed on turn 3 → end of turn 3. Dui Surjo second pulse stays end of turn 5. | No |
| D13 | Once-per-side counters | Begin at reveal; consumed on first qualifying event even if the result is 0 or a draw cannot occur. | No |
| D14 | Placement modifiers vs entry | Placement modifiers (Pearl Shield, Above the Clouds) apply before the entry ability. | No |

No contradictions requiring a stop were found. If a later phase surfaces a
genuine conflict, work on that task halts and the issue is reported here.

### 3b. UI & delivery implementation decisions (no gameplay change)

| # | Topic | Decision |
|---|---|---|
| U1 | Store boundary | `src/store/useAppStore.ts` is the only holder of raw `MatchState`. Components read the redacted `view` (`PlayerView`), `ownPlan` (`{cardInstanceId, lane, definitionId}[]`), `hasActiveMatch`, `matchTurn`, `getEventsForSide`-filtered log and derived UI state. No component reads `rawState`. |
| U2 | Bot wiring | Practice mode uses the Normal bot (`chooseNormalPlan`) with per-side seeded RNG from `initialBotRng(seed)[botSide]`; the bot's plan goes through `validatePlan`/`applyCommand` like a human plan and reads only `getPlayerView`. |
| U3 | Deterministic browser seeds | `?seed=N` forces the match seed; each rematch uses `seed + matchCounter`. Without `?seed`, a time-based seed is chosen once at match start (never inside engine rules). |
| U4 | Bot deck | Bot uses the approved `STARTER_DECK` unless the "mirror deck" preference is enabled, in which case it uses the human's valid 12-card deck. |
| U5 | Timer | Client-side only: `PLAN_TIME_MS = 25_000`; armed only while the human is in `PLAN` and unlocked; cleared while resolving; timeout sends `LOCK_PLAN` with the latest valid queue, or `PASS` if the queue is empty. The engine command union has no `TIMEOUT`. |
| U6 | Resolution playback | UI steps through `resolveNext` with `STEP_DELAY_MS = 700` (0 when `prefers-reduced-motion: reduce`). Playback only consumes emitted events; "Skip resolution" calls `resolveNext` until the next plan/finish without changing outcomes. |
| U7 | Plan-change privacy | Engine `PLAN_CHANGED` events (queue/remove/reorder) are marked `privateTo: command.side`; the store filters them out of the visible log. Unit and e2e tests assert no opponent private events leak. |
| U8 | Persistence | Versioned keys `tin-elaka.prefs.v1` and `tin-elaka.decks.v1`; drafts with fewer than 12 cards stay in memory only, storage always holds the last valid 12-card deck per faction; corrupted/invalid storage falls back to defaults; match state is never persisted. |
| U9 | Faction lock | Faction can be switched only outside an active match; decks are edited independently per faction. |
| U10 | Inspector | Desktop (`min-width: 1280px`) shows a sidebar inspector; narrower viewports open a modal inspector (also used for location details on mobile). |
| U11 | Test base URL | Playwright uses `http://localhost:4173` because `vite preview` binds IPv6 `localhost` on this machine (127.0.0.1 is refused). Installed Playwright is 1.66.1 despite the `^1.49.1` range. |
| U12 | Card system boundary | Reusable card UI lives in `src/components/cards/` (`CharacterCard`, `LocationCard`, `CardBack`, `StatBadge`, `CardDetailModal`, `CardShowcase`, `ornaments`, `useFitText`, `types`, `showcaseData`, `cards.css`). It is a standalone multi-page Vite entry (`showcase.html` → `/showcase.html`, linked from the main app footer) and does not touch the engine, store, router-less navigation or existing gameplay screens. |
| U13 | Card artwork | Nine original WebPs are copied byte-identically to `public/artworks/...` (actual source folders are `artworks/characters/guardian` and `artworks/characters/shadow`; originals are untouched; Raba Jhakanaka's Guardian WebP was added for the CharacterCard refinement). URLs resolve through `artworkUrl()` which honours `import.meta.env.BASE_URL`. Failed artwork shows an `ImageOff` "Artwork unavailable" fallback instead of a broken image. |
| U14 | Card typography & icons | Locally bundled Fontsource fonts (Bangers 400; Space Grotesk 400/500/600/700) imported once via `src/fonts.ts` in both entries; icons are Lucide React components only. No external font/icon/CDN requests. |
| U15 | Responsive card sizing | Every card root is a container-query context (`container-type: inline-size`); internal spacing/type use `cqw` with `max()` floors so the same component works from compact (~120–164 px) to full (~300 px+) and mobile. Character names use a large container-relative base (`clamp(24px, 19.5cqw, 58px)`) inside a ~90%-wide plate and `useFitSingleLine` shrinks only genuinely long names (Raba Jhakanaka) in fine steps with a stroke/shadow safety margin; the Energy medallion and Power/HP badges use fixed `cqw` proportions with pixel floors, and two-digit values tighten icon/gap/numerals instead of stretching the capsule. Location descriptions use `useFitToPanel` so text shrinks instead of clipping. |
| U16 | Card component contracts | `CharacterCard` is fully data-driven (id, name, faction, artworkUrl, energy, power, hp, maxHp, abilityName, abilityDescription, selected, disabled, onSelect) and is a real `<button>` with `aria-pressed`; compact cards never show the ability description. `LocationCard` with `revealed=false` renders no artwork, name or ability text. `CardBack` takes an optional `front` node to enable the 3D flip; the hidden face is `inert`/`aria-hidden`. `CardDetailModal` portals to `document.body`, traps Tab, closes on Escape/backdrop, restores focus and locks body scroll. |
| U17 | Showcase test data | `showcaseData.ts` holds five test characters (Bonbibi, Chhayaraj, Tahsaan Guardian, Tahsaan Shadow and long-name Raba Jhakanaka) and the two locations. The first four use the brief's exact test stats/ability text; Raba Jhakanaka uses its engine definition (TE-033, Energy 2 / Power 3 / HP 3, "Punchline") and its original Guardian artwork. The two Tahsaan variants share card ID `TE-017` and differ only by a demo-only `uid`/variant label. The "Long-text stress test" toggle appends showcase-only prose to test overflow; it is not game content. Engine `characters.json`/`locations.json` are unchanged. |

---

## 4. Phase log

### Phase 0 — complete (except git init blocked)
- Implemented: `.gitignore`, this status/roadmap file; environment + skills verified.
- Files created: `.gitignore`, `docs/IMPLEMENTATION_STATUS.md`.
- Tests: none (planning phase).
- Issues: **git unavailable**, so `git init` is deferred.
- Next: Phase 1 foundation.

### Phase 1 — complete
- Implemented: Vite + React 18 + TypeScript strict scaffold, Tailwind CSS, ESLint flat config, Vitest (node env), Playwright config, path/alias-free `src/` module layout, placeholder `App.tsx`, `index.css`, `main.tsx`.
- Files created: `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `tailwind.config.js`, `postcss.config.js`, `eslint.config.js`, `playwright.config.ts`, `index.html`, `src/vite-env.d.ts`, `src/index.css`, `src/main.tsx`, `src/App.tsx`.
- Verification: `npm run typecheck`, `npm run lint`, `npm run build` all pass.
- Next: Phase 2 core engine.

### Phases 2–5 — complete (engine, abilities/combat, 36 characters, 18 locations)
- Implemented engine modules (pure TS, no React/DOM/clock/global RNG; every exported transition clones state):
  - `src/engine/types.ts` — full data contracts (`CardDefinition`, `CardInstance`, `PlayerState`, `MatchState`, `LocationDefinition/State`, typed `Effect`/`Trigger`/`Target` unions, `Command`, `GameEvent`, `Result`, `PlayerView`, `PublicUnit`, `PublicLane`).
  - `src/engine/rng.ts` — serializable seeded PRNG (`nextRandom`, `shuffle`, unbiased selection); no `Math.random`.
  - `src/engine/helpers.ts` — side/unit/score/target helpers, deployment sequence, zone tracking.
  - `src/engine/combat.ts` — damage pipeline with prevention/mitigation, healing caps, death to `removed`, max-HP changes, damage reactions (Nishor).
  - `src/engine/movement.ts` — lower-friendly-score destination selection (left wins ties, fail without fallback), move hooks for TE-L03/TE-L10, no re-trigger of entry abilities.
  - `src/engine/effects.ts` — condition evaluation and all typed effect handlers (damage, power, HP, heal, draw, token, move, copy, conditional, multi-effect).
  - `src/engine/locations.ts` — placement modifiers (TE-L11, TE-L15), post-entry hook (TE-L05), all end-of-turn handlers incl. deferred turn-2 timing (TE-L04, L13, L16), final bonuses (TE-L02, L07).
  - `src/engine/scoring.ts` — lane base scores, final bonuses, HP tiebreak, winner/claims.
  - `src/engine/gameState.ts` — `createMatch`, `getPlayerView` (redacted), `getEventsForSide`, reveal helpers.
  - `src/engine/validator.ts` — `validatePlan` shared by human and bot (ownership, affordability, duplicates, capacity incl. reservations, lane bounds).
  - `src/engine/gameEngine.ts` — `applyCommand` (`START_MATCH`, `QUEUE_PLAY`, `REMOVE_PLAY`, `REORDER_PLAN`, `LOCK_PLAN`, `PASS`/`TIMEOUT`, `CONCEDE`), `resolveNext` (initiative-side-first alternating resolution, atomic commit), `beginTurn` (Energy = turn + bonus, draw turns 2–6, progressive location reveal), end-of-turn ordering, final scoring, `MATCH_FINISHED`.
  - `src/engine/abilities` handlers live in `effects.ts`/`locations.ts` (data-driven from JSON; no prose parsing or eval).
- Data: `src/data/characters.json` (36 exact Appendix A entries), `src/data/locations.json` (18 exact Appendix B entries), `src/data/starterDecks.json` (12 unique cards), `src/data/index.ts` (lookup helpers), `src/data/validate.ts` (shared definition validator).
- Bots: `src/ai/randomBot.ts`, `src/ai/normalBot.ts` (heuristic over redacted `PlayerView` only), `src/ai/simulate.ts` (`choosePlan`, `lockBotPlan`, `runBotTurn`, `simulateMatch`; deterministic bot RNG streams).
- Decisions D1–D14 (above) recorded and enforced; no spec contradictions required a stop.
- Tests (136 passing, 6 files):
  - `tests/data/definitions.test.ts` — 6 tests: 36 unique cards, 18 unique locations, stable IDs, valid 12-card starter deck, validator rejection cases.
  - `tests/engine/core.test.ts` — 24 tests: setup, determinism, reveal order, turn schedule, validation, alternating resolution, scoring/tiebreaks, final location bonuses, concession, privacy, full bot matches.
  - `tests/engine/characters.test.ts` — 39 tests: every character ability incl. edge cases (targets, ties, caps, once-only flags, movement failure, tokens).
  - `tests/engine/locations.test.ts` — 45 tests: every location handler, once-per-side counters, deferred turn-2 timing, final bonuses, progressive-reveal integration.
  - `tests/engine/rules.test.ts` — 14 tests: end-of-turn order, first-free-slot, reservation protection, initiative-first resolution, immutability, invalid commands, privacy, 100 seeded simulation invariant checks + replay determinism.
  - `tests/ai/bots.test.ts` — 8 tests: legality via shared validator, affordability/duplicates/capacity, hidden-info independence, determinism, Normal vs Random batch (normal 78 / random 39 / draws 3 over 120 seeded matches from both sides).
- Verification: `npm test` 136/136 pass; `npm run typecheck` pass; `npm run lint` pass.
- Issues: none open in engine/bots. Git init still blocked (git unavailable). Playwright browsers not yet installed.
- Next: Phases 6–7 UI (store, screens, deck builder, persistence), then Phase 8 UI bot wiring, Phase 9 simulation batch, Phase 10 e2e + delivery.

### Phases 6–8 (UI, deck builder, bot wiring) — complete
- Implemented:
  - **Preferences** (`src/services/preferences.ts`): versioned keys, load/save/sanitize for prefs and per-faction decks, storage probe, fallback to defaults (Guardian, starter deck, timer off, mirror off).
  - **Store** (`src/store/useAppStore.ts`, Zustand): screen navigation; faction/timer/mirror prefs; deck editing with per-faction drafts and 12-distinct validation; start/rematch/concede; select card, queue play, remove, reorder, clear, lock, pass; 25 s planning timer and resolution scheduling (`STEP_DELAY_MS = 700`, 0 with reduced motion); skip resolution; inspector selection; error banner; derived `ownPlan`, `hasActiveMatch`, `matchTurn`; Normal bot wired through the shared command path with seeded RNG.
  - **Descriptions** (`src/utils/describe.ts`): derived labels/text for sides, factions, triggers, effects, lanes and lane leads (no prose parsing).
  - **Components**: `Header`, `Modal`, `EventLog`, `UnitChip`, `LaneColumn`, `Inspector`; `useMediaQuery` hook.
  - **Screens**: `HomeScreen` (faction picker, timer/mirror toggles, starter deck reset, resume), `DeckBuilderScreen` (36-card pool, 12-card deck list with cost curve, add/remove, inspect, reset, start match), `BattleScreen` (hand cards with stats/ability, 3 lane columns with concealed/revealed Locations, 4 slots per side, scores, ghost queued/committed/preview chips, ordered plan queue with up/down/remove, Lock Turn, Pass, Clear, skip resolution, timer badge, inspector sidebar/modal, event log, concede dialog, error banner), `HowToPlayScreen` (goal, turn cycle, timer, controls, factions), `ResultsScreen` (headline, reason, lane breakdown, rematch, edit deck, home).
  - **Styling** (`src/index.css`, Tailwind): panel/button/badge utilities, distinct Guardian (emerald) and Shadow (rose) labels/colours, reduced-motion overrides, subtle event/hand animations.
  - **Engine privacy tweak**: `PLAN_CHANGED` events now carry `privateTo: command.side` so the UI log can never show opponent queue edits.
- Files added: `src/services/preferences.ts`, `src/utils/describe.ts`, `src/store/useAppStore.ts`, `src/hooks/useMediaQuery.ts`, `src/components/{Header,Modal,EventLog,UnitChip,LaneColumn,Inspector}.tsx`, `src/screens/{HomeScreen,DeckBuilderScreen,BattleScreen,HowToPlayScreen,ResultsScreen}.tsx`; rewritten `src/App.tsx`, `src/index.css`; edited `src/engine/gameEngine.ts` (private plan events) and tests.
- Tests added:
  - `tests/ui/preferences.test.ts` — 7 jsdom tests: defaults, round-trip, corrupt/invalid sanitization, valid/invalid deck persistence, per-faction sanitization, corrupted JSON fallback.
  - `tests/ui/store.test.ts` — 13 jsdom tests: start/redaction, invalid-deck block, navigation guards, queue/validate/reorder/remove/clear/lock/resolve, select/error handling, full 6-turn pass match, 25 s timer arm/timeout pass/timeout commit/no timer during RESOLVE, timer disable, concede/rematch seed, faction lock/persistence, starter vs mirror bot deck, deck builder persistence, per-faction invalid drafts.
- Browser verification: mobile 390×844 overflow fixed (deck builder grid `min-w-0`/`grid-cols-1`); desktop deck edit → reload persistence, mid-match refresh safety, concede dialog, rematch and keyboard-only lock confirmed with a temp Playwright script (deleted after use); zero console/page errors.
- Verification: `npm test` 156/156 pass (8 files); `npm run typecheck`, `npm run lint`, `npm run build` pass.
- Issues: fixed one bad store-test assertion (`PlayerView` has no `ownPlan`); fixed deck-builder horizontal overflow on narrow screens. Git still unavailable.
- Next: Phase 9 simulation batch and report.

### Phase 9 — complete
- Implemented `scripts/simulate.ts` (`npm run sim`): deterministic 3-suite batch using the real engine and bots, writing `docs/simulation-results.json` and a console summary. Telemetry includes outcomes, first-turn initiative, lane claims/scores/HP, activity counts (plays, empty turns, removals, tokens, moves, damage/heal events, draws, abilities, location triggers), per-card deployment counts, per-location appearances/triggers/preventions, and byte-identical replay checks.
- Suites (1,000 matches each, 3,000 total, base seed 20260101):
  - `normal-mirror-starter` — Normal vs Normal, approved starter deck: Guardian 420 (42.0%), Shadow 378 (37.8%), draws 202 (20.2%), errors 0; turn-1 initiative side 375W–423L–202D (46.99% of decided); 18/18 Locations appeared; 25/25 replays identical.
  - `normal-vs-random-starter` — Normal vs Random with sides swapped every match: Normal 643W–313L–44D (64.3% of all, 67.26% of decided), errors 0; 50/50 replays identical.
  - `normal-mirror-varied-decks` — Normal vs Normal, seeded random legal 12-card decks: Guardian 400 (40.0%), Shadow 384 (38.4%), draws 216 (21.6%), errors 0; 36/36 Echoes deployed; 18/18 Locations appeared; turn-1 initiative side 53.44% of decided; 25/25 replays identical.
- Fixed during Phase 9: Normal-vs-Random merge in `scripts/simulate.ts` now joins card/location usage by ID instead of array index (ordering can differ between halves); added `preventions` telemetry for `DAMAGE_PREVENTED`-based Locations (TE-L08, TE-L09).
- Determinism: two separate `--json` runs produced byte-identical output.
- Report: `docs/BALANCE_REPORT.md` (setup, metrics, observations, proposed-only tuning options O1–O4, limitations). No gameplay data was changed.
- Verification: `npm run typecheck`, `npm run lint`, `npm run sim` pass; simulation exits non-zero on any error, replay mismatch or non-6-turn match.
- Issues: none open. Git still unavailable.
- Next: Phase 10 e2e, README and final delivery.

### Phase 10 — complete
- Implemented Playwright e2e suite `tests/e2e/practice.spec.ts` (6 tests, Chromium, `webServer` builds and previews on `http://localhost:4173`):
  1. Desktop: Home → Deck Builder (36 pool cards, remove/add card, invalid deck blocked, inspector text, reload persistence, storage keys/content) → full six-turn match vs Normal bot on fixed `?seed=424242` (progressive reveal counts, energy, opponent status redaction, queued cards, lock each turn) → Results (headline, reason, 3 lane rows, seed, log without `PLAN_CHANGED`, turn-6 end) → Rematch (fresh board, seed 424243) → Concede cancel/confirm → Edit deck.
  2. How to Play screen content and link into practice.
  3. Optional 25 s timer persisted in `tin-elaka.prefs.v1`, visible only during planning, resolution playback with skip, 1-cost deployment log.
  4. Keyboard-only start, card select/deploy, lock, resolve and Escape-cancelled concede dialog.
  5. Mobile 390×844 touch: no horizontal overflow on Home/Deck Builder/Battle/Results, modal inspector for cards and Locations, full six-turn match and rematch.
  6. Persistence fallbacks: corrupt storage restores defaults; only the two versioned keys are stored; mid-match refresh returns safely to Home and starts a fresh match.
- Verification (final): `npm run typecheck` pass; `npm run lint` pass; `npm test` 156/156 pass (8 files); `npm run build` pass (static `dist/`, ~267 kB JS / 28 kB CSS, gzip ~79 kB / 5.7 kB); `npm run test:e2e` 6/6 pass; `npm run sim` 3,000 matches, 0 errors, 0 replay mismatches.
- Docs: added `README.md` (setup, commands, controls, implemented vs deferred, structure, verification snapshot, versions), `docs/BALANCE_REPORT.md`, `docs/simulation-results.json`; updated this status file.
- Temp smoke scripts/screenshots removed.
- Issues: git unavailable (repo not initialized; `.gitignore` ready). Playwright reports `^1.49.1` in `package.json` but installed 1.66.1 (Chromium 1260 downloaded). Stale preview servers on port 4173 must be stopped before e2e if they serve an old build.
- Status: prototype complete; ready for human gameplay/UX playtest before art or online work.

### Card UI system & Card Showcase — complete
- Scope: standalone, reusable React card UI kit plus a dev preview page (`/showcase.html`) to validate the card look before battlefield integration. No gameplay rules, engine data, store or existing screens were changed (only a footer link added in `App.tsx`).
- Dependencies added: `lucide-react@1.94.0`, `@fontsource/bangers@5.3.1`, `@fontsource/space-grotesk@5.3.1` (no other packages).
- Files added:
  - `src/components/cards/CharacterCard.tsx` — 2:3 full-bleed art card; prominent circular Energy medallion (deep indigo, cream-gold ornamental rim, stacked golden `Zap` + bold white number, blue glow) rendered outside the clipped body so it overlaps the frame without being cut off; stacked Power (amber-gold, `Sword`) and HP (crimson, `Heart`) badges with fixed identical capsule dimensions; large uppercase Bangers name (warm cream-gold, dark outline + hard offset shadow, tight tracking) on a ~90%-wide plate that auto-shrinks only for long names; lighter bottom shade concentrated behind the name; faction frame accents (Guardian emerald/forest/cream-gold, Shadow violet/deep purple/lavender-silver); restrained corner flourishes above the name plate; selected ring (emerald for Guardian, purple for Shadow), hover lift, disabled dim, focus-visible ring; one-shot HP-damage (red vignette + badge shake) and Power-change (golden scale/glow) feedback keyed by value change; artwork error fallback.
  - `src/components/cards/LocationCard.tsx` — landscape 3:2, artwork over a dark teal ability panel with gold ornamental flourishes, uppercase Bangers title, gold uppercase ability heading between thin rules, Space Grotesk description; neutral styling, no stat badges; `revealed=false` shows a decorative seal only (no `<img>`, name or ability); reveal animation; optional `onSelect` renders a button, otherwise `role="img"`.
  - `src/components/cards/CardBack.tsx` — full-art Guardian/Shadow card back (no overlays) with optional `front` node for a 3D `rotateY` flip animation and `inert` hidden face.
  - `src/components/cards/StatBadge.tsx` — reusable badge (`energy`/`power`/`hp`, `sm`/`md`/`lg`, optional `fx` one-shot animation key); exposes `data-kind` and `data-digits` so cards can restyle the Energy medallion and compact two-digit values without changing markup.
  - `src/components/cards/CardDetailModal.tsx` — comic-style detail dialog: large framed art, faction chip + ID, Bangers name, large Energy/Power/Health badges with HP bar, ability panel with full description; portal, Tab trap, Escape/backdrop close, focus restore, body scroll lock, enter/exit animation (instant close under reduced motion).
  - `src/components/cards/CardShowcase.tsx` — dark charcoal preview page: full-size character grid (Bonbibi, Chhayaraj, Tahsaan Guardian, Tahsaan Shadow, Raba Jhakanaka), compact-size character preview, size matrix at 120 / 160 / 220 / 280 px for every test card, both card backs + flip demo, both test locations; demo controls outside the cards (card picker, Power/HP steppers, quick 12/12 double-digit preset, Selected/Disabled toggles, flip faction + Flip card/back, Location Revealed/Unrevealed, long-text stress toggle, Reset demo).
  - `src/components/cards/showcaseData.ts`, `types.ts`, `ornaments.tsx`, `useFitText.ts`, `index.ts`, `cards.css`; `src/fonts.ts`; `showcase.html`; `src/showcase-main.tsx`.
  - `public/artworks/{characters/guardian,characters/shadow,locations,card-backs}/…` — 9 byte-identical copies of the original WebPs (SHA-256 verified; originals untouched).
- Files edited: `vite.config.ts` (Rollup inputs `main` + `showcase`), `src/main.tsx` (font import), `src/App.tsx` (footer link "Card UI Showcase"), `package.json`/lockfile.
- Behaviour details: all animations are brief one-shot CSS transitions/animations (no continuous/infinite motion); `prefers-reduced-motion: reduce` disables hover transforms, stat-feedback animations, reveal animation, flip transition and modal animations, and the modal closes immediately. No timers are used for feedback effects.
- Verification:
  - `npm run typecheck`, `npm run lint` pass.
  - `npm test` — 8 files / 156 tests pass (unchanged).
  - `npm run build` — pass; `dist/index.html`, `dist/showcase.html` and bundled woff2/woff font assets emitted.
  - `npm run test:e2e` — 6/6 Playwright tests pass against the multi-page production build.
  - Browser QA (temporary Playwright scripts, deleted after use) at 1440×1000 and 390×844 touch: all 14 visible `<img>` artwork requests load (1024×1536 / 1536×1024), fonts load (Bangers + Space Grotesk 400/500/600/700), zero console errors/warnings/page errors/failed requests, no horizontal overflow; modal open (click + keyboard), Tab trap, Escape, backdrop click, inside-click non-close, focus restore, scroll lock, reduced-motion instant close; flip back → front → back; selected/disabled states; Power-up and HP-damage feedback; unrevealed locations contain only "UNREVEALED LOCATION"; stress-test descriptions fit with 0 overflow on desktop and mobile; aborted artwork requests show "Artwork unavailable" fallbacks; main-app footer link navigates to `/showcase.html`.
- Known issues / notes:
  - Git still unavailable, so changes are uncommitted files on disk.
  - The character-card reference image (`@image.png`) was not present on disk; character cards were reconstructed from the written brief. The location card was compared against `artworks/Tin_Elaka_Location_UI_and_Card_Backs/reference/location-card-ui-reference.png`.
  - Long engine location descriptions (e.g. TE-L04, 219 characters) auto-shrink further on narrow mobile cards (stress test reached ~9.7 px at 390 px viewport) but never overflow.
  - The card kit is not yet wired into the Battlefield / Deck Builder / Inspector screens.
- Next: integrate `CharacterCard`, `LocationCard`, `CardBack`, `CardDetailModal` into the gameplay screens (hand, lanes, deck builder, inspector), replacing legacy card visuals; add component-level tests; human visual playtest.

### CharacterCard readability refinement — complete
- Scope: gameplay-readability pass on `CharacterCard` only, per the follow-up brief (larger comic name, prominent Energy medallion, larger Power/HP badges, compact-size legibility, lighter bottom art shade, showcase testing at 120/160/220/280 px including long-name Raba Jhakanaka). Location cards, card backs, modal, engine, data, store and gameplay screens were not changed.
- Changes:
  - `CharacterCard.tsx` — Energy `StatBadge` moved outside the clipped `.te-char-card__body` (sibling before the selection ring) so the medallion can overlap the frame without being cut off by the artwork container; name fit now uses `useFitSingleLine` with `minFontSize: 13`, `minScale: 0.5`, `safetyScale: 0.1`, `step: 0.975` so short names stay at the base size and long names shrink smoothly.
  - `StatBadge.tsx` — exposes `data-digits` (`1` / `2`+ from the absolute integer value) alongside `data-kind`.
  - `useFitText.ts` — `useFitSingleLine` accepts either a pixel minimum (backward compatible with `LocationCard`) or `{ minFontSize, minScale, safetyScale, step }`; measures actual text width with a `Range` (accurate for centred text), restores the CSS base size before each fit and refits on font load/resize.
  - `cards.css` (CharacterCard section only) — name base `clamp(24px, 19.5cqw, 58px)` Bangers on a plate padded `5cqw` each side (~90% width), tight tracking, warm cream-gold fill with dark stroke and hard offset shadow; circular Energy medallion `max(24cqw, 32px)` positioned at `-0.6cqw` top/left so it straddles the top-left border, with indigo radial gradient, cream-gold rim + beaded inner ring + four gold studs, stacked golden lightning bolt and white bold number `max(17.6cqw, 21px)` with dark stroke and a subdued blue glow, and the same disabled dim as the card body; Power/HP badges fixed at `max(21.5cqw, 29px) × max(16.7cqw, 23px)` with icon `max(7.2cqw, 9px)` and number `max(11.5cqw, 14px)` (two-digit values switch to `max(8.4cqw, 11px)` with tighter icon/padding/gap so capsules never stretch); badge halos reduced and numeral strokes darkened/thickened for contrast; Guardian/Shadow frames tinted toward their emerald/violet accents and faction edges widened (`0.85cqw`, `0.65cqw` below 150px); bottom shade reduced to 30% height with lighter stops concentrated behind the name; corner flourishes moved just above the name plate; small-card container query softens corners/faction edge below 150px.
  - `showcaseData.ts` + `public/artworks/characters/guardian/TE-033_raba-jhakanaka.webp` — added Raba Jhakanaka (engine TE-033 values/ability, Guardian artwork copied byte-identically; SHA-256 verified).
  - `CardShowcase.tsx` — five-card full-size grid and compact grid; new Size Matrix section rendering all five cards at 120 / 160 / 220 / 280 px; new "12 / 12 stats" preset that sets Power 12, HP 12 and `maxHp >= 12` so the modal and HP stepper stay consistent; existing controls, flip, locations and modal retained.
- Measured results (Playwright, desktop 1440×1000, all 5 characters × 4 sizes, 0 console errors/warnings/page errors/failed requests, 0 horizontal overflow at 390×844):
  - 160 px cards: short names 31.2 px (51–71% card width), Raba Jhakanaka 24.2 px (87.2%); Energy medallion 38.4 px (24cqw) with 28.2 px number; Power/HP capsules 34.4 × 26.7 px with 18.4 px single-digit numbers.
  - 120 px cards: names 24 px short / 18.2 px Raba (87.2%); medallion 32 px with 21.1 px number; capsules 29 × 23 px with 14 px single-digit and 11 px double-digit numbers.
  - 220 px: names 42.9 px / 33.3 px Raba; medallion 52.8 px; capsules 47.3 × 36.7 px. 280 px: names 54.6 px / 42.4 px Raba; medallion 67.2 px; capsules 60.2 × 46.8 px.
  - Final polish (CSS only, name sizing/fitting unchanged): Energy numeral +~11%, Power/HP badge heights +15%, badge glow reduced with darker/thicker numeral strokes, medallion shifted to `-0.6cqw` top/left to straddle the border, Guardian emerald vs Shadow violet frame tints strengthened. Re-verified at 120/160 px for all five characters including 12/12 double-digit stats (identical capsule dimensions, no overflow/clipping, zero console errors).
  - Double-digit 12/12 badges keep identical capsule dimensions at every size, never clip or overflow; selected, disabled and 12/12 states verified visually at full and 120 px; flipped front-face medallion overlaps the top-left border by 0.6cqw without being clipped by the artwork container; all 36 images load.
- Verification (final): `npm run typecheck` pass; `npm run lint` pass; `npm test` 8 files / 156 tests pass; `npm run build` pass; `npm run test:e2e` 6/6 pass. Temporary QA scripts and screenshots removed.
- Notes: the follow-up character reference image was again not present on disk, so hierarchy was reconstructed from the written brief without copying any proprietary UI.

---

## 5. Deferred features (explicitly out of scope this stage)

Multiplayer servers, matchmaking, ranked, auth, database, card packs,
currency, payments, battle passes, collection progression, Resonance, final
art, cinematic animation, advanced sound, monetization.
