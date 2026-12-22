# Tin Elaka — Provisional Balance Report (Phase 9)

> **Status: proposed / analysis only.** No card, location, starter-deck or rule
> values were changed. The approved JSON definitions and rules remain exactly
> as written in `docs/GAMEPLAY_RULEBOOK.md`. Any tuning below needs explicit
> approval before it is implemented.

## 1. Question & setup

**Question.** With the full engine, 36 Echoes and 18 Locations implemented, is
there evidence of first-turn initiative advantage, side (Guardian/Shadow)
bias, or Echoes/Locations that are disproportionately strong or unused — and
does the Normal heuristic bot clearly outperform a random legal-plan bot?

| Item | Value |
|---|---|
| Engine content version | `1.0.0` (`src/data/index.ts`) |
| Rule version | `1.0.0` |
| Bots | Normal heuristic bot (`src/ai/normalBot.ts`, redacted `PlayerView` only) and Random legal-plan bot (`src/ai/randomBot.ts`); both go through the shared `validatePlan`/`applyCommand` path |
| Active pool | All 36 Echoes and all 18 Locations |
| Starter deck (approved) | TE-027, TE-048, TE-005, TE-054, TE-028, TE-038, TE-051, TE-052, TE-040, TE-042, TE-001, TE-037 |
| Matches per suite | 1,000 (3,000 total) |
| Base seed | `20260101`; per-match seed = `seedBase + matchIndex × 7919 (mod 2^32)`; suites 2 and 3 use `seedBase + 100003` and `+ 200003` (Normal-vs-Random second half `+ 500009`) |
| Replay check | First 25 seeds of each suite (50 for Normal-vs-Random) re-simulated and compared byte-for-byte on final state + event log |
| Exclusions | Human playtests, bot-vs-bot only; no timing/UX data; no card changes |

**Reproduce:**

```bash
npm run sim                      # 1000 matches per suite, writes docs/simulation-results.json
npm run sim -- --matches=2000    # larger batch
npm run sim -- --seed=12345      # different seed schedule
npm run sim -- --json            # machine-readable stdout only
```

Raw per-card and per-location counts are in `docs/simulation-results.json`.
The run is deterministic: repeating `npm run sim` produces identical output.

## 2. Suites & baseline metrics

Three suites isolate different effects:

1. **`normal-mirror-starter`** — Normal vs Normal, identical starter decks.
   Any side bias or initiative effect here is not caused by deck differences.
2. **`normal-vs-random-starter`** — Normal vs Random, Normal side swapped
   every match (500 as Guardian, 500 as Shadow), starter decks. Measures bot
   skill separation, not faction balance.
3. **`normal-mirror-varied-decks`** — Normal vs Normal, seeded random legal
   12-card decks per side each match. Exercises the full pool and looks for
   deck-independent outliers (with the caveat that random decks are not
   curated archetypes).

### 2.1 Outcomes (denominator = all 1,000 matches per suite)

| Suite | Guardian wins | Shadow wins | Draws | Errors |
|---|---|---|---|---|
| normal-mirror-starter | 420 (42.0%) | 378 (37.8%) | 202 (20.2%) | 0 |
| normal-vs-random-starter | 504 (50.4%) | 452 (45.2%) | 44 (4.4%) | 0 |
| normal-mirror-varied-decks | 400 (40.0%) | 384 (38.4%) | 216 (21.6%) | 0 |

All 3,000 matches finished in exactly 6 turns (`avgTurnsPlayed = 6`), with
zero simulation errors and zero replay mismatches.

### 2.2 First-turn initiative

"Starter" = the side that held initiative on turn 1. `starterWins` is out of
all matches; the decided-only figure excludes draws.

| Suite | Starter wins | Starter losses | Starter draws | Starter win % (all) | Starter win % (decided) |
|---|---|---|---|---|---|
| normal-mirror-starter | 375 | 423 | 202 | 37.5% | 46.99% |
| normal-vs-random-starter | 457 | 499 | 44 | 45.7% | 47.80% |
| normal-mirror-varied-decks | 419 | 365 | 216 | 41.9% | 53.44% |

- Initiative was split almost evenly (Guardian started 499 / 507 / 482 of
  1,000), so the schedule itself is not biased.
- With the approved starter deck and equal bots, the turn-1 initiative side is
  slightly **below** 50% of decided games (47.0%) — no evidence of a first-turn
  advantage in the mirror.
- With varied decks the starter is slightly above 50% of decided games (53.4%).
  With n = 784 decided games the 95% interval is roughly ±3.5 percentage points,
  so this is weak evidence at best and is confounded by random deck quality and
  the random assignment of who starts.

### 2.3 Bots: Normal vs Random

| Metric | Value |
|---|---|
| Normal wins | 643 (64.3% of all matches, 67.26% of decided) |
| Random wins | 313 |
| Draws | 44 |
| Errors | 0 |

The Normal bot is clearly stronger than the random legal-plan bot from either
side, which is the intended practice-bot ordering. It is not unbeatable — a
random legal plan still wins about a third of decided games, so the bot is not
reading hidden information and is not playing a solved line.

### 2.4 Lanes, scoring and HP

| Suite | Avg claimed G / S | Neutral lanes (of 3,000) | Guardian lane-win % [L1, L2, L3] | Neutral lane % [L1, L2, L3] |
|---|---|---|---|---|
| normal-mirror-starter | 1.393 / 1.330 | 277 (9.2%) | 46.7 / 47.6 / 45.0 | 10.8 / 6.8 / 10.1 |
| normal-vs-random-starter | 1.505 / 1.425 | 70 (2.3%) | 50.3 / 47.1 / 53.1 | 2.4 / 1.8 / 2.8 |
| normal-mirror-varied-decks | 1.370 / 1.339 | 291 (9.7%) | 44.8 / 46.6 / 45.6 | 11.6 / 5.1 / 12.4 |

- Lane 2 (middle) is the most contested lane in every suite (lowest neutral
  rate, highest average final score: 9.9–10.2 for both sides).
- Average final scores per lane are close between sides (e.g. starter mirror:
  Guardian `[8.63, 9.93, 8.33]`, Shadow `[8.46, 10.05, 8.32]`), and average
  final HP is similarly close.
- Guardian's edge in claimed lanes in the starter mirror (1.39 vs 1.33) is
  small and consistent with the 42.0% vs 37.8% win split; both are within
  sampling noise of a symmetric game at n = 1,000 (≈ ±3 pp).

### 2.5 Activity per match

| Suite | Plays (G / S) | Empty turns (G+S) | Removals | Tokens | Moves | Location triggers | Abilities | Events |
|---|---|---|---|---|---|---|---|---|
| normal-mirror-starter | 14.09 (7.06 / 7.04) | 1.00 | 1.46 | 1.57 | 1.51 | 1.74 | 12.52 | 124.8 |
| normal-vs-random-starter | 14.13 (7.09 / 7.04) | 1.03 | 0.98 | 1.61 | 1.98 | 1.74 | 12.90 | 123.6 |
| normal-mirror-varied-decks | 12.64 (6.33 / 6.31) | 1.94 | 0.59 | 0.48 | 0.99 | 1.63 | 12.19 | 117.5 |

The mirror activity split between Guardian and Shadow is even (within 0.03
plays per match), so neither side is starved of legal plays.

## 3. Echo usage

### 3.1 Starter mirror (only the 12 starter Echoes are in any deck)

| Echo | Cost | Deployments (of 2,000 side-matches) | Matches deployed in (of 1,000) |
|---|---|---|---|
| TE-040 Taskin Tufaan | 4 | 1,778 | 986 |
| TE-048 Polash Rong | 1 | 1,764 | 984 |
| TE-027 Ayman Shikkha | 1 | 1,653 | 970 |
| TE-042 Nishor | 4 | 1,608 | 950 |
| TE-005 Rokeya Noor | 2 | 1,604 | 968 |
| TE-028 Muneira | 2 | 1,583 | 949 |
| TE-054 Ridy Nritya | 2 | 1,366 | 883 |
| TE-052 Pritom Shoor | 3 | 1,265 | 841 |
| TE-051 Partho Bakya | 3 | 603 | 511 |
| TE-038 Jamal Joddha | 3 | 250 | 231 |
| TE-040 Taskin Tufaan | 4 | 1,778 | 986 |
| TE-042 Nishor | 4 | 1,608 | 950 |
| TE-001 Bonbibi | 5 | 17 | 16 |
| TE-037 Hamza Dhrubo | 6 | 602 | 494 |

The 1- and 2-cost starter Echoes are deployed in 88–99% of matches. Among the
expensive cards, TE-001 Bonbibi (cost 5) appears in only 16 matches, while
TE-037 Hamza Dhrubo (cost 6) still appears in 494 — its on-deploy buff is
attractive when it can be afforded.

### 3.2 Varied decks (all 36 Echoes available)

- **36 / 36 Echoes were deployed** at least once.
- Most deployed: TE-033 Raba Jhakanaka (564), TE-028 Muneira (553), TE-040
  Taskin Tufaan (542), TE-039 Rakib Bijoy (536), TE-042 Nishor (536), TE-005
  Rokeya Noor (534), TE-046 Farin Tara (533), TE-004 Pritila (531), TE-027
  Ayman Shikkha (528), TE-020 Tamiraan (526).
- Least deployed: **TE-002 Chhayaraj (1)**, TE-001 Bonbibi (8), TE-022 Chanchal
  Rupa (9), TE-049 Yunus Shunno (40), TE-053 Xefera (46), TE-047 Tisha Jhinuk
  (62), TE-029 Nadir Pathik (178), TE-038 Jamal Joddha (192), TE-050 Nahid
  Shikha (197), TE-017 Tahsaan (222).

Observation: the very lowest deployment counts are all cost 4–6 (Chhayaraj 6,
Bonbibi 5, Chanchal Rupa 4, Yunus Shunno 4, Xefera 4), consistent with the
Normal bot's efficiency heuristic preferring cheaper bodies in a six-turn
horizon rather than proof that the cards are weak. TE-047 Tisha Jhinuk (cost 3,
62 deployments) is the main low-cost outlier worth watching in human
playtests.

## 4. Location usage

All **18 / 18 Locations appeared** in every suite (133–200 appearances each out
of 1,000 matches; each match selects 3 of 18, so ~167 is uniform).

Trigger counts are `LOCATION_TRIGGERED` events and are not directly comparable
across Locations: TE-L02 and TE-L07 are final-scoring bonuses and emit no
trigger event, TE-L08 and TE-L09 are implemented in the damage pipeline and
emit `DAMAGE_PREVENTED` events instead (reported as `preventions` in
`docs/simulation-results.json`), and once-per-side Locations can fire up to
twice per appearance.

| Location | Effect (short) | Appearances / triggers (varied decks) |
|---|---|---|
| TE-L01 Bonchhaya | end-of-turn heal most injured Echo | 149 / 75 (0.50) |
| TE-L02 Shonar Teer | final scoring +1 per empty slot | 161 / 0 (passive) |
| TE-L03 Padmar Dwar | first Echo moved in gains +2 Power | 180 / 45 (0.25) |
| TE-L04 Nagar Rekha | turn-2/3 move oldest Echo to next lane | 169 / 122 (0.72) |
| TE-L05 Jadubazar | first Energy-2 Echo draws 1 after entry | 165 / 295 (1.79) |
| TE-L06 Bijoy Arena | turn-4 buff when lane scores are tied | 165 / 15 (0.09) |
| TE-L07 Golap Durbar | final scoring +3 for 3+ distinct costs | 159 / 0 (passive) |
| TE-L08 Lal Durg | first damage instance −2 per side | 152 / 0 triggers, 138 preventions |
| TE-L09 Bhashar Alok | Echoes here immune to HP damage | 167 / 0 triggers, 85 preventions |
| TE-L10 Nouka Ghat | first Echo moved out gains +1 at destination | 153 / 28 (0.18) |
| TE-L11 Nilmoti Dweep | first Energy 1–2 Echo gains +2 max/current HP | 156 / 292 (1.87) |
| TE-L12 Neel Hrod | turn-3 heal adjacent lanes' most injured Echo | 188 / 11 (0.06) |
| TE-L13 Shobuj Bagan | turn-2/3 buff lowest-HP Echo | 158 / 117 (0.74) |
| TE-L14 Jolbon | turn-4 Power drain from highest-Power Echo | 174 / 58 (0.33) |
| TE-L15 Meghshikhor | Energy 5+ Echo gains +2 Power before entry | 164 / 126 (0.77) |
| TE-L16 Dui Surjo | turn-2/3 and turn-5 +1 Power pulse | 182 / 282 (1.55) |
| TE-L17 Shila Bihar | turn-4 +1 Power to Echoes at full HP | 188 / 112 (0.60) |
| TE-L18 Shomudro Bandar | turn-4 bonus Energy on turn 5 | 170 / 49 (0.29) |

No Location appeared at a skewed rate (all within 133–191 appearances across
the suites, around the uniform 166.7 expectation, consistent with sampling
noise). TE-L02 and TE-L07 showing zero `LOCATION_TRIGGERED` events is by
design (final scoring); TE-L08 and TE-L09 fire via `DAMAGE_PREVENTED` events
(138 and 85 preventions in the varied-deck suite).

## 5. High-impact interactions observed

These were identified from simulation telemetry and unit fixtures; they are
working as specified, not failures:

- **TE-040 Taskin Tufaan (E4) + TE-L15 Meghshikhor**: placement modifiers apply
  before entry abilities (D14); Meghshikhor grants +2 Power to printed Energy
  5+ Echoes such as TE-001 Bonbibi and TE-037 Hamza Dhrubo before their entry
  effect resolves. Taskin Tufaan is separately the most-deployed starter Echo
  (986/1,000 matches in the mirror) thanks to its cheap 5/5 body and ability.
- **TE-048 Polash Rong (E1) + token summoning**: the 1-cost body that summons
  1/1 tokens fills lanes quickly and is a top-2 deployed Echo in every suite;
  its tokens respect reservations and survive to final scoring as 1 Power each.
- **TE-L16 Dui Surjo**: highest `LOCATION_TRIGGERED` volume (1.55–1.84 per
  appearance across suites, including the turn-5 second pulse).
- **TE-L05 Jadubazar / TE-L11 Nilmoti Dweep**: each fires up to twice per
  appearance (once per side) and gives cheap tempo plus a card or HP, making
  them the highest-trigger non-pulse Locations.
- **TE-027 Ayman Shikkha (E1)** is the main reason turn 2 is rarely empty; with
  only two cost-1 Echoes in the starter deck (TE-027, TE-048), turn 1 is a
  forced pass whenever neither is in the opening hand. In the starter mirror
  each side averages 0.48–0.52 empty turns per match.

## 6. Candidate tuning options (proposed only — NOT implemented)

| # | Observation | Candidate option | Expected trade-off / risk |
|---|---|---|---|
| O1 | Turn 1 is often a forced pass with the starter deck (only two 1-cost Echoes) | Add one more low-cost card or adjust starter deck composition | Would need rulebook approval (starter deck is approved content); changes the mirror baseline. Leave unchanged until human playtests confirm turn 1 feels dead. |
| O2 | 20–22% draws in Normal-vs-Normal mirrors | None required; investigate only if human mirror matches also draw that often | Draws come from lane ties under symmetric bots; human asymmetry will likely lower the rate. Do not add tie-breakers without approval. |
| O3 | Slight starter edge in varied decks (53.4% of decided) | No change; re-run a larger paired batch if it persists | Within ~±3.5 pp sampling error and confounded by random deck quality. |
| O4 | High-cost Echoes (TE-002, TE-001, TE-022) rarely deployed by the Normal bot | None; monitor human pick rates in deck builder | Bot heuristic under-values expensive bodies in a 6-turn game; may not reflect human play. Buffing them without data would be premature. |

**Values that should remain unchanged without explicit approval:** all card
stats and abilities, all location effects, the approved starter deck, Energy =
turn number, six-turn length, and the D1–D14 rulings.

## 7. Limitations

- **Bot behaviour**: Normal bot is a bounded heuristic, not an expert; its
  card preferences (e.g. avoiding 5–6 cost Echoes) shape the usage tables.
  Random bot plans are legal but not strategic.
- **Deck selection**: the varied-deck suite uses uniformly random 12-card
  decks, not curated archetypes; side win rates there reflect deck quality
  variance rather than faction strength.
- **Sampling error**: at 1,000 matches, win-rate percentages have a 95%
  interval of roughly ±3 percentage points; smaller differences (like the
  Guardian/Shadow split in the mirror) are not statistically meaningful.
- **No human data**: fun, clarity, perceived fairness and UI confusion require
  real playtests and are not measured here.
- **Scope**: no Resonance, multiplayer, progression or live analytics exist by
  design; this report uses local deterministic simulation only.

## 8. Conclusion

The engine is stable across 3,000 seeded matches (0 errors, 0 replay
mismatches, all matches complete in 6 turns). The Normal bot beats the random
bot 64.3% of the time (67.3% of decided games) from either side. There is no
evidence of a first-turn initiative advantage in the approved starter mirror,
no side bias outside sampling noise, all 36 Echoes and all 18 Locations are
exercised, and the only clear pattern is that the starter deck's two 1-cost
Echoes drive turn-1 passes and that high-cost Echoes are under-deployed by the
bot. No balance changes are proposed for implementation at this time; O1–O4
are recorded for human playtest follow-up.
