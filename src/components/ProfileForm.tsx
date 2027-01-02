import { useText } from "../i18n/useText";
import { useMemo, useState } from "react";
import { Check, Loader2, UserRound } from "lucide-react";
import { getFactionCardDefinition } from "../data/combatV3";
import type { Side } from "../engine/types";
import { FactionEmblem } from "./battlefield/FactionEmblem";
import {
  AVATAR_ASSET_IDS,
  DISPLAY_NAME_MAX,
  avatarArtworkUrl,
  avatarDisplayName,
  validateProfileField,
  validateProfileInput,
  type AccountError,
  type ProfileInput,
} from "../services/account";

export interface ProfileFormProps {
  initial?: Partial<ProfileInput>;
  submitLabel: string;
  onSubmit: (input: ProfileInput) => Promise<{ ok: boolean; error?: AccountError }>;
  onCancel?: () => void;
  disabled?: boolean;
}

/** Shared profile editor for first-time onboarding and account settings. */
export function ProfileForm({ initial, submitLabel, onSubmit, onCancel, disabled }: ProfileFormProps) {
  const t = useText();
  const [username, setUsername] = useState(initial?.username ?? "");
  const [displayName, setDisplayName] = useState(initial?.displayName ?? "");
  const [avatarAssetId, setAvatarAssetId] = useState<string | null>(initial?.avatarAssetId ?? null);
  const [preferredFaction, setPreferredFaction] = useState<Side>(initial?.preferredFaction ?? "GUARDIAN");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<AccountError | null>(null);
  const [fieldServerError, setFieldServerError] = useState<"username" | "profile" | null>(null);

  const draft: ProfileInput = { username, displayName, avatarAssetId, preferredFaction };
  const usernameCheck = validateProfileField("username", username);
  const displayCheck = validateProfileField("displayName", displayName);
  const avatarCheck = validateProfileField("avatarAssetId", avatarAssetId);
  const factionCheck = validateProfileField("preferredFaction", preferredFaction);

  const avatarIds = useMemo(
    () => AVATAR_ASSET_IDS.filter((id) => avatarArtworkUrl(id, preferredFaction) !== null),
    [preferredFaction],
  );
  const previewUrl = avatarArtworkUrl(avatarAssetId, preferredFaction);

  function chooseFaction(faction: Side) {
    setPreferredFaction(faction);
    setServerError(null);
    if (avatarAssetId && avatarArtworkUrl(avatarAssetId, faction) === null) setAvatarAssetId(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setAttempted(true);
    setServerError(null);
    setFieldServerError(null);
    const validated = validateProfileInput(draft);
    if (!validated.ok || !usernameCheck.ok || !displayCheck.ok || !avatarCheck.ok || !factionCheck.ok) return;
    setSaving(true);
    try {
      const result = await onSubmit(validated.value);
      if (!result.ok) {
        const error = result.error ?? { code: "UNKNOWN", message: "Could not save your profile right now. Try again." };
        setServerError(error);
        setFieldServerError(error.code === "USERNAME_TAKEN" ? "username" : "profile");
      }
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || !!disabled;
  const usernameError = fieldServerError === "username"
    ? serverError?.message
    : ((attempted || touched.username) && !usernameCheck.ok ? usernameCheck.error : null);
  const displayError = (attempted || touched.displayName) && !displayCheck.ok ? displayCheck.error : null;

  return (
    <form className="te-profile-form" onSubmit={submit} noValidate>
      <div className="te-profile-form__identity">
        <div className="te-profile-form__portrait" data-faction={preferredFaction} data-testid="profile-avatar-preview">
          {previewUrl ? <img src={previewUrl} alt="" /> : <UserRound aria-hidden="true" />}
        </div>
        <div className="te-profile-form__fields">
          <label className="te-field">
            <span>{t("Username")}</span>
            <input
              value={username}
              maxLength={24}
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. jolpor_07"
              aria-invalid={!!usernameError}
              aria-describedby="profile-username-hint"
              data-testid="profile-username"
              onBlur={() => setTouched((t) => ({ ...t, username: true }))}
              onChange={(event) => {
                const value = event.target.value.replace(/\s+/g, "");
                setUsername(value);
                setFieldServerError(null);
                setServerError(null);
              }}
            />
            <small id="profile-username-hint" className={usernameError ? "te-field__error" : undefined} role={usernameError ? "alert" : undefined}>
              {usernameError ?? "3–20 letters, numbers or underscores. Shown publicly as @username."}
            </small>
          </label>
          <label className="te-field">
            <span>{t("Display name")}</span>
            <input
              value={displayName}
              maxLength={DISPLAY_NAME_MAX}
              autoComplete="off"
              placeholder={t("How other players see you")}
              aria-invalid={!!displayError}
              data-testid="profile-display-name"
              onBlur={() => setTouched((t) => ({ ...t, displayName: true }))}
              onChange={(event) => {
                setDisplayName(event.target.value);
                setServerError(null);
              }}
            />
            {displayError && <small className="te-field__error" role="alert">{displayError}</small>}
          </label>
        </div>
      </div>

      <fieldset className="te-profile-form__faction">
        <legend>{t("Favourite faction")}</legend>
        <div className="te-segmented" role="radiogroup" aria-label={t("Favourite faction")}>
          {(["GUARDIAN", "SHADOW"] as const).map((faction) => (
            <button
              key={faction}
              type="button"
              role="radio"
              aria-checked={preferredFaction === faction}
              aria-pressed={preferredFaction === faction}
              data-faction={faction}
              data-testid={`profile-faction-${faction}`}
              onClick={() => chooseFaction(faction)}
            >
              <FactionEmblem side={faction} className="te-inline-emblem" /> {faction === "GUARDIAN" ? t("Guardian") : t("Shadow")}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="te-profile-form__avatars">
        <legend>{t("Avatar")}</legend>
        <p className="te-profile-form__hint">{t("Choose one of the Echo portraits from the collection. Only the portrait ID is saved to your profile.")}</p>
        <div className="te-avatar-grid" role="radiogroup" aria-label={t("Avatar portrait")} data-testid="avatar-grid">
          <button
            type="button"
            role="radio"
            aria-checked={avatarAssetId === null}
            aria-pressed={avatarAssetId === null}
            className="te-avatar-option te-avatar-option--none"
            onClick={() => { setAvatarAssetId(null); setServerError(null); }}
          >
            <UserRound aria-hidden="true" />
            <span>{t("Default")}</span>
          </button>
          {avatarIds.map((id) => {
            const url = avatarArtworkUrl(id, preferredFaction);
            if (!url) return null;
            const selected = avatarAssetId === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-pressed={selected}
                aria-label={avatarDisplayName(id) ?? id}
                title={avatarDisplayName(id) ?? id}
                className="te-avatar-option"
                data-testid={`avatar-${id}`}
                onClick={() => { setAvatarAssetId(id); setServerError(null); }}
              >
                <img src={url} alt="" loading="lazy" decoding="async" />
                {selected && <span className="te-avatar-option__check"><Check aria-hidden="true" /></span>}
              </button>
            );
          })}
        </div>
      </fieldset>

      {!avatarCheck.ok && (attempted || touched.avatarAssetId) && (
        <p className="te-field__error" role="alert">{avatarCheck.error}</p>
      )}
      {serverError && fieldServerError !== "username" && (
        <p className="te-error" role="alert">{serverError.message}</p>
      )}

      <div className="te-actions">
        <button type="submit" className="te-action te-action--primary" disabled={busy} data-testid="profile-save">
          {saving && <Loader2 className="te-spin" aria-hidden="true" />}
          {saving ? "Saving…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="te-action te-action--quiet" disabled={busy} onClick={onCancel}>
            {t("Cancel")}
          </button>
        )}
      </div>
    </form>
  );
}
