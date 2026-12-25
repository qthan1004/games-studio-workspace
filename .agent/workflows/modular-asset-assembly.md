---
name: modular-asset-assembly
version: "1.0.0"
released: "2026-12-25"
description: Tool-agnostic Bottom-Up modular asset assembly workflow (Layer 0 Tokens -> Tier 0 Icon/Graph -> Tier 1 Atomic Parts -> Tier 2 Modules -> Tier 3 Consolidated 2D/3D) with canonical assets_source layout, assembly_graph.json schema, and 1-slice Lookdev gate.
---

# Workflow: Bottom-Up Modular Asset Assembly (`2D -> 3D`)

Used by [`general/modular-asset-gen`](../skills/general/modular-asset-gen/SKILL.md), [`general/design-system`](../skills/general/design-system/SKILL.md), and [`roles/art-audio`](../skills/roles/art-audio/SKILL.md) to produce weapons, armor, props, and characters without retroactive splitting or runtime draw-call bloat.

## Canonical Source vs. Runtime Layout

Keep editable multi-part sources strictly inside `assets_source/` and export only consolidated runtime deliverables + manifest entries to `<asset_root>/`:

```text
assets_source/<category>/<asset_id>/
├── icon/                   # Tier 0: approved icon seed or A-pose mannequin
├── assembly_graph.json     # Tier 0: Material BOM, bbox_norm, z_index, sockets
├── 2d/
│   ├── parts/              # Tier 1: single-material parts (keyed RGBA, 15-30px bleed)
│   ├── modules/            # Tier 2: composited functional modules + 0/90/180/45 plates
│   └── assembled/          # Tier 3: layered 2D master composite
└── 3d/
    ├── parts/              # Tier 1: watertight raw part meshes
    ├── modules/            # Tier 2: Mirror X/Y + Limited Dissolve + Lookdev renders
    └── assembled/          # Tier 3: working rig/socket blend/source before runtime bake

<asset_root>/<category>/<asset_id>/
├── <asset_id>.glb          # Runtime baked export (<= 1-2 draw calls: Opaque + Emissive/Alpha)
└── <asset_id>_ui.webp      # Optional runtime 2D portrait/icon (clean RGBA alpha)
```

Register every exported runtime asset in `<asset_root>/asset-manifest.json` with `source`, `license`, `token_ids`, and `draw_calls`.

## `assembly_graph.json` Contract Schema (Project-Agnostic)

```json
{
  "asset_id": "wpn_iron_longsword_01",
  "category": "weapons",
  "parts": [
    {
      "part_id": "part_blade_core",
      "token_id": "ip_base_tokens.grades.g1.metal_primary",
      "channel_role": "G",
      "z_index": 10,
      "bbox_norm": [0.42, 0.05, 0.16, 0.65],
      "bleed_px": 24
    }
  ],
  "modules": [
    { "module_id": "mod_head", "parts": ["part_blade_core"], "socket": "socket_hand_r" }
  ],
  "sockets": [
    { "socket_id": "socket_hand_r", "bone": "Hand_R", "anchor_norm": [0.5, 0.72] }
  ]
}
```

## Step-by-Step Execution Checklist

1. **Step 0 — Layer 0 Token Lock (`data/design-tokens.json`):** Verify every planned `token_id` exists in `ip_base_tokens` or `project_override_tokens` and confirm `Channel R` (faction) stays isolated from `Channel G/B` (grade material/trim).
2. **Step 1 — Tier-0 Blueprint & Solo-Dev Cap Check:** Lock `icon/` seed or A-pose mannequin and author `assembly_graph.json`. Confirm splits occur only at material changes, layer occlusions, or bone joints (`3-6` parts -> `2-3` modules for weapons/props; `8-14` parts -> `4-6` modules for characters/armor).
3. **Step 2 — Tier-1 Single-Material Part Gen & `Alpha + CIELAB` Harness:** Generate each part on a high-contrast keyable backdrop (never near-black for dark metals), enforce closed ink outlines + `15-30px` hidden overlap bleed, keep emissive cores standalone, and verify clean `RGBA` alpha + `CIELAB ΔE / HSV` match against its `token_id`.
4. **Step 3 — Tier-2 Module Composite & `4`-Angle Lookdev:** Assemble Tier-1 parts into reusable modules (`2d/modules/`), generate reference-anchored multi-angle plates (`0°/90°/180°/45°`), and run a `4`-angle Lookdev check for silhouette and seam integrity.
5. **Step 4 — Tier-3 3D Symmetry, Hard/Soft Socket Rigging & `<= 1-2` Material Bake:** Model simple straight shafts/cylinders directly in 3D; clean symmetric meshes via `1/2-1/4` modeling + `Mirror (X/Y)` + `Limited Dissolve (3°-5°)` + `Mark Sharp` + `Weighted Normal`. Pair `CC0` humanoid + `6-8` soft archetype bodies (`3` joint loops) with rigid bone-socket props, then bake/atlas runtime `.glb` to `<= 1-2` draw calls (`Opaque` + `Emissive/Alpha`) into `<asset_root>/`.
6. **Step 5 — Single-Slice Proof Before Batch:** Complete Steps 0–4 on **`1` representative slice** (`Part -> Module -> Assembled -> Lookdev -> Runtime Bake`) and pass `dept-gate.mjs --role art-audio --require-alpha` before producing remaining batch variants.
