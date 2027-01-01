---
name: modular-asset-assembly
version: "2.4.0"
released: "2027-01-01"
description: Two-phase (Master -> Optimize) G0-G4 tactical workflow to plan, generate, fit, check, replay, and verify complete unoccluded modular assets and parameterized Object Families with Council inter-part gating (plan-council.mjs), GUIDE_REF, unlock-research, occluded_in_assembly/source_crop_box vetoes, Author != Judge art-qa (>= 95% dual-track), and 7 semantic custom properties.
---

# Workflow W2: Bottom-Up Modular Asset Assembly (`Master -> Optimize`, `G0 -> G4`)

Principles live in [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md), intake/splitting in [W1](art-material-intake-and-split.md), tokens in [design-system](../skills/general/design-system/SKILL.md), Council & workflow research in [task-workflow-research](task-workflow-research.md), authoring in [art-audio](../skills/roles/art-audio/SKILL.md), and independent `>= 95%` grading in [art-qa](../skills/roles/art-qa/SKILL.md) ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)). Prove one representative family member end-to-end before batching.

## 1. Pipeline Phases, Complete Unoccluded Parts & Early Structure

| Phase | Purpose | Gate & Metrics |
|---|---|---|
| `phase: master` | Build full-quality Master without performance caps | Quality only (concept match, local sections, assembly/fit, blind A/B judge, non-regression). `tris`, `materials`, `bones`, `morphs`, `draw_calls` are **measured and reported**, never gated (`budget_mode: "report"` or `"off"`). |
| `phase: optimize` | Derive runtime asset **only** from accepted `master_ref` | Retopo, bake (`Normal`/`AO`/`Curvature`), LOD, atlas, rig weights, facial runtime choice (UV-offset atlas vs small blendshape whitelist by measurement). Caps from engine measurements in `registry.yaml` (`budget_mode: "enforce"`; `<= 1–2` draw calls/consolidated asset default target). |

- **Complete Unoccluded Parts -> Assemble (`occluded_in_assembly`):** Always construct each functional part as a complete, unoccluded form before assembly (e.g., full eyeball/iris behind eyelids, full buckle behind straps) — **never** cut a front-view aperture silhouette ("cookie cutout") into an isolated `G1` part. For parts partially masked in assembly, declare `occluded_in_assembly: true` + `occluder_mask_png` so `art-qa-measure.mjs` verifies underlying completeness (`unoccludedExtentRatio >= 1.15`, vetoing `< 1.15x` as `COOKIE_CUTOUT_PART_DETECTED`) and measures `IoU`/`boundaryF1` on the unoccluded visible aperture. Always supply `source_ref_png` + `source_crop_box` on cropped `paired_views` (`SOURCE_CROP_ASPECT_DRIFT > 2%` veto).
- **Cheap-Early Structure & Inter-Part Council Lock:** Lock deformation topology flow, bone/socket names + axes/scale, UV/material schemes, and functional part splits in `phase: master`. Resolve `GUIDE_REF:` and pass `DISPATCH_STAGE: PLAN` -> `COUNCIL_REVIEW` (`>= 2` art seats) -> `plan-council.mjs approve` (**including `--prev-part-sha256` from the prior passing part**) before unlocking `DISPATCH_STAGE: EXECUTE` for each new part.

## 2. Tactical Toolbox (Free Solutions) vs Hard `step-gate.mjs` Goals (`G0 -> G4`)

Workers (`ROLE: art-audio`) freely choose or switch construction tools (`family_*.py` `C0/C1`, quad/SubD `C2`, curves + remesh, sculpt + retopo, Geometry Nodes) inside `parts/`, `generators/`, `sculpt/`, `proof/` (banned from `qc_evidence/` and `G1–G3`/`prune-qc`). [`hooks/art-step-guard.mjs`](../hooks/art-step-guard.mjs) blocks `assembled/` and `showcase/` writes until `G0` + `G1` `PASS` and blocks writes during `PLAN`/`COUNCIL_REVIEW`. Fresh `Point >= 4` `ROLE: art-qa` grades every `G1–G3` submission blindly via `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) before `producer` executes `step-gate.mjs`. On a 2nd failure at any gate (`attempts === 2`), `step-gate.mjs` locks **`BLOCKED_NEEDS_RESEARCH`** until `research` updates the guide (new SHA-256), `step-gate.mjs unlock-research --guide-ref ... --hypothesis "..."` succeeds, and `plan-council.mjs approve` re-approves before attempt 3.

| Gate | Free Tactical Toolbox & Author Submission (`proof/`) | Hard Goal Verified by `art-qa` + `producer` (`step-gate.mjs`) |
|---|---|---|
| **G0 · Intake & 1-Piece Lock** | Confirm separated RGBA sub-materials ([W1](art-material-intake-and-split.md)), `GUIDE_REF`, `assembly_graph.json`, and Council approval (`plan-council.mjs approve`). Lock `1` active part (`--piece`). **Anti-Trap:** `Whole -> Split` or baking front cutouts into parts. | `step-gate.mjs check --workflow modular-3d --gate G0`: Valid RGBA sub-materials exist (`0` -> `BLOCKED_NEEDS_SPLITTING`) and `active_piece` locked. |
| **G1 · Single-Part Form (Clay)** | Model `1` complete unoccluded part with shared `mm/px` scale, locked `pivot`, varied `0 / 0.5 / 1` slices, `5%/95%` bevels. Submit `proof/<piece>_g1_submission.json` (`visual_sheets >= 960` px, `>= 3` `384x384` `macro_crops`, `flat_id_alpha` RGBA `alpha=0 >= 0.05` & zero `BackKey` wash, `wireframe_sheet`, `matcap_orientation_sheet`, `topology_dump` on `subd_quad`, plus `occluded_in_assembly`/`occluder_mask_png` & `source_ref_png`/`source_crop_box` when applicable). | Fresh `art-qa` writes `qc_evidence/<stem>.{qa.json,md}` (`5–12` Vietnamese lines). `producer` runs `step-gate.mjs --gate G1`: `0` non-manifold/degenerate tris, `min(Track A, Track B) >= 95.0%`, `>= 90%` subscores, `<= +5%` inflation cap, `0` Hard Vetoes (`<= 3x` loop; 2nd fail -> `BLOCKED_NEEDS_RESEARCH`). Verify profiles via `check-modular-assembly.mjs --inputs-only`. |
| **G2 · Token Materials, UVs & 7 Props** | Unwrap clean non-overlapping UVs (`TEXCOORD_0`), assign `token_id` materials (`data/design-tokens.json`), write all `7` semantic custom properties, and submit `proof/<piece>_g2_submission.json` adding `uv_checker_sheet >= 960` px + `color_swatches` (`CIEDE2000`). | Fresh `art-qa` + `producer` `step-gate.mjs --gate G2`: Valid `TEXCOORD_0`, `materials >= 1`, clean UV scan, `min(Track A, Track B) >= 95.0%`, `0` Hard Vetoes, valid `qc_evidence/`. Lock `targetSha256` as `--prev-part-sha256` before Council review of the next part. |
| **G3 · Socket Assembly `<= 2 mm`, Reopen & Blind A/B** | Snap mating faces `<= 2 mm` (`support.contact_tolerance_mm`), inspect exploded + hide/reinstall views, and submit `proof/<piece>_g3_submission.json` (full diagnostic pack + `flat_id_alpha` + `uv_checker_sheet`). In `phase: optimize`, retopo, bake, pack `<= 1–2` draw calls (`master_ref` + `--runtime`). | Fresh `art-qa` + `producer` `step-gate.mjs --gate G3 --graph assembly_graph.json --reopen-report --blind-report --nonregress-report`: `check-modular-assembly.mjs` PASS (`0` floating/crossing, parts `G2 === PASS`), fresh GLB reopen matching colors/`tris`/7 props, blind `A/B + B/A + A/A` win, non-regression, `min(Track A, Track B) >= 95.0%`. |
| **G4 · Approved Cleanup** | Upon Director approval, `producer` removes temporary `qc_evidence/` while **retaining `proof/` + `proof/method_ledger.json` permanently as the `Human Audit Pack`** (`False-Pass Ratchet` on any `H1`/`H2` catch). | `step-gate.mjs prune-qc --asset-dir <dir> --approved`: Deletes `qc_evidence/` cleanly (`0` leaked QC files in `<asset_root>/`); `proof/` remains intact. |

## 3. Plan, Directory Layout & `assembly_graph.json` Schema

Store `assembly_graph.json`, `icon/`, `2d/` or `3d/` (`parts/`, `generators/`, `modules/`, `assembled/`), `proof/` (including `method_ledger.json`), and temporary `qc_evidence/` in `assets_source/<category>/<asset_id>/`. Export only runtime assets and manifest entries to `<asset_root>/`. All paths in `assembly_graph.json` are graph-relative; optional fields preserve backward compatibility:

```json
{
  "asset_id": "vessel_01",
  "category": "props",
  "mode": "3d",
  "phase": "master",
  "family_id": "lidded_vessel",
  "generator": "3d/generators/family_vessel.py",
  "params": { "belly_width_mm": 110, "height_mm": 180 },
  "support": { "surface": "table_top", "pivot": "bottom_center", "contact_tolerance_mm": 2 },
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
      "occluded_in_assembly": false,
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

- **Asset-level fields:** `phase` (`"master"` | `"optimize"`, default `"master"`); `family_id`, `generator`, `params` (`family_id` **required** when `params` is set); `support` (`surface`: `"ground"|"table_top"|"wall_mount"|"hand_socket"|"floating_socket"|"none"`, `pivot`: `"bottom_center"|"grip_origin"|"socket_origin"|"custom"`, `contact_tolerance_mm` default `2`, `exception_reason` required on `"floating_socket"`/`"none"`); `budget_mode` (`"off"|"report"|"enforce"`, `"enforce"` **only** when `phase == "optimize"`); `metrics` (`tris`, `materials`, `bones`, `morphs`, `draw_calls`, report-only in master); `master_ref` + runtime GLB (`runtime_sha256`, `--runtime`) required **only** when `phase == "optimize"`.
- **Part-level fields:** `>= 2` independent parts with unique `part_id`/`module_id` assigned to one module. Optional: `construction_tier` (`"C0"`/`"C1"`/`"C2"` — never `L0/L1/L2`), `inferred`, `occluded_in_assembly` (+ `occluder_mask_png` in submission), `evidence_refs`, `channel_role`, `z_index`, `bbox_norm`, `bleed_px`, `anchor_norm`, bone bindings.
- **Mode `2d` & Replay:** Set `canonical_canvas: [w, h]` and `offset_px` (`[0, 0]` default), ordered back-to-front with visible + transparent pixels. Run the project's deterministic compositor into a fresh directory (`build-01`), verify with `--verify` (`verified: true`), and record visual QA separately in `qc_evidence/` (`check-modular-assembly.mjs` is `structuralOnly: true`).
- **Mode `3d` & Optional `edge`:** Standalone local GLB per part (identity transforms, metres, `X` width, `Y` root-to-tip, `Z` depth), `0 / 0.5 / 1` slices in mm (`constant_section_reason` if depth varies `<= 2%`, extents matching triangles within `max(2%, 0.05 mm)`), and all **7 semantic custom properties** preserved on reopen (`family_id`, `instance_id`, `part_id`, `construction_tier`, `inferred`, `support_surface`, `pivot`). Validate `edge` (`left`/`right`/`both`) only when declared (`5%`/`95%` depth vs `edge_max_ratio` default `0.5`, override with `edge_ratio_reason`).

## 4. General Family Construction Guidelines

| Asset Category | Independent Construction & Inspection |
|---|---|
| Parameterized hard-surface (`C0`/`C1`) | Generate variants from one `generator` + `params`; verify support surface, pivot, and `<= 2 mm` mating tolerance. |
| Hollow shells, containers & armor | Shape each shell around wearer/contents; separate outer depth from wall gauge; verify rims, hinges, clearance, straps. |
| Articulated mechanisms & handhelds | Build functional sub-parts (frame, grip, head, levers) separately; check socket alignment, travel clearance, bevels, tapers. |
| Characters & organic forms | Build complete unoccluded anatomical parts (e.g., full sclera/iris behind lids), fit hair/garments separately, test real rig/blink/gaze deformation. |

Refuse uniform inflation, global thickness multipliers, and front-projected cookie cutouts. Measure curved pieces in local frames and exported axes.

## 5. Step-by-Step Verification Commands (`Council -> G0..G4`, `Author != Judge`)

1. **Council Pre-Approval & G0:** Resolve `GUIDE_REF`, run `PLAN -> COUNCIL_REVIEW -> node .agent/tools/plan-council.mjs approve --plan-session <id> --council "<convId>:<seat>:APPROVE,..." --guide-ref <path> --separation "<summary>" --downstream "<summary>" [--prev-part-sha256 <sha>]`, then `step-gate.mjs check --workflow modular-3d --gate G0 --asset-dir <dir> --piece <part_id> --json` and `check-modular-assembly.mjs --graph <path> --inputs-only`.
2. **G1 (Single-Part Clay) & G2 (Surface/Token):** `art-audio` exports `<part.glb>`, diagnostic sheets, and `proof/<part_id>_<gateLower>_submission.json` (with `occluded_in_assembly`/`occluder_mask_png` & `source_ref_png`/`source_crop_box` where applicable). Fresh `Point >= 4` `art-qa` runs `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) -> `qc_evidence/<stem>.{qa.json,md}`. `producer` runs `step-gate.mjs check --workflow modular-3d --gate <G1|G2> --asset-dir <dir> --piece <part_id> --target <part.glb> --proof <clay1.png,clay2.png> --qc-pair qc_evidence/<stem>.md [--graph assembly_graph.json] --json` (`min(A, B) >= 95.0%`). On 2nd fail (`BLOCKED_NEEDS_RESEARCH`), update guide via `research` + guide owner, run `step-gate.mjs unlock-research --asset-dir <dir> --piece <part_id> --gate <G1|G2> --guide-ref <path> --hypothesis "..."`, and re-approve via `plan-council.mjs approve` before attempt 3.
3. **G3 (Assemble, Reopen, Blind A/B & Non-Regression):** Assemble verified parts, submit reopen/blind/non-regression reports + `proof/<asset_id>_g3_submission.json` to fresh `art-qa`, then `producer` runs `step-gate.mjs check --workflow modular-3d --gate G3 --asset-dir <dir> --graph assembly_graph.json --reopen-report <reopen.json> --blind-report <blind.json> --nonregress-report <nonregress.json> --qc-pair qc_evidence/<stem>.md --json` (add `--runtime` + `runtime_sha256` in `phase: optimize`).
4. **Optimize & G4 Cleanup:** After `phase: optimize` passes against `master_ref` and Director approval, register provenance in `<asset_root>/asset-manifest.json`, `producer` runs `step-gate.mjs prune-qc --asset-dir <dir> --approved --json` (retaining `proof/` + `proof/method_ledger.json`), and pass `dept-gate.mjs --role art-audio`.
