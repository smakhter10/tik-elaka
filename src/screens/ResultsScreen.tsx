import { useAppStore } from "../store/useAppStore";
import { SIDE_LABEL } from "../utils/describe";
import type { ResultLane, Side } from "../engine/types";
import { EventLog } from "../components/EventLog";

function claimedLabel(claimedBy: ResultLane["claimedBy"], humanSide: Side): string {
  if (claimedBy === "NEUTRAL") return "Neutral";
  return claimedBy === humanSide ? "You" : "Opponent";
}

export function ResultsScreen() {
  const view = useAppStore((s) => s.view);
  const prefs = useAppStore((s) => s.prefs);
  const log = useAppStore((s) => s.log);
  const matchSeed = useAppStore((s) => s.matchSeed);
  const errorMessage = useAppStore((s) => s.errorMessage);
  const rematch = useAppStore((s) => s.rematch);
  const dismissError = useAppStore((s) => s.dismissError);
  const goTo = useAppStore((s) => s.goTo);

  const result = view?.result;
  const humanSide = prefs.faction;

  if (!view || !result) {
    return (
      <div className="panel p-6 text-center">
        <h1 className="text-xl font-bold text-stone-900">No finished match yet</h1>
        <p className="mt-1 text-sm text-stone-600">
          Play a practice match to see the final result here.
        </p>
        <button type="button" className="btn btn-primary mt-4" onClick={() => goTo("home")}>
          Back to Home
        </button>
      </div>
    );
  }

  const humanWon = result.winner === humanSide;
  const isDraw = result.winner === "DRAW";
  const opponentSide = humanSide === "GUARDIAN" ? "SHADOW" : "GUARDIAN";

  const headline = isDraw
    ? "Draw"
    : humanWon
      ? `Victory for ${SIDE_LABEL[humanSide]}`
      : `Defeat — ${SIDE_LABEL[result.winner as Side]} wins`;

  const reasonText =
    result.reason === "CONCESSION"
      ? result.concededBy === humanSide
        ? "You conceded the match. The opponent was awarded the victory."
        : "The opponent conceded. You are awarded the victory."
      : isDraw
        ? `Both sides claimed ${result.claimed[humanSide]} location${result.claimed[humanSide] === 1 ? "" : "s"}. With no majority, the match is a draw.`
        : `${SIDE_LABEL[result.winner as Side]} claimed ${result.claimed[result.winner as Side]} of 3 locations.`;

  return (
    <div className="space-y-5">
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span>{errorMessage}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismissError}>
            Dismiss
          </button>
        </div>
      ) : null}
      <section
        data-testid="results-panel"
        className={`panel overflow-hidden ${isDraw ? "" : humanWon ? "ring-2 ring-emerald-600" : "ring-2 ring-violet-600"}`}
      >
        <div
          className={`px-6 py-7 text-white sm:px-8 ${
            isDraw
              ? "bg-gradient-to-br from-stone-700 to-stone-900"
              : humanWon
                ? "bg-gradient-to-br from-emerald-800 to-emerald-950"
                : "bg-gradient-to-br from-violet-900 to-stone-950"
          }`}
        >
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
            Match Results · Season One — The Awakening
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl" data-testid="results-headline">
            {headline}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85" data-testid="results-reason">
            {reasonText}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span className="rounded-full bg-white/15 px-3 py-1">
              You: {SIDE_LABEL[humanSide]} · {result.claimed[humanSide]} claimed
            </span>
            <span className="rounded-full bg-white/15 px-3 py-1">
              Opponent: {SIDE_LABEL[opponentSide]} · {result.claimed[opponentSide]} claimed
            </span>
            {matchSeed !== null ? (
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/75">
                Seed {matchSeed}
              </span>
            ) : null}
          </div>
        </div>
      </section>

      <section aria-labelledby="lanes-heading" className="panel p-5">
        <h2 id="lanes-heading" className="text-lg font-extrabold text-stone-900">
          Final lane scores
        </h2>
        <p className="mt-1 text-xs text-stone-600">
          Lane scores include final location bonuses where applicable. Tied scores are broken by
          surviving HP in that lane; if both are equal the lane is neutral.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {result.lanes.map((lane) => {
            const claimed = claimedLabel(lane.claimedBy, humanSide);
            return (
              <article
                key={lane.lane}
                data-testid={`result-lane-${lane.lane}`}
                className={`rounded-xl border-2 p-3 ${
                  lane.claimedBy === "NEUTRAL"
                    ? "border-stone-300 bg-stone-50"
                    : lane.claimedBy === humanSide
                      ? "border-emerald-600 bg-emerald-50/60"
                      : "border-violet-600 bg-violet-50/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-stone-900">Lane {lane.lane + 1}</h3>
                  <span
                    data-testid={`result-lane-${lane.lane}-claimed`}
                    className={`badge ${
                      lane.claimedBy === "NEUTRAL"
                        ? "bg-stone-200 text-stone-700"
                        : lane.claimedBy === humanSide
                          ? "bg-emerald-700 text-white"
                          : "bg-violet-700 text-white"
                    }`}
                  >
                    {claimed}
                  </span>
                </div>
                <table className="mt-2 w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-stone-500">
                      <th scope="col" className="py-1 font-bold">Side</th>
                      <th scope="col" className="py-1 text-right font-bold">Power</th>
                      <th scope="col" className="py-1 text-right font-bold">Bonus</th>
                      <th scope="col" className="py-1 text-right font-bold">Score</th>
                      <th scope="col" className="py-1 text-right font-bold">HP</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className={humanSide === "GUARDIAN" ? "font-semibold" : ""}>
                      <th scope="row" className="py-1 text-left text-emerald-800">Guardian</th>
                      <td className="py-1 text-right">{lane.guardianBaseScore}</td>
                      <td className="py-1 text-right">{lane.guardianBonus > 0 ? `+${lane.guardianBonus}` : "—"}</td>
                      <td className="py-1 text-right font-extrabold" data-testid={`result-lane-${lane.lane}-g-score`}>{lane.guardianScore}</td>
                      <td className="py-1 text-right">{lane.guardianHp}</td>
                    </tr>
                    <tr className={humanSide === "SHADOW" ? "font-semibold" : ""}>
                      <th scope="row" className="py-1 text-left text-violet-800">Shadow</th>
                      <td className="py-1 text-right">{lane.shadowBaseScore}</td>
                      <td className="py-1 text-right">{lane.shadowBonus > 0 ? `+${lane.shadowBonus}` : "—"}</td>
                      <td className="py-1 text-right font-extrabold" data-testid={`result-lane-${lane.lane}-s-score`}>{lane.shadowScore}</td>
                      <td className="py-1 text-right">{lane.shadowHp}</td>
                    </tr>
                  </tbody>
                </table>
              </article>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary px-4 py-2.5"
            onClick={rematch}
            data-testid="rematch"
          >
            Rematch
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => goTo("deck")}
            data-testid="results-edit-deck"
          >
            Edit Deck
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => goTo("home")}
            data-testid="results-home"
          >
            Home
          </button>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <EventLog entries={log} />
        <section className="panel p-5">
          <h2 className="section-title">What happens next?</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-700">
            Rematch starts a fresh match with the same faction and current decks and a new seed.
            Edit Deck lets you change any of the 12 Echoes before your next battle. Each match
            resets all Echoes, flags, once-per-side location counters and Energy.
          </p>
        </section>
      </div>
    </div>
  );
}
