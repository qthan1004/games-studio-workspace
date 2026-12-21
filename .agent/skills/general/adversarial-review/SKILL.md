---
name: adversarial-review
version: "2.0.0"
released: "2026-12-21"
description: >
  Performs independent, read-only adversarial diff review in a fresh isolated session before
  merging any MR: hunts acceptance gaps, 2-Ring receipt integrity, negative paths, blast
  radius, test integrity, and deflection, auto-merging on clean or escalating after 3-4
  failed sessions. Not for authoring production fixes (use engineer).
---

# Independent Adversarial Review & Autonomous MR Gate

Find every way a finished change fails the accepted intent before the Director does. The reviewer is **strictly read-only** and **independent of the author**.

## Mandatory Session Isolation (`1 Round = 1 Fresh Session`)

- **Fresh session per round:** Every review attempt MUST spawn a **brand-new subagent session** (`Tier >=` highest worker tier per `workflows/model-routing.md`); never reuse a prior reviewer session. Read `PROJECT.md`, `STYLE_ANCHOR.md`, and `.agent/PREFLIGHT.md` directly.
- **No hanging reviewers:** After a verdict, `producer` uses host lifecycle controls to stop unnecessary active work.
- **Proportional depth:** For `Point 1` trivial edits, `producer` may review directly if not the author; for all `Point >= 2` MRs, spawn a dedicated read-only reviewer (`ROLE: qa`).

## Inputs

1. **Accepted Contract:** Director's verbatim request (`director_input_mode`), locked `documents/<Project Name>/overview-*.md`, `departments/01..06`, and `registry.yaml`.
2. **Ground-Truth Diff & 2-Ring Receipts:** Run `local-scout.mjs --intent review` (`context-scout`), `git diff <base>...HEAD`, `git status -sb`, and inspect `.agent-runs/handoffs/` + `.agent-runs/producer-gate/*.json`.
3. **Author Report as Claims Only:** Treat every worker claim as a hypothesis to verify, never as proof.

## 8-Point Adversarial Hunt (Check Every Item)

1. **Acceptance & 2-Ring Proof:** Locate direct test/runtime proof for each requirement, verify `dept-gate.mjs` / `producer-reducer.mjs` receipts match current `HEAD`, and reject `0`-baseline false passes (`NOT_ASSESSED` guard).
2. **Negative & Boundary Paths:** Invalid/empty inputs, timeout/offline fallbacks, race conditions, mid-state transitions, and reload recovery.
3. **Blast Radius:** Trace changed symbols, `registry.yaml` consumers, payloads, props, and scene/DOM hierarchy for silent breakage.
4. **Test Integrity:** Flag deleted/skipped tests, `.only`, loosened assertions, tautological mocks, or test-only production branches (`blocking` unless approved).
5. **Deflection Check:** Reason concretely whether each primary test would fail if the production logic were reverted.
6. **Scope, Purity & Hygiene:** Catch out-of-scope files, lockfile drift, `.env`/cache leaks, `lexical_guard:` violations, or uncleaned source files (never run `clean-evidence` autonomously).
7. **Rule & Evidence Honesty:** Verify typecheck, tests (`log-digest.mjs`), `check-sync.mjs`, and `inspect-staging.mjs`. Never accept visual/feel claims without real execution.
8. **Evidence Freshness:** Every verification result must match the exact current `HEAD` commit.

## Output Format & Autonomous MR Gate

```markdown
Verdict: clean | changes-required | NOT_ASSESSED (Round <N>/4)

| id | severity | finding | evidence (file:line / command digest) | bounded correction |
|---|---|---|---|---|
```

- **Severity:** `blocking`, `major`, `minor`, or `nit` (`clean` requires zero `blocking`/`major` and zero unaccepted `minor` defects). Post to the MR via `gh-studio.mjs comment`.
- **`Verdict: clean`:** `producer` auto-merges (`gh-studio.mjs mr-merge --delete-branch`) and confirms Issues are **closed**.
- **`Verdict: changes-required` (`1..3`):** Dispatch bounded fixes, push, and spawn a **brand-new session** next round. After **`3–4` fails**, halt, do NOT merge, report to Director, revise `overview-*.md`, and restart cleanly.

## Gotchas

- **Reusing the same reviewer chat across rounds.** Biases Round 2 toward confirming old notes and missing regressions. Always spawn a fresh session.
- **Editing files during review.** Reviewers never touch repo files (`denyAll: true` in `write-guard.mjs`).
