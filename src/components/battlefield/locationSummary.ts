import type { PublicLocation } from "../../engine/types";
import { english, type Text } from "../../i18n/text";
import { locationSchedule } from "./battlefieldData";

import { LOCATION_SUMMARIES } from "./locationCopy";

const oncePerSide = new Set(["TE-L03", "TE-L05", "TE-L08", "TE-L10", "TE-L11"]);

export function locationSummary(location: PublicLocation, turn: number, finished = false, t: Text = english) {
  if (!location.revealed || !location.definitionId) return undefined;
  const description = LOCATION_SUMMARIES[location.definitionId];
  if (!description) return undefined;
  const schedule = locationSchedule(location);
  const remaining = schedule.filter((scheduled) => scheduled >= turn && !finished);
  const timing = schedule.length
    ? remaining.length ? t("End T{turns}", { turns: remaining.join(t(" & T")) }) : t("Complete")
    : oncePerSide.has(location.definitionId)
      ? t("G {guardian} · S {shadow}", {
        guardian: t(location.counters.GUARDIAN ? "spent" : "ready"),
        shadow: t(location.counters.SHADOW ? "spent" : "ready"),
      })
      : location.definitionId === "TE-L01" ? t("Turn end") : undefined;
  return { description, timing };
}
