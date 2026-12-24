# Tin Elaka — Pre-deployment cleanup

## Inventory

| Scope | Before | After |
|---|---:|---:|
| Checkout payload, excluding Git storage, dependencies and generated output | approximately 161.2 MiB | approximately 84.0 MiB |
| Production build | 79.89 MiB | 79.84 MiB |
| Historical Git storage at the start of cleanup | 487.9 MiB | Existing history retained |

The main reduction came from archiving 94 root artwork copies after verifying their hashes against the copies under `public/artworks`. Vercel serves the main game from `dist`. The separate `dist-qa` build keeps the standalone card, battlefield and VFX previews available to development and Playwright. All assets retain their existing quality.

| Category | Retained in the project |
|---|---|
| Production | React game, Combat V3.1 engine and data, Normal AI, audio and preferences, deck builder, Vite and TypeScript configuration and package lockfile |
| Runtime artwork | 70 character images, 18 location images, two backgrounds, two card backs, both VFX atlases, plus the bundled icons, branding, token and support art |
| Runtime sound and type | 25 existing audio files and the fonts declared by the package configuration |
| Development and QA | Tests, reusable simulation runners and diagnostics, standalone previews and project skills |
| Current documentation | V3.1 rules, balance sheet, changelog, balance evidence, release readiness and multiplayer audit, human playtest and progress. The V2 rulebook also serves the legacy help route. |

## External archive

`Tin-Elaka-Development-Archive` is stored outside the project. Its `ARCHIVE_MANIFEST.json` records every original path, archived path, size and SHA-256. Copies were verified before workspace files were removed.

| Material | Files |
|---|---:|
| Byte-identical artwork duplicates | 94 |
| VFX source frames, previews and duplicate masters | 38 |
| Unused deployment artwork | 2 |
| Superseded specifications and phase reports | 19 |
| Historical simulation outputs | 12 |
| Prior QA artifacts and scratch files | 87 |
| Previous README, progress and context plus the served legacy V2 rulebook | 4 archived copies |
| Artwork downloads already absent from the checkout | 181 recovered from Git |
| **Total** | **437** |

Current V3.1 result datasets remain in `docs`. Historical G1 comparisons take the archive's `docs` directory through `--baseline-dir`. The historical V3.0 leader replay takes an archived baseline JSON through `--baseline`.

## Git and publication checks

- Generated output, dependencies, QA artifacts, local settings, common credential files, archive formats and deployment caches are excluded. Secret-free environment examples can be tracked.
- Archived tracked files leave the release tree through ordinary Git deletions. Existing commits remain recoverable. The largest blob in prior reachable history was an artwork contact sheet at 5.38 MiB. No historical blob reached 50 MiB.
- Checks of credential-like filenames and common token, private-key and connection-string patterns found no matches in the intended working files or the previous commit. These are pattern checks.
- The content, engine and AI sources matched all 31 frozen V3.1 fingerprints. The production output contains one HTML entry, both runtime rulebooks, all 94 public art files byte for byte and all 25 audio files. TypeScript, ESLint, 512 tests, the production build and the 24-match V3.1 smoke passed. The smoke reported zero integrity failures.
- Eleven focused Chrome checks passed across the initial and follow-up runs. They covered saved decks, touch and desktop deployment, all three V3.1 endings, reactivation and protection effects, and the QA previews. The QA pages now declare their existing favicon explicitly, resolving the failed resource request.

Vercel uses the Vite preset with `npm run build` and serves `dist`. No environment variables are required. [Vercel build configuration](https://vercel.com/docs/builds/configure-a-build)
