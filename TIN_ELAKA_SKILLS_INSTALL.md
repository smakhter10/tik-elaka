# Tin Elaka custom skills v1.0 — install and verify

These five instruction-only skills are for this project, not a global coding-agent setup. No plugins, API keys, installation scripts or additional npm packages are required to load the Markdown files.

## Requirements

- OpenCode installed, with the chosen coding model configured.
- Project root contains the approved `docs/TECHNICAL_ARCHITECTURE.md` and `docs/GAMEPLAY_RULEBOOK.md` from the earlier deliverables. Keep exact filenames; move or copy them into that folder if needed.
- Extract this ZIP directly into the project root, retaining the hidden `.opencode` directory. Do not overwrite an existing same-named skill before reviewing it. No changes to existing opencode.json are required under normal discovery and permissions.

```text
tin-elaka/
  docs/
    TECHNICAL_ARCHITECTURE.md
    GAMEPLAY_RULEBOOK.md
  .opencode/
    skills/
      tin-elaka-engine/SKILL.md
      tin-elaka-card-design/SKILL.md
      tin-elaka-location-design/SKILL.md
      tin-elaka-balance/SKILL.md
      tin-elaka-testing/SKILL.md
```

The archive includes the five skill files, not the previously delivered approved specs. No existing project is overwritten by this package until you extract/copy it yourself.

## Windows PowerShell

Open a terminal in the project root. Inspect the ZIP and make sure the five target directories do not already contain customized skills. Then extract (change the ZIP path to the actual downloaded file):

```powershell
cd "C:\path\to\tin-elaka"
Expand-Archive -LiteralPath "$HOME\Downloads\Tin_Elaka_OpenCode_Skills_v1.0.zip" -DestinationPath .
Get-ChildItem .opencode\skills -Recurse -Filter SKILL.md
opencode
```

If extraction reports an existing file, stop and compare rather than using an overwrite flag. Start a new OpenCode session from the project root.

## Verify before coding

Send OpenCode this prompt:

> Find these project skills using your skill discovery tool: tin-elaka-engine, tin-elaka-card-design, tin-elaka-location-design, tin-elaka-balance, tin-elaka-testing. Load each once for this verification, confirm its ID and summarize its responsibility in one line. Confirm both docs files exist and are readable. If a skill is inaccessible, say exactly which one and why. Do not change project files or start implementation yet.

For normal development use only the relevant skill(s). Example:

> Load tin-elaka-engine and tin-elaka-testing. Read both approved docs. Inspect the repository and propose the first core-engine milestone and acceptance tests. Do not add art, online services or change rules.

Other examples: load tin-elaka-card-design for new card effects, tin-elaka-location-design for reveal or lane effects, tin-elaka-balance for simulation analysis. On current OpenCode V2, an explicit `@tin-elaka-engine` mention can also load the skill. Plain-language loading prompts are useful across versions.

If missing: check exact folder and SKILL.md capitalization, lowercase matching IDs and frontmatter description; check permissions and duplicate skill IDs; ensure OpenCode opened the project directory. Official documentation: https://opencode.ai/docs/skills/ (use the docs matching the installed major version).

These files were structurally validated, not exercised in a live OpenCode session. They provide developer guidance, not automatic guarantees of correctness. Keep the architecture and rulebook authoritative and verify actual build/test results.
