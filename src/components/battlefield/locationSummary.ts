import type { PublicLocation } from "../../engine/types";
import { locationSchedule } from "./battlefieldData";

import { LOCATION_SUMMARIES } from "./locationCopy";

const oncePerSide = new Set(["TE-L03", "TE-L05", "TE-L08", "TE-L10", "TE-L11"]);

export function locationSummary(location: PublicLocation, turn: number, finished = false) {
  if (!location.revealed || !location.definitionId) return undefined;
  const description = LOCATION_SUMMARIES[location.definitionId];
  if (!description) return undefined;
  const schedule = locationSchedule(location);
  const remaining = schedule.filter((scheduled) => scheduled >= turn && !finished);
  const timing = schedule.length
    ? remaining.length ? `End T${remaining.join(" & T")}` : "Complete"
    : oncePerSide.has(location.definitionId)
      ? `G ${location.counters.GUARDIAN ? "spent" : "ready"} · S ${location.counters.SHADOW ? "spent" : "ready"}`
      : undefined;
  return { description, timing };
}
