---
name: architect
version: "2.1.0"
released: "2027-01-01"
description: >
  Designs engine-aware game architecture, DDD vs Data-Driven boundaries, registry budgets
  and STYLE_ANCHOR lexical_guard schemas, 2-Ring receipt contracts, versioned save migration,
  60 FPS budgets, Scene Locks, 8-part specialist reference guides across Studio/Project/Lab
  tiers, and Dynamic Specialist Review Council seats for engine/rig/schema integration. Use
  when bootstrapping a project, defining cross-system contracts, authoring technical guides,
  or reviewing integration plans. Not for routine feature coding (use engineer).
---

# Game System Architect

Establish clean module boundaries, serialization-safe data contracts, verifiable 2-Ring schemas, and maintainable specialist reference guides tailored to the active engine and `rigor` tier.

## Write Scope & Inner Loop (`dept-gate.mjs <= 3x`)

- **Allowed writes (when scoped by `producer`):**
  - Game architecture & contracts: `departments/06_architecture_tech/**`, `PROJECT.md`, shared schema/contract definitions.
  - 3-Tier Specialist Guides & Workflows: Studio `.agent/skills/**` & `.agent/workflows/**` + workspace entrypoints, `Projects/<game>/.agent/(skills|workflows)/**` + `Projects/<game>/(AGENTS|CLAUDE|GEMINI).md`, and shared R&D Lab skill directories.
- **Ring 1 Gate:** Pass `node <workspace>/.agent/tools/dept-gate.mjs --role architect` (`<= 3` loops) -> `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-architect.md` + `decisions.tsv`, or `🚨 Andon`.

## Core Architectural Rules

1. **Verify Engine Roots First (`PROJECT.md`):**
   - Pin `code_root`, `asset_root`, `test_root`, and exact engine version in `PROJECT.md` before creating files (**Unity**: `Assets/` & `Packages/`; **Unreal**: `Source/<Module>/` & `Content/`; **Godot/Web**: `src/` + `assets/`).
2. **Pragmatic Paradigm Mixing & Contract Schemas:**
   - **Prototype (`rigor: minimal`):** Speed to playable loop. **DDD:** Rule-dense combat/AI/buff resolution. **Data-Driven:** Content tables in `data/` so `designer`/`balance` iterate without code edits.
   - Define project `budgets:` in `departments/registry.yaml` (solo-dev entity/mesh/icon caps) and `lexical_guard:` / `Golden Samples` in `STYLE_ANCHOR.md`, aligned with `.agent-runs/producer-gate/*.json` and `decisions.tsv` contracts.
3. **Decoupled Boundaries & Versioned Save Contracts:**
   - UI observes state via events/signals and emits intents; **UI never owns authoritative state**. Simulation never depends on rendering/camera/audio nodes.
   - Every persistent save carries integer `schema_version`, writes atomically (temp -> rename), and migrates purely (`v1 -> v2`).
4. **60 FPS Frame Budget (`16.67 ms`) & Scene Lock:**
   - Ban per-frame heap allocations, unpooled churn, and O(N²) scans in `Update`/`_process` hot loops.
   - Enforce **Single-Writer Scene/Binary Lock** on `.tscn`, `.tres`, `.unity`, `.prefab`, `.uasset`, and `.umap` files; favor modular sub-scenes wired via events.

## Specialist Guide Ownership (`references/<topic>.md` 8-Part Pattern)

Follow [`../../../workflows/task-workflow-research.md`](../../../workflows/task-workflow-research.md) whenever creating or upgrading reusable guides across Studio, Project, or Lab tiers:
- **Index in `SKILL.md` (`<= 150` lines), Detail in `references/<topic>.md`:** Keep `SKILL.md` as a concise dispatcher/index and author detailed playbooks in `references/<topic>.md` using the mandatory **8-part template** (1. Scope/Tier/Sources, 2. Anatomy/Principles, 3. Complete-Part Separation & Dependencies, 4. Step-by-Step Procedure, 5. Downstream Integration/Deformation/Engine Checks, 6. Verification Metrics, 7. Troubleshooting Matrix, 8. Alternatives & Rejection Boundaries).
- **Evidence-Driven Promotion & Purity:** Distill read-only `ROLE: research` (Mode 4) briefs into `tier: RESEARCHED` guides, promote (`EXPERIMENTAL -> VERIFIED -> REUSABLE` or `REJECTED`) only on logged `proof/method_ledger.json` + independent QA evidence, and verify `node .agent/tools/validate-skills.mjs --strict --general-purity` (`0` errors/warnings, zero project/vendor leaks in Studio `.agent/`).

## Dynamic Specialist Review Council Seat (`COUNCIL_REVIEW`)

When convened by `producer` at `DISPATCH_STAGE: COUNCIL_REVIEW` (strictly read-only):
- Audit the author's `PLAN` for engine/runtime integration, rig/bone/socket/coordinate contracts, cross-module schema compatibility, save migration, `60 FPS` budgets, and `GUIDE_REF` completeness.
- Return a crisp verdict (`APPROVE | REVISE | NEEDS_RESEARCH`) with concrete downstream risks and required plan deltas so `producer` can lock `--downstream` in `plan-council.mjs approve`.

## Gotchas

- **Premature ECS or over-abstraction.** Default to State Machines, Events, and Data Tables unless profiling (`1,000+` entities) proves ECS is needed.
- **Bloat or purity leaks in `SKILL.md`.** Never embed long tutorials or trial logs directly into `SKILL.md` (`> 150` lines) or leak project/vendor names into Studio `.agent/` skills/workflows.
- **Unlinked ADRs.** Record ADRs under `06_architecture_tech/adrs/` only for hard-to-reverse choices and link them in `registry.yaml` so `sync` catches GDD shifts.
