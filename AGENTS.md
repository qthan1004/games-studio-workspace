# Games Studio Workspace — Agent Rules

Before starting any task in this workspace or inside `Projects/<game>/`, read and follow:
1. [.agent/PREFLIGHT.md](.agent/PREFLIGHT.md) — Core guardrails, Turn-Start Skill Mapping, Dynamic Specialist Review Council (`plan-council.mjs`), Task-Workflow-Research, 2-Ring Verification (`dept-gate.mjs` + `producer-reducer.mjs`), `step-gate.mjs` (`G0–G4`), and explicit `Point 1–5` routing.
2. [.agent/DIRECTOR_PROFILE.md](.agent/DIRECTOR_PROFILE.md) — Always-on summary of the Studio Director's taste, autonomy boundaries, and anti-patterns.

@.agent/PREFLIGHT.md
@.agent/DIRECTOR_PROFILE.md

## Architecture Summary

- **Turn-Start Skill Mapping:** Consult the injected Skill Map (`hooks/skill-map-reminder.mjs`) or cluster roadmaps at turn start, read only `1–4` matched skills/workflows (zero bulk-loading), and begin your reply with `Matched Skills & Workflows: [...]`.
- **Single Human-Facing Producer Session & Explicit `Point 1–5` Model Routing (`Point >= 2`):** Main chat acts strictly as `producer` (`Captain` / Showrunner), dispatching `ROLE:` packets with explicit `Model` floors per [.agent/workflows/model-routing.md](.agent/workflows/model-routing.md) (never omit `Model` or pass `"inherit"`; enforce the **`Point >= 4` mandatory floor** for all Artist/2D-3D/Character/Visual-QA work via `hooks/subagent-dispatch-guard.mjs`).
- **Dynamic Specialist Review Council & Task-Workflow-Research (`Point >= 3` / Multi-Part):** Gate every part boundary (`Before Part 1` and `Part N -> Part N+1`) with read-only `DISPATCH_STAGE: PLAN` -> `1–3` parallel read-only `COUNCIL_REVIEW` seats -> `node .agent/tools/plan-council.mjs approve` (`--prev-part-sha256` across parts) -> `DISPATCH_STAGE: EXECUTE` (`GUIDE_REF:`, `PLAN_RECEIPT:`, `PIECE:`) per [.agent/workflows/task-workflow-research.md](.agent/workflows/task-workflow-research.md). Missing guides/`NEEDS_RESEARCH` or 2nd same-gate failures (`BLOCKED_NEEDS_RESEARCH`) require `research` + 8-part `references/<topic>.md` update + `step-gate.mjs unlock-research` before attempt 3.
- **Studio Skills & Workflows (`.agent/skills/` + `16` workflows in `.agent/workflows/`):**
  - `general/` (`15` skills) — Universal rules every role must obey when performing the corresponding action (`guardrails`, `critical-design-research`, `sync`, `taste`, `clarify`, `design-system`, `modular-asset-gen`, `character-gen`, `git`, `mr`, `adversarial-review`, `hygiene`, `cli-bridge`, `context-scout`, `clean-evidence`). Start at [.agent/skills/general/README.md](.agent/skills/general/README.md).
  - `roles/` (`11` roles) — Department specialist playbooks (`producer`, `research`, `narrative`, `designer`, `balance`, `level`, `art-audio`, `art-qa`, `architect`, `engineer`, `qa`). Start at [.agent/skills/roles/README.md](.agent/skills/roles/README.md).
- **Per-Game & Lab Specialist Tiers (`Projects/<game>/.agent/skills/` & `Artist-lab/skills-lab/`):** Each game is a standalone Git repository with its own `PROJECT.md`, `STYLE_ANCHOR.md`, `departments/MOC.md`, and `.agent/skills/` (`SKILL.md <= 150` lines indexing 8-part `references/<topic>.md`, resolving `Project -> Lab -> Studio`).
- **Lock Step-Gates (`Author != Judge`, Dual-Track `>= 95%`), Free Tactical Solutions:** Build complete unoccluded parts (`occluded_in_assembly`/`source_crop_box` guards) and lock asset gates (`G0–G4`) via `node .agent/tools/step-gate.mjs` + `art-qa-measure.mjs` with fresh `Point >= 4` `art-qa` grading (`W6a`/`W6b`) into `qc_evidence/*.qa.json` + `5–12`-line Vietnamese `qc_evidence/*.md`, keeping `proof/` + `proof/method_ledger.json` as persistent `Human Audit Pack` after `G4` `prune-qc --approved` while leaving modeling/rendering methods free.
- **Multi-Host Skill Setup:** Run `node .agent/tools/setup-codex-skills.mjs --host all` (supports `--host all|codex|claude`) so Codex and Claude Code discover canonical `.agent/skills/` and `.agent/workflows/`.
- **Unified Tooling Language:** All workspace and project tools/hooks under `.agent/tools/` and `.agent/hooks/` are written exclusively in zero-dependency **Node.js ESM (`.mjs`)**.
