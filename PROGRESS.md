# Tin Elaka — Progress

## Current release

Combat V3.1 single-player is frozen. Shadow Shakib Sheraan is 5 Energy / 5 Attack / 5 HP with Dark Grand Entrance. Guardian Tahsaan is 3 Energy / 2 Attack / 4 HP and grants Ward 1 to the oldest other living ally when his entry healing restores zero HP. All other definitions and the G1 AI carry forward.

- G2 completed both 1,000-match sweeps with zero integrity failures. Guardian won 54.9% of decided games. Shadow finisher decks won 26 of 93 decided games, up from 20 of 95. [Balance evidence](docs/TIN_ELAKA_COMBAT_V3_1_BALANCE_REPORT.md)
- G3 passed 512 Vitest tests, 24 Chrome checks, TypeScript, ESLint, production build and a 24-match smoke. The separate `single-player-v3.1-freeze` checkpoint records the end of gameplay work. [Release readiness](docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md)
- Pre-deployment cleanup archived historical files and byte-identical artwork copies, kept runtime art and isolated the QA preview build. [Cleanup record](docs/REPOSITORY_CLEANUP.md)
- The 12-match human playtest remains pending. Phase 9 multiplayer has begun: Phase 9A (multiplayer architecture, protocol contracts, Supabase schema and security migrations), Phase 9B (Google OAuth accounts, player profiles, cloud deck sync, idempotent local deck import and verified multiplayer record UI) and Phase 9C (authoritative server-side combat: shared engine wrapper, grouped `match-api` Edge Function, seven match operations, service-role-only transactional RPC migration, privacy projections, versioned events, completion/concession) are implemented in code. See [Multiplayer architecture](docs/multiplayer-architecture.md) and [Phase 9B accounts setup](docs/phase-9b-accounts.md). Google OAuth and the Phase 9B/9C migrations and `match-api` deployment still require manual Supabase configuration and live verification; no rooms, matchmaking, lobby UI, timers or ranked features are implemented yet. [Human playtest guide](docs/TIN_ELAKA_V3_1_HUMAN_PLAYTEST.md)

The external development archive contains the full previous progress log and earlier phase reports.

### Phase 9C follow-up

- Updated the Realtime Broadcast receive policy for the Supabase-managed schema and restricted match creation to the trusted service-role path. Player operations still check the user's match seat.
- Changes to either bundled rulebook now trigger a Vercel build. Phase 9D and deployment remain pending.
