# Tin Elaka — Combat V3.1 balance report

The provisional V3.1 candidate is active in normal single-player. **Shadow Shakib Sheraan** is 5 Energy / 5 Attack / 5 HP with Dark Grand Entrance unchanged. **Guardian Tahsaan** is 3 Energy / 2 Attack / 4 HP. Celestial Chorus heals first and gives Ward 1 to the oldest other living ally at his location only when the formation restores no HP.

Chhayaraj and Shadow Muneira retain their V3.0 definitions. Bonbibi, the opposite-faction variants, the remaining character catalog, all 18 locations, the G1 AI and both starter identity lists are preserved. [Exact changelog](TIN_ELAKA_COMBAT_V3_1_CHANGELOG.md)

## Faction and initiative

| Matched schedule | Rules | Matches | Guardian / Shadow / draw | Guardian decided | Shadow decided | Draw rate |
|---|---|---:|---:|---:|---:|---:|
| Original G1 seeds | V3.0 | 1,000 | 517 / 345 / 138 | 60.0% | 40.0% | 13.8% |
| Original G1 seeds | V3.1 | 1,000 | 485 / 381 / 134 | 56.0% | 44.0% | 13.4% |
| Independent G1 seeds | V3.0 | 1,000 | 483 / 380 / 137 | 56.0% | 44.0% | 13.7% |
| Independent G1 seeds | V3.1 | 1,000 | 477 / 410 / 113 | 53.8% | 46.2% | 11.3% |
| Combined | V3.0 | 2,000 | 1,000 / 725 / 275 | 58.0% | 42.0% | 13.8% |
| Combined | V3.1 | 2,000 | 962 / 791 / 247 | 54.9% | 45.1% | 12.4% |

Shadow's matched victory rate including draws improved by 3.6 pp [−0.5, +7.7] on the original schedule and by 3.0 pp [−1.3, +7.3] on the independent schedule. Pooled across the two schedules it improved by 3.3 pp [+0.3, +6.3]. These approximate 95% intervals account for the two initiative orders per seed. Opening initiative won 432/866 and 441/887 decided candidate matches (49.9% and 49.7%). The net Guardian advantage when opening was −0.2 pp [−2.9, +2.5] and +0.6 pp [−2.3, +3.5], respectively.

## Deck strategies

The diverse-deck cohort uses fixed lists generated from the V3.0 catalog. Percentages exclude draws. The individual trial report covers separately curated finisher lists with early-game options.

| Strategy | Guardian original V3.0 → V3.1 | Guardian independent V3.0 → V3.1 | Shadow original V3.0 → V3.1 | Shadow independent V3.0 → V3.1 |
|---|---:|---:|---:|---:|
| Aggressive damage | 63.8% → 47.8% | 40.4% → 42.9% | 32.7% → 32.1% | 50.0% → 45.8% |
| Balanced mixed | 56.0% → 68.6% | 77.4% → 67.9% | 47.1% → 49.1% | 44.9% → 46.3% |
| Defensive protection | 61.5% → 67.9% | 40.7% → 51.0% | 43.5% → 42.3% | 37.3% → 51.9% |
| Healing and sustain | 67.4% → 44.0% | 71.4% → 38.0% | 53.1% → 56.3% | 45.1% → 55.3% |
| High-Energy finishers | 40.0% → 45.5% | 46.9% → 43.4% | 23.4% → 34.1% | 18.8% → 22.4% |
| Low-Energy swarm | 49.0% → 51.0% | 64.6% → 68.6% | 41.3% → 33.3% | 47.1% → 58.0% |
| Reactivation and support | 74.0% → 61.2% | 57.4% → 50.0% | 48.0% → 63.3% | 55.8% → 58.3% |

Shadow high-Energy finishers went from **20/95 to 26/93** decided wins (21.1% → 28.0%). There were 112 scheduled appearances in each condition. This remains the weakest Shadow strategy pooled across both ranges. Guardian healing/sustain fell from 66/95 to 41/100 decided wins (69.5% → 41.0%) and deserves targeted human testing. Guardian still led the original-seed starter cohort, 109 to 66 with 25 draws. Independent starters were split 85 to 87 with 28 draws.

## Deployment and abilities

| Variant | Legally affordable V3.0 → V3.1 | Deployed V3.0 → V3.1 | Wins / losses / draws when deployed V3.0 → V3.1 |
|---|---:|---:|---:|
| Bonbibi | 1,172 → 1,174 | 10 → 12 | 2 / 7 / 1 → 0 / 9 / 3 |
| Chhayaraj | 1,136 → 1,134 | 145 → 149 | 17 / 116 / 12 → 33 / 112 / 4 |
| Shadow Shakib | 411 → 411 | 234 → 360 | 33 / 142 / 59 → 131 / 176 / 53 |
| Guardian Tahsaan | 958 → 958 | 916 → 802 | 489 / 317 / 110 → 413 / 292 / 97 |

Affordability requires the card in hand, enough Energy and a legal open slot. Shakib's deployment rate when affordable rose from 56.9% to 87.6%. He played 302 times on turn five and 58 times on turn six in V3.1. Seven turn-six Shakib plays were multi-card plans and five of those spread across locations. His conditional bonus fired 144 times, up from 114, while allocated basic damage rose from 1,304 to about 1,830 across the greater deployment count.

Tahsaan's no-effect rate fell from 717/916 (78.3%) to 299/802 (37.3%). Actual healing rose from 205 to 258. The fallback granted 251 Ward points and those Wards prevented 103 HP damage. Tahsaan played 175 times on turn five and 312 times on turn six. Chhayaraj's actual direct damage rose from 280 to 295 and allocated basic damage from 753 to 803 across both ranges without a definition change. Bonbibi's cohort is too small to estimate strength. These deployment cohorts describe when the bot used a card, with no causal win claim.

## Final-turn and location effects

| Metric | Original seeds V3.0 → V3.1 | Independent seeds V3.0 → V3.1 |
|---|---:|---:|
| Strict turn-six reversals out of 3,000 locations | 1,858 → 1,758 | 1,868 → 1,789 |
| Neutral-to-controlled gains | 258 → 291 | 250 → 271 |
| Controlled-to-neutral losses | 120 → 124 | 96 → 99 |
| Mean unused Energy, Guardian | 1.614 → 1.597 | 1.750 → 1.716 |
| Mean unused Energy, Shadow | 1.661 → 1.656 | 1.631 → 1.609 |

Strict reversals fell from 62.1% to 59.1% of final-turn location outcomes. Each location below reports Guardian / Shadow / neutral. Results are observed control and depend on deck and board context.

| Location | Original seeds V3.0 → V3.1 | Independent seeds V3.0 → V3.1 |
|---|---:|---:|
| Bhashar Alok | 104/70/18 → 107/69/16 | 94/53/17 → 83/63/18 |
| Lal Durg | 94/61/13 → 86/64/18 | 102/79/5 → 109/72/5 |
| Shila Bihar | 78/62/10 → 81/62/7 | 80/87/7 → 96/77/1 |
| Neel Hrod | 75/70/9 → 74/72/8 | 80/99/3 → 80/93/9 |
| Shomudro Bandar | 65/72/5 → 77/58/7 | 97/74/9 → 78/92/10 |
| Meghshikhor | 93/77/4 → 80/82/12 | 86/66/8 → 77/72/11 |
| Golap Durbar | 92/49/7 → 82/61/5 | 81/85/6 → 91/78/3 |

An unchanged Meghshikhor grants its existing +2 Attack to the experimental 5-Energy cards. Golap Durbar counts 5 as the same printed cost as Hamza and may withhold its diversity bonus. The basic simultaneous pool, movement, reactivation and existing protection interactions remain under the same rules. Results for all 18 locations are in the machine-readable datasets.

## Integrity and final human playtest

The 2,000 full candidate matches had zero integrity failures. The normal-practice catalog reproduced all 24 combined smoke outcomes and the card and location metric rows. All 508 Vitest tests, TypeScript, ESLint and the production build passed. Both full sweeps recorded 12,000 AI decisions each. Original-seed decision timing was 14.17 ms median, 35.05 ms p95 and 59.77 ms maximum. Independent timing was 14.17 ms median, 34.99 ms p95 and 58.65 ms maximum. These headless runs used the same G1 code and finished in 194.83 s and 195.69 s while running together.

In Phase 8.9G3, prioritize Guardian sustain decks, test turn-five Shakib into contested and protected lanes, and compare his output against 5+1 split plans on the final turn. Recheck frail Guardian formations where Tahsaan must choose between healing now and providing a Ward to a full-health oldest ally. Sample both initiative orders and preserve the existing locations during the human test.

| Schedule | Full results | Card metrics | Location metrics |
|---|---|---|---|
| Original G1 seeds | [JSON](TIN_ELAKA_COMBAT_V3_1_REPEATED_SIMULATION_RESULTS.json) | [CSV](TIN_ELAKA_COMBAT_V3_1_REPEATED_CHARACTER_METRICS.csv) | [CSV](TIN_ELAKA_COMBAT_V3_1_REPEATED_LOCATION_METRICS.csv) |
| Independent G1 seeds | [JSON](TIN_ELAKA_COMBAT_V3_1_INDEPENDENT_SIMULATION_RESULTS.json) | [CSV](TIN_ELAKA_COMBAT_V3_1_INDEPENDENT_CHARACTER_METRICS.csv) | [CSV](TIN_ELAKA_COMBAT_V3_1_INDEPENDENT_LOCATION_METRICS.csv) |

[Experiment report](TIN_ELAKA_COMBAT_V3_1_EXPERIMENT_REPORT.md) · [Rulebook](TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md) · [Character balance sheet](TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md)
