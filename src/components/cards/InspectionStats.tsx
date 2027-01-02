import { StatBadge } from "./StatBadge";
import { useText } from "../../i18n/useText";

export function InspectionStats({ energy, attack, hp, maxHp, current = false }: {
  energy?: number;
  attack: number;
  hp: number;
  maxHp: number;
  current?: boolean;
}) {
  const t = useText();
  return (
    <div className="te-detail__stats te-inspection-stats" aria-label={t(current ? "Current stats" : "Printed stats")}>
      {energy !== undefined && <div className="te-detail__stat">
        <StatBadge kind="energy" value={energy} size="lg" />
        <span className="te-detail__stat-label">{t("Energy")}</span>
      </div>}
      <div className="te-detail__stat">
        <StatBadge kind="power" value={attack} size="lg" />
        <span className="te-detail__stat-label">{t(current ? "Current Attack" : "Attack")}</span>
      </div>
      <div className="te-detail__stat">
        <StatBadge kind="hp" value={hp} max={maxHp} size="lg" />
        <span className="te-detail__stat-label">{t(current ? "Current HP" : "HP")}</span>
      </div>
    </div>
  );
}
