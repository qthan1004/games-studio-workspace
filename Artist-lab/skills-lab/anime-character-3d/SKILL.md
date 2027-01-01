---
name: anime-character-3d
version: "0.3.0"
released: "2027-01-01"
description: >
  Reusable Artist-lab R&D skill for stylized anime 3D heads, faces, eyes, hair, and NPR
  shading combining selective Sections.json lookup (toyxyz 22ed72c), 8-part reference guides
  (Face_Lab replay, anime eye construction), headless Blender 5.3 QA, Dynamic Specialist
  Review Council (plan-council.mjs), and Author != Judge dual-track >= 95% step-gate.mjs
  G0..G4 gates (ROLE: art-qa W6a/W6b). Not for shipping third-party meshes into games,
  body/weapon-only rigs, or C# code.
---

# Anime Character 3D Lab (`W5`: Reference-Fit, Eyes, Hair & NPR)

Build studio-owned stylized anime heads, faces, eyes, hair layers, and NPR lookdev inside `Artist-lab/` under **Lock Step-Gates & Council Evidence, Free Solutions**: follow [task-workflow-research](../../../.agent/workflows/task-workflow-research.md) (`PLAN -> COUNCIL_REVIEW -> plan-council.mjs approve -> EXECUTE` between every sequential part) while freely choosing or switching modeling methods across retries.

## 1. Specialist Reference Index (`references/` & `GUIDE_REF:`)

Cite the narrowest matching guide in `GUIDE_REF:` before entering `PLAN` or `EXECUTE` (zero bulk-loading):

| Topic / Part | Guide Path (`references/`) | Tier | Scope & Key Contracts |
|---|---|---|---|
| Face fitting & Lab gates (`L0–L4`) | [`references/face-lab-and-blender-gates.md`](references/face-lab-and-blender-gates.md) | `VERIFIED` | `Face_Lab` byte-identical replay, `0°/90°` registration + withheld `3/4`, headless Blender `5.3` QA (`bench_01..05`), `G0–G4` commands |
| Stylized anime eye construction | [`references/anime-eye-construction.md`](references/anime-eye-construction.md) | `RESEARCHED` | Unoccluded sclera + 360° concave iris/pupil (`occluded_in_assembly`), decoupled catchlight/lid shadow, 3D lashes/lids/brow, rig/gaze/blink deformation, occlusion vs shadow metrics |

## 2. Selective External Lookup (`toyxyz` Pin `22ed72c`)

Resolve targeted line ranges via [`Sections.json`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Sections.json) before reading [`Guide.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Guide.md) or [`Face_Lab/Engine/AGENTS.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Face_Lab/Engine/AGENTS.md):

| Task Slice | `Sections.json` Topic / Keys | Checkable Decision / Evidence |
|---|---|---|
| Intake & scale | `common` (`REF-1..4`, `MESH-1`) | View frame alignment, `source_crop_box` aspect lock, observed vs estimated separation, RGBA part check |
| Bare face & eyes | `face`, `edge_flow` (`HEAD-0..2`, `EYE-0`, `KEY-0..1`) | 6-segment eye/lip curves, unoccluded 3-part eyes, sealed mouth bag, jaw corner at 35°–45° |
| Hair & roots | `hair`, `hair_contact` (`HAIR-0..4`) | Thick-mesh vs hair-cards lock, ear-root notch contact, zero scalp/nape gaps |
| Anime shading & QA | `shading`, `QA-6` (`SHD-0`, `HAIR-4`, `QA-6`) | Smooth transferred normals, Face SDF, brow-through-bangs, blink & 360° light sweep |

If any local reference file is missing or modified from pin `22ed72c`, report the exact gap as `NOT_ASSESSED` instead of guessing from memory.

## 3. Free Solution Choice vs Locked Lab Gates (`Council -> L0..L4`)

Choose or switch freely between `Face_Lab` diagnostic fitting, Blender `Poly-by-Poly` 4-loop cages, `Curves/Ribbons`, `Sculpt + Retopo`, `Geometry Nodes`, or `MPFB2` bases (`<= 3` loops; 2nd failure locks `BLOCKED_NEEDS_RESEARCH` requiring `research` + guide update + `step-gate.mjs unlock-research` + `plan-council.mjs approve`). Log trials in `proof/method_ledger.json` and pass [`step-gate.mjs`](../../../.agent/tools/step-gate.mjs):

1. **`L0` Example Replay:** Run `Face_Lab/Engine/agent.cjs GuidedExample.json` into an isolated temp/untracked folder, replay untouched `Edit.json`, and prove SHA-256 byte equality across `Fit.json`, `Fit.obj`, and `Fit.glb` ([`Face_Lab/Guided/README.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Face_Lab/Guided/README.md)).
2. **`L1` Reference Registration (`G0`):** Align `0°` and `90°` views with locked crop aspect (`source_ref_png` + `source_crop_box`, `SOURCE_CROP_ASPECT_DRIFT <= 2%`), withhold `3/4` for independent first-pass validation, separate `observations`/`edit`/`solved-fit`, and pass `step-gate.mjs check --workflow character-fit --gate G0`.
3. **`L2` Bare-Face & Unoccluded Eye/Feature Parts (`G1`, `Author != Judge`):** Run inter-part `PLAN -> COUNCIL_REVIEW -> plan-council.mjs approve` (`--prev-part-sha256` after each passing part). Author complete unoccluded geometry (`occluded_in_assembly: true` + `occluder_mask_png` for lid-masked parts) before hair; run headless Blender `5.3` `audit_game_mesh.py --budget-mode report` + `compare_lookdev.py` and submit `proof/<piece>_g1_submission.json` (`visual_sheets >= 960` px, `>= 3` `384x384` `macro_crops`, `flat_id_alpha` RGBA zero `BackKey` wash, `wireframe_sheet`, `matcap_orientation_sheet`, `topology_dump`) to fresh `Point >= 4` `ROLE: art-qa` ([W6a](../../../.agent/workflows/art-qa-visual-match.md) + [W6b](../../../.agent/workflows/art-qa-3d-specialist.md)) -> `producer` `step-gate.mjs --gate G1` (`min(A, B) >= 95.0%`).
4. **`L3` Hair Layers & NPR Shading (`G2`, `Author != Judge`):** Lock `thick_mesh` or `hair_cards`, iterate `1` hair layer at a time (`L1..L4`), pass `Flat-ID` scalp/ear-root checks, `Face_Proxy_Mask`/`Hair_Proxy_Dome` normals, `2-Step Cel-Shade`, `Face SDF`, `Inverted-Hull` (`Is Shadow Ray -> Transparent`), and submit `proof/<piece>_g2_submission.json` (+ `uv_checker_sheet`, `color_swatches`) to fresh `ROLE: art-qa` + `producer` `step-gate.mjs --gate G2`.
5. **`L4` Fresh Reopen, Blind A/B, Persistent `Human Audit Pack` & QC Prune (`G3 -> G4`):** Reopen exported `.glb` fresh in headless Blender (verifying blink/gaze morphs or rig playback), run `compare_lookdev.py nonregress` and `blindpairs`, pass fresh `ROLE: art-qa` + `step-gate.mjs --gate G3`, and on Director approval `producer` runs `step-gate.mjs prune-qc --asset-dir <dir> --approved` (`G4`), keeping `proof/` + `proof/method_ledger.json` permanently (`False-Pass Ratchet`).

## 4. Cross-Skill Routing & R&D License Firewall

- **Canonical contracts:** Pair with [task-workflow-research](../../../.agent/workflows/task-workflow-research.md), [multi-view-character](../../../.agent/workflows/multi-view-character.md), [stylized-hair-and-npr-shading](../../../.agent/workflows/stylized-hair-and-npr-shading.md), [art-qa](../../../.agent/skills/roles/art-qa/SKILL.md) ([W6a](../../../.agent/workflows/art-qa-visual-match.md) + [W6b](../../../.agent/workflows/art-qa-3d-specialist.md)), and [blender-3d-modeler](../darking-saga/blender-3d-modeler/SKILL.md).
- **Zero Third-Party Bytes & `mazat` Ban:** Per [`LICENSING.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/LICENSING.md) and [`bench_04_external_rnd_refs/README.md`](../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/README.md), external assets are **R&D references only** (`0` third-party mesh/preset bytes in deliverables). `maravillalabs/mazat` is permanently banned studio-wide.

## Gotchas

- **Baking front cutouts into isolated parts or stretching reference crops.** Always build complete unoccluded sclera/iris parts (`occluded_in_assembly: true`, `>= 1.15x`) and preserve uniform crop scale (`SOURCE_CROP_ASPECT_DRIFT <= 2%`).
- **Using `Wrap/fit.cjs` on head-only tasks, forcing `profileMode: "exact"`, or treating a mask back-shell as a skull.** Keep head tasks scoped to the head, default to `profileMode: "features"`, and lock bare-face `G1` before adding hair.
- **Self-grading, writing `qc_evidence/` as `art-audio`, or masking broken topology with `Custom Split Normals`.** `Author != Judge` hard-blocks author writes to `qc_evidence/` and `G1–G3`/`prune-qc`; submit `proof/*_submission.json` to fresh `ROLE: art-qa`.
- **Polluting `Face_Lab/Engine/` or leaving `qc_evidence/` behind after approval.** Run `agent.cjs` into isolated temp directories, delete temp runs, and let `producer` run `step-gate.mjs prune-qc --approved` (keeping `proof/`).
