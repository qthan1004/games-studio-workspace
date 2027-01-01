---
name: anime-character-3d
version: "0.2.0"
released: "2027-01-01"
description: >
  Reusable Artist-lab R&D skill for stylized anime 3D heads, faces, hair, and NPR shading
  combining selective Sections.json lookup (toyxyz 22ed72c), Face_Lab byte-identical replay,
  headless Blender 5.3 QA (bench_01..05), and Author != Judge dual-track >= 95% step-gate.mjs
  G0..G4 gates (ROLE: art-qa W6a/W6b) under free solution choice. Not for shipping third-party
  meshes into games, body/weapon-only rigs, or C# code.
---

# Anime Character 3D Lab (`W5`: Reference-Fit, Hair & NPR)

Build studio-owned stylized anime heads, faces, hair layers, and NPR lookdev inside `Artist-lab/` under **Lock Gates & Evidence, Free Solutions**: `step-gate.mjs` and visual QC lock measurable outcomes, while technical authoring methods remain freely selectable and swappable across retries.

## 1. Selective Reference Lookup (`toyxyz` Pin `22ed72c`)

Never bulk-load the full guide. Resolve targeted line ranges via [`Sections.json`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Sections.json) before reading [`Guide.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Guide.md) or [`Face_Lab/Engine/AGENTS.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Face_Lab/Engine/AGENTS.md):

| Task Slice | `Sections.json` Topic / Keys | Checkable Decision / Evidence |
|---|---|---|
| Intake & scale | `common` (`REF-1..4`, `MESH-1`) | View frame alignment, observed vs estimated separation, RGBA part check |
| Bare face & eyes | `face`, `edge_flow` (`HEAD-0..2`, `EYE-0`, `KEY-0..1`) | 6-segment eye/lip curves, 3-part eyes, sealed mouth bag, jaw corner at 35°-45° |
| Hair & roots | `hair`, `hair_contact` (`HAIR-0..4`) | Thick-mesh vs hair-cards lock, ear-root notch contact, zero scalp/nape gaps |
| Anime shading & QA | `shading`, `QA-6` (`SHD-0`, `HAIR-4`, `QA-6`) | Smooth transferred normals, Face SDF, brow-through-bangs, blink & 360° light sweep |

If any local reference file is missing or modified from pin `22ed72c`, report the exact gap as `NOT_ASSESSED` instead of guessing from memory.

## 2. Free Solution Choice vs Locked Lab Gates (`L0 -> L4`)

You are free to build or switch between `Face_Lab` diagnostic fitting, Blender `Poly-by-Poly` 4-loop cages, `Curves/Ribbons`, `Sculpt + Retopo`, `Geometry Nodes`, or `MPFB2` bases on any retry (`<= 3` loops before `Andon`). Every stage must pass the objective runbook in [`references/face-lab-and-blender-gates.md`](references/face-lab-and-blender-gates.md) and [`step-gate.mjs`](../../../.agent/tools/step-gate.mjs):

1. **`L0` Example Replay (Before New Character Fits):** Run `Face_Lab/Engine/agent.cjs GuidedExample.json` into an isolated temp/untracked folder, replay its untouched `Edit.json` into a second folder, and prove exact SHA-256 byte equality across `Fit.json`, `Fit.obj`, and `Fit.glb` (see [`Face_Lab/Guided/README.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Face_Lab/Guided/README.md)).
2. **`L1` Reference Registration (`G0`):** Align front (`0°`) and side (`90°`) views, hold back the `3/4` view for independent first-pass validation, keep `observations` / `edit` / `solved-fit` separate, and pass `step-gate.mjs check --workflow character-fit --gate G0`.
3. **`L2` Bare-Face Mesh (`G1`, `Author != Judge`):** Author studio-owned geometry (`coarse -> verify -> 1x subdivide -> refit`) before touching hair. Run headless Blender `5.3` `audit_game_mesh.py --budget-mode report` (`phase: master`, zero poly caps) + `compare_lookdev.py` overlays and submit `proof/<piece>_g1_submission.json` (`visual_sheets >= 960` px, `>= 3` `384x384` `macro_crops`, `flat_id_alpha` RGBA `alpha=0 >= 0.05` & zero `BackKey` wash, `wireframe_sheet`, `matcap_orientation_sheet`, `topology_dump`). Fresh `Point >= 4` `ROLE: art-qa` runs `art-qa-measure.mjs` ([W6a](../../../.agent/workflows/art-qa-visual-match.md) + [W6b](../../../.agent/workflows/art-qa-3d-specialist.md)) writing `qc_evidence/<stem>.qa.json` + `5–12` Vietnamese lines in `.md` before `producer` verifies `step-gate.mjs --gate G1` (`min(Track A, Track B) >= 95.0%`).
4. **`L3` Hair Layers & NPR Shading (`G2`, `Author != Judge`):** Lock `thick_mesh` or `hair_cards`, iterate `1` hair layer at a time (`L1..L4`), pass `Flat-ID` scalp/ear-root checks, `Face_Proxy_Mask` / `Hair_Proxy_Dome` normals (never masking broken base topology), `2-Step Cel-Shade`, `Face SDF`, `Inverted-Hull` (`Is Shadow Ray -> Transparent`), and submit `proof/<piece>_g2_submission.json` adding `uv_checker_sheet >= 960` px + `color_swatches` for fresh `ROLE: art-qa` + `producer` `step-gate.mjs --gate G2`.
5. **`L4` Fresh Reopen, Blind A/B, Persistent `Human Audit Pack` & QC Prune (`G3 -> G4`):** Reopen exported `.glb` fresh in headless Blender, run `compare_lookdev.py nonregress` and `blindpairs`, submit `proof/<piece>_g3_submission.json` for fresh `ROLE: art-qa` + `producer` `step-gate.mjs --gate G3`, and after Director approval `producer` runs `step-gate.mjs prune-qc --asset-dir <dir> --approved` (`G4`), removing `qc_evidence/` while keeping `proof/` permanently for `H1`/`H2` random audits (`False-Pass Ratchet`).

## 3. Cross-Skill Routing & R&D License Firewall

- **Canonical contracts:** Pair with [multi-view-character](../../../.agent/workflows/multi-view-character.md), [stylized-hair-and-npr-shading](../../../.agent/workflows/stylized-hair-and-npr-shading.md), [art-qa](../../../.agent/skills/roles/art-qa/SKILL.md) ([W6a](../../../.agent/workflows/art-qa-visual-match.md) + [W6b](../../../.agent/workflows/art-qa-3d-specialist.md)), and [blender-3d-modeler](../darking-saga/blender-3d-modeler/SKILL.md) for general modular assembly and engine export.
- **Zero Third-Party Bytes in Deliverables:** Per [`LICENSING.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/LICENSING.md) (`MIT` code, `CC BY 4.0` guide/presets/meshes) and [`bench_04_external_rnd_refs/README.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/README.md), external presets/meshes are **R&D method & diagnostic references only** — ship **`0` third-party mesh/preset bytes** into game or final deliverables.
- **Permanent Ban (`mazat`):** `maravillalabs/mazat` is permanently banned studio-wide (renamed `.vroidcustomitem` -> `.mazatitem` preserving content hashes). Never clone, inspect, or derive from it.

## Gotchas

- **Using `Wrap/fit.cjs` on head-only lab tasks or forcing `profileMode: "exact"` unasked.** `Wrap/fit.cjs` outputs a full body and `"exact"` overfits generated profiles; default to `profileMode: "features"` and keep head work scoped to the head.
- **Treating a mask back-shell as an occipital skull silhouette or skipping bare-face `G1` before adding hair.** Hair hides jaw/cheek errors; always lock bare-face geometry at `0°/90°` and withheld `3/4` first.
- **Self-grading, writing `qc_evidence/` as `art-audio`, or masking wrinkled topology with `Custom Split Normals`.** `Author != Judge` hard-blocks author writes to `qc_evidence/` and `G1–G3`/`prune-qc`; submit `proof/*_submission.json` to fresh `ROLE: art-qa` instead.
- **Writing `Face_Lab` temp outputs inside `Face_Lab/Engine/` or leaving `qc_evidence/` behind after approval.** Always run `agent.cjs` into an isolated temp/untracked directory, delete temp runs, and let `producer` prune `qc_evidence/` via `step-gate.mjs prune-qc --approved` (keeping `proof/`).
