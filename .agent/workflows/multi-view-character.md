---
name: multi-view-character
version: "1.1.0"
released: "2026-12-28"
description: Step-by-step Nano Banana (image-generator) workflow generating 1 front face -> 10-20 multi-angle face refs and 1 front body -> 10-20 multi-angle body refs for zero-drift character consistency across any game engine.
---

# Workflow: Multi-Angle Character Synthesis (`Nano Banana` / Web Asset Pipeline)

Used by [`general/character-gen`](../skills/general/character-gen/SKILL.md) and [`roles/art-audio`](../skills/roles/art-audio/SKILL.md) whenever creating custom consistent characters or preparing directional sprites/3D reference packs.

## Directory Layout per Character

Store source reference packs in `assets_source/characters/<char-id>/` (and exported runtime-ready atlases/models in `<asset_root>/characters/<char-id>/` + `asset-manifest.json`):

```text
assets_source/characters/<char-id>/
├── 00_face_front_anchor.png          # Step 1A: Canonical 0-deg straight-on face
├── face_angles/                      # Step 1B: 10-20 directional head/face views
│   ├── face_yaw_000_pitch_00.png
│   ├── face_yaw_030_pitch_00.png ... face_yaw_330_pitch_00.png (12 yaw steps)
│   └── face_iso_pitch_plus25_*.png   # 4-8 elevated/low pitch angles
├── 01_body_front_anchor.png          # Step 2A: Canonical 0-deg full-body (locked to 00_face)
└── body_angles/                      # Step 2B: 10-20 directional full-body views
    ├── body_yaw_000_pitch_00.png ... body_yaw_330_pitch_00.png
    └── body_iso_pitch_plus25_*.png
```

## Source and assembly boundaries

Use the face and full body as identity and proportion references. Construct separate hair masses, garments, armor shells and equipment from independent briefs with their own section profiles, contact surfaces and isolated plates. Use the [assembly graph](modular-asset-assembly.md) for fit and disassembly. Preserve continuous anatomy, deformation loops and UV continuity. For quadrupeds use species-specific landmarks, gait and paw contact.

## Step-by-Step Execution

1. **Step 1A — Front Face Anchor (`00_face_front_anchor.png`):**
   - Dispatch `image-generator` (Nano Banana) for **1 straight-on (`0°` yaw, `0°` pitch) head-and-shoulders portrait** on the project’s token-bound keyable background, specifying exact anime line weight, cel-shading ramp, iris color, dual eye highlights, and hair silhouette from `STYLE_ANCHOR.md` / `art-bible.md`.
2. **Step 1B — `10–20` Multi-Angle Face Reference Pack (`face_angles/`):**
   - Passing `00_face_front_anchor.png` as the visual reference input, generate **`10–20` multi-angle head views** (`12` `30°`-step horizontal yaw angles `0°..330°` + `4–8` elevated `+25°` isometric & `-15°` pitch views, either as high-res grid sheets sliced deterministically via Node script or individual renders).
   - Verify asymmetric hair locks, glasses, ribbons, and ear/neck junctions stay consistent across every angle.
3. **Step 2A — Front Full-Body Anchor (`01_body_front_anchor.png`):**
   - Passing `00_face_front_anchor.png` + `face_angles/` as identity reference, generate **1 straight-on (`0°`) full-body standing/A-pose sheet** locking exact head-to-body ratio (e.g., `1:7` non-chibi anime), blazer/shirt/skirt/slacks tailoring, and shoes.
4. **Step 2B — `10–20` Multi-Angle Full-Body Turnaround Pack (`body_angles/`):**
   - Passing `01_body_front_anchor.png` + `face_angles/` as anchors, generate **`10–20` directional full-body views** covering full `360°` yaw + game camera pitch (`+25°` diorama angle).
5. **Step 3 — Animation & Engine Binding:**
   - **2D / 2.5D Billboards (`Web Three.js`, `PixiJS`, `Godot`, `Unity`, `Unreal`):** Generate pose frames (`idle`, `walk_1..4`, `sit_work`, `chill`) conditioned on the matching `body_angles/` direction, strip the solid key background to clean RGBA PNG/WebP, normalize foot pivot `(0.5, 1.0)`, and bind camera-relative directional angle switching (`sector = (((Math.round(((charYaw - camYaw) / TWO_PI) * N) % N) + N) % N)`).
   - **3D Models (`.vrm` / `.glb`):** Use the `10–20` turnaround pack as orthographic modeling/texture reference or pair with license-verified VRoid `.vrm` base meshes + retargeted skeletal animations.

## Optional parametric research track

1. Verify project permissions for external meshes. Pin the generator, converter and data versions together. Check release hashes. Save inputs, derived dimensions, export flags, output hash and a repeat export. Retain the full source terms and provenance for each dependency.
   - Validate the entire parameter vector together. For example, changing only `waist_cm` to 59.9 can invalidate the bust range. Report the dependency and revise the preset deliberately.
   - Hash ordered topology, UVs, joint indices and weights for each body and LOD. Record dimensions separately. Two light presets at 156.09 and 170 cm retained matching triangle, UV and weight buffers in the lab. Light and standard differed in point count. Verify correspondence for each pair before reuse and rebind whenever it changes.
2. For [anime-body v0.2.0](https://github.com/aigamedev916/anime-body/tree/v0.2.0), separate Apache-2.0 code from [model data terms](https://github.com/aigamedev916/anime-body/blob/v0.2.0/LICENSE-MODEL.ja.md). Keep data and derived models private during evaluation. Prohibit standalone redistribution or asset packs. When publishing an authorized integrated work, include the required credit and terms or URL. Check VRM permission metadata independently. Respect stricter project sourcing rules.
3. Evaluate the female base against the actual brief. Budget the imported body before hair or outer clothing. Inspect exported primitives, joints, weights, expression names and clips. A browser preview can include garments or twist behavior absent from the engine. Test GLB extras and VRM constraints after import. Use a separate suitable base for unsupported anatomy.
4. Attach an independently built sleeve at measured landmarks. Follow the [pinned garment example](https://github.com/aigamedev916/anime-body/blob/v0.2.0/web/clothes.js) for surface mapping. Bind tight regions to the body with measured offsets. Preserve free volume at loose sleeves and hems, testing gravity and sweep during motion. Mask only fully covered skin triangles and restore them on unequip. Transfer weights by joint identity, cap influences to the engine limit, then normalize each vertex to a total weight of one. Compare a second preset. Test raised shoulder, bent elbow, forearm twist and extreme pose recovery. Review simultaneous smile and blink, side gaze and face shadow rotation.
5. Record the actual clip, frame range, stance samples and world-space foot drift. Check each required socket against the expected parent, orientation and grip in motion. Inspect both the master and the optimized export for penetration and lost morphs. Hold approval when the importer, pose or performance evidence is missing.
