import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Side } from "../engine/types";
import { useText } from "../i18n/useText";
import "./panels.css";

interface ModalProps {
  titleId: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
  faction?: Side;
  className?: string;
  closeLabel?: string;
}

/** Small accessible modal dialog (used for concede confirmation and mobile inspector). */
export function Modal({ titleId, title, onClose, children, testId, faction, className, closeLabel = "Close dialog" }: ModalProps) {
  const t = useText();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement;
    const node = dialog.current;
    if (!node) return;
    const focusable = () => Array.from(node.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]',
    ));
    if (!node.contains(previous)) focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      const active = document.activeElement;
      if (!node.contains(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = bodyOverflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="te-modal-backdrop"
      onMouseDown={(e) => {
        if (e.button === 0 && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        data-faction={faction}
        className={["te-rise", "te-modal", className].filter(Boolean).join(" ")}
      >
        <div className="te-modal__header">
          <h2 id={titleId} className="te-modal__title">
            {title}
          </h2>
          <button
            type="button"
            className="te-modal__close"
            onClick={onClose}
            aria-label={t(closeLabel)}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
        <div className="te-modal__body">{children}</div>
      </div>
    </div>
  );
}
