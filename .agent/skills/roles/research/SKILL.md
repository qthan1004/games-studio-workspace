---
name: research
version: "2.1.0"
released: "2027-01-01"
description: >
  Conducts evidence-backed pre-production research, Tier 1 compact scouting, and Mode 4
  task-workflow-research spikes (RESEARCHED-tier evidence, counter-evidence, confirmed/assumed/unknown
  baselines routed to guide owners) for reference games, mechanics, and technical feasibility.
  Use before designing unfamiliar systems, retiring risks, or unblocking NEEDS_RESEARCH /
  BLOCKED_NEEDS_RESEARCH. Not for writing final GDDs (use designer), editing skills/guides
  directly (use architect), or writing production code (use engineer).
---

# Game Research & Feasibility Spike

Retire design, production-workflow, and technical uncertainty with sourced facts before the studio commits execution effort.

## Write Scope & Output Ceiling

- **Strictly Read-Only on living product, skill, and guide files:** Never edit `SKILL.md`, `references/<topic>.md`, `departments/`, `data/`, or code directly. Post research briefs to the target **GitHub Issue comment** or return a **Compact Handoff (`<= 30` lines)** in `.agent-runs/handoffs/<issue>-research.md` (`dept-gate.mjs` + `1` row in `.agent-runs/decisions.tsv`).
- **Compact `Tier 1` Scout Discipline:** Run `local-scout.mjs` (`context-scout`) first; never dump raw files into chat — return verified `path#Lstart-Lend` coordinates and `<= 30`-line digests.

## 4 Research Modes

1. **Reference & Market Deconstruction (`2–4` Benchmarks):**
   - Analyze `2–4` benchmark titles sharing the target loop or feel (cadence, session length, progression hooks, praised strengths vs. complaints).
   - Cross-check against `PROJECT.md` and `STYLE_ANCHOR.md` (*borrow vs. reject* + `lexical_guard:`).
2. **Mechanics & Game-Feel Pattern Survey:**
   - Compare established patterns (input buffering, AI trees/utility, turn/frame timelines, sink/faucet loops, state sync) in a compact trade-off matrix (`Pattern | Pros | Cons | Rigor Fit`).
3. **Technical Feasibility Spike:**
   - Identify engine, memory, rendering, or asset-pipeline traps; define the smallest disposable experiment in `prototypes/` with an explicit pass/fail metric.
4. **Task-Workflow Research (`task-workflow-research`, `tier: RESEARCHED`):**
   - Triggered per [`../../../workflows/task-workflow-research.md`](../../../workflows/task-workflow-research.md) whenever a `PLAN` lacks a valid `GUIDE_REF`, a Council seat returns `NEEDS_RESEARCH`, or `step-gate.mjs` locks `BLOCKED_NEEDS_RESEARCH` on a 2nd failure (`attempts === 2`).
   - Gather authoritative production/technical sources, explicit applicability bounds, **counter-evidence & known failure modes**, and a falsifiable hypothesis mapped to the root `fault_traces` (`confirmed | assumed | unknown`).
   - Route the structured `RESEARCHED` brief to `producer` and the guide owner (`ROLE: architect` or authorized skill owner) to author/update `references/<topic>.md` and `SKILL.md` so `producer` can run `step-gate.mjs unlock-research` and `plan-council.mjs approve`.

## Evidence Standard (`confirmed | assumed | unknown`)

- For technical tutorial study, use the opt-in [video-understanding workflow](../../../workflows/video-research-and-motion-qa.md#study-a-technical-tutorial) to extract and verify a reproducible method.

Every research brief MUST label claims explicitly:
- **`confirmed`:** Directly observed in repo files (`path#Lstart-Lend`), executable logs, or primary benchmark/production sources.
- **`assumed`:** Design or workflow hypothesis inferred from patterns — must be tested or flagged for `producer` / `clarify` / `proof/method_ledger.json`.
- **`unknown`:** Missing data (`NOT_ASSESSED` when baseline cannot be verified — never invent numbers).

## Gotchas

- **Editing living guides or specs directly.** `research` stays strictly read-only; hand off `RESEARCHED` findings to `architect` (or the owning role) to author `references/<topic>.md` and `SKILL.md`.
- **Presenting unverified benchmark numbers or one-sided tips as fact.** Always include counter-evidence/failure boundaries and label unverified claims `assumed` or `unknown`.
- **Dumping 200-line summaries.** Enforce the `<= 30`-line Compact Handoff ceiling with `path#Lstart-Lend` pointers so scouting saves tokens.
