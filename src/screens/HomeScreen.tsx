import { BookOpen, Layers, Settings2 } from "lucide-react";
import "./cinematicMenu.css";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { SCREEN_ART } from "../data/screenArt";
import { useAppStore } from "../store/useAppStore";

export function HomeScreen() {
  const goTo = useAppStore((s) => s.goTo);
  const hasActiveMatch = useAppStore((s) => s.hasActiveMatch);
  return (
    <main className="te-menu te-menu--cinematic">
      <picture className="te-scene-art" aria-hidden="true">
        <source media="(orientation: portrait)" srcSet={SCREEN_ART.mobile} />
        <img src={SCREEN_ART.desktop} alt="" fetchPriority="high" />
      </picture>
      <AmbientEffects preset="menu" />
      <div className="te-menu__content">
        <h1 className="te-menu__mark" aria-label="Tin Elaka">
          <img src={SCREEN_ART.season} alt="Tin Elaka — Season One: The Awakening" fetchPriority="high" />
        </h1>
        <button type="button" className="te-title-play" data-testid="play"
          onClick={() => goTo(hasActiveMatch ? "battle" : "setup")}>
          {hasActiveMatch ? "Resume Match" : "Play"}
        </button>
        <nav className="te-menu__links" aria-label="Main menu">
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("deck")} data-testid="open-deck-builder">
            <Layers aria-hidden="true" /> Deck Builder
          </button>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("howto")}>
            <BookOpen aria-hidden="true" /> How to Play
          </button>
          <button type="button" className="te-action te-action--quiet" onClick={() => goTo("settings")}>
            <Settings2 aria-hidden="true" /> Settings
          </button>
        </nav>
      </div>
    </main>
  );
}
