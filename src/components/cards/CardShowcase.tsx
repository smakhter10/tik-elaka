import { useState } from "react";
import {
  Ban,
  Check,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Heart,
  Minus,
  Plus,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sword,
  Zap,
} from "lucide-react";
import { CharacterCard } from "./CharacterCard";
import { LocationCard } from "./LocationCard";
import { CardBack } from "./CardBack";
import { CardDetailModal } from "./CardDetailModal";
import {
  LOCATION_STRESS_SUFFIX,
  SHOWCASE_CHARACTERS,
  SHOWCASE_LOCATIONS,
  type ShowcaseCharacter,
} from "./showcaseData";
import { FACTION_LABEL, type CharacterCardData, type Faction } from "./types";
import "./cards.css";

interface ShowcaseCardState extends ShowcaseCharacter {
  /** Current Attack (editable in the demo controls). */
  attack: number;
  /** Current HP (editable in the demo controls). */
  hp: number;
}

const INITIAL_CARDS: ShowcaseCardState[] = SHOWCASE_CHARACTERS.map((card) => ({ ...card }));

const FLIP_FRONT_UID: Record<Faction, string> = {
  GUARDIAN: "bonbibi",
  SHADOW: "chhayaraj",
};

const ATTACK_MAX = 12;
const DOUBLE_DIGIT_STAT = 12;
const SIZE_STEPS = [120, 160, 220, 280] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toCardData(card: ShowcaseCardState): CharacterCardData {
  return {
    id: card.id,
    name: card.name,
    faction: card.faction,
    artworkUrl: card.artworkUrl,
    energy: card.energy,
    attack: card.attack,
    hp: card.hp,
    maxHp: card.maxHp,
    abilityName: card.abilityName,
    abilityDescription: card.abilityDescription,
  };
}

function displayCardName(card: ShowcaseCardState): string {
  return card.variantLabel ? `${card.name} (${card.variantLabel})` : card.name;
}

/* --------------------------------------------------------------------------
   Small presentational helpers for the showcase chrome (outside the cards)
   -------------------------------------------------------------------------- */

function SectionHeading({
  id,
  eyebrow,
  title,
  description,
}: {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-5 sm:mb-6">
      <p className="te-showcase__eyebrow">{eyebrow}</p>
      <h2 id={id} className="te-showcase__heading">
        {title}
      </h2>
      <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-stone-400">{description}</p>
    </div>
  );
}

function ControlChip({
  pressed,
  onClick,
  children,
  icon,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={[
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#131217]",
        pressed
          ? "border-amber-300/70 bg-amber-300/15 text-amber-100"
          : "border-white/10 bg-white/[0.04] text-stone-300 hover:border-white/25 hover:bg-white/[0.08]",
      ].join(" ")}
    >
      {icon}
      {children}
    </button>
  );
}

function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; icon?: React.ReactNode }>;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-white/10 bg-black/25 p-0.5"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={[
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80",
              active
                ? "bg-amber-300/20 text-amber-100 shadow-[inset_0_0_0_1px_rgba(252,211,77,0.35)]"
                : "text-stone-400 hover:bg-white/[0.06] hover:text-stone-200",
            ].join(" ")}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function StatStepper({
  label,
  value,
  icon,
  onDecrease,
  onIncrease,
  canDecrease,
  canIncrease,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  onDecrease: () => void;
  onIncrease: () => void;
  canDecrease: boolean;
  canIncrease: boolean;
}) {
  const buttonClass =
    "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-stone-200 transition-colors hover:border-white/25 hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/10 disabled:hover:bg-white/[0.05]";
  return (
    <div className="flex items-center gap-2">
      <span className="flex w-[4.5rem] items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-stone-400">
        {icon}
        {label}
      </span>
      <button
        type="button"
        className={buttonClass}
        onClick={onDecrease}
        disabled={!canDecrease}
        aria-label={`Decrease ${label}`}
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <output className="min-w-[3.4rem] text-center text-sm font-bold tabular-nums text-stone-100">
        {value}
      </output>
      <button
        type="button"
        className={buttonClass}
        onClick={onIncrease}
        disabled={!canIncrease}
        aria-label={`Increase ${label}`}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/* --------------------------------------------------------------------------
   CardShowcase
   -------------------------------------------------------------------------- */

/**
 * Dev preview page for the card UI system. Renders the four test characters,
 * both test locations, both faction card backs, compact and full-size previews,
 * working detail modals and a small control deck outside the cards.
 */
export function CardShowcase() {
  const [cards, setCards] = useState<ShowcaseCardState[]>(INITIAL_CARDS);
  const [activeUid, setActiveUid] = useState<string>(INITIAL_CARDS[0].uid);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [disabledUid, setDisabledUid] = useState<string | null>(null);
  const [detailUid, setDetailUid] = useState<string | null>(null);

  const [flipFaction, setFlipFaction] = useState<Faction>("GUARDIAN");
  const [flipFaceUp, setFlipFaceUp] = useState(false);

  const [locationsRevealed, setLocationsRevealed] = useState(true);
  const [stressLocations, setStressLocations] = useState(false);

  const activeCard = cards.find((card) => card.uid === activeUid) ?? cards[0];
  const selectedCard = selectedUid ? cards.find((card) => card.uid === selectedUid) ?? null : null;
  const detailCard = detailUid ? cards.find((card) => card.uid === detailUid) ?? null : null;
  const flipFrontCard = cards.find((card) => card.uid === FLIP_FRONT_UID[flipFaction]) ?? null;

  const homeHref = import.meta.env.BASE_URL || "/";

  const updateActiveCard = (
    patch: Partial<Pick<ShowcaseCardState, "attack" | "hp" | "maxHp">>,
  ) => {
    setCards((previous) =>
      previous.map((card) => (card.uid === activeUid ? { ...card, ...patch } : card)),
    );
  };

  const resetDemo = () => {
    setCards(INITIAL_CARDS.map((card) => ({ ...card })));
    setActiveUid(INITIAL_CARDS[0].uid);
    setSelectedUid(null);
    setDisabledUid(null);
    setDetailUid(null);
    setFlipFaction("GUARDIAN");
    setFlipFaceUp(false);
    setLocationsRevealed(true);
    setStressLocations(false);
  };

  const renderCharacter = (card: ShowcaseCardState, testIdPrefix: string) => (
    <CharacterCard
      {...toCardData(card)}
      selected={selectedUid === card.uid}
      disabled={disabledUid === card.uid}
      onSelect={() => setDetailUid(card.uid)}
      testId={`${testIdPrefix}-${card.uid}`}
    />
  );

  return (
    <div className="te-showcase min-h-screen w-full">
      <div className="mx-auto w-full max-w-7xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12 lg:px-8">
        {/* Header ---------------------------------------------------------- */}
        <header className="mb-8 flex flex-col gap-5 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="te-showcase__eyebrow">Tin Elaka · Season One · UI System Preview</p>
            <h1 className="te-showcase__title">Card Showcase</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-400 sm:text-[15px]">
              A live preview of the reusable card components, built with React, Tailwind and
              container-query CSS over the original WebP artwork. Click any character card to open
              its expanded detail view.
            </p>
          </div>
          <a
            href={homeHref}
            className="inline-flex w-fit items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-stone-300 transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80"
          >
            ← Back to prototype
          </a>
        </header>

        {/* Demo controls (always outside the cards) ------------------------ */}
        <section
          aria-labelledby="showcase-controls-title"
          className="mb-12 rounded-2xl border border-white/10 bg-white/[0.035] p-4 shadow-[0_24px_60px_-36px_rgba(0,0,0,0.95)] sm:mb-14 sm:p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2
              id="showcase-controls-title"
              className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-amber-200/85"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Demo controls
            </h2>
            <button
              type="button"
              onClick={resetDemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-stone-300 transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset demo
            </button>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-8">
            {/* Card editing */}
            <div>
              <p className="te-control-label">Edit character card</p>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Choose a character card to edit"
              >
                {cards.map((card) => {
                  const active = card.uid === activeUid;
                  return (
                    <button
                      key={card.uid}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveUid(card.uid)}
                      className={[
                        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#131217]",
                        active
                          ? "border-amber-300/70 bg-amber-300/15 text-amber-100"
                          : "border-white/10 bg-white/[0.04] text-stone-300 hover:border-white/25 hover:bg-white/[0.08]",
                      ].join(" ")}
                    >
                      <span
                        aria-hidden="true"
                        className={[
                          "h-2 w-2 rounded-full",
                          card.faction === "GUARDIAN" ? "bg-emerald-400" : "bg-violet-400",
                        ].join(" ")}
                      />
                      {displayCardName(card)}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
                <StatStepper
                  label="Attack"
                  value={String(activeCard.attack)}
                  icon={<Sword className="h-3.5 w-3.5 text-orange-300" aria-hidden="true" />}
                  canDecrease={activeCard.attack > 0}
                  canIncrease={activeCard.attack < ATTACK_MAX}
                  onDecrease={() => updateActiveCard({ attack: clamp(activeCard.attack - 1, 0, ATTACK_MAX) })}
                  onIncrease={() => updateActiveCard({ attack: clamp(activeCard.attack + 1, 0, ATTACK_MAX) })}
                />
                <StatStepper
                  label="HP"
                  value={`${activeCard.hp}/${activeCard.maxHp}`}
                  icon={<Heart className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />}
                  canDecrease={activeCard.hp > 0}
                  canIncrease={activeCard.hp < activeCard.maxHp}
                  onDecrease={() => updateActiveCard({ hp: clamp(activeCard.hp - 1, 0, activeCard.maxHp) })}
                  onIncrease={() => updateActiveCard({ hp: clamp(activeCard.hp + 1, 0, activeCard.maxHp) })}
                />
                <button
                  type="button"
                  onClick={() =>
                    updateActiveCard({
                      attack: DOUBLE_DIGIT_STAT,
                      hp: DOUBLE_DIGIT_STAT,
                      maxHp: Math.max(activeCard.maxHp, DOUBLE_DIGIT_STAT),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-stone-300 transition-colors hover:border-amber-300/50 hover:bg-amber-300/10 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#131217]"
                >
                  12 / 12 stats
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <ControlChip
                  pressed={selectedUid === activeUid}
                  onClick={() => setSelectedUid(selectedUid === activeUid ? null : activeUid)}
                  icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Selected
                </ControlChip>
                <ControlChip
                  pressed={disabledUid === activeUid}
                  onClick={() => setDisabledUid(disabledUid === activeUid ? null : activeUid)}
                  icon={<Ban className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Disabled
                </ControlChip>
                <span className="ml-1 text-xs text-stone-500">
                  Selected:{" "}
                  <span className="font-semibold text-stone-300">
                    {selectedCard ? displayCardName(selectedCard) : "none"}
                  </span>
                </span>
              </div>
            </div>

            {/* Flip + location controls */}
            <div className="flex flex-col gap-4">
              <div>
                <p className="te-control-label">Flip card</p>
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedControl
                    label="Flip demo faction"
                    value={flipFaction}
                    onChange={(value) => setFlipFaction(value)}
                    options={[
                      {
                        value: "GUARDIAN",
                        label: FACTION_LABEL.GUARDIAN,
                        icon: <Shield className="h-3.5 w-3.5" aria-hidden="true" />,
                      },
                      {
                        value: "SHADOW",
                        label: FACTION_LABEL.SHADOW,
                        icon: <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />,
                      },
                    ]}
                  />
                  <button
                    type="button"
                    aria-pressed={flipFaceUp}
                    onClick={() => setFlipFaceUp((value) => !value)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/55 bg-amber-300/15 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-amber-100 transition-colors hover:bg-amber-300/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#131217]"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {flipFaceUp ? "Flip back" : "Flip card"}
                  </button>
                </div>
              </div>

              <div>
                <p className="te-control-label">Location cards</p>
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedControl
                    label="Location reveal state"
                    value={locationsRevealed ? "revealed" : "unrevealed"}
                    onChange={(value) => setLocationsRevealed(value === "revealed")}
                    options={[
                      {
                        value: "revealed",
                        label: "Revealed",
                        icon: <Eye className="h-3.5 w-3.5" aria-hidden="true" />,
                      },
                      {
                        value: "unrevealed",
                        label: "Unrevealed",
                        icon: <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />,
                      },
                    ]}
                  />
                  <ControlChip
                    pressed={stressLocations}
                    onClick={() => setStressLocations((value) => !value)}
                  >
                    Long-text stress test
                  </ControlChip>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Full-size character cards --------------------------------------- */}
        <section aria-labelledby="showcase-characters-title" className="mb-14">
          <SectionHeading
            id="showcase-characters-title"
            eyebrow="CharacterCard · 2:3 aspect"
            title="Character Cards"
            description="Full-size preview. The Energy medallion is the primary read, Attack and HP are stacked at the top-right, and the comic name sits large along the bottom edge. Attack and HP react to the controls above with brief feedback animations; selected cards get a faction-coloured outline and disabled cards dim."
          />
          <div className="flex flex-wrap justify-center gap-6">
            {cards.map((card) => (
              <div
                key={card.uid}
                className="w-full max-w-[300px] min-[460px]:w-[calc(50%-0.75rem)] xl:w-[calc(25%-1.125rem)]"
              >
                {renderCharacter(card, "char-card")}
              </div>
            ))}
          </div>
        </section>

        {/* Compact character cards ----------------------------------------- */}
        <section aria-labelledby="showcase-compact-title" className="mb-14">
          <SectionHeading
            id="showcase-compact-title"
            eyebrow="CharacterCard · compact hand size"
            title="Compact Preview"
            description="The same component at roughly 160px wide. Medallion, vitals and name stay legible without simply scaling everything down; long names auto-shrink and ability text stays hidden until a card is inspected."
          />
          <div className="rounded-2xl border border-white/[0.06] bg-black/25 px-4 py-6 sm:px-6 sm:py-7">
            <div className="grid grid-cols-2 gap-4 min-[520px]:grid-cols-3 sm:gap-5 lg:grid-cols-5">
              {cards.map((card) => (
                <div key={card.uid} className="mx-auto w-full max-w-[164px]">
                  {renderCharacter(card, "compact-card")}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Size matrix ----------------------------------------------------- */}
        <section aria-labelledby="showcase-sizes-title" className="mb-14">
          <SectionHeading
            id="showcase-sizes-title"
            eyebrow="CharacterCard · 120 / 160 / 220 / 280 px"
            title="Size Matrix"
            description="Every test card rendered at 120px, 160px, 220px and 280px wide. Selected, disabled and double-digit states set above apply to every size; names shrink automatically for longer characters such as Raba Jhakanaka."
          />
          <div className="space-y-4 sm:space-y-5">
            {SIZE_STEPS.map((size) => (
              <div
                key={size}
                className="rounded-2xl border border-white/[0.06] bg-black/25 px-4 py-5 sm:px-6"
              >
                <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-amber-200/80">
                  {size}px wide
                </p>
                <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
                  {cards.map((card) => (
                    <div key={card.uid} style={{ width: `${size}px` }} className="shrink-0">
                      {renderCharacter(card, `size-${size}-card`)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Card backs & flip ----------------------------------------------- */}
        <section aria-labelledby="showcase-backs-title" className="mb-14">
          <SectionHeading
            id="showcase-backs-title"
            eyebrow="CardBack · 2:3 aspect"
            title="Card Backs & Flip"
            description="Original Guardian and Shadow card backs with no text, stats or effects over the artwork, plus a live flip demo driven by the controls above."
          />
          <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
            <div className="rounded-2xl border border-white/[0.06] bg-black/25 px-4 py-6 sm:px-6">
              <div className="mx-auto grid w-full max-w-[420px] grid-cols-2 gap-5 sm:gap-8">
                <figure className="m-0">
                  <div className="mx-auto w-full max-w-[190px]">
                    <CardBack faction="GUARDIAN" testId="card-back-guardian" />
                  </div>
                  <figcaption className="te-showcase__caption">Guardian card back</figcaption>
                </figure>
                <figure className="m-0">
                  <div className="mx-auto w-full max-w-[190px]">
                    <CardBack faction="SHADOW" testId="card-back-shadow" />
                  </div>
                  <figcaption className="te-showcase__caption">Shadow card back</figcaption>
                </figure>
              </div>
            </div>

            <div className="flex flex-col items-center rounded-2xl border border-white/[0.06] bg-black/25 px-4 py-6 sm:px-6">
              <div className="w-full max-w-[240px]">
                <CardBack
                  faction={flipFaction}
                  faceUp={flipFaceUp}
                  front={flipFrontCard ? renderCharacter(flipFrontCard, "flip-card-front") : undefined}
                  testId="flip-card"
                />
              </div>
              <p className="te-showcase__caption">
                Flip demo · {FACTION_LABEL[flipFaction]} · {flipFaceUp ? "face up" : "face down"}
              </p>
            </div>
          </div>
        </section>

        {/* Location cards -------------------------------------------------- */}
        <section aria-labelledby="showcase-locations-title" className="mb-10">
          <SectionHeading
            id="showcase-locations-title"
            eyebrow="LocationCard · 3:2 aspect"
            title="Location Cards"
            description="Neutral landscape cards with artwork above a dark teal ability panel. Switch to the unrevealed state or enable the long-text stress test in the controls above."
          />
          <div className="grid grid-cols-1 gap-7 lg:grid-cols-2 lg:gap-8">
            {SHOWCASE_LOCATIONS.map((location) => {
              const suffix = stressLocations ? LOCATION_STRESS_SUFFIX[location.id] ?? "" : "";
              const description = suffix
                ? `${location.abilityDescription} ${suffix}`
                : location.abilityDescription;
              return (
                <div key={location.id} className="mx-auto w-full max-w-[560px]">
                  <LocationCard
                    {...location}
                    abilityDescription={description}
                    revealed={locationsRevealed}
                    testId={`location-card-${location.id.toLowerCase()}`}
                  />
                  <p className="te-showcase__caption">
                    {locationsRevealed ? location.id : "Location"} ·{" "}
                    {locationsRevealed
                      ? stressLocations
                        ? "revealed · long-text stress test"
                        : "revealed"
                      : "unrevealed"}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <footer className="border-t border-white/[0.07] pt-6 text-xs leading-relaxed text-stone-500">
          Bangers &amp; Space Grotesk are bundled locally via Fontsource · Icons by Lucide · Artwork
          is loaded unmodified from <code className="text-stone-400">/artworks</code>. Every card is
          reconstructed in React and CSS — no generated mockup images are used.
        </footer>
      </div>

      <CardDetailModal card={detailCard ? toCardData(detailCard) : null} onClose={() => setDetailUid(null)} />
    </div>
  );
}
