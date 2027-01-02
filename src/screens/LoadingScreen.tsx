import { useText } from "../i18n/useText";
import { useEffect, useState } from "react";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { SCREEN_ART } from "../data/screenArt";
import { BATTLEFIELD_ARTWORK, characterArtworkUrl } from "../data/artwork";
import { useAppStore } from "../store/useAppStore";

export function LoadingScreen({ prepareBattle }: { prepareBattle: () => Promise<unknown> }) {
  const t = useText();
  const view = useAppStore((s) => s.view);
  const goTo = useAppStore((s) => s.goTo);
  const [failed, setFailed] = useState(false);
  const [battleReady, setBattleReady] = useState(false);
  const [screenFailed, setScreenFailed] = useState(false);
  useEffect(() => {
    if (!view) return;
    const background = window.matchMedia("(orientation: portrait)").matches ?
      BATTLEFIELD_ARTWORK.mobile : BATTLEFIELD_ARTWORK.desktop;
    const urls = [background, ...view.hand.flatMap((card) => characterArtworkUrl(card.definitionId, view.side) ?? [])];
    let cancelled = false;
    const timeout = window.setTimeout(() => { cancelled = true; setFailed(true); }, 8000);
    const images = [...new Set(urls)].map((url) => {
      const img = new Image();
      img.src = url;
      return img.decode();
    });
    const artwork = Promise.all(images).then(() => true, () => {
      if (!cancelled) setFailed(true);
      return false;
    });
    const screen = prepareBattle().then(() => {
      if (!cancelled) setBattleReady(true);
      return true;
    }, () => {
      if (!cancelled) setScreenFailed(true);
      return false;
    });
    Promise.all([artwork, screen]).then(([decoded, ready]) => {
      if (decoded && ready && !cancelled) goTo("battle");
    }).finally(() => window.clearTimeout(timeout));
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [view, goTo, prepareBattle]);

  const canProceed = view && !failed && !screenFailed;

  return (
    <main className="te-loading" data-testid="match-loading">
      <img className="te-scene-art" src={SCREEN_ART.loading} alt="" />
      <AmbientEffects preset="loading" />
      <div className="te-loading__label" aria-live="polite">
        <div className="te-loading__mark"><img className="te-loading__logo" src={SCREEN_ART.logo} alt="Tin Elaka" /></div>
        <h1>{canProceed ? t("Preparing the battlefield") : battleReady ? t("Artwork unavailable") : "Battlefield unavailable"}</h1>
        {canProceed ? <>
          <progress aria-label={t("Loading battlefield artwork")} />
          <p>{t("Location scores use surviving HP.")}</p>
        </> : <div className="te-actions">
          <button type="button" className="te-action" onClick={() => goTo("setup")}>{t("Back to setup")}</button>
          {view && battleReady && <button type="button" className="te-action te-action--primary" onClick={() => goTo("battle")}>{t("Continue to battlefield")}</button>}
          {screenFailed && <button type="button" className="te-action te-action--primary" onClick={() => window.location.reload()}>{t("Reload game")}</button>}
        </div>}
      </div>
    </main>
  );
}
