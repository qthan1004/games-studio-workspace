---
name: clean-evidence
version: "1.0.0"
released: "2026-12-21"
description: >
  Safely prunes accumulated run artifacts in .agent-runs/ (handoffs, producer-gate receipts,
  decisions.tsv, patches, logs) via dry-run preview then explicit apply. Use ONLY when the
  Director explicitly asks to clean evidence or run junk. Not for routine autonomous runs,
  source code, or Git-tracked files.
---

# Clean Accumulated Studio Evidence (Manual-Only)

Prune stale `.agent-runs/` telemetry and scratch artifacts without ever touching Git-tracked files or living product specs.

## Strict Activation Boundary

- **Manual-Only Trigger:** Invoke this skill **ONLY** when the Studio Director explicitly requests cleaning `.agent-runs/` evidence, handoffs, receipts, or temporary patches/logs.
- **Never Autonomous:** `producer`, department subagents, and hooks must **never** run `clean-evidence.mjs` on their own after a task or merge.

## 2-Step Safe Cleanup Procedure

1. **Always Preview First (`--dry-run`):**
   ```bash
   node .agent/tools/clean-evidence.mjs --dry-run --json
   ```
   Review the exact candidate list (`handoffs/`, `producer-gate/`, `decisions.tsv`, `*.patch`, `*.log`) and confirm zero tracked product files appear.
2. **Apply Only After Confirming Preview (`--apply`):**
   ```bash
   node .agent/tools/clean-evidence.mjs --apply --json
   ```
   Pass `--older-than-days <N>` when the Director wants to retain recent receipts/handoffs.

## Gotchas

- **Running `--apply` without `--dry-run` first.** Always inspect the dry-run JSON summary so active-session receipts needed by `.agent/hooks/sync-guard.mjs` are not wiped mid-task.
- **Assuming `clean-evidence` cleans `departments/` or `data/`.** This tool strictly targets untracked `.agent-runs/` evidence; product cleanup belongs to `git` / `engineer`.
