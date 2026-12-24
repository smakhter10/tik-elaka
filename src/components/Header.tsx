import { ArrowLeft } from "lucide-react";
import { SCREEN_ART } from "../data/screenArt";
import { useAppStore } from "../store/useAppStore";

export function Header() {
  const goTo = useAppStore((s) => s.goTo);
  const results = useAppStore((s) => s.screen === "results");
  return (
    <header className="te-shell-header">
      <button type="button" className="te-brand" onClick={() => goTo("home")} aria-label="Tin Elaka main menu">
        <img src={SCREEN_ART.icon} alt="" />
        <img src={SCREEN_ART.logo} alt="Tin Elaka" />
      </button>
      <button type="button" className="te-action te-action--quiet" data-testid={results ? "results-home" : undefined} onClick={() => goTo("home")}>
        <ArrowLeft aria-hidden="true" /> Main Menu
      </button>
    </header>
  );
}
