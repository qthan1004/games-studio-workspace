# Games Studio Workspace

A genre-agnostic, engine-agnostic AI Game Studio workspace where specialized agents collaborate across real studio departments under strict synchronization and quality guardrails.

## Purpose & Scope

This repository contains **only the studio operating system** — skills, workflows, Node.js tools, lifecycle hooks, templates, and architecture documentation. It contains **zero game source code**.

- **Skills (`.agent/skills/`)** — Split into two clean clusters with fast-scan `README.md` roadmaps:
  - [`general/`](.agent/skills/general/README.md): Universal rules enforced across every role (`guardrails`, `sync`, `taste`, `clarify`, `character-gen`, `git`, `mr`, `adversarial-review`, `hygiene`, `cli-bridge`).
  - [`roles/`](.agent/skills/roles/README.md): Department playbooks (`producer`, `research`, `narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`, `engineer`, `qa`).
- **Workflows (`.agent/workflows/`)** — Multi-step studio procedures (`overview-plan`, `bootstrap-project`, `parallel-dispatch`, `multi-view-character`, `distill-taste`, `polish-scorecard`, `release-version`).
- **Experimental Skills Lab (`skills-lab/`)** — Isolated staging sandbox for experimental or project-specific skills (`skills-lab/<project>/`) kept outside `.agent/skills/` to prevent auto-discovery pollution during standard studio sessions.
- **Tools & Hooks (`.agent/tools/`, `.agent/hooks/`)** — 100% unified zero-dependency **Node.js ESM (`.mjs`)** CLI utilities and lifecycle guards.
- **Studio Documentation (`documents/`)**:
  - Practical Usage Guide (Vietnamese): [`documents/studio-usage-guide.md`](documents/studio-usage-guide.md)
  - Master Architecture Blueprint (Vietnamese): [`documents/game-studio-architecture-blueprint.md`](documents/game-studio-architecture-blueprint.md)

## Codex Skill Setup

Run `node .agent/tools/setup-codex-skills.mjs` after cloning this workspace. It links `.agents/skills/` to the canonical `.agent/skills/` tree for Codex discovery, preserving the `general/` and `roles/` hierarchy. A companion `.agents/workflows/` link preserves relative workflow references. Experimental `skills-lab/` skills stay opt-in.

Verify with `node .agent/tools/setup-codex-skills.mjs --check --json`. Re-running setup preserves valid links and refuses to replace unrelated entries. If Codex does not show the skills after setup, restart it. Generated links are ignored by Git and must be set up on each machine.

## Workspace Layout

```text
.
├── .agent/                  # Preflight, Director Profile, skills (general + roles), workflows, Node.js tools & hooks
├── documents/               # Studio architecture blueprints and engineering standards
├── skills-lab/              # Isolated staging sandbox for experimental / project-specific skills
├── Projects/                # Standalone per-game Git repositories tracked as Git Submodules (.gitmodules)
├── .gitmodules              # Submodule registry mapping Projects/<slug> to each game's GitHub repository
├── AGENTS.md                # Universal agent entrypoint
├── CLAUDE.md                # Claude Code entrypoint
└── GEMINI.md                # Gemini / Antigravity entrypoint
```

## How Games Live in `Projects/`

Each game lives in `Projects/<game-slug>/` as its own independent GitHub repository paired with a **GitHub Project v2** board and registered in the workspace as a **Git Submodule** (`.gitmodules` + `160000` gitlink pointer, storing zero game source code or assets inside `games-studio-workspace` itself):
- **One-Command Workspace + Sub-Repo Clone:**
  ```bash
  git clone --recurse-submodules git@github.com:qthan1004/games-studio-workspace.git
  # Or inside an existing workspace clone:
  git submodule update --init --recursive
  ```
- **Cloud-First Work Tracking:** Roadmaps, milestones, task briefs, bug reports, QA reviews, and playtest checklists live on **GitHub Projects, Issues, and PRs** (automated via GitHub Actions + `gh` CLI, requiring no custom webhook server and leaving zero task-log clutter in the local repo).
- **Lean Local Product Repo:** Each game repository stores only living product truth (`PROJECT.md`, `STYLE_ANCHOR.md`, living specs under `departments/01..06` + `MOC.md` + `registry.yaml`, `data/`, engine code/assets, and `tests/`), inheriting studio skills while adding its own engine/genre specialist skills.
