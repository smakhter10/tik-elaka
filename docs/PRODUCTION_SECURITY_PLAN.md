# Tin Elaka production security plan

The goal is to keep private data private and make the server the only authority on online matches. A player can change the code running in their own browser. Online play must remain fair even when the client is modified. Local practice runs in the browser and stays outside verified match history.

## Current controls in the repository

- Supabase Auth handles Google sign-in, while Postgres grants and Row Level Security control access to profiles and game data. Realtime uses private match and room channels. Review the checked-in [migrations and data boundaries](multiplayer-architecture.md) against the actual production project before relying on them.
- The Edge Function validates the signed-in player and their seat, runs Combat V3.1 on the server, and returns a view filtered to that seat. Full match state, deck order, unrevealed locations, queued opponent moves, and randomness are server-side. Confirm this for each JSON response, replay frame, Realtime message, and log category.
- The match service already applies request size limits, revision checks, server deadlines, duplicate submission handling, and admissions controls. Keep those protections covered by integration tests as the game evolves.

## 1. Verify privacy and access controls in staging

- Use a dedicated staging project and test accounts. Export the deployed schema structure and compare grants, RLS policies, exposed schemas, functions and Realtime topic permissions with the checked-in migrations. Review every privileged function and every view reachable through the Data API. Keep privileges scoped to the actions and columns each role requires.
- Add a three-account verification matrix. A player sees only their own private profile data, deck, hand and turn plan. The opposing seat sees only the permitted match projection. A signed-in nonparticipant and a signed-out client receive no private data. Cover recent history, stale invitations, rejoining, account deletion, and eligibility for private broadcasts.
- Scan tracked files, release artifacts, CI logs and preview configuration for credentials. Keep only the Supabase publishable key in the browser. Scope production credentials to production, restrict access to preview deployments, and require MFA on Vercel, Supabase, Google Cloud and GitHub administrator accounts. Review OAuth redirect allowlists and remove unused access. Redact authorization headers, Google email addresses, deck order and match state from logs.

Release gate: privacy and authorization tests pass against real staging policies. A release bundle scan confirms privileged keys and private data are absent. Use ASVS to track which web security controls have been verified and by which tests. [OWASP ASVS](https://asvs.owasp.org/) · [Supabase production security checklist](https://supabase.com/docs/guides/security/production-checklist) · [Supabase API key guidance](https://supabase.com/docs/guides/getting-started/api-keys)

## 2. Enforce fair play with server-side contracts

- Accept only player intent, such as which owned card goes into which lane. On the server, validate deck ownership and revision, faction, card in hand, Energy, board capacity, turn, deadline and membership. Generate draws, resolve abilities and write results on the server. Prevent clients from writing stats or match records.
- Keep regression tests for legal and rejected actions, disconnected players, duplicate commands, and concurrent locks. For a rejected action, check that no plan, score, revision or verified match record changes. For a retry, check that the service returns the original outcome without counting it twice.
- Add privacy-preserving counters for repeated invalid submissions, abnormal queue activity and unusual match patterns. Use those signals for triage and review. Keep short-lived connection failures and Wi-Fi changes out of automatic penalties.

Release gate: every result recorded for an online match comes from a server-resolved match, and the same accepted plans produce the same outcome under retry and concurrency tests.

## 3. Limit abuse, harden the frontend, and prepare recovery

- Send a staging Content Security Policy in report-only mode. Inventory required origins for Supabase HTTP and WebSockets, OAuth flows and assets, then tighten and enforce the policy after checking sign-in and gameplay. Add frame protection and review the remaining response headers.
- Monitor rate limits by account and operation for the direct Supabase Edge endpoint. Use Vercel Firewall where traffic actually passes through Vercel. The browser currently sends game requests directly to Supabase, so Vercel rules alone cannot enforce game API limits.
- Run dependency and secret scanning in CI. Track production and build-time dependency updates separately and confirm upgrades on a production build. Set thresholds for alerts, define minimal log retention, and rehearse restoration from backups in staging. Document owners for restoring service, pausing match admissions, revoking sessions, rotating keys, and rolling back a release.
- The current npm audit reported no advisories with development dependencies omitted. The full tree reported 10 findings, including critical or high findings under Vite, Vitest and jsdom. Prioritize supported upgrades for the build and test tools and keep development servers local while those upgrades are pending.

Release gate: the protected staging build passes two-account Quick Match and reconnect checks with the headers and limits enabled. The team has tested the restore and admissions procedures. [Vercel Firewall](https://vercel.com/docs/vercel-firewall/vercel-waf) · [Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)
