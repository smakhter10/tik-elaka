# Tin Elaka — Project Context

Normal practice uses frozen Combat V3.1. Start from the [V3.1 rulebook](docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md), [approved character sheet](docs/TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md) and [release readiness audit](docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md). See [PROGRESS.md](PROGRESS.md) for the current checkpoint and human playtest status.

## Application boundaries

- `src/engine` owns authoritative match state, validated commands, seeded resolution and final scoring. `src/ai` uses the side-specific view. React, playback speed and animation apply presentation only.
- `src/store/useAppStore.ts` orchestrates local practice. The deck library owns `tin-elaka.deck-library.v1` and imports earlier custom decks from `tin-elaka.decks.v1`. Preferences are browser-local. Active matches and unsaved drafts are session-only.
- `public/artworks` supplies stable URLs for cards, locations, battlefields, card backs and sprite sheets. Vite bundles the assets still under `artworks` and `audio` through the existing imports. Development previews use `npm run build:qa`.
- `tests` covers catalogs, engine invariants, bot decisions, UI state and browser workflows. Generated reports live under `test-results`. The original analysis and artwork masters are in the external development archive.

Phase 9 multiplayer has started with the Phase 9A foundation (protocol and configuration in `src/multiplayer`, lazy Supabase client in `src/services/supabase.ts`, SQL migrations in `supabase/migrations/`), the Phase 9B account layer (`src/store/useAuthStore.ts`, `src/services/account*.ts`, `src/services/cloudDecks.ts`, account/auth/onboarding screens) and Phase 9C authoritative server-side combat (`src/multiplayer/server/*`, grouped `match-api` Edge Function, `20261228000500_authoritative_combat.sql`, `npm run build:edge`). Guest play stays local and offline when Supabase env vars are missing or `VITE_ONLINE_ENABLED=false`. Phase 9B/9C still require manual Google provider setup, migration application and Edge Function deployment/live verification; Phase 9D rooms/matchmaking and client match wiring are next. See [docs/multiplayer-architecture.md](docs/multiplayer-architecture.md) and [docs/phase-9b-accounts.md](docs/phase-9b-accounts.md).
