import { useText } from "../i18n/useText";
import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { clearOnlineReturn, finishOnlineReturn, setOnlineRoute } from "../multiplayer/onlineRoute";

/**
 * Direct-navigation route for /auth/callback. Exchanges the PKCE authorization
 * code exactly once, strips it from the address bar, then opens onboarding or home.
 */
export function AuthCallbackScreen() {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const completeAuthCallback = useAuthStore((s) => s.completeAuthCallback);
  const status = useAuthStore((s) => s.callbackStatus);
  const message = useAuthStore((s) => s.callbackMessage);

  useEffect(() => {
    // completeAuthCallback is single-flight, so a StrictMode double-mount still
    // exchanges the authorization code exactly once.
    let active = true;
    void completeAuthCallback(window.location.search).then((result) => {
      if (!active) return;
      if (result.ok) {
        const state = useAuthStore.getState();
        goTo(state.user && state.profile && !state.profile.onboardingCompleted ? "onboarding" : finishOnlineReturn() ? "online" : "home");
      }
    });
    return () => { active = false; };
  }, [completeAuthCallback, goTo]);

  return (
    <main className="te-loading te-auth-callback" aria-live="polite">
      <div className="te-loading__label te-auth-callback__card">
        <p className="te-kicker">{t("Tin Elaka Accounts")}</p>
        {status === "error" ? (
          <>
            <h1>{t("Sign-in didn't finish")}</h1>
            <p role="alert" className="te-auth-callback__message">{message ?? "Could not complete Google sign-in. Try again."}</p>
            <div className="te-actions">
              <button type="button" className="te-action te-action--primary" onClick={() => goTo("auth")}>{t("Try sign-in again")}</button>
              <button type="button" className="te-action te-action--quiet" onClick={() => {
                clearOnlineReturn(); setOnlineRoute(false); goTo("home");
              }}>{t("Continue as guest")}</button>
            </div>
          </>
        ) : status === "success" ? (
          <>
            <h1><CheckCircle2 aria-hidden="true" className="te-inline-icon" /> {" " + t("Signed in")}</h1>
            <p>{t("Opening Tin Elaka…")}</p>
          </>
        ) : (
          <>
            <h1><Loader2 className="te-spin te-inline-icon" aria-hidden="true" /> {" " + t("Completing sign-in")}</h1>
            <p>{t("Verifying your Google sign-in and restoring your player account…")}</p>
            {status === "idle" && (
              <div className="te-actions">
                <button type="button" className="te-action te-action--quiet" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
              </div>
            )}
          </>
        )}
        {status === "error" && <AlertTriangle aria-hidden="true" className="te-auth-callback__mark" />}
      </div>
    </main>
  );
}
