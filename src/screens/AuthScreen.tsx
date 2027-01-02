import { useText } from "../i18n/useText";
import { useEffect } from "react";
import { Cloud, Loader2, ShieldCheck, UserRound } from "lucide-react";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { avatarArtworkUrl } from "../services/account";

function GoogleMark() {
  return (
    <svg className="te-google-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function AuthScreen() {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const initialized = useAuthStore((s) => s.initialized);
  const loading = useAuthStore((s) => s.loading);
  const configured = useAuthStore((s) => s.configured);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signingIn = useAuthStore((s) => s.signingIn);
  const signInError = useAuthStore((s) => s.signInError);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const clearAuthError = useAuthStore((s) => s.clearAuthError);

  useEffect(() => { clearAuthError(); }, [clearAuthError]);

  const initializing = !initialized || (loading && !user);
  const avatar = profile ? avatarArtworkUrl(profile.avatarAssetId, profile.preferredFaction) : null;

  return (
    <section className="te-screen te-account-screen" aria-labelledby="auth-heading">
      <AmbientEffects preset="deck" />
      <div className="te-page-heading">
        <p className="te-kicker">{t("Tin Elaka Accounts")}</p>
        <h1 id="auth-heading" tabIndex={-1}>{t("Player Account")}</h1>
        <p>{t("Sign in to sync decks across devices and keep your multiplayer record. Playing against the AI stays free and works without an account.")}</p>
      </div>

      <div className="te-account-card te-panel">
        {initializing && (
          <div className="te-account-status" role="status" aria-live="polite">
            <Loader2 className="te-spin" aria-hidden="true" />
            <span>{t("Checking your session…")}</span>
          </div>
        )}

        {!initializing && !configured && (
          <>
            <p className="te-account-lead">{t("Online accounts are not connected in this build.")}</p>
            <p className="te-account-muted">{t("You can still play single-player, build decks and keep local saves on this device. Cloud accounts and online play will appear here when the game is connected to its online service.")}</p>
            <div className="te-actions">
              <button type="button" className="te-action te-action--primary" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
            </div>
          </>
        )}

        {!initializing && configured && user && (
          <>
            <div className="te-account-signed-in">
              <span className="te-account-chip-avatar" data-faction={profile?.preferredFaction ?? "GUARDIAN"}>
                {avatar ? <img src={avatar} alt="" /> : <UserRound aria-hidden="true" />}
              </span>
              <div>
                <p className="te-account-lead">{t("You're signed in")}{profile ? ` as ${profile.displayName}` : ""}.</p>
                <p className="te-account-muted">{profile ? `@${profile.username}` : t("Loading your player profile…")}</p>
              </div>
            </div>
            <div className="te-actions">
              <button type="button" className="te-action te-action--primary" onClick={() => goTo(profile && !profile.onboardingCompleted ? "onboarding" : "account")}>
                {profile && !profile.onboardingCompleted ? t("Finish Player Profile") : t("Open Player Profile")}
              </button>
              <button type="button" className="te-action te-action--quiet" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
            </div>
          </>
        )}

        {!initializing && configured && !user && (
          <>
            <p className="te-account-lead">{t("Sign in with Google to create or continue your player account.")}</p>
            <button
              type="button"
              className="te-google-button"
              data-testid="google-sign-in"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
            >
              {signingIn ? <Loader2 className="te-spin" aria-hidden="true" /> : <GoogleMark />}
              <span>{signingIn ? t("Opening Google…") : t("Continue with Google")}</span>
            </button>
            {signInError && <p className="te-error" role="alert">{signInError}</p>}
            <p className="te-account-muted">
              {t("First sign-in creates your player account automatically. Google verifies who you are; other players only ever see your chosen username, display name, avatar and favourite faction. Your Google email address is never shown publicly or stored in your profile.")}
            </p>
            <ul className="te-account-perks">
              <li><Cloud aria-hidden="true" /><span>{t("Cloud decks stay in sync across your devices.")}</span></li>
              <li><ShieldCheck aria-hidden="true" /><span>{t("Your multiplayer record comes only from verified completed online matches — AI practice is never counted.")}</span></li>
              <li><UserRound aria-hidden="true" /><span>{t("Pick a unique username, display name and an Echo portrait for your profile.")}</span></li>
            </ul>
            <button type="button" className="te-action te-action--quiet" data-testid="continue-as-guest" onClick={() => goTo("home")}>
              {t("Continue as guest")}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
