import { useText } from "../i18n/useText";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudUpload, Loader2 } from "lucide-react";
import { Modal } from "./Modal";
import {
  hasChosenKeepLocal,
  importLocalDecks,
  importableLocalDecks,
  rememberKeepLocalChoice,
  type ImportableLocalDeck,
  type ImportOutcomeStatus,
} from "../services/cloudDecks";
import { createCloudDeckAction, useAuthStore } from "../store/useAuthStore";
import { useDeckLibrary } from "../store/useDeckLibrary";

interface LocalDeckImportModalProps {
  /** auto = first-sign-in prompt; manual = opened from the account screen. */
  mode: "auto" | "manual";
  onClose?: () => void;
}

type ItemStatus = "pending" | ImportOutcomeStatus;

/**
 * Offers a one-time, per-account import of valid local decks after sign-in.
 * A deck is marked imported only after the backend confirms the row; local
 * decks are never deleted, and cloud decks are never overwritten.
 */
export function LocalDeckImportModal({ mode, onClose }: LocalDeckImportModalProps) {
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const decks = useDeckLibrary((s) => s.decks);
  const selected = useDeckLibrary((s) => s.selected);
  const cloudDecks = useDeckLibrary((s) => s.cloudDecks);
  const cloudStatus = useDeckLibrary((s) => s.cloudStatus);

  const importable = useMemo(
    () => importableLocalDecks(decks, selected, cloudDecks),
    [decks, selected, cloudDecks],
  );
  // Snapshot the prompt so live cloud updates during import cannot unmount it.
  const [autoPrompt, setAutoPrompt] = useState<{ userId: string; decks: ImportableLocalDeck[] } | null>(null);

  useEffect(() => {
    if (mode !== "auto") return;
    if (!user) {
      if (autoPrompt) setAutoPrompt(null);
      return;
    }
    if (autoPrompt && autoPrompt.userId !== user.id) {
      setAutoPrompt(null);
      return;
    }
    if (autoPrompt) return;
    if (!profile?.onboardingCompleted || cloudStatus !== "ready") return;
    if (importable.length === 0 || hasChosenKeepLocal(user.id)) return;
    setAutoPrompt({ userId: user.id, decks: importable });
  }, [mode, autoPrompt, user, profile, cloudStatus, importable]);

  if (!user) return null;

  if (mode === "auto") {
    if (!autoPrompt || autoPrompt.userId !== user.id) return null;
    return (
      <ImportDialog
        userId={user.id}
        mode="auto"
        initialDecks={autoPrompt.decks}
        onClose={() => { setAutoPrompt(null); onClose?.(); }}
      />
    );
  }

  return (
    <ImportDialog
      userId={user.id}
      mode="manual"
      initialDecks={importable}
      onClose={onClose}
    />
  );
}

interface ImportDialogProps {
  userId: string;
  mode: "auto" | "manual";
  initialDecks: ImportableLocalDeck[];
  onClose?: () => void;
}

function ImportDialog({ userId, mode, initialDecks, onClose }: ImportDialogProps) {
  const t = useText();
  const [items] = useState(initialDecks);
  const [status, setStatus] = useState<Record<string, ItemStatus>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  async function runImport() {
    setRunning(true);
    setFinished(false);
    const targets = items.filter((deck) => status[deck.id] !== "imported" && status[deck.id] !== "exists");
    await importLocalDecks(targets, createCloudDeckAction, {
      onProgress: (deckId, nextStatus, error) => {
        if (nextStatus === "importing") {
          setStatus((prev) => ({ ...prev, [deckId]: "importing" }));
          setErrors((prev) => {
            const next = { ...prev };
            delete next[deckId];
            return next;
          });
          return;
        }
        setStatus((prev) => ({ ...prev, [deckId]: nextStatus }));
        if (error) setErrors((prev) => ({ ...prev, [deckId]: error }));
      },
    });
    setRunning(false);
    setFinished(true);
  }

  function keepLocal() {
    rememberKeepLocalChoice(userId);
    onClose?.();
  }

  const importedCount = items.filter((deck) => status[deck.id] === "imported").length;
  const existingCount = items.filter((deck) => status[deck.id] === "exists").length;
  const failedCount = items.filter((deck) => status[deck.id] === "failed").length;
  const succeeded = importedCount + existingCount;
  const allSettled = finished && failedCount === 0 && items.every((deck) => status[deck.id] === "imported" || status[deck.id] === "exists");
  const failedItems = items.filter((deck) => status[deck.id] === "failed");

  const count = items.length;
  const title = mode === "auto"
    ? "Import local decks into your account?"
    : "Import local decks";

  return (
    <Modal
      titleId="local-import-title"
      title={title}
      testId="local-import-modal"
      onClose={() => {
        if (running) return;
        if (mode === "auto" && !finished) keepLocal();
        else onClose?.();
      }}
      closeLabel="Close local deck import"
    >
      <div className="te-import-dialog">
        {count === 0 && (
          <>
            <p>{t("There are no local decks on this device that are ready to import. Local decks must be legal 12-card decks for a faction.")}</p>
            <div className="te-actions">
              <button type="button" className="te-action te-action--primary" onClick={() => onClose?.()}>{t("Close")}</button>
            </div>
          </>
        )}

        {count > 0 && (
          <>
            <p>
              {mode === "auto"
                ? `This device has ${count} saved ${count === 1 ? "deck" : "decks"} that ${count === 1 ? "isn't" : "aren't"} in your account yet.`
                : `${count} local ${count === 1 ? "deck is" : "decks are"} ready to copy to your account.`}
              {" "}{t("Importing copies them to your account; your local copies stay on this device. Cloud decks are never overwritten — a name clash adds a numbered suffix.")}
            </p>
            <ul className="te-import-list" aria-live="polite">
              {items.map((deck) => {
                const state = status[deck.id] ?? "pending";
                return (
                  <li key={deck.id} data-status={state}>
                    <div className="te-import-list__text">
                      <strong>{deck.name}</strong>
                      <small>{deck.faction === "GUARDIAN" ? t("Guardian") : t("Shadow")} · {deck.cards.length}/12 Echoes</small>
                    </div>
                    <span className="te-import-list__status">
                      {state === "pending" && "Local only"}
                      {state === "importing" && <><Loader2 className="te-spin" aria-hidden="true" /> {" " + t("Importing…")}</>}
                      {state === "imported" && <><CheckCircle2 aria-hidden="true" /> {" " + t("Imported")}</>}
                      {state === "exists" && <><CheckCircle2 aria-hidden="true" /> {" " + t("Already in account")}</>}
                      {state === "failed" && <><AlertTriangle aria-hidden="true" /> {" " + t("Failed")}</>}
                    </span>
                    {errors[deck.id] && <p className="te-field__error" role="alert">{errors[deck.id]}</p>}
                  </li>
                );
              })}
            </ul>

            {finished && (
              <p className="te-import-summary" role="status">
                {allSettled
                  ? `Done — ${importedCount} imported${existingCount ? `, ${existingCount} already in your account` : ""}. Local decks were kept.`
                  : `${succeeded} of ${count} confirmed by the server. ${failedCount} failed and ${failedCount === 1 ? "is" : "are"} still saved locally.`}
              </p>
            )}

            <div className="te-actions">
              {!finished && !running && (
                <button type="button" className="te-action te-action--primary" data-testid="import-local-decks" onClick={() => void runImport()}>
                  <CloudUpload aria-hidden="true" /> {" " + t("Import local decks into my account")}
                </button>
              )}
              {running && (
                <button type="button" className="te-action te-action--primary" disabled>
                  <Loader2 className="te-spin" aria-hidden="true" /> {" " + t("Importing…")}
                </button>
              )}
              {finished && failedCount > 0 && (
                <button type="button" className="te-action te-action--primary" data-testid="retry-local-import" onClick={() => void runImport()}>
                  <CloudUpload aria-hidden="true" /> {" " + t("Retry failed imports")}
                </button>
              )}
              {!finished && !running && (
                <button type="button" className="te-action te-action--quiet" data-testid="keep-local-decks" onClick={keepLocal}>
                  {t("Keep them local for now")}
                </button>
              )}
              {finished && (
                <button type="button" className="te-action" data-testid="close-local-import"
                  onClick={() => { if (mode === "auto" && failedCount > 0) keepLocal(); else onClose?.(); }}>
                  {failedCount > 0 ? t("Close") : "Done"}
                </button>
              )}
            </div>
            {finished && failedCount > 0 && (
              <p className="te-import-dialog__note">
                {failedItems.length === 1 ? "The failed deck is" : "The failed decks are"} still available in Deck Builder on this device.
                You can retry now or import again from your account page later.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
