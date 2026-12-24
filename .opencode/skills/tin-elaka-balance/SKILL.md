---
name: tin-elaka-balance
description: Analyze Tin Elaka match balance, card and location usage, first-initiative advantage, bot fairness, deterministic simulations, match telemetry, and playtest results. Use when proposing tuning, searching for broken combinations, or comparing candidate stats.
---

# Tin Elaka balance analysis

## Authority and limits

Read `docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md` and `docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md` and implementation status if present. Balance is provisional, not permission to alter the rules. This skill analyzes first, proposes second, and modifies gameplay data only after explicit approval. No paid APIs, external telemetry service, account data or inferred popularity claims.

## Workflow

1. State the question and hypothesis (e.g. does first initiative confer an advantage, or is a card disproportionately valuable?). Record content and engine version, deck lists, bot policy, active location pool, seed list, simulation count, and exclusions.
2. Confirm the engine is implemented and tests pass. If incomplete, report what is missing; create test cases or a plan, not fictional results. Use the shared engine and legal-plan validator for simulations, not a separately invented simulator.
3. Start with a deterministic small smoke batch and mirror decks; use random legal bot for broad bug coverage and Normal bot for strategic evidence when available. Expand with different legitimate deck archetypes and location combinations. Use the same seed schedule when comparing a baseline to a candidate. Balance faction labels, initial initiative, and deck assignment with paired/swapped matches; confirm no bot reads hidden hands, hidden locations, secret queues or real draw order.
4. For each run collect finish/concession/invalid count; wins, losses and draws (define denominators); lane score and HP tie frequencies; play rates by card when drawn/available, outcomes by deck composition, ability trigger rates, location frequency and conditional outcome, lane occupancy, remaining Energy, initiative difference, turn count and seeded replay failures. Record raw counts as well as rates. Human match duration and replay intent require actual playtest data, not bot simulation time.
5. Inspect anomalous seeds with event logs and minimized fixtures. Separate implementation bugs from genuine balance issues. Use `tin-elaka-testing` and the owning skill when needed; do not tune around a broken rule.
6. Report baseline, sample size, uncertainty (counts or intervals when useful), confounding factors and bot limitations. A correlation between a played card and winning is not proof of a card's causal strength. Do not claim a universal win-rate threshold proves imbalance.
7. Propose minimal options with old/new values, rationale, expected tradeoffs, and follow-up tests; prefer one change at a time. Re-run the same controlled suite only if a candidate is implemented in a separate test variant or approved for the real definitions. Keep approved JSON untouched until authorized.

## Required report

- Question, setup and reproducibility command or seed list.
- Baseline metrics and actual observed failures (include draw rate).
- Concrete high-impact combinations/replays with IDs, locations and relevant turn.
- Candidate changes and their risks; identify values that should remain unchanged.
- Limitations: bot behavior, deck selection, sampling error, incomplete content; validate subjective fun with human playtests.
- Status: proposed / approved / implemented / verified. Never imply simulations were run if they were not.

Do not add Resonance, monetization, multiplayer, or live analytics just to measure balance. Local anonymized playtesting and engine event logs are sufficient for this phase.
