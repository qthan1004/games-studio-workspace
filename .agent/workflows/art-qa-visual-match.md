---
name: art-qa-visual-match
version: "1.0.0"
released: "2027-01-01"
description: Step-by-step W6a workflow for independent ROLE: art-qa Track A visual matching (>= 95.0%, mirroring Director H1 naked-eye audit) covering submission checks, art-qa-measure.mjs pixel metrics, 35/35/30 visual rubric, Flat-ID oblique occlusion proof, and paired Vietnamese qc_evidence output.
---

# Workflow W6a: Independent Artist QA — Track A Visual Match (`H1`, `>= 95.0%`)

Executed by [`ROLE: art-qa`](../skills/roles/art-qa/SKILL.md) in a **fresh `Point >= 4` session** paired with [W6b: 3D Specialist & Fault Trace](art-qa-3d-specialist.md). Track A mirrors **Human Gate `H1`** (Director naked-eye spot-check of silhouette, proportions, macro details, cutouts, and token color fidelity).

## 1. Blind Pre-Checks & Author Submission Contract

1. **Enforce Blind Firewall:** Confirm `ASSET_DIR:` and `TARGET_SHA256:` / `SUBMISSION_SHA256:` in the dispatch packet. **Do not read `3d/generators/*.py`** or author code before finishing blind scoring.
2. **Validate `proof/<piece>_<gateLower>_submission.json` (`schema_version: 1`):** Confirm `workflow`, `gate` (`G1|G2|G3`), `piece`, `mode` (`2d|3d`), `surface_class` (`organic_subd|hard_surface`), `topology_contract` (`subd_quad|game_lowpoly`), `target_path`, `target_sha256`, `paired_views`, `color_swatches`, and `aperture_rois`.
3. **Require Full-Resolution Proof Assets (Reject Thumbnails):**
   - `visual_sheets`: `>= 1` image `height >= 960` px for 3D (Side-by-Side Reference vs Neutral Render including holdout `3/4`, `Red/Cyan XOR Diff`, `Token Swatch`); dark (`#14161A`) + light (`#E8ECEF`) backdrop proof for 2D.
   - `macro_crops`: `>= 3` unique `1:1` macro crops `>= 384x384` px for 3D; `>= 2` unique crops `>= 256x256` px for 2D.
   - `flat_id_alpha`: True RGBA PNG with `alpha=0` backdrop ratio `>= 0.05` on 3D `G1`/`G3`, separating `outer_skin`, `inner_wall`, and `cut_rim` with **zero rear `BackKey` light wash**.

## 2. Layer 1 Deterministic Pixel Measurement (`art-qa-measure.mjs`)

Run Layer 1 measurement directly on the submitted PNG/GLB files before assigning rubric points:

```bash
node .agent/tools/art-qa-measure.mjs measure --asset-dir <dir> --submission proof/<piece>_<gateLower>_submission.json --out-stem <stem> --json
```

- Computes `track_a_visual_measured_pct` from aspect-locked multi-view `Silhouette & Cutout IoU` + `Contour Distance`, `CIEDE2000` (`color_swatches` vs `data/design-tokens.json` / reference), dark/light 2D alpha edge cleanliness, and `aperture_rois` (`alpha=0` vs `inner_wall`).
- **Honest Unreferenced Angles:** If the reference lacks a dedicated oblique `3/4` plate, keep `IoU` for that view `NOT_ASSESSED` rather than fabricating a number; verify form strictly via `>= 3` `1:1` macro crops + `flat_id_alpha`.
- **Track A Hard Vetoes (Instant `FAIL`):** `APERTURE_PLUGGED_DETECTED`, `ASPECT_RATIO_WARP_DETECTED`, `COLOR_DELTA_E_BREACH`, `BAKED_CHECKERBOARD_DETECTED`.

## 3. Layer 2 Blind Visual Rubric (`track_a_visual`, `35 / 35 / 30`)

| Subscore Key | Cap | `90%` Floor | Blind Inspection Criteria (`>= 960 px` Sheets & `1:1` Macro Crops) |
|---|---:|---:|---|
| `silhouette_proportions` | `35` | `>= 31.5` | Aspect-locked multi-angle contour match (`0°`/`90°`/holdout `3/4`), mass proportions, `Red/Cyan XOR Diff` alignment |
| `macro_detail_cutouts` | `35` | `>= 31.5` | Crisp rims, bevels, and true cutouts across all `1:1` macro crops; zero sawtooth edges, folded spurs, or clipped tips |
| `color_shading_fidelity` | `30` | `>= 27.0` | `CIEDE2000` palette match, luminance ramp / cel shading read, clean 2D dark/light alpha matte, zero halos or checkerboards |

- **Exact Sum & Anti-Inflation:** `rubric_pct` MUST equal the exact sum of the `3` subscores (`<= 100`). Every subscore must clear `>= 90%` of its cap. Scoring `> +5.0%` above `track_a_visual_measured_pct` triggers **`QA_SCORE_INFLATION_DETECTED`** and voids the report.
- **Independent Track A Pass:** `verified_track_a_pct = min(track_a_visual_measured_pct, track_a_visual_rubric_pct) >= 95.0`. Never average with Track B.

## 4. Oblique Occlusion vs Plugged Aperture (`occlusions_explained[]`)

1. Inspect every entry in `aperture_rois` on `flat_id_alpha` (flat lighting, zero rear `BackKey` wash).
2. **Real Plugged Hole -> `FAIL`:** If `outer_skin` or stray triangles bridge across a required opening -> trigger `APERTURE_PLUGGED_DETECTED` and trace to `CAGE_TOPOLOGY` / `VOLUME_PROPORTION`.
3. **True Oblique Occlusion -> Document:** If the aperture passes `alpha=0` straight-on (`100%` geometrically open) and an oblique (`3/4`) sightline hits the concave `inner_wall` behind the shell (matching `inner_wall` flat-ID pixels), log `{ aperture_id, view, explanation }` in `occlusions_explained[]` and add `- Giải trình góc nhìn:` in `qc_evidence/<stem>.md` so `H1`/`H2` reviewers distinguish depth occlusion from plugged geometry.

## 5. Complete Track B, Emit Paired `qc_evidence/` & Verify Report

1. Proceed to [W6b: 3D Specialist & Fault Trace](art-qa-3d-specialist.md) to complete `track_b_technical` and `fault_traces[]`.
2. Write **`qc_evidence/<stem>.qa.json`** (`schema_version: 1`, `verdict: "PASS"|"NEEDS_REVISION"|"FAIL"`, `track_a_visual`, `track_b_technical`, `occlusions_explained[]`, `fault_traces[]`) and **`qc_evidence/<stem>.md`** (`5–12` non-empty Vietnamese lines):
   - `- Kết luận: ĐÚNG | SAI | CẦN CHỈNH`
   - `- Điểm khớp: Track A <pct>% | Track B <pct>%`
   - `- Vì sao / Lý do:` concise visual (`H1`) and technical (`H2`) findings
   - `- Giải trình góc nhìn:` *(optional, whenever `occlusions_explained[]` is non-empty)*
   - `- Trace gốc lỗi:` *(mandatory on `< 95%` or fail — `4-Layer Fault Trace` + root fix)*
   - `- Prompt / Solution Delta:` structural next step or `CHỜ DUYỆT`
3. Verify report schema before handing off to `producer` for `step-gate.mjs`:

```bash
node .agent/tools/art-qa-measure.mjs verify-report --asset-dir <dir> --submission proof/<piece>_<gateLower>_submission.json --qa-json qc_evidence/<stem>.qa.json --qc-md qc_evidence/<stem>.md --json
```
