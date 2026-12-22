# Tin Elaka: The Shadow War — Combat V2 Rulebook and Balance Sheet

**Season:** One — The Awakening  
**Rules version:** 2.0  
**Balance version:** 2.0 initial playtest pass  
**Status:** Combat rules agreed; card and location balance values are the agreed starting point, not yet validated by simulations or human playtests.

## 1. Authority and scope

This document is the canonical Combat V2 implementation specification. It supersedes the old Power-based scoring, ability-only combat, and affected timing/ability rules in the Season One Gameplay Rulebook v1.0, Character Design Bible v0.2, and Location Design Bible v0.1.

Preserve the original 36 character identities, 18 locations, stable IDs, lore, artwork, visual variants, faction identity, 12-card deck structure and minimal battlefield UI. Do not regenerate or rename artworks. Guardian (Alokjoti) and Shadow (Chhayabahini) use the same mechanical definitions; visual differences are cosmetic. This is a mechanical revision, not a redesign.

The existing playable v1 build must be preserved via a Git checkpoint before migration. Implement independently of TIN_ELAKA_VFX_UX_SPEC.md; that companion describes the two existing sprites and CSS-only feedback. Engine rules must never depend on presentation timing.

## 2. Match configuration

| Parameter | Rule |
|---|---|
| Match length | 6 turns |
| Players | Two opposing sides; local practice opponent initially |
| Character pool | 36 identities available to both factions |
| Deck size | 12 distinct character IDs; no duplicates in one deck |
| Starting hand | 4 cards from independently shuffled decks |
| Draw | 1 card at preparation on turns 2–6; no fatigue when deck is empty |
| Mulligan / hand cap | No mulligan; no cap beyond available cards |
| Energy | Turn number, 1–6, plus explicit bonus for that turn |
| Energy carryover | None |
| Locations | 3 distinct locations chosen uniformly from the active pool of 18 |
| Location placement/reveal | Randomize physical positions and separately randomize reveal order |
| Location reveals | One at the beginning of turns 1, 2, 3 |
| Slots | 4 characters per side per location; 24 total |
| Hidden locations | Playable and traversable, with no active location modifiers until reveal |
| Initiative | Random at match start; alternates every turn; visible during planning |
| Basic attacks | Only characters deployed from the hand on the current turn |
| Combat | Per-location simultaneous incoming attack pools, weakest-first overflow |
| Score | Sum of current HP of surviving characters on that side at the location |
| Match winner | Side controlling more locations at final scoring; equal counts = draw |

Practice can remain untimed by default with the original optional 25-second planning timer. If enabled, timeout commits the latest valid plan or passes. The timer never runs during resolution. Concede ends the match immediately with an opponent victory. No other early finish condition. Starting another match resets all flags, counters, stats, reservations and pending state.

## 3. Card statistics and state

Every printed definition contains stable ID, name, Energy, base Attack, base HP, ability definition and existing artwork mappings.

- **Energy (E):** integer cost paid at commit.
- **Attack (ATK):** normal deployment-turn damage contribution. This replaces old Power. Attack never directly contributes to a location score.
- **HP:** current durability and score contribution. At deployment, current HP and maximum HP equal printed HP, before applicable modifiers.
- A living card has 1 or more HP; at zero it is immediately removed from the authoritative board.
- Healing restores HP up to current maximum HP only. Maximum HP bonuses increase maximum and current HP equally, preserving missing HP.
- Additive Attack buffs/debuffs expire at end of the current turn unless explicitly stated otherwise. Clamp effective Attack to zero or greater after summing modifiers.
- A card with positive Attack that is not eligible to perform a normal attack contributes zero to its side's basic pool. Printed Attack remains visible independently of attack eligibility.
- Every instance needs a unique instance ID, side/owner, current location and slot, deployment sequence, deployment turn, current/max HP, current Attack modifiers, origin (hand or summon) and ability-use flags. Stable identity IDs must not be renumbered.
- Blank Echo token: 0 ATK, 1 HP, no printed Energy cost, no entry ability, no basic attack, no deck identity. Counts as a friendly character and contributes HP while alive. Tokens occupy a normal slot; no resurrection.

## 4. Complete turn sequence

### 4.1 Reveal and prepare

1. Reveal one location on turns 1–3. Enable its effects only from reveal onward; never apply historical play/movement events retrospectively.
2. Set available Energy to current turn number plus this turn's explicit bonus. Clear expired bonuses.
3. Draw one card for each side on turns 2–6 if possible.

### 4.2 Plan and commit

4. Both players privately choose zero or more distinct hand-card instances, a lane for each, and a deployment order.
5. Validate Energy spend and available slots using the planning-start board. Every committed destination reserves one slot; dead units or future moves cannot be assumed during planning.
6. Allow undo and reorder before locking. An empty plan is a pass and does not end the match. No cards may be added after commit.
7. When both plans are locked, spend Energy and move planned cards into pending deployment; do not reveal the opponent's plan before resolution.

### 4.3 Deployment

8. Place all committed cards before resolving entry abilities. Alternate one placement from the initiative side and one from the other side; after a queue is exhausted, place the remaining cards in that queue's order.
9. For each placement, release its reservation, occupy the first free physical slot, assign a monotonically increasing deployment sequence, set printed stats and deployment turn, and apply active placement modifiers (e.g. Pearl Shield, Above the Clouds).
10. Preserve the ordered list of successful hand placements and their original placement lanes for entry/post-play triggers.

### 4.4 Entry abilities and post-play effects

11. Process successful placements in deployment-sequence order. Both players' new cards are already on the board.
12. Resolve a placed character's entry ability if it is still living. Read multi-effect abilities in written order; select each target when its sub-effect begins, using then-current board state.
13. Resolve the original lane's associated post-play trigger (e.g. Jadubazar) after the relevant entry slot in the sequence. A successful original placement counts even if the character moved or was destroyed before that trigger. A summoned token and a movement are neither a new play nor a new entry.
14. Resolve resulting damage reactions before proceeding to the next ability/trigger.

### 4.5 Automatic combat

15. After all entry and post-play effects and reactions, capture a shared pre-basic-combat snapshot of all three lanes.
16. Calculate conditional Attack bonuses from that snapshot. Card eligibility and current lane are determined at this moment.
17. For each side in each lane, sum effective Attack over eligible living characters placed from the hand this turn.
18. Compute both sides' incoming damage, prevention consumption, and overflow allocations from the same snapshot (see Sections 5–7).
19. Apply all basic-combat deltas and both sides' deaths together. A newly deployed unit alive in the snapshot contributes its attack even if it is killed by the simultaneous opponent pool.
20. Resolve eligible damage reactions only after the simultaneous basic batch has committed. No existing unit retaliates automatically unless its ability authorizes it.

### 4.6 End of turn and advance

21. Resolve living characters' end-turn abilities in ascending deployment sequence; use current board state at each trigger.
22. Resolve active scheduled and recurring location end-turn effects left-to-right. For each location, select both sides' targets from the same pre-effect snapshot and apply simultaneous deltas where applicable. Resolve reactions before the next location.
23. On turn 6, finish all end-turn and final-turn location effects before scoring the match.
24. Otherwise clear current-turn Attack modifiers, clear unspent Energy and advance the turn; alternate initiative. Nothing attacks between turns.

## 5. Deployment-only attack eligibility

- A character deployed from the hand this turn and alive when basic combat starts attacks once. Do not make the player manually choose attack targets.
- Characters already present from previous turns do not participate in normal attacks.
- An empty opposing lane wastes incoming Attack. Damage is not stored or sent to another location.
- Newly deployed characters moved by an entry ability attack at their final location if still alive.
- Previously deployed characters moved during this turn do not gain normal attack eligibility.
- A summoned token contributes HP only. A draw has no combat effect until played during a future plan.
- A character destroyed before the basic snapshot does not contribute its basic Attack.
- Conditional Attack boosts and debuffs modify the pool; they do not independently trigger an attack or cause an older unit to reattack.
- Special reaction attacks (e.g. Nishor's Second Act) are independent of normal attack eligibility.

### Attack modifier ordering

Use the character's printed Attack as its starting value. An entry copy effect changes the current-turn Attack baseline only as described. Chhayaraj copies the highest currently effective enemy Attack visible at that entry step, never reduces his own Attack and caps the copied value at 8; Chanchal copies the highest printed Attack of a different friendly character only if greater than his own printed Attack. They do not recursively copy future combat-stage bonuses. For simultaneous combat, apply applicable combat-stage conditions to the completed entry-stage Attack state, calculate additive modifiers together, and clamp only the resulting effective Attack to >=0. Copy caps limit only the copied value; later separate bonuses can exceed that cap.

Examples:
- Pritom: 2 printed ATK + 4 if at least two other allies at snapshot = 6 ATK.
- Pritom with the same condition and a -2 entry debuff = 4 ATK.
- A character already deployed on a previous turn contributes 0 basic damage, regardless of its displayed printed ATK.

## 6. Weakest-first overflow

For each incoming basic/explicit overflow attack:

1. If no living enemy in the target lane or incoming amount is zero, do nothing and discard the pool.
2. Apply active damage prevention/reduction to the incoming event.
3. Sort living enemy characters by **current HP ascending**, then **deployment sequence ascending** for ties. Ignore removed units.
4. Allocate min(remaining damage, target current HP) to each target in sequence; subtract that amount from remaining damage.
5. If a target reaches zero HP, its remaining score becomes zero and it is removed. Continue to the next weakest target while damage remains.
6. Discard damage left after all enemies are gone.

Example: incoming ATK 6 versus [2, 4, 6] current HP yields [0, 0, 6], actual damage 6, surviving score 6. Incoming 15 versus the same formation yields all three destroyed, actual damage 12, unused damage 3.

**Simultaneous example:** Guardian places a 3 ATK / 5 HP character and Shadow places a 2 ATK / 4 HP character in an initially empty lane. Each hits the other once. Result: Guardian 3 HP, Shadow 1 HP. If both attacks were lethal, both would be removed, because each was alive at the shared combat snapshot.

Direct targeted damage applies only to its specified target and never overflows unless the ability explicitly says so. Direct abilities may kill a character before basic combat; they are not automatically simultaneous with the basic attack or with all other entry abilities.

## 7. Prevention, reactions, healing and death

- **Full immunity (Bhashar Alok):** HP damage from any source is prevented while the target occupies the protected location. No overflow or normal attack damage is applied there; no damage reactions trigger from zero actual damage.
- **Lal Durg ward:** the first positive incoming damage event per defending side while active is reduced by 2 (floor 0). A pooled basic attack or a single overflow reaction is one event; a direct damage action is one event. Reduce the pool before distributing it; consume the ward even when this makes damage zero. Do not consume on an attack into an empty lane or a zero-damage event.
- HP cannot become negative. Remove dead units immediately when that batch commits; do not process their future entry/end-turn/reaction actions unless a specific rule explicitly allows it. No resurrection.
- Trigger surviving units' applicable on-damage abilities only for positive actual HP loss. Mark once-per-match reactions consumed when triggered.
- Basic damage reactions are checked after the full simultaneous basic batch. For a simultaneous location batch, check after both sides are applied. For direct entry damage, check after its own event.
- Resolve queued reactions deterministically in ascending deployment sequence. Check that the reacting unit remains alive when its reaction is processed. A reaction can trigger another valid reaction; consumed one-time flags prevent loops. Do not repeat a reaction because of multiple damage packets from the same batch.
- Nishor's reaction is a fixed 2-damage overflow event to enemies in his current lane, not his displayed base Attack and not a reactivation of the full basic pool. If no opponent remains, the consumed reaction does nothing.
- Restore actual missing HP only. For a full-health target, ordinary healing is zero. Maximum-HP gains are not ordinary healing, and can work on full-health units. No implicit healing from Attack modifiers.

## 8. Shared target and movement conventions

- "Here" = the character's current location when the relevant ability/effect starts.
- "Ally" and "enemy" include living tokens unless the text requires a printed Energy, hand deployment, identity or another predicate. "Other" excludes the source.
- "Newly deployed" = living hand-deployed character placed in the current turn; excludes summons and older characters that move.
- Highest/lowest current HP or Attack uses the named statistic. Oldest/newest uses initial deployment sequence, retained when moving.
- "Most injured" means greatest missing HP among wounded characters (max HP minus current HP). Full-health units are not valid for wounded-only targeting.
- Equal targets use oldest deployment unless the text says newest; adjacent lower friendly score uses current HP sum and left wins ties.
- Where a move selects a lane by score, select the lowest-score adjacent lane before checking capacity; if full, fail without fallback. Right-only movement at the rightmost lane fails unless that rule explicitly says to move left.
- Movement preserves health, max HP, Attack modifiers, deployment sequence, turn and flags; does not replay entry, placement or play-only effects. Resolve origin departure location effects before destination arrival effects.
- Capacity for movement and summons is four minus living occupants minus unresolved reservations. Never displace an existing card. No valid target/destination means skip the relevant effect, with no automatic substitute or refund.
- For grouping/conditional combat effects, count all living occupants in the named lane using the shared combat snapshot.

## 9. Scoring, victory, and neutral lanes

At every stable board state, lane score = sum of current HP of all living friendly occupants, including tokens. Attack, unused Energy, printed HP, damage dealt elsewhere, and card count are not score components.

Example: HP [2,4,1] gives a score of 7. Incoming actual damage 4 leaves 3 total HP, regardless of which characters survive.

After turn 6 combat and all end-turn/final-turn triggers:
- Compare lane HP sums. Greater HP claims the lane; equal values (including 0–0) leave it neutral.
- Compare claimed-location counts. Higher count wins, including 1–0 when two locations are neutral. Equal counts are a draw.
- No Attack tiebreak, hidden score bonus, aggregate HP tiebreak, initiative tiebreak or random winner.
- Shonar Teer and Golap Durbar bonuses alter real HP, not an invisible score modifier.

## 10. Character balance v2.0 — all 36 identities

Stats below are the previously agreed first balance pass. They apply to both Guardian and Shadow visuals. All IDs are preserved from the Character Bible. E = Energy; ATK = base Attack; HP = printed/max HP at deployment before modifiers. All entry Attack modifiers apply for the deployment turn only.

### Mythological leaders (2)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-001 | Bonbibi | 5 | 3 | 7 | **Forest's Blessing:** On entry, heal every other ally here by 2 HP. |
| TE-002 | Chhayaraj | 6 | 5 | 7 | **Reflection Curse:** On entry, copy the highest current Attack among enemies here, capped at 8 for this ability. Never reduce own Attack. |

### Historical legends (4)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-005 | Rokeya Noor | 2 | 1 | 4 | **Dream Archive:** On entry, draw 1 card. |
| TE-006 | Nazrul Agni | 4 | 4 | 5 | **Rebel Verse:** Gain +3 Attack this turn if the friendly location score is lower than the opponent's when basic combat begins. Includes self in friendly score. |
| TE-004 | Pritila | 3 | 3 | 3 | **Break the Siege:** On entry, deal 2 direct damage to the enemy with highest current HP here. |
| TE-009 | Lalon Fakir | 2 | 1 | 3 | **Song of Return:** On entry, heal the most injured other ally here by 3 HP. |

### Football (4)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-037 | Hamza Dhrubo | 6 | 4 | 8 | **Midfield Dominion:** On entry, give every other ally here +2 maximum and current HP. |
| TE-038 | Jamal Joddha | 3 | 2 | 5 | **Through Pass:** On entry, move the oldest other ally here to the adjacent location with the lower friendly HP score, if space exists. |
| TE-021 | Sabina Shikha | 3 | 3 | 4 | **Swift Passage:** On entry, move the oldest other ally here one location to the right, if space exists. |
| TE-039 | Rakib Bijoy | 2 | 2 | 2 | **Breakaway:** Gain +2 Attack this turn if enemies outnumber the entire friendly formation here (including self) when combat begins. |

### Cricket (4)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-018 | Shakiraan | 4 | 3 | 5 | **All-Round Strike:** On entry, deal 2 direct damage to the highest-HP enemy here, then heal the most injured other ally here by 2 HP. Either sub-effect may succeed independently. |
| TE-020 | Tamiraan | 3 | 3 | 4 | **Opening Drive:** Gain +2 Attack this turn if he is the only friendly character here when combat begins. |
| TE-040 | Taskin Tufaan | 4 | 4 | 5 | **Thunder Delivery:** Gain +2 Attack this turn if at least two enemies occupy this location when combat begins. |
| TE-041 | Fizaan | 3 | 2 | 4 | **River Cutter:** On entry, reduce the highest-Attack newly deployed enemy here by 2 Attack this turn and deal 1 direct damage to that same target. |

### Film and television (9)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-022 | Chanchal Rupa | 4 | 3 | 5 | **Many Faces:** On entry, copy the highest printed Attack of another ally here if it exceeds his own printed Attack. |
| TE-024 | Moshar Rosh | 2 | 1 | 3 | **Perfect Timing:** On entry, reduce the highest-Attack newly deployed enemy here by 2 Attack this turn. |
| TE-042 | Nishor | 4 | 3 | 6 | **Second Act:** First time he takes positive HP damage and survives, launch a separate 2-damage overflow attack at his current location. Once per match. |
| TE-043 | Apurvayan | 3 | 2 | 4 | **Thread of Trust:** On entry, heal the most injured friendly character at each adjacent location by 2 HP. |
| TE-044 | Shakib Sheraan | 6 | 6 | 7 | **Grand Entrance:** On entry, give the oldest other ally here +1 maximum and current HP. Gain +2 Attack this turn if an enemy is present when combat begins. |
| TE-045 | Mehza Noor | 3 | 2 | 4 | **Moon Veil:** On entry, give the lowest-HP other ally here +3 maximum and current HP. |
| TE-046 | Farin Tara | 2 | 1 | 4 | **Star Passage:** On entry, draw 1 card if an ally occupies an adjacent location. |
| TE-047 | Tisha Jhinuk | 3 | 2 | 4 | **Jewel Chorus:** At each end of turn, gain +1 maximum and current HP if another ally is here. Maximum three gains per match. |
| TE-048 | Polash Rong | 1 | 1 | 1 | **Para Performance:** On entry, summon a 0-Attack / 1-HP Blank Echo here if space exists. |

### Public life (3)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-049 | Yunus Shunno | 4 | 2 | 6 | **Seed of Renewal:** On entry, give the lowest-HP ally at each other location +1 maximum and current HP, then heal that same ally by 1 HP. |
| TE-050 | Nahid Shikha | 3 | 2 | 4 | **Gathering Call:** On entry, each other newly deployed ally here gains +1 Attack this turn. Gain +1 Attack yourself if at least two other allies are present at entry. |
| TE-051 | Partho Bakya | 3 | 2 | 5 | **Council Accord:** On entry, give the lowest-HP other ally here +1 maximum and current HP, then heal that same ally by 1 HP. |

### Music and dance (4)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-017 | Tahsaan | 3 | 2 | 5 | **Celestial Chorus:** On entry, heal every other ally here by 1 HP. |
| TE-052 | Pritom Shoor | 3 | 2 | 4 | **Beat Surge:** Gain +4 Attack this turn if at least two other allies occupy this location when combat begins. |
| TE-053 | Xefera | 4 | 3 | 5 | **Prism Frequency:** On entry, reduce every newly deployed enemy here by 1 Attack this turn. |
| TE-054 | Ridy Nritya | 2 | 1 | 3 | **Step of Light:** On entry, move yourself to the adjacent location with the lower friendly HP score, if space exists. Gain +1 Attack this turn if the move succeeds. |

### Digital creators (6)

| ID | Character | E | ATK | HP | Ability |
|---|---|---:|---:|---:|---|
| TE-031 | Rafsaan Bhoj | 2 | 1 | 3 | **Bhoj Break:** On entry, give the most injured other ally here +1 maximum and current HP, then heal that same ally by 2 HP. Requires a wounded ally; otherwise skip both effects. |
| TE-029 | Nadir Pathik | 3 | 3 | 4 | **Hidden Route:** On entry, move yourself to the adjacent location with the lower friendly HP score, if space exists. |
| TE-027 | Ayman Shikkha | 1 | 1 | 2 | **Quick Lesson:** On entry, draw 1 card. |
| TE-028 | Muneira | 2 | 1 | 4 | **Clear Command:** On entry, give the oldest other newly deployed ally here +2 Attack this turn. |
| TE-032 | Prottoy Natok | 3 | 2 | 4 | **Plot Twist:** On entry, reduce the newest newly deployed enemy here by 3 Attack this turn. |
| TE-033 | Raba Jhakanaka | 2 | 2 | 3 | **Punchline:** On entry, give the lowest-HP other ally here +2 maximum and current HP if an enemy is present. |

**Count: 2 + 4 + 4 + 4 + 9 + 3 + 4 + 6 = 36.** Blank Echo is not a collectible identity.

## 11. Location balance v2.0 — all 18 locations

Retain IDs, names, visual designs and artwork. All effects apply equally to both factions and operate only after reveal. Once-per-side flags reset per match and are consumed upon the relevant successful trigger, even when later result is zero (e.g. a draw from an empty deck). Turn-2 events are deferred to end of turn 3 when the location would otherwise be concealed. All other scheduled turn numbers stay fixed.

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

**Count: 18.** No location modifies the score independently of actual card HP.

## 12. Recommended symmetrical starter deck (12 cards)

| ID | Character | E | ATK | HP | Role |
|---|---|---:|---:|---:|---|
| TE-027 | Ayman Shikkha | 1 | 1 | 2 | Card draw |
| TE-048 | Polash Rong | 1 | 1 | 1 | Summon |
| TE-031 | Rafsaan Bhoj | 2 | 1 | 3 | Healing |
| TE-039 | Rakib Bijoy | 2 | 2 | 2 | Conditional offense |
| TE-054 | Ridy Nritya | 2 | 1 | 3 | Movement |
| TE-017 | Tahsaan | 3 | 2 | 5 | Team support |
| TE-052 | Pritom Shoor | 3 | 2 | 4 | Combo attack |
| TE-032 | Prottoy Natok | 3 | 2 | 4 | Disruption |
| TE-042 | Nishor | 4 | 3 | 6 | Reaction attack |
| TE-040 | Taskin Tufaan | 4 | 4 | 5 | Damage |
| TE-001 | Bonbibi | 5 | 3 | 7 | Team healing |
| TE-037 | Hamza Dhrubo | 6 | 4 | 8 | Team HP |

Energy distribution: 1×2, 2×3, 3×3, 4×2, 5×1, 6×1. Total printed Energy 36; average 3.0. Total printed HP 50 (not an opening score); total base ATK 26. Separate each player's match instances and shuffles.

## 13. Engine and AI migration requirements

- Preserve the existing working architecture. Maintain a pure deterministic rules engine with seeded random setup; React and VFX consume authorized events/projections only.
- Migrate old printed Power/basePower and score consumers to Attack/baseAttack and HP-based score without silently mixing old and new mechanics. Version saved deck/settings data as needed, preserve stable card IDs and art paths. Do not treat a previous save's character stat cache as authoritative.
- Use one legal-plan validator for human and bot; retain hidden information boundaries. Bot only sees its own hand, public board, revealed location effects and eligible plans. It must not access opponent plan, hand identities, hidden location IDs or private seed.
- Update heuristic to evaluate projected surviving HP, lane wins/ties, overflow damage, mitigation, healing, formation conditions, reaction risk, movement and Energy efficiency rather than old Power accumulation. Use bounded search and deterministic tie-breaking. No external AI API in practice gameplay.
- Emit events for deployment, ability, pool attack, actual damage/prevention, heal, max-HP change, Attack modifier, movement, summon, death, draw, Energy bonus, reveal, score and result. Include stable instance/event IDs and actual amounts; hide private opponent information.
- Do not use the full engine state as client/UI debug output. Animations may consume snapshots, but must not mutate rules or affect outcomes.
- Preserve original card art, fonts, backgrounds, menus, and VFX testing screen. Only update displayed stat semantics and gameplay UI as required; follow the companion VFX/UX spec.

## 14. Implementation order — small verified phases

This is a reference document, not a request to implement every section in one OpenCode session.

1. Checkpoint existing playable version and document actual source layout. Finish in-progress isolated VFX testing separately.
2. Add Combat V2 data contracts, stable-ID definitions, starter deck and HP scoring. Keep the project buildable; do not expose a partially migrated incomplete ruleset as a finished mode.
3. Implement all-placement-first timing, deployment-only eligibility, simultaneous overflow pools, protection, death and reaction resolver. Add engine tests.
4. Migrate character abilities in small role/category batches, with a targeted test for each definition.
5. Migrate location effects in small batches, including hidden reveal/timing and once-per-side flags.
6. Update AI, inspector/rules text, score display and game results. Connect VFX event presentation using the existing two sprite sheets and CSS-only effects.
7. Run seeded simulations and desktop/mobile playtests. Tune balance only after examining results; record versioned changes rather than silently editing stats. Keep checkpoints and update project context/progress.

## 15. Acceptance tests and balance review

### Exact mechanics

- [ ] Empty-lane deployment wastes basic damage but retains HP contribution.
- [ ] Old cards never perform normal attacks, even after being moved or buffed.
- [ ] Summon occupies a slot, contributes 1 HP and performs no basic attack.
- [ ] Both sides deploy before entry abilities and basic combat; initiative alternates correctly.
- [ ] Newly placed unit killed by direct entry damage contributes no basic damage; a unit killed in simultaneous combat still contributes its snapshotted attack.
- [ ] 6 damage into [2,4,6] leaves only 6 HP; 15 damage destroys all, discards 3; equal HP chooses oldest first.
- [ ] Multiple hand-deployed attackers form one lane pool; no cross-lane spill, no carryover.
- [ ] Guardian 3ATK/5HP vs Shadow 2ATK/4HP yields 3–1 HP. Mutual lethal results remove both.
- [ ] Attack boost/debuff arithmetic and conditions use intended timing; Pritom +4 requires at least two other allies.
- [ ] Both factions use identical stats and effects.
- [ ] Ward reduces first positive pool/direct event by 2, consumed even on complete prevention, not on empty lane/zero amount.
- [ ] Sanctuary prevents all HP damage; no Nishor reaction from prevented hits.
- [ ] Nishor fires exactly once after surviving positive damage, can react on a later turn, and cannot create infinite chains.
- [ ] Direct damage does not overflow; healing clamps at max; max-HP gains update both values; no resurrection.
- [ ] Movement retains stats/flags/sequence, cannot enter full lane, does not re-trigger entry or grant normal attack to older unit.
- [ ] Entry/post-play triggers count origin correctly even after movement/death; reservation and slot constraints enforced.
- [ ] Validate all 36 character abilities and all 18 location abilities with specific scenarios.
- [ ] Hidden locations have no effects or leaks; turn-2 deferred triggers run exactly once.
- [ ] Per-side counters remain independent; tokens cannot satisfy printed-cost predicates.
- [ ] Location score always equals current HP sum; final-turn location additions are real HP changes.
- [ ] Equal HP yields neutral lane; 1–0 victory with two neutral lanes; 1–1/0–0 draw.
- [ ] All turn-6 effects resolve before result; reset/rematch reproduces seeded setup without state leaks.
- [ ] UI events match engine outcomes, animation skip/reduced motion cannot change result, and existing render/interaction remains functional.

### Balance tests

Run at least 1,000 seeded AI-versus-AI matches after full implementation. Use symmetrical starter-deck matches first, then diverse legal 12-card decks and location combinations. Track win/draw rates, initial initiative advantage, turn of deployments, actual damage/overkill, HP healed, deaths, turn-6 flips, per-character play/win rates, location selection/impact and match duration. Human playtests should assess clarity, fairness, suspense and replay intent.

Prioritize these risks:
- Pritom's conditional 6 ATK for 3 Energy and other burst combinations.
- Turn-6 flips and Shakib Sheraan's potential 8 Attack.
- Healing and max-HP stacking (Bonbibi, Hamza, Mehza and sustain locations).
- Cheap deployments/swarm formations versus costly attackers.
- Entry damage priority before simultaneous basic combat.
- Sanctuary and ward effectiveness, especially Bhashar Alok.
- Whether avoid-combat strategies outperform contested play.

No claim of final competitive balance is made until those results are reviewed.

## 16. Decisions, clarifications and provenance

- This is the consolidated version of the agreed chat design, not a change to the previous 36/18 proposed numeric values.
- Implementation clarifications added where earlier conversation was underspecified: apply placement modifiers on placement; resolve original-lane post-play triggers after each entry step even if the deployed unit has moved/died; combine simultaneous basic combat across lanes before reactions; process reaction queue in deployment order; distinguish current-turn copy baseline from later conditional Attack modifiers. These preserve the intended deployment-only and simultaneous basic rules, but should be reviewed as implementation defaults.
- Full immunity and partial ward are separate game states; display them differently per the VFX/UX specification.
- Starter deck totals are recomputed from the actual listed stats; total HP is 50, correcting the earlier chat's 46.
- Stable IDs and original feature context were taken from Season One Gameplay Rulebook v1.0, Character Design Bible v0.2, and Location Design Bible v0.1. The Combat V2 chat decisions take precedence over earlier mechanical descriptions.
- This specification has not modified the live project or executed gameplay simulation. Stats are ready for migration and testing, not proven balanced.
