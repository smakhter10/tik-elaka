# Tin Elaka — Phase 9B: Player accounts, cloud decks and profiles

Phase 9B adds optional Google sign-in through Supabase Auth, public player profiles, cloud deck
synchronization, one-time local deck import and the verified multiplayer record UI on top of the
Phase 9A foundation. Guest single-player (AI matches, deck builder, local saves, settings) is
unchanged and still works with no Supabase configuration, offline or with the online kill switch off.

## Environment variables (exact names)

Set these in `.env.local` for local development and in Vercel → Project Settings → Environment
Variables for deployments. Only `VITE_` client values belong here.

| Variable | Required | Value / notes |
|---|---|---|
| `VITE_SUPABASE_URL` | For accounts | `https://<project-ref>.supabase.co` (local stack: `http://127.0.0.1:54321`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | For accounts | Supabase **Publishable key** (`sb_publishable_…`), client-safe |
| `VITE_SUPABASE_ANON_KEY` | No | Legacy anon JWT alias, used only when `VITE_SUPABASE_PUBLISHABLE_KEY` is empty |
| `VITE_ONLINE_ENABLED` | No | Default `true`. `false` is a kill switch: the app stays a guest/local-only build |

Never put a Supabase `service_role` / `sb_secret_…` key, the Google OAuth **Client Secret**, or any
server key in a `VITE_` variable. The app rejects privileged/secret keys. Leave the Supabase values
blank to build a single-player-only bundle.

## Redirect / callback URLs

Google returns to a dedicated callback route: **`/auth/callback`**.

| Environment | Authorized redirect URI (Supabase Auth → URL Configuration) | App origin used by `signInWithOAuth` |
|---|---|---|
| Local development | `http://localhost:5173/auth/callback` | `http://localhost:5173` |
| Production (Vercel) | `https://<your-production-domain>/auth/callback` | `https://<your-production-domain>` |

- Add both to **Authentication → URL Configuration → Redirect URLs** in Supabase. The Site URL can
  be the production origin (e.g. `https://<your-production-domain>`).
- The app builds the redirect as `window.location.origin + "/auth/callback"`; `vercel.json` rewrites
  `/auth/callback` to `/index.html` so direct navigation on Vercel loads the SPA.
- If you use Vercel preview deployments, add the specific preview origin's `/auth/callback` URL in
  Supabase as well.
- The authorization code is PKCE and single-use. `AuthCallbackScreen` exchanges it exactly once,
  strips `code`/`state`/error and token parameters from the address bar, and never logs tokens.

## Migrations

Apply the version-controlled files in `supabase/migrations/` in filename order:

| Order | File | Purpose |
|---|---|---|
| 1 | `20261228000100_multiplayer_schema.sql` | Phase 9A tables, constraints, triggers, `player_stats` view |
| 2 | `20261228000200_multiplayer_security.sql` | Phase 9A RLS, policies, grants |
| 3 | `20261228000300_multiplayer_realtime.sql` | Phase 9A Realtime private channel RLS |
| 4 | `20261228000400_player_accounts.sql` | **Phase 9B**: onboarding/avatar constraints, profile + cloud deck RPCs, revision checks, import idempotency, own-stats RPC and grants |

`20261228000400_player_accounts.sql` is additive. It:

- adds `profiles.onboarding_completed_at` and restricts `avatar_asset_id` to `TE-###`;
- adds `player_decks.revision` (starts at 1) and `player_decks.source_local_id` with a unique
  per-owner partial index for idempotent local import;
- revokes direct client `INSERT`/`UPDATE`/`DELETE` on `profiles` and `player_decks` and exposes
  security-definer RPCs that derive ownership from `auth.uid()`:
  `ensure_profile()`, `update_my_profile(...)`, `create_player_deck(...)`,
  `save_player_deck(...)`, `delete_player_deck(...)`, `get_my_player_stats()`;
- revokes client access to the broad Phase 9A `player_stats` view and limits stats to the caller's
  own verified completed matches via `get_my_player_stats()`.

How to apply (no Supabase CLI/project is linked in this workspace):

```sh
supabase link --project-ref <ref>
supabase db push
```

or paste the SQL files in order into the Supabase SQL Editor (the realtime file may need the
project owner role). Existing `profiles.avatar_asset_id` rows must be `NULL` or match `^TE-[0-9]{3}$`
before migration 4 is applied. Do not edit or rerun older migrations to reset a live database.

## Manual Supabase + Google setup

1. Create/select the Supabase project and copy the project URL and publishable key into `.env.local`
   and Vercel env vars (see above).
2. Apply migrations 1–4.
3. In Google Cloud Console → APIs & Services → OAuth consent screen: configure an external app with
   basic identity scopes (`openid`, email, profile — Supabase requests what it needs) and add your
   test account if the app is in testing mode.
4. Create an OAuth 2.0 Client ID of type **Web application**.
   - Authorized JavaScript origin: `http://localhost:5173` and `https://<your-production-domain>`.
   - Authorized redirect URI: the Supabase callback `https://<project-ref>.supabase.co/auth/v1/callback`.
5. In Supabase Dashboard → Authentication → Providers → Google: enable it and paste the Google
   **Client ID** and **Client Secret**. These stay in Supabase only.
6. In Authentication → URL Configuration: add `http://localhost:5173/auth/callback` and
   `https://<your-production-domain>/auth/callback` as Redirect URLs.
7. Test with an authorized test account. Do not automate personal credentials. Until this manual
   configuration is done and a real sign-in is exercised, treat Google OAuth as unverified.

## Account and deck behavior

### Auth state

- A single shared lazy Supabase client lives in `src/services/supabase.ts` (`flowType: "pkce"`,
  `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false`).
- `src/store/useAuthStore.ts` is the single auth store: one `onAuthStateChange` subscription,
  single-flight initialization, session restore, sign-in/out, profile/stats/deck refresh.
- `detectSessionInUrl` is off because `AuthCallbackScreen` calls `exchangeCodeForSession` once.
- Sign-out clears profile/stats/cloud-deck caches and cloud deck subscriptions; local decks and
  settings are never deleted. Account switches use generation guards so late responses from a
  previous account are ignored.
- `VITE_ONLINE_ENABLED=false` or missing/invalid Supabase config puts the store in guest mode.

### Profiles

- First sign-in calls `ensure_profile()` idempotently; the Phase 9A trigger also creates a profile.
- Onboarding requires a unique username (3–20 letters/numbers/underscores, case-insensitive
  unique), display name (1–32 chars), optional avatar and favourite faction (`GUARDIAN`/`SHADOW`).
- Avatars reuse existing Echo artwork IDs (`TE-001`…`TE-054`); only the asset ID is stored.
- Public data is limited to username, display name, avatar ID and favourite faction. Google email
  is never copied into `profiles`, shown to other players or logged.
- Concurrent username claims are resolved by the database unique index; the backend maps `23505`
  to a "username already taken" error on the form.

### Cloud decks

- Cloud decks are loaded per signed-in account into memory (`useDeckLibrary.cloudDecks`); local
  decks remain in `tin-elaka.deck-library.v1` and are unaffected.
- Explicit saves: **Save Deck** updates a loaded cloud deck or saves locally for local decks;
  **Save to Cloud** creates (or updates the linked) cloud deck. Status labels in Deck Builder:
  `Saved locally`, `Saving`, `Cloud saved`, `Sync failed`, plus `Unsaved changes`.
- Validation: 12 distinct `TE-###` identities legal for the faction, enforced in the client and in
  the database RPC. Only compact card IDs are stored. Cloud decks keep their faction.
- Optimistic concurrency: every cloud save/delete sends `expectedRevision`. A stale revision returns
  `CONFLICT` with the latest cloud row; the UI shows a modal to keep/overwrite local edits or load
  the latest cloud version. Network failures keep the editor state intact and show `Sync failed`.
- Name clashes on create append ` (2)`, ` (3)`, … server-side; renames that clash return
  `NAME_CONFLICT` without overwriting another deck.

### Local deck import

- After the first completed sign-in, if valid local decks are not linked to a cloud deck, a prompt
  offers **Import local decks into my account** or **Keep them local for now** (remembered
  per account in `tin-elaka.account-import-choice.v1`).
- Import sends each deck's stable local ID as `source_local_id`; `create_player_deck` returns
  `EXISTS` for a duplicate so retries are idempotent. Cloud decks are never overwritten.
- Per-deck success is shown only after a `CREATED`/`EXISTS` backend confirmation with a returned
  row; failures are reported per deck and can be retried. Local copies are never modified or removed.
- The manual import entry stays available on the Account screen while importable local decks exist.

### Stats

- The Account screen shows total completed multiplayer matches, wins, losses, draws, win rate and
  up to 10 recent completed matches.
- Values come only from `get_my_player_stats()` (verified completed/abandoned records) and
  `match_players` joined to `COMPLETED` `matches`; AI practice is never counted.
- With zero completed matches the UI shows `0`s, `—` for win rate and explicit empty states.
  Stats are read-only; clients cannot write them.

## Testing notes

- Unit/service/store tests (jsdom for stores): `npx vitest run tests/multiplayer/accounts.test.ts tests/multiplayer/migrations.test.ts tests/ui/authStore.test.ts`.
- Static SQL tests verify grants, RLS-facing RPC invariants and revision checks; they do not
  replace applying migrations to a live Supabase project.
- Real Google OAuth end-to-end verification requires the manual provider setup above and an
  authorized test account; when unavailable, report it as not verified.
