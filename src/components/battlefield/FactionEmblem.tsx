import type { Side } from "../../engine/types";

interface FactionEmblemProps {
  side: Side;
  className?: string;
}

/**
 * Restrained UI faction symbols drawn inline (no new artwork assets):
 * Guardian = sun-and-lotus, Shadow = crescent-and-mirror.
 */
export function FactionEmblem({ side, className }: FactionEmblemProps) {
  const classes = ["bf-emblem", className].filter(Boolean).join(" ");
  if (side === "GUARDIAN") {
    return (
      <svg
        className={classes}
        data-emblem="sun-lotus"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="9" r="3.1" fill="currentColor" />
        <g
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          fill="none"
        >
          <path d="M12 2.2v2.1" />
          <path d="M5.7 4.5l1.4 1.5" />
          <path d="M18.3 4.5l-1.4 1.5" />
          <path d="M2.6 9h2.1" />
          <path d="M19.3 9h2.1" />
          <path d="M5.3 13.7l1.5-1.1" />
          <path d="M18.7 13.7l-1.5-1.1" />
        </g>
        <g fill="currentColor" fillOpacity="0.92">
          <path d="M12 21.6c-2-2.2-2-4.9 0-6.8 2 1.9 2 4.6 0 6.8z" />
          <path d="M11.1 21.4c-2.9-.2-4.8-1.7-5.6-4.2 2.6-.2 4.5 1 5.6 4.2z" />
          <path d="M12.9 21.4c2.9-.2 4.8-1.7 5.6-4.2-2.6-.2-4.5 1-5.6 4.2z" />
        </g>
      </svg>
    );
  }
  return (
    <svg
      className={classes}
      data-emblem="crescent-mirror"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M14.6 3.1a8.2 8.2 0 1 0 5.1 12.2 6.7 6.7 0 1 1-5.1-12.2z"
        fill="currentColor"
      />
      <path
        d="M17.4 12.4l3.9 4.1-3.9 4.1-3.9-4.1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M17.4 14.7l1.8 1.8-1.8 1.8-1.8-1.8z" fill="currentColor" fillOpacity="0.85" />
    </svg>
  );
}
