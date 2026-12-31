---
name: modular-asset-gen
version: "2.1.0"
released: "2026-12-31"
description: >
  Build independent functional parts, object-family generators, and verified assemblies
  in a two-phase Master -> Optimize pipeline across 2D or 3D assets. Use for local shape,
  thickness, fit, disassembly, and family generation. Not for palette definition
  (design-system) or physics (engineer).
---

# Bottom-Up Modular Asset Production (`Master -> Optimize`)

Use the [assembly workflow](../../../workflows/modular-asset-assembly.md) for the `assembly_graph.json` schema, geometry/replay checks, semantic custom properties, and proof files. Prove one representative asset through review before batching its family.

## Master Phase (`phase: master`) — Quality First, Zero Caps

No performance caps apply during Master construction. `tris`, `materials`, `bones`, `morphs`, and `draw_calls` are measured and **reported** (`budget_mode: "report"`), never gated.

1. **Brief.** Lock [tokens](../design-system/SKILL.md), scale, camera, and distinguishing features. Keep the whole reference outside production layers and meshes.
2. **Blueprint.** Identify functional parts, hidden extent, mating faces, `support`/`pivot`, `construction_tier` (`C0` procedural recipe, `C1` fitted instance, or `C2` part-by-part — never `L0/L1/L2`, which collide with game LOD), and `inferred` flags with `evidence_refs` for geometry unseen in references. Where variants repeat, define an **Object Family** (`family_id`, parameterized `generator`, and instance `params`; `family_id` is required when `params` is set). Author `assembly_graph.json` before generating sources.
3. **Independent parts.** Give each generator or artist one component brief with its own dimensions, section profiles, contacts, visible/hidden surfaces, material regions, and exclusions. Build and save it alone with isolated proof before opening neighbors. A part may span multiple materials; two same-material parts with distinct functions stay separate sources.
4. **Modules.** Assemble accepted parts by socket or local transform. Inspect an exploded view, remove each component, verify exposed contacts, and reinstall it without altering neighbors. Test a second pose for hinges, grips, and deforming joints before full assembly.
5. **Assembly & quality gates.** Verify scale, readability, negative space, and motion against calibrated views and the game camera. Keep layered masters under `assets_source/` and export GLBs with custom properties intact (see [assembly workflow](../../../workflows/modular-asset-assembly.md)). Qualify candidates via **blind A/B judge** and **non-regression** against the parent (audit finding counts `<=` parent; see workflow).

### Early Structure Decisions (Not Caps)

Lock these cheap-early, expensive-later decisions in `phase: master`:

- Deformation topology flow and face loops at bending joints and expressions.
- Bone/socket names, axes, and scale conventions.
- Face UV layout preserving both UV-offset and blendshape options.
- Material slot / mask scheme mapped to [design tokens](../design-system/SKILL.md).
- Functional part split (Bottom-Up boundaries).

## Optimize Phase (`phase: optimize`) — Derived From Accepted Master

Run **only** from an accepted Master referenced by `master_ref`. Never optimize an unapproved blockout.

- **Derive runtime geometry:** Retopologize (or reuse a low-resolution cage / generator params), bake `Normal` / `AO` / `Curvature`, build LODs, pack texture atlases, finalize rig weight limits, and pick the facial runtime path (UV-offset atlas vs small blendshape whitelist) by measurement.
- **Gate on measured caps:** Set `budget_mode: "enforce"` using ceilings derived from engine measurements in the project `registry.yaml` (`<= 1–2` draw calls per consolidated asset is the default target). Preserve required animation, sockets, morphs, and material behavior; explain exceptions via `budget_override_reason`.
- **Re-verify against Master:** Reopen exported runtime binaries fresh, confirm material colors, reported tris, and custom properties, record engine/pass/instance/frame-capture data, and pass blind A/B + non-regression against `master_ref`.

## Shape & Scope

- For 2D, use clean RGBA edges, full hidden contact areas, open thin cutouts, and motion-checked overlap margins.
- For 3D, vary width, depth, and cross-section independently along each part; justify deliberate constant sections.
- For [characters](../character-gen/SKILL.md), preserve continuous skin topology across joints, build garments/hair/gear as independent parts against measured landmarks, and test poses on the real rig.
- Size part/module breakdowns by function and reuse; bake decorative micro-detail in `phase: optimize` when it adds no silhouette, articulation, or contact.

## Gotchas

- **Whole -> split.** Reject cropped paintings, color-thresholded groups, union extrusions, sliced meshes, or duplicated whole objects with visibility toggles. Rebuild from the part's own brief.
- **False depth.** Uniformly inflating a front outline or scaling a slab loses the side profile; inspect real cross-sections in neutral light.
- **Premature caps or premature success.** Never enforce poly/draw-call caps in `phase: master`, and never skip fresh reopen, isolated proof, or runtime measurement. Follow [art-audio](../../roles/art-audio/SKILL.md) for handoff.
