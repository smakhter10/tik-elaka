import type { ReactNode } from "react";
import { BATTLEFIELD_ARTWORK } from "../../data/artwork";
import "./battlefield.css";

/**
 * Full-viewport Between the Realms background. Both original WebPs stay in
 * the DOM; a CSS orientation media query shows the 16:9 desktop artwork on
 * landscape viewports and the 9:16 mobile artwork on portrait viewports.
 * `object-fit: cover` preserves the artwork's aspect ratio (no stretching).
 */
export function BattlefieldBackground({ children }: { children?: ReactNode }) {
  return (
    <div className="bf-bg" aria-hidden="true">
      <img
        className="bf-bg__img bf-bg__img--desktop"
        src={BATTLEFIELD_ARTWORK.desktop}
        alt=""
        draggable={false}
        decoding="async"
        data-testid="battlefield-bg-desktop"
      />
      <img
        className="bf-bg__img bf-bg__img--mobile"
        src={BATTLEFIELD_ARTWORK.mobile}
        alt=""
        draggable={false}
        decoding="async"
        data-testid="battlefield-bg-mobile"
      />
      <div className="bf-bg__vignette" />
      <div className="bf-bg__scrim bf-bg__scrim--top" />
      <div className="bf-bg__scrim bf-bg__scrim--bottom" />
      {children}
    </div>
  );
}
