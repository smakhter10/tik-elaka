import { useText } from "../i18n/useText";
import { Loader2, UserRound } from "lucide-react";
import { isOnlineTransportReady, isSupabaseConfigured } from "../services/supabase";
import { avatarArtworkUrl } from "../services/account";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

/**
 * Compact account entry for the main menu and screen header.
 * Guests only see it when Supabase accounts are configured; single-player never requires it.
 */
export function AccountEntry({ variant = "menu" }: { variant?: "menu" | "header" }) {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const initialized = useAuthStore((s) => s.initialized);
  const loading = useAuthStore((s) => s.loading);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);

  // Avoid flashing an account chip in builds where online accounts are not configured or switched off.
  if ((!isSupabaseConfigured() || !isOnlineTransportReady()) && !useAuthStore.getState().configured) return null;

  const className = `te-account-entry te-account-entry--${variant}`;

  if (!initialized || (loading && !user)) {
    return (
      <span className={`${className} te-account-entry--loading`} role="status" aria-live="polite">
        <Loader2 className="te-spin" aria-hidden="true" />
        <span className="te-account-entry__label">{t("Checking account")}</span>
      </span>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        className={className}
        data-testid="sign-in-entry"
        onClick={() => goTo("auth")}
        aria-label={t("Sign in to your player account")}
      >
        <UserRound aria-hidden="true" />
        <span className="te-account-entry__label">{t("Sign in")}</span>
      </button>
    );
  }

  const name = profile?.displayName ?? "Player Account";
  const needsOnboarding = !!profile && !profile.onboardingCompleted;
  const art = profile ? avatarArtworkUrl(profile.avatarAssetId, profile.preferredFaction) : null;

  return (
    <button
      type="button"
      className={`${className} te-account-entry--signed-in`}
      data-testid="account-entry"
      onClick={() => goTo(needsOnboarding ? "onboarding" : "account")}
      aria-label={needsOnboarding ? `Finish player profile for ${name}` : `Open player profile for ${name}`}
      title={profile ? `${profile.displayName} (@${profile.username})` : name}
    >
      <span className="te-account-entry__avatar" aria-hidden="true" data-faction={profile?.preferredFaction ?? "GUARDIAN"}>
        {art ? <img src={art} alt="" /> : <UserRound />}
      </span>
      <span className="te-account-entry__text">
        <span className="te-account-entry__label">{needsOnboarding ? "Finish profile" : name}</span>
        {!needsOnboarding && profile && <small>@{profile.username}</small>}
      </span>
    </button>
  );
}
