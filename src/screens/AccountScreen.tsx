import { useLanguage, useText } from "../i18n/useText";
import { useMemo, useState } from "react";
import {
  Cloud,
  CloudUpload,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  Swords,
  UserRound,
} from "lucide-react";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { ProfileForm } from "../components/ProfileForm";
import { LocalDeckImportModal } from "../components/LocalDeckImportModal";
import { FactionEmblem } from "../components/battlefield/FactionEmblem";
import {
  avatarArtworkUrl,
  formatWinRate,
  type MatchOutcome,
  type RecentMatch,
} from "../services/account";
import { hasChosenKeepLocal, importableLocalDecks } from "../services/cloudDecks";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { useDeckLibrary } from "../store/useDeckLibrary";

const OUTCOME_LABEL: Record<MatchOutcome, string> = {
  WIN: "Victory",
  LOSS: "Defeat",
  DRAW: "Draw",
  UNKNOWN: "Completed",
};

function formatDate(iso: string | null | undefined, locale?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
}

function RecentMatchRow({ match }: { match: RecentMatch }) {
  const t = useText();
  const language = useLanguage();
  const reason = match.resultReason === "CONCESSION" ? "Concession" : match.resultReason === "LANES" ? "Lane victory" :
    match.resultReason === "TIMEOUT" ? "Inactivity forfeit" : null;
  const opponentSide = match.faction === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
  const avatar = avatarArtworkUrl(match.opponent?.avatarAssetId, opponentSide);
  return (
    <li className="te-match-row" data-outcome={match.outcome}>
      <span className="te-match-row__outcome">{t(OUTCOME_LABEL[match.outcome])}</span>
      {avatar ? <img className="te-match-row__avatar" src={avatar} alt="" loading="lazy" /> :
        <FactionEmblem className="te-match-row__avatar" side={opponentSide} />}
      <span className="te-match-row__detail">
        <strong>{match.opponent ? `@${match.opponent.username}` : t("Opponent unavailable")}</strong>
        <small>
          {match.faction === "GUARDIAN" ? t("Guardian") : t("Shadow")}
          · {match.matchType === "MATCHMAKING" ? t("Quick Match") : t("Private Battle")}
          {reason && ` · ${t(reason)}`} · {formatDate(match.completedAt, language === "bn" ? "bn-BD" : undefined)}
        </small>
      </span>
      {!!match.laneScores?.length && <details className="te-match-row__scores">
        <summary>{t("Final scores")}</summary>
        <ol>{match.laneScores.map((lane) => <li key={lane.lane}>
          {t("Location")} {lane.lane + 1} · {t("Guardian")} {lane.guardianScore} · {t("Shadow")} {lane.shadowScore}
        </li>)}</ol>
      </details>}
    </li>
  );
}

export function AccountScreen({ historyFirst = false }: { historyFirst?: boolean }) {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const setFaction = useAppStore((s) => s.setFaction);
  const initialized = useAuthStore((s) => s.initialized);
  const loading = useAuthStore((s) => s.loading);
  const configured = useAuthStore((s) => s.configured);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const profileLoading = useAuthStore((s) => s.profileLoading);
  const profileError = useAuthStore((s) => s.profileError);
  const signingOut = useAuthStore((s) => s.signingOut);
  const stats = useAuthStore((s) => s.stats);
  const statsLoading = useAuthStore((s) => s.statsLoading);
  const statsError = useAuthStore((s) => s.statsError);
  const recentMatches = useAuthStore((s) => s.recentMatches);
  const matchesLoading = useAuthStore((s) => s.matchesLoading);
  const matchesError = useAuthStore((s) => s.matchesError);
  const decksLoading = useAuthStore((s) => s.decksLoading);
  const decksError = useAuthStore((s) => s.decksError);
  const saveProfile = useAuthStore((s) => s.saveProfile);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const refreshStats = useAuthStore((s) => s.refreshStats);
  const refreshCloudDecks = useAuthStore((s) => s.refreshCloudDecks);
  const signOut = useAuthStore((s) => s.signOut);

  const localDecks = useDeckLibrary((s) => s.decks);
  const selected = useDeckLibrary((s) => s.selected);
  const cloudDecks = useDeckLibrary((s) => s.cloudDecks);
  const cloudStatus = useDeckLibrary((s) => s.cloudStatus);
  const selectDeck = useDeckLibrary((s) => s.select);

  const [editing, setEditing] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const importable = useMemo(
    () => importableLocalDecks(localDecks, selected, cloudDecks),
    [localDecks, selected, cloudDecks],
  );

  const initializing = !initialized || (loading && !user);
  const showsForm = !!profile && (editing || !profile.onboardingCompleted);
  const avatar = profile ? avatarArtworkUrl(profile.avatarAssetId, profile.preferredFaction) : null;

  async function handleSignOut() {
    await signOut();
    goTo("home");
  }

  function openCloudDeck(deckId: string, faction: "GUARDIAN" | "SHADOW") {
    setFaction(faction);
    selectDeck(faction, deckId);
    goTo("deck");
  }

  return (
    <section className="te-screen te-account-screen" aria-labelledby="account-heading">
      <AmbientEffects preset="deck" />
      <div className="te-page-heading">
        <h1 id="account-heading" tabIndex={-1}>{historyFirst ? "Match History" : t("Player Profile")}</h1>
      </div>

      {initializing && (
        <div className="te-account-card te-panel">
          <div className="te-account-status" role="status" aria-live="polite">
            <Loader2 className="te-spin" aria-hidden="true" />
            <span>{t("Checking your session…")}</span>
          </div>
        </div>
      )}

      {!initializing && !configured && (
        <div className="te-account-card te-panel">
          <p className="te-account-lead">{t("Online accounts are not connected in this build.")}</p>
          <p className="te-account-muted">{t("Single-player, the deck builder and local saves all work without an account. Cloud sync and online records are unavailable until the game is connected to its online service.")}</p>
          <div className="te-actions">
            <button type="button" className="te-action te-action--primary" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
          </div>
        </div>
      )}

      {!initializing && configured && !user && (
        <div className="te-account-card te-panel">
          <p className="te-account-lead">{t("You're playing as a guest.")}</p>
          <p className="te-account-muted">{t("Your local decks and single-player settings stay on this device. Sign in with Google to sync decks and keep your online multiplayer record.")}</p>
          <div className="te-actions">
            <button type="button" className="te-action te-action--primary" onClick={() => goTo("auth")}>{t("Sign in")}</button>
            <button type="button" className="te-action te-action--quiet" onClick={() => goTo("home")}>{t("Back to Main Menu")}</button>
          </div>
        </div>
      )}

      {!initializing && configured && user && (
        <>
          {!historyFirst && <>
          <div className="te-account-card te-panel te-account-hero">
            <span className="te-account-hero__avatar" data-faction={profile?.preferredFaction ?? "GUARDIAN"} data-testid="account-avatar">
              {avatar ? <img src={avatar} alt="" /> : <UserRound aria-hidden="true" />}
            </span>
            <div className="te-account-hero__text">
              <h2>{profile?.displayName ?? (profileLoading ? "Loading profile…" : t("Player Account"))}</h2>
              {profile && <p className="te-account-hero__username">@{profile.username}</p>}
              {profile && (
                <p className="te-account-hero__faction">
                  <FactionEmblem side={profile.preferredFaction} className="te-inline-emblem" />
                  {profile.preferredFaction === "GUARDIAN" ? t("Guardian") : t("Shadow")} · Favourite faction
                </p>
              )}
              {profile && !profile.onboardingCompleted && (
                <p className="te-account-muted">{t("Finish setting up your public profile below — choose a username, display name and avatar.")}</p>
              )}
            </div>
            <div className="te-account-hero__actions">
              {profile && profile.onboardingCompleted && (
                <button type="button" className="te-action te-action--quiet" onClick={() => setEditing((value) => !value)}>
                  <Pencil aria-hidden="true" /> {editing ? "Close Editor" : "Edit Profile"}
                </button>
              )}
              <button type="button" className="te-action te-action--quiet" data-testid="sign-out" disabled={signingOut} onClick={() => void handleSignOut()}>
                {signingOut ? <Loader2 className="te-spin" aria-hidden="true" /> : <LogOut aria-hidden="true" />}
                {signingOut ? t("Signing out…") : t("Sign out")}
              </button>
            </div>
          </div>

          {!profile && profileLoading && (
            <div className="te-account-card te-panel te-account-status" role="status">
              <Loader2 className="te-spin" aria-hidden="true" /> {" " + t("Loading your profile…")}
            </div>
          )}

          {!profile && !profileLoading && (
            <div className="te-account-card te-panel">
              <p className="te-error" role="alert">{profileError ?? "Could not load your player profile right now."}</p>
              <div className="te-actions">
                <button type="button" className="te-action te-action--primary" onClick={() => void refreshProfile()}>
                  <RefreshCw aria-hidden="true" /> {" " + t("Try Again")}
                </button>
              </div>
            </div>
          )}

          {showsForm && profile && (
            <div className="te-account-card te-panel">
              <h2>{profile.onboardingCompleted ? "Edit Profile" : "Set Up Your Profile"}</h2>
              <ProfileForm
                initial={{
                  username: profile.username,
                  displayName: profile.onboardingCompleted ? profile.displayName : "",
                  avatarAssetId: profile.avatarAssetId,
                  preferredFaction: profile.preferredFaction,
                }}
                submitLabel={profile.onboardingCompleted ? "Save Changes" : "Create Player Profile"}
                onCancel={profile.onboardingCompleted ? () => setEditing(false) : undefined}
                onSubmit={async (input) => {
                  const result = await saveProfile(input);
                  if (result.ok) setEditing(false);
                  return result;
                }}
              />
            </div>
          )}
          </>}

          <section className="te-account-section te-panel" aria-labelledby="account-record-heading">
            <div className="te-account-section__heading">
              <div>
                <h2 id="account-record-heading"><Swords aria-hidden="true" className="te-inline-icon" /> {" " + t("Multiplayer Record")}</h2>
                <p className="te-account-muted">{t("Verified results from completed online matches only. AI practice matches are never counted.")}</p>
              </div>
              <button type="button" className="te-action te-action--quiet" onClick={() => void refreshStats()} disabled={statsLoading}>
                <RefreshCw aria-hidden="true" className={statsLoading ? "te-spin" : undefined} /> {" " + t("Refresh")}
              </button>
            </div>

            {statsLoading && !stats && (
              <div className="te-account-status" role="status"><Loader2 className="te-spin" aria-hidden="true" /> {" " + t("Loading your record…")}</div>
            )}
            {statsError && !stats && (
              <p className="te-error" role="alert">{statsError}</p>
            )}
            {statsError && stats && (
              <p className="te-field__error" role="alert">{statsError}</p>
            )}

            {stats && (
              <>
                <dl className="te-stats-grid" data-testid="stats-grid">
                  <div><dt>{t("Matches")}</dt><dd data-testid="stat-matches">{stats.completedMatches}</dd></div>
                  <div><dt>{t("Wins")}</dt><dd data-testid="stat-wins">{stats.wins}</dd></div>
                  <div><dt>{t("Losses")}</dt><dd data-testid="stat-losses">{stats.losses}</dd></div>
                  <div><dt>{t("Draws")}</dt><dd data-testid="stat-draws">{stats.draws}</dd></div>
                  <div><dt>{t("Win rate")}</dt><dd data-testid="stat-winrate">{formatWinRate(stats)}</dd></div>
                </dl>
                {stats.completedMatches === 0 && (
                  <p className="te-empty-state" data-testid="stats-empty">
                    {t("No completed online matches yet. Your record stays empty until you finish an online match — practice and AI games are not counted.")}
                  </p>
                )}
              </>
            )}

            <div className="te-recent-matches">
              <h3>{t("Recent Matches")}</h3>
              {matchesLoading && recentMatches.length === 0 && (
                <p className="te-account-muted" role="status">{t("Loading recent matches…")}</p>
              )}
              {matchesError && recentMatches.length === 0 && (
                <p className="te-field__error" role="alert">{matchesError}</p>
              )}
              {!matchesLoading && !matchesError && recentMatches.length === 0 && (
                <p className="te-empty-state" data-testid="matches-empty">{t("No completed online matches yet. Finished online matches will appear here newest first.")}</p>
              )}
              {recentMatches.length > 0 && (
                <ol className="te-match-list">
                  {recentMatches.map((match) => <RecentMatchRow key={match.matchId} match={match} />)}
                </ol>
              )}
            </div>
          </section>

          {!historyFirst && <><section className="te-account-section te-panel" aria-labelledby="account-cloud-heading">
            <div className="te-account-section__heading">
              <div>
                <h2 id="account-cloud-heading"><Cloud aria-hidden="true" className="te-inline-icon" /> {" " + t("Cloud Decks")}</h2>
                <p className="te-account-muted">{t("Decks saved to your account sync across devices when you sign in.")}</p>
              </div>
              <button type="button" className="te-action te-action--quiet" disabled={decksLoading || cloudStatus === "loading"} onClick={() => void refreshCloudDecks()}>
                <RefreshCw aria-hidden="true" className={(decksLoading || cloudStatus === "loading") ? "te-spin" : undefined} /> {" " + t("Refresh")}
              </button>
            </div>

            {(decksLoading || cloudStatus === "loading") && cloudDecks.length === 0 && (
              <div className="te-account-status" role="status"><Loader2 className="te-spin" aria-hidden="true" /> {" " + t("Loading cloud decks…")}</div>
            )}
            {decksError && (
              <p className="te-error" role="alert">{decksError}</p>
            )}
            {cloudStatus === "error" && !decksError && (
              <p className="te-error" role="alert">{t("Could not load cloud decks right now. Your local decks are unchanged.")}</p>
            )}
            {cloudStatus === "ready" && cloudDecks.length === 0 && (
              <p className="te-empty-state" data-testid="cloud-decks-empty">
                {t("No cloud decks saved yet. Open Deck Builder and save a deck to your account to sync it across devices.")}
              </p>
            )}
            {cloudDecks.length > 0 && (
              <ul className="te-cloud-deck-list">
                {cloudDecks.map((deck) => (
                  <li key={deck.id}>
                    <div>
                      <strong>{deck.name}</strong>
                      <small>{deck.faction === "GUARDIAN" ? t("Guardian") : t("Shadow")} · {deck.cards.length}/12 Echoes{deck.revision ? ` · Revision ${deck.revision}` : ""}</small>
                    </div>
                    <button type="button" className="te-action te-action--quiet" onClick={() => openCloudDeck(deck.id, deck.faction ?? "GUARDIAN")}>
                      {t("Edit in Deck Builder")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="te-actions">
              <button type="button" className="te-action" onClick={() => goTo("deck")}>{t("Open Deck Builder")}</button>
            </div>
          </section>

          <section className="te-account-section te-panel" aria-labelledby="account-local-heading">
            <div className="te-account-section__heading">
              <div>
                <h2 id="account-local-heading">{t("Local Decks on This Device")}</h2>
                <p className="te-account-muted">{t("Local decks stay on this device unless you import them. Importing never deletes local copies or overwrites cloud decks.")}</p>
              </div>
            </div>
            {localDecks.length === 0 ? (
              <p className="te-empty-state">{t("No local decks saved on this device yet.")}</p>
            ) : (
              <>
                <p className="te-account-muted">
                  {localDecks.length} local {localDecks.length === 1 ? t("deck") : "decks"} found
                  {importable.length > 0 ? ` · ${importable.length} ready to import` : " · none waiting to import"}.
                  {importable.length > 0 && hasChosenKeepLocal(user.id) ? " You chose to keep them local for now." : ""}
                </p>
                {importable.length > 0 && (
                  <div className="te-actions">
                    <button type="button" className="te-action te-action--primary" data-testid="open-import-local" onClick={() => setShowImport(true)}>
                      <CloudUpload aria-hidden="true" /> {" " + t("Import local decks…")}
                    </button>
                  </div>
                )}
              </>
            )}
            {showImport && <LocalDeckImportModal mode="manual" onClose={() => setShowImport(false)} />}
          </section>
          <details className="te-account-section te-panel">
            <summary>{t("Account data and deletion requests")}</summary>
            <p>{t("Supabase Auth manages the sign-in identity. Tin Elaka stores your player profile, cloud decks, and verified online match records.")}</p>
            <p>{t("Other players see your username, display name, avatar, faction and shared match results. Sign-in email addresses and private decks stay out of public player profiles.")}</p>
            <p>{t("To request deletion, contact the project maintainer privately with your player username. Keep passwords, keys and sign-in codes private.")}</p>
          </details>
          </>}
        </>
      )}
    </section>
  );
}
