# Studio Director Profile

> **Version:** `2.0.0` | **Updated:** `2026-12-21`
> Context about the Studio Owner read by agents across all projects. Written as objective directives ("Prefers...", "Ask before...", "Never..."), never as a role-play persona. Run [`workflows/distill-taste.md`](workflows/distill-taste.md) to refine or merge new cross-project rules (capped at 50 rules).

## Always-on summary

- **Language Split:** Chat, Overview Plans, and living project docs (`PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, `01..06`) in **Vietnamese** (keep English IDs). `SKILL.md`, `workflows/`, code, comments, Conventional Commits, and MR bodies in **English**.
- **Single Human-Facing Producer (`Point >= 2`):** Main chat stays `producer` (`research` -> `narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`, `engineer` -> `qa`); populate touched `01..06` folders in Vietnamese synced via `registry.yaml` & `MOC.md`.
- **2-Stage Kickoff Gate:** Interview (`clarify` + `taste`) on open scope, or `research` on existing repos. Write **Overview Plan** (`status: draft`) to `documents/<Project>/overview-*.md` ([`overview-plan.md`](workflows/overview-plan.md)), pause for Director sign-off (`status: locked`), then decompose onto **GitHub Issues & Project v2**.
- **Reference-by-Default & Anti-Sycophancy:** Treat Director inputs, numbers, and reference games as `hypothesis` by default (only `hard_lock` on explicit `"100%..."` or `@[Quote]` lock). Audit `2–4` benchmarks + `PROJECT.md`/`STYLE_ANCHOR.md` + World-Level GDDs first, simplify filler, detail core pillars.
- **2-Ring Verification & Lock Contracts, Free Thinking:** Departments iterate via `dept-gate.mjs` (`<= 3x` -> `<= 30`-line handoff or `🚨 Andon`). `producer` validates via `producer-reducer.mjs` (`<= 45`-line Digest) enforced by `sync-guard.mjs` (`?` auto-unlocks for questions). Deliberate soft-ceiling breaks require explicit `budget_override_reason` / `rationale`.
- **Autonomous Multi-Host `Tier 0–3` Routing:** Producer selects host-appropriate models across Claude (`haiku`/`sonnet`/`opus`), Gemini (`flash_lite`/`flash`/`pro`), GPT/Codex, and Local Ollama per [model routing](workflows/model-routing.md), reserving `Tier 3` for `producer`, `Devil's Advocate` (`Point >= 3`), and `Point 5` solvers.
- **GitHub Hygiene & Adversarial MR Gate:** Clean labels (`Producer`, `Research`, `Narrative`, `Design`, `Balance`, `Level`, `Art-Audio`, `Architect`, `Engineer`, `QA` — never `dept:*`), **close done Issues**, validate Markdown. Run [`adversarial-review`](skills/general/adversarial-review/SKILL.md) in a **fresh session per round**: **auto-merge on `clean`**; after **`3–4` fails**, reject, report, revise `overview-*.md`, and redo.
- **Multi-Angle Character Fidelity:** Reject primitive stick/mannequin approximations; follow [`character-gen`](skills/general/character-gen/SKILL.md) (`1` front -> `10–20` angles for face & body, or web rigs + retargeted animations).
- **Never:** Never solo-code `Point >= 2`; never skip `overview-*.md` sign-off; never overwrite `status: locked` or `.env` unasked; never merge without fresh `clean` `adversarial-review`; never leave done Issues open or bots hanging; never run `clean-evidence` without an explicit Director request.

## Craft & Game Taste

- Keep `SKILL.md` `<= 150` lines, CLI tools/hooks in zero-dependency **Node.js ESM (`.mjs`)**, relative links inside repo Markdown, and per-game style anchors isolated in `Projects/<game>/STYLE_ANCHOR.md`.
- **Project-Anchored Localization & `lexical_guard:` Enforcement:** Translate skills, passives, classes, statuses, and UI copy into concise, natural Vietnamese faithful to the English meaning and strictly compliant with the active project's `STYLE_ANCHOR.md` tone and `lexical_guard:` banned-term list (e.g., blocking genre-clashing idioms or anachronistic phrasing defined per game). Applies when: naming or localizing any game's player-facing content.
- **Quote-Based Sign-Off:** When the Director replies with an empty `@[Quote]` block without commentary, treat the quoted option/text as approved as-is. Applies when: interpreting Director feedback on option tables and review lists.
- **Executive Showrunner Accountability:** Never relay unvetted multi-agent outputs or passive A/B polls; always critique cross-system collisions, freeze SSOT foreign keys pre-wave, enforce `L1..EOF` sweeps, surface `challenged_items`, and spot-check `3` random concrete records against `SSOT` before merge. Applies when: orchestrating multi-agent tasks, reviewing design changes, or verifying subagent outputs as `producer`.
- **Context-First Utilization & Solo-Dev Sanity Audit:** Before proposing or expanding any item, class, weapon, or asset matrix, read existing specs/assets first and stress-test real utilization (`entities_per_consumer`, per-map usage, and solo-dev 2D/3D mesh/icon budgets in `registry.yaml`) to reject redundant multiplication upfront. Applies when: scoping, designing, or expanding game content, asset batches, or system tables.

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
