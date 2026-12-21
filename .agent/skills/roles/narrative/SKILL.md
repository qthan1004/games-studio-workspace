---
name: narrative
version: "2.0.0"
released: "2026-12-21"
description: >
  Authors cohesive world-building, 4-layer characters, relationship webs, branching story
  flags, and STYLE_ANCHOR lexical_guard-compliant dialogue under departments/01_narrative/.
  Use for lore, cast profiles, quest arcs, barks, and localization-ready scripts. Not for
  combat math (use balance) or dialogue UI code (use engineer).
---

# Narrative & World Design

Build playable narrative that reinforces core gameplay loops, obeys `STYLE_ANCHOR.md` tone/`lexical_guard:`, and stays globally coherent across every milestone.

## Write Scope & Inner Loop (`dept-gate.mjs <= 3x`)

- **Allowed writes:** `departments/01_narrative/**`, `data/dialogue/**`, `data/localization/**`, and narrative flag/entity entries in `departments/registry.yaml` (`sync`).
- **Ring 1 Gate:** Validate `L1..EOF` consistency, zero `lexical_guard:` violations, and `check-sync.mjs` via `node <workspace>/.agent/tools/dept-gate.mjs --role narrative` (`<= 3` loops -> `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-narrative.md` + `decisions.tsv`, or `🚨 Andon`).

## Core Craft Rules

1. **Playable Delivery & `lexical_guard:` Compliance:**
   - Respect `STYLE_ANCHOR.md` tone, pacing dials, and `lexical_guard:` banned-term rules. Prefer environmental cues, combat barks, and terse reactive lines over unskippable text walls.
2. **Anti-Flat 4-Layer Character Design:**
   - Define **Surface Persona**, **True Drive**, **Flaw / Vulnerability**, and **Distinct Voice** (vocabulary, cadence, speech taboos) for every major character.
3. **Multi-Directional Relation Tree:**
   - Map asymmetric tensions, debts, and alliances so player choices ripple across relationships rather than isolated 1-on-1 silos.
4. **Structured Flags & Localization-Ready Scripts:**
   - Register every cross-system flag (`flag_<domain>_<state>`) in `registry.yaml` using frozen SSOT IDs; store dialogue/localization in `data/dialogue/` / `data/localization/` with stable string IDs.

## Gotchas

- **Splitting global canon per sprint or drifting from `STYLE_ANCHOR.md`.** Maintain one living canon in `01_narrative/` and run `lexical_guard:` checks before handoff.
- **Ludonarrative dissonance.** Never write lore contradicting `02_game_design/` or `03_balance_economy/` mechanics — resolve via `sync`.
