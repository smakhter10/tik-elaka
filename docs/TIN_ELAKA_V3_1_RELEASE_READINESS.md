# Tin Elaka — Combat V3.1 single-player release readiness

## Gameplay freeze

Normal practice resolves Combat V3.1 with engine rules version `3.1` and content version `1.0.0`. The catalog test matched all 70 faction-specific variants against the approved V3.1 balance sheet. The live catalog differs from V3.0 only for Shadow Shakib and Guardian Tahsaan. G3 preserved all 31 fingerprinted source files under the data, engine and AI directories, including the unchanged location definitions and G1 decision policy.

| Variant | Verified Energy / Attack / HP | Verified ability |
|---|---:|---|
| Shadow Shakib Sheraan | 5 / 5 / 5 | Dark Grand Entrance, +2 Attack with two enemies here at combat-start on his deployment turn |
| Guardian Tahsaan | 3 / 2 / 4 | Celestial Chorus, heal other allies here by 1, then Ward 1 on the oldest other ally if actual healing is zero |
| Chhayaraj | 6 / 6 / 2 | Reign of Shadows, grouped direct damage to living enemies here |
| Shadow Muneira | 2 / 1 / 4 | Dark Command, suppress the highest-Attack newly deployed enemy here on entry |
| Bonbibi | 6 / 0 / 2 | Sanctuary of the Forest, local formation heal and current-turn Full Shield |

| Fingerprint | SHA-256 |
|---|---|
| Active gameplay catalog, JSON in catalog order with artwork URLs excluded | `290d67622afc671a03b5f282aeb28a18a67233c89ee803044343354b6f0822ee` |
| Raw 18-location definition file | `c88422a80698685041460cd5344fbb99f46d99f4559825fc3da731c5fbbe2fb2` |
| G1 Normal bot source | `a5a62813a7e67fec7128120eaf5548eb881257c91969c03fa7a728aa6222e62e` |

The original balance evidence remains archived. G3 used a 24-match headless smoke sweep with zero integrity failures. [V3.1 rules and mechanics](TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md) · [V3.1 definitions](TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md) · [G2 experiment evidence](TIN_ELAKA_COMBAT_V3_1_EXPERIMENT_REPORT.md)

## Focused gameplay

- The leader fixtures exercised an established, injured Guardian formation, both initiative orders, protected and unprotected incoming damage, and Chhayaraj's entry damage before the basic pool. Browser playback showed Bonbibi's shield and cleared it on rematch.
- The live production catalog placed Shadow Shakib at exactly 5 Energy on turn five and with a 1-Energy play on turn six. At Meghshikhor he reached 9 Attack with two enemies present, combining the printed 5, the existing location +2 and Dark Grand Entrance +2.
- Guardian Tahsaan healed wounded allies in formation, used Ward 1 only at zero actual healing, preserved stronger Ward and had no fallback target when alone. Healing and protection projections consumed engine events.
- Shadow Tahsaan and Guardian Nahid reactivated older eligible allies for the same simultaneous combat pool. The focused engine fixtures checked mutual lethal, the final character and location effects before scoring, and expiry. Fast, reduced-motion and skipped turn-six playback produced the same final match state.

## Automated and browser verification

| Check | Result |
|---|---|
| Full Vitest suite | 512 passed across 20 files |
| TypeScript, ESLint, production build | Passed |
| Headless production-engine smoke | 24 completed, 0 integrity failures |
| Production preview in Chrome | 20 focused checks passed, then four V3.1 follow-up checks passed |

**Desktop.** The checks exercised the main menu, faction setup, legacy deck repair and saved deck selection, faction-specific inspectors, drag-and-drop, Energy reservation and tap-to-undo, turn locking, location descriptions, cinematic feedback, and rematch. Seeded V3.1 matches verified Victory (seed 2), Defeat (seed 7) and Draw (seed 11), each with the expected final HP on all three lanes and a working return to the menu.

**Touch emulation.** The 390 × 844 Shadow V3.1 journey covered collection and hand inspection, touch deployment, six turns and results. Bonbibi's spotlight fit the viewport, the shield was visible, and Skip and rematch cleared presentation state. The narrow 320 × 568 legacy-practice check covered saved audio, speed, reduced motion and cinematic settings, six turns, rematch, concede and return to the menu. Focused checks also exercised touch drag, audio prompt unlocking and volume controls. Mobile coverage used desktop Chrome touch emulation.

**Fixes and known issues.** The verified workflows required no production code fixes. G3 added assertions for live Shakib affordability and location bonuses, locked-state serialization and privacy, playback parity, Energy undo, and the three V3.1 result transitions. No release-blocking functional bugs were found in the checked workflows. Physical-device behavior and perceived fairness are pending manual verification.

## Multiplayer readiness

| Area | Verified today | Phase 9 gap |
|---|---|---|
| Determinism and separation | Seeded RNG, stable targeting, synchronous resolver and deterministic event IDs. React and animation observe engine results. A locked V3.1 snapshot survived a JSON round trip, then produced the same ordered events and next state. | Define a versioned snapshot/event encoding and verify replay across supported server and client runtimes. Persist the authoritative state, PRNG position, revision and event cursor together. |
| Plan submission | Both factions use `applyCommand` and the same `validatePlan` checks for ownership, cost, capacity and locks. V3.1 keeps both plans private until both lock. | Derive side from the authenticated seat. Validate input types at ingress and process each match serially with a revision/turn precondition. Apply the second lock and resolver commit atomically. |
| Privacy | `getPlayerView` exposes the viewing side's hand and plan, visible locations and public counts. Opponent draw and plan-edit events are private. Before both locks, no opponent plan size or Energy spend is disclosed. The local client can hold full state for practice. | Send only recipient-specific projections from the server. Keep raw state, deck order, hidden lanes, seed, pending plans and raw event logs server-side. Define versioned event redaction and client cursor handling for omitted private events. |
| Version pinning | Authoritative state records `ruleVersion` and `contentVersion`. The frozen release snapshot identifies the exact catalog and handlers. | `MatchConfig` selects the V3 family, `PlayerView` lacks the exact revision, and the resolver uses the active catalog. Pin a versioned engine/content bundle per match and keep it available for resumption. Reject unknown versions explicitly before loading. |
| Duplicate and invalid commands | The engine rejects duplicate queueing and lock commands, invalid cards and plans, and actions outside the allowed phase. Failed commands return the previous authoritative state and no events. | Add request IDs and idempotent acknowledgments. A repeated valid reorder can currently emit a new event, and a stale command can still be legal in a later revision. Add ordering and retry checks at the command boundary. |
| Synchronized presentation | Events include ordered IDs, sources, targets, HP deltas, reactions and simultaneous batch IDs. The client can skip animation while preserving outcomes. | Define public resolution frames, batch boundaries, sequence recovery, snapshot resync and reconnect. Engine observer metadata used by local playback is internal and needs a deliberate wire representation. |
| Single-player coexistence | Practice already supplies a human plan and a redacted Normal AI plan through the engine. The explicit legacy V2 route and saved deck lists remain functional. | Keep local practice on a local adapter. Build a separate authoritative match adapter for remote seats and keep the engine shared. |

Phase 9 should start with the command and snapshot contracts, version pinning, recipient-redaction tests and local replay of two authoritative seats. Add reconnect and synchronized presentation after those contracts are stable.

## Human verification and open items

The [12-match human playtest guide](TIN_ELAKA_V3_1_HUMAN_PLAYTEST.md) is ready. No human playtest results or physical-device QA were supplied. Guardian sustain remains the priority for manual verification following its lower G2 simulation win rate. Sample turn-five Shakib, turn-six split pressure and both initiative orders before interpreting perceived fairness.

The pre-multiplayer checkpoint is in the separate `tin-elaka-pre-multiplayer` Git repository under the session artifacts, tagged `single-player-v3.1-freeze`. It preserves the working source, reports, tests, lockfile and referenced assets without changing the project's Git index or branch.
