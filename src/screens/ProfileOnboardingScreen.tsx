import { useText } from "../i18n/useText";
import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { ProfileForm } from "../components/ProfileForm";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { finishOnlineReturn } from "../multiplayer/onlineRoute";

/** First sign-in profile setup: unique username, display name, avatar and favourite faction. */
export function ProfileOnboardingScreen() {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const localFaction = useAppStore((s) => s.prefs.faction);
  const initialized = useAuthStore((s) => s.initialized);
  const loading = useAuthStore((s) => s.loading);
  const configured = useAuthStore((s) => s.configured);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const profileLoading = useAuthStore((s) => s.profileLoading);
  const profileError = useAuthStore((s) => s.profileError);
  const saveProfile = useAuthStore((s) => s.saveProfile);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const submitted = useRef(false);

  useEffect(() => {
    if (initialized && !loading && user && profile?.onboardingCompleted) {
      goTo(finishOnlineReturn() ? "online" : submitted.current ? "home" : "account");
    }
  }, [initialized, loading, user, profile, goTo]);

  const initializing = !initialized || (loading && !user);

  return (
    <section className="te-screen te-account-screen" aria-labelledby="onboarding-heading">
      <AmbientEffects preset="deck" />
      <div className="te-page-heading">
        <p className="te-kicker">{t("Player Profile")}</p>
        <h1 id="onboarding-heading" tabIndex={-1}>{profile?.onboardingCompleted ? t("Player Profile") : "Choose your player name"}</h1>
        <p>{t("Pick how other players will see you in Tin Elaka. You can change these details later from your account.")}</p>
      </div>

      <div className="te-account-card te-panel">
        {initializing && (
          <div className="te-account-status" role="status" aria-live="polite">
            <Loader2 className="te-spin" aria-hidden="true" />
            <span>{t("Checking your account…")}</span>
          </div>
        )}

        {!initializing && !user && (
          <>
            <p className="te-account-lead">{t("Sign in with Google to set up your player profile.")}</p>
            <p className="te-account-muted">
              {configured
                ? "Profiles belong to online player accounts. Single-player practice stays available as a guest."
                : "Online accounts are not connected in this build, so profiles can't be created right now. You can keep playing as a guest."}
            </p>
            <div className="te-actions">
              {configured && <button type="button" className="te-action te-action--primary" onClick={() => goTo("auth")}>{t("Sign in")}</button>}
              <button type="button" className="te-action te-action--quiet" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
            </div>
          </>
        )}

        {!initializing && user && !profile && profileLoading && (
          <div className="te-account-status" role="status" aria-live="polite">
            <Loader2 className="te-spin" aria-hidden="true" />
            <span>{t("Loading your player profile…")}</span>
          </div>
        )}

        {!initializing && user && !profile && !profileLoading && (
          <>
            <p className="te-error" role="alert">{profileError ?? "Could not load your player profile right now."}</p>
            <p className="te-account-muted">{t("Your local decks and single-player progress are safe. Check your connection and try again.")}</p>
            <div className="te-actions">
              <button type="button" className="te-action te-action--primary" onClick={() => void refreshProfile()}>{t("Try Again")}</button>
              <button type="button" className="te-action te-action--quiet" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
            </div>
          </>
        )}

        {!initializing && user && profile && (
          <ProfileForm
            initial={{
              username: profile.username,
              displayName: profile.onboardingCompleted ? profile.displayName : "",
              avatarAssetId: profile.avatarAssetId,
              preferredFaction: profile.onboardingCompleted ? profile.preferredFaction : localFaction,
            }}
            submitLabel={profile.onboardingCompleted ? "Save Profile" : "Create Player Profile"}
            onSubmit={async (input) => {
              submitted.current = true;
              const result = await saveProfile(input);
              if (!result.ok) submitted.current = false;
              return result;
            }}
          />
        )}
      </div>
    </section>
  );
}
