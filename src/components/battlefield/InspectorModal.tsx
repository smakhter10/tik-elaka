import type { PlayerView } from "../../engine/types";
import type { InspectorTarget } from "../../store/useAppStore";
import { Inspector, inspectionTitle } from "../Inspector";
import { Modal } from "../Modal";
import { useText } from "../../i18n/useText";

interface InspectorModalProps {
  target: InspectorTarget;
  view: PlayerView;
  onClose: () => void;
}

/**
 * Inspection dialog for a revealed location or a deployed Echo. Uses the
 * legacy Modal contract (`inspector-modal`, close label "Close dialog") so
 * existing keyboard/touch flows keep working.
 */
export function InspectorModal({ target, view, onClose }: InspectorModalProps) {
  const t = useText();
  return (
    <Modal
      titleId="battle-inspector-title"
      title={t(inspectionTitle(target, view))}
      onClose={onClose}
      testId="inspector-modal"
    >
      <Inspector target={target} view={view} />
    </Modal>
  );
}
