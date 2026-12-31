# Osterra Chronicles: Darking Saga — Experimental Specialist Skills Sandbox (`v0.8.1`)

**Status:** `v0.8.1` — **Stage-1 2D Concept Generation (`srpg-concept-previs`) is Validated & Ready.** Stage-2 3D modeling (`blender-3d-modeler` `v0.9.0`, Master -> Optimize, Tripo cloud removed) is **`ON HOLD`** as of `2026-12-03` by Director decision (all temporary 3D test `.blend`/`.glb`/render artifacts cleared; isolated inside `Artist-lab/skills-lab/darking-saga/`).

## Routing Rule for `producer` & Role Subagents

- These experimental skills are **isolated from `.agent/skills/`** and are **never auto-loaded** into standard workspace sessions.
- Project-specific SRPG contract rules (weapon/slot invariants, timeline counters, and `STYLE_ANCHOR.md` lexical rules) live inside the game repo at `Projects/Osterra Chronicles/Darking Saga/.agent/skills/darking-srpg-contracts`.
- Reference a skill's explicit path inside a subagent's `SKILLS TO READ:` field **only** when executing that specific pipeline stage:

| Slot # | Experimental Skill Package | Companion Script | Target Department(s) | Scope Summary (`<= 150 lines` each) |
|---:|---|---|---|---|
| **1** | [`srpg-concept-previs`](./srpg-concept-previs/SKILL.md) | [`build-concept-brief.mjs`](./srpg-concept-previs/scripts/build-concept-brief.mjs) | `designer`, `art-audio`, `level` | **Stage 1 Pre-Vis & Compiler (`v0.6.0` — READY):** `5-Axis Taxonomy` + isolated multi-view part sheets (`Head+Hair`, `Coat`, `Cape`, `3A`, `3B`), full-body for proportion/assembly only, `Grip Pivot 0,0,0`. |
| **2** | [`blender-3d-modeler`](./blender-3d-modeler/SKILL.md) | [`qa_unity_export.py`](./blender-3d-modeler/scripts/qa_unity_export.py) / [`run-hy3d2mv.py`](./blender-3d-modeler/scripts/run-hy3d2mv.py) | `art-audio` *(3D Tech-Art)* | **Stage 2 Blender Modeler (`v0.9.0` — ON HOLD, Master -> Optimize):** Paused `2026-12-03` after historical Tripo `v3.1 HD` (cloud since REMOVED) + LEGO multi-part assembly calibration; keep execution paused until Director reopens 3D production. |
| **3** | [`srpg-world-grid`](./archive/srpg-world-grid/SKILL.md) | [`validate-chapter-map.mjs`](./archive/srpg-world-grid/scripts/validate-chapter-map.mjs) | `level`, `narrative`, `engineer` | **(ARCHIVED, pre-v3.2 — do not revive)** **Dynamic World & Grid:** `Diamond Convergent WorldState` -> `EncounterComposer` (`SanityClamp <= 48`, `Escrow`) -> `DeploymentResolver` (`2–3 Tile Chokes`, `Turn-End Spawn`, `CLP <= 10`). |
| **4** | [`srpg-ap-utility-ai`](./archive/srpg-ap-utility-ai/SKILL.md) | [`sim-combat-check.mjs`](./archive/srpg-ap-utility-ai/scripts/sim-combat-check.mjs) | `balance`, `designer`, `engineer` | **(ARCHIVED, pre-v3.2 — do not revive)** **Combat Math & Utility AI:** `Hot 14-Byte BiasedAP [-50..+205]`, `2-RN Hit / 1-RN Crit`, `FrameCon/EffCon`, `1 Retaliation Token`, `4-Layer Symmetric Utility AI` + `>35% UI Tag` + `[STORY_SPARE_FLOOR: 1 HP]`. |
| **5** | [`unity-urp-srpg`](./unity-urp-srpg/SKILL.md) | — | `engineer`, `architect`, `art-audio` | **Unity 6 URP Integration:** `Covenant.Core.asmdef` (`Pure C#`) vs `Covenant.UnityView`, `glTFast / Spine 2.5D` + `SRP Batcher 48 Units @ 60 FPS`, `0-GC` Interactive Timeline & `Hard Shot-Clock`. |
