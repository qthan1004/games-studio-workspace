# Games Studio Workspace — Gemini & Antigravity Entrypoint

@.agent/PREFLIGHT.md
@.agent/DIRECTOR_PROFILE.md

Before starting any task in this workspace or inside `Projects/<game>/`, follow [.agent/PREFLIGHT.md](.agent/PREFLIGHT.md) and [.agent/DIRECTOR_PROFILE.md](.agent/DIRECTOR_PROFILE.md).

- **Single-Chat `producer` Captain (`Point >= 2`):** Keep main chat as `producer` orchestrating `ROLE:`-tagged subagents; route Gemini tiers (`flash_lite` / `flash` / `pro`) per [.agent/workflows/model-routing.md](.agent/workflows/model-routing.md).
- **3-Tier Skill Discovery:** Two workspace clusters registered via [.agent/skills.json](.agent/skills.json) — `general/` (`15` cross-role invariants) and `roles/` (`10` studio department specialists) — plus per-project engine/genre skills under `Projects/<game>/.agent/skills/`. Read cluster `README.md` roadmaps on demand and load only the skills genuinely needed for the active task.
