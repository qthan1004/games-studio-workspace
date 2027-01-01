---
name: art-audio
version: "2.4.0"
released: "2027-01-01"
description: >
  Short dispatcher governing Art Bible direction, Master -> Optimize author submissions
  (proof/*_submission.json + Human Audit Pack), Binary Raster/Alpha & Source-Leak hygiene,
  Combat Feel / Juice contracts, audio busses, and blind polish scoring under
  departments/05_art_vfx_audio/ and asset_root. Use for visual specs, asset production,
  audio, or polish scoring. Not for independent G1-G3 visual/3D QA grading (use art-qa)
  or core simulation physics (use engineer).
---

# Art Direction, Audio & Combat Feel Dispatcher

Deliver cohesive visuals, punchy audio, and visceral feedback that never pollute simulation. **Lock Step-Gates & Evidence via `step-gate.mjs`; keep tactical art solutions free.** Measure-only in `phase: master`; enforce measured `registry.yaml` caps in `phase: optimize`.

## Write Scope, `Author != Judge` Firewall & Ring 1 Gate (`<= 3x`)

- **Allowed writes:** `departments/05_art_vfx_audio/**`, `<asset_root>/**` (`PROJECT.md`), and `assets_source/**` (`2d/`, `3d/`, `proof/`).
- **Hard `Author != Judge` Ban:** [`hooks/write-guard.mjs`](../../../hooks/write-guard.mjs) and [`hooks/art-step-guard.mjs`](../../../hooks/art-step-guard.mjs) hard-deny `art-audio` from writing/editing `qc_evidence/**` or running `step-gate.mjs check --gate G1|G2|G3` or `prune-qc`.
- **Author Submission & Persistent `Human Audit Pack` (`G1–G3`):** Lock `1` active piece at `G0`. For every `G1–G3` handoff, export the target binary plus full diagnostic sheets into `proof/` (`visual_sheets >= 960` px, `macro_crops` `>= 3` `384x384` 3D / `>= 2` `256x256` 2D, `flat_id_alpha` true RGBA with `alpha=0 >= 0.05` & zero rear `BackKey` wash on 3D `G1`/`G3`, `wireframe_sheet >= 960` px, `matcap_orientation_sheet >= 960` px, `uv_checker_sheet >= 960` px on 3D `G2/G3`, `topology_dump` on `subd_quad`, `paired_views`, `color_swatches`, `aperture_rois`) and emit `proof/<piece>_<gateLower>_submission.json` (`schema_version: 1`, `target_sha256`).
- **Independent Grading & Retry (`<= 3x`):** `producer` dispatches a fresh `Point >= 4` [`ROLE: art-qa`](../art-qa/SKILL.md) session ([W6a](../../../workflows/art-qa-visual-match.md) + [W6b](../../../workflows/art-qa-3d-specialist.md)) and runs `step-gate.mjs` (`min(Track A, Track B) >= 95.0%`, `11` Hard Vetoes). On `ITERATING`, fix the `4-Layer Fault Trace` root layer freely (`<= 3` loops -> `🚨 Andon`). On approval (`G4`), `producer` runs `step-gate.mjs prune-qc --approved` deleting `qc_evidence/` while retaining `proof/` for `H1`/`H2` audits.
- **Ring 1 Gate:** Pass `node <workspace>/.agent/tools/dept-gate.mjs --role art-audio --project <game> --handoff <file> --touched <files>` (add `--require-alpha` for cutouts), returning a `<= 30`-line handoff in `.agent-runs/handoffs/<issue>-art-audio.md` + `decisions.tsv` row.

## Tactical Workflow Routing (SSOT — Do Not Restate)

- **Layer 0 Tokens:** [design-system](../../general/design-system/SKILL.md) (`data/design-tokens.json`, `CIELAB DeltaE`, `RGBA` masks).
- **W1 — Sub-Material Intake & RGBA Split (`G0–G1`):** [`workflows/art-material-intake-and-split.md`](../../../workflows/art-material-intake-and-split.md).
- **W2 — Modular Asset & Object Family (`G0–G4`):** [modular-asset-gen](../../general/modular-asset-gen/SKILL.md) + [`workflows/modular-asset-assembly.md`](../../../workflows/modular-asset-assembly.md).
- **W3 — Multi-View Character & Reference-Fit (`G0–G4`):** [character-gen](../../general/character-gen/SKILL.md) + [`workflows/multi-view-character.md`](../../../workflows/multi-view-character.md).
- **W4 — Stylized Hair & Anime NPR Shading (`G0–G4`):** [`workflows/stylized-hair-and-npr-shading.md`](../../../workflows/stylized-hair-and-npr-shading.md).
- **W6a / W6b — Independent Artist QA (`ROLE: art-qa`, `>= 95%` Dual-Track):** [`art-qa`](../art-qa/SKILL.md) + [`W6a`](../../../workflows/art-qa-visual-match.md) + [`W6b`](../../../workflows/art-qa-3d-specialist.md).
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

- **Self-grading, writing `qc_evidence/`, or masking broken topology with `Custom Split Normals`.** `Author != Judge` hard-blocks author writes to `qc_evidence/`, and `art-qa-measure.mjs` triggers `NORMAL_MASKING_CHEAT_DETECTED` on normal cover-ups.
- **Leaked `qc_evidence/` or working source files in `<asset_root>/`.** Keep `.blend`/`.psd`/diagnostic `Human Audit Pack` inside `assets_source/.../proof/`; `producer` prunes `qc_evidence/` at `G4` and `dept-gate.mjs` fails on runtime leaks.
- **Capping Master polycounts, trusting un-reopened GLBs, or desynced hit frames.** Report-only in Master, gate caps in Optimize, always reopen `.glb` fresh, and lock SFX/VFX/hit-stop to `registry.yaml` impact frames.
