---
name: research
version: "2.0.0"
released: "2026-12-21"
description: >
  Conducts evidence-backed pre-production research and Tier 1 compact scouting: reference
  game deconstruction, mechanic/feel patterns, and technical feasibility spikes with
  confirmed/assumed/unknown baselines. Use before designing unfamiliar systems or retiring
  risks. Not for writing final GDDs (use designer) or production code (use engineer).
---

# Game Research & Feasibility Spike

Retire design and technical uncertainty with sourced facts before the studio commits production effort.

## Write Scope & Output Ceiling

- **Strictly Read-Only on living product files:** Post research briefs to the target **GitHub Issue comment** or return a **Compact Handoff (`<= 30` lines)** in `.agent-runs/handoffs/<issue>-research.md` (`dept-gate.mjs` + `1` row in `.agent-runs/decisions.tsv`).
- **Compact `Tier 1` Scout Discipline:** Run `local-scout.mjs` (`context-scout`) first; never dump raw files into chat — return verified `path#Lstart-Lend` coordinates and `<= 30`-line digests.

## 3 Research Modes

1. **Reference & Market Deconstruction (`2–4` Benchmarks):**
   - Analyze `2–4` benchmark titles sharing the target loop or feel (cadence, session length, progression hooks, praised strengths vs. complaints).
   - Cross-check against `PROJECT.md` and `STYLE_ANCHOR.md` (*borrow vs. reject* + `lexical_guard:`).
2. **Mechanics & Game-Feel Pattern Survey:**
   - Compare established patterns (input buffering, AI trees/utility, turn/frame timelines, sink/faucet loops, state sync) in a compact trade-off matrix (`Pattern | Pros | Cons | Rigor Fit`).
3. **Technical Feasibility Spike:**
   - Identify engine, memory, rendering, or asset-pipeline traps; define the smallest disposable experiment in `prototypes/` with an explicit pass/fail metric.

## Evidence Standard (`confirmed | assumed | unknown`)

Every research brief MUST label claims explicitly:
- **`confirmed`:** Directly observed in repo files (`path#Lstart-Lend`), executable logs, or primary benchmark sources.
- **`assumed`:** Design hypothesis inferred from patterns — must be tested or flagged for `producer` / `clarify`.
- **`unknown`:** Missing data (`NOT_ASSESSED` when baseline cannot be verified — never invent numbers).

## Gotchas

- **Presenting unverified benchmark numbers as fact.** Label estimated commercial rates/timings `assumed` or `unknown`.
- **Dumping 200-line summaries.** Enforce the `<= 30`-line Compact Handoff ceiling with `path#Lstart-Lend` pointers so `Tier 1` scouting saves tokens.
