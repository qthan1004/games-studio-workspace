---
name: srpg-concept-previs
version: "0.6.0"
released: "2026-12-28"
description: >
  Stage 1 technical concept and 3D/2.5D-ready pre-visualization blueprinting for Osterra
  Chronicles: Darking Saga across 4 asset lanes: Western Seinen Dark-Fantasy 2D character
  turnarounds (1 -> 10..20 angles), orthographic weapon/relic sheets with locked Grip Pivot
  (0,0,0), 2.0m x 2.0m tactical grid blockouts, and 3-phase VFX choreography storyboards.
  Not for 3D Blender mesh remodeling or retopology (use blender-3d-modeler) or Unity C#
  gameplay logic (use unity-urp-srpg).
---

# SRPG Stage-1 Concept & Pre-Visualization (`Osterra Chronicles: Darking Saga`)

> **Experimental Lab Status (`v0.6.0`):** Isolated inside [`../README.md`](../README.md) (`Artist-lab/skills-lab/darking-saga/`) and **never loaded by default**. Route here only for Stage 1 blueprinting (`designer`, `art-audio`, `level`), compile briefs deterministically via [scripts/build-concept-brief.mjs](scripts/build-concept-brief.mjs) + [references/character-visual-taxonomy.json](references/character-visual-taxonomy.json), and lock `Gothic MToon 60-30-10` value blocks before Stage 2 production.

## Hard Tool Routing Matrix (Zero VTuber / Moe Drift)

**Reject VTuber/moe avatar makers and modern casual stock outfits.** `Osterra Chronicles: Darking Saga` requires **Western Seinen Dark-Fantasy** grit (weathered veteran faces, squared jaws, scars, layered armor, tattered cloaks) authored via `Nano Banana` (`image-generator`) multi-angle concept sheets:

| Lane | Asset Scope | Stage 1 Pre-Vis Output | Stage 2 Production Track |
|---|---|---|---|
| **1. Characters** | `36` Playables, Humanoid Bosses/Troops, Beasts/Seraphim | `Nano Banana` (`1 -> 10..20` Face & Body turnaround, `Seinen Dark-Fantasy` + RGBA) | **Track A (3D):** `MPFB2` Base + Part-by-Part `Hunyuan3D-2mv / Meshy` -> `Blender 5.3` (`RIG-01..07 (7 Master Rigs)`)<br>**Track B (2.5D):** Cutout/Spine 2D sprites over `2.0m` 3D grid |
| **2. Weapons & Relics** | `22 Subtypes` (`Grade I–V`), Shields | Orthographic `Front / Side / Top` sheet (`#E8ECEF` + RGBA) | `TRELLIS 2` / hard-surface `bpy` (`Planar Decimate`, `Grip Pivot 0,0,0`) |
| **3. Environments** | `7 Nations` Biomes & `2.0m` Grid Kits | `38°` Isometric Moodboard + `2.0m × 2.0m` Blockout Sheet | Modular Blender `5.3` `2.0m` Kit + `Poly Haven CC0` (`1k–2k`) |
| **4. Skill VFX & Arts** | Class Arts, `Reinhart` Chain, `36` Ultimates | `3-Phase` Frame/ms Storyboard + Carrier Mesh Callouts | `3D VFX Carrier Meshes` + `Master Rig Clip Slicing` (`7 Master Rigs`) |

## 4-Lane Deterministic Blueprint Contract

Follow the [assembly graph](../../../../.agent/workflows/modular-asset-assembly.md) for every physical component. Establish independent functional sources and hidden mating surfaces before composing sheets. Separate material regions from the component list. Specify local root, middle and end sections with width, thickness, profile and intended taper. Include isolated front, side, rear and three-quarter plates, socket orientation, exploded fit and native-scale review. Keep registration marks on guides. A compiled brief verifies instructions only. Stage 2 remains ON HOLD.

### Lane 1 — Characters (`Seinen Turnaround + Macro Part Callouts`)

1. **Two-Stage Hero Anchor Lock, Clean Base & Surgical Edit Rule (`Nano Banana`):**
   - **Surgical Edit Lock:** Change ONLY what the Director explicitly requested; NEVER alter previously approved locked details (crest shape, face, cloak pin) across revisions, and save independently authored `Part Anchors` of approved props.
   - **Clean VFX-Free Base:** NEVER bake glowing eye flares, lightning, or eyepatch smoke onto base Hero Anchors or turnarounds (`Lane 4` handles VFX in-engine). Keep heraldic lapel pins small (`~1/2` cloak-clasp scale).
   - **Face First (`0°`):** Lock `1` straight-on adult face (`18–62`), squared/angular veteran jawline, weathered skin, exact scar/eyepatch side, and hair silhouette on flat `#E8ECEF`.
   - **Body Second (`9:16` Anti-Trace Rule):** Condition Full-Body generation **ONLY on the locked close-up Face Anchor** (NEVER re-trace a cramped full-body image). Enforce heroic veteran stature (`1:7.8–8.2`, compact head `~1/8` height, broad athletic shoulders `~2.7–3.0×` head width). **STOP for Director confirm** on `0°` Face + Full-Body before running batches.
2. **Character, Age & Asymmetry-Driven View Count + Part Callouts:**
   - **Tier 1 (Symmetrical Troopers / `14` Shared Armor Bodies):** `3–4` views (`0°, 45°, 90°, 180°`) + `1` weapon sheet.
   - **Tier 2 (Asymmetric Heroes, e.g. `#13 Richard` — never mirror):** `6` Full-Body (`0°` + `5` post-confirm: `45°, 90°, 180°, 225°, 270°`) + `3` Head (`45°, 90°, 180°` strap/nape) + **`2` Zoomed Part Callout Sheets** (`Weapon + Scabbard` ortho & `Crest Pin / Pauldron / Eyepatch / Vambrace / Boots` macro sheets so 3D never blurs).
   - **Tier 3 (Multi-Wing / Colossal Bosses, e.g. `Abaddon`):** `10–12` views (incl. `38°` tactical pitch) + `2–3` Part/Wing Callout sheets. **Track B (`2.5D / HD-2D`):** `4` diagonal views (`Front/Back 3/4 L/R`) + `6` expressions.
3. **Modular Split (`Base Body + Swappable Material + Hand_R_Socket`):**
   - **Layer A (`Head, Hair, Scars`):** Asymmetric silhouette readable at `38°` zoom.
   - **Layer B (`Empty-Handed 3 FrameCon Base Bodies + Swappable Material Atlases`):** Concept sheets may pose signature weapons for mood, but final production bodies stay empty-handed (`Slender 4–6` `[1:7]`, `Athletic 7–9` `[1:7.5–8.0]`, `Heavy Vanguard 10–14` `[1:8]`) with `14` shared armor bodies & swappable nation/class materials; detached weapons snap to `Hand_R_Socket` (`Grip Pivot 0,0,0`).
   - **Layer C (`Detached Sharp Multi-View Part Inputs for 3D`):** **NEVER** treat full-body dressed turnarounds as a single monolithic 3D input (fuses arms/cape and melts faces). Full-body `0° / 4A` is for **overall proportion & assembly reference ONLY**; author **simple, razor-sharp multi-view isolated part sheets** (`Head + Hair` isolated cleanly from collar/cloak across angles, plus separate `Coat`, `Cape`, `3A` Weapon/Scabbard, and `3B` Pauldron/Crest/Eyepatch/Vambrace/Boot sheets) so Image-to-3D reconstructs clean parts one by one.
4. **Flat `Gothic MToon 60-30-10` & `6` Expressions (`AV Bar` & Cut-In):**
   - Pin **`60%` dark iron/cloth** (`2-Step Crisp Cel-Shade`, `Shade Toony = 0.88`, `48°` key) : **`30%` heraldry** : **`10%` `Aether` HDR**, plus **`neutral, determined_cutin, wounded_convalescent, fuming_ff_hit, camp_relax_warm, psych_shift_bark`**.

### Lane 2 — Weapons & Relics (`22 Subtypes`, `Grade I–V`)

- **Orthographic Sheet & Alpha:** Deliver aligned **`Front / Side / Top`** views on flat neutral **`#E8ECEF`** plus clean **RGBA alpha** cutouts (`BC7` multiples of `4`).
- **Locked `Grip Pivot (0, 0, 0)` & Real-Meter Scale:** On a separate registration guide only, stamp a red `#FF0000` crosshair at the right-hand grip center (`+Z` tip forward, `+Y` blade edge up) calibrated to **`1 Tile = 2.0m`** (`0.45m` `Stiletto` to `2.35m` `Heavy Lance / Halberd`).
- **`Swift` vs. `Peerless` Silhouette Polarity:** **`Swift`** (`Dagger, Rapier, Single Sword, Repeater Crossbow`) = slender, hilt-weighted; **`Peerless`** (`Greatsword, War Axe, Warhammer, Halberd, Heavy Lance, Greatbow, Aether Rifle`) = thick, tip-heavy armor-breaker (`2.2x–3.0x` wider head).

### Lane 3 — Environments & Grid Tiles (`7 Nations`)

- **Moodboard + `2.0m × 2.0m` Modular Blockout Sheet:** Pair a **`38°` isometric** biome moodboard (`FOV = 24°`, `4` `90°` yaw snaps, nation `60-30-10` palette) with blockouts for `8` modular kit pieces (`Floor_Fill`, `Floor_Edge`, `Floor_Corner`, `Ramp_Step`, `Half_Cover_Wall`, `Full_Cover_Pillar`, `Choke_Gate_Arch`, `Reinforcement_Hatch`).
- **Tactical Grid Rules:** **`>= 1.4m × 1.4m` flat walkable center**, **`ΔY = 1.0m` steps**, **`2–3 Tile` (`4.0m–6.0m`) Choke Gates + `4×4` Pocket Bays** for `[FF: ON]` safety, **`1.0m Half Cover`** vs. **`2.8m Full LoS Pillar`**, and `1-Cycle` pre-warned spawn rings.

### Lane 4 — Skill VFX & Special Choreography (`3-Phase Storyboard`)

- **`60 FPS` Budgets & `Master Rig Clip Slicing`:** Specify **`Wind-up / Telegraph` -> `Active / Contact` (`contact_frame_ms`) -> `Recovery`**: `Swift <= 0.60s` (`40 ms` hit-stop), `Peerless <= 1.00s` (`80 ms` hit-stop), `Apex <= 1.50s` (`Hit-Stop <= 120 ms`, `<= 3 flashes/s`). Storyboard `Tier 3` (`84–90 frames`) and mark clip slices for `Tier 2` (`~0.80s`) and `Tier 1` (`~0.50s`).
- **Ground Telegraph Priority & `Zero Impact Occlusion`:** **`Gold Sanctuary`** > **`Crimson [FF: ON]`** (`1.5 Hz` double-pulse) > **`Amber / Azure` Spawn Ring** > **`Azure [FF: OFF]`**; Phase 2 impact opens to a **`35°–45°` diagonal two-shot** with *HSR*-style `Dithered Grid-Dissolve + Faint Silhouette Contour` on foreground pillars.
- **`Reinhart` Bloodline (`#13 Richard` `Double Slash -> Triple Edge -> Astra`):** `25% Vignette Dim` + vanish-step + `2 / 3 / 5` Z-shaped spatial rifts + `1 / 2 / 4` ghost clones + `1` true body bursting radially (`180° / 120° / 72°`).

## Deterministic Brief Compiler & Lab Pause Gates

- **Single Source of Truth (`5-Axis Taxonomy` + `60-30-10` Palettes):** Query character view budgets and step-locked briefs from [references/character-visual-taxonomy.json](references/character-visual-taxonomy.json) before invoking `image-generator`:
  ```bash
  node Artist-lab/skills-lab/darking-saga/srpg-concept-previs/scripts/build-concept-brief.mjs --validate
  node Artist-lab/skills-lab/darking-saga/srpg-concept-previs/scripts/build-concept-brief.mjs --list
  node Artist-lab/skills-lab/darking-saga/srpg-concept-previs/scripts/build-concept-brief.mjs --id char_13_richard_reinhart --step 3a_weapon
  ```
- **Lab Step-by-Step `[PAUSE CHECK]` Rules (`1/`–`8/`):** Stop for Director review after each step (`1_face` -> `2_fullbody` -> `3a_weapon` / `3b_props` -> `4_turnaround` -> `5_material_swap`). **One-Call-Per-Sheet Gate:** return immediately after `1` single `generate_image` call per sheet (never burn extra unasked refinement calls). **Lock-When-Balanced & Surgical Head-Graft:** once a `2_fullbody` silhouette is tall & balanced, lock it immediately; swap faces via `Image 1 = Locked Body + Image 2 = Revised Face` (`ImagePaths` order locks body silhouette).
- **Medieval Living Skin & Part Anchors:** Enforce rugged medieval hair (no modern salon slick-back) while preserving healthy living sun-tanned skin tones (never over-desaturate into undead grey-green); pass independently authored `Part Anchors` for `1/2`-scale crests without triggering `Full-Body Pixel-Lock`. On `HTTP 503`, close subagents cleanly (`0` active) and never spam retries.

## 2D assembly replay

Use the [lab compositor](../../../Osterra-Artist-Workflow-Lab/bench_01_lookdev_loop/run_modular_weapon_slice.mjs) with a completed 2D graph and isolated components. Run `node <compositor> --graph <path> --out-dir <new-directory>` and repeat with `--verify` against the same output. For each graph, keep a separate build directory beside it, for example `build-01/`. Require `verified: true` before submission. Attach the verified build’s `provenance.json` path and replay result to the handoff. Inspect the resulting modules and composite according to the [review workflow](../../../../.agent/workflows/modular-asset-assembly.md#2d-assembly-replay). Legacy segmentation is diagnostic only.

## Stage 1 -> Stage 2 Hand-off Gate

- Package clean RGBA `PNG` turnaround sheets (multiples of `4`), `6` portrait expressions, and SHA-256 provenance entries (`Nano Banana` / `CC0`) into `data/assets/asset-manifest.json` for review while `blender-3d-modeler` remains ON HOLD.

## Gotchas

- **Batching before Hero confirm, or feeding full-body turnarounds as a single 3D chunk.** Always lock clean `0°` Face + Full-Body first (for proportion/assembly only), keep VFX in `Lane 4`, and deliver crisp, isolated multi-view part sheets (`Head + Hair`, `Coat`, `Cape`, `3A`, `3B`) for 3D reconstruction.
- **Re-tracing narrow full-body refs or oversized chest badges.** Condition full-body `9:16` renders ONLY on the close-up Face Anchor so shoulders stay `2.7–3.0×` head width (`1:8`), and size chest crests to small lapel pins.
