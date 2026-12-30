# Tin Elaka v0.2.0-alpha

Season One — The Awakening adds Google account support, player profiles, cloud deck saves, private
battles and casual Quick Match. Online matches use the same Combat V3.1 rules as practice, with
server-authoritative turns, deadlines, reconnection and verified match history. Play Online has
direct Quick Match and Private Battle entries. Player profiles show recent opponents and final
lane scores. Matches introduce both factions with a brief, optional-motion presentation.

## Release gates

- 9F staging covered the menu at widths of 360, 390, 768, 1366 and 1920 pixels, including
  Card Collection, private lobby, match intro, reduced motion, an active-match resume and the
  verified history UI.
- 9G ran a hosted six-turn private match and six-turn Quick Match with synthetic Supabase
  accounts. Tests checked refresh and reconnection, concession, authoritative results, hidden
  plans, late submission, automatic passes, inactivity and unattended Cron recovery.
- The staged release guard test verified rejection of unauthorized access, the request size
  ceiling, the per-account queue join budget and the admissions switch while players in an
  existing match could continue. The 25-match local batch used the in-memory store. This result
  does not establish hosted capacity.
- Production publication is pending two real Google sign-ins on the staging callback and a
  verified Preview on the existing Vercel project. A staging-configured production build
  passed local desktop and mobile checks for assets, guest setup, invite routing and the
  callback error path. Confirm Vercel's current plan and
  environment scope in its dashboard. The owner also needs to provide the private contact
  specified in the [account data and deletion guide](multiplayer-privacy.md).
- The release owner must explicitly approve production database writes, an Edge deployment,
  and any push or deploy affecting the live site.

## Deployment and recovery

### Production configuration reviewed

| Item | Observed configuration |
| --- | --- |
| Live Vercel deployment and rollback target | [DrYjcmkbXPDoJoLuJkpix3tdjNSL](https://vercel.com/seeyam-akhters-projects/tik-elaka/DrYjcmkbXPDoJoLuJkpix3tdjNSL), commit `3cd0e4f23cb8525f4c9ed538f5940d68d94140c3` |
| Vercel source and plan | `smakhter10/tik-elaka`, Production tracks `main`, Hobby allocation |
| Domain promotion and access | Automatic production domain assignment is enabled. Vercel Authentication is enabled with Standard Protection. |
| Vercel environment variables | The project lists no variables. Set `VITE_SUPABASE_URL=https://qmomfszcelysibtgvqjw.supabase.co` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the production publishable key in **Production** scope before building the candidate. |
| Supabase Auth and plan | `qmomfszcelysibtgvqjw`, Free. Site URL is `https://tik-elaka.vercel.app/`. `https://tik-elaka.vercel.app/auth/callback` is already allowlisted. |
| Production data inventory | Zero public relations or routines, zero Auth users or identities, and zero Storage buckets or objects. The existing Auth configuration and Vercel deployment are the relevant rollback baseline. |

### Deployment sequence

**Staging.** The migrations through
`20261230131550_release_multiplayer_guards.sql` and the candidate
`match-api` are on `vauuthxdgfohztmuiogt`. For a hosted Preview, use the existing Vercel
project and set the staging URL and publishable key in **Preview** scope. Register the exact
preview `/auth/callback` URL in staging Auth. Configure a staging Google OAuth client with
`https://vauuthxdgfohztmuiogt.supabase.co/auth/v1/callback` as the Google redirect.
Use two authorized testers to sign in through Google, restore their sessions and finish a match
on the Preview. Keep the production deployment and environment separate.

**Before approval.** Record the live Vercel deployment ID, commit SHA, frontend environment scope,
and the deployed production function version if one exists. Review `supabase db push
--remote=qmomfszcelysibtgvqjw --skip-vault --dry-run` with the production owner. The read-only
preflight found zero public base tables, zero Auth users, no migration ledger and no Cron
extension. The dry run listed nine pending migrations and no seeds. No production Edge Function
is deployed. The live frontend returned HTTP 200 at the root and HTTP 404 at `/auth/callback`.
The candidate includes the callback rewrite. Production Supabase Google Auth redirects to Google
with `https://qmomfszcelysibtgvqjw.supabase.co/auth/v1/callback` as the return URL. This checks
the first redirect. Two actual Google sign-ins and a production-configured hosted check remain open.

**Production-only verification.** If the owner elects to use the production backend for the
two-account check, use an unpromoted production deployment on the existing Vercel project. Keep
the live domain on its current deployment. Follow the backup and approval steps before creating
production resources or applying migrations. For a Git-triggered build, disable **Auto-assign
Custom Production Domains** in Production → Branch Tracking before the approved push, then
confirm the live domain still points at the recorded deployment. Add the exact unpromoted
deployment callback to production Supabase Auth, grant the two testers access in Vercel and
open admissions only for the bounded test window. Confirm both accounts can sign in, reload a
session, finish a match, and see consistent history. Smoke-test guest AI practice and direct
routes. Close admissions at the end of the test while the result is reviewed. Remove the
temporary redirect after validation. Promote only after the release checks pass and the owner
approves making the verified build public.
[Vercel production verification](https://vercel.com/docs/deployments/environments#verifying-a-production-build-before-promotion).

**Backup.** Use the Supabase CLI to export existing application schema and data into encrypted
owner-controlled storage. For example, with a reviewed connection to the existing production
project, run `supabase db dump --remote=qmomfszcelysibtgvqjw --schema public -f <private-schema-file>`
and repeat with `--data-only -f <private-data-file>`. Record Auth settings with secret values
excluded from the record, and verify the Auth export coverage separately. A public schema dump
does not cover Auth. Verify the restore procedure on a disposable database before authorizing any
production change. Keep database exports and credentials out of Git and frontend build variables.
[Supabase backup documentation](https://supabase.com/docs/guides/platform/backups).

**After explicit approval.**

1. Apply the reviewed additive migrations to `qmomfszcelysibtgvqjw` without seed or vault changes.
   Set `admissions_enabled` to false until the release smoke test starts. Keep the public site
   on its existing deployment during backend setup.
2. Build with `npm run build:edge`. Deploy `match-api` to the explicit production reference
   with `supabase functions deploy match-api --remote=qmomfszcelysibtgvqjw --use-api`. Install
   the scheduler through the [multiplayer architecture runbook](multiplayer-architecture.md#deployment),
   using production-specific Vault entries and a dedicated scheduler token.
3. Configure the production URL and publishable key in Vercel **Production** scope. Keep
   service-role credentials and Google OAuth secrets in the appropriate server settings. Follow
   the unpromoted deployment sequence above for the production-only check.
4. After promotion, confirm the public domain serves the verified commit. Check the live
   callback, guest practice and direct routing, then open admissions and run a bounded smoke
   check. Pause admissions if it fails.

**Rollback.** Pause admissions first. Restore the recorded Vercel deployment using the existing
project's rollback controls. Preserve already-created matches and stored outcomes. Keep a
compatible Edge version serving active matches while they drain. Redeploy a known compatible
backend only if the recorded version has been checked against the additive schema. Leave
database migrations and account rows in place. Resolve schema issues with forward changes.
[Suspend Vercel deployment changes with rollback](https://vercel.com/docs/deployments/instant-rollback).
