# Games Studio Workspace — Gemini & Antigravity Entrypoint

@[PREFLIGHT](.agent/PREFLIGHT.md)
@[DIRECTOR_PROFILE](.agent/DIRECTOR_PROFILE.md)

Before starting any task in this workspace or inside `Projects/<game>/`, follow [.agent/PREFLIGHT.md](.agent/PREFLIGHT.md) and [.agent/DIRECTOR_PROFILE.md](.agent/DIRECTOR_PROFILE.md).

- **Turn-Start Skill Mapping:** Consult the injected Skill Map (`hooks/skill-map-reminder.mjs`) or cluster `README.md` roadmaps at turn start, selectively read only `1–4` matched skills/workflows (zero bulk-loading), and open your reply with `Matched Skills & Workflows: [...]`.
- **Single-Chat `producer` Captain & Explicit `Point 1–5` Routing (`Point >= 2`):** Keep main chat as `producer` dispatching `ROLE:`-tagged subagents with explicit `Model` floors per [.agent/workflows/model-routing.md](.agent/workflows/model-routing.md) (never omit `Model` or pass `"inherit"`; enforce the **`Point >= 4` mandatory floor** for all Artist/2D-3D/Character/Visual-QA work via `hooks/subagent-dispatch-guard.mjs`).
- **3-Tier Skill Discovery & Step-Gates (`Author != Judge`, `>= 95%` Dual-Track):** Two workspace clusters registered via [.agent/skills.json](.agent/skills.json) — `general/` (`15` cross-role invariants) and `roles/` (`11` studio department specialists, including independent `art-qa`) — plus per-project skills under `Projects/<game>/.agent/skills/`. Lock asset step-gates (`G0–G4`) via `node .agent/tools/step-gate.mjs` + `art-qa-measure.mjs` with fresh `Point >= 4` `art-qa` grading (`W6a`/`W6b`) into `qc_evidence/*.qa.json` + `5–12`-line Vietnamese `qc_evidence/*.md`, retaining `proof/` (`Human Audit Pack`) after `G4` `prune-qc --approved` while keeping tactical solutions free.
