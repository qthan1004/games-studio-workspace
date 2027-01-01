---
name: modular-asset-assembly
version: "2.3.0"
released: "2027-01-01"
description: Two-phase (Master -> Optimize) G0-G4 tactical workflow to plan, generate, fit, check, replay, and verify independent modular assets and parameterized Object Families with Free Tactical Solution Choice, Author != Judge submissions to ROLE: art-qa (W6a/W6b >= 95% dual-track), 7 semantic custom properties, and blind A/B + non-regression checks.
---

# Workflow W2: Bottom-Up Modular Asset Assembly (`Master -> Optimize`, `G0 -> G4`)

Principles live in [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md), intake/splitting in [W1](art-material-intake-and-split.md), tokens in [design-system](../skills/general/design-system/SKILL.md), authoring in [art-audio](../skills/roles/art-audio/SKILL.md), and independent `>= 95%` grading in [art-qa](../skills/roles/art-qa/SKILL.md) ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)). Prove one representative family member end-to-end before batching.

## 1. Pipeline Phases & Early Structure

| Phase | Purpose | Gate & Metrics |
|---|---|---|
| `phase: master` | Build full-quality Master without performance caps | Quality only (concept match, local sections, assembly/fit, blind A/B judge, non-regression). `tris`, `materials`, `bones`, `morphs`, `draw_calls` are **measured and reported**, never gated (`budget_mode: "report"` or `"off"`). |
| `phase: optimize` | Derive runtime asset **only** from accepted `master_ref` | Retopo, bake (`Normal`/`AO`/`Curvature`), LOD, atlas, rig weights, facial runtime choice (UV-offset atlas vs small blendshape whitelist by measurement). Caps from engine measurements in `registry.yaml` (`budget_mode: "enforce"`; `<= 1–2` draw calls/consolidated asset default target). |

Lock cheap-early structure in `phase: master`: deformation topology flow + face loops, bone/socket names + axes/scale, face UV layout supporting both UV-offset and blendshape options, material slot/mask scheme, and functional part split.

## 2. Tactical Toolbox (Free Solutions) vs Hard `step-gate.mjs` Goals (`G0 -> G4`)

Workers (`ROLE: art-audio`) freely choose or switch construction tools (`family_*.py` `C0/C1`, quad/SubD `C2`, curves + remesh, sculpt + retopo, Geometry Nodes) inside `parts/`, `generators/`, `sculpt/`, `proof/` (banned from writing `qc_evidence/` or running `G1–G3`/`prune-qc`). [`hooks/art-step-guard.mjs`](../hooks/art-step-guard.mjs) blocks `assembled/` and `showcase/` writes until `G0` and `G1` both `PASS`. Fresh `Point >= 4` `ROLE: art-qa` grades every `G1–G3` submission blindly via `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) before `producer` executes `step-gate.mjs`.

| Gate | Free Tactical Toolbox & Author Submission (`proof/`) | Hard Goal Verified by `art-qa` + `producer` (`step-gate.mjs`) |
|---|---|---|
| **G0 · Intake & 1-Piece Lock** | Confirm separated RGBA sub-materials via [W1](art-material-intake-and-split.md) and author `assembly_graph.json` before modeling. Lock `1` active part (`--piece`). **Anti-Trap:** Slicing a whole painting or union mesh (`Whole -> Split`). | `step-gate.mjs check --workflow modular-3d --gate G0`: Valid RGBA sub-materials exist (`0` -> `BLOCKED_NEEDS_SPLITTING`) and `active_piece` locked. |
| **G1 · Single-Part Form (Clay)** | Model `1` part alone with shared `mm/px` scale, locked `pivot`, varied `0 / 0.5 / 1` slices, `5%/95%` bevels. Submit `proof/<piece>_g1_submission.json` (`visual_sheets >= 960` px, `>= 3` `384x384` `macro_crops`, `flat_id_alpha` RGBA `alpha=0 >= 0.05` & zero `BackKey` wash, `wireframe_sheet`, `matcap_orientation_sheet`, `topology_dump` on `subd_quad`). **Anti-Trap:** Extruded slabs or `Custom Split Normals` masking. | Fresh `art-qa` writes `qc_evidence/<stem>.{qa.json,md}` (`5–12` Vietnamese lines). `producer` runs `step-gate.mjs --gate G1`: `0` non-manifold/degenerate tris, `min(Track A, Track B) >= 95.0%`, `>= 90%` subscores, `<= +5%` inflation cap, `0` Hard Vetoes (`<= 3x` loop). Declared profiles & optional `edge` verified via `check-modular-assembly.mjs --inputs-only`. |
| **G2 · Token Materials, UVs & 7 Props** | Unwrap clean non-overlapping UVs (`TEXCOORD_0`), assign `token_id` materials (`data/design-tokens.json`), write all `7` semantic custom properties, and submit `proof/<piece>_g2_submission.json` adding `uv_checker_sheet >= 960` px + `color_swatches` (`CIEDE2000`). | Fresh `art-qa` + `producer` `step-gate.mjs --gate G2`: Valid `TEXCOORD_0`, `materials >= 1`, `UV` overlap/stretch/collapse scan clean, `min(Track A, Track B) >= 95.0%`, `0` Hard Vetoes, and valid `qc_evidence/`. |
| **G3 · Socket Assembly `<= 2 mm`, Reopen & Blind A/B** | Snap mating faces `<= 2 mm` (`support.contact_tolerance_mm`), inspect exploded + hide/reinstall views, and submit `proof/<piece>_g3_submission.json` (full diagnostic pack + `flat_id_alpha` + `uv_checker_sheet`). In `phase: optimize`, retopo, bake, pack `<= 1–2` draw calls (`master_ref` + `--runtime`). | Fresh `art-qa` + `producer` `step-gate.mjs --gate G3 --graph assembly_graph.json --reopen-report --blind-report --nonregress-report`: `check-modular-assembly.mjs` PASS (`0` floating/crossing, parts `G2 === PASS`), fresh GLB reopen matching colors/`tris`/7 props, blind `A/B + B/A + A/A` win, non-regression, `min(Track A, Track B) >= 95.0%`. |
| **G4 · Approved Cleanup** | Upon Director approval, `producer` removes temporary `qc_evidence/` while **retaining `proof/` permanently as the `Human Audit Pack`** for random `H1`/`H2` spot-checks (`False-Pass Ratchet` on any catch). | `step-gate.mjs prune-qc --asset-dir <dir> --approved`: Deletes `qc_evidence/` cleanly (`0` leaked QC files in `<asset_root>/`); `proof/` remains intact. |

## 3. Plan, Directory Layout & `assembly_graph.json` Schema

Store `assembly_graph.json`, `icon/`, `2d/` or `3d/` (`parts/`, `generators/`, `modules/`, `assembled/`), `proof/`, and temporary `qc_evidence/` in `assets_source/<category>/<asset_id>/`. Keep editable masters here; export only runtime assets and manifest entries to `<asset_root>/`.

All paths in `assembly_graph.json` are graph-relative. Extension fields below are optional unless stated, keeping older graphs backward compatible:

```json
{
  "asset_id": "vessel_01",
  "category": "props",
  "mode": "3d",
  "phase": "master",
  "family_id": "lidded_vessel",
  "generator": "3d/generators/family_vessel.py",
  "params": { "belly_width_mm": 110, "height_mm": 180 },
  "support": {
    "surface": "table_top",
    "pivot": "bottom_center",
    "contact_tolerance_mm": 2
  },
  "budget_mode": "report",
  "metrics": { "tris": 0, "materials": 0, "bones": 0, "morphs": 0, "draw_calls": 0 },
  "parts": [
    {
      "part_id": "body",
      "role": "vessel",
      "construction_tier": "C0",
      "inferred": false,
      "evidence_refs": ["icon/ref_front.png"],
      "source": "3d/parts/body.glb",
      "token_id": "ip_base_tokens.ceramic",
      "thickness_profile": [
        {"position": 0, "width_mm": 60, "thickness_mm": 60, "profile": "round foot"},
        {"position": 0.5, "width_mm": 110, "thickness_mm": 100, "profile": "oval belly"},
        {"position": 1, "width_mm": 80, "thickness_mm": 80, "profile": "round rim"}
      ]
    },
    {
      "part_id": "lid",
      "role": "cover",
      "construction_tier": "C1",
      "inferred": true,
      "evidence_refs": ["icon/ref_front.png"],
      "source": "3d/parts/lid.glb",
      "token_id": "ip_base_tokens.ceramic",
      "thickness_profile": [
        {"position": 0, "width_mm": 84, "thickness_mm": 84, "profile": "round seat"},
        {"position": 0.5, "width_mm": 60, "thickness_mm": 60, "profile": "dome"},
        {"position": 1, "width_mm": 18, "thickness_mm": 18, "profile": "knob"}
      ]
    }
  ],
  "modules": [{ "module_id": "vessel", "parts": ["body", "lid"], "socket": "rim" }],
  "sockets": [{ "socket_id": "rim", "parent": "body", "child": "lid" }],
  "evidence": {
    "isolated_views": ["proof/body.png", "proof/lid.png"],
    "exploded_view": "proof/exploded.png",
    "assembled_views": ["proof/front.png", "proof/side.png", "proof/back.png", "proof/three_quarter.png"],
    "native_view": "proof/game.png"
  }
}
```

- **Asset-level fields:** `phase` (`"master"` | `"optimize"`, default `"master"`); `family_id`, `generator` (graph-relative path), `params` (`family_id` **required** when `params` is set); `support` (`surface`: `"ground"|"table_top"|"wall_mount"|"hand_socket"|"floating_socket"|"none"`, `pivot`: `"bottom_center"|"grip_origin"|"socket_origin"|"custom"`, `contact_tolerance_mm` default `2`, `exception_reason` **required** when `surface` is `"floating_socket"` or `"none"` — pivot and `2 mm` snap are studio rules); `budget_mode` (`"off"|"report"|"enforce"`, default `"report"`, `"enforce"` **only** when `phase == "optimize"`); `metrics` (`tris`, `materials`, `bones`, `morphs`, `draw_calls`, report-only in master); `master_ref` (graph-relative path, **required** when `phase == "optimize"`). Runtime GLB (`runtime_sha256`, `--runtime`) is required **only** when `phase == "optimize"`.
- **Part-level fields:** At least two independent parts with unique `part_id` / `module_id` (instance repeated identical 3D hardware once). Assign every part to exactly one module. Optional: `construction_tier` (`"C0"` procedural recipe | `"C1"` fitted instance | `"C2"` part-by-part — never `L0/L1/L2`, which collide with game LOD), `inferred` (boolean for geometry unseen in references), `evidence_refs` (graph-relative paths). Preserve `channel_role`, `z_index`, `bbox_norm`, `bleed_px`, `anchor_norm`, and bone bindings where used.
- **Mode `2d`:** Set positive integer `canonical_canvas: [width, height]` and nonnegative integer `offset_px` (default `[0, 0]`); keep content inside canvas, ordered back-to-front by module/part or unique non-interleaving `z_index`. Require visible pixels plus transparency on each source.
- **Mode `3d`:** Supply a standalone local GLB per part (identity transforms, metres, `X` width, `Y` root-to-tip, `Z` depth). Sample at least root (`0`), middle, and tip (`1`) in increasing `Y` order in mm; supply `constant_section_reason` when depth varies `<= 2%` of max depth. Declared extents must match triangle intersections within `max(2%, 0.05 mm)`. Preserve all **7 semantic custom properties** across GLB export and fresh reopen: `family_id`, `instance_id`, `part_id`, `construction_tier`, `inferred`, `support_surface`, `pivot`.
- **Optional `edge` validation:** Validate `edge` (`left`, `right`, or `both`) **only when `edge` is declared** (any role). Measure depth at `5%` and/or `95%` of interior section width; default `edge_max_ratio` is `0.5` (override strictly between `0` and `1` with `edge_ratio_reason`). Project skills may impose stricter role-based `edge` requirements.

### 2D assembly replay

1. Register a deterministic compositor in your project skill (emits `modules/<module_id>.png`, `assembled.png`, and `provenance.json`, and supports `--verify`).
2. Build into a fresh graph-relative directory: `node <compositor> --graph <asset-dir>/assembly_graph.json --out-dir <asset-dir>/build-01`. Point `evidence.assembled_views` at `build-01/assembled.png`.
3. Before submission, repeat with `--verify` on the same graph and output directory; require exit code `0` and `verified: true`. Record the command, `provenance.json` path, and replay result in the handoff. Source or layout edits require a fresh build and replay.
4. Replay proves byte reproducibility only; `check-modular-assembly.mjs` outputs `structuralOnly: true` and `visualReview: "NOT_ASSESSED"`, so record a separate visual verdict in `qc_evidence/`.

## 4. General Family Construction Guidelines

| Asset Category | Independent Construction & Inspection |
|---|---|
| Parameterized hard-surface family (`C0` / `C1`) | Generate repeatable variants from one `generator` script + `params`; declare support surface, pivot, and mating tolerances (`<= 2 mm` snap unless justified). |
| Hollow shells, containers & armor plates | Shape each shell around its wearer or contents; separate outer depth from wall gauge; verify rolled rims, hinges, inner clearance, and strap routing. |
| Articulated mechanisms & handheld implements | Build functional sub-parts (frame, grip/handle, working head, moving levers) separately; check socket alignment, travel clearance, local bevels, and tapers. |
| Characters & organic forms | Use anatomical/species landmarks and continuous deforming skin; fit hair, garment panels, shells, or harnesses separately and test bending, twist, and contact on the real rig. |

Refuse uniform inflation, global thickness multipliers, and projected slabs for complex parts. Measure curved pieces in local frames as well as exported axes.

## 5. Step-by-Step Verification Commands (`G0 -> G4`, `Author != Judge`)

1. **G0 & Input Check:** Run `step-gate.mjs check --workflow modular-3d --gate G0 --asset-dir <dir> --piece <part_id> --json` and `node .agent/tools/check-modular-assembly.mjs --graph <path> --inputs-only`.
2. **G1 (Single-Part Clay) & G2 (Surface/Token):** `ROLE: art-audio` exports `<part.glb>`, full diagnostic sheets into `proof/` (`visual_sheets >= 960` px, `>= 3` `384x384` `macro_crops`, `flat_id_alpha` on `G1`, `wireframe_sheet`, `matcap_orientation_sheet`, `uv_checker_sheet` on `G2`, `topology_dump` on `subd_quad`), and `proof/<part_id>_<gateLower>_submission.json`. Fresh `Point >= 4` `ROLE: art-qa` runs `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) writing `qc_evidence/<stem>.qa.json` + `5–12`-line Vietnamese `qc_evidence/<stem>.md`. `producer` then runs `node .agent/tools/step-gate.mjs check --workflow modular-3d --gate <G1|G2> --asset-dir <dir> --piece <part_id> --target <part.glb> --proof <clay1.png,clay2.png> --qc-pair qc_evidence/<stem>.md [--graph <assembly_graph.json>] --json` enforcing provenance, `min(Track A, Track B) >= 95.0%`, `11` Hard Vetoes, and `4-Layer Fault Trace` (`<= 3` retry loops before `🚨 Andon`).
3. **G3 (Assemble, Fresh GLB Reopen, Blind A/B & Non-Regression):**
   - Author assembles modules, inspects exploded + hide/reinstall views, produces fresh GLB reopen (`--reopen-report`), locked-camera order-swapped blind `A/B + B/A + A/A` (`--blind-report`), non-regression (`--nonregress-report`), and `proof/<asset_id>_g3_submission.json`.
   - Fresh `Point >= 4` `ROLE: art-qa` grades `G3` via `art-qa-measure.mjs` (`W6a`/`W6b`) into `qc_evidence/<stem>.{qa.json,md}`; `producer` runs `node .agent/tools/step-gate.mjs check --workflow modular-3d --gate G3 --asset-dir <dir> --graph assembly_graph.json --reopen-report <reopen.json> --blind-report <blind.json> --nonregress-report <nonregress.json> --qc-pair qc_evidence/<stem>.md --json` (add `--runtime <path.glb>` and `runtime_sha256` in `phase: optimize`).
4. **Optimize & G4 Cleanup:** After `phase: optimize` passes against `master_ref` and Director approval, register provenance in `<asset_root>/asset-manifest.json`, `producer` runs `node .agent/tools/step-gate.mjs prune-qc --asset-dir <dir> --approved --json` (retaining `proof/` as the persistent `Human Audit Pack` for `H1`/`H2` spot-checks), and pass `dept-gate.mjs --role art-audio`.
