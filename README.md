# Tin Elaka · Season One — The Awakening

Tin Elaka is a browser-based strategy card game inspired by Bengali mythology and culture. Choose Guardian or Shadow, build a deck of 12 distinct Echoes, and play six turns against the Normal AI across three locations. Higher surviving HP claims a location. The faction claiming more locations wins.

- **Release candidate** · v0.2.0-alpha
- **Default ruleset** · Combat V3.1 for single-player and multiplayer
- **Catalog** · 36 identities, 70 faction-specific variants and 18 locations
- **Storage** · Guest decks and preferences stay in the browser. Signed-in players can save decks to their account.

## Local development

Use Node.js 22 or 24 with npm. On Windows, use `npm.cmd` if PowerShell blocks the npm script shim.

```sh
npm ci
npm run dev
```

Vite serves the game at `http://localhost:5173`. The development server also serves `/showcase.html`, `/battlefield-preview.html` and `/vfx-preview.html`.

| Command | Purpose |
|---|---|
| `npm run typecheck` | TypeScript checks |
| `npm run lint` | ESLint |
| `npm test` | Unit, data, engine, AI, audio and store tests |
| `npm run test:e2e` | Playwright browser suite using the separate `dist-qa` preview |
| `npm run sim:v3.1 -- --stage smoke --experiments CD` | 24-match V3.1 smoke run |
| `npm run sim:v3 -- --smoke` | Legacy Combat V3.0 comparison harness |
| `npm run build` | Typecheck and build the deployable game to `dist/` |
| `npm run preview` | Serve the production build at `http://localhost:4173` |

The [multiplayer architecture](docs/multiplayer-architecture.md) covers staging and database setup. The [account guide](docs/phase-9b-accounts.md) covers Google sign-in and cloud decks. Copy `.env.example` to `.env.local` and add a Supabase URL and publishable key for online play. Single-player works with the variables unset.

See the [alpha release notes](docs/release-v0.2.0-alpha.md) for the staging results, deployment plan and production approval gate.

Install the Playwright Chromium browser once with `npx playwright install chromium`. The QA build includes the development preview pages. The production build publishes the game, its runtime help, and required assets.

Simulation results default to `test-results/`. The V3.1 runner accepts `--baseline-dir` pointing to the archived `docs` directory when reproducing the matched G1 comparisons. For the historical leader replay, pass the archived simulation JSON with `--baseline` to `scripts/v3BalanceFollowup.ts`.

## Deployment

Import the GitHub repository in Vercel with the repository root as the project root. The Vite configuration in [vercel.json](vercel.json) runs `npm run build` and publishes `dist/`. Choose a supported Node.js runtime, then verify the generated deployment URL by starting practice, deploying a card and opening How to Play. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

## Project documentation

- [Combat V3.1 rulebook](docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md) and [character balance sheet](docs/TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md).
- [V3.1 changelog](docs/TIN_ELAKA_COMBAT_V3_1_CHANGELOG.md), [experiment report](docs/TIN_ELAKA_COMBAT_V3_1_EXPERIMENT_REPORT.md) and [balance results](docs/TIN_ELAKA_COMBAT_V3_1_BALANCE_REPORT.md).
- [Release readiness and multiplayer audit](docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md), [human playtest guide](docs/TIN_ELAKA_V3_1_HUMAN_PLAYTEST.md) and [project progress](PROGRESS.md).
- [Multiplayer architecture (Phase 9A)](docs/multiplayer-architecture.md) and [player accounts, cloud decks and Google sign-in setup (Phase 9B)](docs/phase-9b-accounts.md).
- [VFX and UX design reference](docs/TIN_ELAKA_VFX_UX_SPEC.md). The [Combat V2 rulebook](docs/TIN_ELAKA_COMBAT_V2_RULEBOOK.md) serves the explicit `?rules=v2` legacy help route.
- [Pre-deployment cleanup and archive inventory](docs/REPOSITORY_CLEANUP.md).
