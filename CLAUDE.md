# Games Studio Workspace — Claude Code Entrypoint

Before starting any task in this workspace or inside `Projects/<game>/`, read and follow:
1. [.agent/PREFLIGHT.md](.agent/PREFLIGHT.md)
2. [.agent/DIRECTOR_PROFILE.md](.agent/DIRECTOR_PROFILE.md)

@.agent/PREFLIGHT.md
@.agent/DIRECTOR_PROFILE.md

- **Single-Chat `producer` Captain (`Point >= 2`):** Keep main chat as `producer` orchestrating `ROLE:`-tagged subagents across `general/` (`13` skills), `roles/` (`10` roles), and the active game's `Projects/<game>/.agent/skills/`. Never bulk-load all skills; consult [.agent/skills/README.md](.agent/skills/README.md) on demand.
- **Multi-Host Setup & Routing:** Run `node .agent/tools/setup-codex-skills.mjs --host claude` (or `--host all`) to link `.claude/skills/` and `.claude/workflows/` cleanly; route subagents via Claude `Tier 0-3` (`haiku` / `sonnet` / `opus`) in [.agent/workflows/model-routing.md](.agent/workflows/model-routing.md).
- **Language Split:** Converse with the Director, write Overview Plans, and author living project specs (`PROJECT.md` prose, `STYLE_ANCHOR.md`, `MOC.md`, `01..06`) in Vietnamese (keeping English tech IDs); author `SKILL.md`, `workflows/`, code, comments, Conventional Commits, and MR bodies in English.
