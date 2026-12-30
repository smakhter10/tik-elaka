import { BookOpen, History, Layers, Settings2, DoorOpen, LibraryBig } from "lucide-react";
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
        {resumeOnline && <button type="button" className="te-title-play" onClick={() => openOnline("room")}>Resume Match</button>}
        {online && !resumeOnline && <button type="button" className="te-title-play" onClick={() => openOnline("quick")}>Quick Match</button>}
        {!online && <button type="button" className="te-title-play" data-testid="play"
          onClick={() => goTo(hasActiveMatch ? "battle" : "setup")}>
          {hasActiveMatch ? "Resume Match" : "Play"}
        </button>}
        {online && <nav className="te-menu__online" aria-label="Play modes">
          <button type="button" className="te-action" onClick={() => openOnline("room")}><DoorOpen aria-hidden="true" /> Private Battle</button>
          <button type="button" className="te-action" data-testid="play" onClick={() => goTo(hasActiveMatch ? "battle" : "setup")}>
            {hasActiveMatch ? "Resume Practice" : "Practice"}
          </button>
        </nav>}
        <nav className="te-menu__links" aria-label="Main menu">
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("deck")} data-testid="open-deck-builder">
            <Layers aria-hidden="true" /> Deck Builder
          </button>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("collection")}>
            <LibraryBig aria-hidden="true" /> Card Collection
          </button>
          {playerId && <button type="button" className="te-action te-action--quiet" onClick={() => goTo("history")}>
            <History aria-hidden="true" /> Match History
          </button>}
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("howto")}>
            <BookOpen aria-hidden="true" /> How to Play
          </button>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("settings")}>
            <Settings2 aria-hidden="true" /> Settings
          </button>
        </nav>
      </div>
      <small className="te-menu__release">v{version}</small>
    </main>
  );
}
