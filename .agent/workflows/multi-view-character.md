---
name: multi-view-character
version: "1.2.0"
released: "2026-12-31"
description: Provider-neutral workflow for Master -> Optimize character and creature creation covering multi-angle reference packs, iterative Reference-Fit construction (observations/edit/solved-fit replay), quadruped boundaries, and Optimize runtime binding.
---

# Workflow: Multi-Angle & Reference-Fit Character Pipeline (`Master -> Optimize`)

Used by [character-gen](../skills/general/character-gen/SKILL.md) and [art-audio](../skills/roles/art-audio/SKILL.md) for consistent custom characters, creatures, directional sprites, and 3D reference/fit packs across any engine.

## Directory Layout per Character

Store masters and reference packs in `assets_source/characters/<char-id>/` and runtime exports plus `asset-manifest.json` in `<asset_root>/characters/<char-id>/`:

```text
assets_source/characters/<char-id>/
├── 00_face_front_anchor.png          # Step 1A: Canonical 0-deg front head/face
├── face_angles/                      # Step 1B: 10-20 directional head/face views
│   ├── face_yaw_000_pitch_00.png ... face_yaw_330_pitch_00.png
│   └── face_iso_pitch_plus25_*.png   # Elevated/low pitch angles matching game camera
├── 01_body_front_anchor.png          # Step 2A: Canonical 0-deg full-body (locked to face)
├── body_angles/                      # Step 2B: 10-20 directional full-body views
└── reference_fit/                    # Optional Reference-Fit track (Master phase)
    ├── observations.json             # Measured landmarks & camera/reference notes
    ├── edit.json                     # Explicit artist/parameter adjustments
    └── solved_fit.json               # Deterministic solved cage/fit output
```

## Source, Anatomy & Non-Humanoid Boundaries

Use face and full-body packs strictly as identity and proportion references. Build hair masses, garments, armor shells, harnesses, and gear as independent parts with their own profiles, contacts, and isolated plates via [modular-asset-assembly](modular-asset-assembly.md). Preserve continuous skin anatomy, deformation loops, face loops, and UV continuity (early structure per [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md)). For **non-humanoids and quadrupeds**, replace biped face/proportion rules with species-specific landmarks, spine/neck/tail/jaw loops, gait cycles, and paw/hoof/claw contact checks.

## Track 1 — Provider-Neutral Multi-Angle Reference Pack (`phase: master`)

Provider names (e.g., `image-generator`, local diffusion, or licensed API generators) are **replaceable examples only** — never mandate one vendor. Use a token-bound keyable studio background and style specs from `STYLE_ANCHOR.md` / `art-bible.md`.

1. **Step 1A — Front Face / Head Anchor (`00_face_front_anchor.png`):** Generate `1` straight-on (`0°` yaw, `0°` pitch) head anchor locking line weight, shading ramp, eye/facial landmarks, and hair/ear silhouette.
2. **Step 1B — `10–20` Multi-Angle Head Pack (`face_angles/`):** Conditioned on `00_face_front_anchor.png`, generate `10–20` head views (horizontal yaw steps covering `0°..330°` plus elevated/low pitch views matching the game camera). Verify asymmetric hair locks, scars, eyewear, and neck junctions stay consistent.
3. **Step 2A — Front Full-Body Anchor (`01_body_front_anchor.png`):** Conditioned on the locked head anchor, generate `1` straight-on (`0°`) standing/A-pose body locking project-defined proportions, silhouette, attire, and footwear.
4. **Step 2B — `10–20` Multi-Angle Full-Body Pack (`body_angles/`):** Conditioned on `01_body_front_anchor.png` + `face_angles/`, generate `10–20` full-body views covering `360°` yaw plus gameplay pitch.

## Track 2 — Provider-Neutral Reference-Fit Method (`phase: master`)

Use this method-only construction loop when fitting custom 3D characters from multi-angle references (ship zero third-party meshes or presets unless licensed and approved):

1. **Separate 3 Files & Byte-Identical Replay:** Keep `observations` (measured landmarks), `edit` (explicit adjustments), and `solved-fit` (computed fit output) in distinct files. Require **byte-identical replay** regenerating `solved-fit` from `observations` + `edit` before accepting any manual sculpt or edit.
2. **Low Cage Fit First:** Fit a low-resolution base cage to the locked landmarks first, establishing coarse proportions, joint placement, and clean deformation/face loop flow (`phase: master` early structure).
3. **Subdivide -> Refit:** Subdivide the verified low cage once to reach target Master contour density, then refit fine facial and anatomical features against multi-angle plates. Retain the low cage as a starting point for `phase: optimize` retopology.
4. **Layered Independent Parts:** Build hair masses, garments, armor, and props as separate parts mapped to surface coordinates with measured clearance offsets (tight vs loose volume for hems and sleeves).
5. **Multi-Angle, Hidden-Skin & Hair-Root Checks:** Inspect aligned multi-angle renders with blind A/B judge + non-regression ([modular-asset-assembly](modular-asset-assembly.md)). Run a **hidden-skin spherical ray sweep** to flag fully occluded skin regions (report only in Master; any culling is approved in Optimize) and a **hair-root attachment check** verifying hair locks seat cleanly at scalp/ear anchors without gaps.
6. **Facial expressions:** Master rigs may author blendshapes freely alongside face UV layouts that leave UV-offset open. Measure both paths in `phase: optimize` before locking runtime expression tech.

## Optional External Parametric Base Checklist (Vendor-Neutral)

When evaluating any authorized external base mesh or generator:

1. Verify project sourcing rules and record **code** and **data** licenses separately, plus version pins, release hashes, repeat-export determinism, and provenance. Keep restricted data private during evaluation.
2. Validate the **entire parameter vector** together after any edit (coupled constraints can invalidate neighboring dimensions); document dependencies before regenerating.
3. Hash ordered topology, UV, joint-index, and weight buffers per preset/LOD separately from physical dimensions; verify correspondence before reusing surface bindings across presets.
4. Inspect the exported asset in the **target engine importer** (not only a browser preview): check primitives, joints, weight normalization and influence caps, constraints, morphs, garments, extreme joint poses, and simultaneous expressions.

## Optimize Phase Runtime Binding (`phase: optimize`)

Derive runtime deliverables **only** from an accepted `master_ref`, gated by measured project `registry.yaml` caps:

- **2D / 2.5D Directional Sprites:** Generate pose frames (`idle`, `walk`, `interact`, `rest`, or project-defined actions) conditioned on matching `body_angles/` views, strip key background to clean RGBA, normalize foot pivot `(0.5, 1.0)`, and bind yaw-sector switching (`sector = (((Math.round(((charYaw - camYaw) / TWO_PI) * N) % N) + N) % N)`).
- **3D Runtime Rig:** Retopologize (starting from the low cage or Master), bake `Normal` / `AO` / `Curvature`, build LODs/atlases, apply approved hidden-skin masks (restorable on unequip), transfer/normalize weights within engine influence limits, and select UV-offset atlas vs small blendshape whitelist by measurement.
- **Reopen & Motion Verification:** Reopen exported GLBs fresh to verify material colors, reported `tris`, and semantic custom properties. Record clip name, frame range, stance samples, world-space foot drift (plus a negative slipped test), and socket parent/orientation on both Master and Optimize exports; hold approval on missing evidence.
