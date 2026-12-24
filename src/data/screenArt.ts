import logo from "../../artworks/branding/tin-elaka-logo.webp";
import season from "../../artworks/branding/tin-elaka-season-01-the-awakening.webp";
import icon from "../../artworks/branding/tin-elaka-game-icon.webp";
import desktop from "../../artworks/menu/main-menu-desktop.webp";
import mobile from "../../artworks/menu/main-menu-mobile.webp";
import guardian from "../../artworks/factions/alokjoti-selection.webp";
import shadow from "../../artworks/factions/chhayabahini-selection.webp";
import loading from "../../artworks/loading/loading-screen.webp";
import victory from "../../artworks/results/victory.webp";
import defeat from "../../artworks/results/defeat.webp";
import draw from "../../artworks/results/draw.webp";

export const SCREEN_ART = {
  logo, season, icon, desktop, mobile, loading,
  faction: { GUARDIAN: guardian, SHADOW: shadow },
  result: { Victory: victory, Defeat: defeat, Draw: draw },
};
