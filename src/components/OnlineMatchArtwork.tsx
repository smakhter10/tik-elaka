import { useText } from "../i18n/useText";
import type { ReactNode } from "react";
import { SCREEN_ART } from "../data/screenArt";
import { otherSide } from "../engine/helpers";
import type { Side } from "../engine/types";
import type { PublicPlayerIdentity } from "../multiplayer/protocol";
import { avatarArtworkUrl } from "../services/account";
import { FACTION_TITLE } from "../utils/describe";
import { FactionEmblem } from "./battlefield/FactionEmblem";

export function OnlineLoading({ title, children }: { title: string; children?: ReactNode }) {
  return <main className="te-loading">
    <img className="te-scene-art" src={SCREEN_ART.loading} alt="" />
    <div className="te-loading__label">
      <img className="te-loading__logo" src={SCREEN_ART.logo} alt="" />
      <h1>{title}</h1>
      {children}
    </div>
  </main>;
}

export function BattleLoading() {
  const t = useText();
  return <OnlineLoading title={t("Preparing the battlefield")}>
    <progress aria-label={t("Connecting to battle")} />
  </OnlineLoading>;
}

export function MatchIntroduction({ side, local, opponent, matchFound = false }: {
  side: Side;
  local: PublicPlayerIdentity | null;
  opponent: PublicPlayerIdentity | null;
  matchFound?: boolean;
}) {
  const t = useText();
  if (matchFound) return <main className="te-match-found" aria-labelledby="match-found-title" data-testid="match-found">
    <img className="te-scene-art" src={SCREEN_ART.loading} alt="" />
    <div className="te-match-found__content">
      <h1 id="match-found-title">{t("Match Found")}</h1>
      <div className="te-match-found__pair" role="status">
        {[{ identity: local, faction: side }, { identity: opponent, faction: otherSide(side) }].map(({ identity, faction }, index) => {
          const avatar = avatarArtworkUrl(identity?.avatarAssetId, faction);
          return <div className="te-match-found__seat" key={faction} data-faction={faction}>
            {avatar ? <img src={avatar} alt="" /> : <FactionEmblem side={faction} />}
            <strong>{identity?.displayName || (index === 0 ? t("You") : t("Opponent"))}</strong>
            <span className="te-match-found__faction"><FactionEmblem side={faction} />{t(FACTION_TITLE[faction])}</span>
            {index === 0 && identity && <small>{t("You")}</small>}
          </div>;
        })}
        <span className="te-match-found__versus" aria-hidden="true">{t("VS")}</span>
      </div>
      <p>{t("Entering battlefield…")}</p>
    </div>
  </main>;
  return <aside className="te-match-intro" role="status" aria-label={t("Match introduction")}>
    {[{ identity: local, faction: side }, { identity: opponent, faction: otherSide(side) }].map(({ identity, faction }, index) => {
      const avatar = avatarArtworkUrl(identity?.avatarAssetId, faction);
      return <div className="te-match-intro__seat" key={faction} data-faction={faction}>
        {index === 1 && <span className="te-match-intro__versus">{t("vs")}</span>}
        {avatar ? <img src={avatar} alt="" /> : <FactionEmblem side={faction} />}
        <div>
          <strong>{identity ? `@${identity.username}` : t(FACTION_TITLE[faction])}</strong>
          {identity && <small>{t(FACTION_TITLE[faction])}</small>}
        </div>
      </div>;
    })}
  </aside>;
}
