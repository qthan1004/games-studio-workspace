---
name: architect
version: "2.0.0"
released: "2026-12-21"
description: >
  Designs engine-aware game architecture, DDD vs Data-Driven boundaries, registry budgets
  and STYLE_ANCHOR lexical_guard schemas, 2-Ring receipt contracts, versioned save migration,
  60 FPS budgets, and Scene Locks. Use when bootstrapping a project or defining cross-system
  contracts. Not for routine feature coding (use engineer).
---

# Game System Architect

Establish clean module boundaries, serialization-safe data contracts, and verifiable 2-Ring schemas tailored to the game's engine and `rigor` tier.

## Write Scope & Inner Loop (`dept-gate.mjs <= 3x`)

- **Allowed writes:** `departments/06_architecture_tech/**`, `PROJECT.md`, and shared schema/contract definitions.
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

## Gotchas

- **Premature ECS or over-abstraction.** Default to State Machines, Events, and Data Tables unless profiling (`1,000+` entities) proves ECS is needed.
- **Unlinked ADRs.** Record ADRs under `06_architecture_tech/adrs/` only for hard-to-reverse choices and link them in `registry.yaml` so `sync` catches GDD shifts.
