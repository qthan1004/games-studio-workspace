---
name: modular-asset-gen
version: "1.0.0"
released: "2026-12-25"
description: >
  Enforces Bottom-Up modular asset production (Layer 0 Tokens -> Icon/Seed -> Atomic Material
  Parts -> Sub-Assembly Modules -> Complete 2D/3D Assets) for weapons, armor, props, and
  characters, banning retroactive Whole -> Split carving. Not for defining color/material
  tokens (use design-system) or gameplay physics (use engineer).
---

# Bottom-Up Modular Asset Production (`2D -> 3D`)

Produce reusable, kitbash-ready weapons, armor, props, and characters strictly **bottom-up** from token-bound parts to consolidated runtime assets. Follow [`../../../workflows/modular-asset-assembly.md`](../../../workflows/modular-asset-assembly.md) for directory layout, `assembly_graph.json`, and step checklists.

## Bottom-Up Direction Law (Ban `Whole -> Retroactive Split`)

Permanently ban generating a flattened whole painting or monolithic 3D mesh and carving parts afterward via color thresholds or masks (which bites shared ink borders, leaves missing occluded geometry, and punches alpha holes). Build strictly in one direction:

1. **Layer 0 (`Visual Design System`):** Bind every part to a `token_id` in `data/design-tokens.json` ([`../design-system/SKILL.md`](../design-system/SKILL.md)).
2. **Tier 0 (`Icon / Seed -> assembly_graph.json`):** From the approved icon seed or A-pose mannequin, lock normalized proportions, bounding boxes (`bbox_norm`), `anchors`/`sockets`, draw order (`z_index`), and Material BOM before generating parts.
3. **Tier 1 (`Token-Bound Atomic Material Parts`):**
   - Generate each **single-material** part independently on a **high-contrast keyable backdrop** (never a dark backdrop close to dark iron/steel).
   - Require closed ink outlines and **`15-30px` hidden overlap bleed** (`0` occlusion gaps when layered).
   - Generate emissive/crystal cores as standalone parts rather than threshold-cutting finished art.
   - Run per-part `RGBA` alpha + `CIELAB ΔE / HSV` QA immediately upon generation.
4. **Tier 2 (`Sub-Assembly Modules`):**
   - Composite validated Tier-1 parts into reusable functional modules (`mod_head`, `mod_guard`, `mod_haft`; or `mod_torso`, `mod_pauldron_l/r`, `mod_head_hair`) for cross-grade kitbashing.
   - Anchor multi-angle plates (`0°/90°/180°/45°`) to the locked reference and verify in a **`4`-angle Lookdev** check before final assembly.
5. **Tier 3 (`Assembled 2D & Consolidated 3D`):**
   - **2D:** Composite Tier-2 modules strictly by `assembly_graph.json` draw order and sockets.
   - **3D Hard vs. Soft Split:** Use a verified `CC0` humanoid base + `6-8` soft rigged archetype bodies preserving **`3` joint loops** at shoulders/elbows/knees; attach hair, helmets, pauldrons, belts, shields, and weapons as **rigid bone-socket props**.
   - **3D Symmetry & Mesh Clean:** Build symmetric parts via **`1/2-1/4` modeling + `Mirror (X/Y)` + `Limited Dissolve (3°-5°)` + `Mark Sharp` + `Weighted Normal`** to hit tris budgets cleanly.
   - **Source vs. Runtime Split:** Keep layered editable sources in `assets_source/<category>/<asset_id>/`; **consolidate and bake runtime `.glb` exports to `<= 1-2` draw calls (`Opaque` + `Emissive/Alpha`)** in `<asset_root>/`.

## Solo-Dev Granularity Caps & 1-Slice Gate

- **Split Rule:** Split **only** at material changes, layer occlusions, or bone joints (`3-6` parts -> `2-3` modules for weapons/props; `8-14` parts -> `4-6` modules for characters/armor). Model simple straight shafts, handles, or bowstrings directly in 3D instead of AI-generating them.
- **1-Slice Proof Gate:** Validate **`1` complete end-to-end slice** (`Part -> Module -> Assembled -> Lookdev`) before batching a full set.
- Coordinate with [`../character-gen/SKILL.md`](../character-gen/SKILL.md) for `1 -> 10..20` multi-angle character plates and [`../../roles/art-audio/SKILL.md`](../../roles/art-audio/SKILL.md) for binary/manifest checks.

## Gotchas

- **Retroactive `Whole -> Split` carving.** Threshold-cutting finished art destroys outlines and hidden joints; always generate Tier-1 parts independently.
- **Dark studio backdrops punching holes inside dark steel.** Key dark metals against high-contrast neutral/chroma backdrops, never near-black studios.
- **Over-splitting rivets, buckles, or trim.** Respect solo-dev part caps (`3-6` weapons/props, `8-14` characters/armor); keep micro-details inside textures or baked normal/AO maps.
- **Exporting unmerged `10`-material hierarchies straight to `<asset_root>/`.** Always bake/atlas consolidated `.glb` assets down to `<= 1-2` draw calls for runtime.
