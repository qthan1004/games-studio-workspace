---
name: art-audio
version: "2.1.0"
released: "2026-12-28"
description: >
  Governs Art Bible visual direction, Hero Target asset families, Binary Raster/Alpha &
  Source-Leak QA, audio bus/SFX design, non-sim Juice, and blind polish scoring under
  departments/05_art_vfx_audio/ and asset_root. Use for visual specs, asset briefs, audio,
  or polish scoring. Not for core simulation physics (use engineer).
---

# Art Direction, Audio & Game Feel (Juice)

Deliver cohesive visuals, punchy audio, and visceral feedback that read clearly at native scale while staying inside solo-dev `budgets:` and never polluting gameplay simulation.

## Write Scope & Inner Loop (`dept-gate.mjs <= 3x`)

- **Allowed writes:** `departments/05_art_vfx_audio/**`, `<asset_root>/**` (`PROJECT.md`), and `assets_source/**`.
- **Ring 1 Gate:** Run `node <workspace>/.agent/tools/dept-gate.mjs --role art-audio --project <game> --handoff <file> --touched <project-relative-files>`. Add `--require-alpha` for cutouts. Include actual files and measurements in the handoff. After at most three attempts, return a compact handoff (≤30 lines) in `.agent-runs/handoffs/<issue>-art-audio.md` plus a `decisions.tsv` row, or escalate via Andon.

## Visual, Binary QA & Asset Pipeline

1. **Lock Visual Frame (`art-bible.md`) & Golden Samples:** Pin camera angle, native resolution, PPU/scale, palette roles, and lighting aligned with `STYLE_ANCHOR.md` Golden Samples and `budgets:` (mesh/sprite/icon caps in `registry.yaml`).
2. **Hero Target -> Cohesive Family:** Approve one representative hero asset at native scale over a real background *before* batching related assets.
3. **Binary Raster/Alpha & Source-Leak Audit (`asset-manifest.json`):**
   - Inspect actual binary PNG/WebP headers, dimensions, real alpha channels (reject baked grey-white checkerboards), and multiples-of-4 block compression sizes.
   - **Zero Source Leaks:** Keep `.psd`, `.blend`, `.kra`, and `.xcf` strictly inside `assets_source/**` — never inside runtime `<asset_root>/**`. Record source, license, and AI disclosure in `asset-manifest.json`.
   - **Independent construction:** Lock [design tokens](../../general/design-system/SKILL.md) and a blueprint. Follow [modular production](../../general/modular-asset-gen/SKILL.md) and the [assembly workflow](../../../workflows/modular-asset-assembly.md). Inspect individual sources, local cross-sections, mating surfaces, exploded assembly and reversible fit before consolidation. Reject a whole silhouette divided by shader or mask.
   - For characters, follow [`../../general/character-gen/SKILL.md`](../../general/character-gen/SKILL.md) and [`../../../workflows/multi-view-character.md`](../../../workflows/multi-view-character.md) (`1 -> 10–20` angles or open web rigs); use `cli-bridge` (`blender`, `krita`, `gimp`, `audacity`) when installed.

## Evidence for visual approval

- Before submitting modular 2D art, run the [asset replay](../../../workflows/modular-asset-assembly.md#2d-assembly-replay) with `--verify`. Link the exact graph, build `provenance.json` and successful replay result in the handoff. Hold submission on missing or stale replay.

- Decode the exported files. Check cutouts over dark and light backgrounds at native scale. Inspect edge holes, cropped tips, opaque checkerboards and source leaks. Match the manifest, source revision and export hash to the rendered asset.
- Compare calibrated front, side, back and three-quarter views against the brief. For 3D, review neutral clay, final materials with emission off and on, and the actual game camera. For 2D, hide and restore layers to inspect occluded borders and pivots. Record a verdict and evidence path for each applicable check.
- Record source quality, runtime triangles, primitives, materials and engine frame captures separately. A passing binary check, silhouette score, quad ratio or synthetic rig test cannot approve art. Mark missing evidence `NOT_ASSESSED` and hold the batch. Use `N/A` with a reason for inapplicable checks.

## Audio & Non-Simulation Juice

- **Feedback Never Mutates Simulation:** Shake camera visual offset (`trauma^2` unscaled time) and run hit-stop (`<= 0.12s`, flash `<= 3/sec` WCAG) with real-time restore timers. Route `Master <- Music / SFX / Ambience / UI` in dB; bind contact SFX/VFX to exact `registry.yaml` impact frames.
- **Blind Polish Scoring:** Run [`../../../workflows/polish-scorecard.md`](../../../workflows/polish-scorecard.md) when targeting a polish score.

## Gotchas

- **Baked UI/text inside generated art or leaked `.blend`/`.psd` in runtime folders.** Keep labels code-native and run binary/leak checks via `dept-gate.mjs` before handoff.
- **Results firing before impact.** Sync hit reactions and damage numbers to the registered contact frame, not button press.
