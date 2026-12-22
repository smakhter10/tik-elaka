# Tin Elaka: Season One — The Awakening

A browser-first, single-player, deterministic strategy card-battle prototype.
You choose a faction, build a 12-card deck from all 36 Echoes, and fight a
six-turn practice match against a local heuristic bot across three lanes and
18 progressively revealed Locations.

The game rules live in [`docs/GAMEPLAY_RULEBOOK.md`](docs/GAMEPLAY_RULEBOOK.md)
and the technical boundaries in
[`docs/TECHNICAL_ARCHITECTURE.md`](docs/TECHNICAL_ARCHITECTURE.md). Both are
authoritative and unchanged.

## Quick start

Requirements: **Node.js 20+** (developed and verified on Node v24.19.0 with
npm 11.17.0) and a Chromium browser for the optional end-to-end tests.

```bash
npm install
npm run dev        # start the Vite dev server (http://localhost:5173)
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build (http://localhost:4173)
```

Card UI preview: with the dev server (or preview server) running, open
**`http://localhost:5173/showcase.html`** (preview: `http://localhost:4173/showcase.html`).
It is also linked from the footer of the main app as **Card UI Showcase**.

On Windows PowerShell, if script execution is disabled for `npm.ps1`/`npx.ps1`,
run commands through `cmd /c "npm run dev"` (or use `npm.cmd`) instead.

### All scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | `tsc --noEmit` then `vite build` to `dist/` |
| `npm run preview` | Serve the built `dist/` locally |
| `npm run typecheck` | Strict TypeScript check, no emit |
| `npm run lint` | ESLint over the repository |
| `npm test` | Vitest unit/data/engine/AI/UI-store suite (headless, deterministic) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Playwright end-to-end browser suite (builds and previews on port 4173) |
| `npm run sim` | Deterministic batch simulation; writes `docs/simulation-results.json` |

Before the first `npm run test:e2e`, install the browser once:

```bash
npx playwright install chromium
```

The e2e config starts `npm run build && npm run preview -- --port 4173 --strictPort`
automatically (and reuses an existing server on port 4173 when
`reuseExistingServer` is active). If port 4173 is already occupied by an old
preview process, stop it first.

Simulation options: `npm run sim -- --matches=2000 --seed=12345 --out=none --json`
(see the header of `scripts/simulate.ts`).

## How to play (practice mode)

1. **Home** — pick **Guardian** or **Shadow**; optionally enable the
   25-second planning timer or "Bot mirrors my deck"; start a match with the
   starter deck or open the Deck Builder.
2. **Deck Builder** — choose exactly **12 distinct Echoes** from all 36
   (all unlocked). Inspect any card's cost, Power, HP and ability. Only a
   valid 12-card deck is saved; the starter deck can be restored at any time.
3. **Practice Battlefield** — each turn you have Energy equal to the turn
   number (1–6). Select a hand card, then choose a destination lane; you may
   queue several cards in order, undo, reorder, clear, **Lock Turn** or
   **Pass**. A play is legal only if you can afford it and the lane has a
   free slot (counting your own pending plays). When both sides lock, cards
   resolve one at a time, initiative side first, alternating between sides.
4. **Reveal** — one new Location is revealed at the start of turns 1, 2 and
   3. Concealed Locations hide their name and effect; once revealed, their
   effect applies for the rest of the match.
5. **Result** — after turn 6, each lane is won by the higher surviving Power
   total (remaining HP breaks ties); the side claiming more lanes wins, with
   equal claims a draw. The Results screen shows the headline, reason, final
   lanes and lets you **Rematch** or edit your deck.

Controls: mouse, touch (tap card → tap lane) and keyboard (Tab/Shift+Tab,
Enter/Space to activate, Escape to close dialogs). On narrow screens the card
and location inspector opens in a modal. With `prefers-reduced-motion: reduce`
the game skips resolution animation delays and shows an explicit
**Skip resolution** button when animation is active.

### Determinism and seeds

- The engine is pure TypeScript with a serialized seeded PRNG; no `Math.random`
  or wall-clock calls inside rules. Same seed + same commands = identical
  events, state and result.
- In the browser, open `/?seed=424242` to force a deterministic match seed
  (each rematch increments it by 1). Without `?seed`, a time-based seed is used.
- The bot only ever receives the redacted `PlayerView` for its side and uses
  the same `validatePlan`/`applyCommand` path as the human player.

### Browser-local persistence and refresh

Only two versioned `localStorage` keys are written:

- `tin-elaka.prefs.v1` — `{ version: 1, faction, timerEnabled, mirrorDeck }`
- `tin-elaka.decks.v1` — the last **valid** 12-card deck per faction (card IDs only)

Corrupted or invalid stored values fall back to safe defaults (Guardian,
starter deck, timer off). Match state is never persisted: refreshing mid-match
restarts cleanly on the Home screen. There is no account, server or network
call.

## Implemented vs deferred

### Implemented

- **Pure deterministic engine**: setup, seeded shuffle, opening hands, draws,
  Energy = turn, six turns, three lanes × four slots per side, progressive
  Location reveal, secret queues with slot reservations, shared legal-plan
  validator, alternating initiative-side-first resolution, placement and
  entry abilities, damage prevention/mitigation/healing, movement, tokens,
  Power copying, end-of-turn ordering, final scoring with HP tiebreak, win /
  loss / draw, concession, redacted `PlayerView`, side-filtered event log.
- **All 36 Echoes and all 18 Locations** from the rulebook appendices as
  validated JSON definitions (`src/data/characters.json`,
  `src/data/locations.json`, `src/data/starterDecks.json`), plus the approved
  12-card starter deck.
- **Bots**: a random legal-plan bot (used in tests/simulation) and the Normal
  heuristic practice bot. Neither reads hidden information.
- **UI screens**: Home, Deck Builder, Practice Battlefield, How to Play, Match
  Results. Includes hand cards with readable stats and inspector, three lane
  columns with concealed/revealed Locations, slot previews and ghost chips,
  ordered plan queue with reorder/remove/clear, Lock Turn, Pass, optional
  25-second planning timer (paused during resolution; commits the latest
  valid queue or passes on timeout), effect log, skip-resolution and
  reduced-motion support, concede dialog, rematch, desktop and mobile
  layouts, Guardian/Shadow labels and colours.
- **Persistence** with validation and defaults as described above.
- **Tests**: Vitest suites for data definitions, core engine, all characters,
  all locations, rules/invariants/replay determinism, bots, UI preferences and
  the Zustand store; Playwright end-to-end suite covering desktop, mobile
  (390 × 844 touch), keyboard-only, optional timer/resolution playback,
  reduced motion, persistence fallbacks and refresh safety.
- **Simulation**: `scripts/simulate.ts` runs 3 × 1,000 deterministic matches
  with telemetry; results and analysis are in
  [`docs/BALANCE_REPORT.md`](docs/BALANCE_REPORT.md) and
  `docs/simulation-results.json`.
- **Reusable card UI system & Card Showcase** (`src/components/cards/`,
  standalone page `/showcase.html`):
  - `CharacterCard` — 2:3 full-bleed art, circular indigo/gold Energy
    medallion, stacked amber Power / crimson HP badges with double-digit
    handling, large cream-gold Bangers name with dark outline + hard offset
    shadow that auto-shrinks only for long names, lighter shade behind the
    name, Guardian/Shadow faction frames and ornaments, selected/disabled
    states, brief damage (red) and Power-up (gold) feedback, artwork fallback.
  - `LocationCard` — 3:2 artwork + dark teal ability panel, revealed and
    unrevealed states, auto-fitting descriptions, no stat indicators.
  - `CardBack` — Guardian/Shadow card backs with optional 3D flip.
  - `CardDetailModal` — accessible expanded view with full ability text.
  - `CardShowcase` — dark preview page with demo controls outside the cards
    (Power/HP, 12/12 preset, select, disable, flip, location reveal, long-text
    stress), five test characters including long-name Raba Jhakanaka, and a
    120 / 160 / 220 / 280 px size matrix.
  - Uses the original WebP artwork copied unchanged into `public/artworks/`,
    locally bundled Fontsource fonts (Bangers, Space Grotesk) and Lucide icons.
  - The card system is a standalone preview so far; the existing gameplay
    screens have not been rewired to it yet.

### Explicitly deferred (not in this prototype)

Multiplayer, matchmaking, ranked mode, accounts/auth, database/server,
card packs, currency, payments, collection progression, Resonance, final
artwork, cinematic animation, audio, monetization, resumable sessions, and
true anti-cheat (local play cannot prevent memory inspection).

## Project structure

```text
src/
  engine/      pure TypeScript rules engine (types, rng, helpers, combat,
               movement, effects, locations, scoring, gameState, validator,
               gameEngine) — no React/DOM/clocks
  data/        36 Echoes, 18 Locations, starter deck JSON + lookups + validator
  ai/          random legal bot, Normal heuristic bot, simulation helpers
  services/    versioned localStorage preferences/decks with sanitization
  store/       Zustand app/match controller (only place raw MatchState lives)
  utils/       derived human-readable effect/location/faction descriptions
  hooks/       useMediaQuery
  components/  Header, Modal, EventLog, UnitChip, LaneColumn, Inspector
  components/cards/  CharacterCard, LocationCard, CardBack, StatBadge,
               CardDetailModal, CardShowcase, ornaments, useFitText,
               showcaseData, types, cards.css
  screens/     Home, DeckBuilder, Battle, HowToPlay, Results
  App.tsx, main.tsx, showcase-main.tsx, fonts.ts, index.css
public/
  artworks/    byte-identical copies of the original WebP card/location art
showcase.html  standalone Vite entry for the Card Showcase page
scripts/
  simulate.ts  deterministic batch simulation + telemetry report
tests/
  data/        definition integrity
  engine/      core, characters, locations, rules/invariants
  ai/          bot legality, privacy, determinism, strength
  ui/          preferences + store unit tests (jsdom)
  e2e/         Playwright browser flows
docs/
  TECHNICAL_ARCHITECTURE.md, GAMEPLAY_RULEBOOK.md (authoritative specs)
  IMPLEMENTATION_STATUS.md (roadmap, decisions, phase log)
  BALANCE_REPORT.md, simulation-results.json
```

## Verification snapshot

Verified with Node v24.19.0 / npm 11.17.0 on Windows:

- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm test` — 8 files, 156 tests passing (6 data/engine/AI files: 136;
  preferences: 7; store: 13)
- `npm run test:e2e` — 6 Playwright tests passing (desktop full match, How to
  Play, timer + resolution playback, keyboard-only flow, mobile touch flow,
  persistence/refresh safety); no console or page errors
- `npm run build` — pass (`dist/` static bundle including `showcase.html`
  and locally bundled woff2/woff font assets)
- `npm run sim` — 3,000 matches (3 suites × 1,000), 0 errors, 0 replay
  mismatches, every match lasts 6 turns
- Card Showcase browser QA at 1440×1000 and 390×844 touch: all artwork and
  fonts load, no console/page errors, no horizontal overflow, detail modal
  (focus trap, Escape/backdrop close, focus restore, scroll lock), flip,
  unrevealed locations, long-text stress test, missing-art fallback and
  reduced-motion behaviour verified; CharacterCard refinement re-checked all
  five characters at 120 / 160 / 220 / 280 px with double-digit 12/12 stats,
  selected and disabled states (names auto-fit, medallion/badges never clip)
  (temporary scripts removed afterwards)

Exact per-phase details, decisions (D1–D14), test lists and known issues are
tracked in [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md).

## Key dependency versions

React 18.3.1 · Vite 5.4.21 · TypeScript 5.9.3 · Tailwind CSS 3.4.19 ·
Zustand 5.1.0 · Lucide React 1.94.0 · Fontsource Bangers 5.3.1 ·
Fontsource Space Grotesk 5.3.1 · Vitest 2.1.9 · Playwright 1.66.1 ·
tsx 4.23.16 · ESLint 9.39.5
