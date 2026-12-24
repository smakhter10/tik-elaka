---
name: tin-elaka-card-design
description: Implement, inspect, test, or propose changes to Tin Elaka character JSON definitions, Echo stats, card triggers, targeting, abilities, tokens, and starter decks. Use whenever work touches a character or its in-game effects.
---

# Tin Elaka character implementation

## Authority

Read `docs/TIN_ELAKA_V3_1_RELEASE_READINESS.md`, `docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md` and the approved catalog in `docs/TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md`. Read `PROGRESS.md` when available. If the specifications are absent or contradictory, ask. Neither a skill nor implementation may silently change an approved stat, identity, ability, or balance value.

## Implementation workflow

1. Locate the definition by its existing TE ID. Copy the precise name, Energy, Power, HP, ability and conditions from Appendix A. Do not renumber retired IDs, add cards without approval, or confuse printed and current stats.
2. Map the effect to the smallest typed effect/trigger/target combination already supported by the engine. Use a dedicated typed handler only for logic that cannot be expressed cleanly in reusable effects. Avoid evaluating arbitrary prose or JavaScript embedded in JSON.
3. Specify exact eligible targets, trigger phase, effect order, caps, flags, duration and behavior on missing targets. Use the common selector and damage/movement functions. If a target is explicitly reused (e.g. “it”), keep that selected instance rather than selecting again.
4. Add a fixture testing the card in isolation and at least one interaction or edge case. Confirm expected behavior before writing or updating implementation.
5. Validate JSON against the runtime schema and all handler/trigger IDs. Verify the card appears in the deck builder, has the same mechanics for both factions, and doesn't cause UI state to own gameplay. Keep `assets.guardian` and `assets.shadow` null for placeholders.
6. Run relevant tests, typecheck and data integrity checks; update implementation status with actual results.

## Ability rules to protect

- Entry happens once on a successful deployment, after placement modifiers; moving does not repeat entry. Distinguish “here” from adjacent lanes and original placement for location post-play.
- “Other ally” excludes the source but includes friendly tokens where eligible. Highest/lowest means current Power unless HP or printed Power is named; injured means missing HP greater than zero. Ties ordinarily use oldest deployment; newest is explicitly latest.
- Apply damage, wards, removal, surviving-damage reactions, heal/max-HP and score recalculation via the engine. Clamp values per rulebook; no target means skip. Conditions use the current board at their trigger, not outdated UI scores.
- Blank Echoes have 1 Power, 1 HP, occupy a slot, and have no printed Energy cost or entry effect. Summons must respect reservations and cannot trigger play-only effects.
- Each card's exact one-time flag, cap and trigger must reset appropriately on new match. Use the rulebook for special cases: Hamza's allied HP/Power boost, Chhayaraj's copy cap and no self-reduction, Chanchal's printed Power copy, Nishor's surviving damage condition, Ridy and Jamal movement, Rafsaan's wounded-only shared target.
- Do not create faction-specific mechanical buffs, final art, political endorsements, licensed assets or visual likenesses. The prototype uses placeholders.

## Done criteria

All 36 approved definitions are complete and distinct; any 12 unique IDs form a legal deck, and starter decks reference valid IDs. No unapproved stat or ability drift. A change has passing tests for normal, missing-target, boundary and cross-effect cases as applicable. If asked to redesign/balance a card, first propose alternatives with a rationale and metrics using `tin-elaka-balance`; do not apply without approval.
