# Stylized Anime 3D Eye Construction Guide

> **Status / Maturity Tier:** `RESEARCHED` | **Updated:** `2027-01-01`  
> **Parent Skill:** [`anime-character-3d`](../SKILL.md) | **Runbook:** [`face-lab-and-blender-gates.md`](face-lab-and-blender-gates.md)  
> **License Rule:** R&D method guide only — ship **`0` third-party mesh/preset bytes** into deliverables.

---

## 1. Scope, Maturity Tier & Primary Sources

- **Scope:** Stylized anime 3D eye anatomy, 2D layered value/texture calibration, 3D construction patterns, lash/lid/crease/brow assembly, and downstream rigging, gaze, and blink deformation for `Artist-lab` stylized character heads.
- **Maturity Tier (`RESEARCHED`):** Distilled from authoritative production breakdowns and art references; **not yet promoted to `VERIFIED`**. No controlled Option A vs Option B mesh A/B, separated geometric-occlusion vs shadow measurement, or live GLB blink-plus-gaze playback has cleared fresh `ROLE: art-qa >= 95.0%` yet.
- **Primary Sources (`confirmed`):**
  - Pin `22ed72c` [`toyxyz` Guide `EYE-0` & `KEY-0`](https://github.com/toyxyz/Anime-Character-AI-Guide/blob/22ed72c23f65a1c6ffe12110f6e3625a2ecdfd8e/Guide.md#L313-L339) (3-part eye separation & blink keys).
  - [AREA Japan — SF Graphics Cell-Look Character Part 3](https://area.autodesk.jp/column/tutorial/maya-celllook-character/03-express-eyes-01/) & [Part 4](https://area.autodesk.jp/column/tutorial/maya-celllook-character/04-express-eyes-02/) (same-lid 3-architecture comparison & mid-blink checks); [Anime CG Lab — Eye Topology Pattern 1](https://animecglab.com/eye-topology-pattern-1/) (flattened sphere & socket parallax).
  - Studio production breakdowns: [CGWORLD — *Fire Emblem Engage*](https://cgworld.jp/article/202311-cgw303-fee.html) (decomposed iris components & blink lash checks), [GAME Watch / Cygames — *Uma Musume*](https://game.watch.impress.co.jp/docs/kikaku/1366154.html) (decoupled movable/toggleable highlights), [CGWORLD — Kotobukiya x MUGENUP](https://cgworld.jp/article/202302-hs-mugenup.html) (iris retention across expressions), [CGWORLD — *The Idolmaster Million Live!*](https://cgworld.jp/article/202312-cgw303-imml.html) (concave iris + convex highlight), [CGWORLD — Bihoshi Mei](https://cgworld.jp/special-feature/msi-posse-2208.html) & [Renko](https://cgworld.jp/feature/202001-cgw257t1comp-2.html) (bowl readability & side-view sclera/iris relationship).
  - 2D layering, value & blink framing: [CLIP STUDIO — Angle/Lash Study](https://www.clipstudio.net/oekaki/archives/152284), [Art Rocket — Grayscale & Expression](https://www.clipstudio.net/how-to-draw/archives/162395), [Paint Anime Eyes in 6 Steps](https://www.clipstudio.net/how-to-draw/archives/159611), [Transparent Eyes](https://www.clipstudio.net/oekaki/archives/149339), [Mid-Blink Frames](https://www.clipstudio.net/oekaki/archives/165110), [MediBang — Painting Eyes](https://medibangpaint.com/en/use/2023/05/how-to-paint-attractive-eyes-re/), [Live2D Cubism PSD Masking](https://docs.live2d.com/en/cubism-editor-tutorials/psd/) & [Blink Clipping](https://docs.live2d.com/en/cubism-editor-tutorials/expression/), [Perspective Eye Read](https://tips.clip-studio.com/en-us/articles/6311), and [glTF 2.0 Morph Targets](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#morph-targets).
- **Mandatory Reference Crop Aspect Lock (`SOURCE_CROP_ASPECT_DRIFT` Guard):** Prior lab measurement caught a **30.2% horizontal stretch** between a tall front reference plate (`width/height = 0.771`) and a squashed comparison sheet (`1.004`), causing artists to trace overly wide/flat eyes. Always crop with uniform X/Y scaling, pad margins instead of stretching, lock camera + crop coordinates, supply `source_ref_png` + `source_crop_box` in `paired_views` (`> 2%` drift triggers `HARD_VETO: SOURCE_CROP_ASPECT_DRIFT` in [W6a](../../../../.agent/workflows/art-qa-visual-match.md)), build from `0°` + `90°`, and withhold `3/4` for independent first-pass checking.

---

## 2. Anatomy, Value Hierarchy & 3D Construction Principles

### 2.1 Three Independent Optical Surfaces
Treat (1) **sclera curvature**, (2) **local iris concavity**, and (3) **highlight/reflection surface** as three independent choices. A subtly concave iris inside a shallow curved sclera reads cleanly across oblique angles while a separate floating/convex highlight preserves crisp spherical sparkle.

### 2.2 Core 3D Construction Patterns

| Architecture | Best Fit | Failure Modes | Discriminating Test |
|---|---|---|---|
| **Option A · Rotating Sphere / Parent-Flattened Ellipsoid** | Curved lid wraps spherical volume; gaze driven by single rotation pivot | Forcing stylized straight lids onto a sphere bows the crease or opens corner gaps; rotating a flattened ellipsoid directly pushes the front face out of the lid | Lock inner/outer canthi; apply flattening on a non-rotating parent and rotate a spherical child; inspect `90°` profile and extreme gaze |
| **Option B · Shallow Curved Sclera + Separate Slightly Concave Iris** *(Recommended Lab Default)* | Angular/stylized anime lids needing controlled iris depth and position | Excessive iris concavity creates unintended camera-follow gaze; iris can clip lid rim during extreme gaze | Fix gaze and orbit camera `0° -> 3/4 -> 90°`, then fix camera and sweep gaze left/right/up/down on **both** eyes |
| **Option C · Shallow Curved Surface + UV-Shift** | Heavily graphic faces prioritizing exact 2D lid silhouette | Iris and pupil share one flat depth plane (reads flat obliquely); shifting a combined atlas drags the upper lid shadow with the pupil | Shift only iris UV layer independently of lid shadow; evaluate far-edge thickness at oblique angles |

### 2.3 9-Layer Bottom-Up 2D Paint & Value Calibration Stack
Separate layers during authoring for clean debugging and motion tests (compatible layers may still pack into shared textures on export):
1. **01 Sclera:** Paint full unoccluded off-white base behind the entire orbital opening so gaze rotation never exposes raw edges.
2. **02 Full 360° Iris:** Paint complete circle/ellipse independent of the lid cutout; clip only via the lid aperture mask when previewing.
3. **03 Limbal Border:** Hard-brush inner dark rim, softening the lower arc if the reference brightens there; avoid double concentric black rings when combined with shader outlines.
4. **04 Pupil:** Dark focal center with explicit aspect ratio distinct from the upper lid shadow; gaze must remain readable at portrait size with highlights disabled.
5. **05 Internal Value Ramp & Lower Crescent:** Soft top-to-bottom dark-to-light gradient plus tapered bright lower crescent; verify **3 distinct value blocks** in grayscale (`dark / mid / bright`) where the colored lower crescent covers more area than the white highlight dot.
6. **06 Subtle Internal Texture / Soft Bounce** *(optional on first pass)*: Low-contrast streaks only if visible on the reference; verify at thumbnail scale it never creates noise or a false second pupil.
7. **07 Lid Cast Shadow:** Separate dark band following the upper lid curve across both sclera and iris; test shifting the iris sideways — the shadow edge MUST stay anchored to the lid, never sliding with the pupil, and toggle off to verify shaders do not double-darken it.
8. **08 Decoupled Catchlights:** Primary and optional secondary white dots separated from the pupil; check both eyes simultaneously so mirrored meshes do not break light direction.
9. **09 Lid Margin, Lashes, Crease & Brow:** Tapered variable-width strokes on separate layers; hide all iris color to verify expression (stern/gentle/surprised) still reads from line geometry alone.

---

## 3. Complete-Part Separation & Dependencies (`Unoccluded Complete Parts -> Assemble`)

**Hard Studio Invariant:** Never bake a front-view almond cutout ("cookie cutout") into isolated sclera or iris geometry at `G1`. Parts masked by lids in assembly MUST be authored complete and tagged `occluded_in_assembly: true` with `occluder_mask_png` (`art-qa-measure.mjs` vetoes `< 1.15x` extent as `HARD_VETO: COOKIE_CUTOUT_PART_DETECTED`).

| Part / Layer | Complete Unoccluded Construction | Ownership & Downstream Coupling |
|---|---|---|
| `orbital_rim` *(Frozen Reference Copy)* | Duplicated border loop from bare face shell in identical world coordinates | Reference template only during eye trials — **do not mutate face shell** while comparing eye options |
| `sclera` | Full continuous unoccluded spherical or shallow-curved surface extending well past upper/lower lid margins | Stays behind lid aperture; never exposes voids during gaze rotation |
| `iris_pupil` | Full 360° circular/elliptical disk or shallow concave bowl (`inferred: true` for hidden upper arc) | Driven by **Gaze** (moves iris, pupil, internal ramp/crescent; **does NOT move** lid cast shadow) |
| `catchlight_layer` | Dedicated floating card/convex layer or decoupled shader texture control | Driven by **Lighting / Style Toggle** (position, rotation, intensity, off switch; zero double highlight with specular) |
| `lash_lid_crease_brow` | Sculpted 3D variable-thickness upper lash ribbon (anchored to lid margin, tapered tips, split clusters), thin fading lower lash strip, visible crease only if present on reference, face-hugging brow mesh | Upper/lower lids & lash roots driven by **Blink**; brow inner/arch/tail & lower-lid lift driven by **Expression** |

---

## 4. Step-by-Step Procedure

1. **Freeze Reference & Coordinate Frame:** Confirm unwarped reference (`source_ref_png` + `source_crop_box`, `0°` + `90°` aligned, `3/4` withheld). Duplicate `orbital_rim` from the bare face shell and create a reference pivot sphere to locate eye center, lid sweep path, and socket clearance.
2. **Lock Aperture & Brow Landmarks at Portrait Scale:** Connect inner and outer canthi (recording tilt angle separately from horizontal), mark upper peak, lower trough, lash tail direction, and 3-point brow curve (`head`, `arch`, `tail`). Verify gaze direction on **both eyes** at portrait scale with lashes and catchlights hidden.
3. **Author Unoccluded Sclera & 360° Iris Textures:** Build layers 01–08 from Section 2.3 (skip layer 06 on pass 1). Confirm 3-band grayscale readability and gaze clarity before touching 3D variations.
4. **Run Controlled Option A vs Option B Trial:** Test Option A (parent-flattened sphere) and Option B (shallow curved sclera + separate mildly concave iris, starting with low concavity) using the **exact same** camera, front-projected iris diameter, lid curve, material, and lighting. Log both winning and rejected results in `proof/method_ledger.json`.
5. **Sculpt 3D Lashes, Crease & Brow:** Trace both edges of the upper lash line, weld lash roots cleanly to the lid margin, taper tips into clusters, keep lower lashes delicate and fading toward inner canthus, and check `90°`/`3/4` profiles so lash tails never protrude like flat horizontal fins. Keep brow face-hugging with independent expression control.
6. **Assemble Both Eyes Behind Face Shell:** Validate near and far eyes at `0°`, `90°`, `3/4`, high, and low angles. Note that perspective narrowing or partial occlusion of the far eye at `3/4` can be anatomically valid; if an iris vanishes, toggle `inner_wall`, lash, shadow, and highlight layers one by one before ever shrinking the iris.

---

## 5. Downstream Integration: Rigging, Gaze, Blink Deformation & Engine Export

- **Pivot & Clean Export Scale:** Derive eye bone/socket pivot from the reference sphere. If non-uniform flattening is used during authoring (Option A), isolate it cleanly from the rotating child rig or bake cleanly into deformation space so exported runtime nodes keep identity scale (`non_uniform_scale_nodes === 0`).
- **Prototype Blink Early While Coarse:** Pair upper and lower lid boundary vertices along the aperture at low poly density, stabilize inner/outer canthi, and define the closed contact seam so inner rim and lash roots travel seamlessly with the lid.
- **Blink x Gaze Deformation Matrix:** Using `0 = open` and `1 = closed`, test weights **`0.0`, `0.48`, `0.98`, and `1.0`** (plus return-to-open frames) across **`center`, `left`, `right`, `up`, and `down`** gazes on both eyes. Inspect mid-blink lash curve (`0.48`) and confirm zero highlight leakage when closed (`1.0`). If endpoints pass but mid-travel clips, add a mid-blink corrective shape key.
- **Re-test Gaze Clamps Per Expression:** Verify brow drops, squints, and lower-lid lifts do not clip or swallow the iris when looking sideways.
- **Fresh GLB Playback Verification:** Reopen exported `.glb` in a clean session and verify glTF `targets` / morph weights (or explicitly document the external rig/shader playback environment). Static renders prove only the single captured pose.

---

## 6. Verification Criteria & Quantitative Metrics

- **Binocular Portrait First, Macro Second:** Always evaluate both eyes together at portrait scale before inspecting `>= 384x384` `1:1` macro crops. After using the withheld `3/4` plate for corrections, capture an additional fresh unused angle for cross-check.
- **Canthus-Normalized Landmarks (`W`):** Normalize measurements to inner-to-outer canthus span `W`: record `max_aperture / W`, lash thickness, and brow-to-lid distance at `1/4`, `1/2`, and `3/4` width, plus standalone canthus tilt angle (so alignment transforms never erase eye slant).
- **Separate Geometric Occlusion from Cast Shadow (Never Conflate):**
  - **Geometric Occlusion %:** Render flat IDs (highlights off) with the iris alone, then with only the target occluder (e.g., upper lid/lash) enabled: `100 * (1 - visible_iris_px / unoccluded_iris_px)`.
  - **Shadow Coverage %:** Divide shadowed pixels inside the *visible* iris by total visible iris pixels using a dedicated shadow mask (`NOT_ASSESSED` when closed or mask absent; never infer geometric occlusion from dark upper iris paint).
- **Submission & `art-qa-measure.mjs` Contract:** Populate `occluded_in_assembly: true`, `occluder_mask_png`, `source_ref_png`, `source_crop_box`, `flat_id_alpha` (zero `BackKey` wash), and diagnostic sheets in `proof/<piece>_<gateLower>_submission.json` for fresh `ROLE: art-qa` grading (`min(Track A, Track B) >= 95.0%`, `0` Hard Vetoes).

---

## 7. Troubleshooting Matrix

First run a **3-Pass Single-Variable Isolation** (locked camera, gaze, lid state; record build hash & changed variable):
- **Pass 1 · Shape:** Flat solid colors (hide gradients, shadows, highlights) -> isolates aperture, canthus slope, lash silhouette, brow gap.
- **Pass 2 · Value/Shading:** Keep geometry locked; enable lid shadow -> lower crescent -> catchlight last -> verifies depth holds without highlight crutches.
- **Pass 3 · Assembly:** Keep eye/gaze locked; enable `orbital_rim` -> full face shell -> isolates rim thickness, contact shadow, depth, and normal seams.

| Symptom | Root Layer | Structural Fix |
|---|---|---|
| Eye looks stretched horizontally vs source art | `INTAKE_2D` | Re-crop with uniform scale + margin padding; pass `source_ref_png` + `source_crop_box` (`SOURCE_CROP_ASPECT_DRIFT <= 2%`) |
| Gaze looks cross-eyed or unfocused at portrait scale | `INTAKE_2D` / `VOLUME_PROPORTION` | Hide catchlights; align pupil centers and verify symmetric sclera whites on left/right before tuning iris radius |
| Sclera edge or void opens when gazing sideways | `CAGE_TOPOLOGY` / `VOLUME_PROPORTION` | Rebuild full unoccluded sclera + 360° iris extending behind lids (`COOKIE_CUTOUT_PART_DETECTED >= 1.15x`) |
| Eye reads flat at `3/4` or depth vanishes without white dot | `VOLUME_PROPORTION` / `NORMAL_SHADER_LIGHT` | Introduce subtle iris concavity (Option B) and strengthen 3-band value ramp (dark upper shadow vs bright lower crescent) |
| Iris disappears at oblique `3/4` or `90°` angles | `VOLUME_PROPORTION` | Toggle `inner_wall`, lash, shadow, and highlight layers sequentially to find the real occluder; tune rim wall thickness/recess depth before resizing iris |
| Upper lid shadow slides sideways when looking left/right | `NORMAL_SHADER_LIGHT` | Decouple lid cast shadow from rotating iris texture/UVs so shadow stays anchored to upper lid |
| Double black ring around iris or duplicated highlights | `NORMAL_SHADER_LIGHT` | Soften painted limbal ring when shader outline is active; disable specular reflection when using floating/baked catchlights |
| Lid or lash clips eye halfway through blink (`~0.48`) | `CAGE_TOPOLOGY` | Pair coarse upper/lower lid edge loops cleanly and add a mid-blink corrective morph/shape key |
| Lash tail sticks out horizontally like a flat fin in side view | `CAGE_TOPOLOGY` / `VOLUME_PROPORTION` | Curve 3D lash ribbon thickness along orbital contour and taper tail tips against `90°` profile |

---

## 8. Alternatives, Rejection Boundaries & Promotion Path

- **Rejection Boundaries (`REJECTED` as default within scope):**
  - *Front-cutout ("cookie cutout") isolated eye parts:* Violates unoccluded completeness, breaks gaze rotation, and triggers `HARD_VETO: COOKIE_CUTOUT_PART_DETECTED`.
  - *Combined-atlas UV-shift without decoupled lid shadow:* Drags cast shadow with pupil motion and flattens oblique depth.
  - *Deep sunken socket bowl on free-orbit cameras:* Creates unintended camera-follow gaze parallax unless camera angles are strictly locked.
  - *Baked-only catchlights on mirrored meshes with active specular:* Produces inverted light direction across left/right eyes and double highlights.
- **Promotion Path (`RESEARCHED -> REUSABLE` per [task-workflow-research](../../../../.agent/workflows/task-workflow-research.md)):**
  1. **`EXPERIMENTAL`:** Execute controlled Option A vs Option B mesh/shader comparison on a target lab head (locked camera/light, 1 variable per trial) and log outcomes in `proof/method_ledger.json`.
  2. **`VERIFIED`:** Pass fresh `ROLE: art-qa` `min(Track A, Track B) >= 95.0%` with separated geometric-occlusion vs shadow metrics and fresh `.glb` blink (`0 / 0.48 / 0.98 / 1`) x 5-way gaze verification.
  3. **`REUSABLE`:** Clean-session agent discovers this guide via `SKILL.md`, applies it successfully to a second distinct character head, clears independent `art-qa` + prior-head non-regression, and earns Director Golden Sample sign-off.
