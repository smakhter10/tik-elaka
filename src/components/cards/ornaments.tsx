/**
 * Hand-drawn SVG ornaments used by the card system.
 * Kept as inline SVG so they inherit colour, scale with container query units
 * and stay crisp at every card size. No external image assets required.
 */

interface OrnamentProps {
  className?: string;
}

/**
 * Single-tone floral vine for character-card corners.
 * Drawn for a top-left corner; mirror with CSS transforms for the other corners.
 */
export function CornerFlourish({ className }: OrnamentProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <g stroke="currentColor" strokeLinecap="round" fill="none">
        <path d="M5 30C5 16 16 5 30 5" strokeWidth="2.4" />
        <path d="M8 44C7 27 22 9 42 8C50 7.5 56 10 59 15" strokeWidth="1.7" opacity=".85" />
        <path d="M14 36C18 30 24 26 31 24" strokeWidth="1.5" opacity=".8" />
      </g>
      <path d="M16 23C12 17 12 10 16 5C21 9 22 17 19 23Z" fill="currentColor" />
      <path d="M28 13C30 7 36 3 43 3C42 9 37 14 30 15Z" fill="currentColor" opacity=".85" />
      <path d="M34 26C36 20 42 17 49 17C47 23 42 27 35 28Z" fill="currentColor" opacity=".8" />
      <path d="M8 36C3 34 1 29 2 24C7 25 11 30 11 36Z" fill="currentColor" opacity=".75" />
      <circle cx="52" cy="12" r="2.2" fill="currentColor" />
      <circle cx="46" cy="6.5" r="1.3" fill="currentColor" opacity=".7" />
      <circle cx="7" cy="50" r="1.8" fill="currentColor" opacity=".8" />
    </svg>
  );
}

/**
 * Multi-tone Bengali-inspired leaf-and-bud flourish for location panels.
 * Drawn for a top-left corner; mirror with CSS transforms for the other corners.
 */
export function LocationFlourish({ className }: OrnamentProps) {
  return (
    <svg
      viewBox="0 0 72 72"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <g stroke="#F1D285" strokeLinecap="round" fill="none">
        <path d="M6 44C5 26 20 9 40 7C52 6 62 10 68 18" strokeWidth="2.6" />
        <path d="M10 56C11 38 24 22 42 18" strokeWidth="1.8" opacity=".8" />
        <path d="M44 8C50 4 57 4 63 7" strokeWidth="1.8" opacity=".7" />
      </g>
      <path d="M30 12C33 5 40 2 48 2C46 9 40 14 32 15Z" fill="#8FCB6E" />
      <path d="M30 12C36 9 42 6 47 3" stroke="#0E3B38" strokeWidth="1" opacity=".35" />
      <path d="M13 38C7 36 3 30 3 23C9 25 14 31 15 38Z" fill="#8FCB6E" />
      <path d="M25 27C27 20 33 16 40 16C38 23 33 28 26 29Z" fill="#F1D285" />
      <path d="M8 55C3 52 1 46 2 40C8 43 11 49 11 55Z" fill="#F1D285" opacity=".9" />
      <path d="M44 24C47 18 54 16 60 18C57 24 51 28 44 27Z" fill="#E0524A" />
      <path d="M47 27C52 28 57 27 61 23C57 31 49 33 44 30Z" fill="#B8322E" />
      <circle cx="61" cy="36" r="2.2" fill="#F1D285" />
      <circle cx="52" cy="42" r="1.5" fill="#F1D285" opacity=".8" />
      <circle cx="20" cy="60" r="1.8" fill="#F1D285" opacity=".75" />
    </svg>
  );
}

/** Emblem shown on the face-down / unrevealed location card. */
export function LocationSeal({ className }: OrnamentProps) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <circle cx="48" cy="48" r="35" stroke="currentColor" strokeWidth="1.6" opacity=".55" />
      <circle
        cx="48"
        cy="48"
        r="29"
        stroke="currentColor"
        strokeWidth="1"
        opacity=".4"
        strokeDasharray="2 5"
      />
      <path
        d="M48 12L60 36L84 48L60 60L48 84L36 60L12 48L36 36Z"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M48 24L55 41L72 48L55 55L48 72L41 55L24 48L41 41Z" fill="currentColor" opacity=".18" />
      <path d="M48 30L54 42L48 54L42 42Z" fill="currentColor" />
      <circle cx="48" cy="48" r="4.5" fill="#0A2B29" stroke="currentColor" strokeWidth="2" />
      <circle cx="48" cy="6" r="2" fill="currentColor" />
      <circle cx="48" cy="90" r="2" fill="currentColor" />
      <circle cx="6" cy="48" r="2" fill="currentColor" />
      <circle cx="90" cy="48" r="2" fill="currentColor" />
    </svg>
  );
}
