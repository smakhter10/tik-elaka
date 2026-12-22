import { Sparkles } from "lucide-react";

export interface EffectNotificationData {
  /** Monotonic id (the engine log entry id) used to replay the animation. */
  id: number;
  message: string;
  side?: "GUARDIAN" | "SHADOW";
}

interface EffectNotificationProps {
  notification: EffectNotificationData | null;
}

/**
 * Transient banner for resolution events. The message always comes from an
 * actual engine event log entry; this component only presents it briefly.
 */
export function EffectNotification({ notification }: EffectNotificationProps) {
  if (!notification) return null;
  return (
    <div
      key={notification.id}
      className="bf-notice"
      data-testid="effect-notification"
      data-side={notification.side}
      role="status"
      aria-live="polite"
    >
      <Sparkles className="bf-notice__icon" aria-hidden="true" focusable="false" />
      <span className="bf-notice__text">{notification.message}</span>
    </div>
  );
}
