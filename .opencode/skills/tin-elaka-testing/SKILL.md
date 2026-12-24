---
name: tin-elaka-testing
description: Write and run deterministic Vitest tests, data validation, simulation invariant tests, Playwright end-to-end browser checks, and regression verification for Tin Elaka. Use before claiming a gameplay change or milestone is complete.
---

# Tin Elaka testing and verification

## Authority

Read `docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md`, `docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md` and current implementation status. Tests encode approved rules, not an assumption that existing code is correct. An ambiguity should be documented and resolved before a conflicting test is adopted.

## Workflow

1. Inspect package scripts and current tests. Use the repository's actual commands; do not pretend tools or browsers are installed.
2. Reproduce a bug with the smallest deterministic failing test (Vitest fixture or Playwright scenario). State the expected rule and assertion. Confirm it fails for the intended reason, repair the implementation, rerun the same test, then run the broader relevant suite.
3. Keep engine tests Node-only, explicit seed/fixtures, independent isolated state and serializable actions. No sleeps or real clock reliance. Use fake clock only for application timeout tests. Prefer observable semantic events/state over implementation internals and screenshots.
4. Add characterization/regression tests for interactions and rejected actions. For randomized runs, record seed and exact actions on failure; do not silently discard failures or alter expected results to get green.
5. In Playwright, use semantically named controls or stable test IDs, fixed test seed and predictable bot. Wait for observable phases/results, not arbitrary sleeps. Test keyboard and touch/click flows and reduced motion. Capture only local test screenshots, traces or logs when useful; avoid real private data.
6. Before declaring a milestone complete run typecheck, lint, unit/data tests, E2E and production build using the actual project scripts. Record pass/fail, commands and counts; report skipped/blocked tests and why. Never claim full coverage or “working” on unrun tests.

## Required test matrix

| Layer | Minimum cases |
|---|---|
| Data | 36 unique TE IDs and 18 unique TE-L IDs, valid 12 unique starter cards, integer stats, known triggers/handlers, no printed cost for tokens |
| Setup | Four starting cards, deterministic shuffle/initiative, three distinct lanes, reveal order independent of physical positions |
| Commands | Invalid ownership/phase/lane/duplicate/energy/capacity/lock leaves state unchanged; pass, timeout, undo before lock, queue exhaustion |
| Turns | Six-turn draw and Energy schedule, private plans, alternating per-card resolution, correct last-turn finish, concede/reset |
| Capacity | Summons and moves respect pending reservations, blocked destinations fail, movement preserves state and never repeats entry |
| Combat | Prevention, reduction, actual-damage reactions, removal at zero, max/current HP, healing caps, Power floor, targeting ties/missing targets |
| Content | One direct test per 36 character abilities and 18 location effects, plus interactions, flags, caps, concealed inactivity and late turn-2 timing |
| Victory | Final-only bonuses, remaining-HP lane tiebreak, neutral ties, 1–0 with two neutral lanes, draw and 2/3-lane winners |
| Privacy | Opponent view and bot omit hands, queue, deck order, unrevealed identity and seed; private events redacted |
| Determinism | Same seed + commands + definitions reproduces snapshots and events; no global randomness, time or UI dependency |
| Random invariants | Unique card zones/slots, no negative stats, no overfilled lanes, no invalid HP, reserved slot integrity and termination |
| Browser | Edit valid 12-card deck, faction select, deploy/reorder/undo, complete six turns, inspect location/card, result, rematch, concede, responsive viewport and console errors |

For full test runs use the actual equivalents of `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`. If an expected script is missing, report it and implement/document it when within scope. No external API or real backend for tests.

## Completion evidence

Update implementation status with tested feature list, seed/repro for regressions, actual exit status and remaining gaps. Never hide failures with test skips, weaker assertions, timeouts or mocked-away core rules. Use owning engine/card/location skill to fix bugs. Balance tests report metrics but do not independently approve design changes.
