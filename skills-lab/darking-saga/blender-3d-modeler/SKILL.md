---
name: blender-3d-modeler
version: "0.8.0"
released: "2026-12-28"
description: >
  Executes Stage-2 Blender 5.3+ 3D modeling using the Universal 5-Stage LEGO Heavy-First
  Workflow: component planning & manifest audit, heavy high-poly per-piece generation (Tripo
  v3.1 HD + precision Quad/Curve/SubD), 1:1 per-piece match loops, schema-driven LEGO
  assembly, and deferred LOD/Atlas Unity QA for 48-unit 60 FPS battles. Not for 2D concepts
  (use srpg-concept-previs) or C#.
---

# Stage-2 Blender 3D Modeler & Tech-Art Pipeline (`Osterra Chronicles: Darking Saga`)

> **Status (`v0.8.0` — ON HOLD):** Paused by Director decision on `2026-12-03`. Keep Stage-1 `srpg-concept-previs` active; do NOT execute or promote this 3D modeling skill until explicitly reopened.

Convert locked Stage-1 Seinen blueprints (`srpg-concept-previs`) into `URP SRP Batcher`-ready `.glb` / `.fbx` assets sustaining **48 active units at 60 FPS** on **`11 Master Rigs`** (`9–12` ceiling). *(Skip character 3D if using Track B `2.5D Spine`.)*

## Verified Production Stack (RTX `5060 Ti 16GB`, Zero C++ Compile)

- **Blender `5.3.0+` (`Cycles OPTIX` GPU, `AgX`, `CorrectiveSmooth`) + `blender-mcp v1.0.2`:** Live TCP `localhost:9876` + headless `"<BLENDER_EXE>" --background`.
- **Tripo Studio MCP (`tripo_image_to_model` `hd v3.1`):** Primary high-poly sculpted piece generator (`detailed`, 4K texture). **Mandatory `-90°` `+Z` import axis rule:** raw Tripo `.glb` exports face `+X` (`Front = +X`, `Back = -X`, `Right = -Y`, `Left = +Y`), so rotate `-90°` on `+Z` upon import to align with Blender/Studio `-Y` Front, `+Z` Up.
- **Stylized Seinen NPR Shader:** `Shadow-Ray Bypassed Backfacing Ink Outline` (`Light Path -> Is Shadow Ray -> Transparent` so outlines never cast self-shadows) paired with `CorrectiveSmooth` and `2-Step Cel-Shade`.
- **Local Fallback & Base Tools:**
  - `Hunyuan3D-2mv` (`<HUNYUAN3D_VENV>`, Python `3.11.18`, `torch cu128`, **pinned `transformers==4.48.3 diffusers==0.32.2 huggingface-hub==0.28.1`** — `transformers>=5` breaks DINOv2 keys) via [scripts/run-hy3d2mv.py](scripts/run-hy3d2mv.py) at `--octree 256 --chunks 8000`.
  - `MPFB2` (`bl_ext.blender_org.mpfb`) reusable base rig library (`library/bases/BASE_MPFB_<Frame>.blend`, `use_deform_preserve_volume = True`) if used for body rigging.
  - `Poly Haven 1k-2k CC0` for environment/PBR reference textures; [scripts/qa_unity_export.py](scripts/qa_unity_export.py) (`v0.2.0`) for export QA.

## Single-Live-Agent, Clean-Slate & Naming Rules

1. **At Most `1` Live MCP Agent:** Connect **only `1` live agent** to `blender-mcp` (`localhost:9876`); run heavy cleanup/QA in parallel via headless `--background` CLI.
2. **Hard Ban on Monolithic Dressed Blobs & Stale 3D Artifacts:** Never feed a dressed full-body sheet into 3D AI as one blob, and never reuse failed 3D test meshes (`MPFB2` plastic heads, `bmesh` hair tubes, botched kitbashes). Locked Stage-1 2D Concept Sheets (`4A`, `3A`, `3B`, `Hair 4-View`, `Face Anchor`) remain authoritative.
3. **Naming & Provenance:** Enforce `ARM_`, `SM_BASE_`, `SM_PART_`, `SM_CHR_`, `SM_PROP_`, `SM_WPN_`, `MAT_`, `TEX_`, `Socket_`, tracking parts/materials/layouts in `manifests/<asset_id>_lego.json` and license provenance in `data/assets/asset-manifest.json`.

## Universal 5-Stage LEGO Heavy-First Workflow

Applies uniformly to **Characters/Monsters**, **Weapons/Props**, **Architectures/Environments**, and **Modular Trees/Foliage** (roots, trunks, major boughs, twigs, canopy clusters, moss/rocks):

1. **2D Inspection, component planning & Feasibility Audit:**
   - Inspect locked Stage-1 sheets (`4A`, `3A`, `3B`, `Hair 4-View`, `Face Anchor`) and apply cross-sheet reconciliation rules (e.g., `Hair 4-View` + `Medieval v5` strand flow paired with `4A` compact `~6–8 cm` nape tail & strap wrap).
   - Follow the [assembly graph](../../../.agent/workflows/modular-asset-assembly.md). Define each component by function and fit. Preserve independent sources, complete contacts and local section profiles. Share materials across pieces as needed. Reject cut-up masters and uniform extrusion of assembled outlines.
   - Lock the plan in `manifests/<asset_id>_lego.json` (`parts[]`, `materialSchema`, `layoutSchema`, initial `status: "pending"`).
2. **Heavy High-Poly Per-Piece Generation:**
   - Build **one piece at a time** at full **Heavy High-Poly Master** resolution (`Tripo v3.1 HD` for sculpted organic parts; precision `Quad/Curve/SubD` modeling for straps, buckles, rings, blades, trims).
   - **Never decimate prematurely** during piece construction; preserve crisp silhouette, bevels, and smooth shading first.
3. **1:1 Per-Piece Match & Redo Loop:**
   - Render the isolated high-poly piece from the exact orthographic/reference angles of its independently authored 2D sheet (`0°`, `90°`, `180°`, `270°` as applicable).
   - Compare `1:1` against the 2D reference. If misaligned, malformed, or muddy, **redo/fix that piece immediately** and re-render; advance only once `status == "matched"`.
4. **Schema-Driven LEGO Assembly (`High-Poly Master`):**
   - Only when **100% of pieces** reach `"matched"`, mount them automatically via `layoutSchema` (`coordinateConvention`, `surface_offset_mm`, bone-parented `Socket_*` empties, `keepOutZones`) into a **High-Poly Complete Master `.blend`** (`scale == (1,1,1)`, `-Y` Front, `+Z` Up).
   - Measure local width, depth, bevels, wall thickness and taper on real sections. Test grip and socket fit. Remove each piece, inspect hidden contacts and restore it. Review exploded, clay, emission-off and final three-quarter views plus native gameplay scale.
   - Verify full multi-angle renders (`0° / 90° / 180° / 270°`) and NPR ink-outline continuity before touching triangle counts.
5. **Deferred Performance Normalization & Unity QA:**
   - After High-Poly Master sign-off, run Quad retopo / decimate (`tripo_smart_low_poly_model` or `QuadriFlow`), cull occluded inner faces (`no skin poke-through`), bake **`1` unified Atlas** (`Albedo` + `ORM`, `<= 15k tris` Hero / `<= 7k tris` Creep), transfer `Top <= 4` bone weights (`KDTree`), keep weapons detached at `(0,0,0)` on `Socket_Hand_R`, and pass `qa_unity_export.py v0.2.0`.

## Deterministic Export Gate (`qa_unity_export.py v0.2.0`)

```bash
"<BLENDER_EXE>" --background "exports/<hero>.blend" --python "scripts/qa_unity_export.py" -- --budget-tris 15000 --max-materials 1 --json
```
- Pass criteria: `ok == true`, `total_tris <= budget`, `material_count <= 1`, `scale == (1,1,1)`, `rotation == (0,0,0)`, `non_manifold_edges == 0`, **`unparented_sockets == []`**. Use `--ignore-studio` inside workshop `.blend` scenes.

- Independently verify required socket names and bone parents, normalized weights and actual animation contacts. Confirm post-import constraints, triangle count, primitive count, visible passes and draw calls in a Unity frame capture. Missing measurements remain `NOT_ASSESSED`.

## Gotchas

- **Tripo `.glb` Axis Offset:** Raw Tripo `.glb` imports face `+X`; always apply `-90°` rotation on `+Z` and bake transforms (`scale 1,1,1`, `-Y` Front) before manifest alignment.
- **Shadow-Ray Ink Artifact:** Without `Light Path -> Is Shadow Ray -> Transparent` in `MAT_Seinen_InkOutline`, backfacing hull shells cast black self-shadows onto faces.
- **Blender 5.3 & Hunyuan Safety:** Pin `transformers==4.48.3` in `Hunyuan3D-2`; pass `geom=..., context='VERTS' | 'FACES'` to `bmesh.ops.delete`; wrap mode switches in `try ... finally`; never call `sys.exit()` in live MCP; isolate cool rim lights (disable rig lights) for dark steel/ebony/obsidian renders.
