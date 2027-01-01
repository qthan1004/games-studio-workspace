# Games Studio Workspace — Agent Rules

Before starting any task in this workspace or inside `Projects/<game>/`, read and follow:
1. [.agent/PREFLIGHT.md](.agent/PREFLIGHT.md) — Core guardrails, Turn-Start Skill Mapping, 2-Ring Verification (`dept-gate.mjs` + `producer-reducer.mjs`), `step-gate.mjs` (`G0–G4`), and explicit `Point 1–5` routing.
2. [.agent/DIRECTOR_PROFILE.md](.agent/DIRECTOR_PROFILE.md) — Always-on summary of the Studio Director's taste, autonomy boundaries, and anti-patterns.

@.agent/PREFLIGHT.md
@.agent/DIRECTOR_PROFILE.md

## Architecture Summary

- **Turn-Start Skill Mapping:** Consult the injected Skill Map (`hooks/skill-map-reminder.mjs`) or cluster roadmaps at turn start, read only `1–4` matched skills/workflows (zero bulk-loading), and begin your reply with `Matched Skills & Workflows: [...]`.
- **Single Human-Facing Producer Session & Explicit `Point 1–5` Model Routing (`Point >= 2`):** Main chat acts strictly as `producer` (`Captain` / Showrunner), dispatching `ROLE:` packets with explicit `Model` floors per [.agent/workflows/model-routing.md](.agent/workflows/model-routing.md) (never omit `Model` or pass `"inherit"`; enforce the **`Point >= 4` mandatory floor** for all Artist/2D-3D/Character/Visual-QA work via `hooks/subagent-dispatch-guard.mjs`).
- **Two Studio Skill Clusters (`.agent/skills/`):**
  - `general/` (`15` skills) — Universal rules every role must obey when performing the corresponding action (`guardrails`, `critical-design-research`, `sync`, `taste`, `clarify`, `design-system`, `modular-asset-gen`, `character-gen`, `git`, `mr`, `adversarial-review`, `hygiene`, `cli-bridge`, `context-scout`, `clean-evidence`). Start at [.agent/skills/general/README.md](.agent/skills/general/README.md).
  - `roles/` (`10` roles) — Department specialist playbooks (`producer`, `research`, `narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`, `engineer`, `qa`). Start at [.agent/skills/roles/README.md](.agent/skills/roles/README.md).
- **Per-Game Specialist Tier (`Projects/<game>/.agent/skills/`):** Each game is a standalone Git repository with its own `PROJECT.md`, `STYLE_ANCHOR.md`, `departments/MOC.md`, and `.agent/skills/` for engine- and genre-specific capabilities.
- **Lock Step-Gates & Evidence, Free Tactical Solutions:** Lock asset gates (`G0–G4`) and paired `5–10`-line Vietnamese `qc_evidence/` via `node .agent/tools/step-gate.mjs` (`prune-qc --approved` on Director approval) while keeping modeling/rendering methods free.
- **Multi-Host Skill Setup:** Run `node .agent/tools/setup-codex-skills.mjs --host all` (supports `--host all|codex|claude`) so Codex and Claude Code discover canonical `.agent/skills/` and `.agent/workflows/`.
- **Unified Tooling Language:** All workspace and project tools/hooks under `.agent/tools/` and `.agent/hooks/` are written exclusively in zero-dependency **Node.js ESM (`.mjs`)**.
