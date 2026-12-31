---
name: design-system
version: "1.2.0"
released: "2026-12-31"
description: >
  Governs Layer 0 Visual Design System tokens (data/design-tokens.json) using a 2-tier
  Figma-style hierarchy (ip_base_tokens + project_override_tokens) across 2D prompts,
  CIELAB color QA, 3D RGBA channel masks, UI stylesheets, and doc portals. Not for part
  splitting or 3D assembly (use modular-asset-gen).
---

# Visual Design System & Token SSOT (`Layer 0`)

Lock canonical color, material, and UI tokens in `data/design-tokens.json` aligned with `STYLE_ANCHOR.md` and `departments/05_art_vfx_audio/art-bible.md` **before** generating icons, modular parts, 3D shaders, UI stylesheets, or reference portals.

## When to Use

- Bootstrapping or updating a project's palette, material tier ladder, faction/team swatches, or HUD theme.
- Compiling 2D part prompts, calibrating `RGBA` mask shaders, or running automated color/contrast QA.
- **Not for:** modular part decomposition and 2D/3D assembly ([modular-asset-gen](../modular-asset-gen/SKILL.md)) or full-repo schema checks (`check-sync.mjs` via [sync](../sync/SKILL.md)).

## 2-Tier Figma-Style Token Hierarchy (`data/design-tokens.json`)

1. **`ip_base_tokens` (Multi-Installment IP Reuse):**
   - **Material & Tier Progression:** Store shared surface/metal value ramps, distinct trim accent families per progression tier, and silhouette readability targets tied to the project's smallest icon/gameplay display scale (defined in `art-bible.md`).
   - **UI Semantics & Foundations:** Store neutral base ramps, semantic UI status tokens (`success`, `warning`, `danger`, `info`), and typography/border tokens shared across installments.
   - **Optional `stylized_character_ramps` Slot:** Include only when a project uses stylized/NPR rendering — holds skin value ramps, cel/shadow or directional face-shading ramp targets, and ink outline weight/color without forcing them on PBR or non-humanoid projects.
2. **`project_override_tokens` (Per-Game Overrides):**
   - **`60-30-10` Scene & UI Balance:** Lock dominant environment (`60%`), secondary structure (`30%`), and focal accent (`10%`) tokens per game.
   - **Team/Faction Identity & Energy Accents:** Isolate game-specific identity swatches and VFX/energy colors here so sibling titles inherit `ip_base_tokens` without cross-project palette leakage.

## 1 SSOT -> 5 Deterministic Consumers

| Consumer | Contract Driven by `data/design-tokens.json` | Verification Gate |
|---|---|---|
| **1. 2D Prompt Compiler** | Injects exact `hex` swatches and material descriptors by `token_id` into per-part prompts. | Prompt audit confirms `token_id` match; zero ungrounded color adjectives. |
| **2. Automated Color QA** | Samples each material region on the actual component in a documented color space and light setup. | Records mask, sample count, resolved value, ΔE method, and tolerance; missing coverage yields `NOT_ASSESSED`. |
| **3. 3D `RGBA` Master Shader** | Maps identity vs tier/surface regions to project-declared channel slots via Material Instances. | Each slot role (`R`/`G`/`B`/`A`) is declared in project tokens; avoid letting progression swaps overwrite identity slots. |
| **4. UI Stylesheets** | Generates engine theme variables (`.uss` / CSS / theme resources) directly from semantic and override tokens. | WCAG contrast check (`>= 4.5:1` body text, `>= 3:1` HUD icons/glyphs). |
| **5. Doc & Reference Portals** | Renders live swatch cards and material tables directly from `data/design-tokens.json`. | Zero manually copied hex tables in Markdown/HTML portals ([sync](../sync/SKILL.md)). |

## Phase & Cross-Skill Integration

- **Early Structure (`phase: master`):** Lock the material slot and RGBA channel-mask mapping in `data/design-tokens.json` before modeling or generating parts; pack atlases and enforce texture-memory/compression budgets in `phase: optimize` (see [modular-asset-gen](../modular-asset-gen/SKILL.md)).
- Define each component by function and volume first, then map one or more surface regions to tokens. A color boundary alone creates no component.
- Resolve aliases and overrides before prompt or shader generation; reject cycles and missing references. Test propagation by changing one value under a fixed key in a copy and verifying every consumer updates.
- Record asset ID, source hash, token revision, camera, light, and region overlay with each color QA result; exclude background, outlines, and specular highlights from diffuse samples.
- Pair with [modular-asset-gen](../modular-asset-gen/SKILL.md) and [art-audio](../../roles/art-audio/SKILL.md); isolate creative tone and `lexical_guard:` per game via [taste](../taste/SKILL.md) and `STYLE_ANCHOR.md`.

## Gotchas

- **Hardcoding raw hex strings in prompts, shaders, or UI files.** Always resolve colors and materials through `token_id` in `data/design-tokens.json`.
- **Conflating identity and progression mask channels.** Keep project identity colors isolated in `project_override_tokens` and bound to their own declared shader channel so tier upgrades never erase silhouette/team readability.
- **Leaking one game's palette, tier labels, or pixel sizes into studio-global skills.** Keep game-specific progression ladders, shader channel assignments, and icon resolutions inside that project's `data/design-tokens.json`, `art-bible.md`, and project skill.
