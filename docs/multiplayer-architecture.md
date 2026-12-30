# Tin Elaka — Multiplayer architecture (Phase 9A foundation, 9B accounts, 9C authoritative combat, 9D private battles, 9E casual matchmaking)

Online foundation for *The Shadow War*: Supabase (Auth, Postgres, Realtime) + Vercel, with the
existing React/TypeScript client and deterministic Combat V3.1 engine. Zero added hosting cost.
Single-player is unchanged and works with no Supabase configuration.

## Architecture summary

```
React presentation (client)
  ├─ card selection / drag-and-drop / local plan draft
  ├─ cinematic playback, audio, result presentation
  └─ private room and battle transport ──┐
                                      ▼
src/multiplayer  (protocol contracts + pure helpers; browser-safe exports)
  ├─ protocol.ts     lifecycle, payloads, sync messages, error codes, 9C API contracts
  ├─ config.ts       VITE_ env parsing, key classification (rejects secret keys)
  ├─ helpers.ts      versions, revisions, command ids, deadlines, topic, resync decision
  ├─ projection.ts   player-visible state + event visibility
  └─ submission.ts   deck snapshot + pure turn-lock gate over engine validatePlan
                                      │
                     Supabase (server-authoritative)
  ├─ Auth (Google OAuth in 9B) ├─ Postgres + RLS ├─ Realtime private broadcast
  └─ Edge Function `match-api` (single grouped function)
       ├─ JWT authentication via store.authenticate(accessToken)
       ├─ src/multiplayer/server/operations.ts   handleMatchApiRequest (all 7 operations)
       ├─ src/multiplayer/server/rooms.ts        authenticated private-room entry point
       ├─ src/multiplayer/server/combat.ts       shared-engine init/resolve/concede wrapper
       ├─ src/multiplayer/server/supabaseStore.ts service-role RPC adapter + broadcast
       └─ bundled to supabase/functions/_shared/serverCore.js by `npm run build:edge`
                                      │
src/engine + src/data (shared by browser and Edge)
  └─ Combat V3.1 rules, createMatch, applyCommand, resolveNext, getPlayerView, JSON definitions
```

- **Client controls:** input, rendering, animations/SFX, drafts, connection and waiting status.
- **Server controls:** deck validation (via `validateV3Deck`), seeded shuffle/draw, Energy and plan
  legality (via `validatePlan`), both-lock detection, turn resolution (`applyCommand`/`resolveNext`),
  abilities, scoring, outcomes, revisions and deadlines. The rules are never reimplemented.
- **Engine boundary:** `src/multiplayer` imports engine types/validators and `getPlayerView`; the
  engine does not import Supabase, React or protocol code. `src/multiplayer/server/*` is pure
  TypeScript over the same engine modules and is the only code bundled into the Edge Function. The
  browser-safe `src/multiplayer/index.ts` does **not** export `src/multiplayer/server/*`.
- **Server bundle hygiene:** `scripts/buildEdgeCore.mjs` bundles `src/multiplayer/server/edgeEntry.ts`
  with esbuild (ESM, ES2022, platform neutral, `import.meta.env` defined as `undefined`) and fails
  the build if browser-only tokens (`import.meta.env`, `import.meta.glob`, `localStorage`,
  `document.`, `window.`) appear in the output.
- **Deck/art data:** card and location definitions stay in the Vercel bundle. The database stores
  card identity IDs (`TE-###`) and state/event JSON only. The Edge bundle includes the existing
  compact gameplay JSON because the shared engine needs it; no duplicate character/art tables or
  artwork assets are stored server-side in Postgres.

## Database schema

Migrations in `supabase/migrations/`:

| File | Purpose |
|---|---|
| `20261228000100_multiplayer_schema.sql` | Tables, constraints, indexes, triggers, `player_stats` view, maintenance function |
| `20261228000200_multiplayer_security.sql` | RLS, policies, column/table/function grants, helper functions |
| `20261228000300_multiplayer_realtime.sql` | `realtime.messages` RLS policy for private match channels |
| `20261228000400_player_accounts.sql` | Phase 9B: onboarding/avatar constraints, profile + cloud deck RPCs, revision checks, import idempotency, own-stats RPC |
| `20261228000500_authoritative_combat.sql` | Phase 9C: server-only lease/result/concession columns, reduced `matches` client column grant, `match_presentation_acks`, eight service-role-only authoritative RPCs |
| `20261230110553_private_rooms.sql` | Phase 9D: private room seats, rate limits, Realtime authorization and atomic start |
| `20261230124836_casual_matchmaking_deadlines.sql` | Phase 9E: transactional queue, timed phases, inactivity and authorized Realtime |

Phase 9B (Google sign-in, profiles, cloud deck sync, local deck import and stats UI) is documented
in [phase-9b-accounts.md](phase-9b-accounts.md), including OAuth redirect URLs and manual Google
provider setup.

| Table | Key columns | Notes |
|---|---|---|
| `profiles` | `user_id` PK → `auth.users` (cascade), `username`, `display_name`, `avatar_asset_id`, `preferred_faction`, timestamps | Case-insensitive unique username; auto-created by trigger for new Auth users; no email column |
| `player_decks` | `id` PK, `owner_id` → `auth.users` (cascade), `name`, `faction`, `card_ids text[]`, timestamps | 12 unique 12-ID array check (`TE-###` shape); per-owner unique name |
| `matches` | `id` PK, `rules_version`, `content_version`, `match_type`, `status`, `current_turn`, `state_revision`, `planning_deadline`, `presentation_deadline`, `winner_side`, `winner_player_id`, `result_reason`, timestamps; Phase 9C adds `result`, `resolution_owner`, `resolution_lease_expires_at`, `last_resolved_turn`, `last_resolution_from_seq`, `last_resolution_to_seq`, `concession_command_id`, `conceded_by_side` | Status CHECK for the six lifecycle states; completion invariants; `(status, last_activity_at)` index. Lease/owner/concession columns are server-only (excluded from client column `SELECT`) |
| `match_players` | `(match_id, player_id)` PK, `faction`, `deck_snapshot jsonb`, `participation_status`, `acknowledged_revision`, timestamps | Unique `(match_id, faction)` seat; deck snapshot must be 12 card IDs for the seat faction |
| `match_private_state` | `match_id` PK → `matches` (cascade), `state jsonb`, generated `rng_state`, `updated_at` | Full authoritative `MatchState` including hidden deck order, hands, queues, concealed locations, seed, RNG position. No client policies/grants |
| `match_turn_submissions` | `(match_id, player_id, turn_number)` PK, `submitted_actions`, `locked`, `command_id` UNIQUE, `submitted_at`, `locked_at` | FK to `match_players` (cascade); 1–6 turn check; idempotent locks via `command_id`; rows are insert-only (locked plans immutable) |
| `match_events` | `(match_id, sequence)` PK, `turn_number`, `visibility`, `state_revision`, `event_type`, `payload`, `created_at` | `visibility` ∈ `PUBLIC` / `GUARDIAN` / `SHADOW`; monotonically increasing global per-match sequence assigned by the server; retention index |
| `match_presentation_acks` | `(match_id, player_id, revision)` PK, `command_id` UNIQUE, `acked_at` | Phase 9C server-only table (RLS enabled, no client grants). Tracks both-seat presentation acknowledgement per revision |
| `private_rooms` | Six-character code, private room and topic UUIDs, host/guest seats, revision, readiness and expiry | Two seats. Invitation expiry and atomic match start. |
| `matchmaking_queue` | `player_id` PK, `preferred_faction`, `deck_id`, `queued_at`, `expires_at` | Deck FK requires an owner-matching faction deck. Private tickets and lease expiry in Phase 9E |
| `online_settings` | singleton `id = 1`, `online_enabled`, feature flags, limits, timers, retention | Kill switches and configurable concurrency/retention; public read, server-only write |

**Statistics** are derived by the `player_stats` view from verified `COMPLETED` matches
(`wins`, `losses`, `draws`, `completed_matches`, `abandoned_matches`) — there are no client-writable
counters on `profiles`.

**Maintenance** — `run_multiplayer_maintenance(p_now)` (service_role only) expires stale rooms,
deletes old room rows and expired queue entries, abandons idle matches, and prunes detailed
`match_events` older than `event_retention_days` while `matches` history remains.

## Security model

- RLS enabled on every application table; `REVOKE ALL` from `anon`/`authenticated` before explicit grants. Default is deny.
- **profiles:** public `SELECT` (no email column exists). Direct client writes are revoked in Phase 9B; the owner updates only whitelisted fields through the security-definer RPCs `ensure_profile()` / `update_my_profile(...)`, which derive ownership from `auth.uid()`.
- **player_decks:** owner-only `SELECT`. Direct writes are revoked in Phase 9B; all create/update/delete operations go through revision-checked RPCs (`create_player_deck`, `save_player_deck`, `delete_player_deck`) with `source_local_id` idempotency. Other users can never read a deck.
- **matches / match_players:** participants may `SELECT` their match rows via RLS; Phase 9C revokes the table-level `SELECT` on `matches` and re-grants an explicit public column list (including `result`, excluding `resolution_owner`, `resolution_lease_expires_at`, `concession_command_id`, `conceded_by_side`). `match_players.deck_snapshot` is excluded from client column grants. No client write grants or policies.
- **match_private_state:** no client policies or grants — server (service role) only.
- **match_presentation_acks:** RLS enabled, no policies and no grants to `anon`/`authenticated`; `service_role` only.
- **match_turn_submissions:** a player reads only their own row (`player_id = auth.uid()`); never the opponent's actions. The Phase 9C Edge Function reads both sides only through the service-role snapshot RPC.
- **match_events:** participants read `PUBLIC` events plus events whose visibility equals their seat faction (`match_faction(match_id)`). The Phase 9C `match-events` operation re-applies the same visibility filter in SQL (`fetch_authorized_match_events`) and in TypeScript (`visibleEventsForSide`).
- **private_rooms:** service-role-only table and RPCs. The Edge handler verifies the JWT, and Postgres checks membership and host privileges. Room projection hides the opponent's deck ID and card list.
- **matchmaking_queue:** service-role-only access. The Edge handler resolves the caller from their JWT. Queue notifications go to the current account topic.
- **online_settings:** public `SELECT`; no client writes. Phase 9C reads the row on every operation and fails closed with `ONLINE_DISABLED` when `online_enabled = false`.
- **player_stats:** broad client `SELECT` granted in Phase 9A is revoked in Phase 9B. Signed-in players read only their own aggregate row through `get_my_player_stats()`; the view is read-only and kept for `service_role`.
- Helper functions (`is_match_participant`, `match_faction`, `match_topic_id` and the Phase 9B account/deck/stats RPCs) are `SECURITY DEFINER` with `set search_path = ''`; `EXECUTE` is revoked from `public`/`anon` and granted to `authenticated`/`service_role` as needed. `handle_new_user` and `run_multiplayer_maintenance` are not executable by clients.
- **Phase 9C authoritative RPCs** (`get_match_server_snapshot`, `fetch_authorized_match_events`, `create_authoritative_match`, `lock_online_turn_submission`, `claim_match_resolution`, `commit_match_resolution`, `ack_match_presentation`, `complete_match_concession`) are `SECURITY DEFINER` with `set search_path = ''`; `EXECUTE` is revoked from `public`, `anon` and `authenticated` and granted only to `service_role`. Clients cannot call them directly or bypass Edge Function authentication/membership checks.
- **Realtime:** `realtime.messages` RLS allows authenticated `SELECT` (receive) of `broadcast` messages only on `match:<uuid>` topics where `is_match_participant(topic match id)` is true, and on `room:<topic uuid>` for current members of an open room. Clients have no insert policy; Edge Functions publish with `service_role`. Shared-channel payloads carry no private state.

## Multiplayer synchronization strategy

**Lifecycle:** `WAITING_FOR_PLAYERS → PLANNING → RESOLVING → PRESENTATION → (PLANNING | COMPLETED)`, plus `ABANDONED` from any active state. Every finished match passes through `PRESENTATION` so the client plays its own Combat V3.1 animations. Transitions are validated by `canTransitionMatchStatus` / `assertMatchTransition`.

**Turn flow (implemented in Phase 9C):**

1. Turn start (or next planning window): `matches.status = PLANNING` with `state_revision`, `current_turn`, `planning_deadline`; the authoritative `MatchState` is already in `match_private_state`; buses publish `MATCH_STARTED` / `PRESENTATION_READY`.
2. `submit-turn` (authenticated): derives side from the caller's verified JWT + `match_players` seat (never from the request body), runs `evaluateTurnLock` (shape → duplicate/conflict → lifecycle/revision/deadline → `validatePlan` over the authoritative state), then calls `lock_online_turn_submission` which serializes on the `matches` row, inserts a locked submission row, and returns `bothLocked`.
   - Duplicate request protection: unique `command_id` + idempotent retry returning `DUPLICATE` for identical `(turn, actions, commandId)`; mismatched reuse returns `COMMAND_ID_CONFLICT`; a new command id for an already locked turn returns `SUBMISSION_LOCKED`; rows are never updated.
   - Stale submissions: `expectedRevision` must equal `matches.state_revision` (`REVISION_CONFLICT`), and the active turn must match (`TURN_MISMATCH`). Expired planning deadlines return `DEADLINE_EXPIRED` (Phase 9E will auto-pass; no timers are implemented yet).
   - Simultaneous submissions are serialized per match by `SELECT … FOR UPDATE` on the `matches` row; exactly one of the two calls observes `bothLocked = true`.
3. Both locked: the second locker (or any participant calling `resolve-turn`, or a duplicate retry recovering a lost response) claims resolution via `claim_match_resolution` (compare-and-swap `PLANNING → RESOLVING` with a 30 s owner lease; an interrupted `RESOLVING` match can be taken over only after the lease expires). The engine wrapper applies both frozen plans (`QUEUE_PLAY` in `GUARDIAN` then `SHADOW` order, `LOCK_PLAN` for each side, then `resolveNext` until `PLAN`/`FINISHED`). `commit_match_resolution` re-checks owner + revision, rewrites `match_private_state.state`, appends visibility-tagged events with server-assigned sequence numbers, increments `state_revision` once, stores the pending `result` on turn 6, and sets `PRESENTATION` with `presentation_deadline`. A lost lease/claim commits nothing.
4. Clients fetch `match-sync` (authorized projection + events after cursor), play the engine events with existing playback, and call `presentation-ack` when done (or at the presentation deadline in Phase 9E). Both acks — tracked in `match_presentation_acks` per revision — advance the match to the next `PLANNING` revision (deadline recomputed) or, when the stored `result` exists, transition `PRESENTATION → COMPLETED` (winner/draw, reason, `completed_at`, `participation_status = COMPLETED`).
5. **Deadlines:** server-owned (`planning_seconds`, `presentation_seconds` from `online_settings`); Phase 9C enforces the planning deadline on submission and records the presentation deadline, but scheduled timeout handling/auto-pass/auto-ack is explicitly deferred to Phase 9E. Clients only render countdowns using `serverTime` offsets.
6. **Concession:** any seated player may `concede` in `PLANNING` or `PRESENTATION` at the current revision. The engine `CONCEDE` command produces the result; `complete_match_concession` atomically stores the final state, the `MATCH_FINISHED` event, `COMPLETED` status, the winner/draw, `result_reason = CONCESSION`, `completed_at` and the concession command receipt. Retrying the same command id returns the same result with no new events; any other concession after completion returns `MATCH_ALREADY_FINISHED`.

**Resync / reconnection:** client keeps `ReconnectionState` (match id, known revision, last event sequence, pending command id) in sessionStorage; on refresh or missed broadcast it opens the private channel, calls `match-sync`, and `decideResync` chooses `UP_TO_DATE`, `FETCH_EVENTS` (events only), or `FULL_SNAPSHOT` (authorized state fetch or pruned events). In-flight lock requests reuse the same `commandId`.

**Version compatibility:** matches pin `rules_version = 3.1` and `content_version = 1.0.0`; `checkOnlineVersion` rejects mismatches before a client joins or resumes. Every Phase 9C operation re-checks the pinned versions against `SUPPORTED_ONLINE_RULES_VERSION` / `SUPPORTED_ONLINE_CONTENT_VERSION` and returns `VERSION_MISMATCH`.

**Realtime:** one private channel `match:<matchId>` subscribed only while viewing that match; server broadcasts compact `ServerSyncMessage` signals (`MATCH_STARTED`, `TURN_LOCKED`, `TURN_RESOLVED`, `PRESENTATION_READY`, `MATCH_COMPLETED`, `MATCH_ABANDONED`, `SYNC_REQUIRED`) containing status, revision, turn, event range and deadlines only. Broadcasts are best-effort hints sent through the Realtime Broadcast REST API with the service-role key (`payload.private = true`); a publish failure never fails or rolls back the authoritative DB operation. No per-frame or per-second messages, no polling. Private events and hands are fetched through authorized operations. Unsubscribe on leaving the match.

**Presentation boundary:** the engine event log is replayed locally by each client's existing playback layer; resolution and animation are separate. Each client sees only its own projection (`getPlayerView`) and visibility-filtered events. Left-to-right lane presentation is preserved because events are stored and delivered in the engine's original order (global per-match `sequence`), never re-sorted by the transport. No animation frames, particles, audio or timers are stored or streamed.

## Phase 9C — Authoritative server-side combat

### Shared engine boundary

- `src/multiplayer/server/combat.ts` is a thin pure-TS wrapper over the existing engine:
  - `initializeAuthoritativeMatch`: `createMatch({ rules: "V3", guardianDeck, shadowDeck }, seed)` then `applyCommand(START_MATCH)`. Seed is always server-generated (`crypto.getRandomValues`, uint32); client `seed`/`deckOrder` fields are ignored.
  - `resolveAuthoritativeTurn`: `QUEUE_PLAY` for each side's locked plan in fixed `SIDES` order, `LOCK_PLAN` for each side, then `resolveNext` until `phase !== "RESOLVE"`. This is identical to an offline replay with the same seed/plans (covered by parity tests).
  - `concedeAuthoritativeMatch`: `applyCommand(CONCEDE, side)`.
  - `toStoredEventDrafts` / `draftsToOnlineEvents`: compact event persistence and sequenced transport rows.
- No rules, stats, characters, locations, single-player code, balance, VFX or audio were changed. The same modules are bundled by esbuild for the Edge runtime and imported directly by Node tests.
- `src/multiplayer/server/store.ts` defines the `MatchStore` port; two adapters exist:
  - `InMemoryMatchStore` (tests/local harness): transactional mirror of the SQL semantics (row serialization, command-id dedup, lease-guarded claim/recovery, visibility-filtered reads).
  - `createSupabaseMatchStore` (Edge runtime): calls the service-role-only RPCs, maps responses/timestamps, and publishes Realtime signals. All mapping is unit-tested with a mocked client; live SQL is not yet verified (see blockers below).

### Edge Function and packaging

- Single grouped function: `supabase/functions/match-api/index.ts`.
- Request envelope: `POST /functions/v1/match-api` with JSON `{ "operation": "<op>", "request": { ... } }` and header `Authorization: Bearer <Supabase access token>`. `OPTIONS` returns CORS 204. Unknown operations/invalid bodies return safe `{ ok: false, error, message }` errors; internal exceptions never echo SQL/state/tokens.
- The function reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the Edge runtime and passes the configured match-creation credential to the shared handler. The handler checks that credential for creation and uses `auth.getUser(accessToken)` for player operations.
- Source bundle: `npm run build:edge` → `supabase/functions/_shared/serverCore.js` (esbuild; must be rebuilt after any change to `src/multiplayer/server/*`, `src/multiplayer/{protocol,helpers,projection,submission}.ts`, `src/engine/*` or `src/data/*`). The Edge function is TypeScript/Deno outside the Vite tsconfig; the shared core itself is fully typechecked and linted.

### Operation contracts

Player operations require a valid user JWT and a seat in the match. `create-match` accepts the Edge Function's configured service-role bearer and rejects player JWTs. The trusted caller must establish that both players agreed to the pairing before requesting creation. All operations check `online_enabled` and version compatibility. Request and response types are in `src/multiplayer/protocol.ts`.

| Operation | Request fields | Authorization / validation | Store RPCs | Success response |
|---|---|---|---|---|
| `create-match` | `matchId?` (UUID), `guardian{playerId,deckId}`, `shadow{playerId,deckId}`, `matchType?` (`PRIVATE`/`MATCHMAKING`), optional `rulesVersion`/`contentVersion` | Trusted service-role bearer only. Checks distinct players, profiles, faction, deck ownership and deck legality, plus version compatibility. The server supplies seed and deck order. Reusing the match ID with the same seats, decks and match type returns `duplicate: true`. Other pairings or match types return `COMMAND_ID_CONFLICT`. | `create_authoritative_match` | `{ ok, matchId, duplicate, state: PlayerVisibleMatchState }` with the Guardian projection returned to the trusted caller |
| `match-sync` | `matchId`, `afterSequence?` | Caller must be seated. Returns the caller's projection plus event metadata; never the raw snapshot. | `get_match_server_snapshot` (+ event cursor metadata) | `{ ok, state, events?: OnlineGameplayEvent[], sync: { latestSequence, earliestAvailableSequence, ... } }` (see `MatchSyncResponse`) |
| `match-events` | `matchId`, `afterSequence?`, `limit?` (1–500) | Caller must be seated; SQL filters `PUBLIC` + caller faction and clamps events to `latestEventSequence`; TypeScript re-filters with `visibleEventsForSide`. | `fetch_authorized_match_events` | `{ ok, events, latestSequence, earliestAvailableSequence, hasMore }` |
| `submit-turn` | `matchId`, `turnNumber` (1–6), `expectedRevision`, `commandId` (UUID), `actions[{cardInstanceId,lane}]` | Caller side comes from JWT+seat; ignores spoofed `playerId`/`side`/`energy`. Shape validation (UUIDs, lane 0–2, ≤4 actions); `evaluateTurnLock` (duplicate/conflict, `PLANNING`, `currentTurn`, `expectedRevision`, deadline, `validatePlan` over authoritative state: hand ownership, energy, lane capacity, targeting/deployment restrictions, no duplicate deployments). Invalid plans mutate nothing (`ILLEGAL_PLAN` + `validationErrors`). Normalized actions only are stored. Idempotent retry with same command id + actions returns `duplicate: true`; if the retry reveals both plans already locked it may finish the CAS resolution (crash recovery). | `lock_online_turn_submission`, then `claim_match_resolution` → `commit_match_resolution` if `bothLocked` | `{ ok, status: "LOCKED", duplicate, resolved, stateRevision, turnNumber, submission }` |
| `resolve-turn` | `matchId`, `turnNumber`, `expectedRevision?` | Caller must be seated. Stale-but-already-resolved revisions return an idempotent `resolved: false` snapshot of the presentation/completed state; true stale revisions return `REVISION_CONFLICT`. Safe for any participant to call; does nothing until both plans are locked (`resolved: false`, `status: "PLANNING"`), reports `BUSY`/`RESOLVING` while another worker holds a live lease, and returns `{ resolved: true, resolution, state }` only to the worker whose claim + commit succeeded. | `claim_match_resolution` → `commit_match_resolution` | `{ ok, resolved, status, stateRevision, turnNumber, resolution: null | TurnResolution, state }` |
| `presentation-ack` | `matchId`, `revision`, `commandId` (UUID) | Caller must be seated. First ack for the current presentation revision returns `WAITING`; duplicate same command id is idempotent; a different command id for an already-acked revision returns `COMMAND_ID_CONFLICT`; stale revisions return `REVISION_CONFLICT`. Both seats acked ⇒ `PLANNING` (next turn, revision + 1 + new deadline, emits `PRESENTATION_READY`) or `COMPLETED` (if a final `result` is stored, emits `MATCH_COMPLETED`). | `ack_match_presentation` | `{ ok, duplicate, acknowledged: true, status, stateRevision, planningDeadline }` |
| `concede` | `matchId`, `commandId` (UUID), `expectedRevision?` | Caller must be seated; allowed in `PLANNING`/`PRESENTATION`; `REVISION_CONFLICT` while `RESOLVING` or stale; engine computes the result; same command id retry is idempotent (`duplicate: true`, no new events); any other concession after completion returns `MATCH_ALREADY_FINISHED`. | `complete_match_concession` | `{ ok, duplicate, stateRevision, result, events, state }` |

Error codes use the existing `OnlineErrorCode` union (Phase 9C adds `MATCH_ALREADY_FINISHED`). HTTP mapping: `UNAUTHENTICATED` 401, `NOT_A_PARTICIPANT` 403, `MATCH_NOT_FOUND` 404, `INVALID_REQUEST` 400, `ILLEGAL_PLAN` 422, `ONLINE_DISABLED` 503, `RATE_LIMITED` 429, `SERVER_ERROR` 500, other state conflicts 409. Error bodies never contain opponent actions, hands, deck snapshots, RNG state, seed or internal identifiers.

### Match initialization

- `create-match` checks the server credential before looking up seats or decks. It validates the supplied pairing, ownership and rules before allocating state, then generates the match ID (if omitted) and seed, builds the pinned deck snapshots, initializes the match through the shared engine and calls `create_authoritative_match`. Players retrieve their own views via `match-sync`.
- `create_authoritative_match` inserts the `matches` row with `status = PLANNING`, `current_turn = 1`, `state_revision = 1`, `planning_deadline`; inserts both `match_players` seats with private `deck_snapshot`; inserts `match_private_state` (full authoritative state including shuffled deck order, hands, unrevealed locations, seed, RNG cursor); and writes the initial engine events (1-based sequences). Any failure rolls back the whole RPC transaction. A duplicate `matchId` inserts nothing and returns `EXISTS`.
- Initial hands/decks/seed are never returned by the API; players receive only `PlayerVisibleMatchState`.

### Concurrency, exactly-once resolution and recovery

- **Serialization:** every mutating RPC locks the match row with `SELECT … FROM public.matches WHERE id = … FOR UPDATE`; PostgreSQL row locks replace in-memory locks and work across Edge Function instances.
- **Locking a submission:** `lock_online_turn_submission` checks idempotency/conflicts first, then lifecycle/turn/revision/deadline, then inserts one immutable locked row. Unique `(match_id, player_id, turn_number)` and global unique `command_id` enforce database-level invariants. No `UPDATE` path exists for submissions.
- **Simultaneous submissions:** two concurrent `submit-turn` calls serialize; one returns `bothLocked = false`, the other `true` and proceeds to claim resolution. Only the successful claimant commits.
- **Resolution ownership:** `claim_match_resolution` performs a compare-and-swap `PLANNING → RESOLVING` guarded by `state_revision` and a 30-second lease (`resolution_owner`, `resolution_lease_expires_at`). If a worker crashes after claiming but before committing, the match stays `RESOLVING` with its lease; another participant's `resolve-turn`/retry receives `BUSY` while the lease is live and takes over (`resumed = true`) once `resolution_lease_expires_at <= now`, re-running the deterministic engine on the unchanged state.
- **Exactly-once commit:** `commit_match_resolution` re-checks `status = RESOLVING`, owner equality and `state_revision`, then in one transaction rewrites `state`, appends events with `max(sequence)+1…`, bumps `state_revision` once, moves to `PRESENTATION`, records `last_resolved_turn` and the resolution event sequence range, stores `result` when the engine finished, and clears the lease. A stale owner or duplicate worker gets `LOST_CLAIM` and writes nothing. Unique `(match_id, sequence)` and the single revision bump make double resolution impossible; repeated client requests after resolution return idempotent responses (`duplicate`/`resolved: false`) without new events or broadcasts.
- **Recovery path:** if the second lock's response is lost after both rows were committed, retrying the same `submit-turn` command id returns `DUPLICATE`; if the match is still `PLANNING` with both rows locked, the handler runs the same claim/commit path (safe because only one worker can win the claim), or any participant can call `resolve-turn`. If the engine/commit crashed mid-flight, the lease-takeover path above completes it once.
- **Deterministic ordering:** plan application and event emission order are fixed (`SIDES` order: `GUARDIAN`, `SHADOW`), making stored events and resulting state identical to an offline replay with the same server seed and plans.
- **Presentation transition:** `ack_match_presentation` locks the match row, inserts a per-seat/per-revision ack (unique `(match_id, player_id, revision)` and unique `command_id`), updates `acknowledged_revision`, and only when count ≥ 2 advances `state_revision` and status. Both seats' concurrent acks serialize on the row; only one sees the second ack.
- **Concession:** `complete_match_concession` locks the match row and re-checks status/revision/command uniqueness before writing the final state/events/result and `concession_command_id`/`conceded_by_side`. Concurrent concessions: one wins; the other gets `MATCH_ALREADY_FINISHED` (or `DUPLICATE` if it replays the same command id as the winner from the same side).

### Player-visible state and privacy

- **Server-only:** full `MatchState` (opponent hand, deck order, pending queues, unrevealed location definitions, seed, RNG cursor), `match_private_state`, both seat `deck_snapshot`s, both sides' locked submissions, resolution lease owner/expiry, concession command receipt, and the raw snapshot RPC response. None of these are returned by any operation, placed in Realtime payloads, logs or error bodies, or readable by clients through grants/RLS.
- **Projection:** every response containing state is built with `buildPlayerVisibleMatchState` (wrapping `getPlayerView`):
  - viewer's own hand, energy, own locked/plan queue, own side status;
  - public board (lanes, units, HP/attack, statuses), public scores/result, active turn/phase, revealed locations only, public hand/deck counts;
  - opponent identity (`username`, `displayName`, `avatarAssetId`, faction) and opponent hand count — never opponent cards/actions;
  - `planning`: `{ turnNumber, deadline, submitted, opponentSubmitted }` — opponent lock status is visible, opponent action content is not. During `PLANNING`, the authoritative locked submissions are overlaid only as lock flags plus the **viewer's own** queue (`planningSubmissions`); opponent actions never enter the viewer's projection;
  - `presentation` window (turn, revision, event sequence range, deadline, acknowledged flag) during `PRESENTATION`;
  - `latestEventSequence`, server time, and viewer participation status. `matches.result` is exposed because the final `Result` (winner, reason, scores) is public; internal lease/concession columns are excluded from the `matches` column grant.
- **Events:** `match-events` returns only rows whose `visibility` is `PUBLIC` or the caller's seat faction, filtered in SQL by `fetch_authorized_match_events` (which derives the caller's faction from `match_players`) and re-filtered in TypeScript by `visibleEventsForSide`. Private events (`CARD_DRAWN`, `PLAN_CHANGED`, etc. tagged with `privateTo`) are visible only to their owner side. `match-sync` never embeds raw `match_events` payloads beyond the authorized event fields.
- **Event format:** each persisted row has `matchId`, stable per-match monotonically increasing `sequence` (1-based across the whole match), `turnNumber`, `visibility` (`PUBLIC`/`GUARDIAN`/`SHADOW`), `stateRevision` (the revision produced by that resolution), `event` (the existing engine `GameEvent` payload — the exact same shape the presentation layer already renders), and `createdAt`. The transport `OnlineGameplayEvent` is identical, so clients can feed the events directly into existing playback. Initial events use `stateRevision = 1`; events written by a resolution use `stateRevision = previous + 1`. No animation frames, particles, audio or timers are stored or streamed.
- **Realtime broadcasts:** public signals only (`MATCH_STARTED`, `TURN_LOCKED`, `TURN_RESOLVED`, `PRESENTATION_READY`, `MATCH_COMPLETED`) carrying status, revision, turn, event sequence range, deadlines, and (for completion) the public winner/reason. No hands, actions, commands, seeds or card lists. Broadcast is best-effort; failures are swallowed so the DB result stands.

### Match completion

- Winner/draw is computed only by the existing engine (`Result` with `winner: GUARDIAN | SHADOW | DRAW`, `reason: LANES | CONCESSION`, `concededBy`). On turn 6 the engine sets `state.result` and `phase = FINISHED`; `commit_match_resolution` stores the pending `result` while still `PRESENTATION` so clients can play the final resolution.
- When both seats acknowledge the final presentation, `ack_match_presentation` writes `status = COMPLETED`, `state_revision + 1`, `completed_at`, `winner_side`, `winner_player_id` (null for draw), `result_reason`, clears deadlines and marks both `match_players.participation_status = COMPLETED`. Concession completes immediately through `complete_match_concession` with the same persisted fields and `result_reason = CONCESSION`.
- Stats are not written directly: the existing `player_stats` view and `get_my_player_stats()` derive counters from `matches.status = COMPLETED` rows (Phase 9B). Duplicate or forged completion is prevented by row locking, revision checks, unique command ids and the `MATCH_ALREADY_FINISHED` guard, so a match contributes at most once. No ranking, rewards or progression were added.

### Free-tier behavior

- Edge work happens only on explicit client operations (no polling, workers, cron inside 9C or Redis); resolution runs only when both plans are locked and is guarded by CAS so concurrent requests do not multiply work.
- Payloads are compact: `match_private_state` is one JSON state, events carry engine payloads only, snapshots strip deck lists/art, and the Edge bundle contains only shared engine/data code (no art assets, UI or audio).
- Realtime carries only small signal messages; clients fetch state/events on demand and reconnect via `match-sync`.
- The existing `online_settings` kill switch, limits and retention/maintenance remain the cost controls.

### Verification and unverified items

- **Local/in-memory and mocked verification (passing):**
  - engine parity offline vs online (same server seed and plans produce identical state and events across initialization and turns);
  - turn validation (auth, membership, wrong turn, stale revision, non-UUID command id, expired deadline, card not in hand/opponent card, duplicate deployment, invalid lane, unaffordable card, full lane, locked immutability, command-id idempotency/conflict);
  - concurrency/recovery (simultaneous submissions resolve once, duplicate requests never re-resolve, simulated commit crash recovered after lease expiry, stale workers lose claims, simultaneous concessions produce one winner, duplicate concession idempotent);
  - privacy/projection and per-side event filtering, including no raw snapshot/deck/seed/opponent-action leakage in state, errors or broadcasts;
  - two-user full six-turn integration through `handleMatchApiRequest` + `InMemoryMatchStore`, checking real combat events (deploy/attack/damage/turn-end/match-finished), event sequence ordering, persisted final outcome, presentation acks and final completion; the full single-player suite remains green;
  - static SQL structure tests for migration 00500 (function security definer/search_path/service_role-only execute, row locks, CAS/lease fields, reduced column grant, no client grants/policies on new table) and mocked Supabase adapter mapping tests.
- **Not verified live in this workspace (no linked Supabase project, CLI, Deno, Docker or local Postgres):** applying migration 00500 against Postgres, executing the RPCs with real row locking under concurrent Edge invocations, RLS/column-grant behavior at runtime, `match-api` deployment and Deno execution, JWT verification against a real Supabase project, real Realtime Broadcast delivery, and live Google OAuth (Phase 9B carry-over). Follow the deployment checklist below and run a two-account live smoke test before treating Phase 9C as production-verified.

### Required migrations, build and deployment commands

1. `supabase link --project-ref <ref>`
2. `supabase db push` — applies `20261228000100` … `20261228000500` in order (existing linked projects only need the new `00500`). If the CLI role cannot alter `realtime.messages`, apply `20261228000300_multiplayer_realtime.sql` separately in the SQL Editor as project owner. The migration is additive and does not rewrite existing rows.
3. `npm run build:edge` — regenerates `supabase/functions/_shared/serverCore.js` from the current shared core/engine/data. Run after every change to `src/multiplayer/server/*`, shared multiplayer helpers or engine/data files.
4. `supabase functions deploy match-api` — deploys the single grouped Edge Function. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are auto-injected by the Supabase Edge runtime; no Vite secret is needed. (Optionally `supabase secrets set` for non-default overrides; never place the service-role key in `VITE_*`.)
5. Smoke test with two consenting accounts. Create the private match from a trusted server using the configured service-role bearer. Use each account's JWT for `match-sync`, `submit-turn`, `match-events` and `presentation-ack`. Verify a single resolution per turn through turn six and confirm the completed result and stats. Also check that player JWTs receive HTTP 403 for match creation, and test concession and stale revisions.

The Phase 9D room operation calls the same trusted creation routine and adds an atomic room-start RPC. The browser uses the existing match operations with its own authenticated seat.

## Environment variable setup

`.env.example` holds placeholders only; `.env` and `.env.*` are gitignored.

| Variable | Required | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | No | `https://<project-ref>.supabase.co` (http only for localhost) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | No | Publishable key `sb_publishable_…` (preferred) |
| `VITE_SUPABASE_ANON_KEY` | No | Legacy anon JWT, used only if publishable key is empty |
| `VITE_ONLINE_ENABLED` | No | Client kill switch, default `true`; `false` disables online UI |

Missing/invalid values make `resolveSupabaseConfig` return `null`; the app loads no Supabase code and
single-player keeps working. `classifySupabaseKey` rejects `sb_secret_…` and `service_role` JWTs, so a
privileged key must never be placed in a `VITE_` variable. `getSupabaseClient` lazy-imports
`@supabase/supabase-js` only when configured.

**Manual Supabase connection steps (project is not linked in this workspace):**

1. Supabase Dashboard → Project Settings → API: copy the project URL and the **publishable** (or legacy anon) key into `.env.local` locally and into Vercel → Project Settings → Environment Variables for deployment.
2. Apply the versioned migrations in filename order. Supabase manages RLS on `realtime.messages`; the match and room migrations add receive policies there. See the staging commands below.
3. Auth → Providers: enable Google OAuth and configure the callback/redirect URLs described in [phase-9b-accounts.md](phase-9b-accounts.md) (Google client ID/secret stored only in Supabase settings, never in Vite env).
4. Build and deploy the grouped combat Edge Function: `npm run build:edge` then `supabase functions deploy match-api`. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are auto-injected in the Edge runtime; never put the service-role key in Vite env or `VITE_*` variables.
5. Schedule `select public.run_multiplayer_maintenance();` (pg_cron or an external scheduler) if desired for retention/expiry cleanup.
6. Run the local tests (see below) and, once linked, smoke-test the live RPCs/Edge Function with two accounts (see Phase 9C verification above).

## Free-tier optimization strategy

- Identifiers only: decks store 12 `TE-###` IDs; abilities, art, audio, sprites remain on Vercel.
- One compact authoritative JSON state per match; `rng_state` is a trigger-synced projection, not client-writable.
- `match_events` carries typed engine event rows; compressed/trimmed payloads and pruning after `event_retention_days` (default 14) limit growth.
- Rooms expire after `room_ttl_minutes` (15); queue rows after `queue_ttl_seconds` (90) and delete on expiry; idle matches are auto-abandoned after `idle_abandon_hours` (24).
- `run_multiplayer_maintenance` performs all cleanup in one call; index usage is limited to lookups used by matchmaking/rooms/maintenance.
- `online_settings` enables a kill switch (`online_enabled`, feature flags), configurable concurrency (`max_concurrent_matches_per_player`, `max_active_matches`), timers and retention. Single-player is unaffected.
- Broadcasts are event signals only; no polling, no timer channels, no animation sync.
- `vercel.json` `ignoreCommand` skips production rebuilds for docs/tests/migration-only commits.
- No Redis, dedicated servers, paid add-ons or external AI APIs.

## Phase 9D private battles

**Lobby lifecycle.** An authenticated player with a completed profile creates or joins a room. The
server generates a six-character invitation, applies the configured TTL (15 minutes by default) and
rate-limits account-level creation and join attempts. Only the host and one guest can belong to an
open room. They receive opposing factions. While both are unready, choosing the other faction swaps
their seats and clears both deck choices. Each player may choose the faction's existing starter or
an owned cloud deck. The room moves through Waiting, Preparing and Ready. Changing a deck clears
that player's readiness. Guest departure clears guest membership and both ready flags. Host departure
closes the room. Expired rooms do not block future room membership.

**Match start.** The host's Start request reuses the Phase 9C engine initializer. The room-start RPC
checks the room revision, profiles, factions, deck revisions, both ready states and active-match
limits. It creates the match and immutable deck snapshots and marks the room In Match in one
transaction. Duplicate Start returns the same match ID. Completed rooms use a fresh invitation for
a new battle.

**Synchronization and presentation.** The client listens to one authorized private topic at a time.
Room and match broadcasts signal the client to fetch a fresh, scoped snapshot. The invitations use
room codes, while the Realtime topic uses a separate random ID that rotates after a guest leaves.
The server publishes authorized gameplay events and a redacted cinematic record per seat. Both
clients render the same battlefield components. Player perspective comes from the seat faction, so
the authenticated player's hand and Echoes appear at the bottom. Left, middle and right retain their
authoritative location IDs and order.

Each player plans locally using the existing placement checks, then submits the turn, revision and
command UUID. PostgreSQL accepts each locked plan once. The client keeps animations separate from
the newest server snapshot, gates input until its own frames finish and consumes events by sequence.
For private rooms, the first presentation acknowledgement advances the server. A slower client can
finish or skip its own rollout independently. Room matches have no planning timer. Refreshing an
online route discovers the active match and restores the account-scoped local draft, pending command
and event cursor when available. Refresh settles interrupted cinematics on the authoritative view.
Reconnect and foreground events resync. A player can manually retry
an interrupted request. Concession requires confirmation and the verified match record drives profile
stats and the result artwork.

### Staging setup and two-device check

1. Configure a separate Supabase project with Google sign-in. Register the staging front end and
   its exact `/auth/callback` URL using the [account configuration guide](phase-9b-accounts.md).
   Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the staging front end. Keep
   service-role credentials in Supabase Edge runtime settings. The default gateway check and the
   function's own JWT and membership checks should remain enabled.
2. Apply the versioned migrations from the repo and deploy the grouped Edge Function to staging.
   Review the target and dry run first. An existing 9C staging project should list only
   `20261230110553_private_rooms.sql` as pending.

   ```sh
   supabase login
   supabase link --project-ref <staging-project-ref>
   supabase migration list
   supabase db push --dry-run
   supabase db push
   npm run build:edge
   supabase functions deploy match-api --project-ref <staging-project-ref>
   ```

3. Enable `online_enabled` and `private_rooms_enabled` in staging's `online_settings` if disabled.
   Verify `realtime.messages` has the match and room receive policies. Disable public channel access
   in staging's Realtime settings to enforce private-only channels.
4. Run `npm run dev` for a same-machine two-context test, or deploy the front end to an isolated
   Vercel preview for two devices. Use two synthetic Google accounts in separate browser profiles.
   Create and copy an invite, join with the other account, swap factions, choose a starter and a
   saved deck, toggle Ready, and start from the host. Verify a third account cannot join or fetch the
   room or match. Play all six turns and compare location scores and results on both clients.
5. Refresh during planning and presentation. Disconnect one client briefly, retry the lock if
   needed, and verify the same command is reused. Repeat with a new room, concede from each faction
   across two matches, and confirm both players' stats once per completed match.

**Verification.** Two isolated desktop and mobile browser contexts completed six turns against
local PostgreSQL with the production Edge handlers. The browser harness used synthetic Auth and
simulated Realtime delivery, including duplicate and delayed hints. It verified refresh, a lock
retry with the original command ID, an owned cloud deck, concession, sign-out and matching results.
A separate local database check exercised expired codes, room capacity, duplicate starts, both
players' event visibility and verified profile totals.

The separate Tin-Elaka Staging project also passed the hosted six-turn API and Realtime test,
including concession. Desktop and mobile browser contexts completed another six-turn match
against that project and agreed on every final location score. The local frontend used synthetic
Supabase email accounts. Google OAuth remains disabled on staging and was outside this run.

## Phase 9E casual matches and deadlines

**Quick Match.** An authenticated player chooses Guardian or Shadow and a validated starter or
owned cloud deck. The queue keeps one expiring ticket per account. Only the oldest eligible
ticket from each faction can pair. The match creation transaction rechecks ticket IDs, deck
revisions, room membership and capacity under the existing admission lock. It creates the
authoritative match and removes the two queue entries together. Cancel and claim use the same lock.
The frontend renews its lease at half of its lifetime and listens on its own queue topic.
Quick Match has no AI fallback. Players can explicitly switch to AI practice.

**Server time.** New online matches use a 45-second planning phase by default, including private
rooms. Lock and timeout processing serialize on the match row and use the database clock. A
timely submission resets consecutive misses. At the deadline, the server writes an empty locked
submission for each missing player and increments their counter once. One player reaching the
configured threshold forfeits, and two reaching it in the same turn abandon the match. The
default is two misses. Concession, inactivity, abandonment and normal completion have distinct
stored reasons. Statistics count verified completions and exclude abandonments from wins.

**Presentation.** A shared, server-owned window reserves time for the longer seat's standard-speed
cinematic. The configured presentation floor defaults to 10 seconds, with a one-second transport
allowance and a 60-second cap. Early acknowledgements record local progress. The database opens
planning at the shared transition time and gives both clients the full next window. A slower
client settles on the authoritative view if the next phase has opened. The browser plays the
existing cinematic locally, renders the countdown from the server offset and highlights the last
10 seconds.

**Recovery.** A foreground client fetches a fresh authorized snapshot on reconnect and at phase
deadlines. It tracks revisions, event cursors and command UUIDs, retries with bounded exponential
backoff and jitter, and can rediscover an active match through its account. A lightweight
30-second heartbeat supports a best-effort opponent status. The game uses a 70-second silence
threshold without altering either player's deadline. Auth refresh and closing a tab do not restart
a match.

**Free-tier limits.** The default admits up to 25 simultaneous online matches and 100 queue
entries. These are admission limits. Each client listens only to its current queue, lobby, or
match. The single Cron job checks for due matches every 30 seconds and calls the Edge worker
only when the database has work. Each invocation attempts at most 25 matches. The same job runs
room, queue, idle match and event cleanup every five minutes. A connected client can reconcile as
soon as the deadline is reached. Background execution has Cron cadence plus invocation latency,
so it can advance later. The next planning window begins at the actual server transition.

### Deployment

1. Verify the isolated target and run
   `supabase db push --remote=<staging-ref> --skip-vault --dry-run`.
2. Apply `20261230124836_casual_matchmaking_deadlines.sql` with
   `supabase db push --remote=<staging-ref> --skip-vault`, run `npm run build:edge`, and deploy with
   `supabase functions deploy match-api --remote=<staging-ref> --use-api`.
3. Store that project's API URL and legacy anonymous gateway key in Vault under
   `phase9e_project_url` and `phase9e_gateway_key`. Generate a dedicated random scheduler
   credential and store it as `phase9e_scheduler_token` in Vault and
   `TIN_ELAKA_DEADLINE_SWEEP_TOKEN` in the Edge environment. This credential authorizes the
   bounded deadline sweep and uses the anonymous key for gateway verification.
4. Run `supabase db query --remote=<staging-ref> --file supabase/phase9e-scheduler.sql`.
   Check the single active `tin-elaka-phase9e` job and verify it can advance a timed match while
   both clients are disconnected. Keep the frontend pointed to the same isolated project.
5. Test both faction perspectives, late locks, inactivity, a complete six-turn match and a private
   room regression with staging accounts. Verify Google OAuth separately on the staging callback.

**Staging verification.** Two hosted six-turn Quick Matches completed, including one through
desktop and mobile clients. The browser test preserved the planning deadline across refresh,
reconnected after a presentation interruption and passed the timed private-room concession path.
Controlled staging deadlines verified late-lock rejection, automatic passes and timeout
forfeiture. The scheduled job advanced a disconnected match through mutual abandonment and
stored no winner. These runs used synthetic Supabase email accounts. Google OAuth is disabled on
staging and remains a release sign-off step.

