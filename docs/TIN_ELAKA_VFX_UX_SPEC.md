# Tin Elaka — Gameplay VFX & UX Specification

**Season:** One — The Awakening  
**Version:** 1.0 | **Status:** agreed direction; implementation and visual tuning pending  
**Compatibility:** Combat V2.0 (deployment-only basic attacks, simultaneous overflow damage, current-HP location scoring)

## 1. Scope and design principles

- Use **only two sprite-based effects: Damage Impact and Healing**. All other effects use CSS, React text, and existing icons. No new sprites, artwork, animation libraries, or per-character animation assets.
- Preserve existing React card components, typography, original card art, faction assets and Between the Realms battlefield backgrounds. Do not bake UI or effects into artwork.
- Preserve the current playable build and the existing VFX work; do not restart it. Keep the Combat V2 rules and the proposed 36-character and 18-location balance changes separate from visual implementation.
- A player should understand the board at a glance: health, attack eligibility, protection, pending deployment, location control and ability triggers.
- Persistent visual states must always reflect authoritative game state, never a decorative animation timer. Transient feedback should communicate an event and then disappear.
- Color is a secondary cue: pair it with an icon, label, number, or accessible description. Preserve contrast and keep stats, names, and interaction targets readable.

## 2. Existing sprite assets

Use the extracted Tin_Elaka_Animated_VFX_Tests archive. Discover the actual existing asset paths; suggested runtime layout:

```text
artworks/vfx/
  manifest.json
  damage-impact/damage-impact-sprite-sheet.webp
  healing/healing-sprite-sheet.webp
```

| Effect ID | Atlas | Grid | Frames | Cell | Frame duration | Playback |
|---|---|---|---|---|---|---|
| damage-impact | 1024×1024 WebP | 4×4 | 16 | 256×256 | 25ms (40 fps) | 400ms, once |
| healing | 1024×1024 WebP | 4×4 | 16 | 256×256 | 50ms (20 fps) | 800ms, once |

Both atlases use transparent alpha and row-major frame ordering. Existing manifest is the source of sprite metadata. Use the PNG sheets only as fallbacks if needed; GIF previews and individual PNG frames are not runtime requirements.

Preload both sheets. Render exactly one grid cell at a time, using elapsed time, a centered anchor and a configurable size relative to the target (initially ~140% of card width, tune after testing). Remove the effect after its final frame. No looping in gameplay. Effects must not block input, shift layout or leak timers. Respect reduced motion.

**Current implementation status:** OpenCode is already working on the VFX prototype; its automated probes suggested overlapping card layers can hide animated overlays. Verify in a real browser before diagnosing. If needed, use a shared overlay or React portal outside card clipping/stacking contexts; a fixed viewport overlay uses target viewport bounds and updates on scroll, resize and movement. Keep existing working code; prefer the smallest reliable fix over more infrastructure.

## 3. Transient feedback catalogue

Colors are suggested starting design tokens, not replacements for existing faction or card palettes. Durations are tuning targets, not required engine delays.

| Event | Visual feedback | Label example | Duration |
|---|---|---|---|
| Actual HP damage | Existing damage sprite + brief horizontal shake + red pulse on HP badge | −4 HP | 400ms sprite; 650–950ms text |
| Actual healing | Existing healing sprite + emerald glow + HP badge pulse | +3 HP | 800ms sprite; 650–950ms text |
| Attack increase | Golden/orange glow, rising number, Attack badge pulse | +4 ATK | 350–500ms |
| Attack reduction | Violet glow, descending/fading number, Attack badge pulse | −2 ATK | 350–500ms |
| Maximum/current HP gain | Green-teal glow + distinct stat label | +2 MAX HP | 350–500ms |
| Full prevention | Blue shield flash on target; no ordinary damage sprite if actual HP loss is zero | Blocked | 300–450ms |
| Partial damage prevention | Blue shield pulse followed by actual damage feedback if HP lost | −2 HP / Blocked 2 | 300–500ms |
| Ability activation | Brief source outline, optional concise ability name; gold for neutral/Guardian, violet for Shadow | BEAT SURGE | 350–500ms |
| Extra Energy | Blue pulse in Energy counter and number | +1 Energy | 250–400ms |
| Card draw | Slide/scale from deck into hand, without showing hidden opponent identity | +1 Card (optional) | 250–400ms |
| Deployment | Slide from hand to slot and settle | — | 250–350ms |
| Card reveal | Short flip from existing faction card back | — | 250–350ms |
| Automatic attack | Brief source lunge toward the opposing side, then return | — | ~200ms |
| Move | Animate from original slot to destination, preserve identity | — | 250–450ms |
| Summon | Scale/fade in at reserved slot | — | 250–350ms |
| Destruction | Red flash, shrink and fade; keep visual ghost briefly if needed | — | 300–400ms |
| Location activation | Brief border pulse, effect name if useful | FIRST HARVEST | 350–500ms |
| Location control change | Outline switches/pulses to leading faction; score animates | — | 200–300ms |
| Turn transition | Brief phase/turn text transition, no modal | Turn 4 | 250–400ms |

Only show actual HP gained/lost, not attempted damage or overhealing as if successful. If an effect does nothing, avoid false stat feedback. If useful, explain prevention or lack of a target in the event log. Max HP gain and ordinary healing must be distinguishable. Combine or stagger overlapping labels at the same target rather than covering card stats. No full-screen flash or prolonged cinematic.

Suggested semantic colors:

- Damage: #FF5252
- Healing: #43E88B
- Attack buff: #FFBC42
- Attack debuff: #B986FF
- Protection: #54D8ED
- Maximum HP boost: #80EBBA
- Energy: #79A8FF
- Card draw: neutral light text
- Ability activation: faction accent or #EDCB7E

## 4. Persistent card status and badge rules

| State | Visual treatment | When cleared |
|---|---|---|
| Fully protected | Translucent cyan-blue tint covering the entire artwork, bright blue outline, subtle shimmer and small shield icon; stats/names stay in their normal colors above overlay | When protection expires or is consumed, or card leaves a protecting location |
| Partial damage reduction / ward | Smaller blue outline and shield icon; no full-card invulnerability tint | When the ward expires or is consumed |
| Ready to attack | Subtle golden outline or pulsing sword badge; optional ready icon | After eligible attack is resolved, forfeited, or card becomes ineligible |
| Attack spent / not eligible | Dim only Attack badge and add optional check/spent indicator; keep full artwork and HP readable | When an explicit ability grants attack eligibility again |
| Critically wounded | Subtle red edge or HP badge pulse | When HP rises above threshold or unit dies |
| Empowered | Highlight modified stat and optional golden outline | When buff expires; permanent HP stats retain values without transient glow |
| Weakened | Violet down-arrow/stat cue; mild tint only while condition persists | When debuff expires |
| Selected in hand | Slight lift plus bright faction-colored outline | On cancel, deploy, or deselect |
| Pending deployment | Slight transparency and small deployment order indicator | On undo or commit/reveal |
| Insufficient Energy | Existing dimmed hand-card styling, with cost still legible | When playable |
| Invalid destination/full slot | Dim or neutral location; no placement highlight | When selection/state changes |

Suggested critical health threshold for testing: current HP ≤ 25% of max HP (minimum threshold 1 HP). This is visual only, not a gameplay mechanic.

**Protection details:** tint should be see-through (~15–30% opacity starting point), with names, costs, Attack, HP, and controls above it. Use low-cost gradients and opacity/transform shimmer rather than heavy filters. Keep shimmer subtle or static when reduced motion is enabled. Bhashar Alok's complete damage prevention uses full-card shield visuals while active. Lal Durg's first-hit 2-damage reduction belongs to the side/location; mark the ward at the location/side or eligible cards without implying permanent immunity. On consumption, clear the ward icon and show actual residual damage if applicable.

Never imply a unit is invulnerable unless the engine reports full immunity. Do not show a whole-card persistent tint for momentary effects. If statuses overlap, use distinct badge-level indicators and prioritize accurate protection/selection cues over decorative glows.

## 5. Stat badges and card inspection

- The orange sword stat is **Attack**, not the former Power score, once Combat V2 is active.
- Show large current Attack and current HP values in existing badges. Do not make compact-card values smaller. Keep Energy clearly visible.
- Normal Attack: existing orange; increased: highlight with up-arrow and positive accent; reduced: down-arrow and violet accent. Spent Attack: dim badge only, not card art.
- For damaged HP, emphasize the changed number; critical HP uses red border/pulse. No permanent animation on every card.
- Detailed card inspector shows printed Attack, effective Attack with modifiers, current/max HP (e.g. 3/5), ability text, protection/support statuses, whether normal attack is available this turn, and reaction charges if relevant.
- Inspect by click/tap and keyboard; preserve existing deployment gestures. Keep mobile preview values legible. Do not cram detailed ability text onto battlefield cards.

## 6. Battlefield and location UX

- Retain the minimal Between the Realms layout and current component visual language.
- Center each side's deployed cards relative to its location, adapt when slots fill. Keep location art visible and scores large.
- Location score in Combat V2 = sum of surviving friendly current HP. No hidden Power/Attack score contribution.
- Use faction accent on the location outline: Guardian green/gold, Shadow violet, neutral bronze/white for ties. Animate briefly only when control changes.
- Display turn, current phase (Plan, Deploy, Abilities, Combat, End), initiative, remaining Energy, and lock/wait state.
- Show location timing in a compact indicator or inspector: every turn, scheduled turn, final turn, once per side available/consumed. A location's hidden identity/effect must never leak before reveal. Deferred turn-2 triggers show actual scheduled timing once revealed.
- Examples: Bonchhaya repeat healing, Lal Durg ward availability independently per faction, Jolbon scheduled turn 4, Shonar Teer final-turn effect.
- Keep score changes synchronized with visible HP changes and removal animations. A temporary visual score tween must settle to the authoritative sum.

## 7. Deployment selection and previews

### Selection and pending placements

- Lift selected hand card slightly and highlight only legal destinations and available slots.
- Dim full/invalid destinations and expose a concise reason if tapped.
- Show projected Energy expenditure and remaining Energy; do not spend actual Energy until commit.
- Planned cards appear partially transparent with deployment order; allow undo/reorder before lock.
- After lock, hide opponent plans, prevent duplicate commits, show waiting/resolve state, then reveal through normal deployment animations.
- Use touch-first behavior: tap card, tap location; drag/drop and hover are enhancements, not requirements.

### Optional prediction (later phase)

- Use a sanitized, visible-state simulation based on the current user's planned cards and revealed location rules. Never access opponent hand contents, queued cards, unannounced location identities or hidden seed.
- Preview expected HP damage and affected targets using weakest-first overflow, conditional Attack modifiers and visible wards. Show faint target outline, predicted HP change, optional skull for potential defeat and projected score.
- Clearly label estimates as **Predicted**; unrevealed opponent plays, movement and unresolved abilities can alter results. Do not imply a certain kill.
- If a reliable prediction cannot be made, display "Outcome depends on opponent's play" instead of fabricating a value.
- Ability readiness: show a small icon/label when a condition is predicted to be true or false. Example: Pritom's Beat Surge gains +4 Attack if two other allies are present when combat begins.
- Keep previews optional and compact; inspector or long-press may expose details on mobile. Never change engine state during preview.

## 8. Combat V2 presentation contract

This specification is for presentation only. It does not redefine character stats, location rules, attack calculations or the Combat V2 balance sheet.

The engine resolves preparation, planning, commit, deployment, entry abilities, simultaneous basic combat, end-turn effects and advancement. A basic attack belongs only to an eligible newly deployed surviving character, unless an explicit special ability grants another attack. Pool damage by side/location, distribute to weakest current-HP targets first, and use oldest deployment as equal-HP tiebreaker. Resolve both basic pools from the same snapshot. Unused damage is lost. Do not fabricate counterattacks by existing cards.

Use ordered authoritative events to present results. Adapt to existing event types; suggested categories:
```text
DEPLOY / REVEAL / ABILITY_TRIGGERED / ATTACK_POOL
DAMAGE_APPLIED / DAMAGE_PREVENTED / HEAL_APPLIED
MAX_HP_CHANGED / ATTACK_MODIFIED / STATUS_CHANGED
MOVE / SUMMON / DESTROY / CARD_DRAWN / ENERGY_CHANGED
LOCATION_REVEALED / LOCATION_CONTROL_CHANGED / TURN_CHANGED
```

Each event should have a stable unique event ID and enough authorized presentation metadata (target/instance ID, location, actual amount, relevant resulting state). Do not expose private opponent information.

- Engine remains independent of CSS, animation durations, DOM, previews and UI queues.
- Use separate render snapshots/ghosts if an entity has already been removed by the engine but needs a destruction animation.
- Play source lunge/ability cue then apply impact, HP/score feedback and destruction in appropriate order; simultaneous attacks remain simultaneous in game results regardless of visual sequencing.
- Effects in different locations can run in parallel, including simultaneous incoming damage and healing; respect dependencies within a location.
- If the user skips, enables fast mode, or prefers reduced motion, settle the UI to the exact engine state. Never apply effects twice or block match progression permanently.
- Event log should explain the source, target, actual change and reason for important damage, abilities, moves or score changes. Keep the full log accessible; avoid filling the battlefield with permanent labels.

## 9. Performance and accessibility

- CSS transforms and opacity for most movement; avoid layout thrashing, heavy full-screen filters, and per-card always-running glow animations.
- Reuse the existing sprite renderer and card components; no new animation framework unless genuinely necessary.
- Animate only active events/statuses and dispose animations/listeners on cleanup.
- Use a shared overlay for effects if clipping/stacking requires it; keep the overlay pointer-events:none and above art but below interactive dialogs.
- Test compact cards at 80, 120 and 160px and detailed preview at 280px. Confirm bounds on desktop and mobile, including scrolling/resizing.
- Reduced motion: remove persistent shimmer, shake, long travel and screen motion; use short fade/outline and readable labels instead. Keep all important information.
- Optional future controls: normal/fast animation speed, skip resolution, reduced motion; screen shake optional, off by default.
- No new VFX images, no fancy camera effects, no new fonts.

## 10. Implementation plan — one phase at a time

Do not paste this full document as an instruction to implement everything in one session. Treat it as a reference specification. Finish the in-progress work and preserve Git checkpoints; keep PROJECT_CONTEXT.md and PROGRESS.md current where present.

1. **Finish existing sprite prototype:** verify the two known sheets render above a single existing card; solve any overlay issue with the smallest change. Stop for review. Do not reimplement what works.
2. **Essential feedback:** reuse two sprite effects, floating numbers, badge pulses, full/partial protection visuals, Attack readiness/spent styles, short ability cues. Test isolated state examples.
3. **Battlefield readability:** location scores/control colors, timing and ward counters, card inspection, pending deployments, valid targets. Integrate only with correct rule version.
4. **Combat V2 event integration:** after the new engine/rules are implemented and tested, connect authoritative events to VFX; add attack lunge, move, reveal, summon, destruction and phase transitions. Never introduce new combat rules in the presentation layer.
5. **Smarter previews:** optional predicted damage, ability readiness, Energy and location score estimates using visible information only.
6. **Polish:** fast/reduced-motion modes, event history and optional sound/screen feedback, after the core is stable.

## 11. Acceptance checklist

- [ ] Both original WebP atlases show all 16 frames in row-major order; 400ms damage and 800ms healing at normal speed; no bleed.
- [ ] Effects are visible over real character cards, not only over empty stage backgrounds; no UI clipping or input blocking.
- [ ] All other animations use CSS/text/icons only.
- [ ] Fully protected cards visibly use translucent cyan-blue overlay, readable stats and icon; full and partial prevention are distinguishable.
- [ ] Protection visuals clear based on actual state; no phantom protection, phantom damage or overhealing.
- [ ] Old units' normal Attack badges show spent/unavailable without hiding their HP; explicit reaction attacks remain accurately represented.
- [ ] Simultaneous combat can affect multiple targets and locations without animation conflicts, lost events or duplicated mutations.
- [ ] Card stats, score, control borders, pending order and Energy agree with engine state.
- [ ] Predicted outcomes are marked as predictions; no hidden opponent data is accessed or exposed.
- [ ] Desktop/mobile, compact and inspect card sizes, resize, scroll, touch, keyboard, repeat and cancellation are tested.
- [ ] Reduced-motion/fast/skip options, when implemented, preserve all outcomes.
- [ ] Existing card art, responsive components and playable match flow remain intact.
- [ ] Typecheck/build and affected tests pass; remove debug probes after verification.

## 12. Decisions and limitations

This file records the agreed design direction, including only two sprites, CSS-only remaining effects and the protection-overlay concept. Exact colors, opacities, durations, critical-HP threshold and performance choices are proposed tuning defaults, not verified final visuals. No engine code or live OpenCode project has been modified by this document. The earlier Combat V2 rules and rebalance remain a separate implementation and playtesting task; do not accidentally migrate them while adding VFX.
