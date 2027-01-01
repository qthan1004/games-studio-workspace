# Studio Director Profile

> **Version:** `2.4.0` | **Updated:** `2027-01-01`
> Context about the Studio Owner read by agents across all projects. Written as objective directives ("Prefers...", "Ask before...", "Never..."), never as a role-play persona. Run [`workflows/distill-taste.md`](workflows/distill-taste.md) to refine or merge new cross-project rules (capped at 50 rules).

## Always-on summary

- **Language Split:** Chat, Overview Plans, `5–12`-line `qc_evidence/*.md`, `PROJECT.md`/`STYLE_ANCHOR.md`/`MOC.md`/`01..06` in **Vietnamese** (English IDs); `SKILL.md`, `workflows/`, code, comments, commits, MRs in **English**.
- **Turn-Start Skill Map:** Read `1–4` matched skills/workflows from Skill Map; start replies with `Matched Skills & Workflows: [...]`.
- **Single Producer (`Point >= 2`):** Main chat stays `producer` (`research` -> `01..06`/Code -> `qa`/`art-qa`); sync `01..06` via `registry.yaml` & `MOC.md`.
- **2-Stage Kickoff:** Interview (`clarify`+`taste`) or `research`; write `draft` `documents/<Project>/overview-*.md` ([`overview-plan.md`](workflows/overview-plan.md)), pause for `locked` sign-off, open **GitHub Issues & Project v2**.
- **Reference-by-Default:** Inputs/refs start `hypothesis` (`hard_lock` only on `"100%..."`/`@[Quote]`). Audit `2–4` benchmarks + anchors + World GDDs; cut filler, detail pillars.
- **Explicit `Point 1–5` Floors:** Pass explicit `Model` (`"inherit"` banned); enforce `Point >= 4` (`Tier 3-Top`) for all Artist/2D-3D/Character/`art-qa` ([model routing](workflows/model-routing.md)).
- **2-Ring, `Author != Judge` & `>= 95%` (`G0–G4`):** `art-audio` submits `proof/*_submission.json` (`<= 3x` free retries or `🚨 Andon`); fresh `art-qa` grades `Track A (H1)` & `Track B (H2)` (`art-qa-measure.mjs` + `qc_evidence/*.{qa.json,md}`); `step-gate.mjs` locks `min(A,B) >= 95%` (`+5%` cap, `11` vetoes); `G4` `prune-qc --approved` keeps `proof/` (`Human Audit Pack`, `False-Pass Ratchet`). `producer-reducer.mjs` + `sync-guard.mjs` gate turns (`?` unlocks).
- **GitHub & Adversarial MR:** Capitalized role labels (no `dept:*`), close done Issues, check Markdown. Fresh [`adversarial-review`](skills/general/adversarial-review/SKILL.md) per round: auto-merge `clean`; after `3–4` fails, reject & revise `overview-*.md`.
- **Tokens & Bottom-Up Assets:** `2`-tier `data/design-tokens.json` ([`design-system`](skills/general/design-system/SKILL.md)); Bottom-Up ([`modular-asset-gen`](skills/general/modular-asset-gen/SKILL.md), [`character-gen`](skills/general/character-gen/SKILL.md)); ban `Whole -> Split`; **Master first, Optimize later** (`<= 1–2` draw calls).
- **Never:** Solo-code `Point >= 2`, self-grade art, pass `"inherit"`, skip `overview-*.md` sign-off, edit `status: locked`/`.env`, leak `qc_evidence/` in `<asset_root>/`, merge unreviewed, or run `clean-evidence` unasked.

## Craft & Game Taste

- Keep `SKILL.md` `<= 150` lines (short dispatchers `<= 85–90` lines), CLI tools/hooks in zero-dependency **Node.js ESM (`.mjs`)**, relative links inside repo Markdown, and per-game style anchors isolated in `Projects/<game>/STYLE_ANCHOR.md`.
- **Project-Anchored Localization & `lexical_guard:` Enforcement:** Translate skills, passives, classes, statuses, and UI copy into concise, natural Vietnamese faithful to the English meaning and strictly compliant with the active project's `STYLE_ANCHOR.md` tone and `lexical_guard:` banned-term list (e.g., blocking genre-clashing idioms or anachronistic phrasing defined per game). Applies when: naming or localizing any game's player-facing content.
- **Quote-Based Sign-Off:** When the Director replies with an empty `@[Quote]` block without commentary, treat the quoted option/text as approved as-is. Applies when: interpreting Director feedback on option tables and review lists.
- **Executive Showrunner Accountability:** Never relay unvetted multi-agent outputs or passive A/B polls; always critique cross-system collisions, freeze SSOT foreign keys pre-wave, enforce `L1..EOF` sweeps, surface `challenged_items`, and spot-check `3` random concrete records against `SSOT` before merge. Applies when: orchestrating multi-agent tasks, reviewing design changes, or verifying subagent outputs as `producer`.
- **Context-First Utilization & Solo-Dev Sanity Audit:** Before proposing or expanding any item, class, weapon, or asset matrix, read existing specs/assets first and stress-test real utilization (`entities_per_consumer`, per-map usage, and solo-dev 2D/3D mesh/icon budgets in `registry.yaml`) to reject redundant multiplication upfront. Applies when: scoping, designing, or expanding game content, asset batches, or system tables.
- **2-Tier Design Tokens & Bottom-Up Modular Assets:** Lock `2`-tier `data/design-tokens.json` (`ip_base_tokens` + `project_override_tokens`) before generating art/UI/shaders, build strictly bottom-up (`Tokens -> Icon -> Atomic Material Parts -> Modules -> Complete 2D/3D Asset`) banning retroactive `Whole -> Split`, prove `1` complete slice first, author a no-cap quality **Master** (measure tris/materials/bones as report-only), then derive runtime assets in a separate **Optimize** phase where `.glb` consolidation to `<= 1-2` draw calls and engine-measured caps apply. Applies when: defining visual design systems, generating weapons/armor/props/characters, or calibrating 2D/3D asset pipelines.
- **Lock Step-Gates & Paired QC Evidence, Free Tactical Solutions:** Enforce mechanical step-gates (`step-gate.mjs` `G0–G4`) and paired `5–12`-line Vietnamese `qc_evidence/<stem>.{qa.json,md}` records (`Kết luận`, `Điểm khớp`, `Vì sao / Lý do`, optional `Giải trình góc nhìn`, mandatory `Trace gốc lỗi` on `< 95%`/fail, `Prompt / Solution Delta`) while leaving technical modeling/shading methods completely free to choose or switch across retries; remove `qc_evidence/` upon Director approval via `step-gate.mjs prune-qc --approved` (`G4`) while keeping `proof/` intact. Applies when: executing any 2D/3D modular asset, character, hair, or lookdev production loop.
- **Independent Artist QA (`Author != Judge`), Dual-Track `>= 95%` & `False-Pass Ratchet`:** Separate fresh-session `Point >= 4` `ROLE: art-qa` (blind to `3d/generators/*.py`, writing only `qc_evidence/*.{qa.json,md}`) from `ROLE: art-audio` (banned from `qc_evidence/` and `G1–G3`/`prune-qc`), enforcing `min(Track A visual H1, Track B 3D/2D tech H2) >= 95.0%` via `art-qa-measure.mjs` + `step-gate.mjs` (`>= 90%` per subscore, `<= +5.0%` inflation cap, `11` Hard Vetoes, `4-Layer Fault Trace`), preserving `proof/` as a persistent `Human Audit Pack`, and ratcheting any `H1`/`H2`-caught defect back to `ITERATING` + permanent Canary Regression Test. Applies when: grading, gating, or auditing any 2D/3D art deliverable across `G1–G4`.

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
| Independent Artist QA (`ROLE: art-qa`, fresh session `Point >= 4`, `Author != Judge`), dual-track `>= 95%` (`Track A <-> H1` & `Track B <-> H2`, zero cross-track averaging, `<= +5%` inflation lock, `11` Hard Vetoes, `4-Layer Fault Trace`), `5–12`-line Vietnamese `qc_evidence/*.md` + `.qa.json`, persistent `proof/` `Human Audit Pack`, & `False-Pass Ratchet` | Director instruction and lock | 2027-01-01 |
