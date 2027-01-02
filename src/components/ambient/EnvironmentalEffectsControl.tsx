import { useText } from "../../i18n/useText";
import { ENVIRONMENTAL_EFFECTS } from "../../services/preferences";
import { useAppStore } from "../../store/useAppStore";
import { useAmbientPreferences } from "./useAmbientPreferences";

export function EnvironmentalEffectsControl({ compact = false }: { compact?: boolean }) {
  const t = useText();
  const { level, reduced } = useAmbientPreferences();
  const setLevel = useAppStore((s) => s.setEnvironmentalEffects);
  return (
    <label className={compact ? "bf-settings__row bf-speed-setting bf-environment-setting" : "te-settings-row"}>
      <span><strong>{t("Environmental Effects")}</strong>
        {reduced ? <small>{t("Paused by reduced motion.")}</small> :
          !compact && <small>{t("Decorative particles, mist, and lighting")}</small>}
      </span>
      <select aria-label={t("Environmental Effects")} value={level} onChange={(event) => {
        setLevel(ENVIRONMENTAL_EFFECTS[event.currentTarget.selectedIndex]);
      }}>
        <option value="off">{t("Off")}</option>
        <option value="low">{t("Low")}</option>
        <option value="high">{t("High")}</option>
      </select>
    </label>
  );
}
