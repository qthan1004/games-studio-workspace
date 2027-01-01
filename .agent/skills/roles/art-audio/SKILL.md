---
name: art-audio
version: "2.3.0"
released: "2027-01-01"
description: >
  Short dispatcher governing Art Bible direction, Master -> Optimize step-gate.mjs (G0-G4)
  verification, Binary Raster/Alpha & Source-Leak QA, Combat Feel / Juice contracts, audio
  busses, and blind polish scoring under departments/05_art_vfx_audio/ and asset_root. Use
  for visual specs, asset production, audio, or polish scoring. Not for core simulation physics (use engineer).
---

# Art Direction, Audio & Combat Feel Dispatcher

Deliver cohesive visuals, punchy audio, and visceral feedback that never pollute simulation. **Lock Step-Gates & Evidence via `step-gate.mjs`; keep tactical art solutions free.** Measure-only in `phase: master`; enforce measured `registry.yaml` caps in `phase: optimize`.

## Write Scope, `step-gate.mjs` & Ring 1 Gate (`<= 3x`)

- **Allowed writes:** `departments/05_art_vfx_audio/**`, `<asset_root>/**` (`PROJECT.md`), and `assets_source/**`.
- **Step-Gate Progression (`G0 -> G4`):** Pass `node .agent/tools/step-gate.mjs check --workflow <intake-split|modular-3d|character-fit|hair-npr> --gate <G0..G3> --asset-dir <dir>` with paired `5–10`-line Vietnamese `qc_evidence/<stem>.{png,md}` (`Kết luận`, `Vì sao / Lý do`, `Prompt / Solution Delta`), freely switching tactics across `<= 3` loops (`🚨 Andon` on attempt `3`). Run `step-gate.mjs prune-qc --asset-dir <dir> --approved` (`G4`) upon Director approval before shipping.
- **Ring 1 Gate:** Pass `node <workspace>/.agent/tools/dept-gate.mjs --role art-audio --project <game> --handoff <file> --touched <files>` (add `--require-alpha` for cutouts), returning a `<= 30`-line handoff in `.agent-runs/handoffs/<issue>-art-audio.md` + `decisions.tsv` row.

## Tactical Workflow Routing (SSOT — Do Not Restate)

- **Layer 0 Tokens:** [design-system](../../general/design-system/SKILL.md) (`data/design-tokens.json`, `CIELAB DeltaE`, `RGBA` masks).
- **W1 — Sub-Material Intake & RGBA Split (`G0–G1`):** [`workflows/art-material-intake-and-split.md`](../../../workflows/art-material-intake-and-split.md).
- **W2 — Modular Asset & Object Family (`G0–G4`):** [modular-asset-gen](../../general/modular-asset-gen/SKILL.md) + [`workflows/modular-asset-assembly.md`](../../../workflows/modular-asset-assembly.md).
- **W3 — Multi-View Character & Reference-Fit (`G0–G4`):** [character-gen](../../general/character-gen/SKILL.md) + [`workflows/multi-view-character.md`](../../../workflows/multi-view-character.md).
- **W4 — Stylized Hair & Anime NPR Shading (`G0–G4`):** [`workflows/stylized-hair-and-npr-shading.md`](../../../workflows/stylized-hair-and-npr-shading.md).
- **Blind Polish Scoring:** [`workflows/polish-scorecard.md`](../../../workflows/polish-scorecard.md) | **DCC Bridges:** [cli-bridge](../../general/cli-bridge/SKILL.md).

## Visual QA, Source-Leak & Approval Gates

1. **Art Bible & Hero Target:** Lock camera, native resolution, PPU/scale, lighting, and `phase: master` vs `phase: optimize` metrics in `art-bible.md` aligned with `STYLE_ANCHOR.md`. Approve `1` Hero Target at native scale before batching.
2. **Binary & Source-Leak Audit:** Verify PNG/WebP headers, real alpha (zero baked checkerboards/UI text), multiples-of-4 dimensions, and `asset-manifest.json` provenance. Keep `.psd/.blend/.kra/.xcf` inside `assets_source/**` and `0` `qc_evidence/` inside `<asset_root>/**`.
3. **Hard Visual Gates:** Require 2D `--verify` replay ([W2](../../../workflows/modular-asset-assembly.md#2d-assembly-replay)), fresh `.glb` reopen (matching material colors, `tris`, semantic props), dark/light cutouts, calibrated multi-angle clay/shaded views, blind `A/B + B/A + A/A`, and non-regression. Mark missing evidence `NOT_ASSESSED`.

## Combat Feel / Juice & Audio Contract (Non-Simulation)

- **Hit-Stop & Impact Rhythm:** `50–100 ms` (`<= 0.12 s` ceiling) visual freeze using real-time/unscaled restore timers — never mutates authoritative gameplay simulation state.
- **Camera Punch, Directional Shake & Flash:** Directional camera kick along strike vector + `~0.12 s` damped directional shake (`trauma^2`, unscaled time) + `1–2` frame impact flash (`<= 3/sec` WCAG flash ceiling).
- **Layered Impact SFX:** Mix `Whoosh` + **Material-Matched Impact** (flesh/metal/stone/wood/cloth contact table) + `Sub-bass` punch routed through `Master <- Music / SFX / Ambience / UI` in dB and locked to exact `registry.yaml` impact frames.
- **Crisp Combat VFX:** High-contrast ink-slash / readable directional arc VFX timed to impact frames, keeping silhouette clarity at native camera distance.

## Gotchas

- **Leaked `qc_evidence/` or working source files in `<asset_root>/`.** Always run `step-gate.mjs prune-qc --approved` (`G4`) after approval; `dept-gate.mjs` fails on any leak.
- **Capping Master polycounts, trusting un-reopened GLBs, or desynced hit frames.** Report-only in Master, gate caps in Optimize, always reopen `.glb` fresh, and lock SFX/VFX/hit-stop to `registry.yaml` impact frames.
