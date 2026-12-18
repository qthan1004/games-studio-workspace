---
name: executive-consistency-audit
version: "1.0.0"
released: "2026-12-17"
description: Mandatory 4-stage Executive Showrunner anti-fragmentation workflow for producer: cross-system stress-testing, pre-dispatch SSOT foreign-key freeze, full-file L1..EOF stale-section sweeps, and 3-sample random end-to-end spot-checks.
---

# Workflow: Executive Consistency Audit & Anti-Fragmentation Gate

Used by [`roles/producer`](../skills/roles/producer/SKILL.md) across [`overview-plan.md`](overview-plan.md), [`parallel-dispatch.md`](parallel-dispatch.md), and [`adversarial-review`](../skills/general/adversarial-review/SKILL.md) to eliminate multi-agent drift and passive relay behavior.

## Stage 1 — Pre-Gate-2 Cross-System Stress-Test & Opinionated Stance (Anti-Bulletin-Board Rule)

Before proposing options or drafting an Overview Plan (`Gate 2`), `producer` MUST stress-test second-order interactions across adjacent systems:
1. **Equipment & Prerequisite Integrity:** Verify `RequiredWeapon <-> AllowedWeapons`, shield/mount/catalyst locks, and class-branch transitions.
2. **Bag, Economy & Timeline Interactions:** Test how active skills, consumables, `Turn-End Active Main-Hand`, `CA/AP/AV` counters, and resource caps interact under real combat edge cases.
3. **HUD Budget & Playable-vs-Enemy Symmetry:** Check flat HUD button limits, `STYLE_ANCHOR.md` tone/lexical rules, and whether enemy pools obey the same rules as playable units.
4. **Take an Opinionated Stance:** Explicitly reject broken naive designs first (explaining *why* they break downstream mechanics), surface hidden anomalies proactively, and present a clear **Producer Recommendation** rather than tossing unvetted A/B polls to the Director.

## Stage 2 — Pre-Dispatch SSOT Foreign-Key & Parameter Dictionary Freeze

Whenever parallel subagents edit coupled files across departments (`01_narrative <-> 02_game_design <-> 03_balance_economy <-> 04_level_world <-> 05_art_vfx_audio`):
1. **Freeze the Canonical Foreign-Key Dictionary** (`Canonical ID | Exact Name | RequiredWeapon / Class / Rig | Cost / Timing / Cap`) before downstream or sibling writers start.
2. **Embed Frozen Contracts in Every Worker Packet:** Run [`context-scout.md`](context-scout.md) (`local-scout.mjs --intent contract` / `packet`) and paste the frozen ID/parameter table + surgical `path#Lstart-Lend` targets into each worker's `CONTEXT:` block.
3. **Zero Memory-Guessing:** Explicitly forbid workers from inventing, renumbering, or recalling cross-file IDs, names, or costs from memory.

## Stage 3 — Full-File (`L1..EOF`) & Cross-Anchor Stale-Section Sweep

Editing top tables of a `300+` line GDD while leaving older bottom showcase tables, constants, headers, brainstorm notes, or checklists untouched causes intra-file drift. Every writer and `qa` reviewer touching a spec MUST:
1. Run `local-scout.mjs --intent contract` and full-file (`L1..EOF`) pattern sweeps across all touched files.
2. Sweep coupled anchors (`PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, `registry.yaml`, `01..06` summaries, master checklists, and brainstorm notes) to eliminate stale counts, legacy slot labels, superseded formulas, broken relative links, and banned lexical terms.

## Stage 4 — Mandatory Producer Post-Wave Random Spot-Check (`3` Samples) & Validator Ratchet

Green builds (`check-sync.mjs`, `verify-*.mjs`) and subagent/`qa` `"Verdict: clean"` reports are necessary but **never sufficient** when prose tables are not yet parsed by CI. Before opening/merging any MR or reporting `Done`, `producer` MUST:
1. **Personally Pull `3` Random Concrete Records** across distinct touched files via `local-scout.mjs` + `read_file`:
   - `1` primary SSOT / playable definition,
   - `1` downstream consumer / enemy foreign-key row,
   - `1` UI / roster / checklist cross-reference.
2. **Trace Every Field End-to-End Against `SSOT`:** Verify foreign-key ID, exact English/Vietnamese name, numeric cost/cap/timing, and prerequisite (`RequiredWeapon`, `Class/Rig`, `CP/SP`, `Tier`).
3. **Zero-Tolerance Escalation & Validator Ratchet:** If even `1` spot-checked record exhibits drift:
   - Halt merge immediately,
   - Audit `100%` of that table/foreign-key family, and
   - Dispatch `engineer`/`architect` to add a deterministic parser/assertion (`verify-*.mjs` / `check-sync.mjs` / unit test) so that entire conflict class can never pass CI silently again.

## Related Playbooks

- [`critical-design-research`](../skills/general/critical-design-research/SKILL.md) — anti-sycophancy & multi-reference design critique.
- [`sync`](../skills/general/sync/SKILL.md) — bi-directional GDD/registry/code/GitHub sync.
- [`parallel-dispatch.md`](parallel-dispatch.md) — wave sequencing and `ROLE:`-tagged Context Packets.
