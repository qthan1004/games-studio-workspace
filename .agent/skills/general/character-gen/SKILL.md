---
name: character-gen
version: "1.2.0"
released: "2026-12-31"
description: >
  Engine-agnostic character and creature production pipeline covering sourced open-license
  rigs, provider-neutral multi-angle synthesis, and Reference-Fit modeling under the
  Master -> Optimize lifecycle. Supports humanoid and non-humanoid/quadruped rigs.
  Not for core physics code (use engineer) or weapon/prop graphs alone (use modular-asset-gen).
---

# Character & Creature Production (`Master -> Optimize`)

Produce consistent, art-directed characters and creatures (never crude primitive approximations when stylized or realistic craft is expected) for **Web (`Three.js`/`PixiJS`), Godot, Unity, or Unreal**. Step-by-step capture, fitting, replay, and binding live in the [character workflow](../../../workflows/multi-view-character.md).

## Phase Rules & Design Setup

Lock palette, material slots, ink, and any optional stylized-character ramps in `data/design-tokens.json` via [design-system](../design-system/SKILL.md) and `STYLE_ANCHOR.md`. Plan hair, attire, armor, harness, and gear as independent components via [modular-asset-gen](../modular-asset-gen/SKILL.md) and the [assembly workflow](../../../workflows/modular-asset-assembly.md).

- **`phase: master` (Quality Only, Zero Caps):** Choose tracks and bases by art-direction fit, license clarity, silhouette, and deformation quality — **not** by triangle cap. Measure and report `tris`, `materials`, `bones`, `morphs`, and `draw_calls`. Lock the early-structure items from [modular-asset-gen](../modular-asset-gen/SKILL.md) (deformation loops, bone/socket names and axes, face UV keeping UV-offset and blendshape options open, material slot scheme, functional part split).
- **`phase: optimize` (Derived From `master_ref`):** Select runtime base complexity, retopology/LODs, baked `Normal`/`AO`/`Curvature`, texture atlases, weight-influence caps, approved hidden-skin culling, and facial runtime choice (UV-offset atlas vs small blendshape whitelist) from **engine measurements in project `registry.yaml`**.

## Production Tracks (Master Phase)

1. **Track A — Sourced Open-License Rig/Model + Retargeted Animation:** Import verified open-license (`CC0`, `CC-BY`, `MIT`) skeletal rigs matching the project's sourcing policy; record URL, separate code/data licenses, attribution, and hashes in `<asset_root>/asset-manifest.json`. Retarget canonical clips (`idle`, `walk`, `run`, `interact`, `rest`) onto the engine bone map.
2. **Track B — Provider-Neutral Multi-Angle Synthesis:** Using any approved image-generation provider (e.g., `image-generator`, local diffusion, or licensed API tools — provider names are examples only), lock a canonical front face/head anchor before multi-angle head views, then a front full-body anchor before multi-angle body views (see [character workflow](../../../workflows/multi-view-character.md) for the exact step sequence).
3. **Track C — Reference-Fit Construction:** Method-only iterative fitting (low-resolution cage -> subdivide -> refit -> layered independent parts -> multi-angle + hidden-skin + hair-root checks) with `observations` / `edit` / `solved-fit` file separation and byte-identical replay (steps in [character workflow](../../../workflows/multi-view-character.md)).
4. **Track D — External Parametric Base Evaluation:** Evaluate an authorized parametric base solely for clean-room method, joint mapping, and expression coverage after verifying separate code vs data licenses. Defer runtime triangle-budget filtering to `phase: optimize`.

## Non-Humanoid & Quadruped Branch

For quadrupeds, winged beasts, or other non-humanoid creatures, do **not** reuse humanoid proportions, biped face assumptions, or humanoid bone maps. Define species-specific anatomical landmarks, spine/neck/tail/jaw deformation loops, gait cycle clips, and paw/hoof/claw ground contact checks. Model collars, harnesses, saddles, armor plates, and tags as independent modular parts fitted around fur/skin clearance.

## Engine-Agnostic Integration Contract

| Target Engine | 3D Rig / Model Track | Multi-Angle 2D/2.5D Track |
|---|---|---|
| **Web (`Three.js` / `PixiJS`)** | `GLTFLoader` (`.glb`) + `AnimationMixer` (or project-approved avatar format plugin) | Camera-yaw-indexed billboard/sprite sheets or UV-projected toon textures |
| **Godot 4** | `.glb` `Node3D` + `AnimationTree` bone retarget (or project-approved avatar plugin) | `AnimatedSprite3D` / `SpriteFrames` indexed by `wrapi(yaw_sector)` |
| **Unity** | `.fbx`/`.glb` `Humanoid`/`Generic` Avatar + `AnimatorController` | `SpriteLibraryAsset` + directional `BlendTree` |
| **Unreal 5** | `SkeletalMesh` + `IK Retargeter` + `AnimBlueprint` | `PaperZD` multi-directional `AnimSequence` flipbooks |

## Mandatory Asset QA

- **Clean Alpha & Identity:** Real RGBA transparency (no baked checkerboards, cropped tips, or UI text); compare `45°`, `90°`, and `180°` views against the `0°` anchor for asymmetric details.
- **Real Deformation & Reopen Check:** Inspect the **exported** asset in the target importer (and fresh reopen for `.glb`) for material colors, reported tris, custom properties, required sockets/parents, weight sums/limits, constraints, morphs, garment clearance, and foot-drift on a real clip (plus a deliberately slipped negative test).
- **Master Review Gates:** Qualify appearance with isolated/exploded views, neutral clay, lighting checks, blind A/B judge, and non-regression before batching (see [assembly workflow](../../../workflows/modular-asset-assembly.md)).

## Gotchas

- **Animating straight from text prompts without a locked multi-angle turnaround.** Causes identity drift across camera yaw and poses.
- **Choosing or rejecting Master bases by triangle budget.** Budget-based base selection belongs in `phase: optimize`, after quality and deformation are proven.
- **Forcing humanoid rigs or primitive tubes onto styled characters or quadrupeds.** Use real rigged models, Reference-Fit cages, or species-appropriate skeletal templates.
