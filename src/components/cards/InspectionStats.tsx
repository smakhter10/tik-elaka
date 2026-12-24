import { StatBadge } from "./StatBadge";

export function InspectionStats({ energy, attack, hp, maxHp, current = false }: {
  energy?: number;
  attack: number;
  hp: number;
  maxHp: number;
  current?: boolean;
}) {
  return (
    <div className="te-detail__stats te-inspection-stats" aria-label={current ? "Current stats" : "Printed stats"}>
      {energy !== undefined && <div className="te-detail__stat">
        <StatBadge kind="energy" value={energy} size="lg" />
        <span className="te-detail__stat-label">Energy</span>
      </div>}
      <div className="te-detail__stat">
        <StatBadge kind="power" value={attack} size="lg" />
        <span className="te-detail__stat-label">{current ? "Current Attack" : "Attack"}</span>
      </div>
      <div className="te-detail__stat">
        <StatBadge kind="hp" value={hp} max={maxHp} size="lg" />
        <span className="te-detail__stat-label">{current ? "Current HP" : "HP"}</span>
      </div>
    </div>
  );
}
