---
name: blender-3d-modeler
version: "0.9.0"
released: "2026-12-31"
description: >
  Executes Stage-2 Blender 5.3+ 3D modeling using the Master-to-Optimize modular pipeline:
  independent functional parts, parameterized object-family generators (`bench_05_object_family/`),
  blind A/B + non-regression quality gates in Master, and measured Optimize-phase targets
  (retopo, bake, LOD, atlas) for 48-unit 60 FPS battles. Not for 2D concepts or C#.
---

# Stage-2 Blender 3D Modeler & Tech-Art Pipeline (`Osterra Chronicles: Darking Saga`)

> **Status (`v0.9.0` — ON HOLD):** Paused by Director decision on `2026-12-03`. Keep Stage-1 `srpg-concept-previs` active; do NOT execute or promote this 3D modeling skill for production until explicitly reopened.

Convert locked Stage-1 Seinen blueprints (`srpg-concept-previs`) into `URP SRP Batcher`-ready `.glb` / `.fbx` assets sustaining **48 active units at 60 FPS** on **`7 Master Rigs`** (per Darking Saga GDD). *(Skip character 3D if using Track B `2.5D Spine`.)*

## Local Production Stack (RTX `5060 Ti 16GB`, Zero C++ Compile)

- **Blender `5.3.0+` (`EEVEE` lookdev / `Cycles` bake, `CorrectiveSmooth`) + `blender-mcp v1.0.2`:** Live TCP `localhost:9876` + headless `"<BLENDER_EXE>" --background --factory-startup`.
- **Parameterized Family Generators & Precision Modeling:** Prefer Blender Python generators (`bench_05_object_family/family_blade.py` pattern: `C0` procedural recipe -> `C1` fitted instance -> `C2` part-by-part override) and Quad/Curve/SubD modeling for straps, buckles, rings, blades, trims, and props.
- **Tripo Cloud Status:** `Tripo HD` cloud (`tripo_image_to_model` / `tripo_smart_low_poly_model`) is **`REMOVED`** in the Darking Saga GDD — do NOT use as primary.
- **Local Fallback & Base Tools (License-Checked Before Production):**
  - `Hunyuan3D-2mv` (`<HUNYUAN3D_VENV>`, Python `3.11.18`, `torch cu128`, **pinned `transformers==4.48.3 diffusers==0.32.2 huggingface-hub==0.28.1`** — `transformers>=5` breaks DINOv2 keys) via [scripts/run-hy3d2mv.py](scripts/run-hy3d2mv.py) at `--octree 256 --chunks 8000`.
  - `TripoSG` (`MIT`, local-only R&D reference; non-binding) when sculpted local priors are evaluated.
  - `MPFB2` (`bl_ext.blender_org.mpfb`) reusable base rig library (`use_deform_preserve_volume = True`) if used for body rigging.
  - `Poly Haven 1k-2k CC0` for PBR reference textures; [scripts/qa_unity_export.py](scripts/qa_unity_export.py) (`v0.2.0`) for Optimize-phase export QA.
- **Stylized Seinen NPR Shader:** `Shadow-Ray Bypassed Backfacing Ink Outline` (`Light Path -> Is Shadow Ray -> Transparent`) paired with `CorrectiveSmooth` and `2-Step Cel-Shade`.
- **Anime Head / Face / Hair R&D Router:** For stylized anime face Reference-Fit, `Face_Lab` replay, `Sections.json` lookup, and isolated head/hair NPR lab gates, route to [anime-character-3d](../../anime-character-3d/SKILL.md) while keeping general assembly/export here.

## Single-Live-Agent, Clean-Slate & Naming Rules

1. **At Most `1` Live MCP Agent:** Connect **only `1` live agent** to `blender-mcp` (`localhost:9876`); run heavy cleanup/bake/QA in parallel via headless `--background` CLI.
2. **Hard Ban on Monolithic Dressed Blobs & Stale 3D Artifacts:** Never generate dressed full-body sheets as one blob or reuse failed test meshes. Locked Stage-1 2D Concept Sheets (`4A`, `3A`, `3B`, `Hair 4-View`, `Face Anchor`) remain authoritative.
3. **Naming, Custom Props & Provenance:** Enforce `ARM_`, `SM_BASE_`, `SM_PART_`, `SM_CHR_`, `SM_PROP_`, `SM_WPN_`, `MAT_`, `TEX_`, `Socket_`. Tag objects with semantic custom properties (`family_id`, `instance_id`, `part_id`, `construction_tier`, `inferred`, `support_surface`, `pivot`) verified through GLB reopen, and track provenance in `data/assets/asset-manifest.json`.

## Pipeline Phases (`phase: master` -> `phase: optimize`)

Reference proof: `Artist-lab/Osterra-Artist-Workflow-Lab/bench_05_object_family/` (object-family prototype, contact check `<= 2 mm`, GLB reopen, non-regression, blind A/B, and Optimize-phase LOD/bake measurement).

1. **Component Planning & Assembly Graph (`phase: master`):**
   - Inspect locked Stage-1 sheets and cross-sheet rules. Follow the [assembly graph](../../../../.agent/workflows/modular-asset-assembly.md) with `assembly_graph` extension fields (`phase: "master"`, `family_id`, `generator`, `params`, `support`, `budget_mode: "report"`).
   - Decide early structure (not caps): deformation topology flow, face loops, bone/socket names + axes/scale, face UV layout supporting both UV-offset and blendshape options, material slot/mask scheme, and functional part split.
   - Author independent sources with complete hidden contacts and local section profiles; reject cut-up masters and uniform silhouette extrusion.
2. **Per-Piece Authoring (`phase: master`, No Authoring Caps):**
   - Build one functional part at a time (or instantiate a verified `family_*.py` generator) with zero performance caps. Measure and **report** `tris`, `materials`, `bones`, `morphs`, and `draw_calls: null` without failing builds.
   - Keep `budget_mode: "report"` in `audit_game_mesh.py` so topology checks (non-manifold, UV overlap, crossing shells, poles, contact gaps `<= 2 mm`) gate quality while counts remain informational.
3. **1:1 Match, Non-Regression & Blind A/B Review:**
   - Render locked orthographic/three-quarter QA views (`front_0`, `side_90`, `back_180`, `iso_45`).
   - Run `compare_lookdev.py nonregress` against the parent audit (finding counts must stay `<=` parent unless a `physical_validity` fix ID is declared) and `compare_lookdev.py blindpairs` (order-swapped A/B + identical controls) for visual judge sign-off.
4. **Assembly & Exploded Fit Check (`phase: master`):**
   - Assemble accepted parts by socket/pivot (`grip_origin`, `bottom_center`, etc.), inspect hidden contacts and exploded views, verify semantic custom properties survive `.glb` export -> reopen, and validate with `check-modular-assembly.mjs`.
5. **Optimize Phase (`phase: optimize`, From Accepted `master_ref` Only):**
   - Run Quad retopo / decimate (`QuadriFlow` or `DECIMATE`), cull occluded inner faces, bake Normal/AO/Curvature maps from Master to LOD, consolidate atlases, transfer `Top <= 4` bone weights (`KDTree`), keep weapons detached at `(0,0,0)` on `Socket_Hand_R`, and make the runtime facial choice (UV-offset atlas vs small blendshape whitelist) from measurements.
   - Apply **Optimize-phase targets from engine measurements** recorded in the project `registry.yaml` (`<= 1-2` draw calls per consolidated asset as default target). Run `--budget-mode enforce` only here with explicit targets from `registry.yaml`.

## Deterministic Export Gate (`qa_unity_export.py v0.2.0` — Optimize Phase)

```bash
"<BLENDER_EXE>" --background "exports/<asset>.blend" --python "scripts/qa_unity_export.py" -- --budget-tris <REGISTRY_OPTIMIZE_TARGET> --max-materials <REGISTRY_MAX_MATERIALS> --json
```
- Pass criteria (values pulled from project `registry.yaml` engine measurements, never hardcoded): `ok == true`, `total_tris <= <REGISTRY_OPTIMIZE_TARGET>`, `material_count <= <REGISTRY_MAX_MATERIALS>`, `scale == (1,1,1)`, `rotation == (0,0,0)`, `non_manifold_edges == 0`, `unparented_sockets == []`. Use `--ignore-studio` inside workshop `.blend` scenes.
- Independently verify socket bone parents, normalized weights, animation contacts, and Unity frame-capture draw calls/primitives. Missing measurements remain `NOT_ASSESSED`.

## Gotchas

- **Legacy Axis Rule:** If importing an older external `.glb` facing `+X`, rotate `-90°` on `+Z` and bake transforms (`scale 1,1,1`, `-Y` Front, `+Z` Up).
- **Shadow-Ray Ink Artifact:** Without `Light Path -> Is Shadow Ray -> Transparent` in `MAT_Seinen_InkOutline`, backfacing hull shells cast black self-shadows onto faces.
- **Blender 5.3 & Hunyuan Safety:** Pin `transformers==4.48.3` in `Hunyuan3D-2`; pass `geom=..., context='VERTS' | 'FACES'` to `bmesh.ops.delete`; wrap mode switches in `try ... finally`; never call `sys.exit()` in live MCP; isolate cool rim lights for dark metals.
