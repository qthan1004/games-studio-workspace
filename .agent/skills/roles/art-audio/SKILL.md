---
name: art-audio
version: "2.0.0"
released: "2026-12-21"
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
- **Ring 1 Gate:** Pass `node <workspace>/.agent/tools/dept-gate.mjs --role art-audio` (`<= 3` loops) verifying binary headers, alpha channels, zero source-file leaks, and `budgets:` compliance -> `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-art-audio.md` + `decisions.tsv`, or `🚨 Andon`.

## Visual, Binary QA & Asset Pipeline

1. **Lock Visual Frame (`art-bible.md`) & Golden Samples:** Pin camera angle, native resolution, PPU/scale, palette roles, and lighting aligned with `STYLE_ANCHOR.md` Golden Samples and `budgets:` (mesh/sprite/icon caps in `registry.yaml`).
2. **Hero Target -> Cohesive Family:** Approve one representative hero asset at native scale over a real background *before* batching related assets.
3. **Binary Raster/Alpha & Source-Leak Audit (`asset-manifest.json`):**
   - Inspect actual binary PNG/WebP headers, dimensions, real alpha channels (reject baked grey-white checkerboards), and multiples-of-4 block compression sizes.
   - **Zero Source Leaks:** Keep `.psd`, `.blend`, `.kra`, and `.xcf` strictly inside `assets_source/**` — never inside runtime `<asset_root>/**`. Record source, license, and AI disclosure in `asset-manifest.json`.
   - **Design Tokens & Bottom-Up Modular Assets:** Lock `data/design-tokens.json` via [`../../general/design-system/SKILL.md`](../../general/design-system/SKILL.md) before generating art/UI/shaders, and produce weapons, armor, props, and characters strictly bottom-up (`Tokens -> Icon -> Atomic Parts -> Modules -> Asset`) via [`../../general/modular-asset-gen/SKILL.md`](../../general/modular-asset-gen/SKILL.md) and [`../../../workflows/modular-asset-assembly.md`](../../../workflows/modular-asset-assembly.md) (banning retroactive `Whole -> Split`).
   - For characters, follow [`../../general/character-gen/SKILL.md`](../../general/character-gen/SKILL.md) and [`../../../workflows/multi-view-character.md`](../../../workflows/multi-view-character.md) (`1 -> 10–20` angles or open web rigs); use `cli-bridge` (`blender`, `krita`, `gimp`, `audacity`) when installed.

## Audio & Non-Simulation Juice

- **Feedback Never Mutates Simulation:** Shake camera visual offset (`trauma^2` unscaled time) and run hit-stop (`<= 0.12s`, flash `<= 3/sec` WCAG) with real-time restore timers. Route `Master <- Music / SFX / Ambience / UI` in dB; bind contact SFX/VFX to exact `registry.yaml` impact frames.
- **Blind Polish Scoring:** Run [`../../../workflows/polish-scorecard.md`](../../../workflows/polish-scorecard.md) when targeting a polish score.

## Gotchas

- **Baked UI/text inside generated art or leaked `.blend`/`.psd` in runtime folders.** Keep labels code-native and run binary/leak checks via `dept-gate.mjs` before handoff.
- **Results firing before impact.** Sync hit reactions and damage numbers to the registered contact frame, not button press.
