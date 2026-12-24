import { lazy, Suspense, useEffect, useState } from "react";
import { installGameAudio } from "./audio/gameAudioBinding";
import { useAppStore } from "./store/useAppStore";
import { Header } from "./components/Header";
import { HomeScreen } from "./screens/HomeScreen";
import { HowToPlayScreen } from "./screens/HowToPlayScreen";
import { ResultsScreen } from "./screens/ResultsScreen";
import { LoadingScreen } from "./screens/LoadingScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import "./screens/shell.css";

function unavailableScreen() {
  return {
    default: function ScreenUnavailable() {
      const goTo = useAppStore((s) => s.goTo);
      return (
        <section className="te-screen" role="alert">
          <h1>Screen unavailable</h1>
          <div className="te-actions">
            <button type="button" className="te-action" onClick={() => goTo("home")}>Return to menu</button>
            <button type="button" className="te-action" onClick={() => window.location.reload()}>Reload game</button>
          </div>
        </section>
      );
    },
  };
}

const loadBattle = () => import("./screens/BattleScreen");
const BattleScreen = lazy(() => loadBattle().then(({ BattleScreen }) => ({ default: BattleScreen })).catch(unavailableScreen));
const DeckBuilderScreen = lazy(() => import("./screens/DeckBuilderScreen")
  .then(({ DeckBuilderScreen }) => ({ default: DeckBuilderScreen })).catch(unavailableScreen));
const SetupScreen = lazy(() => import("./screens/SetupScreen")
  .then(({ SetupScreen }) => ({ default: SetupScreen })).catch(unavailableScreen));

export default function App() {
  const screen = useAppStore((s) => s.screen);
  const reducedMotion = useAppStore((s) => s.prefs.reducedMotion);
  const goTo = useAppStore((s) => s.goTo);
  const [fromSetup, setFromSetup] = useState(false);

  useEffect(installGameAudio, []);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = reducedMotion ? "true" : "false";
    return () => { delete document.documentElement.dataset.reducedMotion; };
  }, [reducedMotion]);
  useEffect(() => {
    if (screen !== "deck" && screen !== "setup") setFromSetup(false);
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>(".te-shell main h1")?.focus({ preventScroll: true });
  }, [screen]);

  if (screen === "battle") return (
    <Suspense fallback={<main className="te-loading" role="status">Preparing the battlefield</main>}>
      <BattleScreen />
    </Suspense>
  );
  if (screen === "loading") return <LoadingScreen prepareBattle={loadBattle} />;
  if (screen === "home") return <HomeScreen />;

  return (
    <div className="te-shell">
      <Header />
      <main className="te-shell__main">
        <Suspense fallback={<p role="status">Loading…</p>}>
          {screen === "setup" && <SetupScreen showDeckChoice={fromSetup} onManageDecks={() => {
            setFromSetup(true);
            goTo("deck");
          }} />}
          {screen === "deck" && <DeckBuilderScreen onReturnToSetup={fromSetup ? () => goTo("setup") : undefined} />}
        </Suspense>
        {screen === "howto" && <HowToPlayScreen />}
        {screen === "results" && <ResultsScreen />}
        {screen === "settings" && <SettingsScreen />}
      </main>
    </div>
  );
}
