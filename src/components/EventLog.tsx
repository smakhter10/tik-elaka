import { useEffect, useRef } from "react";
import type { LogEntry } from "../store/useAppStore";
import type { Side } from "../engine/types";

interface EventLogProps {
  entries: LogEntry[];
  className?: string;
}

function actorClasses(actor?: Side): string {
  if (actor === "GUARDIAN") return "border-l-emerald-600";
  if (actor === "SHADOW") return "border-l-violet-600";
  return "border-l-stone-300";
}

export function EventLog({ entries, className = "" }: EventLogProps) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);

  return (
    <section
      aria-label="Effect log"
      className={`panel flex flex-col overflow-hidden ${className}`}
    >
      <h2 className="section-title border-b border-stone-200 px-3 py-2">Effect log</h2>
      <ol
        ref={listRef}
        data-testid="event-log"
        className="max-h-72 space-y-1 overflow-y-auto px-2 py-2 text-sm xl:max-h-[26rem]"
        aria-live="polite"
      >
        {entries.length === 0 ? (
          <li className="px-1 py-2 text-stone-500">
            The chronicle of the match will appear here.
          </li>
        ) : (
          entries.map((entry) => (
            <li
              key={entry.id}
              className={`te-log-entry rounded-r border-l-4 bg-stone-50 px-2 py-1 leading-snug ${actorClasses(entry.actor)}`}
              data-event-type={entry.type}
            >
              <span className="mr-1.5 rounded bg-stone-200 px-1 text-[10px] font-bold uppercase text-stone-600">
                T{entry.turn}
              </span>
              {entry.message}
            </li>
          ))
        )}
      </ol>
    </section>
  );
}
