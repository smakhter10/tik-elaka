import { useAppStore } from "./store/useAppStore";
import { Header } from "./components/Header";
import { HomeScreen } from "./screens/HomeScreen";
import { DeckBuilderScreen } from "./screens/DeckBuilderScreen";
import { BattleScreen } from "./screens/BattleScreen";
import { HowToPlayScreen } from "./screens/HowToPlayScreen";
import { ResultsScreen } from "./screens/ResultsScreen";

export default function App() {
  const screen = useAppStore((s) => s.screen);

  // The battlefield is a full-viewport arena: no site header, main padding or footer chrome.
  if (screen === "battle") {
    return <BattleScreen />;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-4 sm:py-6">
        {screen === "home" ? <HomeScreen /> : null}
        {screen === "deck" ? <DeckBuilderScreen /> : null}
        {screen === "howto" ? <HowToPlayScreen /> : null}
        {screen === "results" ? <ResultsScreen /> : null}
      </main>
      <footer className="border-t border-stone-300/70 px-4 py-3 text-center text-xs text-stone-500">
        Tin Elaka: Season One — The Awakening · Local practice prototype · Progress stays in this
        browser only ·{" "}
        <a
          href={`${import.meta.env.BASE_URL || "/"}showcase.html`}
          className="font-semibold text-stone-600 underline decoration-stone-400 underline-offset-2 hover:text-stone-900"
        >
          Card UI Showcase
        </a>
      </footer>
    </div>
  );
}
