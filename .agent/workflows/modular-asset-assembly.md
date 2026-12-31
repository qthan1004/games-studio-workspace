---
name: modular-asset-assembly
version: "2.0.0"
released: "2026-12-28"
description: Plan, author, test and assemble independent components with local section profiles, reversible fit and asset-specific visual evidence.
---

# Bottom-up modular asset assembly

Follow [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md), [design-system](../skills/general/design-system/SKILL.md) and [art-audio](../skills/roles/art-audio/SKILL.md). Prove one family member from brief to game camera before batching.

## 1. Plan the assembly

Keep `assembly_graph.json`, `icon/`, `2d/` or `3d/` (each with `parts/`, `modules/` and `assembled/`), and `proof/` in `assets_source/<category>/<asset_id>/`. Store editable masters and per-part exports here. Only baked runtime assets and manifest entries go to `<asset_root>/`.

Use a whole reference to lock scale, camera, landmarks and style. Draw an exploded plan before authoring. For each component identify function, local axes, silhouette, section changes, complete hidden contacts, attachment, motion envelope and token regions. Match both sides of each interface. Use one prompt or modeling operation per independent part. Exclude neighboring geometry explicitly. Save the part alone before opening the assembly scene.

Reject sources derived from cutting a finished painting, splitting a full mesh, or extruding a union outline into material groups. A correct folder layout cannot prove origin. Keep prompts, source revisions or construction history for review. Preserve legacy graphs for reference. Rebuild missing independent sources before qualifying them under this workflow.

## 2. Define the graph

Example for a two-piece lidded vessel. Replace example dimensions, tokens and filenames with the approved brief. All source and proof paths are relative to the graph.

```json
{
  "asset_id": "vessel_01",
  "category": "props",
  "mode": "3d",
  "parts": [
    {
      "part_id": "body",
      "role": "vessel",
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
      "source": "3d/parts/lid.glb",
      "token_id": "ip_base_tokens.ceramic",
      "thickness_profile": [
        {"position": 0, "width_mm": 84, "thickness_mm": 84, "profile": "round seat"},
        {"position": 0.5, "width_mm": 60, "thickness_mm": 60, "profile": "dome"},
        {"position": 1, "width_mm": 18, "thickness_mm": 18, "profile": "knob"}
      ]
    }
  ],
  "modules": [
    {"module_id": "vessel", "parts": ["body", "lid"], "socket": "rim"}
  ],
  "sockets": [{"socket_id": "rim", "parent": "body", "child": "lid"}],
  "evidence": {
    "isolated_views": ["proof/body.png", "proof/lid.png"],
    "exploded_view": "proof/exploded.png",
    "assembled_views": ["proof/front.png", "proof/side.png", "proof/back.png", "proof/three_quarter.png"],
    "native_view": "proof/game.png"
  }
}
```

- Declare at least two independent parts with stable unique `part_id` and `module_id` values. Declare identical repeated 3D geometry such as screws once and instance it in the DCC. Assign every part to exactly one module by ID. Resolve every socket, transform and token in the project. Preserve `channel_role`, `z_index`, `bbox_norm`, `bleed_px`, `anchor_norm` and bone bindings where applicable.
- For `mode: 2d`, set `canonical_canvas` to positive integer `[width,height]` and `offset_px` to each part’s nonnegative integer top-left placement (default `[0,0]`). Keep the entire image within the canvas. Composite back to front by module and part order, or give every part a unique integer `z_index` with no interleaving between modules. Require each independent still PNG/WebP source to contain visible pixels and transparency. Supply ordered isolated proofs, exploded layout, at least one composite and a native view. Check overlap at extremes of motion. Keep diagnostic marks off export layers.
- For `mode: 3d`, supply a standalone local GLB per part, identity transforms, metres, X width, Y root to tip, Z depth. Store placement separately. Sample at least root (0), middle and tip (1) in increasing normalized Y order, adding stations at shape changes. Record positive full extents in mm, allowing zero at a pointed endpoint. Give `constant_section_reason` when measured depth varies by at most 2% of maximum depth. Compare each declared extent against triangle intersections within 2% of the measurement or 0.05 mm, whichever is larger. Review wall gauge, holes, left/right edges, curvature and offsets separately from bounding extents.

- A role containing `blade` requires `edge` set to `left`, `right` or `both`. Other roles can opt in by declaring `edge`. Measure depth at 5% and/or 95% of each interior section width. Default maximum edge depth is 50% of that section’s depth. For a different design, declare `edge_max_ratio` strictly between 0 and 1 with `edge_ratio_reason`. Inspect the actual bevel and cutting edge against the design separately.

### 2D assembly replay

1. Build each 2D modular asset in a fresh graph-relative directory, for example `build-01/`. Use the [lab compositor](../../skills-lab/darking-saga/srpg-concept-previs/SKILL.md#2d-assembly-replay) with `node <compositor> --graph <asset-dir>/assembly_graph.json --out-dir <asset-dir>/build-01`. Preserve `modules/<module_id>.png`, `assembled.png` and `provenance.json` together inside that directory.
2. Point `evidence.assembled_views` at the actual composite, for example `["build-01/assembled.png"]`. Complete the isolated, exploded and native views. Before submitting art, repeat the build command with `--verify` using the same graph and output directory. Require exit code zero and `verified: true`. Record the command, receipt path and replay result in the handoff. A changed source or layout requires a fresh build and replay. Missing replay holds submission.
3. Inspect the component sources, module renders and final game view separately. Replay proves byte reproducibility. The graph checker reports `structuralOnly: true` and `visualReview: "NOT_ASSESSED"`. Record a separate visual verdict.

## 3. Shape each part

| Family | Independent construction and inspection |
|---|---|
| Sword | Build blade, guard, grip and pommel separately. Loft root, middle, pre-tip and tip. Inspect spine, fuller, both bevels, cutting edges and distal taper. Fit tang, guard slot and oval grip. |
| Gun | Shape receiver, barrel, trigger, guard and grip independently. Inspect bore, barrel wall, trigger gap, grip rake and contact. Keep moving parts clear throughout travel. |
| Polearm or bow | Match head socket to shaft diameter. Test collars and hand spacing. Vary bow limb section from riser to nock and verify string clearance under draw. |
| Armor and props | Shape each shell around its wearer or contents. Distinguish outer depth from wall gauge. Check rolled rims, hinge travel, inner clearance and strap routing. |
| Characters and organic forms | Use anatomical landmarks and local sections through masses and joints. Preserve continuous deforming skin. Fit hair, garment panels, shells or branching growth separately. Test bending, twist and contact on the real rig. |

Choose dimensions from the brief. Refuse uniform inflation, global thickness multipliers and projected slabs for complex parts. Justify deliberate constant sections such as flat stock or round shafts. Measure curved pieces in local frames as well as the exported axes.

## 4. Assemble and verify

1. Run `node .agent/tools/check-modular-assembly.mjs --graph <path> --inputs-only` before composition. Inspect isolated sources in graph order. Assemble modules, explode them, remove and reinstall each part. Verify hidden surfaces, shell clearance, socket orientation and silhouette after restoration. Record intentional overlaps.
2. For 3D, match projection, actual yaw, pitch, scale, framing and light before comparison. Save front, side, back and three-quarter renders. Inspect neutral clay first, then final shading with emission off and on. Check designed negative spaces and characteristic details independently of silhouette overlap.
3. Save PNG/WebP proof files and link the native gameplay view. Include source and export hashes, camera settings and reviewer findings. Run `node .agent/tools/check-modular-assembly.mjs --graph <path>` from the workspace. Use distinct proof files. For 3D, name the runtime file `<asset_id>.glb`. Set top-level `runtime_sha256` to the lowercase digest of the final GLB and add `--runtime <path.glb>` for the baked 3D export. Inspect the proof content manually even when structural checks pass.
4. For 3D, reopen the bake, compare against the source, test motion and inspect UV coverage, normals and seams. Record triangles, primitives, materials and measured engine draw calls separately. For both modes, register source, license, AI disclosure and token IDs in `<asset_root>/asset-manifest.json`. Apply the art department gate. Any missing required evidence yields `NOT_ASSESSED` and holds the batch.
