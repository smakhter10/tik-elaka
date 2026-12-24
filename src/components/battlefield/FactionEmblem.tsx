import type { Side } from "../../engine/types";
import { gameplayArt } from "../../data/gameplayArt";

interface FactionEmblemProps {
  side: Side;
  className?: string;
}

export function FactionEmblem({ side, className }: FactionEmblemProps) {
  const name = side === "GUARDIAN" ? "alokjoti" : "chhayabahini";
  return <img className={["bf-emblem", className].filter(Boolean).join(" ")}
    src={gameplayArt(`emblems/${name}-emblem.webp`)} alt="" draggable={false} />;
}
