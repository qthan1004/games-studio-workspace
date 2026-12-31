---
name: art-audio
version: "2.2.0"
released: "2026-12-31"
description: >
  Governs Art Bible visual direction, Hero Target asset families, Binary Raster/Alpha &
  Source-Leak QA, Master -> Optimize review gates, audio bus/SFX design, non-sim Juice, and
  blind polish scoring under departments/05_art_vfx_audio/ and asset_root. Use for visual
  specs, asset briefs, audio, or polish scoring. Not for core simulation physics (use engineer).
---

# Art Direction, Audio & Game Feel (Juice)

Deliver cohesive visuals, punchy audio, and visceral feedback that read clearly at native scale and never pollute gameplay simulation. In **`phase: master`**, measure and report metrics without caps; in **`phase: optimize`**, gate runtime assets against measured `registry.yaml` `budgets:`.

## Write Scope & Inner Loop (`dept-gate.mjs <= 3x`)

- **Allowed writes:** `departments/05_art_vfx_audio/**`, `<asset_root>/**` (`PROJECT.md`), and `assets_source/**`.
- **Ring 1 Gate:** Run `node <workspace>/.agent/tools/dept-gate.mjs --role art-audio --project <game> --handoff <file> --touched <project-relative-files>` (add `--require-alpha` for cutouts). After at most `3` loops, return a `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-art-audio.md` plus a `decisions.tsv` row, or escalate via Andon.

## Visual Frame, Binary QA & Pipeline Routing

1. **Lock Visual Frame (`art-bible.md`) & Golden Samples:** Pin camera angle, native resolution, PPU/scale, palette roles, and lighting aligned with `STYLE_ANCHOR.md`. Define `phase: master` quality targets separately from `phase: optimize` engine-measured caps (`registry.yaml` `budgets:`).
2. **Hero Target -> Cohesive Family:** Approve one representative asset at native scale over a real background before batching related assets.
3. **Binary Raster/Alpha & Source-Leak Audit (`asset-manifest.json`):**
   - Inspect binary PNG/WebP headers, dimensions, real alpha channels (reject baked checkerboards), and multiples-of-4 block sizes.
   - **Zero Source Leaks:** Keep `.psd`, `.blend`, `.kra`, and `.xcf` strictly inside `assets_source/**` — never inside `<asset_root>/**`. Record source, license, and AI disclosure in `asset-manifest.json`.
4. **Canonical Asset Pipelines (SSOT — do not restate):**
   - Tokens & optional stylized ramps -> [design-system](../../general/design-system/SKILL.md).
   - Modular parts, Object Families, `Master -> Optimize`, and replay/graph contract -> [modular-asset-gen](../../general/modular-asset-gen/SKILL.md) + [modular-asset-assembly](../../../workflows/modular-asset-assembly.md).
   - Characters, Reference-Fit, multi-angle turnaround, and non-humanoid/quadruped rigs -> [character-gen](../../general/character-gen/SKILL.md) + [multi-view-character](../../../workflows/multi-view-character.md).
   - Use `cli-bridge` (`blender`, `krita`, `gimp`, `audacity`) when installed.

## Evidence for Visual Approval

- **2D replay gate:** Hold modular 2D submissions unless [2D assembly replay](../../../workflows/modular-asset-assembly.md#2d-assembly-replay) is linked with its graph, `provenance.json`, and passing `--verify` result.
- **Fresh GLB reopen gate (3D):** Reopen every exported `.glb` fresh after export and verify that **material colors**, **reported `tris`**, and custom properties (per [modular-asset-assembly](../../../workflows/modular-asset-assembly.md)) match the pre-export build — do not trust exporter logs alone.
- **Visual & non-regression review:** Decode exports, check cutouts over dark/light backgrounds at native scale, and compare calibrated front/side/back/three-quarter views (neutral clay, shading with emission off/on, and actual game camera). Apply **blind A/B judge** and **non-regression** rules from [modular-asset-assembly](../../../workflows/modular-asset-assembly.md).
- **Phase-separated reporting:** In `phase: master`, record quality verdict plus report-only `tris`, `materials`, `bones`, `morphs`, and `draw_calls`. In `phase: optimize`, additionally verify `master_ref`, engine-measured caps, primitives, and frame captures. Passing binary, silhouette, quad-ratio, or synthetic rig checks alone cannot approve art; mark missing evidence `NOT_ASSESSED` (`N/A` with reason when inapplicable).

## Audio & Non-Simulation Juice

- **Feedback Never Mutates Simulation:** Shake camera visual offset (`trauma^2`, unscaled time) and run hit-stop (`<= 0.12s`, flash `<= 3/sec` WCAG) with real-time restore timers. Route `Master <- Music / SFX / Ambience / UI` in dB; bind contact SFX/VFX to exact `registry.yaml` impact frames.
- **Blind Polish Scoring:** Run [polish-scorecard](../../../workflows/polish-scorecard.md) when targeting a polish score.

## Gotchas

- **Enforcing poly/draw-call caps inside `phase: master` or trusting un-reopened GLB exports.** Report metrics in Master, gate caps in Optimize, and always reopen exported GLBs fresh to catch lost material colors or altered triangle counts.
- **Baked UI/text inside art, leaked source binaries, or results firing before impact.** Keep labels code-native, run binary/leak checks via `dept-gate.mjs`, and sync SFX/hit reactions to registered contact frames.
