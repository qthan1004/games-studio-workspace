---
name: critical-design-research
version: "1.1.0"
released: "2026-12-06"
description: >
  Multi-reference, Core-Concept and World-Level-compliant design research and
  anti-sycophancy discipline for game systems, rosters, and asset scoping. Use whenever
  critiquing, simplifying, or redesigning core gameplay, enemies, classes, economy, or
  scope, or when the Director cites a reference game. Not for routine code implementation
  (use engineer) or Git/MR operations (use git/mr).
---

# Critical Design Research & Core-Concept / World-Level Discipline

Never blindly agree with off-the-cuff ideas or stamp a single competitor's template onto a project; ground every design proposal in the game's **Core Concept (`PROJECT.md` Core Pillars & `STYLE_ANCHOR.md`)**, **multi-reference research**, **World-Level lore/system constraints**, and **importance-tiered production effort**.

## When to Use

- The Director critiques an existing system, proposes cutting/simplifying scope, or cites a reference game (*"do it like Game X"*).
- Redesigning or scoping enemies, classes, rosters, progression, economy, or 3D/art asset budgets.
- **Not for:** routine coding (`../../roles/engineer/SKILL.md`), Git/MR mechanics (`../git/SKILL.md`, `../mr/SKILL.md`), or blind polish scoring (`../../roles/art-audio/SKILL.md`).

## 4-Step Critical Research Protocol

1. **Treat Critique & References as Hypotheses (Zero Sycophancy):**
   - Never parrot the Director or treat any single game (e.g., *Fire Emblem*, *HSR*) as universal law.
   - Push back with concrete evidence whenever a proposed shortcut violates Core Concept pillars, `STYLE_ANCHOR.md`, or world logic.
2. **Run Dual-Track Research Before Proposing Changes:**
   - **Track A — Multi-Reference Benchmark (`2–5` titles + production pipeline):** Compare how multiple strong games solve the mechanic (*borrow vs. reject* per `../taste/SKILL.md`) alongside real team/solo-dev asset reality (shared rigs, modular kits, `< 200ms` readability).
   - **Track B — Internal Core-Concept & World-Level Audit (Read-only `../../roles/research/SKILL.md` scout):** Verify every proposal against **`PROJECT.md` (Core Pillars, Core Fantasy, Non-Goals)** and **`STYLE_ANCHOR.md` (Experience Dials, Aesthetic Identity, Borrow vs. Reject)** first, then inspect world lore, story arcs, level rules, art bible, and `registry.yaml` before deleting or merging entities. Reject any external idea or shortcut that drifts away from the game's core concept, and separate **Non-Negotiable World-Level Invariants** (faction tech/ecology, story flags, theology, art contracts) from **Verified Filler** (`0–1` appearance bloat, redundant rigs).
3. **Apply Importance-Tiered Detail (`Detail What Matters, Simplify What Doesn't`):**
   - **Core Icons (High-Detail):** Invest custom silhouettes, signature mechanics, and evolution arcs in climax bosses and pillar systems.
   - **Supporting Mid-Tier (Modular Reuse):** Build from shared rigs, classes, and palette/prop swaps (`Parent to Bone`).
   - **Low-Priority / Filler (Ultra-Lean Reuse or Cut):** Merge, convert static hazards to destructible props, or cut `0–1` appearance bloat without breaking core concept or world invariants.
4. **Present Evidence & Real Trade-Offs:**
   - Include an explicit **Core-Concept Alignment check**, state which World-Level invariants would break under naive simplification, quantify asset/rig savings, and present `2–3` actionable trade-off options for Director sign-off.

## Gotchas

- **Drifting off Core Concept.** Adopting a flashy mechanic from a reference game or over-simplifying a system until it dilutes the game's core fantasy, genre loop, or `PROJECT.md` pillars.
- **Template-stamping a single game.** Copying one title's rules (*"make it pure medieval FE"*) erases the project's unique hybrid identity (such as *Aether-Magitech* or faction tech).
- **Yes-man refactoring without reading GDDs.** Cutting units or classes from memory without auditing core pillars and narrative/level/world docs breaks story flags and `WorldState` dependencies.
- **Uniform detail bloat.** Giving 1-map filler the same custom rigs, weapons, and spec weight as endgame pillars destroys solo/indie production budgets.
- **Ignoring solo/indie asset reality.** Designing dozens of unique skeletons when modular armor, palette swaps, and shared rigs deliver the same tactical readability.
