---
name: art-qa-3d-specialist
version: "1.0.0"
released: "2027-01-01"
description: Step-by-step W6b workflow for independent ROLE: art-qa Track B 3D specialist and 2D technical grading (>= 95.0%, mirroring Human Gate H2) covering binary GLB/topology_dump forensics, anti-normal-masking, UV scan, 11 Hard Vetoes, 4-Layer Fault Trace, Human Audit Pack, and False-Pass Ratchet.
---

# Workflow W6b: Independent Artist QA — Track B 3D Specialist & Fault Trace (`H2`, `>= 95.0%`)

Executed by [`ROLE: art-qa`](../skills/roles/art-qa/SKILL.md) alongside [W6a: Track A Visual Match](art-qa-visual-match.md). Track B mirrors **Human Gate `H2`** (3D modeling specialist inspecting `.blend`/`.glb` quad topology, edge loops, normals, and UVs — or 2D pixel/alpha/layer hygiene for `mode: "2d"`).

## 1. Mandatory 3D Diagnostic Sheets & `topology_dump` Contract

Smooth clay renders conceal broken meshes. Require all applicable diagnostics in `proof/<piece>_<gateLower>_submission.json` (while staying blind to `3d/generators/*.py`):
- **`wireframe_sheet`** (`>= 960` px on 3D `G1/G2/G3`): Multi-angle `Wireframe-on-Shaded` + `1:1` macro crops of eyes, nose, mouth, cutouts, and seams.
- **`matcap_orientation_sheet`** (`>= 960` px on 3D `G1/G2/G3`): High-contrast `Specular/Curvature Matcap` paired with Blue (`front`) / Red (`flipped`) `Face Orientation`.
- **`uv_checker_sheet`** (`>= 960` px on 3D `G2/G3`): `UV Layout + Checkerboard Stretch Sheet` verifying island spacing, stretch, and texel density.
- **`topology_dump`** (**mandatory when `topology_contract === "subd_quad"`**): `{ quad_faces, tri_faces, ngon_faces, pole_valence_6plus, loose_verts, loose_edges, interior_faces, non_uniform_scale_nodes }`.

## 2. Layer 1 Binary GLB Forensics (`art-qa-measure.mjs` -> `track_b_tech_measured_pct`)

Measured directly from exported `.glb` buffers (`POSITION`, `NORMAL`, `TEXCOORD_0`) and `topology_dump` — never trusted to surface renders:
1. **Dihedral Sawtooth & Boundary Spur Scan:** Detect alternating `+theta/-theta` dihedral sign flips between adjacent triangles (e.g., axis flattening after SubD) and folded razor boundary spurs.
2. **Anti-Normal-Masking Forensics:** Compare true geometric face normals recomputed from `POSITION` against exported vertex `NORMAL` vectors to catch `Custom Split Normals` / `Normal Transfer` hiding wrinkled or broken geometry.
3. **Mesh, Quad & Transform Hygiene:** Require `0` non-manifold edges on closed shells, `0` flipped winding, `0` zero-area/sliver tris (`aspect > 25:1`), `0` loose verts/edges or interior faces, quad dominance on `subd_quad` (blocking unauthorized boolean/voxel `tri-soup`), clean star-pole placement (`pole_valence_6plus`), uniform `thickness_profile`, and identity scale (`non_uniform_scale_nodes === 0`).
4. **UV Engineering Scan (`G2/G3`):** Inspect `TEXCOORD_0` vs `POSITION` for overlapping UV islands, collapsed zero-area UV triangles, extreme stretch, and texel-density mismatch.

## 3. Layer 2 Specialist Rubric (`track_b_technical`, `35 / 35 / 30`)

| 3D Subscore Key (`2D Alias`) | Cap | `90%` Floor | Specialist Inspection Criteria |
|---|---:|---:|---|
| `wireframe_edge_flow` (`alpha_matte_cleanliness`) | `35` | `>= 31.5` | Clean quad edge-loops around cutouts/anatomy/seams, intentional poles, zero tri-soup (`2D`: clean dark/light alpha matte, zero halos) |
| `curvature_matcap_rims` (`pixel_edge_integrity`) | `35` | `>= 31.5` | Smooth `Specular/Curvature Matcap` flow, consistent rim bevels & wall gauge, zero pinching/sawtooth (`2D`: crisp edges, zero clipping) |
| `normals_uv_socket_hygiene` (`layer_format_hygiene`) | `30` | `>= 27.0` | `100%` blue `Face Orientation`, clean `UV Checker` stretch/density, `<= 2 mm` socket fit (`2D`: true RGBA, mult-of-4, `bleed_px`, `--verify`) |

- **Exact Sum, Inflation Cap & Dual-Track Lock (`step-gate.mjs`):** `rubric_pct` must equal the exact sum of the `3` subscores (`>= 90%` each). Exceeding `track_b_tech_measured_pct` by `> +5.0%` triggers **`QA_SCORE_INFLATION_DETECTED`**. Gate requires `verified_track_b_pct = min(measured, rubric) >= 95.0` AND **`min(verified_track_a_pct, verified_track_b_pct) >= 95.0`** (zero cross-track averaging).

## 4. `11` Hard Zero-Tolerance Vetoes (Instant `FAIL`)

Any single veto forces `verdict: "FAIL"` and blocks `step-gate.mjs` regardless of rubric total:
- **3D Topology / Normal / UV:** `RAZOR_FOLD_SPUR_DETECTED`, `NORMAL_MASKING_CHEAT_DETECTED`, `FLIPPED_WINDING_DETECTED`, `UNAUTHORIZED_TRI_SOUP`, `TOPOLOGY_DUMP_MISMATCH`, `UV_OVERLAP_DETECTED`, `UV_COLLAPSED_TRIANGLES`.
- **Visual / Aperture / Color / 2D:** `APERTURE_PLUGGED_DETECTED`, `ASPECT_RATIO_WARP_DETECTED`, `COLOR_DELTA_E_BREACH`, `BAKED_CHECKERBOARD_DETECTED`.

## 5. `4-Layer Fault Trace`, Persistent `Human Audit Pack` & `False-Pass Ratchet`

Every score `< 95.0%` (either Track) or `FAIL` MUST populate `fault_traces: [{ layer, defect, optimization_fix }]` in `qc_evidence/<stem>.qa.json` and `- Trace gốc lỗi:` in `qc_evidence/<stem>.md` using exact root layers:

| Layer Enum | Root Defect Examples | Required Structural Fix (`optimization_fix`) |
|---|---|---|
| `INTAKE_2D` | Dirty RGBA split, drifted `observations.json` landmarks, wrong palette plate | Re-split clean RGBA plate or correct landmark/token measurements before remeshing |
| `CAGE_TOPOLOGY` | Missing edge-loop rails, misplaced star poles, post-SubD axis clamp, folded spur, normal cheat | Rebuild base quad cage/loops & rim flow; **ban** normal-smoothing or `Custom Split Normals` cover-ups |
| `VOLUME_PROPORTION` | Excessive wall depth, flattened silhouette, uneven gauge, socket gap `> 2 mm` | Adjust base volume proportions, wall thickness, or socket mating coordinates |
| `NORMAL_SHADER_LIGHT` | UV overlap/stretch, texel mismatch, `CIEDE2000` drift, flipped winding, `BackKey` wash | Repack UVs, fix winding/token material values, or strip dishonest proof lights |

- **Persistent `Human Audit Pack` (`proof/`):** Passing assets retain `.blend`, `.glb`, all diagnostic sheets, `submission.json`, and `art-qa-measure.mjs` JSON in `proof/` permanently — even after `producer` runs `step-gate.mjs prune-qc --approved` (`G4`) to remove `qc_evidence/` — enabling immediate random `H1`/`H2` human audits.
- **`False-Pass Ratchet`:** If `H1` or `H2` catches any escaped defect on a passed asset, `producer` immediately revokes the step receipt to `ITERATING`, audits why `art-qa-measure.mjs` / `W6a` / `W6b` missed it, and locks that failing asset as a permanent Canary Regression Test in `.agent/tools/tests/`.
