---
name: design-system
version: "1.1.0"
released: "2026-12-28"
description: >
  Governs Layer 0 Visual Design System tokens (data/design-tokens.json) using a 2-tier
  Figma-style hierarchy (ip_base_tokens + project_override_tokens) across 2D prompts,
  CIELAB color QA, 3D RGBA channel masks, UI stylesheets, and doc portals. Not for part
  splitting or 3D assembly (use modular-asset-gen).
---

# Visual Design System & Token SSOT (`Layer 0`)

Lock canonical color, material, and UI tokens in `data/design-tokens.json` aligned with `STYLE_ANCHOR.md` and `departments/05_art_vfx_audio/art-bible.md` **before** generating icons, modular parts, 3D shaders, UI stylesheets, or reference portals.

## When to Use

- Bootstrapping or updating a project's palette, material grade ladder, faction swatches, or HUD theme.
- Compiling 2D part prompts, calibrating `RGBA` mask shaders, or running automated color/contrast QA.
- **Not for:** modular part decomposition and 2D/3D assembly ([`../modular-asset-gen/SKILL.md`](../modular-asset-gen/SKILL.md)) or full-repo schema checks (`check-sync.mjs` via [`../sync/SKILL.md`](../sync/SKILL.md)).

## 2-Tier Figma-Style Token Hierarchy (`data/design-tokens.json`)

1. **`ip_base_tokens` (Multi-Installment IP Reuse):**
   - **`Grade I..V` Material Progression:** Define primary metal/surface value ramps, distinct grip/trim accent color families per grade, and craft silhouette complexity rules so low-tier assets stay readable at `48x48px`.
   - **Character & Ink Foundations:** Store neutral skin value ramps, shadow/face SDF ramp targets, canonical ink outline weight/color, and semantic UI status tokens (`success`, `warning`, `danger`, `info`).
2. **`project_override_tokens` (Per-Game Overrides):**
   - **`60-30-10` Scene & UI Balance:** Lock dominant environment (`60%`), secondary structure (`30%`), and focal accent (`10%`) tokens per game.
   - **Faction Heraldry & Energy Accents:** Isolate faction/nation `Channel R` colors and magic/VFX energy tokens here so sequel games inherit `ip_base_tokens` without visual leakage or repainted grade assets.

## 1 SSOT -> 5 Deterministic Consumers

| Consumer | Contract Driven by `data/design-tokens.json` | Verification Gate |
|---|---|---|
| **1. 2D Prompt Compiler** | Injects exact `hex` swatches and material descriptors by `token_id` into per-part generation prompts. | Prompt audit confirms `token_id` match; zero ungrounded color adjectives. |
| **2. Automated Color QA** | Sample each material region on the actual component in a documented color space and light setup. | Record mask, sample count, resolved token value, ΔE method and tolerance. Missing coverage yields `NOT_ASSESSED`. |
| **3. 3D `RGBA` Master Shader** | Separates identity from grade via channel masks driven by Material Instances (`0` repainted textures). | `R` = invariant faction cloth/heraldry; `G` = primary grade metal/leather; `B` = secondary grade trim/inlay; `A` = cavity AO / ink shadow. |
| **4. UI Stylesheets** | Generates engine theme variables (`.uss` / CSS / theme resources) directly from semantic & override tokens. | WCAG contrast check (`>= 4.5:1` body text, `>= 3:1` HUD icons/glyphs). |
| **5. Doc & Reference Portals** | Renders live swatch cards and material grade tables straight from `data/design-tokens.json`. | Zero manually copied hex tables in Markdown/HTML portals ([`../sync/SKILL.md`](../sync/SKILL.md)). |

## Cross-Skill Integration

- Define each component by function and volume first. Map one or more surface regions to tokens. Components can share a shader while retaining independent source geometry and sockets. A color boundary alone creates no component.
- Resolve aliases and project overrides before generating prompts or shader uniforms. Reject cycles and missing references. Change a value while keeping its key fixed in a test copy and verify every affected consumer updates.
- Store the asset ID, source hash, token revision, camera, light and region overlay with each color result. Exclude the background, outlines and specular highlights from diffuse samples. Inspect emission and ink separately. A palette swatch or unrelated sample only tests the palette.

- Pair token-bound part generation with [`../modular-asset-gen/SKILL.md`](../modular-asset-gen/SKILL.md) and [`../../roles/art-audio/SKILL.md`](../../roles/art-audio/SKILL.md).
- Keep creative tone and `lexical_guard:` isolated per game via [`../taste/SKILL.md`](../taste/SKILL.md) and `STYLE_ANCHOR.md`.

## Gotchas

- **Hardcoding raw hex strings in prompts, shaders, or UI files.** Every color/material must resolve to a `token_id` in `data/design-tokens.json` so grade or faction tweaks propagate everywhere.
- **Letting equipment grade upgrades overwrite `Channel R` faction readability.** Keep faction cloth/heraldry pinned to `Channel R` (`project_override_tokens`) while `Grade I..V` swaps only `Channel G/B` (`ip_base_tokens`).
- **Leaking one game's palette into studio-global skills.** Keep studio skills palette-agnostic; store game palettes only in that project's `data/design-tokens.json` and `art-bible.md`.
