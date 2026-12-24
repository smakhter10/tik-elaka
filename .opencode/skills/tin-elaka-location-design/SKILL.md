---
name: tin-elaka-location-design
description: Implement or review Tin Elaka fantasy battlefield locations, all TE-L definitions, progressive reveals, turn timers, once-per-side counters, lane movement, placement modifiers, and final scoring effects.
---

# Tin Elaka location implementation

## Authority

Read `docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md` (turn sequence, locations, score and victory) and `docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md`. Read `PROGRESS.md` for release status. The Markdown rulebook overrides older all-at-once reveal drafts. Do not invent new location rules, adjust values or change reveal policy without approval.

## Workflow

1. Find the location by the stable TE-L ID. Match its name, real-world inspiration, trigger, ability and timing in Appendix B. Preserve all 18 identities.
2. Translate the rule into typed events/effects or a registered location handler. Identify scope (placement, post-play, departure, arrival, turn end, final scoring, prevention), target selector, side counter, trigger date and any deferred schedule.
3. Test with the location concealed, revealed at an early turn, revealed late where applicable, occupied/empty/full lanes, each side, and interaction with card effects. Use explicit fixtures and fixed seeds.
4. Apply behavior through the pure engine. Keep hidden identity and ability out of UI projections and bot inputs until reveal. Keep location asset null. Verify data schema, event logging, and correct reveal/event display.
5. Run the relevant tests and typecheck; update implementation status with verified results.

## Timing and mechanics

- Sample three different active locations without replacement and independently randomize physical lane assignment and reveal order. Reveal one before planning on turns 1, 2 and 3. Unrevealed lanes permit play and ability movement but have no location modifiers. No retroactive events or consumed counters.
- TE-L04 Nagar Rekha / Last Train, TE-L13 Shobuj Bagan / First Harvest and TE-L16 Dui Surjo / first Twin Sun pulse: end turn 2 if already revealed, otherwise end turn 3. The second Dui Surjo pulse stays at turn 5. Other scheduled triggers retain original timing.
- Use physical lane indexes for left/right and adjacency, never reveal sequence. Respect capacity including pending reservations; if the selected destination is full, apply the exact specified failure/fallback behavior. A move is not a deployment.
- Apply revealed placement modifiers before entry and original-lane post-play triggers afterward even if the Echo has moved. For moves, apply origin departure then destination arrival. For once-per-side effects consume at the first qualifying event after reveal even when damage becomes zero or a deck draw cannot occur.
- End-of-turn character triggers finish first. Resolve active lane triggers physically left-to-right; select both sides' targets for each location from the same pre-effect snapshot and serialize initiative-first if needed. Finish reactions before continuing.
- Normal score = living Power. TE-L02 Shonar Teer and TE-L07 Golap Durbar bonuses apply only once at final scoring; never mutate card Power for final lane bonuses. HP is only the final lane tiebreaker.
- Damage prevention and mitigation are engine rules, not animations. Location immunity does not prevent Power reductions unless specific rule says so. Preserve respectful abstraction of culturally significant places.

## Done criteria

All 18 unique IDs validate, and late-reveal tests for all three deferred turn-2 events pass. No location effect leaks or activates before reveal. Correct lane scoring, ties, movement, counters and placeholder rendering. Test mixed location interactions without changing approved cards or rules.
