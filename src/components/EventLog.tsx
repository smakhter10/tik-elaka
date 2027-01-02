import { useLanguage, useText } from "../i18n/useText";
import { Fragment, useEffect, useRef, useState } from "react";
import type { LogEntry } from "../store/useAppStore";
import { SIDE_LABEL } from "../utils/describe";
import "./panels.css";

interface EventLogProps {
  entries: LogEntry[];
  className?: string;
  showHeading?: boolean;
}

const ROUTINE = new Set<LogEntry["type"]>([
  "ENERGY_CHANGED", "CARD_DRAWN", "PLAN_LOCKED", "TURN_STARTED", "TURN_ENDED", "DAMAGE_DEALT",
]);

const eventLabels: Record<LogEntry["type"], string> = {
  TURN_STARTED: "Turn started",
  LOCATION_REVEALED: "Location revealed",
  CARD_DRAWN: "Card drawn",
  PLAN_LOCKED: "Plan locked",
  CARD_DEPLOYED: "Card deployed",
  ABILITY_TRIGGERED: "Ability triggered",
  ATTACK_POOL: "Attacks combined",
  POWER_CHANGED: "Attack changed",
  HP_CHANGED: "HP changed",
  DAMAGE_DEALT: "Damage dealt",
  DAMAGE_PREVENTED: "Damage prevented",
  DAMAGE_RESOLVED: "Damage resolved",
  REACTIVATED: "Echo reactivated",
  WARD_CHANGED: "Ward changed",
  SHIELD_CHANGED: "Shield changed",
  CHARACTER_MOVED: "Echo moved",
  TOKEN_SUMMONED: "Echo summoned",
  CHARACTER_REMOVED: "Echo removed",
  ENERGY_CHANGED: "Energy changed",
  LOCATION_TRIGGERED: "Location ability triggered",
  SCORE_UPDATED: "Score updated",
  TURN_ENDED: "Turn ended",
  ONLINE_PLAYBACK: "Combat playback",
  MATCH_FINISHED: "Match finished.",
  PLAN_CHANGED: "Plan changed",
  INVALID_ACTION: "Action rejected",
};

export function EventLog({ entries, className = "", showHeading = true }: EventLogProps) {
  const t = useText();
  const language = useLanguage();
  const listRef = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? entries : entries.filter((entry) => !ROUTINE.has(entry.type));

  useEffect(() => {
    const el = listRef.current;
    if (el && followLatest.current) el.scrollTop = el.scrollHeight;
  }, [visible.length]);

  return (
    <section aria-label={t("Effect log")} className={`te-event-log ${className}`}>
      {showHeading && <h2 className="te-event-log__title">{t("Effect log")}</h2>}
      <label className="te-event-log__filter">
        <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
        {t("Show all events")}
      </label>
      <ol ref={listRef} data-testid="event-log" className="te-event-log__list"
        aria-label={t("Combat events")} aria-live="polite" tabIndex={0}
        onScroll={(event) => {
          const list = event.currentTarget;
          followLatest.current = list.scrollHeight - list.clientHeight - list.scrollTop < 32;
        }}>
        {visible.length === 0 ? (
          <li className="te-event-log__empty">{entries.length ? t("No combat events yet.") : t("Match events will appear here.")}</li>
        ) : visible.map((entry, index) => {
          const owners = entry.targetOwners?.map((side) => t(SIDE_LABEL[side])).join(t(" and "));
          const actor = entry.actor ? t(SIDE_LABEL[entry.actor]) : undefined;
          const location = entry.locationName ? t(entry.locationName) :
            entry.lane === undefined ? undefined : t("Lane {lane}", { lane: entry.lane + 1 });
          const context = [actor, owners && owners !== actor ? `${t("Target")}: ${owners}` : null, location].filter(Boolean).join(" · ");
          return (
            <Fragment key={entry.id}>
              {visible[index - 1]?.turn !== entry.turn && <li className="te-event-log__turn">{t("Turn") + " "} {entry.turn}</li>}
              <li className="te-log-entry" data-event-type={entry.type} data-actor={entry.actor}>
                {context && <span className="te-log-entry__context">{context}</span>}
                {language === "bn" ? <details>
                  <summary>{t(eventLabels[entry.type])}</summary>
                  <span lang="en">{entry.message}</span>
                </details> : <span>{entry.message}</span>}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </section>
  );
}
