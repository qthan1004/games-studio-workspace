# Studio Roles Cluster — Department Roadmap

**Version:** `2.3.0` | **Released:** `2027-01-01`

Department playbooks mapped 1-to-1 to a real Game Studio. Pick the role(s) matching the assignment. Write isolation is enforced by [`hooks/write-guard.mjs`](../../hooks/write-guard.mjs), and every role enforces **Dynamic Specialist Review Council** (`Point >= 3` / multi-part) + **2-Ring Verification** (`dept-gate.mjs <= 3x` -> `producer-reducer.mjs`).

## Cross-Department Collaboration & Handoff Map

```mermaid
flowchart TD
    Prod["producer (Showrunner, Council, Producer-Reducer)"] --> Res["research (Tier 1 Scout, Benchmarks, Mode 4 Workflow Research)"]
    Res --> Nar["narrative (01_narrative)"] & Des["designer (02_game_design)"] & Arch["architect (06_architecture_tech + 3-Tier Guides)"]
    Des & Nar --> Bal["balance (03_balance_economy)"] & Lvl["level (04_level_world)"] & Art["art-audio (05_art_vfx_audio -> proof/)"]
    Art --> ArtQA["art-qa (Fresh Point >= 4 Blind Visual/3D QA -> qc_evidence/)"]
    Arch & Bal & Lvl & Art --> Eng["engineer (code_root, data, tests, tools)"]
    Eng & Des & Bal --> QA["qa (Code/GDD Devil's Advocate, 3-Pass Review -> GitHub)"]
```

## Role Catalog & Write Ownership (`11` Roles)

| Role Skill | Version | Allowed Write Scope | Core Deliverable & Ring 1 Gate (`dept-gate.mjs`) |
|---|---|---|---|
| [`producer`](producer/SKILL.md) | `2.1.0` | GitHub Repo/Project/Issues + `documents/<Project Name>/*.md` + `departments/MOC.md` | `Reference-by-Default`, Dynamic Review Council (`plan-council.mjs approve`), `task-workflow-research`, `producer-reducer.mjs` (`<= 45`-line Digest), `3`-sample spot-check |
| [`research`](research/SKILL.md) | `2.1.0` | GitHub Issue comments *(strictly read-only on living product/skill/guide files)* | `<= 30`-line `Tier 1` scout digest (`confirmed/assumed/unknown`), benchmarks, tech spikes, Mode 4 `RESEARCHED` workflow-research briefs |
| [`narrative`](narrative/SKILL.md) | `2.0.0` | `departments/01_narrative/**`, `data/dialogue/**`, `data/localization/**` | Lore, 4-layer cast, Relation Tree, `lexical_guard:`-clean scripts & `registry.yaml` flags |
| [`designer`](designer/SKILL.md) | `2.0.0` | `departments/02_game_design/**`, `departments/registry.yaml` | `game-brief.md`, GDDs by `rigor`, `Anti-Slop Litmus`, `0:00->1:30` walk, 3-phase choreography |
| [`balance`](balance/SKILL.md) | `2.0.0` | `departments/03_balance_economy/**`, `departments/registry.yaml`, `data/balance/**`, `tools/simulators/*.mjs` | Sink/Faucet + `Gini` curves, 3-tier RNG, seeded `.mjs` simulator `## Measurements` |
| [`level`](level/SKILL.md) | `2.0.0` | `departments/04_level_world/**`, `data/levels/**` | Player-metric layouts, Kishōtenketsu pacing, `DAG Soft-Lock` reachability proof |
| [`art-audio`](art-audio/SKILL.md) | `2.4.0` | `departments/05_art_vfx_audio/**`, `<asset_root>/**`, `assets_source/**` *(banned from `qc_evidence/`)* | Art Bible, Hero Target, `Master` report / `Optimize` budgets, `proof/*_submission.json` + persistent `Human Audit Pack`, Audio/Juice |
| [`art-qa`](art-qa/SKILL.md) | `1.0.0` | `qc_evidence/*.qa.json`, `qc_evidence/*.md` *(read-only on `2d/`, `3d/`, `proof/`, scripts)* | Fresh-session `Point >= 4` blind judge (`Author != Judge`): `art-qa-measure.mjs` + `W6a`/`W6b` dual-track `>= 95%` (`H1`/`H2`), unoccluded/crop vetoes, `4-Layer Fault Trace` |
| [`architect`](architect/SKILL.md) | `2.1.0` | `departments/06_architecture_tech/**`, shared schemas, `PROJECT.md`, scoped `.agent/` & Project/Lab guides | Engine roots, `budgets:`/`lexical_guard:`/receipt schemas, versioned saves, 60 FPS, Scene Lock, 8-part `references/<topic>.md` guides, Council seat |
| [`engineer`](engineer/SKILL.md) | `2.1.0` | `<code_root>/**`, `data/**`, `prototypes/**`, `tests/**`, `tools/**` | Data-driven code, 3-layer bug triage, TDD, `log-digest.mjs` & CLI debug hooks |
| [`qa`](qa/SKILL.md) | `2.2.0` | GitHub Issue/PR comments *(strictly read-only on local repo; Code/GDD only)* | `Devil's Advocate` (`Point >= 3`), `3-Pass` code/gameplay review, `test-evidence-review`, `NOT_ASSESSED` guard |
