import { useText } from "../i18n/useText";
import { Check } from "lucide-react";
import type { Side } from "../engine/types";
import { FACTION_TITLE, SIDE_LABEL } from "../utils/describe";
import { FactionEmblem } from "./battlefield/FactionEmblem";

export function OnlineFactionPicker({ side, disabled, onSelect }: {
  side: Side;
  disabled?: boolean;
  onSelect: (side: Side) => void;
}) {
  const t = useText();
  return <fieldset className="te-online-faction" disabled={disabled}>
    <legend>{t("Faction")}</legend>
    <div className="te-online-faction__choices">
      {(["GUARDIAN", "SHADOW"] as const).map((faction) => <button
        key={faction} type="button" className="te-online-faction__choice"
        data-faction={faction} aria-label={t(FACTION_TITLE[faction])} aria-pressed={side === faction}
        onClick={() => onSelect(faction)}>
        <FactionEmblem side={faction} className="te-online-faction__emblem" />
        <span className="te-online-faction__label">
          <strong>{t(FACTION_TITLE[faction])}</strong>
          <small>{t(SIDE_LABEL[faction])}</small>
        </span>
        {side === faction && <Check className="te-online-faction__check" size={16} aria-hidden="true" />}
      </button>)}
    </div>
  </fieldset>;
}
