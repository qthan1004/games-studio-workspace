---
name: modular-asset-assembly
version: "2.1.0"
released: "2026-12-31"
description: Two-phase (Master -> Optimize) workflow to plan, generate, fit, check, replay, and verify independent modular assets and parameterized Object Families with extension graph fields, semantic custom properties, and blind A/B + non-regression gates.
---

# Bottom-Up Modular Asset Assembly (`Master -> Optimize`)

Principles live in [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md), tokens in [design-system](../skills/general/design-system/SKILL.md), and approval/handoff gates in [art-audio](../skills/roles/art-audio/SKILL.md). Prove one representative family member end-to-end before batching.

## 1. Pipeline Phases

| Phase | Purpose | Gate & Metrics |
|---|---|---|
| `phase: master` | Build full-quality Master without performance caps | Quality only (concept match, local sections, assembly/fit, blind A/B judge, non-regression). `tris`, `materials`, `bones`, `morphs`, `draw_calls` are **measured and reported**, never gated (`budget_mode: "report"` or `"off"`). |
| `phase: optimize` | Derive runtime asset **only** from accepted `master_ref` | Retopo, bake (`Normal`/`AO`/`Curvature`), LOD, atlas, rig weights, facial runtime choice (UV-offset atlas vs small blendshape whitelist by measurement). Caps from engine measurements in `registry.yaml` (`budget_mode: "enforce"`; `<= 1–2` draw calls/consolidated asset default target). |

Lock early structure in `phase: master`: deformation topology flow + face loops, bone/socket names + axes/scale, face UV layout supporting both UV-offset and blendshape options, material slot/mask scheme, and functional part split.

## 2. Plan & Isolate Parts

Store `assembly_graph.json`, `icon/`, `2d/` or `3d/` (each with `parts/`, `modules/`, `assembled/`), and `proof/` in `assets_source/<category>/<asset_id>/`. Keep editable masters here; export only runtime assets and manifest entries to `<asset_root>/`.

Use a whole reference strictly for scale, camera, landmarks, and style. Draw an exploded plan first. For each part record function, local axes, silhouette, section changes, hidden contacts, attachment, motion envelope, and token regions. Author each part alone with neighboring geometry excluded; reject cut-up paintings, sliced full meshes, or union outlines split only by color/mask. Retain prompts, generator scripts, source revisions, and construction history.

## 3. Define `assembly_graph.json` (Extension Fields)

All paths are relative to the graph. Extension fields below are optional unless stated, keeping older graphs backward compatible.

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

- **Asset-level fields:** `phase` (`"master"` | `"optimize"`, default `"master"`); `family_id`, `generator` (graph-relative path), `params` (instance parameters; `family_id` **required** when `params` present); `support` (`surface`: `"ground"|"table_top"|"wall_mount"|"hand_socket"|"floating_socket"|"none"`, `pivot`: `"bottom_center"|"grip_origin"|"socket_origin"|"custom"`, `contact_tolerance_mm` default `2`, `exception_reason` **required** when `surface` is `"floating_socket"` or `"none"` — pivot and `2 mm` snap are studio rules); `budget_mode` (`"off"|"report"|"enforce"`, default `"report"`, `"enforce"` **only** when `phase == "optimize"`); `metrics` (`tris`, `materials`, `bones`, `morphs`, `draw_calls`, report-only in master); `master_ref` (graph-relative path, **required** when `phase == "optimize"`). Runtime GLB (`runtime_sha256`, `--runtime`) is required **only** when `phase == "optimize"`.
- **Part-level fields:** At least two independent parts with unique `part_id` / `module_id` (instance repeated identical 3D hardware once). Assign every part to exactly one module. Optional: `construction_tier` (`"C0"` procedural recipe | `"C1"` fitted instance | `"C2"` part-by-part — never `L0/L1/L2`), `inferred` (boolean for unseen geometry), `evidence_refs` (graph-relative paths). Preserve `channel_role`, `z_index`, `bbox_norm`, `bleed_px`, `anchor_norm`, and bone bindings where used.
- **Mode `2d`:** Set positive integer `canonical_canvas: [width, height]` and nonnegative integer `offset_px` (default `[0, 0]`); keep content inside canvas, ordered back-to-front by module/part or unique non-interleaving `z_index`. Require visible pixels plus transparency on each source.
- **Mode `3d`:** Supply a standalone local GLB per part (identity transforms, metres, `X` width, `Y` root-to-tip, `Z` depth). Sample at least root (`0`), middle, and tip (`1`) in increasing `Y` order in mm; supply `constant_section_reason` when depth varies `<= 2%` of max depth. Declared extents must match triangle intersections within `max(2%, 0.05 mm)`. Preserve **semantic custom properties** on 3D objects across GLB export and fresh reopen: `family_id`, `instance_id`, `part_id`, `construction_tier`, `inferred`, `support_surface`, `pivot`.
- **Optional `edge` validation:** Validate `edge` (`left`, `right`, or `both`) **only when `edge` is declared** (any role). Measure depth at `5%` and/or `95%` of interior section width; default `edge_max_ratio` is `0.5` (override strictly between `0` and `1` with `edge_ratio_reason`). Project skills may impose stricter role-based `edge` requirements.

### 2D assembly replay

1. Register a deterministic compositor in your project or lab skill (emits `modules/<module_id>.png`, `assembled.png`, and `provenance.json`, and supports `--verify`).
2. Build into a fresh graph-relative directory: `node <compositor> --graph <asset-dir>/assembly_graph.json --out-dir <asset-dir>/build-01`. Point `evidence.assembled_views` at `build-01/assembled.png`.
3. Before submission, repeat with `--verify` on the same graph and output directory; require exit code `0` and `verified: true`. Record the command, `provenance.json` path, and replay result in the handoff. Source or layout edits require a fresh build and replay.
4. Replay proves byte reproducibility only; the graph checker outputs `structuralOnly: true` and `visualReview: "NOT_ASSESSED"`, so record a separate visual verdict.

## 4. General Family Construction Guidelines

| Asset Category | Independent Construction & Inspection |
|---|---|
| Parameterized hard-surface family (`C0` / `C1`) | Generate repeatable variants from one `generator` script + `params`; declare support surface, pivot, and mating tolerances (`<= 2 mm` snap unless justified). |
| Hollow shells, containers & armor plates | Shape each shell around its wearer or contents; separate outer depth from wall gauge; verify rolled rims, hinges, inner clearance, and strap routing. |
| Articulated mechanisms & handheld implements | Build functional sub-parts (frame, grip/handle, working head, moving levers) separately; check socket alignment, travel clearance, local bevels, and tapers. |
| Characters & organic forms | Use anatomical/species landmarks and continuous deforming skin; fit hair, garment panels, shells, or harnesses separately and test bending, twist, and contact on the real rig. |

Refuse uniform inflation, global thickness multipliers, and projected slabs for complex parts. Measure curved pieces in local frames as well as exported axes.

## 5. Assemble, Review & Verify

1. Run `node .agent/tools/check-modular-assembly.mjs --graph <path> --inputs-only` before assembly. Inspect isolated sources, assemble modules, explode them, remove and reinstall each part, and verify hidden surfaces, clearance, sockets, and silhouette.
2. Save calibrated front, side, back, and three-quarter renders (matching projection, yaw, pitch, scale, framing, light). Review neutral clay first, then final shading with emission off and on, plus native gameplay view.
3. Run `node .agent/tools/check-modular-assembly.mjs --graph <path>`. For `phase: optimize` 3D exports, set `runtime_sha256` to the lowercase digest of `<asset_id>.glb` and pass `--runtime <path.glb>`.
4. **Fresh GLB reopen check:** Reopen the exported GLB in a clean DCC/viewer session and confirm material colors, reported `tris`, semantic custom properties, UVs, normals, seams, and motion.
5. **Review gates (`dept-gate <= 3x`):**
   - **Blind A/B judge:** Render candidate vs parent with locked cameras and exposure; show each pair in **both orders** plus identical-image control pairs; accept only **order-consistent wins**.
   - **Non-regression:** Audit finding counts (floating parts, crossing shells, UV overlap, non-manifold edges) must be `<=` parent; declared physical-validity fixes may persist unless the visual judge rejects.
   - **Loop cap:** Iterate revisions up to `dept-gate <= 3x`, then escalate via Andon if unresolved.
6. Register source, license, AI disclosure, phase, and token IDs in `<asset_root>/asset-manifest.json`; run the [art-audio](../skills/roles/art-audio/SKILL.md) gate. Any missing required evidence yields `NOT_ASSESSED` and holds the batch.
