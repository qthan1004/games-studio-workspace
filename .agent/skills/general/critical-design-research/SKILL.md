---
name: critical-design-research
version: "2.0.0"
released: "2026-12-21"
description: >
  Multi-reference, Reference-by-Default, Core-Concept and World-Level-compliant design
  research and anti-sycophancy discipline for game systems, rosters, and asset scoping.
  Use whenever critiquing, simplifying, or redesigning core gameplay, rosters, economy, or
  scope, or when the Director cites a reference game. Not for routine code implementation
  (use engineer) or Git/MR operations (use git/mr).
---

# Critical Design Research & `Reference-by-Default` Discipline

Never blindly parrot off-the-cuff ideas or stamp a single competitor's template onto a project; ground every design proposal in **`PROJECT.md`**, **`STYLE_ANCHOR.md`**, **multi-reference research**, **World-Level invariants**, and **`10 Game Design Fallacies`**.

## When to Use

- The Director critiques a system, proposes cutting/expanding scope, or cites a reference game (*"do it like Game X"*).
- Redesigning or scoping rosters, classes, progression, economy, or 2D/3D asset budgets.
- **Not for:** routine coding (`../../roles/engineer/SKILL.md`), Git/MR mechanics (`../git/SKILL.md`, `../mr/SKILL.md`), or blind polish scoring (`../../roles/art-audio/SKILL.md`).

## 4-Step Critical Research Protocol

1. **`Reference-by-Default` (Zero Sycophancy):**
   - Treat every Director proposal, number, or cited reference game as `director_input_mode: "hypothesis"` unless an explicit verbatim lock quote (`"100%..."` or `@[Quote]`) sets `"hard_lock"`.
   - Never treat any single commercial title as universal law; push back with evidence whenever a shortcut violates `PROJECT.md` pillars, `STYLE_ANCHOR.md` tone/`lexical_guard:`, or world logic.
2. **Run Dual-Track Research Before Proposing Changes:**
   - **Track A — Multi-Reference Benchmark (`2–4` titles + production reality):** Compare how multiple strong games solve the mechanic (*borrow vs. reject* per `../taste/SKILL.md`) alongside solo-dev asset math (`budgets:` in `registry.yaml`, shared rigs, `< 200ms` readability).
   - **Track B — Internal Core-Concept & World-Level Audit (Read-only `../../roles/research/SKILL.md` scout):** Inspect **`PROJECT.md`** (Core Pillars, Non-Goals), **`STYLE_ANCHOR.md`** (Experience Dials, Golden Samples), `departments/01..06`, and `registry.yaml` before deleting or merging entities. Separate **Non-Negotiable World-Level Invariants** (story flags, faction tech, art contracts) from **Verified Filler** (`0–1` appearance bloat, redundant assets).
3. **Screen Against `10 Game Design Fallacies` & Tier Detail:**
   - Actively reject **Complexity Bias** (depth != rule count), **Feature Creep**, **Sunk Cost**, and **Retention Cargo Cult**.
   - **Detail What Matters, Simplify What Doesn't:** Invest custom silhouettes and signature mechanics in climax pillars; build mid-tier from modular reuse; merge or cut `0–1` filler.
4. **Present Evidence, Dissent (`challenged_items`) & Trade-Offs:**
   - Surface `director_premise_risks`, quantify `entities_per_consumer` and asset savings, and present `2–3` actionable options with a reasoned Producer Recommendation.

## Gotchas

- **Drifting off `PROJECT.md` / `STYLE_ANCHOR.md`.** Adopting a flashy mechanic from a benchmark until it dilutes the game's core fantasy or violates `lexical_guard:`.
- **Template-stamping a single reference.** Copying one title's rules erases the project's unique identity.
- **Yes-man refactoring without reading GDDs.** Cutting units or systems from memory breaks story flags and `registry.yaml` consumers.
- **Uniform detail bloat.** Giving 1-map filler the same custom rigs/assets as endgame pillars destroys solo-dev `budgets:`.
