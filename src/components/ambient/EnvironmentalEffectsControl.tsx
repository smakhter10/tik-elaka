import { ENVIRONMENTAL_EFFECTS } from "../../services/preferences";
import { useAppStore } from "../../store/useAppStore";
import { useAmbientPreferences } from "./useAmbientPreferences";

export function EnvironmentalEffectsControl({ compact = false }: { compact?: boolean }) {
  const { level, reduced } = useAmbientPreferences();
  const setLevel = useAppStore((s) => s.setEnvironmentalEffects);
  return (
    <label className={compact ? "bf-settings__row bf-speed-setting bf-environment-setting" : "te-settings-row"}>
      <span><strong>Environmental Effects</strong>
        {reduced ? <small>Paused by reduced motion.</small> :
          !compact && <small>Decorative particles, mist, and lighting</small>}
      </span>
      <select aria-label="Environmental Effects" value={level} onChange={(event) => {
        setLevel(ENVIRONMENTAL_EFFECTS[event.currentTarget.selectedIndex]);
      }}>
        <option value="off">Off</option>
        <option value="low">Low</option>
        <option value="high">High</option>
      </select>
    </label>
  );
}
