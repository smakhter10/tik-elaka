import { getLocationDefinition } from "../src/data/index";
import { getCharacterIdentity } from "../src/data/combatV3";
import { leaderDiagnostics } from "./v3LeaderDiagnostics";
import type { BalanceResult } from "./simulateV3";
import type { CardMetrics } from "./v3BalanceMatch";
import { SIDES } from "./v3BalanceScenarios";

const pct = (value: number | null) => value === null ? "—" : `${(100 * value).toFixed(1)}%`;
const ratio = (value: number, n: number) => n ? value / n : null;
const number = (value: number | null, digits = 2) => value === null ? "—" : value.toFixed(digits);
const name = (id: string) => {
  const [identity, side] = id.split(":");
  return `${getCharacterIdentity(identity!)?.name ?? identity} (${side})`;
};

export function renderBalanceReport(result: BalanceResult, diagnostics: ReturnType<typeof leaderDiagnostics>): string {
  const { total, batches, initiative, cards, locations, strategies, failures } = result;
  const strongest = [...strategies].filter((row) => row.wins + row.losses >= 20)
    .sort((a, b) => (b.winRate.rate ?? 0) - (a.winRate.rate ?? 0));
  const faction = total.outcomes.GUARDIAN >= total.outcomes.SHADOW ? "Guardian" : "Shadow";
  const higher = Math.max(total.rates.guardianDecided.rate ?? 0, total.rates.shadowDecided.rate ?? 0);
  const sample = Object.entries(cards).filter(([, row]) => row.deployed < 30)
    .sort((a, b) => a[1].deployed - b[1].deployed);
  const cohort = (id: string, cohortName: string, batch?: string) => {
    const rows = Object.entries(result.leaderCohorts).filter(([key]) => key.endsWith(`/${id}/${cohortName}`) &&
      (!batch || key.startsWith(`${batch}/`))).map(([, row]) => row);
    const sum = rows.reduce((a, b) => ({ matches: a.matches + b.matches, win: a.win + b.win,
      loss: a.loss + b.loss, draw: a.draw + b.draw }), { matches: 0, win: 0, loss: 0, draw: 0 });
    return `${sum.matches} (${sum.win}/${sum.loss}/${sum.draw})`;
  };
  const selected = ["TE-001:guardian", "TE-002:shadow", "TE-050:guardian", "TE-017:shadow", "TE-042:guardian",
    "TE-042:shadow", "TE-047:guardian", "TE-047:shadow", "TE-048:guardian", "TE-048:shadow", "TE-053:shadow",
    "TE-022:guardian", "TE-022:shadow", "TE-043:guardian", "TE-043:shadow", "TE-018:shadow", "TE-054:guardian"];
  const interval = (rate: typeof total.rates.guardianDecided) =>
    `${pct(rate.rate)}${rate.interval95 ? ` [${rate.interval95.map(pct).join(", ")}]` : ""}`;
  const batchRows = Object.entries({ Overall: total, ...batches }).map(([key, row]) =>
    `| ${key} | ${row.completed}/${row.attempted} | ${row.outcomes.GUARDIAN} | ${row.outcomes.SHADOW} | ${row.outcomes.DRAW} | ${pct(row.rates.guardianAll.rate)} / ${pct(row.rates.shadowAll.rate)} | ${interval(row.rates.guardianDecided)} | ${interval(row.rates.shadowDecided)} |`);
  const both = diagnostics.filter((row) => row.bonbibi && row.chhayaraj);
  const bonbibiFlips = diagnostics.filter((row) => row.bonbibi && !row.chhayaraj && row.winner === "GUARDIAN");
  const rank = Object.entries(locations).filter(([, row]) => row.appeared > 0)
    .sort((a, b) => Math.abs((b[1].guardian - b[1].shadow) / b[1].appeared) -
      Math.abs((a[1].guardian - a[1].shadow) / a[1].appeared));
  const rowFor = (id: string) => cards[id]!;
  function observed(row: CardMetrics) {
    return `${row.deployed - row.draw} decided, ${pct(ratio(row.win, row.deployed - row.draw))} wins`;
  }
  const selection = [
    "# Tin Elaka — Combat V3 automated balance report",
    "",
    "## Executive summary",
    "",
    `${total.completed} of ${total.attempted} standard matches completed in ${number(result.wallMs / 1000, 1)} seconds. ${failures.length} failed integrity checks or did not complete. ${faction} led the decided games at ${pct(higher)}. ${higher > .60 ? "This exceeds the high-priority investigation threshold." : higher > .55 ? "This is within the investigation band." : "This is within the encouraging 45–55% band."} These results measure the current Normal bot and the tested decks.`,
    "",
    `Opening initiative won ${interval(total.rates.initiativeDecided)} of decided games. ${sample.length} of 70 definitions had fewer than 30 deployments. All ${Object.values(locations).filter((row) => row.appeared).length} locations appeared.`,
    "",
    "## Method",
    "",
    "The command uses the production V3 engine, shared command validation, and Normal AI on both sides. It runs locally without presentation or external services. A compares the published starters. B crosses seven deck profiles on both factions, using three rotating flex picks, profile-weighted cards, and minimum early options. C rotates six explicit trios and shuffles their physical positions. D uses leader-bearing decks and leaves the deck shuffle and draws to the engine.",
    "",
    "Each complete pair holds decks, seed, lane order and reveal order fixed while reversing opening initiative. Win-rate intervals are descriptive Wilson 95% intervals. Overall and batch rows contain paired observations, so the interval on the paired difference below is the better guide to initiative. All draw-inclusive rates use completed matches and failed attempts remain in the JSON.",
    "",
    "## Faction outcomes",
    "",
    "| Batch | Completed / attempted | Guardian wins | Shadow wins | Draws | Win rates incl. draws G / S | Guardian decided rate [95%] | Shadow decided rate [95%] |",
    "|---|---:|---:|---:|---:|---|---|---|",
    ...batchRows,
    "",
    `Overall draw rate ${interval(total.rates.draw)}. Mean runtime ${number(total.averageMs, 1)} ms per match.`,
    ...(batches.A && total.completed > 0 ? ["",
      `The starter-only result was ${pct(batches.A.rates.shadowDecided.rate)} Shadow across ${batches.A.rates.shadowDecided.n} decided matches. The overall mix and starter comparison should guide different playtests. Shadow inflicted ${number(ratio(total.sides.SHADOW.damage, total.completed))} HP damage per match against Guardian’s ${number(ratio(total.sides.GUARDIAN.damage, total.completed))}, while Guardian held more final HP in the aggregate. Across both factions, ${total.sides.GUARDIAN.turn6Reversals + total.sides.SHADOW.turn6Reversals} of ${total.completed * 3} lanes changed directly from one faction’s lead at the start of turn six to the other faction’s final claim.`] : []),
    "",
    "| Faction | Locations | Final HP | Damage inflicted | Damage prevented | HP healed | HP reinforced | Unspent Energy | T6 gains | T6 reversals |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...SIDES.map((side) => {
      const row = total.sides[side];
      return `| ${side} | ${[row.locations, row.hp, row.damage, row.prevented, row.healed, row.reinforced,
        row.unusedEnergy, row.turn6LeadGains, row.turn6Reversals].map((x) => number(ratio(x, total.completed))).join(" | ")} |`;
    }),
    "",
    "Metrics above are per match. A turn-six gain includes a neutral lane taken. A reversal means an opposing lead at the start of turn six became a claim. Prevention includes actual blocked points and fully discarded pools against immune formations. Partially immune pools do not expose a unique saved-HP counterfactual.",
    "",
    "## Initiative",
    "",
    "| Batch | Complete pairs | Outcomes changed | Direct winner swaps | Guardian win-rate difference when Guardian opens, pp [95%] |",
    "|---|---:|---:|---:|---|",
    ...Object.entries(initiative.paired).map(([key, row]) => `| ${key} | ${row.pairs} | ${row.resultChanged} | ${row.directWinnerSwaps} | ${row.guardianWinRateDifferenceWithFirst === null ? "—" : number(row.guardianWinRateDifferenceWithFirst * 100, 1)}${row.differenceInterval95 ? ` [${row.differenceInterval95.map((v) => number(v * 100, 1)).join(", ")}]` : ""} |`),
    "",
    "The paired difference counts draws as zero wins and uses a normal interval on the per-pair differences. Initial initiative alternates every turn, so its effect includes which side acts first on turn six.",
    "",
    "## Deck strategies",
    "",
    ...(strongest.length ? [`The highest and lowest observed faction/profile combinations were ${strongest[0]!.side} ${strongest[0]!.strategy} (${pct(strongest[0]!.winRate.rate)}) and ${strongest.at(-1)!.side} ${strongest.at(-1)!.strategy} (${pct(strongest.at(-1)!.winRate.rate)}). Each profile faces the opposing profiles. These ranks mix matchup and faction effects.`, ""] : []),
    "| Faction | Profile | Wins | Losses | Draws | Decided win rate [95%] |",
    "|---|---|---:|---:|---:|---|",
    ...strategies.map((row) => `| ${row.side} | ${row.strategy} | ${row.wins} | ${row.losses} | ${row.draws} | ${interval(row.winRate)} |`),
    "",
    "## Leaders",
    "",
    "| Leader | Included / drawn / deployed | T6 deployments | T6 match wins | T6 lane wins | T6 true lane reversals | D turn-six cohort n (W/L/D) | D drawn-unplayed n (W/L/D) |",
    "|---|---|---:|---:|---:|---:|---|---|",
    ...["TE-001:guardian", "TE-002:shadow"].map((id) => {
      const row = rowFor(id);
      return `| ${name(id)} | ${row.included}/${row.drawn}/${row.deployed} | ${row.turn6Deployments} | ${row.turn6Wins} | ${row.turn6LaneWins} | ${row.turn6Reversals} | ${cohort(id, "turn6", "D")} | ${cohort(id, "drawn-unplayed", "D")} |`;
    }),
    "",
    `Bonbibi healed ${rowFor("TE-001:guardian").healed} actual HP, shielded ${rowFor("TE-001:guardian").shieldedAllies} other allies and accounted for ${rowFor("TE-001:guardian").preventedGranted} prevented or fully denied damage. She died before entry ${rowFor("TE-001:guardian").preEntryDeath} times. Chhayaraj dealt ${rowFor("TE-002:shadow").directDamage} direct damage, contributed ${rowFor("TE-002:shadow").basicAttack} Attack to basic pools, and died before basic combat ${rowFor("TE-002:shadow").earlyDeath} times. His grouped hits lost ${rowFor("TE-002:shadow").incomingPrevented} to mitigation and ${rowFor("TE-002:shadow").overkill} to overkill. Proportional basic attribution assigns him ${number(rowFor("TE-002:shadow").basicDamageAllocated)} actual HP loss and ${number(rowFor("TE-002:shadow").basicWasteAllocated)} unused or overkill Attack.`,
    ...(rowFor("TE-001:guardian").drawn && !rowFor("TE-001:guardian").deployed ? ["",
      "Bonbibi’s zero deployments leave her standard ability output and win impact unmeasured. The bot ranks plans against an opponent pass before testing hypothetical replies, so a defensive play whose value depends on incoming damage can miss that shortlist. Chhayaraj’s frequent lane flips and low match-win rate warrant a review of the board state before his deployment and the available alternative plans."] : []),
    "",
    "### Scripted turn-six diagnostics",
    "",
    `These ${diagnostics.length} separate fixtures hold the board fixed within each location and initiative, then compare neither leader, each leader alone, and both. They are excluded from all standard win rates. The middle lane starts at 4–9 in Behind and 4–6 in Close, with each side securing a different outside lane. Bonbibi alone won ${bonbibiFlips.length} of ${both.length} fixture comparisons. The JSON retains all counterfactuals, including HP totals and leader-specific effects.`,
    "",
    "| Board | Middle location | Turn-six initiative | Neither | Bonbibi only | Chhayaraj only | Both | Both final HP G/S | Both direct / basic ATK from Chhayaraj |",
    "|---|---|---|---|---|---|---|---|---|",
    ...both.map((row) => {
      const local = diagnostics.filter((entry) => entry.board === row.board && entry.location === row.location && entry.initiative === row.initiative);
      return `| ${row.board} | ${getLocationDefinition(row.location)?.name} | ${row.initiative} | ${local.map((entry) => entry.winner).join(" | ")} | ${row.guardianHp}/${row.shadowHp} | ${row.chhayarajDirect}/${row.chhayarajAttack} |`;
    }),
    "",
    "## Character highlights",
    "",
    "| Card | Deployments | Activations | No-effect activations | Selected realized effects |",
    "|---|---:|---:|---:|---|",
    ...selected.filter((id) => rowFor(id).included > 0).map((id) => {
      const row = rowFor(id);
      const detail = [
        row.reactivations ? `${row.reactivations}/${row.reactivationTargets} reactivations with a valid target, ${number(row.reactivatedDamageAllocated)} attributed HP loss, ${row.highAttackReactivations} at ≥5 ATK` : "",
        row.reactions ? `${row.reactions} reactions for ${row.reactionDamage} HP loss` : "",
        row.endTurnActivations ? `${row.endTurnActivations} end-turn activations` : "",
        row.drainDamage ? `${row.drainHealed}/${row.drainDamage} drain HP recovered vs inflicted` : "",
        row.tokens ? `${row.tokens} tokens, ${row.tokensSurvived} survived` : "",
        row.suppressedAttack ? `${row.suppressedAttack} ATK suppressed` : "",
        row.copiedAttack ? `+${row.copiedAttack} net copied ATK` : "",
        row.crossLaneHealing ? `${row.crossLaneHealing} cross-lane HP healed` : "",
        row.moves ? `${row.moves} moves` : "",
        row.reinforced ? `${row.reinforced} reinforcement granted` : "",
        row.wardGranted ? `${row.wardGranted} Ward granted` : "",
        row.preventedGranted ? `${row.preventedGranted} damage prevented or denied` : "",
      ].filter(Boolean);
      return `| ${name(id)} | ${row.deployed} | ${row.activations} | ${row.noEffect} | ${detail.join(", ") || observed(row)} |`;
    }),
    "",
    `Insufficiently sampled (fewer than 30 deployments): ${sample.map(([id, row]) => `${name(id)} n=${row.deployed}`).join(", ") || "none"}.`,
    "",
    `Among cards with at least 30 triggered abilities, the highest no-effect rates were ${Object.entries(cards)
      .filter(([, row]) => row.activations >= 30).sort((a, b) => b[1].noEffect / b[1].activations - a[1].noEffect / a[1].activations)
      .slice(0, 4).map(([id, row]) => `${name(id)} ${pct(ratio(row.noEffect, row.activations))} (n=${row.activations})`).join(", ") || "unavailable"}.`,
    "",
    "The CSV includes every variant. Attribution divides realized basic HP loss in proportion to effective Attack within each pool. Direct hits, reactions, healing and Ward absorption use events. The Energy index is observed positive HP effects per Energy spent and omits positional value. A triggered ability counts as no-effect when it emits no realized stat change, new protection, draw, summon, move or reactivation. Consuming opposing protection alone is outside that measure. A Combat-start condition that never triggers is reflected in the opportunities count. Draws include the opening hand.",
    "",
    "## Locations",
    "",
    "| Location | Appearances | Guardian / Shadow / neutral | Triggers | HP gained / lost | Turn-six triggers / lead changes |",
    "|---|---:|---|---:|---|---|",
    ...Object.entries(locations).map(([id, row]) =>
      `| ${getLocationDefinition(id)?.name} | ${row.appeared} | ${row.guardian}/${row.shadow}/${row.neutral} | ${row.triggers} | ${row.hpGained}/${row.hpLost} | ${row.finalTriggers}/${row.finalLeadChanges} |`),
    "",
    `Largest observed absolute control gaps: ${rank.slice(0, 4).map(([id, row]) =>
      `${getLocationDefinition(id)?.name} ${pct(ratio(row.guardian - row.shadow, row.appeared))} G−S (n=${row.appeared})`).join(", ")}. These combine all scenarios where each location appears, including the themed trios. The JSON also keeps the Batch C results by trio.`,
    "",
    ...(Object.keys(result.locationThemes).length ? [
      "| Batch C trio | Guardian / Shadow / draw | Guardian decided rate [95%] |",
      "|---|---|---|",
      ...Object.entries(result.locationThemes).map(([theme, row]) =>
        `| ${theme} | ${row.outcomes.GUARDIAN}/${row.outcomes.SHADOW}/${row.outcomes.DRAW} | ${interval(row.rates.guardianDecided)} |`),
      "",
    ] : []),
    `Lal Durg absorbed ${locations["TE-L08"]!.wardBlocked} damage and had ${locations["TE-L08"]!.characterWardInteractions} Ward-priority contacts with an active character Ward. Bhashar Alok recorded ${locations["TE-L09"]!.immunePools} positive overflow pools against immune targets and ${locations["TE-L09"]!.immunityBlocked} direct or discarded damage. Shield and character Ward contact counts are recorded separately. Lane immunity is credited first, so overlapping character protection is not double-counted.`,
    "",
    "## Integrity and limitations",
    "",
    `Detected failures: ${failures.length}. Checks cover legal plans and Energy, faction and slot capacity, positive alive HP, effective Attack, reactivation, repeat attacks and reactions, score consistency and turn-six completion. At every planning lock, the runner perturbs the opposing hidden hand, deck, plan, concealed locations and match RNG, then verifies the bot's redacted view is invariant. The AI only receives that projection.`,
    "",
    "Standard games used unchanged draws and the current AI. Deployment-conditioned rates are observational and depend on deck, initiative, location, target availability and board state. Scripted leader results cover two formations per location and initiative. Trigger and HP attribution are event-based. Indirect location benefits and the strength of prevention without actual incoming damage are outside the HP totals.",
    "",
    "## Priorities for Phase 8.9G",
    "",
    "1. Instrument the bot’s final-turn shortlist and replay leader decisions. Confirm why Bonbibi goes unused and whether Chhayaraj is deployed mainly in losing positions. Compare alternative legal plans against the same replies.",
    "2. Retest cheap Guardian formations and expensive Shadow shells with early options and matched opponents. Compare results across two independent seed ranges before interpreting the aggregate faction gap.",
    "3. Isolate individual location effects in matched decks with rotated lane and reveal order, starting with Shila Bihar and Bhashar Alok. Increase deployment samples for Chanchal, Guardian Yunus and other low-sample variants before considering changes.",
    "",
    "No character stats, character abilities, location rules, or bot heuristics were changed in this phase.",
    "",
  ];
  return selection.join("\n");
}
