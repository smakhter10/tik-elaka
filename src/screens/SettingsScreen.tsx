import { Loader2, LogOut, UserRound } from "lucide-react";
import { AudioControls } from "../components/AudioControls";
import { EnvironmentalEffectsControl } from "../components/ambient/EnvironmentalEffectsControl";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { DEFAULT_AUDIO, type PlaybackSpeed } from "../services/preferences";
import { practiceRules } from "../services/practiceRules";

export function SettingsScreen() {
  const goTo = useAppStore((s) => s.goTo);
  const prefs = useAppStore((s) => s.prefs);
  const timer = useAppStore((s) => s.setTimerEnabled);
  const mirror = useAppStore((s) => s.setMirrorDeck);
  const playback = useAppStore((s) => s.setPlaybackSpeed);
  const presentation = useAppStore((s) => s.setPresentation);
  const setAudio = useAppStore((s) => s.setAudio);
  const setEnvironment = useAppStore((s) => s.setEnvironmentalEffects);
  const initialized = useAuthStore((s) => s.initialized);
  const configured = useAuthStore((s) => s.configured);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const signingOut = useAuthStore((s) => s.signingOut);
  const signOut = useAuthStore((s) => s.signOut);
  const v3 = practiceRules() === "V3";
  const showAccount = initialized && configured;

  return (
    <section className="te-screen te-settings-screen">
      <div className="te-page-heading"><h1 tabIndex={-1}>Settings</h1></div>
      {showAccount && (
        <section className="te-settings-list" aria-labelledby="settings-account">
          <h2 id="settings-account">Account</h2>
          <div className="te-settings-row">
            <span>
              <strong>{user ? (profile?.displayName ?? "Player Account") : "Guest"}</strong>
              <small>
                {user
                  ? (profile ? `@${profile.username} · Signed in with Google` : "Signed in with Google")
                  : "Playing as a guest on this device. Sign in to sync cloud decks and keep your online record."}
              </small>
            </span>
            <span className="te-settings-row__actions">
              {user ? (
                <>
                  <button type="button" className="te-action te-action--quiet" onClick={() => goTo(profile && !profile.onboardingCompleted ? "onboarding" : "account")}>
                    <UserRound aria-hidden="true" /> Manage Account
                  </button>
                  <button type="button" className="te-action te-action--quiet" disabled={signingOut} onClick={() => {
                    void signOut().then(() => goTo("home"));
                  }}>
                    {signingOut ? <Loader2 className="te-spin" aria-hidden="true" /> : <LogOut aria-hidden="true" />}
                    {signingOut ? "Signing out…" : "Sign out"}
                  </button>
                </>
              ) : (
                <button type="button" className="te-action" onClick={() => goTo("auth")}>Sign in</button>
              )}
            </span>
          </div>
        </section>
      )}
      <section className="te-settings-list" aria-labelledby="settings-match">
        <h2 id="settings-match">Match</h2>
        <label className="te-settings-row"><span><strong>Combat playback</strong><small>Speed of turn resolution animations</small></span>
          <select value={prefs.playbackSpeed} onChange={(event) => playback(event.target.value as PlaybackSpeed)}>
            <option value="slow">Slow (0.5×)</option><option value="normal">Normal (1×)</option>
            <option value="fast">Fast (2×)</option><option value="instant">Instant</option>
          </select>
        </label>
        <label className="te-settings-row"><span><strong>Planning timer</strong><small>25 seconds per planning phase</small></span>
          <input type="checkbox" data-testid="timer-toggle" checked={prefs.timerEnabled} onChange={(event) => timer(event.target.checked)} />
        </label>
        <label className="te-settings-row"><span><strong>Mirror opponent deck</strong><small>{v3 ? "Combat V3 practice uses faction starter decks for the opponent." : "Applies to the next match."}</small></span>
          <input type="checkbox" data-testid="mirror-toggle" checked={!v3 && prefs.mirrorDeck} disabled={v3} onChange={(event) => mirror(event.target.checked)} />
        </label>
      </section>
      <section className="te-settings-list" aria-labelledby="settings-visuals">
        <h2 id="settings-visuals">Visuals and Accessibility</h2>
        <label className="te-settings-row"><span><strong>Reduced motion</strong><small>Skip combat motion and limit interface transitions. Your system preference also applies.</small></span>
          <input type="checkbox" checked={!!prefs.reducedMotion} onChange={(event) => presentation({ reducedMotion: event.target.checked })} />
        </label>
        <EnvironmentalEffectsControl />
        <label className="te-settings-row"><span><strong>Cinematic Ability Reveals</strong></span>
          <input type="checkbox" checked={prefs.cinematicAbilities !== false}
            onChange={(event) => presentation({ cinematicAbilities: event.target.checked })} />
        </label>
        <label className="te-settings-row"><span><strong>Show combat log control</strong><small>Open the log from the battlefield to review played events.</small></span>
          <input type="checkbox" checked={prefs.showCombatLog !== false} onChange={(event) => presentation({ showCombatLog: event.target.checked })} />
        </label>
      </section>
      <AudioControls />
      <button type="button" className="te-action" onClick={() => {
        timer(false);
        mirror(false);
        playback("normal");
        presentation({ reducedMotion: false, showCombatLog: true, cinematicAbilities: true });
        setEnvironment(undefined);
        setAudio(DEFAULT_AUDIO);
      }}>Reset settings</button>
    </section>
  );
}
