---
name: parallel-dispatch
version: "2.1.0"
released: "2026-12-31"
description: Multi-agent orchestration procedure for Point 2-5 tasks using Tier 0/1 compact scouting, SSOT foreign-key freeze, Inner dept-gate.mjs (<= 3x), Point >= 3 Devil's Advocate, Outer producer-reducer.mjs gate, 3-sample spot-checks, and independent QA review.
---

# Workflow: Multi-Agent Studio Dispatch (`2-Ring Verification`)

Used by [`roles/producer`](../skills/roles/producer/SKILL.md) after Director sign-off on the High-Level Overview Plan for any `Point >= 2` assignment.

## 1. Break Details onto GitHub, Scout & Freeze Contracts

1. Decompose the approved Overview Plan into per-department **GitHub Issues** via `node <workspace>/.agent/tools/gh-studio.mjs create --repo <owner/repo> ...`.
2. Score each slice (`C/I/F/V`), route its tier using [model routing](model-routing.md), and sequence waves:
   - **Wave 1 (`Tier 0/1` Compact Scout):** `producer` runs `node <workspace>/.agent/tools/local-scout.mjs --intent packet --project <project_root> --query "<slice>" --cp auto --json` (`Tier 0`). If unknowns remain, dispatch a read-only `research` scout (`Tier 1`) returning a **`<= 30`-line digest** with `path#Lstart-Lend` coordinates (never raw file dumps).
   - **Mandatory Contract Freeze & Scene Lock:** Freeze shared **SSOT Foreign-Key & Parameter Dictionaries** (`Canonical ID | Exact Name | Prerequisite / Owner / Schema | Cost / Cap / Timing` per [executive consistency audit](executive-consistency-audit.md)), `data/` schemas, and `registry.yaml` before Wave 2/3 writers start. At most **one** writer may touch binary/scene files (`.tscn`, `.tres`, `.unity`, `.prefab`, `.uasset`, `.umap`, `index.html`).
   - **Wave 2 (Department Specs & Registry — Inner Loop `<= 3x`):** Parallel specialists (`narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`) update Vietnamese specs (`L1..EOF`) + `registry.yaml`. Each worker validates via `node <workspace>/.agent/tools/dept-gate.mjs` (`<= 3` internal loops), emitting a **`<= 30`-line Compact Handoff** in `.agent-runs/handoffs/<issue>-<role>.md` + `1` row in `.agent-runs/decisions.tsv`, or raising **`🚨 Andon`** on loop `> 3`.
   - **Wave 2.5 (`Point >= 3` Devil's Advocate):** For `Point >= 3`, spawn an independent `Tier 3` `Devil's Advocate` (`qa` or `research`) to attack assumptions, utilization bloat, and cross-system edge cases before implementation locks.
   - **Wave 3 (Implementation — Inner Loop `<= 3x`):** `engineer` and `art-audio` implement code, `data/`, and tests inside exclusive write scopes, passing `dept-gate.mjs` (`log-digest.mjs` for test/build logs) before handoff.

## 2. Build `ROLE:`-Tagged Context Packets

Every subagent prompt MUST begin with `ROLE: <role-id>` on line 1 so `hooks/write-guard.mjs` and telemetry identify its role. Reference root entrypoints (`AGENTS.md`, `.agent/PREFLIGHT.md`, `PROJECT.md`) instead of copying core rules into relayed prompts, and require independent verification of any peer objection, review, or handoff against repo files, contracts, and test evidence rather than blindly obeying or halting on unverified objections.

```text
ROLE: <narrative|designer|balance|level|art-audio|architect|engineer|research|qa>
TASK: <accepted objective, requirements, and deliverable>
ISSUE: #<id, when assigned>
ROOTS: <Studio workspace and game repo paths>
SKILLS TO READ: .agent/skills/roles/<role>/SKILL.md, .agent/skills/general/sync/SKILL.md, .agent/skills/general/hygiene/SKILL.md
CONTEXT FILES: <PROJECT.md, STYLE_ANCHOR.md, registry.yaml, relevant specs + surgical path#Lstart-Lend targets from local-scout.mjs --intent packet>
CONTEXT: <verified findings, FROZEN CONTRACTS & FOREIGN KEYS, director_input_mode, and remaining unknowns>
C: <1-4 or unknown> | I: <1-4 or unknown> | F: <1-4 or unknown> | V: <1-4 or unknown> | POINT: <1-5>
MODEL: <Tier 1-3 host model> | REASONING: <effort>
RATIONALE: <brief evidence for each score and any routing/budget override>
ALLOWED WRITE PATHS: <bounded department paths, or none for research and qa>
LANGUAGE RULE: Living docs in Vietnamese (keep tech/schema IDs in English); code & 1-line comments in English.
VERIFY: <L1..EOF sweep, check-sync.mjs, and node <workspace>/.agent/tools/dept-gate.mjs --role <role> ...>
STOP WHEN: Return <= 30-line Compact Handoff (.agent-runs/handoffs/<issue>-<role>.md) with reproducible ## Measurements, or raise 🚨 Andon after 3 failed loops.
```

## 3. Outer `producer-reducer.mjs` Gate, Spot-Check, Review & Merge

1. **Close Completed Issues & Run `3`-Sample Spot-Check:** Close verified department Issues (`gh-studio.mjs close`) and execute `producer`'s **`3`-Sample Random End-to-End Spot-Check** against `SSOT` ([executive consistency audit](executive-consistency-audit.md)). Ratchet validators on any drift.
2. **Outer `producer-reducer.mjs` Gate:** Run `node <workspace>/.agent/tools/producer-reducer.mjs` (`context`, `utilization`, `art-audit`, `receipt`) + `check-sync.mjs`, update `departments/MOC.md`, commit cleanly (`git`), and open a standardized MR (`mr`) into `main`. (`sync-guard.mjs` hard-blocks stop without a valid receipt unless ending with `?`).
3. **Fresh-Session Adversarial Review & Auto-Merge:** Execute [`../skills/general/adversarial-review/SKILL.md`](../skills/general/adversarial-review/SKILL.md) in a **brand-new independent subagent session per round** at `>=` worker tier:
   - **`Verdict: clean`:** Auto-merge into `main` (`gh-studio.mjs mr-merge --delete-branch`) and verify all milestone Issues are closed.
   - **Fails `3–4` independent sessions:** Stop retrying, reject the MR, report to the Director, revise `documents/<Project Name>/overview-*.md`, and restart cleanly.
