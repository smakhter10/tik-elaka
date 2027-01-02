import { lazy, Suspense, useEffect, useState } from "react";
import { installGameAudio } from "./audio/gameAudioBinding";
import { useAppStore } from "./store/useAppStore";
import { useAuthStore } from "./store/useAuthStore";
import { Header } from "./components/Header";
import { HomeScreen } from "./screens/HomeScreen";
import { HowToPlayScreen } from "./screens/HowToPlayScreen";
import { ResultsScreen } from "./screens/ResultsScreen";
import { LoadingScreen } from "./screens/LoadingScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { isAuthCallbackPath } from "./services/authUrl";
import { clearOnlineReturn, onlineRoute, setOnlineRoute } from "./multiplayer/onlineRoute";
import { useText, useLanguage } from "./i18n/useText";
import "./screens/shell.css";
import "./screens/account.css";

function unavailableScreen() {
  return {
    default: function ScreenUnavailable() {
      const t = useText();
      const goTo = useAppStore((s) => s.goTo);
      return (
        <section className="te-screen" role="alert">
          <h1>{t("Screen unavailable")}</h1>
          <div className="te-actions">
            <button type="button" className="te-action" onClick={() => goTo("home")}>{t("Return to menu")}</button>
            <button type="button" className="te-action" onClick={() => window.location.reload()}>{t("Reload game")}</button>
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

const AuthScreen = lazy(() => import("./screens/AuthScreen")
  .then(({ AuthScreen }) => ({ default: AuthScreen })).catch(unavailableScreen));
const AuthCallbackScreen = lazy(() => import("./screens/AuthCallbackScreen")
  .then(({ AuthCallbackScreen }) => ({ default: AuthCallbackScreen })).catch(unavailableScreen));
const AccountScreen = lazy(() => import("./screens/AccountScreen")
  .then(({ AccountScreen }) => ({ default: AccountScreen })).catch(unavailableScreen));
const ProfileOnboardingScreen = lazy(() => import("./screens/ProfileOnboardingScreen")
  .then(({ ProfileOnboardingScreen }) => ({ default: ProfileOnboardingScreen })).catch(unavailableScreen));
const PrivateBattleScreen = lazy(() => import("./screens/PrivateBattleScreen")
  .then(({ PrivateBattleScreen }) => ({ default: PrivateBattleScreen })).catch(unavailableScreen));
const LocalDeckImportModal = lazy(() => import("./components/LocalDeckImportModal")
  .then(({ LocalDeckImportModal }) => ({ default: LocalDeckImportModal })).catch(() => ({ default: () => null })));

function initialScreen(): { screen: "authCallback" | "online" | null } {
  if (typeof window === "undefined") return { screen: null };
  return { screen: isAuthCallbackPath(window.location.pathname) ? "authCallback" : onlineRoute().active ? "online" : null };
}

export default function App() {
  const t = useText();
  const screen = useAppStore((s) => s.screen);
  const reducedMotion = useAppStore((s) => s.prefs.reducedMotion);
  const language = useLanguage();
  const goTo = useAppStore((s) => s.goTo);
  const initAuth = useAuthStore((s) => s.initAuth);
  const [fromSetup, setFromSetup] = useState(false);

  useEffect(installGameAudio, []);

  useEffect(() => { document.documentElement.lang = language; }, [language]);

  useEffect(() => {
    const route = initialScreen();
    if (route.screen) useAppStore.setState({ screen: route.screen });
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = reducedMotion ? "true" : "false";
    return () => { delete document.documentElement.dataset.reducedMotion; };
  }, [reducedMotion]);
  useEffect(() => {
    if (screen !== "deck" && screen !== "setup") setFromSetup(false);
    if (screen === "home" && useAppStore.getState().screen === "home") {
      if (onlineRoute().active) setOnlineRoute(false);
      clearOnlineReturn();
    }
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>(".te-shell main h1")?.focus({ preventScroll: true });
  }, [screen]);

  if (screen === "battle") return (
    <Suspense fallback={<main className="te-loading" role="status">{t("Preparing the battlefield")}</main>}>
      <BattleScreen />
    </Suspense>
  );
  if (screen === "loading") return <LoadingScreen prepareBattle={loadBattle} />;
  if (screen === "online") return (
    <Suspense fallback={<main className="te-loading" role="status">{t("Opening online play…")}</main>}>
      <PrivateBattleScreen />
    </Suspense>
  );
  if (screen === "home") return (
    <>
      <HomeScreen />
      <Suspense fallback={null}>
        <LocalDeckImportModal mode="auto" />
      </Suspense>
    </>
  );
  if (screen === "authCallback") return (
    <Suspense fallback={<main className="te-loading" role="status">{t("Completing sign-in")}</main>}>
      <AuthCallbackScreen />
    </Suspense>
  );

  return (
    <div className="te-shell">
      <Header />
      <main className="te-shell__main">
        <Suspense fallback={<p role="status">{t("Loading…")}</p>}>
          {screen === "setup" && <SetupScreen showDeckChoice={fromSetup} onManageDecks={() => {
            setFromSetup(true);
            goTo("deck");
          }} />}
          {(screen === "deck" || screen === "collection") &&
            <DeckBuilderScreen key={screen} collectionOnly={screen === "collection"} onReturnToSetup={fromSetup ? () => goTo("setup") : undefined} />}
          {screen === "auth" && <AuthScreen />}
          {(screen === "account" || screen === "history") && <AccountScreen historyFirst={screen === "history"} />}
          {screen === "onboarding" && <ProfileOnboardingScreen />}
          <Suspense fallback={null}>
            <LocalDeckImportModal mode="auto" />
          </Suspense>
        </Suspense>
        {screen === "howto" && <HowToPlayScreen />}
        {screen === "results" && <ResultsScreen />}
        {screen === "settings" && <SettingsScreen />}
      </main>
    </div>
  );
}
