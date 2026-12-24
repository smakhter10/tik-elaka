# Tin Elaka — Combat V3.1 targeted experiments

## Method

Each trial used the production resolver and the frozen G1 Normal AI. Each of four 24-match smoke runs passed before screening. Each treatment was then compared with V3.0 on 200 matches drawn from the original G1 schedule and 200 matches with disjoint screening seeds starting at 2510600. Controls were replayed on these small samples to collect turn-five telemetry. The first screening control reproduced every corresponding G1 winner. Both initiative orders used the same decks, lane schedule and seed. The original identities in both starters and all archetype-generated decks stayed fixed within every comparison.

The expensive-card trials also used two separate 80-match cohorts with both heavy cards in the same Shadow deck and five 1- or 2-Energy options. Guardian used its fixed starter. This tests the card changes with available early plays and leaves the original archetype results separate. The repeatable runner is `npx tsx scripts/simulateV31.ts`. Use `--stage individual|curated|smoke|full`, `--seed repeated|screening|independent` and `--experiments control|A|B|C|D|CD`. The matched V3.0 full controls come from the published G1 results.

Match counts below are Guardian wins / Shadow wins / draws. The difference is the change in Shadow victories per 100 scheduled matches, treating draws as non-wins. Intervals are approximate 95% intervals, using differences averaged within each two-initiative seed pair. Deployment-conditioned outcomes are observational. Scripted tests never enter these denominators.

| Arm | Original-seed sample, n=200 | Shadow victory change [95%] | Screening seeds, n=200 | Shadow victory change [95%] |
|---|---:|---:|---:|---:|
| V3.0 control | 109 / 56 / 35 | — | 95 / 85 / 20 | — |
| A — Chhayaraj 5 Energy | 106 / 62 / 32 | +3.0 pp [−2.7, +8.7] | 91 / 87 / 22 | +1.0 pp [−4.2, +6.2] |
| B — Muneira combat-start | 108 / 57 / 35 | +0.5 pp [−1.2, +2.2] | 97 / 83 / 20 | −1.0 pp [−3.0, +1.0] |
| C — Shakib 5 Energy, 5 ATK | 107 / 60 / 33 | +2.0 pp [−1.7, +5.7] | 95 / 82 / 23 | −1.5 pp [−6.2, +3.2] |
| D — Tahsaan 4 HP, Ward fallback | 93 / 71 / 36 | +7.5 pp [+0.6, +14.4] | 74 / 96 / 30 | +5.5 pp [−2.0, +13.0] |

| Curated Shadow deck | Original-seed cohort, n=80 | Shadow victory change [95%] | Screening-seed cohort, n=80 | Shadow victory change [95%] |
|---|---:|---:|---:|---:|
| V3.0 control | 53 / 15 / 12 | — | 47 / 21 / 12 | — |
| A — Chhayaraj | 55 / 17 / 8 | +2.5 pp [−2.4, +7.4] | 47 / 22 / 11 | +1.3 pp [−1.2, +3.7] |
| C — Shakib | 39 / 28 / 13 | +16.3 pp [+5.5, +27.0] | 47 / 24 / 9 | +3.8 pp [−10.5, +18.0] |

## A — Chhayaraj

The two general samples combined had 229 legally affordable matches in each condition. Deployments rose from 31 to 80, with turn-five deployments rising from zero to 60 and turn-six deployments falling from 31 to 20. Actual direct damage rose from 49 to 117 and allocated basic damage from 156 to 385. The legal 5+1 plan passed on turn six and the printed 5 Energy still received Meghshikhor's placement bonus. At Golap Durbar, sharing a printed cost with Hamza can remove one distinct cost. Grouped direct damage, Full Shield, Ward and the 6-ATK basic contribution passed focused tests.

The curated deck moved from 36 to 39 Shadow wins in 160 matches while playing Chhayaraj 28 times, up from five. Cheap distributed alternatives can still win games in which a concentrated glass-cannon play swings a single lane. The evidence supports accessibility, with limited evidence that the lower cost fixes finisher performance. Leave Chhayaraj at 6 Energy. Testing two cheaper Shadow heavies together would make their individual effects harder to attribute and is outside this candidate. Bonbibi stays at her original definition.

## B — Shadow Muneira

The old handler selected the highest-ATK newly deployed living enemy in its entry-time lane, with an oldest-deployment tie-break. A focused fixture confirmed that a reactivated older enemy is correctly ineligible under the original rule. In G1, 211 of 255 no-effect activations across both sweeps had no newly deployed enemy in the lane. In the two screening controls, that was 40 of 46. The remaining cases include newly deployed targets with zero effective Attack or other timing context.

With the experiment, the shared combat-start snapshot correctly included recently moved and reactivated eligible units and excluded inactive units and tokens. Focused tests confirmed it never fired on Muneira's later reactivation. A counterfactual fixture removed one point of actual basic damage when the attack could land, while an overkill fixture dealt identical HP damage with either ability.

Across 71 deployments in each condition, original Dark Command reduced 25 Attack. The combat-start version reduced 26. The original recorded 71 entry activations (46 with no effect). The trial recorded 32 combat-start activations (six with no effect) across 71 combat-start opportunities. Combat-start only emits an activation when it finds a target, which makes activation-conditioned percentages incomparable alone. The gain was one Attack point across the matched samples and the match effect changed sign. Leave the current timing in place. Guardian Muneira stays unchanged.

## C — Shadow Shakib Sheraan

In the general samples he was deployed 68/90 legally affordable matches under V3.0 and 84/90 under the trial. Turn-five deployments rose from two to 70. The curated cohorts showed the same access improvement, from 3 to 92 turn-five deployments. The original curated cohort gained 13 Shadow wins, and the second gained three. That magnitude is uncertain, especially in the screening cohort.

His isolated conditional contribution fell from 8 to 7 ATK. It still reaches 9 at Meghshikhor with two enemies, combining the location's existing +2 with his ability's +2. A 5+1 split is legal on turn six. Golap Durbar uses the lower printed value for distinct-cost counting. Actual allocated basic damage increased from 548 to 593 across the 160 curated matches, with 23 more deployments. Damage per deployment fell from 5.48 to 4.82. Promote C to the combined candidate. Keep Guardian Shakib unchanged.

## D — Guardian Tahsaan

The two controls recorded 135 no-effect activations in 160 deployments (84.4%). The trial recorded 56 in 129 (43.4%). Tahsaan restored 33 actual HP, compared with 25 under V3.0, and granted 40 Ward points, of which 15 prevented HP damage. He was selected less often with 4 printed HP. Guardian's overall wins fell in both screenings. This supports a more useful support effect in exchange for a less durable body.

Tests verified healing multiple allies, using actual healing before the fallback, choosing the oldest other living ally, preserving stronger Ward, expiry and no effect when alone. He gains neither maximum HP nor attack eligibility from the fallback. Promote D to the combined candidate. Shadow Tahsaan's reactivation remains unchanged.

## Combined candidate

C and D passed a 24-match combined smoke run and an 80-match curated interaction check. The curated result was 41 Guardian wins, 25 Shadow wins and 14 draws, compared with 47 / 21 / 12 under V3.0. Shakib had 46 turn-five deployments, matching the C-only arm on those seeds. Tahsaan granted 12 Ward points in the combined check. No integrity failures occurred in screening or the combined check.

The dual-heavy stress fixture verified that A+C would allow one 5-Energy heavy on turn five and the other alongside a 1-Energy play on turn six. Both heavies cannot fit a single ordinary 6-Energy turn. That consecutive burst opportunity and the limited incremental win evidence for A favor retaining C alone for the Shadow curve. The full candidate never used both discounts.

The two full 1,000-match candidate schedules finished 485 / 381 / 134 and 477 / 410 / 113 with zero integrity failures. They used identical schedule entries to the corresponding G1 controls. Shadow finisher decks won 26/93 decided matches against 20/95 under V3.0, while strict final-turn reversals fell from 3,726 to 3,547. The broader candidate maintained the improvements in Shakib's earlier deployment and Tahsaan's ability use. C and D are retained provisionally. A is inconclusive and B is rejected for lack of a consistent practical gain.

Across the 96 individual smoke matches, 2,000 broad screening/control matches, 480 curated screening/control matches, 104 combined screening matches and 2,000 full candidate matches, no integrity failures were detected. The live catalog separately reproduced the combined 24-match smoke run. The recoverable pre-G2 Git checkpoint is `2337d144dd5fcedb9db815c250f43803c6bd09bf` in the session's `tin-elaka-8-9-g2-checkpoint` repository. The V3.0 catalog, engine baseline evidence and G1 artifacts were checked against it.

[Individual and combined screening data](TIN_ELAKA_COMBAT_V3_1_INDIVIDUAL_RESULTS.json) · [Full balance results and metrics](TIN_ELAKA_COMBAT_V3_1_BALANCE_REPORT.md) · [Retained changes](TIN_ELAKA_COMBAT_V3_1_CHANGELOG.md)
