---
name: parallel-dispatch
version: "2.3.0"
released: "2027-01-01"
description: Multi-agent orchestration procedure for Point 2-5 tasks using explicit Point 1-5 model floors, Dynamic Specialist Review Council (DISPATCH_STAGE PLAN/COUNCIL_REVIEW/EXECUTE via plan-council.mjs), Inter-Part Downstream Readiness, task-workflow-research (BLOCKED_NEEDS_RESEARCH), ASSET_DIR/STEP_GATE gating, 2-Ring verification, and independent QA review.
---

# Workflow: Multi-Agent Studio Dispatch (`Council, 2-Ring & Step-Gate Verification`)

Used by [`roles/producer`](../skills/roles/producer/SKILL.md) after Director sign-off on the High-Level Overview Plan for any `Point >= 2` assignment. Pair with [task-workflow-research](task-workflow-research.md) on every `Point >= 3` or multi-part task.

## 1. Break Details onto GitHub, Scout & Freeze Contracts

1. Decompose the approved Overview Plan into per-department **GitHub Issues** via `node <workspace>/.agent/tools/gh-studio.mjs create --repo <owner/repo> ...`.
2. Score each slice (`C/I/F/V`), assign an explicit `Model` from the **`Point 1–5` matrix** in [model routing](model-routing.md) (never omit `Model` or pass `"inherit"`; enforce **`Point >= 4`** for all Artist/2D-3D/Character/Visual-QA work), and sequence waves:
   - **Wave 1 (`Tier 0/1` Compact Scout):** `producer` runs `node <workspace>/.agent/tools/local-scout.mjs --intent packet --project <project_root> --query "<slice>" --cp auto --json` (`Tier 0`). If unknowns remain, dispatch read-only `research` (`Tier 1`, explicit `flash`/`haiku`) returning a `<= 30`-line digest with `path#Lstart-Lend` coordinates.
   - **Mandatory Contract Freeze & Scene Lock:** Freeze shared **SSOT Foreign-Key & Parameter Dictionaries** ([executive consistency audit](executive-consistency-audit.md)), `data/` schemas, and `registry.yaml` before Wave 2/3 writers start. At most **one** writer may touch binary/scene files (`.tscn`, `.tres`, `.unity`, `.prefab`, `.uasset`, `.umap`, `index.html`).
   - **Wave 2 (Department Specs & Registry — Inner Loop `<= 3x`):** Parallel specialists (`narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`) update Vietnamese specs (`L1..EOF`) + `registry.yaml`. Validate via `dept-gate.mjs` (`<= 3` loops) -> `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-<role>.md` + `1` row in `.agent-runs/decisions.tsv`, or `🚨 Andon`.
   - **Wave 2.5 (`Point >= 3` Devil's Advocate):** Spawn an independent `Tier 3` `Devil's Advocate` (`qa` or `research`) to attack assumptions, utilization bloat, and cross-system edge cases before implementation locks.
   - **Wave 3 (Council-Gated Step-by-Step Execution & Asset Step-Gates):**
     - For every `Point >= 3` task and every sequential part boundary (**before Part 1** and **after Part `N` passes before opening Part `N+1`**), run the **Dynamic Specialist Review Council** ([task-workflow-research](task-workflow-research.md)): `DISPATCH_STAGE: PLAN` (read-only) -> `producer` audit -> `1–3` parallel read-only `COUNCIL_REVIEW` seats -> `node .agent/tools/plan-council.mjs approve` (locking `--prev-part-sha256` from Part `N`) -> `DISPATCH_STAGE: EXECUTE` for the single approved `PIECE:`.
     - **Research Triggers:** If `GUIDE_REF:` is missing or any Council seat votes `NEEDS_RESEARCH`, halt before attempt 1 and execute `task-workflow-research`. If `G1`/`G2`/`G3` fails on attempt `2`, `step-gate.mjs` locks **`BLOCKED_NEEDS_RESEARCH`**; attempt 3 stays blocked until `research` + guide owner updates `references/<topic>.md` (new SHA-256), `step-gate.mjs unlock-research --guide-ref ... --hypothesis "..."` succeeds, and `plan-council.mjs approve` re-approves.
     - **Asset `Author != Judge` Gates (`G0..G4`):** `art-audio` passes `G0` and submits target artifacts + `proof/*_submission.json` (`hooks/art-step-guard.mjs` unlocks `assembled/` and `showcase/` only after `G0` + `G1` `PASS`). For `G1..G3`, `producer` dispatches a fresh `Point >= 4` [`ROLE: art-qa`](../skills/roles/art-qa/SKILL.md) session ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) writing `qc_evidence/<stem>.{qa.json,md}` before `producer` runs `step-gate.mjs` (`min(Track A, Track B) >= 95.0%`) and `G4` `prune-qc --approved` (keeping `proof/`).

## 2. Dynamic Specialist Review Council Seat Mapping

Convene only the `1–3` roles relevant to downstream risks (never blast unrelated departments):

| Work Domain | Mandatory `COUNCIL_SEAT:` Composition | Required Pre-`EXECUTE` Readiness Checks |
|---|---|---|
| **3D / Character / Modular Asset** *(min `>= 2` seats)* | `art-audio` (`Art/Tech-Art/Rigging`), `art-qa` (`Criteria Lead`), optional `architect` (`Engine Integration`) | Complete unoccluded part separation (`occluded_in_assembly`), topology/UV/shader plan, **rig/bone pivots, gaze/blink/pose deformation, mating clearance**, `occluder_mask_png`, `source_crop_box` aspect lock |
| **Gameplay / Architecture / Systems** *(min `>= 1–2` seats)* | `architect`, `designer` or `balance`, `qa` | Module boundaries, versioned save migration, `60 FPS` budget, GDD/balance SSOT alignment, negative edge cases, executable test plan |

## 3. Build `ROLE:`-Tagged Context Packets (`PLAN | COUNCIL_REVIEW | EXECUTE`)

Every non-utility subagent prompt MUST satisfy [`hooks/subagent-dispatch-guard.mjs`](../hooks/subagent-dispatch-guard.mjs): begin with `ROLE: <role-id>`, pass an explicit `Model` matching its Point floor, and include `C/I/F/V`, `POINT: 2..5`, existing `SKILLS TO READ:` paths, and (for `Point >= 3` writers or Council reviews) `DISPATCH_STAGE:`. Reference root entrypoints instead of duplicating core rules, and require independent verification of peer objections against repo evidence.

- **`DISPATCH_STAGE: PLAN` & `COUNCIL_REVIEW`:** Strictly **read-only** (`hooks/write-guard.mjs` and `hooks/art-step-guard.mjs` deny file writes and mutating shell calls). `COUNCIL_REVIEW` adds `COUNCIL_SEAT:`.
- **`DISPATCH_STAGE: EXECUTE` (`Point >= 3`):** `subagent-dispatch-guard.mjs` requires a valid existing `GUIDE_REF:` and an approved `PLAN_RECEIPT:` (`>= 2` art seats / `>= 1` non-art seat, unanimous `APPROVE`, `Council != Author != Producer`, matching `--prev-part-sha256` when a prior part passed `G1`/`G2`), plus `ASSET_DIR:` / `STEP_GATE:` (`G1` requires `G0 === PASS`; `G2` requires `G0 & G1 === PASS`; `G3` requires `G0..G2 === PASS`; denies when `BLOCKED_NEEDS_RESEARCH` is active).

```text
ROLE: <narrative|designer|balance|level|art-audio|art-qa|architect|engineer|research|qa>
DISPATCH_STAGE: <PLAN | COUNCIL_REVIEW | EXECUTE>
COUNCIL_SEAT: <required on COUNCIL_REVIEW: e.g. art-tech-rigging | art-qa-criteria | engine-architect | qa-review>
TASK: <accepted objective, requirements, and deliverable>
ISSUE: #<id, when assigned>
ROOTS: <Studio workspace and game repo paths>
SKILLS TO READ: .agent/skills/roles/<role>/SKILL.md, .agent/skills/general/sync/SKILL.md, .agent/skills/general/hygiene/SKILL.md
GUIDE_REF: <required on Point >= 3 PLAN/EXECUTE: resolved 3-tier specialist guide path>
PLAN_RECEIPT: <required on Point >= 3 EXECUTE: plan-council.mjs approve receipt path>
PIECE: <optional: locked active part_id for single-part execution or inter-part review>
CONTEXT FILES: <PROJECT.md, STYLE_ANCHOR.md, registry.yaml, relevant specs + surgical path#Lstart-Lend targets>
CONTEXT: <verified findings, FROZEN CONTRACTS & FOREIGN KEYS, director_input_mode, previous part targetSha256>
ASSET_DIR: <optional: asset directory path for step-gate.mjs receipt checks>
STEP_GATE: <optional: G1 | G2 | G3 when dispatching a gated art/3D stage>
TARGET_SHA256: <optional: sha256 when dispatching art-qa>
C: <1-4> | I: <1-4> | F: <1-4> | V: <1-4> | POINT: <2-5>
MODEL: <explicit Point 2-5 host model, never "inherit"> | REASONING: <effort>
RATIONALE: <brief evidence for each score and any routing/budget override>
ALLOWED WRITE PATHS: <none during PLAN/COUNCIL_REVIEW/research/qa; qc_evidence/*.{qa.json,md} for art-qa; bounded paths on EXECUTE>
LANGUAGE RULE: Living docs & 5-12 line Vietnamese qc_evidence/*.{md,qa.json} via ROLE: art-qa only (English JSON keys & IDs); skills, workflows, code & 1-line comments in English.
VERIFY: <L1..EOF sweep, step-gate.mjs (if asset), check-sync.mjs, and dept-gate.mjs --role <role> ...>
STOP WHEN: Return <= 30-line Compact Handoff (.agent-runs/handoffs/<issue>-<role>.md) with ## Measurements, or raise 🚨 Andon after 3 failed loops.
```

## 4. Outer `producer-reducer.mjs` Gate, Spot-Check, Review & Merge

1. **Close Completed Issues & Run `3`-Sample Spot-Check:** Close verified department Issues (`gh-studio.mjs close`) and run `producer`'s **`3`-Sample Random End-to-End Spot-Check** against `SSOT` ([executive consistency audit](executive-consistency-audit.md)). Ratchet validators on any drift.
2. **Outer `producer-reducer.mjs` Gate:** Run `producer-reducer.mjs` (`context`, `utilization`, `art-audit`, `receipt`) + `check-sync.mjs`, verify approved assets ran `step-gate.mjs prune-qc --approved` (`G4`), update `departments/MOC.md`, commit cleanly (`git`), and open a standardized MR (`mr`). (`sync-guard.mjs` hard-blocks stop without a valid receipt or while a step-gate is `ITERATING` or `BLOCKED_NEEDS_RESEARCH`, unless ending with `?` or `🚨 Andon`).
3. **Fresh-Session Adversarial Review & Auto-Merge:** Execute [`../skills/general/adversarial-review/SKILL.md`](../skills/general/adversarial-review/SKILL.md) in a **fresh independent session per round** at `>=` worker tier:
   - **`Verdict: clean`:** Auto-merge into `main` (`gh-studio.mjs mr-merge --delete-branch`) and confirm all target Issues are closed.
   - **Fails `3–4` independent sessions:** Halt, reject the MR, report to Director, revise `documents/<Project Name>/overview-*.md`, and restart cleanly.
