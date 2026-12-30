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

export function MatchIntroduction({ side, local, opponent }: {
  side: Side;
  local: PublicPlayerIdentity | null;
  opponent: PublicPlayerIdentity | null;
}) {
  return <aside className="te-match-intro" role="status" aria-label="Match introduction">
    {[{ identity: local, faction: side }, { identity: opponent, faction: otherSide(side) }].map(({ identity, faction }, index) => {
      const avatar = avatarArtworkUrl(identity?.avatarAssetId, faction);
      return <div className="te-match-intro__seat" key={faction} data-faction={faction}>
        {index === 1 && <span className="te-match-intro__versus">vs</span>}
        {avatar ? <img src={avatar} alt="" /> : <FactionEmblem side={faction} />}
        <div>
          <strong>{identity ? `@${identity.username}` : FACTION_TITLE[faction]}</strong>
          {identity && <small>{FACTION_TITLE[faction]}</small>}
        </div>
      </div>;
    })}
  </aside>;
}
