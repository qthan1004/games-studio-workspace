---
name: task-workflow-research
version: "1.0.0"
released: "2027-01-01"
description: Dynamic Specialist Review Council (PLAN -> COUNCIL_REVIEW -> PRODUCER APPROVE -> STEP-BY-STEP EXECUTE), Inter-Part Downstream Readiness Gate, 3-tier specialist guide selection, instant and 2nd-failure BLOCKED_NEEDS_RESEARCH triggers, 4-tier evidence maturity, and 8-part reference guide maintenance.
---

# Workflow: Dynamic Specialist Review Council & Task-Workflow Research

Applies to every `Point >= 3` assignment and every multi-part build. Locks specialist verification before execution and forces structured research whenever a guide is missing, challenged, or fails twice on the same gate.

## 1. 3-Tier Guide Selection (`GUIDE_REF:`) & File Structure

Resolve the task guide top-down before writing a `PLAN` (read only the narrowest matching guide; zero bulk-loading):

1. **Tier 1 — Project Specialist Tier:** Engine-, genre-, or game-specific skills inside the active game repository.
2. **Tier 2 — Shared R&D Lab Tier:** Reusable cross-project craft skills maintained inside dedicated R&D Lab skill directories.
3. **Tier 3 — Studio General & Role Tier:** Workspace-wide `.agent/skills/` and `.agent/workflows/` playbooks.

- **Concise `SKILL.md` (`<= 150` lines):** Every `SKILL.md` acts strictly as a routing index pointing to deep guides in `references/<topic>.md`. Never stuff multi-hundred-line procedures or trial logs into `SKILL.md`.
- **Execution Ledger (`proof/method_ledger.json`):** Record controlled experiments, rejected methods, and winning parameter sets per asset/task in `proof/method_ledger.json` (retained with `proof/` after `G4` `prune-qc --approved`).

## 2. Dynamic Specialist Review Council & Inter-Part Readiness Gate

Never dispatch fire-and-forget execution on `Point >= 3` or multi-part work. Run this 7-step cycle **before Part 1** and **between every sequential Part `N` and Part `N+1`**:

1. **`DISPATCH_STAGE: PLAN` (Read-Only):** Author subagent inspects requirements, prior passing outputs, and `GUIDE_REF`, then returns a Detailed Plan, Complete-Part Separation table (complete unoccluded parts -> assemble), and downstream readiness assumptions. Hooks (`write-guard.mjs`, `art-step-guard.mjs`) block all file writes and mutating shell commands.
2. **Producer Completeness Audit:** `producer` checks scope coverage, complete-part separation, and alignment with Part `N` before convening reviewers.
3. **`DISPATCH_STAGE: COUNCIL_REVIEW` (Parallel, Read-Only, Fresh Sessions):** `producer` convenes `1–3` domain-matched `COUNCIL_SEAT:` reviewers (distinct conversations from author and producer):
   - **3D / Character / Modular Asset (`>= 2` seats):** `art-audio` (Art & Tech-Art / Rigging Specialist) + `art-qa` (Criteria & Measurement Lead) + optional `architect` (Engine/Rig Integration). Mandatory checks: unoccluded complete-part separation, topology/UV/shader plan, **rig/bone pivots, gaze/blink/pose deformation, mating clearance**, `occluder_mask_png`, and source crop aspect integrity.
   - **Gameplay / Architecture / Systems (`>= 1–2` seats):** `architect` + `designer` or `balance` + `qa`. Mandatory checks: module boundaries, save migration, `60 FPS` budget, GDD/balance parity, negative paths, and test coverage.
4. **Independent Critique (`APPROVE | REVISE | NEEDS_RESEARCH`):**
   - If any seat returns **`NEEDS_RESEARCH`** or `GUIDE_REF` is missing/inadequate -> stop and run **Section 3 (Trigger A)** immediately before attempt 1.
   - If any seat returns **`REVISE`** -> author resolves objections and resubmits the revised plan to the Council.
5. **Mechanical Council Approval (`plan-council.mjs`):** Once all seats vote `APPROVE`, `producer` mints the immutable plan receipt locking real conversation provenance (`Council != Author != Producer`), guide SHA-256, and previous part hash:

```bash
node .agent/tools/plan-council.mjs approve \
  --plan-session <planConvId> \
  --council "<convId1>:<seat1>:APPROVE,<convId2>:<seat2>:APPROVE" \
  --guide-ref <guide_path> \
  --separation "<complete-part split summary>" \
  --downstream "<rig/deformation/QA/engine readiness summary>" \
  [--prev-part-sha256 <part_n_target_sha256>]
```

6. **`DISPATCH_STAGE: EXECUTE` (Scoped Single Part):** `producer` unlocks execution with `PLAN_RECEIPT:`, `GUIDE_REF:`, and `PIECE:` (verified by `hooks/subagent-dispatch-guard.mjs`).
7. **Inter-Part Handoff:** Once Part `N` clears its gate, lock its `targetSha256` as `--prev-part-sha256` and repeat Steps 1–6 for Part `N+1`.

## 3. Research Triggers: Pre-Attempt-1 & 2nd-Failure Lock (`BLOCKED_NEEDS_RESEARCH`)

| Trigger | Condition | Mandatory Recovery Sequence |
|---|---|---|
| **Trigger A · Instant (Pre-Attempt-1)** | Missing `GUIDE_REF`, out-of-scope guide, or Council verdict `NEEDS_RESEARCH` | Halt `EXECUTE` -> dispatch read-only `ROLE: research` (Mode 4) -> guide owner (`ROLE: architect` or authorized skill owner) writes/updates `references/<topic>.md` & indexes `SKILL.md` -> re-run `COUNCIL_REVIEW` + `plan-council.mjs approve`. |
| **Trigger B · 2nd Failure Lock** | Same gate (`G1`/`G2`/`G3`) fails on `attempts === 2` -> `step-gate.mjs` sets **`BLOCKED_NEEDS_RESEARCH`** + records `lockedGuideSha256` | `subagent-dispatch-guard.mjs` blocks attempt 3 and `sync-guard.mjs` blocks turn stop until: (1) `ROLE: research` investigates the root `fault_traces`, (2) guide owner updates `references/<topic>.md` (changing SHA-256 vs `lockedGuideSha256`) and logs failed method in `proof/method_ledger.json`, (3) `producer` runs `unlock-research` below, (4) `plan-council.mjs approve` re-approves before attempt 3. |

```bash
node .agent/tools/step-gate.mjs unlock-research \
  --asset-dir <dir> --piece <piece> --gate <G1|G2|G3> \
  --guide-ref <updated_guide_path> --hypothesis "<falsifiable fix hypothesis>"
```

`unlock-research` preserves `attempts = 2` so a 3rd failed attempt still trips **`🚨 Andon`** escalation instead of resetting retry counts.

## 4. 4-Tier Evidence Maturity (+ `REJECTED`)

| Tier | Mandatory Promotion Evidence |
|---|---|
| `RESEARCHED` | `ROLE: research` cross-checks authoritative sources, states applicability bounds, counter-evidence, and testable predictions (`confirmed/assumed/unknown`) with source links. |
| `EXPERIMENTAL` | Controlled trials (locked reference, camera, lighting; **1 variable changed per run**) logging both gains and non-improvements in `proof/method_ledger.json`. |
| `VERIFIED` | Independent QA clears target case (`art-qa` `min(Track A, Track B) >= 95.0%` for art; `qa` sign-off for code/systems). |
| `REUSABLE` | Fresh clean-session agent discovers the guide via `SKILL.md`, applies it successfully to a second distinct case, passes independent QA + prior-case non-regression (plus Director Golden Sample for art). |
| `REJECTED` | Reproducible failure evidence with explicit boundary conditions -> banned as default inside that scope. |

## 5. Standard 8-Part Guide Template (`references/<topic>.md`)

Every specialist guide in `references/<topic>.md` uses these 8 sections:
1. **Scope, Maturity Tier & Primary Sources** — applicability bounds, current tier, verified citations.
2. **Anatomy / Operating Principles** — core visual, geometric, or architectural mechanics.
3. **Complete-Part Separation & Dependencies** — unoccluded part boundaries, ownership, coupling matrix.
4. **Step-by-Step Procedure** — reproducible workflow and single-variable A/B controls.
5. **Downstream Integration & Deformation / Engine Checks** — rigging, bone pivots, blendshapes/animation, assembly clearance, export replay, or runtime contracts.
6. **Verification Criteria & Quantitative Metrics** — exact QA metrics, masks, thresholds, and non-regression checks.
7. **Troubleshooting Matrix** — symptom -> isolated pass -> root cause -> structural fix.
8. **Alternatives, Rejection Boundaries & Promotion Path** — fallback methods, `REJECTED` traps, and criteria to advance tier.

## 6. Director Checkpoints, Mid-Run Feedback & `False-Pass Ratchet`

- **3 Concise Checkpoints (`1–3` lines in Vietnamese):** Report to the Director at **(1) Start** (trigger & research focus), **(2) Updated** (guide path + SHA-256 + council receipt), and **(3) Tested** (verified metric delta + next gate).
- **Mid-Run Feedback & `False-Pass Ratchet`:** When Director feedback or `H1`/`H2` audit catches an escaped defect, immediately revert the step receipt to `ITERATING`, add a Canary Regression Test, update `references/<topic>.md` / `proof/method_ledger.json`, and require fresh Council approval before resuming.
