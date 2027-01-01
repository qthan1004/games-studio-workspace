---
name: character-gen
version: "2.2.0"
released: "2027-01-01"
description: >
  Short dispatcher for engine-agnostic humanoid and quadruped character production across
  open-license rigs, multi-angle synthesis, clean-room Reference-Fit modeling, stylized
  hair/NPR shading, and Master -> Optimize step-gate.mjs (G0-G4) gates. Not for core
  physics code (use engineer) or weapon/prop graphs alone (use modular-asset-gen).
---

# Character & Creature Production Dispatcher (`Master -> Optimize`)

**Lock Step-Gates & Evidence via `step-gate.mjs`; keep character modeling and shading methods free.** Never ship crude primitive approximations when stylized or realistic craft is expected across **Web (`Three.js`/`PixiJS`), Godot, Unity, or Unreal**.

## Tactical Workflow Routing

- **W1 — Sub-Material Intake & Split (`G0 -> G1`):** [`workflows/art-material-intake-and-split.md`](../../../workflows/art-material-intake-and-split.md) — separate RGBA reference/part plates and halt on `BLOCKED_NEEDS_SPLITTING`.
- **W3 — Multi-View, Face/Body Topology & Reference-Fit (`G0 -> G4`):** [`workflows/multi-view-character.md`](../../../workflows/multi-view-character.md) — 4 horizontal registration lines + holdout `3/4`, `Direct Poly-by-Poly` 4 face loops + sealed `mouth bag` + 3-layer eye stack, `observations/edit/solved-fit` byte-identical replay, independent rib-cage/bust, rigid hand/foot pose ratio `== 1.0`, `Plain-Shell` garments, reversible skin mask + `312`-ray sweep, parametric base audit, and Optimize runtime binding.
- **W4 — Stylized Hair & Anime NPR Shading (`G0 -> G4`):** [`workflows/stylized-hair-and-npr-shading.md`](../../../workflows/stylized-hair-and-npr-shading.md) — `thick_mesh` vs `hair_cards` lock, continuous upper mantle + `quad saddle` forks, behind-ear skull groove roots, `Two-Border Ribbon`, proxy-normal `Data Transfer`, `2-Step Cel-Shade`, `Head-Bone Face SDF`, `HAIR-4` brow/eye opacity gradient, and `Inverted-Hull` variable outlines.
- **Mechanical Gate CLI:** `node .agent/tools/step-gate.mjs check --workflow <character-fit|hair-npr> --gate <G0|G1|G2|G3> --asset-dir <dir> ...` and `prune-qc --asset-dir <dir> --approved` (`G4`).

## Core Invariants & Tracks

1. **Independent Modular Layers:** Keep head/face, body skin, hair masses, garments, armor shells, harnesses, and gear as independent layers anchored to [design-system](../design-system/SKILL.md) and [modular-asset-gen](../modular-asset-gen/SKILL.md). Ask Director permission before hiding covered skin (reversible mask only) and before choosing `thick_mesh` vs `hair_cards`.
2. **`phase: master` -> `phase: optimize`:** Pick Master tracks (open-license retargeted rig, provider-neutral `1 -> 10–20` multi-angle turnaround, clean-room Reference-Fit, or authorized parametric base) by art-direction & deformation fidelity — never triangle caps. Derive runtime retopo/LODs, `twist` bones, normalized weights (`<= 4`), and `UV-offset` vs `blendshape whitelist` by engine measurements in `registry.yaml`.
3. **Non-Humanoid & Quadruped Branch:** Never reuse humanoid proportions, biped face loops, or humanoid bone maps on quadrupeds or winged creatures. Define species-specific skull/shoulder/hip/limb landmarks, spine/neck/tail/jaw loops, gait cycles, paw/hoof/claw ground contact, and modular saddles/collars/harnesses with fur/skin clearance.
4. **Evidence & QC Lifecycle (`<= 3x` Free Solution Switch, `Author != Judge`):** Verify exported binaries via fresh GLB reopen, real-clip `foot-drift` (+ slipped negative test), blind A/B, and non-regression. The author submits `proof/*_submission.json`; a fresh `Point >= 4` [`art-qa`](../../roles/art-qa/SKILL.md) session (`W6a`/`W6b`) independently grades `5–12`-line Vietnamese `qc_evidence/<stem>.{qa.json,md}` (`Kết luận`, `Điểm khớp`, `Vì sao / Lý do`, optional `Giải trình góc nhìn`, `Trace gốc lỗi` on `< 95%`/fail, `Prompt / Solution Delta`) for `step-gate.mjs` (`min(Track A, Track B) >= 95.0%`); run `prune-qc --approved` at `G4` while keeping `proof/` as the `Human Audit Pack`.

## Gotchas

- **Skipping multi-angle turnaround or holdout `3/4` verification.** Causes identity drift and flat/bulging oblique cheeks across yaw angles.
- **Enforcing runtime poly caps in `phase: master` or shipping third-party R&D meshes.** Keep Reference-Fit clean-room, measure-only in Master, and defer budget caps to `phase: optimize`.
- **Forcing humanoid rigs onto quadrupeds or hiding covered skin without Director approval.** Always use species anatomy and reversible per-outfit masks validated by `312`-ray sweeps.
