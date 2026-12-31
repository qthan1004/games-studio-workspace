---
name: executive-consistency-audit
version: "2.1.0"
released: "2026-12-31"
description: Mandatory 5-stage (Stage 0-4) Executive Showrunner workflow for producer: Reference-by-Default premise critique, universal cross-system stress-testing, pre-wave SSOT foreign-key freeze, L1..EOF sweeps, 2-Ring gates, and 3-sample random spot-checks.
---

# Workflow: Executive Consistency Audit & 2-Ring Anti-Fragmentation Gate

Used by [`roles/producer`](../skills/roles/producer/SKILL.md) across [`overview-plan.md`](overview-plan.md), [`parallel-dispatch.md`](parallel-dispatch.md), and [`adversarial-review`](../skills/general/adversarial-review/SKILL.md) to prevent multi-agent drift, resource bloat, and passive relay behavior.

## Stage 0 — `Reference-by-Default` Premise Critique

1. **Default to `hypothesis`:** Treat every Director idea, target number, or cited reference game as `director_input_mode: "hypothesis"` unless an explicit verbatim lock quote (`"100%..."` or `@[Quote]`) sets `"hard_lock"`.
2. **Dual-Track Independent Research:** Before proposing options, inspect repo truth (`PROJECT.md`, `STYLE_ANCHOR.md`, `registry.yaml`, existing assets) and compare `2–4` genre benchmarks.
3. **Challenge Assumptions:** Record `independent_research_sources`, `director_premise_risks`, and `producer_counter_or_refinement` so `producer-reducer.mjs` verifies real critical thinking.

## Stage 1 — Pre-Gate-2 Universal Cross-System Stress-Test

Before drafting an Overview Plan (`Gate 2`), `producer` MUST stress-test four universal invariants:
1. **Prerequisite <-> Consumer Integrity:** Verify every unlock, equip, craft, or ability condition (`Prerequisite <-> Consumer`) against progression and class/role boundaries.
2. **Resource / Action / State Timeline:** Test how active skills, consumables, cooldowns, turn/frame windows, and state transitions interact under edge cases (interrupt, death, reload).
3. **Utilization & Solo-Dev Asset Math:** Audit `budgets:` in `registry.yaml` (`entities_per_consumer`, `0–1` orphan bloat, custom mesh/sprite/icon ceilings) to reject redundant matrix multiplication upfront.
4. **HUD / Input Budget & Entity Symmetry:** Check HUD slot limits, `STYLE_ANCHOR.md` `lexical_guard:` / tone rules, and whether enemy/AI entities obey the same simulation rules as player entities.

Reject broken naive designs explicitly, surface hidden anomalies, and present a reasoned **Producer Recommendation** rather than passive A/B polls.

## Stage 2 — Pre-Dispatch SSOT Foreign-Key & Contract Freeze

Whenever parallel subagents edit coupled files across departments (`01_narrative <-> 02_game_design <-> 03_balance_economy <-> 04_level_world <-> 05_art_vfx_audio`):
1. **Freeze the Canonical Foreign-Key Dictionary** (`Canonical ID | Exact Name | Prerequisite / Owner / Schema | Cost / Cap / Timing`) before downstream writers start.
2. **Embed Frozen Contracts:** Run `local-scout.mjs --intent packet` and paste frozen IDs + `path#Lstart-Lend` targets into each worker's `CONTEXT:`. Forbid inventing or renumbering IDs from memory.

## Stage 3 — Full-File (`L1..EOF`) Sweep & Ring 1 (`dept-gate.mjs`)

1. Every writer and `qa` reviewer runs `local-scout.mjs --intent contract` and full-file (`L1..EOF`) sweeps across touched specs, `PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, and `registry.yaml` to purge stale counts, superseded formulas, broken links, and `lexical_guard:` violations.
2. **Pre-Lock Contradiction Sweep (`draft -> locked`):** Before any living doc flips `draft -> locked` (GDD freeze), run a read-only contradiction sweep across ALL active living docs (`PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, `registry.yaml`, `01..06`) — not only touched files — emitting a `does_not_match` table (`Doc A:Line | Doc B:Line | Dimension (number|rule|ID|timeline) | Conflict | Canonical Source`). Block locking until conflicts are resolved or explicitly deferred.
3. **Ring 1 (`dept-gate.mjs <= 3x`):** Each department validates its own quantitative `## Measurements` via `node .agent/tools/dept-gate.mjs` (`<= 3` internal loops) and outputs a `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-<role>.md` + `1` row in `.agent-runs/decisions.tsv`, or triggers `🚨 Andon` on loop `> 3`.

## Stage 4 — Ring 2 (`producer-reducer.mjs`), `3`-Sample Spot-Check & Validator Ratchet

Before opening/merging an MR or reporting `Done`, `producer` MUST:
1. **Run `producer-reducer.mjs`:** Verify `context` SHA1 fingerprint, `utilization` solo-dev math, `art-audit` (`STYLE_ANCHOR.md` `lexical_guard:` & Golden Samples), and `receipt` (`challenged_items`, `Executive Digest <= 45` lines; soft-ceiling overrides require explicit `budget_override_reason`).
2. **Personally Pull `3` Random Concrete Records** via `local-scout.mjs` + `read_file`: `1` primary SSOT definition, `1` downstream consumer/enemy row, and `1` UI/roster/checklist cross-reference. Trace ID, exact name, cost/cap/timing, and prerequisite end-to-end against `SSOT`.
3. **Validator Ratchet:** If even `1` spot-checked record drifts, halt merge, audit `100%` of that table class, and dispatch `engineer`/`architect` to add a deterministic parser/assertion (`check-sync.mjs` / unit test).

## Related Playbooks

- [`critical-design-research`](../skills/general/critical-design-research/SKILL.md) — anti-sycophancy & multi-reference critique.
- [`sync`](../skills/general/sync/SKILL.md) — bi-directional GDD/registry/code/GitHub sync.
- [`parallel-dispatch.md`](parallel-dispatch.md) — wave sequencing and `ROLE:` Context Packets.
