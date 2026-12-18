---
name: parallel-dispatch
version: "1.2.0"
released: "2026-12-17"
description: Multi-agent orchestration procedure for Point 2-5 tasks using GitHub Issues, SSOT foreign-key freeze, ROLE-tagged Context Packets, Scene Locks, 3-sample spot-checks, and independent QA review.
---

# Workflow: Multi-Agent Studio Dispatch

Used by [`roles/producer`](../skills/roles/producer/SKILL.md) after the Director approves the High-Level Overview Plan for any `Point >= 2` assignment.

## 1. Break Details onto GitHub & Freeze Contracts

1. Decompose the approved Overview Plan into per-department **GitHub Issues** via `node <workspace>/.agent/tools/gh-studio.mjs create --repo <owner/repo> ...`.
2. Score each slice, route its model and reasoning effort using [model routing](model-routing.md), and sequence waves:
   - **Wave 1 (Scout):** Read-only `research` subagent gathers codebase facts, genre benchmarks, or technical spike proofs; `producer` runs `node <workspace>/.agent/tools/local-scout.mjs --intent packet --project <project_root> --query "<slice>" --cp auto --json` to embed surgical `path#Lstart-Lend` targets into each packet's `CONTEXT FILES`.
   - **Wave 2 (Department Specs & Registry):** Parallel specialist subagents (`narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`) write Vietnamese living specs under `departments/01..06` and register shared entities/timings in `departments/registry.yaml`.
   - **Mandatory Foreign-Key & Contract Freeze + Scene Lock:** Freeze shared **SSOT Foreign-Key & Parameter Dictionaries** (`Canonical ID | Exact Name | RequiredWeapon/Class/Rig | Cost/Cap` per [executive consistency audit](executive-consistency-audit.md)), `data/` schemas, and `registry.yaml` before parallel Wave 2/3 writers touch coupled IDs across departments. At most **one** writer may touch binary/scene files (`.tscn`, `.tres`, `.unity`, `.prefab`, `.uasset`, `.umap`, `index.html`).
   - **Wave 3 (Implementation):** `engineer` and `art-audio` subagents implement code, `data/`, and tests.

## 2. Build `ROLE:`-Tagged Context Packets

Create subagents with the host's available spawn controls and isolation options. Every subagent prompt MUST begin with `ROLE: <role-id>` on line 1 so configured department guards and telemetry can identify its role; verify those integrations are active rather than assuming the host provides them:

```text
ROLE: <narrative|designer|balance|level|art-audio|architect|engineer|research|qa>
TASK: <accepted objective, requirements, and deliverable>
ISSUE: #<id, when assigned>
ROOTS: <Studio workspace and game repo paths>
SKILLS TO READ: .agent/skills/roles/<role>/SKILL.md, .agent/skills/general/sync/SKILL.md, .agent/skills/general/hygiene/SKILL.md
CONTEXT FILES: <PROJECT.md, STYLE_ANCHOR.md, registry.yaml, relevant specs + surgical path#Lstart-Lend targets from local-scout.mjs --intent packet>
CONTEXT: <verified findings, settled decisions, FROZEN CONTRACTS & FOREIGN KEYS, and remaining unknowns>
C: <score or unknown>
I: <score or unknown>
F: <score or unknown>
V: <score or unknown>
POINT: <final Point or provisional scout Point>
MODEL: <requested or inherited model>
REASONING: <requested or inherited effort>
RATIONALE: <brief evidence for each score and any routing exception>
ALLOWED WRITE PATHS: <bounded department paths, or none for research and qa>
LANGUAGE RULE: Living docs in Vietnamese (keep tech/schema IDs in English); code & 1-line comments in English.
VERIFY: <verification steps, L1..EOF stale-section & foreign-key sweep, and required evidence>
STOP WHEN: <completion criteria and report format>
```

## 3. Issue Closure, Fresh-Session Adversarial Review & Auto-Merge

1. Close each completed department Issue as soon as its deliverable is verified (`node <workspace>/.agent/tools/gh-studio.mjs close --repo <owner/repo> --issue <id>`). Verify worker completion and use the host's available lifecycle controls to stop unnecessary active work; do not invent a termination API for completed sessions.
2. Execute the mandatory **Producer `3`-Sample Random End-to-End Spot-Check** ([executive consistency audit](executive-consistency-audit.md)) across touched files against `SSOT`. If any prose-table or foreign-key drift appears, halt merge, audit the full table class, and upgrade deterministic validators (`verify-*.mjs` / `check-sync.mjs`).
3. Run `node <workspace>/.agent/tools/check-sync.mjs --project <project-root> --json`, update `departments/MOC.md`, commit cleanly (`git` skill), and open a standardized MR (`mr` skill) into `main`.
4. Execute [`../skills/general/adversarial-review/SKILL.md`](../skills/general/adversarial-review/SKILL.md) in a **brand-new independent subagent session per round**. Apply the QA model and effort requirements in [model routing](model-routing.md).
   - **`Verdict: clean`:** Auto-merge into `main` (`gh-studio.mjs mr-merge --delete-branch`) and verify all milestone Issues are closed.
   - **Fails `3–4` independent sessions:** Stop retrying, reject the MR, report to the Director, revise `documents/<Project Name>/overview-*.md`, and restart cleanly.
