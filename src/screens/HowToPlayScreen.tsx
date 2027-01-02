import { useText } from "../i18n/useText";
import { useState } from "react";
import { CardDetailModal, CharacterCard, LocationCard } from "../components/cards";
import { cardDataForDefinitionId, locationCardData } from "../components/battlefield/battlefieldData";
import { getLocationDefinition } from "../data/index";
import { useAppStore } from "../store/useAppStore";
import combatRulesUrl from "../../docs/TIN_ELAKA_COMBAT_V2_RULEBOOK.md?url";
import v3RulesUrl from "../../docs/TIN_ELAKA_COMBAT_V3_1_RULEBOOK.md?url";
import { practiceRules } from "../services/practiceRules";

const exampleLocation = getLocationDefinition("TE-L08");

const lessons = [
  ["Prepare", "Choose Guardian or Shadow and a deck of 12 distinct Echoes. Both sides begin with four cards. Draw one at the start of turns 2–6. Each turn starts with Energy equal to its number, plus any bonus."],
  ["Deploy", "One location reveals on each of the first three turns. You can deploy to concealed locations, whose abilities begin only after reveal. Select an affordable card, choose an open slot, then Lock Turn. Choose Pass Turn when your plan is empty."],
  ["Resolve", "Deployment alternates starting with the side that has initiative, then entry abilities resolve. Living Echoes played from hand this turn contribute Attack to their side's pool at their current location. Both sides' pools resolve simultaneously. Older Echoes and summoned tokens make no basic attack."],
  ["Survive", "Basic attack damage hits the weakest enemy by current HP first. Ties target the oldest deployment. Extra damage spills to the next enemy. At zero HP, an Echo is destroyed. Protection can prevent damage, and healing restores missing HP up to the current maximum."],
  ["Claim", "Read each Echo and revealed location for its ability and timing. At the end of turn 6, add the current HP of each side's surviving Echoes in each location. Higher HP claims that location. Equal HP is neutral. The side with more claimed locations wins. Equal claims draw."],
];

const v3Lessons: Record<string, string> = {
  Resolve: "Both plans commit before any Echo is placed. Entry abilities resolve in initiative order. Living new Echoes and reactivated older Echoes attack in simultaneous pools from their current locations.",
  Claim: "At the end of turn 6, the higher score claims each location. Equal scores leave that location neutral. The side with more locations wins. If claims are tied, add up both sides' points across all locations. Draw only if those totals also tie.",
};

export function HowToPlayScreen() {
  const t = useText();
  const goTo = useAppStore((s) => s.goTo);
  const [inspectExample, setInspectExample] = useState(false);
  const rules = practiceRules();
  const exampleEcho = cardDataForDefinitionId("TE-001", "GUARDIAN", rules);
  return (
    <section className="te-screen te-guide">
      <div className="te-page-heading te-guide__intro">
        <h1 tabIndex={-1}>{t("How to Play")}</h1>
        <p>{t("After six turns, the faction with more locations wins. At each location, add the surviving Echoes’ current HP. Higher HP claims it.")}</p>
        <div className="te-actions"><button type="button" className="te-action te-action--primary" onClick={() => goTo("setup")}>{t("Play Practice")}</button></div>
      </div>
      <ol className="te-guide__steps" aria-label={t("Plan a turn")}>
        <li><strong>{t("Select")}</strong><span>{t("Pick an Echo you can afford.")}</span></li>
        <li><strong>{t("Deploy")}</strong><span>{t("Choose a location with an open slot.")}</span></li>
        <li><strong>{t("Lock")}</strong><span>{t("Commit your plays to resolve the turn.")}</span></li>
      </ol>
      <div className="te-guide__layout">
        <ol className="te-lessons">
          {lessons.map(([title, copy]) => (
            <li key={title}><h2>{t(title)}</h2><p>{t(rules ? v3Lessons[title] ?? copy : copy)}</p></li>
          ))}
          {rules && <>
            <li><h2>{t("Reactivation")}</h2><p>{t("An eligible older Echo played from hand can join this turn’s basic combat once. Summoned tokens cannot reactivate.")}</p></li>
            <li><h2>{t("Protection")}</h2><p>{t("Full Shield and Ward carry over between turns until broken. Full Shield blocks the first eligible hit completely. Ward absorbs up to its stated amount from the first hit that reaches it after other protection.")}</p></li>
            <li><h2>{t("Support and reactions")}</h2><p>{t("Reinforcement raises both current and maximum HP. Life Drain heals by the HP actually lost. Damage reactions require the Echo to survive a hit that removes HP.")}</p></li>
          </>}
        </ol>
        <aside className="te-guide__exhibits" aria-label={t("Card and location examples")}>
          <figure>{exampleEcho && <CharacterCard {...exampleEcho} onSelect={() => setInspectExample(true)} />}
            <figcaption>{rules ? t("Bonbibi heals and shields her current formation on entry.") :
              "Energy pays for placement. Newly deployed Echoes can attack that turn. Surviving HP counts toward location control. Bonbibi heals allies on entry."}</figcaption>
          </figure>
          <figure>{exampleLocation && <LocationCard {...locationCardData(exampleLocation)} variant="battlefield" />}<figcaption>{t("Lal Durg reduces the first incoming damage event against each faction.")}</figcaption></figure>
        </aside>
      </div>
      <a className="te-action te-action--quiet te-guide__rules" href={rules ? v3RulesUrl : combatRulesUrl} target="_blank" rel="noopener">{t("Full Combat {version} rulebook", { version: rules ? "V3.1" : "V2" })}</a>
      <CardDetailModal card={inspectExample ? exampleEcho : null} onClose={() => setInspectExample(false)} />
    </section>
  );
}
