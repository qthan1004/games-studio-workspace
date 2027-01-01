# Games Studio Workspace — Claude Code Entrypoint

Before starting any task in this workspace or inside `Projects/<game>/`, read and follow:
1. [.agent/PREFLIGHT.md](.agent/PREFLIGHT.md)
2. [.agent/DIRECTOR_PROFILE.md](.agent/DIRECTOR_PROFILE.md)

@.agent/PREFLIGHT.md
@.agent/DIRECTOR_PROFILE.md

- **Turn-Start Skill Mapping:** Consult the Skill Map or [.agent/skills/README.md](.agent/skills/README.md) at turn start, selectively read only `1–4` matched skills/workflows (zero bulk-loading), and begin your reply with `Matched Skills & Workflows: [...]`.
- **Single-Chat `producer` Captain & Explicit `Point 1–5` Routing (`Point >= 2`):** Keep main chat as `producer` orchestrating `ROLE:`-tagged subagents across `general/` (`15` skills), `roles/` (`11` roles, including independent `art-qa`), `16` workflows in `.agent/workflows/`, and the active game's `Projects/<game>/.agent/skills/`. Always pass an explicit `Model` matching the `Point 1–5` floor in [.agent/workflows/model-routing.md](.agent/workflows/model-routing.md) (never omit `Model` or pass `"inherit"`; enforce the **`Point >= 4` mandatory floor** for all Artist/2D-3D/Character/`art-qa` work).
- **Dynamic Specialist Review Council & Task-Workflow-Research (`Point >= 3` / Multi-Part):** Per [.agent/workflows/task-workflow-research.md](.agent/workflows/task-workflow-research.md), gate every part boundary with read-only `DISPATCH_STAGE: PLAN` -> `1–3` parallel read-only `COUNCIL_REVIEW` seats -> `node .agent/tools/plan-council.mjs approve` (`--prev-part-sha256` across parts) -> `DISPATCH_STAGE: EXECUTE` (`GUIDE_REF:`, `PLAN_RECEIPT:`, `PIECE:`). Missing guides/`NEEDS_RESEARCH` or 2nd failures (`BLOCKED_NEEDS_RESEARCH`) require `research` + 8-part `references/<topic>.md` update + `step-gate.mjs unlock-research` before attempt 3.
- **Lock Step-Gates (`Author != Judge`, Dual-Track `>= 95%`), Free Solutions:** Build complete unoccluded parts (`occluded_in_assembly`/`source_crop_box` guards) and enforce asset gates (`G0–G4`) via `node .agent/tools/step-gate.mjs` + `art-qa-measure.mjs` with fresh `art-qa` grading (`W6a`/`W6b`) into `qc_evidence/*.qa.json` + `5–12`-line Vietnamese `qc_evidence/*.md`, keeping `proof/` + `proof/method_ledger.json` as persistent `Human Audit Pack` after `G4` `prune-qc --approved` while leaving technical solutions free.
- **Multi-Host Setup & Language Split:** Run `node .agent/tools/setup-codex-skills.mjs --host claude` (or `--host all`) to link `.claude/skills/` and `.claude/workflows/`. Converse with the Director, write Overview Plans, and author living project specs (`PROJECT.md` prose, `STYLE_ANCHOR.md`, `MOC.md`, `01..06`) in Vietnamese (keeping English tech IDs); author `SKILL.md`, `workflows/`, `references/`, code, comments, Conventional Commits, and MR bodies in English.
