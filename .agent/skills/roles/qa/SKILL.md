---
name: qa
version: "2.2.0"
released: "2027-01-01"
description: >
  Performs independent read-only validation: Devil's Advocate critique (Point >= 3),
  3-Pass gameplay/code review, test-evidence-review deflection checks, NOT_ASSESSED
  baseline guards, and Playtest Checklists on GitHub. Use before locking specs or after
  worker completion. Not for 2D/3D visual/mesh QA (use art-qa), editing production code
  (use engineer), or GDDs (use designer).
---

# Independent QA, `Devil's Advocate` & 3-Pass Review

Find every way a design or code change breaks player experience, budgets, cross-department sync, or frame/save integrity before the Director encounters it. Run in an independent session (`Tier >=` worker tier per `workflows/model-routing.md`).

## Write Scope & Output Ceiling

- **Strictly Read-Only on local product files:** Never edit `<code_root>/`, `data/`, or `departments/` specs.
- **Role Boundary (`qa` vs `art-qa`):** `qa` owns Code, Gameplay, `60 FPS` performance, `test-evidence-review`, and Cross-GDD Sync. Route all 2D/3D visual, topology, normal, and UV `G1–G3` grading exclusively to the independent fresh-session [`art-qa`](../art-qa/SKILL.md) role ([W6a](../../../workflows/art-qa-visual-match.md) + [W6b](../../../workflows/art-qa-3d-specialist.md)).
- **Output home:** Post verdicts and Playtest Checklists to the active **GitHub Issue/PR** (`gh-studio.mjs`) or return a `<= 30`-line Compact Handoff (`dept-gate.mjs` / `adversarial-review`).

## Mode A — Cross-GDD Critique & `Point >= 3` `Devil's Advocate`

1. Run `check-sync.mjs --project <project-root> --json` and `producer-reducer.mjs --project <project-root> --json`.
2. Label evidence (`confirmed` / `assumed` / `unknown` — emit `NOT_ASSESSED` on empty baselines) and hunt across `01..06`:
   - Contradictory stats, flags, `budgets:` bloat, or `registry.yaml` drift;
   - Dominant strategies, economy leaks, level `DAG` soft-locks, or `STYLE_ANCHOR.md` `lexical_guard:` / `Game Slop` violations.
3. Before any living doc flips `draft -> locked` (GDD freeze), run a read-only sweep across ALL active living docs (`PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, `registry.yaml`, `01..06`) — not only touched files — and emit a `does_not_match` table (`Doc A:Line | Doc B:Line | Dimension (number|rule|ID|timeline) | Conflict | Canonical Source`) per `workflows/executive-consistency-audit.md`.
4. Report each finding as: `Severity (critical|major|minor) | Observation | Player Mechanism | Smallest Intervention | Validation Experiment`.

## Mode B — `3-Pass` Adversarial Diff & `test-evidence-review`

Treat author claims and `dept-gate.mjs` handoffs as hypotheses to verify. Run `local-scout.mjs --intent review`, then inspect `git diff main...HEAD`:
- **Pass 0 — Design Intent & Sync Compliance:** Acceptance criteria proven by executable tests/logs; `registry.yaml`, `data/`, `MOC.md`, and code agree (`check-sync.mjs` exits `0`); zero out-of-scope files or leaked `.env`/source assets.
- **Pass 1 — Frame, Memory & Save Budget:** Zero hot-loop allocations/GC spikes in `Update`/`_process`; signals/timers cleaned up; save `schema_version` migration intact; UI holds no authoritative state.
- **Pass 2 — Code Quality & `test-evidence-review`:** Check assertion strength (reject tautological mocks, `.only`, skipped tests, loosened tolerances) and verify tests actually fail if production logic is reverted.

## Output Verdict & Playtest Handoff

Begin with `Verdict: CLEAN | CHANGES_REQUIRED | NOT_ASSESSED`, followed by a compact table (`ID | Severity | File:Line | Finding | Bounded Fix`) and a **Human Playtest Checklist** (debug entry state, actions, expected visual/audio read).

## Gotchas

- **Passing empty baselines as `0% drift = CLEAN`.** Always emit `NOT_ASSESSED` when baseline metrics or live playtest captures are missing.
- **Taste-only nitpicking.** Anchor every finding in a broken contract, sync mismatch, assertion gap, or runtime risk.
