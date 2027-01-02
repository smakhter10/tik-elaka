import { useText } from "../i18n/useText";
import { ArrowLeft } from "lucide-react";
import { SCREEN_ART } from "../data/screenArt";
import { useAppStore } from "../store/useAppStore";
import { AccountEntry } from "./AccountEntry";

export function Header() {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const screen = useAppStore((s) => s.screen);
  const results = screen === "results";
  const showAccount = screen !== "auth" && screen !== "account" && screen !== "onboarding";
  return (
    <header className="te-shell-header">
      <button type="button" className="te-brand" onClick={() => goTo("home")} aria-label="Tin Elaka main menu">
        <img src={SCREEN_ART.icon} alt="" />
        <img src={SCREEN_ART.logo} alt="Tin Elaka" />
      </button>
      <div className="te-shell-header__actions">
        {showAccount && <AccountEntry variant="header" />}
        <button type="button" className="te-action te-action--quiet" data-testid={results ? "results-home" : undefined} onClick={() => goTo("home")}>
          <ArrowLeft aria-hidden="true" /> {" " + t("Main Menu")}
        </button>
      </div>
    </header>
  );
}
