import { useAppStore } from "../store/useAppStore";
import type { Screen } from "../store/useAppStore";

const NAV: Array<{ screen: Screen; label: string }> = [
  { screen: "home", label: "Home" },
  { screen: "deck", label: "Deck Builder" },
  { screen: "battle", label: "Practice" },
  { screen: "howto", label: "How to Play" },
];

export function Header() {
  const screen = useAppStore((s) => s.screen);
  const goTo = useAppStore((s) => s.goTo);
  const hasActiveMatch = useAppStore(
    (s) => s.rawState !== null && s.rawState.phase !== "FINISHED",
  );

  return (
    <header className="border-b border-stone-300/80 bg-stone-900 text-stone-100">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <button
          type="button"
          onClick={() => goTo("home")}
          className="flex items-baseline gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <span className="text-xl font-black tracking-tight text-amber-300">Tin Elaka</span>
          <span className="hidden text-xs font-medium uppercase tracking-widest text-stone-400 sm:inline">
            Season One — The Awakening
          </span>
        </button>
        <nav aria-label="Primary" className="flex flex-wrap items-center gap-1">
          {NAV.map((item) => {
            const active =
              screen === item.screen || (screen === "results" && item.screen === "battle");
            return (
              <button
                key={item.screen}
                type="button"
                onClick={() => goTo(item.screen)}
                aria-current={active ? "page" : undefined}
                className={`relative rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  active
                    ? "bg-stone-700 text-white"
                    : "text-stone-300 hover:bg-stone-800 hover:text-white"
                }`}
              >
                {item.label}
                {item.screen === "battle" && hasActiveMatch ? (
                  <span
                    className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-400 align-middle"
                    aria-label="(match in progress)"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
