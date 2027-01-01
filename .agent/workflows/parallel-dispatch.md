---
name: parallel-dispatch
version: "2.2.0"
released: "2027-01-01"
description: Multi-agent orchestration procedure for Point 2-5 tasks using explicit Point 1-5 model floors, ASSET_DIR/STEP_GATE mechanical gating, SSOT foreign-key freeze, Inner dept-gate.mjs (<= 3x), Point >= 3 Devil's Advocate, Outer producer-reducer.mjs gate, 3-sample spot-checks, and independent QA review.
---

# Workflow: Multi-Agent Studio Dispatch (`2-Ring & Step-Gate Verification`)

Used by [`roles/producer`](../skills/roles/producer/SKILL.md) after Director sign-off on the High-Level Overview Plan for any `Point >= 2` assignment.

## 1. Break Details onto GitHub, Scout & Freeze Contracts

1. Decompose the approved Overview Plan into per-department **GitHub Issues** via `node <workspace>/.agent/tools/gh-studio.mjs create --repo <owner/repo> ...`.
2. Score each slice (`C/I/F/V`), assign an explicit `Model` from the **`Point 1–5` matrix** in [model routing](model-routing.md) (never omit `Model` or pass `"inherit"`; enforce the **`Point >= 4` mandatory floor** for all Artist/2D-3D/Character/Visual-QA work), and sequence waves:
   - **Wave 1 (`Tier 0/1` Compact Scout):** `producer` runs `node <workspace>/.agent/tools/local-scout.mjs --intent packet --project <project_root> --query "<slice>" --cp auto --json` (`Tier 0`). If unknowns remain, dispatch a read-only `research` scout (`Tier 1`, explicit `flash`/`haiku`) returning a **`<= 30`-line digest** with `path#Lstart-Lend` coordinates (never raw file dumps).
   - **Mandatory Contract Freeze & Scene Lock:** Freeze shared **SSOT Foreign-Key & Parameter Dictionaries** (`Canonical ID | Exact Name | Prerequisite / Owner / Schema | Cost / Cap / Timing` per [executive consistency audit](executive-consistency-audit.md)), `data/` schemas, and `registry.yaml` before Wave 2/3 writers start. At most **one** writer may touch binary/scene files (`.tscn`, `.tres`, `.unity`, `.prefab`, `.uasset`, `.umap`, `index.html`).
   - **Wave 2 (Department Specs & Registry — Inner Loop `<= 3x`):** Parallel specialists (`narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`) update Vietnamese specs (`L1..EOF`) + `registry.yaml`. Each worker validates via `node <workspace>/.agent/tools/dept-gate.mjs` (`<= 3` internal loops), emitting a **`<= 30`-line Compact Handoff** in `.agent-runs/handoffs/<issue>-<role>.md` + `1` row in `.agent-runs/decisions.tsv`, or raising **`🚨 Andon`** on loop `> 3`.
   - **Wave 2.5 (`Point >= 3` Devil's Advocate):** For `Point >= 3`, spawn an independent `Tier 3` `Devil's Advocate` (`qa` or `research`) to attack assumptions, utilization bloat, and cross-system edge cases before implementation locks.
   - **Wave 3 (Implementation & Asset Step-Gates — Inner Loop `<= 3x`):** `engineer` and `art-audio` implement code, `data/`, tests, and assets inside exclusive write scopes. For assets (`Author != Judge`), `art-audio` passes `G0` and submits target artifacts + `proof/*_submission.json` (`Human Audit Pack`) while freely selecting or switching technical solutions across retries (`hooks/art-step-guard.mjs` unlocks `assembled/` and `showcase/` only after `G0` + `G1` `PASS`). For `G1..G3`, `producer` dispatches a fresh `Point >= 4` `ROLE: art-qa` session ([`art-qa`](../skills/roles/art-qa/SKILL.md)) to grade `5–12`-line Vietnamese `qc_evidence/<stem>.{qa.json,md}` (`W6a`/`W6b`) before `producer` runs `node <workspace>/.agent/tools/step-gate.mjs` (`min(Track A, Track B) >= 95.0%`) and `G4` `prune-qc --approved` (keeping `proof/`). Pass `dept-gate.mjs` (`log-digest.mjs` for test/build logs) before handoff.

## 2. Build `ROLE:`-Tagged Context Packets

Every non-utility subagent prompt MUST satisfy [`hooks/subagent-dispatch-guard.mjs`](../hooks/subagent-dispatch-guard.mjs): begin with `ROLE: <role-id>`, include `C/I/F/V`, `POINT: 2..5`, existing `SKILLS TO READ:` paths, and an explicit `Model` tool argument matching its Point floor. Reference root entrypoints (`AGENTS.md`, `.agent/PREFLIGHT.md`, `PROJECT.md`) instead of copying core rules into relayed prompts, and require independent verification of any peer objection, review, or handoff against repo files, contracts, and test evidence rather than blindly obeying or halting on unverified objections.

For art/3D/character/hair dispatches, include optional **`ASSET_DIR:`** and **`STEP_GATE:`** headers so `hooks/subagent-dispatch-guard.mjs` enforces mechanical gate order automatically (`STEP_GATE: G1` requires `G0 === PASS` and blocks `BLOCKED_NEEDS_SPLITTING`; `STEP_GATE: G2` requires `G0 === PASS && G1 === PASS`; `STEP_GATE: G3` requires `G0 === PASS && G1 === PASS && G2 === PASS`):

```text
ROLE: <narrative|designer|balance|level|art-audio|art-qa|architect|engineer|research|qa>
TASK: <accepted objective, requirements, and deliverable>
ISSUE: #<id, when assigned>
ROOTS: <Studio workspace and game repo paths>
SKILLS TO READ: .agent/skills/roles/<role>/SKILL.md, .agent/skills/general/sync/SKILL.md, .agent/skills/general/hygiene/SKILL.md
CONTEXT FILES: <PROJECT.md, STYLE_ANCHOR.md, registry.yaml, relevant specs + surgical path#Lstart-Lend targets from local-scout.mjs --intent packet>
CONTEXT: <verified findings, FROZEN CONTRACTS & FOREIGN KEYS, director_input_mode, and remaining unknowns>
ASSET_DIR: <optional: asset directory path for step-gate.mjs receipt checks>
STEP_GATE: <optional: G1 | G2 | G3 when dispatching a gated art/3D stage>
TARGET_SHA256: <optional: sha256 when dispatching art-qa>
C: <1-4> | I: <1-4> | F: <1-4> | V: <1-4> | POINT: <2-5>
MODEL: <explicit Point 2-5 host model, never "inherit"> | REASONING: <effort>
RATIONALE: <brief evidence for each score and any routing/budget override>
ALLOWED WRITE PATHS: <bounded department paths, qc_evidence/*.{qa.json,md} only for art-qa, or none for research and qa>
LANGUAGE RULE: Living docs & 5-12 line Vietnamese qc_evidence/*.{md,qa.json} via ROLE: art-qa only (keep JSON keys & tech/schema IDs in English); skills, workflows, code & 1-line comments in English.
VERIFY: <L1..EOF sweep, step-gate.mjs (if asset), check-sync.mjs, and node <workspace>/.agent/tools/dept-gate.mjs --role <role> ...>
STOP WHEN: Return <= 30-line Compact Handoff (.agent-runs/handoffs/<issue>-<role>.md) with reproducible ## Measurements, or raise 🚨 Andon after 3 failed loops.
```

## 3. Outer `producer-reducer.mjs` Gate, Spot-Check, Review & Merge

1. **Close Completed Issues & Run `3`-Sample Spot-Check:** Close verified department Issues (`gh-studio.mjs close`) and execute `producer`'s **`3`-Sample Random End-to-End Spot-Check** against `SSOT` ([executive consistency audit](executive-consistency-audit.md)). Ratchet validators on any drift.
2. **Outer `producer-reducer.mjs` Gate:** Run `node <workspace>/.agent/tools/producer-reducer.mjs` (`context`, `utilization`, `art-audit`, `receipt`) + `check-sync.mjs`, verify approved assets ran `step-gate.mjs prune-qc --approved` (`G4`), update `departments/MOC.md`, commit cleanly (`git`), and open a standardized MR (`mr`) into `main`. (`sync-guard.mjs` hard-blocks stop without a valid receipt or while a step-gate is `ITERATING`, unless ending with `?` or `🚨 Andon`).
3. **Fresh-Session Adversarial Review & Auto-Merge:** Execute [`../skills/general/adversarial-review/SKILL.md`](../skills/general/adversarial-review/SKILL.md) in a **brand-new independent subagent session per round** at `>=` worker tier:
   - **`Verdict: clean`:** Auto-merge into `main` (`gh-studio.mjs mr-merge --delete-branch`) and verify all milestone Issues are closed.
   - **Fails `3–4` independent sessions:** Stop retrying, reject the MR, report to the Director, revise `documents/<Project Name>/overview-*.md`, and restart cleanly.
