import { useAppStore } from "../store/useAppStore";

interface RuleSection {
  heading: string;
  points: string[];
}

const SECTIONS: RuleSection[] = [
  {
    heading: "The goal",
    points: [
      "Control at least two of the three locations after turn 6 to win the match.",
      "Each location (lane) has four Echo slots per side. Echoes in a lane add their current Power to that side's lane score.",
      "If each side claims one lane and the third is tied on score, the side with more surviving HP in that lane claims it. If HP is also tied, the lane is neutral.",
      "If neither side claims two lanes, the side claiming more lanes wins; equal claims are a draw. There is no random tiebreak.",
    ],
  },
  {
    heading: "Setup",
    points: [
      "Each side brings a deck of exactly 12 distinct Echoes chosen from the shared pool of 36. Both factions — Alokjoti (Guardian) and Chhayabahini (Shadow) — use the same Echoes and identical rules.",
      "Shuffle each deck and draw four cards. Draw one more at the start of turns 2–6. An empty deck simply draws nothing.",
      "Three different locations are placed in the three lanes. One location is revealed at the start of each of turns 1, 2 and 3. Until revealed, a lane is fully playable but has no location effects.",
      "Starting initiative is random from the match seed and alternates every turn. Initiative is visible to both sides before planning.",
    ],
  },
  {
    heading: "Each turn",
    points: [
      "1. Reveal — on turns 1–3, one location emerges from the mist and its effects become active.",
      "2. Prepare — both sides set Energy equal to the turn number (1 on turn 1, up to 6 on turn 6) and draw a card on turns 2–6.",
      "3. Plan — secretly queue cards from your hand in any order, choosing a destination lane for each. Total Energy cost must fit your Energy and each lane has four slots per side. Undo and reorder freely before locking.",
      "4. Commit — press Lock Turn (or Pass) to spend Energy and reserve your slots. A locked player only sees a waiting state, never the opponent's choices.",
      "5. Resolve — the initiative side resolves its first card, then the other side, alternating until both queues are empty. Each card is revealed and placed only when it resolves, and all of its effects finish before the next card.",
      "6. End of turn — surviving end-of-turn abilities trigger oldest first, then active locations act from left to right. Then unspent Energy is cleared and the next turn begins.",
    ],
  },
  {
    heading: "Playing cards and abilities",
    points: [
      "A card is placed in the first free slot of its lane at its printed Power and HP. Placement modifiers apply first, then its entry ability, then the location's post-play effect.",
      "Abilities are the only way to deal damage, heal, buff, weaken, summon or move Echoes. There are no basic attacks.",
      "Power never drops below 0. HP is clamped between 0 and maximum HP; Echoes at 0 HP are removed immediately. Healing never exceeds maximum HP.",
      "Ties for 'strongest', 'weakest' or 'oldest' are broken by deployment order, oldest first. 'Newest' means the most recently deployed.",
      "Movement compares current lane scores; the left lane wins ties. If the chosen lane is full, the move fails. Moving never replays entry abilities.",
      "Summoned blank Echoes are 1/1 tokens with no entry ability. They count as allies and occupy slots until removed.",
    ],
  },
  {
    heading: "Locations",
    points: [
      "Every location has its own ability — healing, bonuses, extra draws, movement tricks, power boosts and more. Read the revealed text on each lane card or press Details for its full lore and rules.",
      "A concealed location is a normal playable lane with no modifiers. Changes Echoes earned before a reveal are kept.",
      "Once-per-side location effects can each be used once per side per match, starting from the moment the location is revealed.",
      "During play, lane scores show only the current Power of surviving Echoes. Final location bonuses are added once at the end of turn 6.",
    ],
  },
  {
    heading: "Controls and practice options",
    points: [
      "Select a card from your hand, then choose a destination lane by clicking it or pressing its Deploy button. Click a queued card, or the remove button in the plan queue, to undo it. Use the arrows in the plan queue to change resolution order.",
      "Lock Turn commits your queue. With an empty queue, Lock Turn passes. Pass discards any queued plays and passes.",
      "Practice is untimed by default. You can enable an optional 25-second planning timer on the Home screen. It only counts down while you plan — never during resolution. On timeout your latest valid queue is committed, or you pass if it is empty.",
      "While plays resolve you can watch each step or press Skip resolution. Motion is reduced automatically if your system requests reduced motion.",
      "You may concede at any time from the Concede button; the opponent wins immediately.",
    ],
  },
];

export function HowToPlayScreen() {
  const goTo = useAppStore((s) => s.goTo);
  return (
    <div className="space-y-5">
      <section className="panel overflow-hidden">
        <div className="bg-gradient-to-br from-stone-900 via-stone-800 to-violet-950 px-6 py-7 text-stone-100 sm:px-8">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
            Basic rules tutorial
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">How to Play</h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-stone-300">
            Tin Elaka is a six-turn battle of wits across three mythical locations. Plan in
            secret, commit together, then watch your Echoes awaken one by one. This page summarises
            the core rules; every Echo and location shows its full text in the game.
          </p>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {SECTIONS.map((section) => (
          <section key={section.heading} className="panel p-5">
            <h2 className="text-lg font-extrabold text-stone-900">{section.heading}</h2>
            <ul className="mt-2 space-y-2 text-sm leading-relaxed text-stone-700">
              {section.points.map((point) => (
                <li key={point} className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => goTo("battle")}>
          Enter Practice Battlefield
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => goTo("deck")}>
          Open Deck Builder
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => goTo("home")}>
          Back to Home
        </button>
      </div>
    </div>
  );
}
