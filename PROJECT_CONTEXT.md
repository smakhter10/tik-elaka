# Tin Elaka — Project Context

Normal practice uses frozen Combat V3.1. Start from the [V3.1 rulebook](docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md), [approved character sheet](docs/TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md) and [release readiness audit](docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md). See [PROGRESS.md](PROGRESS.md) for the current checkpoint and human playtest status.

## Application boundaries

- `src/engine` owns authoritative match state, validated commands, seeded resolution and final scoring. `src/ai` uses the side-specific view. React, playback speed and animation apply presentation only.
- `src/store/useAppStore.ts` orchestrates local practice. The deck library owns `tin-elaka.deck-library.v1` and imports earlier custom decks from `tin-elaka.decks.v1`. Preferences are browser-local. Active matches and unsaved drafts are session-only.
- `public/artworks` supplies stable URLs for cards, locations, battlefields, card backs and sprite sheets. Vite bundles the assets still under `artworks` and `audio` through the existing imports. Development previews use `npm run build:qa`.
- `tests` covers catalogs, engine invariants, bot decisions, UI state and browser workflows. Generated reports live under `test-results`. The original analysis and artwork masters are in the external development archive.

Multiplayer has not started. The next architectural work is the authoritative adapter, version pinning, privacy projections and reconnect/replay contracts in the release audit.
