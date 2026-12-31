---
name: modular-asset-gen
version: "2.0.0"
released: "2026-12-28"
description: >
  Build independent functional parts, fit modules and verify assembled weapons, armor,
  props, creatures and characters in 2D or 3D. Use for local shape, thickness, fit and
  disassembly checks. Not for palette definition (design-system) or physics (engineer).
---

# Bottom-up modular asset production

Use the [assembly workflow](../../../workflows/modular-asset-assembly.md) for the graph, geometry checks and proof files. Complete one representative asset through runtime review before batching its family.

## Construction order

1. **Brief.** Lock [tokens](../design-system/SKILL.md), scale, camera and distinguishing features. Use the icon, turnaround or approved concept for proportions and style. Keep it outside the production layers and meshes.
2. **Blueprint.** Identify functional parts, their hidden extent, mating faces, pivots, clearance and local profiles. Name the features an artist should still recognize in an untextured three-quarter view. Author `assembly_graph.json` before generating any source.
3. **Independent parts.** Give each generator or artist one component brief with its own dimensions, section drawings, contacts, visible and hidden surfaces, material regions and exclusions. Render or model it alone. Preserve a complete editable source and isolated proof before adding neighbors. A component may span several materials. Two steel components with different functions retain separate sources.
4. **Modules.** Assemble accepted parts by socket or local transform. Inspect an exploded view, remove each component, check exposed contacts, then reinstall it without redrawing or remeshing its neighbors. Check a second pose for hinges, grips and deforming joints. Save modules before full assembly.
5. **Assembly.** Verify scale, readability, negative space and movement against calibrated views and the actual game camera. Keep the layered master under `assets_source/`. Bake only verified copies, reopen them and repeat the visual checks.
6. **Runtime.** Target one or two measured draw calls per consolidated asset within project budgets. Record the engine, render pass, visible instances and frame capture. Preserve required animation, sockets, morphs and material behavior. Explain exceptions via `budget_override_reason`.

## Shape and scope

- For 2D, use clear RGBA edges and full hidden contact areas. Start with 15–30 px overlap at the working reference scale, adjust for resolution and motion and inspect the result. Keep thin cutouts open.
- For 3D, vary width, depth and cross-section independently along each part. Match local bevels, tapers, cavities and offsets to their function. Use symmetry, dissolve and weighted normals only where they retain intentional contours, sharp edges, deformation and UV seams.
- For [characters](../character-gen/SKILL.md), preserve continuous skin topology across bending joints. Build clothing, hair, armor and gear against measured landmarks. Socket rigid items, skin soft and articulated surfaces, then test poses on the actual rig.
- Plan around 3–6 parts and 2–3 modules for simple props, or 8–14 parts and 4–6 modules for equipped characters. Size the breakdown by function and reuse. Bake decorative micro-detail when it contributes no silhouette, articulation or contact.

## Gotchas

- **Whole → split.** Reject cropped paintings, thresholded color groups, union extrusions, sliced meshes and duplicated whole-object sources with selective visibility. Rebuild the affected part from its own brief.
- **False depth.** Uniformly inflating a front outline or scaling a common slab loses the side profile. Check actual sections and highlights in neutral light.
- **Premature success.** Isolated geometry, assembled appearance and in-engine performance each need evidence. Follow [art-audio](../../roles/art-audio/SKILL.md) for handoff.
