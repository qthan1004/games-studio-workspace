---
name: sync
version: "2.1.0"
released: "2026-12-31"
description: >
  Enforces mandatory bi-directional synchronization across PROJECT.md, STYLE_ANCHOR.md
  (including Golden Samples and lexical_guard), department GDDs, registry.yaml (including
  budgets), data tables, game code, MOC.md, and GitHub Issues/Projects. Use whenever adding
  or changing gameplay rules, stats, flags, timing, schemas, or statuses. Not for Git
  commit formatting (use git).
---

# Full-Chain Synchronization

One desynchronized stat, flag, budget, or frame timing breaks player experience across multiple departments. Full-chain sync is a **mandatory constitutional invariant** verified by `check-sync.mjs` and `producer-reducer.mjs` before any task closes.

## When to Use

- Adding or editing entities, stats, formulas, `budgets:`, `lexical_guard:`, story flags, asset/audio cues, or schemas.
- Tuning numbers directly in `data/` or code during playtesting (**Reverse Sync**).
- Closing a task or updating milestone progress across `MOC.md` and GitHub Projects.
- **Not for:** staging files or formatting commits (`git`).

## 5 Synchronization Axes

1. **Vision, Style & Lexical Guard (`PROJECT.md` + `STYLE_ANCHOR.md`):** Verify new content matches core pillars, rigor level, Golden Samples, and `STYLE_ANCHOR.md` `lexical_guard:` rules.
2. **Canonical Registry & Budgets (`departments/registry.yaml`):** Every entity, stat, formula, story flag, or timing cue referenced by **2+ departments** must have one entry in `registry.yaml` (`id`, `owner`, `value_or_schema`, `data_path`, `consumers`). Declare solo-dev resource/asset ceilings in `budgets:`.
3. **Bi-Directional Ripple (`Design <-> Data <-> Code <-> Art/Audio`):**
   - **Top-Down (Spec changed):** Inspect all `consumers` in `registry.yaml` (`data/`, code, VFX/SFX timing, UI, tests). Update in-scope files; flag out-of-scope consumers `sync-required` in `MOC.md` and GitHub.
   - **Bottom-Up (Code/Data tuned in playtest):** Reverse-sync `registry.yaml` and the owning GDD/Balance spec in the same session.
4. **Save & Schema Continuity:** Schema/state changes align loader code, UI bindings, save-version migration, and tests together.
5. **Operational State & 2-Ring Receipts:** Keep statuses consistent between `MOC.md` and GitHub Issues/Projects, and ensure `producer-reducer.mjs` (`context` SHA1 fingerprint) matches current `HEAD` before stopping (`sync-guard.mjs`).

## Verification

```bash
node <workspace>/.agent/tools/check-sync.mjs --project <project-root> --json
node <workspace>/.agent/tools/producer-reducer.mjs --project <project-root> --json
```

Fix every broken link, unregistered cross-department conflict, `budgets:` violation (or document `budget_override_reason`), or `lexical_guard:` hit before reporting completion. Edits to `data/**/*.json` or manifests must pass `check-sync.mjs` schema + line-delta checks; large rewrites need an explicit rationale or Director sign-off.

## Gotchas

- **"Quick playtest tweak" left undocumented.** Always reverse-sync `data/` or code tuning into `registry.yaml` and the owning GDD.
- **Stale `producer-reducer.mjs` receipt after late edits.** Re-run `producer-reducer.mjs` after any final edit to `departments/`, `registry.yaml`, or `data/` so `sync-guard.mjs` sees a fresh SHA1 match.
