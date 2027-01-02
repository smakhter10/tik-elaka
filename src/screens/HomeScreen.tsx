import { useText } from "../i18n/useText";
import { BookOpen, Layers, Settings2, DoorOpen, Globe } from "lucide-react";
import { useLanguage } from "../i18n/useText";
import { useEffect, useState } from "react";
import { version } from "../../package.json";
import "./cinematicMenu.css";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { AccountEntry } from "../components/AccountEntry";
import { SCREEN_ART } from "../data/screenArt";
import { useAppStore } from "../store/useAppStore";
import { getSupabaseClient, isOnlineTransportReady } from "../services/supabase";
import { useAuthStore } from "../store/useAuthStore";
import { setOnlineRoute } from "../multiplayer/onlineRoute";

export function HomeScreen() {
  const t = useText();
  const language = useLanguage();
  const setLanguage = useAppStore((s) => s.setLanguage);
  const goTo = useAppStore((s) => s.goTo);
  const hasActiveMatch = useAppStore((s) => s.hasActiveMatch);
  const playerId = useAuthStore((s) => s.profile?.onboardingCompleted && s.user?.id ? s.user.id : null);
  const [activePlayer, setActivePlayer] = useState<string | null>(null);
  const online = isOnlineTransportReady();
  const resumeOnline = !!playerId && activePlayer === playerId;
  useEffect(() => {
    if (!online || !playerId) return;
    let mounted = true;
    void getSupabaseClient().then(async (client) => {
      if (!client) return;
      const { data, error } = await client.rpc("get_my_online_activity");
      if (mounted && !error) setActivePlayer(data === true ? playerId : null);
    }).catch(() => { /* Online entry can still reconcile from the lobby. */ });
    return () => { mounted = false; };
  }, [online, playerId]);
  function openOnline(mode: "quick" | "room") {
    setOnlineRoute(true, "", mode);
    goTo("online");
  }
  return (
    <main className="te-menu te-menu--cinematic">
      <picture className="te-scene-art" aria-hidden="true">
        <source media="(orientation: portrait)" srcSet={SCREEN_ART.mobile} />
        <img src={SCREEN_ART.desktop} alt="" fetchPriority="high" />
      </picture>
      <AmbientEffects preset="menu" />
      <div className="te-menu__account">
        <AccountEntry variant="menu" />
      </div>
      <div className="te-menu__content">
        <h1 className="te-menu__mark" aria-label="Tin Elaka">
          <img src={SCREEN_ART.season} width={1200} height={800} alt="Tin Elaka — Season One: The Awakening" fetchPriority="high" />
        </h1>
        {resumeOnline && <button type="button" className="te-title-play" onClick={() => openOnline("room")}>{t("Resume Match")}</button>}
        {online && !resumeOnline && <button type="button" className="te-title-play" onClick={() => openOnline("quick")}>{t("Quick Match")}</button>}
        {!online && <button type="button" className="te-title-play" data-testid="play"
          onClick={() => goTo(hasActiveMatch ? "battle" : "setup")}>
          {hasActiveMatch ? t("Resume Match") : t("Play")}
        </button>}
        {online && <nav className="te-menu__online" aria-label={t("Play modes")}>
          <button type="button" className="te-action" onClick={() => openOnline("room")}><DoorOpen aria-hidden="true" /> {" " + t("Private Battle")}</button>
          <button type="button" className="te-action" data-testid="play" onClick={() => goTo(hasActiveMatch ? "battle" : "setup")}>
            {hasActiveMatch ? t("Resume Practice") : t("Practice")}
          </button>
        </nav>}
        <nav className="te-menu__links" aria-label={t("Main menu")}>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("deck")} data-testid="open-deck-builder">
            <Layers aria-hidden="true" /> {" " + t("Deck Builder")}
          </button>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("howto")}>
            <BookOpen aria-hidden="true" /> {" " + t("How to Play")}
          </button>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("settings")}>
            <Settings2 aria-hidden="true" /> {" " + t("Settings")}
          </button>
        </nav>
        <button type="button" className="te-action te-language-toggle"
          onClick={() => setLanguage(language === "bn" ? "en" : "bn")}>
          <Globe aria-hidden="true" />
          <span lang={language === "bn" ? "en" : "bn"}>{language === "bn" ? "English" : "বাংলা"}</span>
        </button>
      </div>
      <small className="te-menu__release">v{version}</small>
    </main>
  );
}
