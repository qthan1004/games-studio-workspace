---
name: modular-asset-gen
version: "2.2.0"
released: "2027-01-01"
description: >
  Short dispatcher for Bottom-Up independent functional parts, Object Family generators
  (C0-C2), support/pivot contracts, Master -> Optimize phases, and step-gate.mjs (G0-G4)
  verification across 2D and 3D assets. Use for local shape, fit, disassembly, and family
  generation. Not for palette definition (design-system) or physics (engineer).
---

# Bottom-Up Modular Asset Dispatcher (`Master -> Optimize`)

**Lock Step-Gates & Evidence via `step-gate.mjs`; keep tactical modeling solutions free.** Prove one representative family asset end-to-end before batching variants.

## Tactical Workflow Routing

- **W1 — Sub-Material Intake & Single-Sheet RGBA Split (`G0 -> G1`):** [`workflows/art-material-intake-and-split.md`](../../../workflows/art-material-intake-and-split.md) — inventory separated RGBA parts, 5-row mark classification, `bleed_px`, halt on `BLOCKED_NEEDS_SPLITTING`, single-sheet cutout + dark/light check + 2D `--verify` replay.
- **W2 — Modular 3D/2D Assembly & Object Family (`G0 -> G4`):** [`workflows/modular-asset-assembly.md`](../../../workflows/modular-asset-assembly.md) — `assembly_graph.json`, `family_id`/`generator`/`params`, `construction_tier` (`C0|C1|C2`, never `L0/L1/L2`), `support`/`pivot`, `7` semantic custom properties, fresh GLB reopen, blind `A/B + B/A + A/A`, and non-regression.
- **Mechanical Gate CLI:** `node .agent/tools/step-gate.mjs check --workflow <intake-split|modular-3d> --gate <G0|G1|G2|G3> --asset-dir <dir> ...` and `prune-qc --asset-dir <dir> --approved` (`G4`).

## Core Invariants

1. **Strict Bottom-Up (Ban `Whole -> Split`):** Lock [design tokens](../design-system/SKILL.md), author `assembly_graph.json` before geometry, and build each functional part alone (`1` active piece locked in `G0`). Reject cropped composites, color-sliced layers, or duplicated whole meshes with visibility toggles.
2. **Object Family, `support`/`pivot` & Early Structure:** Parameterize repeatable families via `family_id` + `generator` + `params` (`construction_tier: C0|C1|C2`). Lock `support.surface`, `pivot` (`bottom_center` / `grip_origin` / `socket_origin`), and `<= 2 mm` contact snap (or `exception_reason`). Lock cheap-early structure in Master: deformation flow, bone/socket names + axes, face UVs supporting both UV-offset and blendshapes, token slot map, and functional splits.
3. **`phase: master` -> `phase: optimize`:**
   - **Master (`budget_mode: "report"`):** Zero authoring caps; measure and report `tris`, `materials`, `bones`, `morphs`, `draw_calls`. Vary width/depth across `0 / 0.5 / 1` slices and `5%/95%` bevels (`constant_section_reason` if flat).
   - **Optimize (`from master_ref`, `budget_mode: "enforce"`):** Retopo, bake `Normal/AO/Curvature`, pack LODs/atlases, and gate on measured `registry.yaml` caps (`<= 1–2` draw calls/consolidated asset default target).
4. **Free Solutions, Hard `G0–G4` Evidence (`Author != Judge`):** Choose or swap any local/DCC modeling tactic across `<= 3` retry loops (`🚨 Andon` on attempt `3`). The author submits `proof/*_submission.json`; for `G1–G3`, a fresh `Point >= 4` [`art-qa`](../../roles/art-qa/SKILL.md) session (`W6a`/`W6b`) independently grades `5–12`-line Vietnamese `qc_evidence/<stem>.{qa.json,md}` (`Kết luận`, `Điểm khớp`, `Vì sao / Lý do`, optional `Giải trình góc nhìn`, `Trace gốc lỗi` on `< 95%`/fail, `Prompt / Solution Delta`) for `step-gate.mjs` (`min(Track A, Track B) >= 95.0%`), then `producer` deletes `qc_evidence/` via `step-gate.mjs prune-qc --approved` (`G4`) while retaining `proof/` as the `Human Audit Pack`.

## Gotchas

- **Bypassing `G0` or writing straight to `assembled/` / `showcase/`.** `hooks/art-step-guard.mjs` and `hooks/subagent-dispatch-guard.mjs` hard-block progression until `G0` and `G1` pass `step-gate.mjs`.
- **Uniform inflation or premature poly caps.** Never scale a front slab to fake depth, never enforce poly/draw-call caps inside `phase: master`, and never skip fresh GLB reopen or `prune-qc --approved`. Follow [art-audio](../../roles/art-audio/SKILL.md) for handoff.
