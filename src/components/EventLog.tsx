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

export function EventLog({ entries, className = "", showHeading = true }: EventLogProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? entries : entries.filter((entry) => !ROUTINE.has(entry.type));

  useEffect(() => {
    const el = listRef.current;
    if (el && followLatest.current) el.scrollTop = el.scrollHeight;
  }, [visible.length]);

  return (
    <section aria-label="Effect log" className={`te-event-log ${className}`}>
      {showHeading && <h2 className="te-event-log__title">Effect log</h2>}
      <label className="te-event-log__filter">
        <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
        Show all events
      </label>
      <ol ref={listRef} data-testid="event-log" className="te-event-log__list"
        aria-label="Combat events" aria-live="polite" tabIndex={0}
        onScroll={(event) => {
          const list = event.currentTarget;
          followLatest.current = list.scrollHeight - list.clientHeight - list.scrollTop < 32;
        }}>
        {visible.length === 0 ? (
          <li className="te-event-log__empty">{entries.length ? "No combat events yet." : "Match events will appear here."}</li>
        ) : visible.map((entry, index) => {
          const owners = entry.targetOwners?.map((side) => SIDE_LABEL[side]).join(" and ");
          const actor = entry.actor ? SIDE_LABEL[entry.actor] : undefined;
          const location = entry.locationName ?? (entry.lane === undefined ? undefined : `Lane ${entry.lane + 1}`);
          const context = [actor, owners && owners !== actor ? `Target: ${owners}` : null, location].filter(Boolean).join(" · ");
          return (
            <Fragment key={entry.id}>
              {visible[index - 1]?.turn !== entry.turn && <li className="te-event-log__turn">Turn {entry.turn}</li>}
              <li className="te-log-entry" data-event-type={entry.type} data-actor={entry.actor}>
                {context && <span className="te-log-entry__context">{context}</span>}
                <span>{entry.message}</span>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </section>
  );
}
