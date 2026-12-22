# Tin Elaka — Gameplay Rulebook v1.0

Season One — The Awakening; rules v1.0 (prototype design)

**Implementation source of truth.** Read [TECHNICAL_ARCHITECTURE.md](./TECHNICAL_ARCHITECTURE.md) alongside this document. The appendices embed the full playable roster and location rules; no Word files are required to implement mechanics. Visuals, Resonance and online play are deferred. Balance is provisional; do not change mechanics without documenting and approving the change.

A quick, strategic two-player card battle in a mythical Bangladesh. Alokjoti and Chhayabahini fight for control of three locations. Chhayaraj’s copies explain why both sides share the same 36 Echo identities.

## Approved decisions

**Combat:** Ability-based damage, protection, movement and support; no automatic or manually commanded basic attacks.

**Match:** Six turns. One location emerges from the shadow mist at the beginning of each of turns 1, 2 and 3. Resonance is deferred until core gameplay has been tested.

**Design authority:** This rulebook confirms the shared working assumptions in Character Bible v0.2 and overrides the all-at-once reveal rule and affected timing in Location Bible v0.1. Their individual card/location effects apply unless clarified here. Roster, stats and effect balance remain subject to testing.

## Match setup

**Deck:** Each side chooses 12 distinct identities from the 36-character pool. No duplicate identity in one deck. Both sides may use the same deck; faction skins have identical mechanics. All 36 are accessible during the prototype.

**Cards:** Independently shuffle each deck; deal four cards privately. Draw one more at the start of turns 2–6. Additional draws come from abilities. Empty deck means no draw; no discard or fatigue penalty. No hand cap beyond the 12-card deck, no mulligan.

**Board:** Three distinct locations sampled uniformly without replacement from the active pool. Shuffle their physical positions and separately randomize reveal order. Four Echo slots per side per location; 24 total board slots. All three lanes allow play and movement even when concealed.

**Initiative:** Randomly select the starting side using the match seed, then alternate initiative on every turn. Both players see initiative before planning. It does not depend on the score.

**Goal:** Control at least two locations after turn 6. No mid-game elimination, wagering, or faction stat advantages. See final scoring for ties.

## The six-turn cycle

**1. Reveal:** On turns 1–3, disclose one location and enable its effects. No retroactive play or move effects. Turn 2 scheduled location events deferred by concealment occur at the end of turn 3.

**2. Prepare:** Set each player’s Energy to the turn number (1–6), plus any explicit bonus for this turn. Draw one card on turns 2–6. Use the visible phase, turn, leader, scores, hand and Energy to plan.

**3. Plan:** Both players secretly queue zero or more cards from their own hand, in chosen order and with a destination lane for each. Validate total printed Energy and available slots against the board at planning start. No cards added to this queue during resolution. Undo and reorder freely before locking.

**4. Commit:** Lock both valid queues. Move committed cards from hand to a pending queue and spend their Energy. Each pending play reserves one slot at its destination. A player may commit an empty queue to pass. Neither side can see or modify the other queue; passing does not end the match early.

**5. Resolve:** The initiative side resolves its first queued card, then the other side resolves its first, and so on. When one queue empties, resolve the remaining queue in order. All effects of a card finish before the next resolves. Show the card publicly only when placed.

**6. End-of-turn:** Resolve surviving character end-of-turn abilities by ascending deployment sequence (oldest first), using the current board at each trigger. Next resolve active location end-of-turn effects from left to right; choose both sides’ targets from a common pre-effect snapshot for each location. Resolve resulting reactions before continuing.

**7. Advance:** Refresh scores and clear unspent Energy. Finish the match after the turn-6 end phase; otherwise advance the turn and switch initiative.

## Decision timer and controls

Practice mode starts untimed, with an optional 25-second planning timer. Friendly and ranked matches may use a 25-second server timer once implemented. On timeout, commit the latest valid queue or pass if empty. The timer never runs during effect animations. Display play order, reserved slots, remaining Energy and a clear Lock Turn button. A locked player sees a waiting state, not their opponent’s choices.

## Combat and effect resolution

**Play order:** Release a pending reservation immediately before placing its card. Put the Echo into the first free physical slot, set its current Power and HP to its printed values, and assign a unique increasing deployment sequence. Apply active placement modifiers (such as Pearl Shield) before entry abilities, then resolve the entry ability, then the origin location’s post-play trigger. A successful play still counts at the origin even when an entry ability moves the card.

**Damage:** Apply active prevention/reduction to each damage instance before subtracting HP; clamp to zero. If HP becomes zero, remove the unit immediately. If positive HP was lost and the unit survived, apply damage reactions (Nishor’s Second Act, once per match). Prevented damage does not trigger reactions. No resurrection or attacks between turns.

**Stats:** Power cannot be negative; its changes persist for the match. HP is current durability, bounded by 0 and maximum HP. Healing cannot exceed max HP. A gain to maximum and current HP increases both by that amount. Keep printed values distinct from current stats. Chhayaraj copies current enemy Power up to 12 without lowering his own Power; Chanchal copies the selected ally’s printed Power only when higher.

**Targets:** Here means the unit’s present location when the ability begins. Ally includes friendly tokens; “other ally” excludes the source. Strongest/weakest = highest/lowest current Power unless HP or base Power is specified. Most injured = greatest missing HP among wounded units. All ties use oldest deployment; newest explicitly uses latest sequence. No target means skip that effect. Read multi-effect abilities in written order; select each target at the time of its effect.

**Movement:** Only abilities move units. Preserve deployment sequence, stats and flags. Where a rule selects a lower-scoring adjacent lane, compare current friendly Power scores (left wins ties); if selected destination is full, fail without fallback. Move into an available adjacent slot, then resolve origin departure effects followed by destination arrival effects. No entry replay or new play event.

**Capacity:** For movement and summons, available slots = four minus occupants minus unresolved reservations on that side. This protects legal committed plays from being blocked by Polash’s token or an earlier move. Tokens are ordinary 1-Power, 1-HP blank Echoes; no printed Energy cost, no entry effect, cannot trigger play-only rules, and occupy one slot until removed.

**Conditional effects:** Use current board after placement and applicable placement modifiers, unless specified. For example, Nazrul compares scores including himself. For wounded-only abilities such as Rafsaan’s, no wounded target means no heal or linked Power buff.

## Location timing and victory

## Progressive reveal compatibility

A concealed location is a normal, playable lane with no location modifiers. Its identity, ability and background stay hidden until reveal. Characters already present retain all changes earned. Activating a location has no retrospective effect on prior moves, plays or damage.

**Three timing overrides:** TE-L04 Nagar Rekha (Last Train), TE-L13 Shobuj Bagan (First Harvest) and TE-L16 Dui Surjo (the first Twin Sun pulse) trigger at end of turn 2 if revealed by then, or end of turn 3 otherwise. Dui Surjo’s second pulse remains at end of turn 5.

**Once-per-side counters:** Begin when the location reveals. Consume on the first qualifying event even if the result is reduced to zero or a draw cannot occur. Repeat play effects remain active after reveal. The turn-4, turn-5 and final scoring effects retain their original turn numbers.

**Location scoring:** During play, each side’s lane score is the sum of current Power of surviving Echoes. At the end of turn 6, add the relevant location-score bonuses (Shonar Teer and Golap Durbar) once, without changing card Power.

## Final victory and ties

**1. Claim lanes:** Compare each side’s final location score. Higher score claims the lane. If scores are equal, higher total surviving current HP in that lane claims it. If HP is also equal, the lane stays neutral.

**2. Decide winner:** A player claiming at least two locations wins. If neither has two, the side claiming more locations wins (for example 1–0 with two neutral). Equal claimed-location counts are a draw; no random tiebreak.

**Example:** Guardians score 10, 6 and 9. Shadows score 8, 12 and 9. Guardians win the first lane; Shadows win the second. If the Guardians have 7 remaining HP versus 4 in the third lane, they claim it and win 2–1. Equal HP in the third lane would produce a draw.

**Concession:** A player can concede at any time before final scoring; the opponent wins. Replaying or starting another match resets all match state, flags and spent cards.

## Why HP matters

Ability damage can remove cards and their scoring contribution; healing preserves them. The final HP tiebreak adds value to durable formations without converting HP into ordinary Power. It also avoids awarding a tied game solely for running up a score at one location.

## Prototype specification and playtesting

## First playable build

**Mode:** Browser-first practice versus a local computer opponent; no account, currency, pack openings or ranked ladder required. Include all 36 card definitions, all 18 locations, starter deck selection, editable decks, faction selection, result screen, rematch and basic rules tutorial.

**Starter deck:** For a symmetrical baseline, both players can use Ayman Shikkha (TE-027), Polash Rong (TE-048), Rokeya Noor (TE-005), Ridy Nritya (TE-054), Muneira (TE-028), Jamal Joddha (TE-038), Partho Bakya (TE-051), Pritom Shoor (TE-052), Taskin Tufaan (TE-040), Nishor (TE-042), Bonbibi (TE-001) and Hamza Dhrubo (TE-037).

**Bot:** Use its own hand, visible board, revealed location rules and remaining Energy to evaluate legal plays. No access to opponent’s private hand, queue or hidden location identities. A seeded heuristic can maximize lane coverage and ability value. Both human and bot use the same validator and effect engine.

**Architecture:** Separate deterministic game state and seeded random generator from React presentation. Represent cards, locations and triggers as data keyed by stable IDs. Log actions, damage, moves, death and score changes; animations follow the log without affecting game outcomes. Use a browser-local save for deck preferences only. For later online play, make the game engine server-authoritative.

**Development order:** Build turn loop and six starter locations (TE-L01–06), then all unique card effects and remaining locations. Validate the full content pool before external testing. Use original placeholder art first; defer final likeness artwork until permissions and recognition testing.

## Acceptance tests

Verify legal/illegal Energy and reservations; hidden reveals and deferred turn-2 timers; alternating resolution and queue exhaustion; draw depletion; each of 36 abilities and 18 location effects; wards, damage reactions, deaths and healing limits; movement and blocked targets; end-of-turn order; tied scores, HP and neutral lanes; reset and seeded replay.

## After validation

Record match time, player win rates and initiative advantage, card/location usage, confusion points and replay intent. Tune stats and timing through playtests. Only then consider Resonance, online friendly rooms, ranked matches, progression and cosmetics. Do not introduce real-money wagering.

## Implementation clarifications

- Opening hand cards and subsequent draws receive stable unique instance IDs; pending cards retain identity after commit. Cards removed at 0 HP enter a removed zone. Summoned tokens are not deck cards.
- The term “leader” in the turn cycle means visible initiative side, not current winning side. Lane scores used during play exclude final-only bonus scores and HP tiebreaks.
- For multi-effect abilities, retain explicitly shared targets (“it”) rather than retargeting subsequent effects. Effects on all targets apply to the eligible set from the start of that effect. Resolve resulting damage reactions in deployment order if needed.
- For once-per-side play triggers, qualify using the location of original placement, not the character’s destination after a move. For hidden locations no trigger or counter is consumed.
- “Printed Energy” excludes summoned blank Echoes. Tokens still count for unit/slot/Power/HP checks.
- Physical left/right is the actual lane index, not reveal order. Movement into/out of concealed locations is legal but those locations have no active effects.
- When applying a group event to both sides, select from a common pre-effect snapshot before applying side-specific changes; process in initiative-side-first order if serialization is needed.
- All card stats, thresholds and ability values are initial test values, not a confirmed balanced release.

## Appendix A — 36 character definitions

Use stable IDs and exact printed stats. Inspiration and lore describe fictional fantasy Echoes only; asset paths remain null for both sides during prototype. All listed abilities are subject to general rules above.

### TE-001: Bonbibi

- **Inspiration:** Sundarbans folklore guardian; Core mythology; Protection
- **Stats:** Energy 5     Power 4     HP 8
- **Lore:** Leader of Alokjoti, she summons the living forest to shelter the three realms from the Hollow.
- **Visual direction:** Emerald robes, mangrove motifs, warm golden aura.
- **Forest's Blessing:** On entry, heal every other ally here by 2 HP.
- **Counterplay:** Needs allies already in play.

### TE-002: Chhayaraj

- **Inspiration:** Original shadow entity; Core mythology; Copy / control
- **Stats:** Energy 6     Power 6     HP 7
- **Lore:** The King of Shadows seeks to replace every legend with an obedient reflection. His army grows with each stolen Echo.
- **Visual direction:** Obsidian tiger silhouette, amber eyes, fractured mirror markings.
- **Reflection Curse:** On entry, set your Power to the strongest enemy's current Power here if it exceeds your own (maximum 12).
- **Counterplay:** Weak against low-Power swarm decks.

### TE-005: Rokeya Noor

- **Inspiration:** Begum Rokeya — writer and reformer; Historical legend; Support / resource
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A keeper of the Dream Archive who teaches ordinary people to read the magical script of the seals.
- **Visual direction:** Indigo scholar cloak, floating manuscript pages, luminous spectacles.
- **Dream Archive:** On entry, draw 1 card.
- **Counterplay:** Low immediate Power.

### TE-006: Nazrul Agni

- **Inspiration:** Kazi Nazrul Islam — poet and musician; Historical legend; Comeback
- **Stats:** Energy 4     Power 5     HP 5
- **Lore:** A poet whose rebellion against the Hollow turns spoken verse into fire.
- **Visual direction:** Copper and saffron robes, floating calligraphy, ember halo.
- **Rebel Verse:** On entry, gain +3 Power if your location score is lower than the opponent's.
- **Counterplay:** Less useful when already ahead.

### TE-004: Pritila

- **Inspiration:** Pritilata Waddedar — revolutionary; Historical legend; Damage
- **Stats:** Energy 3     Power 4     HP 3
- **Lore:** A fearless scout who breaks through Shadow blockades to rescue stranded Echoes.
- **Visual direction:** Crimson scarf, bronze lantern, travel armor.
- **Break the Siege:** On entry, deal 3 damage to the enemy with highest current HP here.
- **Counterplay:** Damage alone may not secure a location.

### TE-009: Lalon Fakir

- **Inspiration:** Lalon Shah — mystic and musician; Historical legend; Healing
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A wandering singer whose songs restore the memories that hold Echoes together.
- **Visual direction:** Earth-toned robes, ektara-inspired instrument, soft light.
- **Song of Return:** On entry, heal the most injured other ally here by 3 HP.
- **Counterplay:** Less impact without damaged allies.

### TE-037: Hamza Dhrubo

- **Inspiration:** Hamza Choudhury — football midfielder; Football; Flagship / commander
- **Stats:** Energy 6     Power 7     HP 8
- **Lore:** The midfield guardian of Nagar, he reads the flow of battle and turns scattered defenders into a united formation.
- **Visual direction:** Emerald and copper athletic armor, woven headband, orbiting tactical runes.
- **Midfield Dominion:** On entry, give each other ally here +2 Power and +1 maximum and current HP.
- **Counterplay:** Needs allies in the location; expensive to deploy.

### TE-038: Jamal Joddha

- **Inspiration:** Jamal Bhuyan — football; Football; Playmaker
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A field conductor who redirects Echoes into the paths where they are needed most.
- **Visual direction:** Deep green battle tunic, bronze compass bracers, luminous pitch lines.
- **Through Pass:** On entry, move the oldest other ally here to the adjacent location with the lower friendly score, if space exists (left wins ties).
- **Counterplay:** Requires a movable ally and destination space.

### TE-021: Sabina Shikha

- **Inspiration:** Sabina Khatun — football; Football; Mobility
- **Stats:** Energy 3     Power 4     HP 4
- **Lore:** A fleet-footed defender of the city's rooftops who outruns the shadows.
- **Visual direction:** Teal athletic gear, wing-like ankle charms, light trail.
- **Swift Passage:** On entry, move the oldest other ally here one location to the right if a slot is free.
- **Counterplay:** Cannot move from the rightmost location.

### TE-039: Rakib Bijoy

- **Inspiration:** Rakib Hossain — footballer; Football; Speed / offense
- **Stats:** Energy 2     Power 3     HP 3
- **Lore:** A fleet-footed goal runner who races through the gateways of Nagar.
- **Visual direction:** Crimson and teal speed armor, wind trails, feathered boots.
- **Breakaway:** On entry, gain +2 Power if you have fewer other allies here than enemies.
- **Counterplay:** Fragile; bonus requires being outnumbered.

### TE-018: Shakiraan

- **Inspiration:** Shakib Al Hasan — cricket; Cricket; Versatile
- **Stats:** Energy 4     Power 5     HP 5
- **Lore:** An arena champion who redirects the force of the Hollow into precise counterstrikes.
- **Visual direction:** Emerald athletic armor, sun-disc bracer, curved energy staff.
- **All-Round Strike:** On entry, deal 2 damage to the highest-Power enemy here and heal the most injured other ally here by 2 HP.
- **Counterplay:** Needs a damaged ally to use the healing.

### TE-020: Tamiraan

- **Inspiration:** Tamim Iqbal — cricket; Cricket; Burst
- **Stats:** Energy 3     Power 5     HP 4
- **Lore:** A dawn striker who specializes in the first blow against isolated echoes.
- **Visual direction:** Amber bracers, flowing green cloak, striking arc of light.
- **Opening Drive:** On entry, gain +2 Power if no other ally is here.
- **Counterplay:** Loses its bonus opportunity in crowded lanes.

### TE-040: Taskin Tufaan

- **Inspiration:** Taskin Ahmed — cricketer; Cricket; Damage
- **Stats:** Energy 4     Power 5     HP 5
- **Lore:** A storm pacer who channels the monsoon into bolts of force.
- **Visual direction:** Blue and crimson athletic armor, storm-lit bracer, sweeping wind arcs.
- **Thunder Delivery:** On entry, deal 4 damage to the lowest-current-HP enemy here.
- **Counterplay:** Can waste damage on a very weak enemy.

### TE-041: Fizaan

- **Inspiration:** Mustafizur Rahman — cricketer; Cricket; Control
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A river-born tactician who bends moving energy around the defenses of the Hollow.
- **Visual direction:** Aquamarine wraps, curved water ribbons, silver bracer.
- **River Cutter:** On entry, reduce the highest-Power enemy here by 2 Power and deal 1 damage to it.
- **Counterplay:** Single-target effect is weaker against swarms.

### TE-022: Chanchal Rupa

- **Inspiration:** Chanchal Chowdhury — actor; Film, television & streaming; Adaptation
- **Stats:** Energy 4     Power 3     HP 5
- **Lore:** A master of enchanted masks who can assume a nearby Echo's strength without stealing its identity.
- **Visual direction:** Layered theatre robes, orbiting handcrafted masks.
- **Many Faces:** On entry, copy the base Power of the strongest other ally here if greater than your Power.
- **Counterplay:** Needs a strong ally already present.

### TE-024: Moshar Rosh

- **Inspiration:** Mosharraf Karim — actor; Film, television & streaming; Trickery
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A quick-witted stage mage who distracts the Hollow with harmless theatrical illusions.
- **Visual direction:** Bright patchwork vest, theatre mask, animated ribbons.
- **Perfect Timing:** On entry, reduce the highest-Power enemy here by 2 Power (minimum 0).
- **Counterplay:** Less useful against low-Power units.

### TE-042: Nishor

- **Inspiration:** Afran Nisho — actor; Film, television & streaming; Resilience
- **Stats:** Energy 4     Power 5     HP 6
- **Lore:** A keeper of hidden passages who adapts to the changing masks of the Hollow.
- **Visual direction:** Charcoal wanderer cloak, teal lens charm, broken gate patterns.
- **Second Act:** The first time this card takes damage and survives, it gains +3 Power.
- **Counterplay:** Can be removed in a single large hit.

### TE-043: Apurvayan

- **Inspiration:** Ziaul Faruq Apurba — actor; Film, television & streaming; Support
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A diplomatic storyteller who links disconnected Echoes through invisible threads.
- **Visual direction:** White and blue longcoat, braided light threads, pearl sigil.
- **Thread of Trust:** On entry, give the oldest ally at each adjacent location +1 Power and heal it by 1 HP.
- **Counterplay:** Needs allies outside his own location.

### TE-044: Shakib Sheraan

- **Inspiration:** Shakib Khan — film actor; Film, television & streaming; Heavy hitter
- **Stats:** Energy 6     Power 8     HP 7
- **Lore:** The champion of Nagar’s grand arenas, whose dramatic entrance rallies defenders.
- **Visual direction:** Black and gold arena armor, lion-shaped shoulder crest, halo of sparks.
- **Grand Entrance:** On entry, gain +2 Power if an enemy is here; give the oldest other ally here +2 Power.
- **Counterplay:** Costs the entire final-turn energy budget.

### TE-045: Mehza Noor

- **Inspiration:** Mehazabien Chowdhury — actress; Film, television & streaming; Illusion / protection
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A moonlit storyteller who hides vulnerable Echoes beneath a veil of light.
- **Visual direction:** Indigo and pearl attire, glowing moon-shaped veil, mirrored silk.
- **Moon Veil:** On entry, give the lowest-current-HP other ally here +3 maximum and current HP.
- **Counterplay:** Only protects one unit.

### TE-046: Farin Tara

- **Inspiration:** Tasnia Farin — actress; Film, television & streaming; Resource / mobility
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A starlight messenger who traverses the gateways carrying fragments of lost stories.
- **Visual direction:** Coral and midnight-blue traveler dress, tiny star charms, constellation trail.
- **Star Passage:** On entry, draw 1 card if there is an ally at an adjacent location.
- **Counterplay:** Needs a neighboring ally.

### TE-047: Tisha Jhinuk

- **Inspiration:** Tanjin Tisha — actress; Film, television & streaming; Growth
- **Stats:** Energy 3     Power 3     HP 4
- **Lore:** A jewel-weaver whose light grows stronger as her fellow guardians gather.
- **Visual direction:** Amethyst and copper armor, floating shell-shaped gems.
- **Jewel Chorus:** At the end of each turn, gain +1 Power if another ally is here (maximum +3 from this ability).
- **Counterplay:** Weak if deployed late or alone.

### TE-048: Polash Rong

- **Inspiration:** Ziaul Hoque Polash — television actor; Film, television & streaming; Comedy / decoy
- **Stats:** Energy 1     Power 1     HP 2
- **Lore:** A quick-talking stage messenger who distracts shadow scouts with harmless illusions.
- **Visual direction:** Marigold vest, hand-painted stage mask, animated paper birds.
- **Para Performance:** On entry, summon a 1 Power, 1 HP blank Echo here if a slot is free.
- **Counterplay:** Uses two slots and both units are easy to remove.

### TE-049: Yunus Shunno

- **Inspiration:** Muhammad Yunus — economist and public figure; Public life & politics; Resource / support
- **Stats:** Energy 4     Power 3     HP 6
- **Lore:** A guild architect who distributes small fragments of magical power to isolated settlements.
- **Visual direction:** Ivory scholar tunic, green bead abacus, luminous workshop tokens.
- **Seed of Renewal:** On entry, give your lowest-Power ally at each other location +2 Power.
- **Counterplay:** Needs units spread across the board.

### TE-050: Nahid Shikha

- **Inspiration:** Nahid Islam — political figure; Public life & politics; Rally
- **Stats:** Energy 3     Power 3     HP 4
- **Lore:** A young assembly herald who keeps the voices of Nagar’s defenders connected during the crisis.
- **Visual direction:** Azure and gold messenger coat, scroll fragments, floating light sigils.
- **Gathering Call:** On entry, give each other ally here +1 Power; if at least two allies gained Power, gain +1 Power yourself.
- **Counterplay:** Requires a populated location.

### TE-051: Partho Bakya

- **Inspiration:** Andaleeve Rahman Partho — political figure; Public life & politics; Tactical support
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A council orator who negotiates safe routes between rival guilds under threat from the Hollow.
- **Visual direction:** Navy robe, silver clasp, glowing scales motif and manuscript.
- **Council Accord:** On entry, give the lowest-Power other ally here +2 Power and heal it by 1 HP.
- **Counterplay:** Requires an ally; healing may be wasted.

### TE-017: Tahsaan

- **Inspiration:** Tahsan Khan — singer and actor; Music & dance; Support
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A celestial bard whose harmonies steady the Echoes guarding Nagar.
- **Visual direction:** Midnight-blue robe, silver strings, luminous musical arcs.
- **Celestial Chorus:** On entry, give all other allies here +1 Power.
- **Counterplay:** Needs allies to maximize value.

### TE-052: Pritom Shoor

- **Inspiration:** Pritom Hasan — musician and actor; Music & dance; Tempo
- **Stats:** Energy 3     Power 4     HP 4
- **Lore:** A rhythm mage who turns the city’s sounds into ripples of magical force.
- **Visual direction:** Electric orange and blue performance coat, luminous sound rings.
- **Beat Surge:** On entry, gain +1 Power for each other ally here (maximum +3).
- **Counterplay:** Needs a crowded location.

### TE-053: Xefera

- **Inspiration:** Xefer Rahman — singer; Music & dance; Disruption
- **Stats:** Energy 4     Power 4     HP 5
- **Lore:** An electro-bard who breaks the Hollow’s resonance with a controlled pulse of light.
- **Visual direction:** Plum and chrome stage armor, prism earrings, violet waveforms.
- **Prism Frequency:** On entry, reduce each enemy here by 1 Power (minimum 0).
- **Counterplay:** Less effective against an isolated high-Power enemy.

### TE-054: Ridy Nritya

- **Inspiration:** Ridy Sheikh — dancer and choreographer; Music & dance; Mobility
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A celestial dancer who crosses the realm gates by tracing magical movement patterns.
- **Visual direction:** Teal and saffron dance-inspired costume, flowing ribbons, painted footstep trails.
- **Step of Light:** On entry, move to the adjacent location with the lower friendly score if space exists (left wins ties); if moved, gain +2 Power.
- **Counterplay:** Movement is predictable and can fail when slots are full.

### TE-031: Rafsaan Bhoj

- **Inspiration:** Rafsan the Chotobhai — food creator; Digital creators & influencers; Support
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A wandering feast-maker who restores morale with magical street-food recipes.
- **Visual direction:** Spice-red apron armor, steaming copper bowls, floating herbs.
- **Bhoj Break:** On entry, heal the most injured other ally here by 2 HP and give it +1 Power.
- **Counterplay:** Needs an ally; healing may be wasted.

### TE-029: Nadir Pathik

- **Inspiration:** Nadir Nibras — travel filmmaker; Digital creators & influencers; Mobility
- **Stats:** Energy 3     Power 3     HP 5
- **Lore:** A realm cartographer who charts safe passages through the shadow gates.
- **Visual direction:** Travel cloak, brass compass, folding magical map.
- **Hidden Route:** On entry, move yourself to the adjacent location with the lower friendly score if it has space (left wins ties).
- **Counterplay:** Destination may not match your initial plan.

### TE-027: Ayman Shikkha

- **Inspiration:** Ayman Sadiq — educator and creator; Digital creators & influencers; Resource
- **Stats:** Energy 1     Power 1     HP 3
- **Lore:** An academy guide who teaches novices the secret language of the gateways.
- **Visual direction:** Ochre scholar jacket, floating lesson tiles, compass emblem.
- **Quick Lesson:** On entry, draw 1 card.
- **Counterplay:** Low board strength.

### TE-028: Muneira

- **Inspiration:** Munzereen Shahid — educator and creator; Digital creators & influencers; Support
- **Stats:** Energy 2     Power 2     HP 4
- **Lore:** A spell-language tutor whose clear instructions turn uncertain allies into skilled defenders.
- **Visual direction:** Lavender robes, luminous speech glyphs, satchel of books.
- **Clear Command:** On entry, give the oldest other ally here +2 Power.
- **Counterplay:** Requires an ally already in play.

### TE-032: Prottoy Natok

- **Inspiration:** Prottoy Heron — comedy creator; Digital creators & influencers; Disruption
- **Stats:** Energy 3     Power 3     HP 4
- **Lore:** A theatre trickster whose unexpected entrances interrupt the Hollow's plans.
- **Visual direction:** Colorful stage jacket, puppet charms, exaggerated magical gestures.
- **Plot Twist:** On entry, reduce the Power of the newest enemy here by 3 (minimum 0).
- **Counterplay:** Can hit a weak target.

### TE-033: Raba Jhakanaka

- **Inspiration:** Raba Khan — comedy creator; Digital creators & influencers; Counter / support
- **Stats:** Energy 2     Power 3     HP 3
- **Lore:** A sharp-witted illusionist who breaks unsettling shadow disguises through satire.
- **Visual direction:** Orange and plum outfit, sparkling speech ribbons, stage fan.
- **Punchline:** On entry, give the weakest other ally here +2 Power if an enemy is present.
- **Counterplay:** Conditional on both sides having units.

## Appendix B — 18 location definitions

The progressive reveal rules above supersede the original all-at-once reveal. Scheduled events for turns 2, 3, 4, 5 and final scoring follow the timing overrides. Location visuals are reference notes only.

### TE-L01: Bonchhaya

- **Real-world inspiration:** Sundarbans
- **Lore:** Bonbibi's living forest shelters wounded Echoes beneath sentient mangroves.
- **Forest Sanctuary:** At the end of each turn, each side heals its most injured surviving Echo here by 1 HP.
- **Strategic role:** Sustain damaged allies; Bonbibi and Lalon benefit from long-lived teams. Full-health units gain nothing.
- **Art and animation:** Mangrove roots, emerald water and amber fireflies; roots breathe and leaves drift.

### TE-L02: Shonar Teer

- **Real-world inspiration:** Cox’s Bazar
- **Lore:** A seemingly endless golden shore guards a mirror where the Hollow meets the sea.
- **Open Horizon:** At final scoring, each side with at least one Echo here gains +1 location score per empty friendly slot here.
- **Strategic role:** A strong solo card can contest a crowded lane; the bonus falls as you fill slots.
- **Art and animation:** Golden beach, turquoise surf, distant ghost ships; slow waves wash across the sand.

### TE-L03: Padmar Dwar

- **Real-world inspiration:** Padma Bridge
- **Lore:** A colossal bridge of runes connects distant realms over a glowing river.
- **Gate of Passage:** The first friendly Echo per side to successfully move into this location gains +2 Power.
- **Strategic role:** Reward planned movement with Sabina, Jamal, Nadir or Ridy. Deploying directly does not count.
- **Art and animation:** Recognizable long bridge silhouette, copper pylons and blue river light; runes pulse along the span.

### TE-L04: Nagar Rekha

- **Real-world inspiration:** Dhaka Metro Rail
- **Lore:** A spectral train carries defenders between floating city districts.
- **Last Train:** At the end of turn 2 (or turn 3 if revealed on turn 3), move each side’s oldest Echo here to the next location on the right, or to the left if this is the rightmost location. If that destination is full, do not move it.
- **Strategic role:** Plan early deployments and destination space; moving does not repeat entry powers.
- **Art and animation:** Elevated tracks, luminous metro car and crowded rooftops; train glides past in the background.

### TE-L05: Jadubazar

- **Real-world inspiration:** Old Dhaka Chawkbazar
- **Lore:** A night market trades enchanted street food and fragments of forgotten stories.
- **One More Plate:** The first time each side plays a printed Energy 2 Echo here, that side draws 1 card after the Echo’s entry ability resolves.
- **Strategic role:** Cheap cards improve deck access; Rafsaan Bhoj and Rokeya Noor can support resource-focused decks.
- **Art and animation:** Lanterns, spice stalls and sizzling magical food; steam and floating spice particles.

### TE-L06: Bijoy Arena

- **Real-world inspiration:** Mirpur Cricket Stadium
- **Lore:** An arena lit by enchanted floodlights turns crowd chants into strength.
- **Crowd Roar:** At the end of turn 4, if both sides have at least one Echo here and their location scores are tied, each side’s oldest Echo here gains +2 Power.
- **Strategic role:** Set up a close contest and protect your oldest card. Both factions receive the same benefit if triggered.
- **Art and animation:** Cricket oval, giant banners and green-gold floodlights; crowd lights surge in waves.

### TE-L07: Golap Durbar

- **Real-world inspiration:** Ahsan Manzil
- **Lore:** A rose-colored palace hosts the council of magical guilds.
- **Royal Assembly:** At final scoring, each side gains +3 location score here if its surviving Echoes here have at least three distinct printed Energy costs.
- **Strategic role:** Reward mixed-cost deployments and resist one-cost swarm decks.
- **Art and animation:** Pink palace silhouette, floating rose petals and gilded arches; palace windows softly glow.

### TE-L08: Lal Durg

- **Real-world inspiration:** Lalbagh Fort
- **Lore:** An ancient red fortress is defended by a stubborn magical wall.
- **Fortress Ward:** The first time each side would take positive HP damage to an Echo here, reduce that single damage instance by 2 (minimum 0).
- **Strategic role:** Use the one-time ward to preserve an important card; minor attacks can consume it.
- **Art and animation:** Red masonry, fortified gates and bronze shields; a protective shimmer appears on impact.

### TE-L09: Bhashar Alok

- **Real-world inspiration:** Shaheed Minar
- **Lore:** A sanctuary of memory protects the words that keep the realms connected.
- **Voice of Memory:** Echoes here cannot take HP damage from any source. Power changes, movement and non-damage effects still work.
- **Strategic role:** Contest through Power and positioning rather than damage. The location is a respectful fantasy sanctuary.
- **Art and animation:** Abstract white pillars, red sun and floating Bengali letters; gentle light and petals, no destruction.

### TE-L10: Nouka Ghat

- **Real-world inspiration:** Sadarghat
- **Lore:** An enchanted river terminal ferries travelers through the dark waterways.
- **Ferry Blessing:** The first friendly Echo per side to successfully move out of here gains +1 Power at its destination.
- **Strategic role:** Reward mobile decks and turn this lane into a launch point, not a permanent stronghold.
- **Art and animation:** River launches, wooden boats, mist and glowing ferry lanterns; water and boats drift.

### TE-L11: Nilmoti Dweep

- **Real-world inspiration:** Saint Martin’s Island
- **Lore:** A small island surrounded by luminous reef spirits shelters new arrivals.
- **Pearl Shield:** The first Echo per side played here with printed Energy 1 or 2 gains +2 maximum HP and +2 current HP immediately after placement, before its entry ability.
- **Strategic role:** Keep cheap support units alive; heavier cards cannot earn the shield.
- **Art and animation:** Blue sea, coral-shaped magic and pearl glows; bubbles and rippling water.

### TE-L12: Neel Hrod

- **Real-world inspiration:** Kaptai Lake
- **Lore:** A vast blue reservoir carries restorative magic between the hills.
- **Lake of Renewal:** At the end of turn 3, for each side with an Echo here, heal that side’s most injured Echo at each adjacent location by 2 HP.
- **Strategic role:** Use a central placement to support up to two other lanes; nothing happens where no ally is injured.
- **Art and animation:** Hill silhouettes, a floating lake shrine and soft blue reflections; ripples spread toward neighboring lanes.

### TE-L13: Shobuj Bagan

- **Real-world inspiration:** Srimangal Tea Gardens
- **Lore:** Endless terraces of enchanted tea leaves feed the life force of travelers.
- **First Harvest:** At the end of turn 2 (or turn 3 if revealed on turn 3), each side’s lowest-current-HP Echo here gains +1 Power, +2 maximum HP and +2 current HP.
- **Strategic role:** Develop a cheap early unit into a resilient anchor; arriving after the harvest trigger misses the bonus.
- **Art and animation:** Green tea rows, fog, baskets and tiny leaf spirits; wind sweeps over the terraces.

### TE-L14: Jolbon

- **Real-world inspiration:** Ratargul Swamp Forest
- **Lore:** Flooded trees pull magical energy from crowded gatherings.
- **Sinking Roots:** At the end of turn 4, each side’s highest-current-Power Echo here loses 1 Power per other friendly Echo here, up to 3 (minimum 0 Power).
- **Strategic role:** Limit overcrowding or sacrifice a smaller amount of Power; high-Power swarm setups face a trade-off.
- **Art and animation:** Submerged roots, dark teal water and bioluminescent moss; roots ripple when the penalty triggers.

### TE-L15: Meghshikhor

- **Real-world inspiration:** Nilgiri, Bandarban
- **Lore:** A mountaintop fortress rises above the clouds and welcomes mighty guardians.
- **Above the Clouds:** Whenever an Echo with printed Energy 5 or more is played here, it gains +2 Power immediately after placement, before its entry ability.
- **Strategic role:** A late-game destination for Hamza Dhrubo, Bonbibi, Chhayaraj or Shakib Sheraan.
- **Art and animation:** Layered mountain ridges, cloud sea and a sky gate; mist flows slowly over the peak.

### TE-L16: Dui Surjo

- **Real-world inspiration:** Kuakata
- **Lore:** A twilight coast holds two magical sun discs that rise and set across the realm.
- **Twin Sun:** At the end of turn 2 (or turn 3 if revealed on turn 3), and again at the end of turn 5, each side’s oldest Echo here gains +1 Power.
- **Strategic role:** Reward an early surviving unit or a replacement that arrives before turn 5.
- **Art and animation:** Wide horizon, warm sunrise and violet sunset motifs; two discs shift in brightness on trigger.

### TE-L17: Shila Bihar

- **Real-world inspiration:** Paharpur
- **Lore:** A peaceful terracotta archive keeps ancient inscriptions alive.
- **Ancient Harmony:** At the end of turn 4, every Echo here at full current HP gains +1 Power.
- **Strategic role:** Protect or heal units before the turn-4 check. Fresh and healthy swarms benefit.
- **Art and animation:** Terracotta-inspired terraces, intricate geometric motifs and luminous tablets; gentle floating dust, no destruction.

### TE-L18: Shomudro Bandar

- **Real-world inspiration:** Chattogram Port
- **Lore:** A magical trade harbor supplies both armies through floating cargo vessels.
- **Supply Convoy:** At the end of turn 4, each side with at least two surviving Echoes here gets +1 bonus Energy on turn 5 only (6 total rather than 5).
- **Strategic role:** Commit two units by turn 4 to unlock an earlier expensive deployment; do not overcommit to a lost lane.
- **Art and animation:** Crane silhouettes, docks, glowing cargo and magical sea vessels; cranes swing and cargo emits soft light.

## Source versions

- Tin Elaka Season One Character Bible v0.2: 36 characters (Library revision 1).
- Tin Elaka Season One Location Bible v0.1: 18 locations (Library revision 0); progressive reveal overrides above.
- Tin Elaka Season One Gameplay Rulebook v1.0 (Library revision 0).
- This Markdown consolidates the mechanics and adds explicit implementation clarifications for the prototype.
