# Tin Elaka: The Shadow War — Combat V3.1 Rulebook

**Season:** One — The Awakening  
**Rules version:** 3.1  
**Balance version:** 3.1  
**Status:** Provisional candidate pending Phase 8.9G3 human playtesting.

This frozen single-player ruleset carries forward Combat V3.0, whose original rulebook is in the development archive. The retained changes to Shadow Shakib and Guardian Tahsaan are recorded in the [V3.1 changelog](TIN_ELAKA_COMBAT_V3_1_CHANGELOG.md).

## 1. Scope and precedence

Combat V3 replaces Combat V2 rules where specified here. Use this file for engine behavior and the [V3.1 character balance sheet](TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md) for the complete faction-specific card catalog. All 18 locations retain their V2 mechanics (restated below). Preserve existing VFX/UX specification, code-driven animations, existing audio, character artwork, card backs, backgrounds, emblems, and original character and location IDs. No new artwork or major UI redesign is required.

Purpose: make Alokjoti (Guardian) and Chhayabahini (Shadow) mechanically distinct, give each character category meaningful offensive/defensive/support options, make abilities useful with the limited six-turn Energy curve, maintain readable simultaneous combat, and prepare the deterministic engine for eventual multiplayer.

The user explicitly selected Bonbibi's 0 Attack, 2 HP, full shield and 1 HP team heal. The agreed design direction is recorded here, with 6 Energy, local-team scope and current-turn duration as design defaults; Chhayaraj's opposing design and remaining numbers are the proposed V3 baseline from our design discussion, not experimentally validated values. Leader exclusivity is a design default consistent with the artwork roster. The unmodified V3.0 proposal remains available as the historical baseline.

## 2. Match configuration

| Item | Rule |
|---|---|
| Match length | 6 turns |
| Sides | Guardian and Shadow (each controls its faction-specific card variants) |
| Catalog | 36 identities: 34 shared identities with 2 faction variants each, plus 2 faction-exclusive leaders; 70 playable definitions, 35 choices per faction |
| Deck | 12 distinct identity IDs, all valid for the deck's faction; no duplicate identity in a deck |
| Starting hand | 4 cards from independently shuffled decks |
| Draw | 1 card on turns 2–6; empty deck produces no draw and no fatigue |
| Energy | Turn number (1–6), plus explicit turn-specific bonuses; no carryover |
| Locations | 3 distinct locations sampled uniformly from 18; physical order and reveal order randomized separately |
| Reveal | One location at start of turns 1, 2, 3; hidden locations remain deployable and traversable with no active location effects |
| Capacity | 4 characters per side per location, 24 total |
| Initiative | Random first turn, alternates each turn; affects entry order, not simultaneous basic combat |
| Basic attacks | Hand-deployed characters this turn plus specifically reactivated older characters; at most once per character per turn |
| Score | Sum of living characters' current HP for each side in each location |
| Winner | More controlled locations; equal location counts = draw |
| Practice timer | Existing optional planning timer (25 seconds if enabled); never runs during resolution |
| Pass/concede | Empty plan passes; concede ends match with opponent victory |

No mulligan, hand cap beyond available cards, leader guaranteed draw, mandatory leader, duplicate identity, aggregate HP tiebreak or early automatic win. Reset all match-local state on new match.

## 3. Definitions and state

### 3.1 Identity and variant

- An identity is the original stable ID, e.g. TE-017 Tahsaan. A playable definition is keyed by identity ID plus faction (e.g. TE-017:guardian and TE-017:shadow). The actual existing project ID convention can be retained if unambiguous.
- Categories (football, cricket, music etc.) describe character roles and are NOT playable factions or automatic synergy tags. No category bonus or deck quota is implied.
- Guardian uses the existing Guardian artwork and Shadow uses existing Shadow artwork. Do not rename or regenerate existing files. No Shadow Bonbibi or Guardian Chhayaraj definition or art.
- Card text, cost, Attack, HP, effects, AI and event labels must use the selected faction definition, never a shared V2 stat record as fallback.
- Decks may store the stable identity IDs plus faction; resolve each ID to that faction's definition. Old decks containing the other faction's leader must be visibly marked invalid until the player replaces that entry (practice default decks may use the valid counterpart).

### 3.2 Statistics and instance properties

Energy (E) is paid on commit. Base Attack (ATK) is printed combat contribution, never location score. Printed HP initializes both max HP and current HP, prior to modifiers. Living means current HP > 0.

Instance state: unique instance ID, definition identity/faction, owner, current lane and physical slot, initial deployment sequence, deployment turn, origin (hand/summon), current and max HP, temporary Attack baseline/modifiers, Ward amount/expiry, full-shield expiry, reactivation and normal-attack flags, once-per-match flags/counters. All changes are authoritative engine state.

- Effective Attack = max(0, temporary baseline + additive modifiers). Baseline defaults to printed ATK. A copy effect changes the baseline for this turn; no recursive copying of future conditions. Copy floor is own printed ATK; copy cap limits only the copied baseline, not subsequent bonuses.
- Attack bonuses/debuffs expire at end of turn, unless a definition explicitly states otherwise. A buff alone never makes an older card eligible to attack.
- Heal adds current HP only, capped at max HP. Reinforce +X adds X to both max and current HP permanently (missing HP unchanged); distinct from heal.
- At zero HP, remove from play immediately when the current damage batch commits. No negative HP, resurrection, extra action by dead units, or implicit damage spill for direct hits.
- Summoned Blank Echo (Guardian) / Shadow Echo (Shadow): 0 ATK, 1 HP, no printed Energy, no entry ability, cannot contribute normal attack or be reactivated. These are noncollectible tokens, occupy normal slots and contribute HP. Use existing token/faction fallback art. Tokens do not change the 36/70 count.

## 4. Complete turn sequence

1. **Prepare:** reveal scheduled location; activate effects without retroactively replaying past events. Allocate this turn's Energy plus explicitly scheduled bonus; draw on T2–T6.
2. **Plan:** players privately choose zero or more hand cards, lanes and deployment order. Validate against planning-start capacity, reservations and available Energy; no relying on uncertain future moves or deaths. Undo/reorder is allowed until lock.
3. **Commit:** both plans locked, pay costs, transfer committed cards to pending deployment. Hide opponent's private choices until reveal.
4. **Place all:** alternate initiative side and other side through ordered queues; after one empties, place remaining queue. Release reservations, use first free slot, assign unique sequence and stats, apply placement modifiers (Pearl Shield, Above the Clouds). Record original placement lane.
5. **Entry and post-play:** process those placed hand cards in sequence. Both sides' placements are already present. If still alive, resolve each entry ability in written order; resolve original-lane post-play effect even if the card moved/died (unless its location rule says otherwise). Complete reactions from each damage event/batch before advancing to the next entry or post-play action.
6. **Combat setup:** capture living board, lane occupancy, HP, temporary ATK baselines/modifiers, eligible hand deployments and reactivations. Compute all conditional basic-combat modifiers from the same snapshot. Apply Xefera-style eligible-attacker suppression at this stage as an additive modifier, never in an order that changes the snapshot. Clamp final Attack to zero.
7. **Simultaneous basic combat:** calculate one attack pool per side per lane, using only eligible living units and final ATK. Compute both opposing allocations in all lanes from the same pre-basic snapshot. Commit all HP, prevention and death changes together, then mark participating units as having used their normal attack (including zero-ATK/empty-target attacks).
8. **Reactions:** process qualifying surviving on-damage characters from the committed batch in ascending deployment sequence; resolve any chained reaction queue deterministically.
9. **End of turn:** resolve living character end-turn abilities in ascending initial deployment sequence, then active scheduled and recurring location end-turn abilities left-to-right. Resolve any reactions after each event/batch. Protection still applies during these effects.
10. **Score and cleanup:** after all end-turn effects, if T6, compute final winner; otherwise expire current-turn Attack modifiers, shields, wards and reactivation flags, clear unspent Energy, alternate initiative, advance. Expiry never changes HP. Match end also clears pending gameplay state on rematch.

Draw, summon, movement, reactivation, ward, shield and healing do not themselves replay an entry ability. Damage may kill a new character before basic combat; such a character contributes no basic attack. A character killed in the simultaneous basic batch still contributed its snapshotted attack.

## 5. Reactivation — new V3 core mechanic

- A specific ability may reactivate a living, previously hand-deployed allied character in its current location, deployed before the current turn. Tokens are excluded. The target is selected at ability resolution. No target means skip this effect, not an automatic alternative.
- Set reactivatedThisTurn on that instance, not on its identity or lane. It becomes eligible for the single upcoming basic attack phase; it does NOT make an instant extra hit.
- The same character cannot be reactivated twice for extra attacks. Filter already reactivated/normal-attack-used targets before target selection. If a target dies before combat it does not attack; if it moves, it attacks at its final lane.
- A reactivation-specific buff is granted only to the successfully selected/reactivated target. No re-entry, ability repetition, automatic repeat next turn, Energy cost or extra slot.
- If a definition imposes an Attack threshold (Guardian Nahid), use current effective ATK immediately before selection, excluding future combat-stage modifiers.
- Guardian Nahid can reactivate an older ally with current effective ATK <=2. Shadow Tahsaan gives the lowest-ATK eligible older ally +1 ATK this turn and reactivates it. They demonstrate support for earlier investments rather than requiring multiple same-turn plays.

Example: Shadow has an older 2 ATK card. Play Shadow Tahsaan (3 E, 2 ATK). His entry grants that card +1 ATK and reactivates it. If both survive to combat and no other modifiers apply, the pool is 2 + 3 = 5. Next turn the older unit returns to inactive and baseline 2 ATK.

## 6. Basic attacks, direct damage and overflow

- Basic combat is automatic; no targets chosen by player. One incoming pool per attacking side per lane. Empty enemy lane or pool zero wastes damage. No storage, no cross-lane overflow, no attacks from unreactivated old cards.
- Weakest-first means current HP ascending, then oldest initial deployment sequence. Full-immunity targets are excluded before allocating overflow.
- Reduce the incoming event by applicable lane ward (Section 7); traverse vulnerable targets in the snapshot order. A character ward absorbs up to its stored amount from the remaining budget, then allocate min(remaining, current HP). Deduct both absorbed and actual damage from the budget. Continue to next target if budget remains. Never re-sort mid-event. Discard leftover budget after all targets exhausted.
- Direct damage hits only its selected target, has no overflow and can be prevented. Separate explicit overflow abilities use the same weakest-first procedure but do not count as basic attacks.
- Multi-target direct abilities specify a common target snapshot (Chhayaraj), then process damage allocations in oldest deployment order, preserving individual direct-hit boundaries, with deaths committed and reactions checked after the complete group. Each direct hit is a damage event for ward consumption. No retargeting after selection. Apply a target's immunity before wards.
- Damage-based healing uses actual HP removed AFTER prevention and overkill clamping, not printed damage. No damage = no drain heal. If healing target requires injury, select it when that sub-effect begins. Resolve damage reactions before the next written sub-effect; if source dies, remaining source-dependent sub-effects are skipped.

Examples:
- 6 incoming vs HP [2,4,6], no protection: first two die, 6 survives.
- 5 incoming vs HP [2 with Ward 2,4]: spend 2 on Ward, 2 on HP, 1 on next; remaining HP [0,3].
- 5 incoming vs HP [2 full-shielded,4,6]: ignore shielded unit, destroy 4, reduce 6 to 5. Shielded unit survives untouched.
- Guardian newly deployed 3 ATK / 5 HP vs Shadow 2 ATK / 4 HP, no abilities: both attack; resulting HP 3 vs 1. If both attacks are lethal, both die.
- A lane with all targets immune receives zero damage; an incoming pool is discarded and does not consume a lane ward.

## 7. Protection, support and reactions

| Mechanic | Exact V3 behavior |
|---|---|
| Full shield | Character receives no HP damage from any source until current turn ends; non-damage effects and movement still possible. No stacking or extra duration. Follows the character when moving. |
| Ward X | Character-level one-hit mitigation, absorbs up to X from first eligible incoming positive damage event that reaches it; entire Ward is consumed even if incoming damage < X. New Ward on same active character keeps max(existing,new), not sum. Current-turn duration only. |
| Lal Durg | Separate V2 permanent-location once-per-side-per-match ward. Reduce first positive eligible incoming event here by 2 before character Ward. Lane ward is consumed if it prevents the entire event. No expiry until used. |
| Bhashar Alok | Ongoing lane immunity; characters here take no HP damage from any source. Follows current occupancy, not a carried buff. |
| Heal X | Restores up to X missing HP; no overheal, no resurrection. |
| Reinforce X | Increase max HP and current HP by X. Permanent for match; not ordinary healing. |
| Debuff X | Subtract X from Attack this turn, clamp after summing all modifiers. Does not alter printed stats or HP. |
| Drain | Deal direct damage and heal the specified friendly target by actual HP lost (unless a definition specifies a different follow-up). |
| Reaction | Triggers only after a qualifying character survives positive actual HP loss. Mark once-per-match used when queued. |

Precedence: no eligible damage target / immunity -> lane ward -> character ward -> HP loss -> death -> applicable surviving reactions. If a direct target is shielded/immune, neither ward is consumed. If the lane ward absorbs the entire event, no character ward is consumed. Full shield does not remove a stored ward. Prevention from immunity does not consume a finite overflow budget; Ward prevention does. No on-damage reactions from zero HP loss.

**Bonbibi — Sanctuary of the Forest:** 6 E, 0 ATK, 2 HP. On entry heal every current living friendly character here by 1 (including herself; max HP cap), then grant full shield through end of current turn to that same surviving local formation, including herself. Allies arriving later do not automatically gain shield; damage already suffered earlier in this turn is not retroactively prevented. It is possible for Bonbibi or another ally to die before the ability resolves. Not a global shield, not permanent, not a resurrect.

**Chhayaraj — Reign of Shadows:** 6 E, 6 ATK, 2 HP. On entry deal 1 direct damage to every living enemy here using the common-target group rule. Contribute his 6 base ATK if alive at basic combat start. Protection can negate damage. He does not copy Attack or permanently weaken enemies.

**Nishor:** Guardian 2 / Shadow 3 fixed overflow damage, once per match, first time he survives positive HP damage. Queue only once per damage batch. Recheck living status before firing; if killed in meantime skip. If no enemy remains the used reaction is wasted. Resolve using current lane and current targets. Reaction not determined by base Attack and not reactivation. All queued reactions process in ascending original deployment sequence; any chained triggers join deterministic pending queue, with once flags preventing infinite loops.

**Shadow Shakib Sheraan — Dark Grand Entrance:** 5 E, 5 ATK, 5 HP. On his hand-deployment turn, gain +2 ATK this turn if at least two living enemies occupy his location at combat-start. His printed Energy is 5 for costs and location checks.

**Guardian Tahsaan — Celestial Chorus:** 3 E, 2 ATK, 4 HP. On entry, heal every other living ally here by 1. If the formation restored zero actual HP in total, grant Ward 1 to the oldest other living ally here. If no such ally exists, the fallback has no effect. The standard nonstacking Ward and current-turn expiry apply.

## 8. Targeting, timing and movement

- Here = source's current lane at relevant sub-effect. Other = excludes source. Ally/enemy = living friendly/opponent characters incl tokens unless restricted.
- Lowest/highest HP means current HP. Most injured = largest positive (maxHP-currentHP); excludes unwounded. Lowest/highest ATK = current effective Attack, except explicit printed-copy text. Ties use oldest sequence; no random tie.
- Newly deployed = hand-played this turn, not summoned and not an older moved/reactivated ally. Previously deployed = hand origin and deployment turn earlier than current turn, alive. Reactivatable additionally excludes already reactivated/used normal attack.
- Conditions marked combat-start use shared snapshot. Conditions stated entry/end turn use then-current state. Include source in friendly count/score unless written "other". Outnumbered means enemy count > friendly count. At least one enemy means living enemy, not hidden hand card.
- An older card's own deployment-turn conditional ATK bonus does not retrigger merely because it is reactivated. Combat-start effects in the balance sheet are active on the definition's successful hand-deployment turn only.
- Draw from own deck, no fatigue. Draw and movement may have value even after all Energy is spent; no extra play after lock.
- Adjacent lane = immediately left/right. At edges there is one choice. "Adjacent lower friendly score" means choose adjacent lane with lowest friendly HP score (even if higher than current lane). Ties go left. For Shadow Nadir use lowest adjacent enemy score. Choose first, then check capacity; fail if full, no fallback. No destination -> skip. Source departure and destination arrival effects resolve in that order.
- Movement retains HP/max HP, flags, initial sequence, origin, turn, ATK modifiers and protections; no replay of entry or post-play. New unit attacks where it ends up. Older unit does not gain attack eligibility from movement.
- Summon and move capacity = 4 minus living occupants minus unresolved reservations. No displacement. Move/placement into hidden lane permitted. A token is a normal occupant for lane scoring, weakest-first, counts and effects unless explicitly excluded.
- If a sub-effect has no target, skip it; later independent effects may still resolve. Explicit "same target" requires that target remain valid. Conditional bonuses and once caps cannot be bypassed by movement.

## 9. Locations — unchanged V2 baseline

All effects symmetric across factions. Apply only when revealed. Once-per-side flags reset per match, consumed on successful applicable trigger even if result is zero (e.g. draw empty deck). Scheduled T2 events defer to end of T3 if hidden at T2; all other scheduled turns unchanged. Use current living state unless specified common snapshot. Character end-turn triggers precede location end-turn triggers. For simultaneous location effects, choose both sides' targets/amounts from same pre-effect state, commit together, then reactions. V3 protection/targeting rules apply to location damage.

| ID | Location | Ability | Timing / exact effect |
|---|---|---|---|
| TE-L01 | Bonchhaya | Forest Sanctuary | End of every turn: each side heals its most injured surviving character here by 1 HP. |
| TE-L02 | Shonar Teer | Open Horizon | End of turn 6: each side with at least one living character here gives its oldest character +1 maximum and current HP per empty friendly slot (maximum +3). |
| TE-L03 | Padmar Dwar | Gate of Passage | First successful friendly move into this lane per side: moved character gains +2 maximum and current HP. Direct deployment does not count. |
| TE-L04 | Nagar Rekha | Last Train | End of turn 2 (or deferred turn 3): move each side's oldest character here to the next lane right, or left if this is the rightmost lane. Fail for that side if destination is full. |
| TE-L05 | Jadubazar | One More Plate | After the first printed 2-Energy character played here per side resolves its entry step, draw 1 card. Use original placement location. |
| TE-L06 | Bijoy Arena | Crowd Roar | End of turn 4: if both sides have a surviving character here and their HP sums are equal, each side's oldest character gains +2 maximum and current HP. |
| TE-L07 | Golap Durbar | Royal Assembly | End of turn 6: if a side has characters here with at least three distinct printed Energy costs, give its oldest character +3 maximum and current HP. Tokens do not count toward distinct costs. |
| TE-L08 | Lal Durg | Fortress Ward | First positive incoming damage event against each side here: reduce by 2 (minimum 0). Apply before overflow allocation; once per side. |
| TE-L09 | Bhashar Alok | Voice of Memory | Ongoing: characters here cannot take HP damage from any source. Healing, HP increases, movement and non-damage effects remain active. |
| TE-L10 | Nouka Ghat | Ferry Blessing | First successful friendly move out of this lane per side: give the moved character +1 maximum and current HP at its destination. |
| TE-L11 | Nilmoti Dweep | Pearl Shield | First printed 1- or 2-Energy character played here per side gains +2 maximum and current HP immediately on placement, before entry abilities. |
| TE-L12 | Neel Hrod | Lake of Renewal | End of turn 3: each side with at least one surviving character here heals its most injured friendly character at each adjacent location by 2 HP. |
| TE-L13 | Shobuj Bagan | First Harvest | End of turn 2 (or deferred turn 3): each side's lowest-current-HP character here gains +2 maximum and current HP. |
| TE-L14 | Jolbon | Sinking Roots | End of turn 4: each side's highest-current-HP character here takes 1 direct damage per other friendly character here, capped at 3. Select both targets and amounts from the same snapshot. |
| TE-L15 | Meghshikhor | Above the Clouds | Whenever a printed Energy >=5 character is played here, give it +2 Attack this turn immediately on placement, before entry abilities. |
| TE-L16 | Dui Surjo | Twin Sun | End of turns 2 (or deferred turn 3) and 5: each side's oldest character here gains +1 maximum and current HP. First pulse occurs exactly once; second stays on turn 5. |
| TE-L17 | Shila Bihar | Ancient Harmony | End of turn 4: every surviving full-current-HP character here gains +1 maximum and current HP. Evaluate eligibility from a common pre-effect snapshot. |
| TE-L18 | Shomudro Bandar | Supply Convoy | End of turn 4: each side with at least two surviving characters here receives +1 Energy on turn 5 only (6 rather than 5 unless other explicit bonuses apply). |

## 10. Score and victory

HP score = sum of living units' current HP per side per lane. Includes tokens. No ATK, printed HP, prevention, unspent energy or hidden power contributes. Update score after every committed state change; presentation may replay its corresponding historical snapshots.

After all T6 effects and reaction queues, claim each lane by greater HP; equal HP means neutral. More claimed lanes wins (including 1–0 with two neutral lanes); equal claimed counts draw. No total-HP tiebreak. Match result must be computed once, then presented via existing battlefield VICTORY/DEFEAT/DRAW and fade before results screen. Concede uses existing result flow. Animation cannot change outcome.

## 11. Presentation and AI integration

- Keep existing drag/drop deployment and tap/click inspect. Display variant name, energy, Attack, current/max HP and exact faction-specific ability in inspector, deck builder, collection, rules/tutorial and AI views. At compact widths prioritize numeric legibility. Do not leak opponent hidden information.
- Use existing damage/heal sprites only. Full shield: translucent blue/cyan overlay over the whole card, with shield indicator/text; Ward: distinct partial protection icon/outline and amount. Reactivation: visible source spotlight, target pulse/connection and short "Attacks again" label; highlight target in both planning explanation and combat replay as appropriate. Attack debuff, reinforcement, direct hit, draw, move, death and summon use existing CSS/asset effects. Distinguish healing from reinforcement and prevented damage from HP loss. Full-shield and Ward expiry clear appropriate tint/icons.
- Cinematic ability spotlight and card enlargement, dim board except relevant target/source/lane, then return to board. During normal combat, replay left -> middle -> right; show both sides' eligible attackers, mitigation, hit amounts, HP updates, deaths and lane winner. This is visual sequencing only: never run authoritative combat lane-by-lane or side-by-side. Timing, speed, skip, reduced-motion or refresh must not change deterministic state.
- Emit ordered typed events with stable event/instance IDs, faction definition references, source/target lane, phase, ability ID, actual HP changes, prevention kind/amount, effective attack, ward/shield apply/consume/expire, reactivation, scoring and result. Group simultaneous basic deltas under one batch ID; snapshots for playback must agree with the authoritative state.
- The bot uses only own hand and legal public observations; no opponent hand, unrevealed location IDs or private plans. Update heuristic to estimate actual HP, protection, reactivation value, damage caps, lane control, heal eligibility, movements, energy/slots and reaction risks. Bounded deterministic search; no external AI API. Prefer legal useful plays to unnecessary effects on nonexistent targets; no hardcoded faction advantage.

## 12. Migration and test requirements

Recommended sequence for Codex (one bounded phase at a time, preserve playable V2 checkpoint):
1. Inventory actual data/engine/test layout; add faction-keyed catalog and deck migration, without changing art.
2. Extend shared engine with per-character Ward, full shield, reinforcement/drain and reactivation. Preserve simultaneous basic resolver and V2 location mechanics. Unit tests first.
3. Implement faction abilities from companion sheet using shared effect handlers, not duplicated faction engines; remove obsolete V2 hooks (notably Chhayaraj copy, same-turn conditional-only support).
4. Update AI, deck validation, default decks, inspector, collection, tutorial and event presentation. Reuse existing components/VFX/audio.
5. Run focused regression tests, seeded AI simulations and manual desktop/mobile QA; version balance changes after evidence, not silently while implementing.

Minimum acceptance checks:
- Catalog exactly 36 identity IDs, 70 playable definitions, 35 per faction. 34 paired definitions plus exclusive leaders. All costs integer 1–6, all base Attack nonnegative, printed HP positive. Reject wrong-faction leader, duplicate identity and invalid deck size.
- All placements precede entry; initiative alternates; hidden info/locations and reservations validate correctly.
- Old units do not attack unless successful reactivation; buff/move alone doesn't reactivate. Tokens never reactivate. Older eligible unit hits once, follows movement, dies before snapshot -> no attack, dead in simultaneous batch -> still attacks as captured. Expiry resets next turn. No re-entry.
- Shadow Tahsaan selects oldest among equal lowest ATK eligible older allies; his +1 buff and reactivation occur together. Guardian Nahid respects <=2 effective ATK threshold. Already reactivated targets excluded.
- Both opposing pools in all lanes derive from shared snapshot, including lethal reciprocal attacks and zero targets. Weakest HP/tie overflow, direct no-overflow, correct overkill, Ward absorption consumes budget, no negative HP.
- Full shield prevents direct/basic/reaction/location damage; shielded targets skipped on overflow; neither Ward consumed by immunity. Partial Ward consumed once, nonstacking stronger-only, expires. Lane ward precedes unit ward; no target means no consumption. Test Bhashar and Lal Durg with Bonbibi and Chhayaraj.
- Bonbibi heals 1 each living ally here and shields local living allies incl self through T6 final effects, no global effects. Later arrivals unshielded. Pre-ability death, already missing HP, empty lane, direct hit earlier in entry order, movement and protected reaction tests.
- Chhayaraj direct hits across enemy formation from common snapshot; each target Ward applies, no overflow on direct, basic pool separately if alive. No old copy ability.
- Drain based on actual HP lost; reinforce vs heal difference; caps, no resurrection, no healing without target. Nishor one reaction after surviving positive damage. All conditional ATK modifiers use snapshot; Shadow Xefera applies only to eligible enemy attackers incl reactivated; zero Attack clamp after sum.
- Each playable definition has positive/negative/edge test as relevant; all 18 location regression tests (timing, deferral, placement, movement, once flags, T6 scoring). No generic fallback effect missing faction specificity.
- Verify T6 resolution, neutral-lane results, result transition, rematch reset, deterministic seed/replay and no gameplay input during playback. Build/typecheck/lint/tests per actual repository. Mobile drag/drop, inspect and protection visibility; reduced motion and skip same final state.

### Balance validation

The [experiment report](TIN_ELAKA_COMBAT_V3_1_EXPERIMENT_REPORT.md) records isolated tests and the fixed-seed comparisons. The [balance report](TIN_ELAKA_COMBAT_V3_1_BALANCE_REPORT.md) describes the combined candidate and remaining human-playtest cases. Competitive balance remains provisional through Phase 8.9G3.
