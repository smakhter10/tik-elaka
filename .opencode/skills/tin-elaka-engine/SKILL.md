---
name: tin-elaka-engine
description: Implement or review the Tin Elaka deterministic TypeScript match engine, turn state machine, combat, legal plans, reservations, movement, scoring, event log, bot interfaces, and state isolation. Use when changing core match rules or any shared engine behavior.
---

# Tin Elaka engine

## Authority and scope

At the project root, read `docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md` and `docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md` before implementation (read completely on initial setup; re-read pertinent sections when resuming). Read `PROGRESS.md` if present. If either contract is missing, ask for it; do not invent rules. The rulebook governs gameplay; architecture governs boundaries. Report ambiguities or conflicts and ask before choosing behavior that changes gameplay.

Keep the browser-first prototype on the approved React/TypeScript/Vite/Tailwind/Zustand stack. The engine is pure TypeScript, independent of browser, UI, storage, clocks, network and animations. Do not introduce a server, account system, paid APIs, third-party game engine, Resonance, final art or online multiplayer.

## Workflow

1. Inspect the actual repository, scripts, status, prior tests and relevant rulebook sections. Do not overwrite working modules or assume the suggested file layout already exists.
2. Describe the smallest coherent change, affected engine contracts and acceptance examples. If new behavior needs a design choice, pause for approval.
3. Write failing deterministic tests with explicit seed or fixtures, establish the failure, then implement the smallest change and refactor.
4. Preserve immutable definitions, unique instances, explicit zones and serializable match state. Commands pass through the shared validator; return structured errors without mutation.
5. Update tests, event projections and implementation status together. Run relevant unit tests, typecheck, lint and build; run full tests at milestone gates. Report commands and actual results, including skipped tests.

## Engine invariants

- Twelve distinct card identities per deck; opening four cards; one draw on turns 2–6; empty deck means no draw. Keep private deck order, hand IDs and queued plays hidden from the opposing view.
- Exactly six turns unless conceded. Three distinct lanes, four slots per side per lane; lane position and reveal order are separately randomized. On turns 1–3 reveal one lane before preparing. Concealed lanes are playable but have no active location effects.
- Use seeded serializable randomness for shuffle, selection and initiative; never use ambient random or time. Initial initiative is seeded, then alternates each turn. Lock secret ordered plans atomically; pending plays spend Energy once and reserve slots. Alternate individual queued plays, then finish remaining plays.
- During placement, release that play's reservation, initialize printed stats and deployment sequence, process placement modifiers, entry ability, then origin post-play trigger. Complete all reactions before the next play. Movement preserves stats, flags and deployment sequence and does not re-trigger deployment.
- Validate capacity as four minus occupants minus pending reservations. Reject illegal owner, phase, lane, duplicate, energy, capacity or locked edits without changing state. Tokens occupy slots, have no printed cost or entry trigger.
- Damage prevention/reduction precedes HP subtraction; remove zero-HP units immediately; surviving damage reactions require actual positive damage. Never allow negative Power, negative HP, HP above max or unearned Energy. No ordinary automatic attacks.
- End-of-turn order: character effects oldest first, then locations left-to-right; both sides' targets for each location use a common pre-effect snapshot. Resolve generated reactions before progressing. Honor exact timing overrides, tie selectors and once-only flags.
- Final scoring: add final-only score bonuses to lane Power, use remaining current HP to break lane ties, leave equal lanes neutral, then count claimed lanes. No random tiebreak; concession ends match.
- Record ordered typed events with before/after changes. Projections redact private draw/deck/queue/hidden locations and seed. Animate events, never mutate HP or trigger effects from the UI.

## Done criteria

Same seed, input commands and content version replay identically; bot and human use the same legality rules; rejected actions leave state intact; no zone duplication, slot overfill or invalid numeric bounds. Run engine and interaction tests plus milestone build. For card-specific effects use `tin-elaka-card-design`; for lane effects use `tin-elaka-location-design`; load `tin-elaka-testing` for comprehensive verification.
