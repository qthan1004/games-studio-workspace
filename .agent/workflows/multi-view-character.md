---
name: multi-view-character
version: "2.3.0"
released: "2027-01-01"
description: Provider-neutral Master -> Optimize G0-G4 tactical workflow for humanoid and quadruped character production covering multi-angle turnaround plates, Direct Poly-by-Poly & Reference-Fit construction, rigid pose ratios, Plain-Shell garments, reversible skin masks with 312-ray sweeps, Author != Judge ROLE: art-qa dual-track >= 95% gates (W6a/W6b), and Optimize runtime binding.
---

# Workflow W3: Multi-View & Reference-Fit Character Pipeline (`Master -> Optimize`, `G0 -> G4`)

Used by [character-gen](../skills/general/character-gen/SKILL.md) and [art-audio](../skills/roles/art-audio/SKILL.md) for custom characters, creatures, directional sprites, and 3D character packs across any engine, and graded independently by [art-qa](../skills/roles/art-qa/SKILL.md) ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)). Pair with [W1](art-material-intake-and-split.md) for sub-material intake and [W4](stylized-hair-and-npr-shading.md) for hair volumes and NPR shading.

## 1. Directory Layout per Character

Store masters, reference plates, fitting records, and temporary `qc_evidence/` in `assets_source/characters/<char-id>/`; export only runtime assets and `asset-manifest.json` to `<asset_root>/characters/<char-id>/`:

```text
assets_source/characters/<char-id>/
├── 00_face_front_anchor.png          # Step 1A: Canonical 0-deg front head/face
├── face_angles/                      # Step 1B: 10-20 directional head/face views
│   ├── face_yaw_000_pitch_00.png ... face_yaw_330_pitch_00.png
│   └── face_iso_pitch_plus25_*.png   # Elevated/low pitch angles matching game camera
├── 01_body_front_anchor.png          # Step 2A: Canonical 0-deg full-body (locked to face)
├── body_angles/                      # Step 2B: 10-20 directional full-body views
├── reference_fit/                    # Clean-room Reference-Fit determinism records
│   ├── observations.json             # Measured landmarks & camera/reference notes
│   ├── edit.json                     # Explicit artist/parameter adjustments
│   └── solved_fit.json               # Deterministic solved cage/fit output
└── qc_evidence/                      # Temporary G1-G3 ROLE: art-qa .qa.json + 5-12 line Vietnamese .md pairs (pruned at G4; proof/ persists)
```

## 2. Source, Anatomy & Non-Humanoid / Quadruped Branch

Use face and full-body packs strictly as identity and proportion references. Build hair masses, garments, armor shells, harnesses, and gear as independent modular parts via [W2](modular-asset-assembly.md) and [W4](stylized-hair-and-npr-shading.md). Preserve continuous skin anatomy, deformation loops, face loops, and UV continuity (early structure per [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md)).

- **Non-Humanoid & Quadruped Branch:** Never force humanoid proportions, biped face loops, or humanoid bone maps onto quadrupeds or winged beasts. Register species-specific skull, shoulder, hip, limb, and ground landmarks; lay out continuous spine, neck, tail, jaw, and haunch deformation loops; validate species gait cycles and paw/hoof/claw ground contact; fit collars, harnesses, saddles, and armor plates as independent parts with fur/skin clearance.

## 3. Provider-Neutral Multi-Angle Reference Pack (`phase: master`)

Provider names (e.g., `image-generator`, local diffusion, or licensed API generators) are **replaceable examples only**. Use a token-bound keyable studio backdrop and style anchors from `STYLE_ANCHOR.md` / `art-bible.md`:

1. **Step 1A — Front Face / Head Anchor (`00_face_front_anchor.png`):** Lock `1` straight-on (`0°` yaw, `0°` pitch) anchor defining line weight, shading ramp, facial landmarks, and hair/ear silhouette.
2. **Step 1B — `10–20` Multi-Angle Head Pack (`face_angles/`):** Conditioned on `00_face_front_anchor.png`, generate `10–20` views spanning `0°..330°` yaw plus gameplay pitch; verify asymmetric locks, scars, eyewear, and neck junctions.
3. **Step 2A — Front Full-Body Anchor (`01_body_front_anchor.png`):** Conditioned on the locked head anchor, generate `1` straight-on (`0°`) A-pose/standing body locking project proportions, silhouette, attire, and footwear.
4. **Step 2B — `10–20` Multi-Angle Full-Body Pack (`body_angles/`):** Conditioned on `01_body_front_anchor.png` + `face_angles/`, generate `10–20` views covering `360°` yaw plus gameplay pitch.

## 4. Tactical Toolbox (Free Solutions) vs Hard `step-gate.mjs` Goals (`G0 -> G4`)

Workers (`ROLE: art-audio`) freely choose or switch modeling approaches (`Direct Poly-by-Poly`, `Reference-Fit` cage, `SubD`, `Sculpt + Retopo`, or authorized parametric bases), submitting `proof/<piece>_<gateLower>_submission.json` + diagnostic `Human Audit Pack` sheets (`visual_sheets >= 960` px, `>= 3` `384x384` `macro_crops`, `flat_id_alpha` RGBA `alpha=0 >= 0.05` & zero `BackKey` wash on `G1`/`G3`, `wireframe_sheet`, `matcap_orientation_sheet`, `uv_checker_sheet` on `G2`/`G3`, `topology_dump` on `subd_quad`) while banned from `qc_evidence/` & `G1–G3`/`prune-qc`. Fresh `Point >= 4` `ROLE: art-qa` grades every `G1–G3` submission via `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) before `producer` verifies `step-gate.mjs`.

### G0 · Sub-Material Intake & Single-Piece Lock
- Run [W1](art-material-intake-and-split.md) intake on reference plates / separated RGBA sub-materials, then lock `1` active piece:
  `node .agent/tools/step-gate.mjs check --workflow character-fit --gate G0 --asset-dir <dir> --piece <piece_id> --json`
- If `BLOCKED_NEEDS_SPLITTING`, STOP and propose splitting before modeling.

### G1 · View Registration, Stylized Face/Body Topology & Rigid Pose Lock
- **4 Horizontal Registration Lines & Holdout `3/4` View:** Align `0°` front and `90°` side orthographic plates on **4 horizontal lines** — (1) crown, (2) brow/upper-eye line, (3) nose tip, (4) chin — before placing geometry. **Hold out an independent `3/4` oblique view** (`~35°–45°`) purely for silhouette/cheek verification so overfitting `0°/90°` cannot pass a broken `3/4` cheek.
- **Tactical Toolbox — Stylized Face (`Direct Poly-by-Poly` or Equivalent):**
  1. **4 Essential Face Loops:** (a) **`Concentric Eye Ring`** (`6`-segment upper/lower eyelid curves, outer eye corner recessed `+Y` along skull cylinder, `1–2 mm` eyelid thickness rim), (b) **`Oval Mouth Loop`** (`6`-segment lip curves tapering cleanly into cheek), (c) **`Nasolabial / Cheek Guard Loop`** isolating mouth motion from eyelids, and (d) **`Jaw-to-Temple Silhouette Loop`** forming a clean kite-shield cheek plane turning cleanly under the ear at `35°–45°`.
  2. **Narrow Nasal Bridge & Gentle Philtrum:** Run a clean, narrow central nasal bridge with a **gentle, shallow philtrum and chin hollow** so stepped cel shading never casts harsh mustache-like shadows beneath the nose.
  3. **Sealed `mouth bag` + Teeth/Tongue:** Extrude the inner lip ring inward into a **closed `mouth bag`** housing separate upper/lower dental arches and a simplified tongue so open-mouth poses never show through the neck/skull.
  4. **Intentional Pole Placement:** Keep inner eyelids, mouth corners, and lower cheek `100%` quads; park all `3-pole`/`5-pole` vertices and `3-to-1`/`2-to-1` loop reductions in quiet regions (upper cheekbone crest, forehead hairline, temples, under-chin).
  5. **`1x` Catmull-Clark & 3-Layer Eye Stack:** Fit the low cage first, subdivide the connected head + body **`1x` with Catmull-Clark** and refit (retaining the low cage for Optimize retopo). Build eyes as **3 separate components**: flattened **`Sclera`**, recessed **`Concave Iris`** disc for depth/gaze keys, and floating **`3D Lash` / eyebrow strips**.
- **Tactical Toolbox — Body, Bust & Rigid Extremities:**
  - Fit the **rib cage and bust independently** (keeping bust volume outside the underarm deformation zone) and check sections above, at, and below apex.
  - When lowering arms or posing limbs, distribute twist along the forearm/lower leg and carry each protected **hand, foot, and digit** as a rigid frame beyond the wrist/ankle transition so **min/max posed-to-fitted edge-length ratio `== 1.0`** within numerical precision.
- **Clean-Room Reference-Fit Determinism:** Keep `observations.json`, `edit.json`, and `solved_fit.json` strictly separate; prove **byte-identical replay** (`--replay-a` / `--replay-b` SHA-256 match) regenerating `solved_fit.json` before manual sculpting.
- **Hard Goal (`art-qa` + `producer` `step-gate.mjs` G1):** Author submits `proof/<piece>_g1_submission.json` + diagnostic sheets (`0°/90°` + holdout `3/4`, `flat_id_alpha`, `wireframe_sheet`, `matcap_orientation_sheet`, `topology_dump`). Fresh `ROLE: art-qa` writes `qc_evidence/<stem>.{qa.json,md}` (`5–12` Vietnamese lines). `producer` runs `step-gate.mjs` verifying `0` non-manifold edges (`0` over-shared if intentional open-sheet), `0` degenerate tris or inverted quad corners (`n·(p×q) > 0`), byte-identical replay (when fitting is used), rigid hand/foot ratio `== 1.0`, `min(Track A, Track B) >= 95.0%`, `0` Hard Vetoes, and `4-Layer Fault Trace` (`<= 3` loops before `🚨 Andon`).

### G2 · Plain-Shell Garments, Reversible Skin Mask & `312`-Ray Sweep
- **`Plain-Shell` Garment Structure:** Fit plain garment shells over the complete intact body first (trims, belts, and outlines hidden). Turn fitted hems and cuffs inward with a **rolled `facing`** extending behind the contact line. Verify trousers form **two independent leg tubes joined by a continuous crotch panel** (reject a single skirt tube with a painted center seam). Inspect grazing and underside angles for `0` exposed single-sided cut edges.
- **User Permission & Reversible Skin Mask:** Ask the Director explicitly before hiding covered skin; never delete base body polygons. Link a **reversible per-outfit mask** so removing or swapping garments restores intact skin cleanly.
- **`312`-Ray Spherical Visibility Sweep:** On the evaluated + skinned mesh across rest and extreme poses (outlines/hair/props hidden), sample every newly exposed mask boundary vertex plus `5` interior points per edge (`0.06, 0.25, 0.50, 0.75, 0.94`) across **`312` directions** (`24` azimuths at `15°` steps × `13` elevations from `-75°..+75°` plus `-88°/+88°`). Require **`0` exposed cut edges, holes, or unintended skin leaks**, plus a separate triangle-intersection clearance pass.
- **Surface, UVs & Face Normal Proxy:** Ensure clean `TEXCOORD_0` UVs (keeping both `UV-offset` and `blendshape` paths open) and pair stylized faces with `Face_Proxy_Mask` / `Head-Bone Face SDF` per [W4](stylized-hair-and-npr-shading.md).
- **Hard Goal (`art-qa` + `producer` `step-gate.mjs` G2):** Author submits `proof/<piece>_g2_submission.json` adding `uv_checker_sheet >= 960` px + `color_swatches` + Plain-Shell underside & `312`-ray sweep proofs. Fresh `ROLE: art-qa` + `producer` `step-gate.mjs` verify `TEXCOORD_0` + `materials >= 1`, `UV` overlap/collapse scan clean, `min(Track A, Track B) >= 95.0%`, `0` Hard Vetoes, and valid `qc_evidence/`.

### G3 · Optimize Rig, Twist Weights, Expression Runtime & Fresh Reopen
Derive runtime deliverables **only** from an accepted `master_ref`, gated by measured project `registry.yaml` caps:
- **2D / 2.5D Directional Sprites:** Generate pose frames conditioned on matching `body_angles/` views, strip backdrop to clean RGBA, normalize foot pivot `(0.5, 1.0)`, and bind yaw-sector switching (`sector = (((Math.round(((charYaw - camYaw) / TWO_PI) * N) % N) + N) % N)`).
- **3D Runtime Rig & Twist Bones:** Retopo from the verified low cage/Master, bake `Normal/AO/Curvature`, pack LODs/atlases, apply approved reversible hidden-skin masks, normalize weights (`<= 4` bone influences per vertex), and bind **`UpperArm`/`ForeArm`/`Thigh` twist bones** to prevent candy-wrapper joint collapse.
- **`UV-offset` vs `blendshape whitelist`:** Choose facial runtime tech by engine measurement in `registry.yaml` (dense multi-unit tactical scenes favor `UV-offset` + 2D portraits; hero close-ups measure a small `blendshape whitelist`).
- **Fresh GLB Reopen & Real-Clip `foot-drift`:** Reopen exported `.glb` fresh (`--reopen-report` verifying `ok: true`, material colors, `tris > 0`, custom properties, weights, sockets). Measure world-space **`foot-drift`** on a real locomotion clip **plus a deliberately slipped negative test** to prove the drift detector catches real slips.
- **Hard Goal (`art-qa` + `producer` `step-gate.mjs` G3):** Author submits `proof/<piece>_g3_submission.json` + reopen/blind/nonregress reports; fresh `ROLE: art-qa` grades via `W6a`/`W6b` into `qc_evidence/<stem>.{qa.json,md}`; `producer` runs `step-gate.mjs check --workflow character-fit --gate G3 --asset-dir <dir> --reopen-report <reopen.json> --blind-report <blind.json> --nonregress-report <nonregress.json> --qc-pair qc_evidence/<stem>.md --json` (with `--graph` + `--runtime` when assembled), enforcing `min(Track A, Track B) >= 95.0%`.

### G4 · Director Approval, QC Prune & Persistent `Human Audit Pack`
`producer` runs `node .agent/tools/step-gate.mjs prune-qc --asset-dir <dir> --approved --json` immediately after Director approval so `0` temporary `qc_evidence/` files remain while `proof/` persists as the `Human Audit Pack` for random `H1`/`H2` spot-checks (`False-Pass Ratchet` on any escaped defect).

## 5. Optional External Parametric Base Checklist (Vendor-Neutral)

When evaluating any authorized external parametric base mesh or generator:
1. Verify project sourcing rules and record **code** and **data** licenses separately, plus version pins, release hashes, repeat-export determinism, and provenance. Keep restricted data local during evaluation.
2. Validate the **entire parameter vector** together after any edit (coupled constraints can invalidate neighboring dimensions); document dependencies before regenerating.
3. Hash ordered topology, UV, joint-index, and weight buffers per preset/LOD separately from physical dimensions; verify correspondence before reusing surface bindings across presets.
4. Inspect the exported asset in the **target engine importer** (not only a browser preview): check primitives, joints, weight normalization and influence caps, constraints, morphs, garments, extreme joint poses, and simultaneous expressions.
