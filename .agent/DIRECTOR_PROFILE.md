# Studio Director Profile

> **Version:** `2.3.0` | **Updated:** `2027-01-01`
> Context about the Studio Owner read by agents across all projects. Written as objective directives ("Prefers...", "Ask before...", "Never..."), never as a role-play persona. Run [`workflows/distill-taste.md`](workflows/distill-taste.md) to refine or merge new cross-project rules (capped at 50 rules).

## Always-on summary

- **Language Split:** Chat, Overview Plans, `5–10`-line `qc_evidence/*.md`, & `PROJECT.md`/`STYLE_ANCHOR.md`/`MOC.md`/`01..06` in **Vietnamese** (English IDs); `SKILL.md`, `workflows/`, code, comments, commits, MRs in **English**.
- **Turn-Start Skill Map:** Consult the Skill Map, read only `1–4` matched skills/workflows, and open replies with `Matched Skills & Workflows: [...]`.
- **Single Producer (`Point >= 2`):** Main chat stays `producer` (`research` -> `01..06`/Code -> `qa`); populate touched `01..06` in Vietnamese synced via `registry.yaml` & `MOC.md`.
- **2-Stage Kickoff:** Interview (`clarify`+`taste`) or `research` repos; write `draft` Overview Plan to `documents/<Project>/overview-*.md` ([`overview-plan.md`](workflows/overview-plan.md)), pause for `locked` sign-off, open **GitHub Issues & Project v2**.
- **Reference-by-Default:** Inputs/refs start `hypothesis` (`hard_lock` only on `"100%..."` or `@[Quote]`). Audit `2–4` benchmarks + anchors + World GDDs first; cut filler, detail pillars.
- **Explicit `Point 1–5` Floors:** Pass explicit `Model` on every subagent (`"inherit"` banned); enforce `Point >= 4` (`Tier 3-Top`) for all Artist/2D-3D/Character/Visual-QA via [model routing](workflows/model-routing.md).
- **2-Ring & `step-gate.mjs` (`G0–G4`):** Lock gates & paired `5–10`-line Vietnamese `qc_evidence/<stem>.{png,md}`, keep solutions free (`<= 3x` retries or `🚨 Andon`), and run `prune-qc --approved` (`G4`). `producer-reducer.mjs` + `sync-guard.mjs` gate turns (`?` unlocks).
- **GitHub & Adversarial MR Gate:** Use capitalized role labels (never `dept:*`), close done Issues, validate Markdown. Run fresh [`adversarial-review`](skills/general/adversarial-review/SKILL.md) per round: auto-merge `clean`; after `3–4` fails, reject, revise `overview-*.md`, redo.
- **Tokens, Modular Assets & Characters:** Lock `2`-tier `data/design-tokens.json` ([`design-system`](skills/general/design-system/SKILL.md)); build Bottom-Up ([`modular-asset-gen`](skills/general/modular-asset-gen/SKILL.md), [`character-gen`](skills/general/character-gen/SKILL.md)); ban `Whole -> Split`; **Master first, Optimize later** (zero authoring caps; `<= 1–2` draw calls in Optimize).
- **Never:** Solo-code `Point >= 2`, pass `"inherit"`, skip `overview-*.md` sign-off, edit `status: locked`/`.env` unasked, leave `qc_evidence/` in `<asset_root>/`, merge without `clean` review, or run `clean-evidence` unasked.

## Craft & Game Taste

- Keep `SKILL.md` `<= 150` lines (short dispatchers `<= 85–90` lines), CLI tools/hooks in zero-dependency **Node.js ESM (`.mjs`)**, relative links inside repo Markdown, and per-game style anchors isolated in `Projects/<game>/STYLE_ANCHOR.md`.
- **Project-Anchored Localization & `lexical_guard:` Enforcement:** Translate skills, passives, classes, statuses, and UI copy into concise, natural Vietnamese faithful to the English meaning and strictly compliant with the active project's `STYLE_ANCHOR.md` tone and `lexical_guard:` banned-term list (e.g., blocking genre-clashing idioms or anachronistic phrasing defined per game). Applies when: naming or localizing any game's player-facing content.
- **Quote-Based Sign-Off:** When the Director replies with an empty `@[Quote]` block without commentary, treat the quoted option/text as approved as-is. Applies when: interpreting Director feedback on option tables and review lists.
- **Executive Showrunner Accountability:** Never relay unvetted multi-agent outputs or passive A/B polls; always critique cross-system collisions, freeze SSOT foreign keys pre-wave, enforce `L1..EOF` sweeps, surface `challenged_items`, and spot-check `3` random concrete records against `SSOT` before merge. Applies when: orchestrating multi-agent tasks, reviewing design changes, or verifying subagent outputs as `producer`.
- **Context-First Utilization & Solo-Dev Sanity Audit:** Before proposing or expanding any item, class, weapon, or asset matrix, read existing specs/assets first and stress-test real utilization (`entities_per_consumer`, per-map usage, and solo-dev 2D/3D mesh/icon budgets in `registry.yaml`) to reject redundant multiplication upfront. Applies when: scoping, designing, or expanding game content, asset batches, or system tables.
- **2-Tier Design Tokens & Bottom-Up Modular Assets:** Lock `2`-tier `data/design-tokens.json` (`ip_base_tokens` + `project_override_tokens`) before generating art/UI/shaders, build strictly bottom-up (`Tokens -> Icon -> Atomic Material Parts -> Modules -> Complete 2D/3D Asset`) banning retroactive `Whole -> Split`, prove `1` complete slice first, author a no-cap quality **Master** (measure tris/materials/bones as report-only), then derive runtime assets in a separate **Optimize** phase where `.glb` consolidation to `<= 1-2` draw calls and engine-measured caps apply. Applies when: defining visual design systems, generating weapons/armor/props/characters, or calibrating 2D/3D asset pipelines.
- **Lock Step-Gates & Paired QC Evidence, Free Tactical Solutions:** Enforce mechanical step-gates (`step-gate.mjs` `G0–G4`) and paired `5–10`-line Vietnamese `qc_evidence/<stem>.{png,md}` records (`Kết luận`, `Vì sao / Lý do`, `Prompt / Solution Delta`) while leaving technical modeling/shading methods completely free to choose or switch across retries; remove `qc_evidence/` immediately upon Director approval via `step-gate.mjs prune-qc --approved` (`G4`). Applies when: executing any 2D/3D modular asset, character, hair, or lookdev production loop.

## Sources

| Fact / Preference | Source | Date |
|---|---|---|
| Vietnamese chat, zero filler; English `SKILL.md`, code, commits, and `mr` template | interview | 2026-11-21 |
| Vietnamese living department docs (`01..06`, `MOC.md`, `STYLE_ANCHOR.md`) with English tech IDs | correction + interview | 2026-11-21 |
| Mandatory `producer`-only main agent from `Point >= 2` (`research` -> Role Subagents -> `qa`) | correction + interview | 2026-11-21 |
| Interview first -> High-level Overview Plan check -> Producer breaks details on GitHub | correction + interview | 2026-11-21 |
| Mandatory Day-1 `private` GitHub Repo + Project v2 + Milestones + Issues per game | correction + interview | 2026-11-21 |
| Write Gate-2 Overview Plans to `documents/<Project Name>/*.md` (`overview-plan` workflow) for review | correction | 2026-11-21 |
| Multi-angle character pipeline (`1` front -> `10–20` angles for face & body) + web rig retargeting skill | correction | 2026-11-21 |
| Fresh-session `adversarial-review` per round: auto-merge MR on `clean`, escalate & re-plan after `3–4` fails | correction | 2026-11-21 |
| Close GitHub Issues immediately when done and terminate finished subagents so none hang | correction | 2026-11-21 |
| Use clean capitalized GitHub labels (`Design`, `Engineer`, etc.) and validate GitHub Markdown formatting | correction | 2026-11-21 |
| Research-first anti-sycophancy: refer multiple games (copy none blindly), obey World-Level lore, detail high-impact items & simplify filler (`critical-design-research`) | correction | 2026-12-06 |
| Producer selects subagent settings autonomously by Point via host-agnostic `Tier 0–3` routing (reserving `Tier 3` for `producer`, `Devil's Advocate`, and `Point 5` solvers) | Director instruction and correction | 2026-12-21 |
| Enforce project-specific tone & `lexical_guard:` in `STYLE_ANCHOR.md` for Vietnamese localization rather than hardcoding one genre's banned word list globally | correction | 2026-12-21 |
| Empty `@[Quote]` reply without commentary approves the quoted option/text as-is | correction | 2026-12-15 |
| Producer acts as an opinionated Showrunner (proactive cross-system critique, anti-conflict foreign-key freeze, mandatory random output spot-checks — never a passive bulletin board) | Director instruction and correction | 2026-12-17 |
| Context-first utilization & solo-dev sanity audit before proposing or expanding any item/class/asset matrix | Director instruction and correction | 2026-12-20 |
| 2-Ring Verification (`dept-gate.mjs` `<= 3x` + `producer-reducer.mjs` + `sync-guard.mjs` `?` bypass), `Reference-by-Default`, `Lock Contracts, Free Thinking`, & manual-only `clean-evidence` | Director instruction and lock | 2026-12-21 |
| Lock Option A `design-system` (`2`-tier `data/design-tokens.json`) + `modular-asset-gen` (Bottom-Up `Part -> Module -> Asset`, `1`-slice gate, `<= 1-2` draw-call bake) & ban `Whole -> Split` | Director instruction and lock | 2026-12-25 |
| "Build the standard first, optimize later": drop authoring-time performance caps; `<= 1-2` draw calls becomes an Optimize-phase target measured in engine | Director instruction (overview v1.3 sign-off) | 2026-12-31 |
| Turn-start Skill Map printout (`Matched Skills & Workflows: [...]`), explicit `Point 1–5` subagent floors (`"inherit"` banned; `Point >= 4` mandatory floor for Artist/2D-3D/Character/Visual-QA), and `Lock Step-Gates & Paired 5-10 Line Vietnamese QC Evidence (prune-qc --approved on G4), Free Tactical Solutions` | Director instruction and lock | 2027-01-01 |
