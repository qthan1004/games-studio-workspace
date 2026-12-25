# Studio Skills — Master Roadmap

**Version:** `2.1.0` | **Released:** `2026-12-25`

Fast-scan navigation map for all studio skills across Claude Code, Gemini/Antigravity, and GPT/Codex. Load only the skills needed for the active task.

## 3-Cluster Composition Formula

```text
Active Task Skills = [General Rules Touched] + [Active Studio Role(s)] + [Project Engine/Genre Specialists]
```

| Cluster | Path | Purpose | Roadmap |
|---|---|---|---|
| **1. General (`15`)** | `general/*` | Universal rules enforced across **every** role whenever touching that activity | [general/README.md](general/README.md) |
| **2. Roles (`10`)** | `roles/*` | Department playbooks (`01..06`, Code, QA, Research, Producer) | [roles/README.md](roles/README.md) |
| **3. Specialist** | `Projects/<game>/.agent/skills/*` | Per-game Engine & Genre skills isolated inside each game repo | `Projects/<game>/.agent/skills/README.md` |

## End-to-End Game Production Flow

```mermaid
flowchart LR
    P0["0. Reference-by-Default & Taste (producer, taste, clarify)"] --> P1["1. Research & Concept (research, narrative, designer)"]
    P1 --> P2["2. Math, World & Art Lock (balance, level, art-audio, architect, sync)"]
    P2 --> P3["3. Build & 2-Ring Gates (dept-gate.mjs <= 3x -> producer-reducer.mjs)"]
    P3 --> P4["4. Critique, Playtest & Ship (qa, polish-scorecard, git, mr, adversarial-review)"]
```

## Quick Lookup: Which Skill Owns What?

- **Behavioral boundaries, 2-Ring gates & evidence honesty** -> [`general/guardrails`](general/guardrails/SKILL.md)
- **Anti-sycophancy `Reference-by-Default` & multi-reference critique** -> [`general/critical-design-research`](general/critical-design-research/SKILL.md)
- **Full-chain sync (`PROJECT.md`, `STYLE_ANCHOR.md`, `registry.yaml`, `MOC.md`)** -> [`general/sync`](general/sync/SKILL.md) (`node .agent/tools/check-sync.mjs`)
- **Director preferences (`DIRECTOR_PROFILE.md`) & game soul (`STYLE_ANCHOR.md`)** -> [`general/taste`](general/taste/SKILL.md)
- **Resolving open gameplay/scope/architecture decisions** -> [`general/clarify`](general/clarify/SKILL.md)
- **Single-branch Git, staging safety, Conventional Commits & SemVer** -> [`general/git`](general/git/SKILL.md)
- **Layer 0 visual design tokens (`data/design-tokens.json`, `CIELAB/WCAG`, `RGBA` mask)** -> [`general/design-system`](general/design-system/SKILL.md)
- **Bottom-Up modular assets (`Tokens -> Icon -> Parts -> Modules -> Asset`)** -> [`general/modular-asset-gen`](general/modular-asset-gen/SKILL.md) ([`workflows/modular-asset-assembly.md`](../workflows/modular-asset-assembly.md))
- **Multi-angle character sheets (`1 -> 10..20` angles) & web rig retargeting** -> [`general/character-gen`](general/character-gen/SKILL.md)
- **Merge Request / Pull Request template (`Name`, `Agent`, `Description`)** -> [`general/mr`](general/mr/SKILL.md)
- **Fresh-session independent MR review, auto-merge & `3–4x` circuit-breaker** -> [`general/adversarial-review`](general/adversarial-review/SKILL.md)
- **1-line code comments, `lexical_guard:`, `data/` tables & skill purity** -> [`general/hygiene`](general/hygiene/SKILL.md)
- **MCP tools & deterministic JSON CLI bridges** -> [`general/cli-bridge`](general/cli-bridge/SKILL.md)
- **Local-Scout-First surgical retrieval (`Tier 0`)** -> [`general/context-scout`](general/context-scout/SKILL.md)
- **Manual-only `.agent-runs/` evidence cleanup (Director-triggered only)** -> [`general/clean-evidence`](general/clean-evidence/SKILL.md)
- **Single-chat `Producer-Reducer` Showrunner & `Tier 0–3` dispatch** -> [`roles/producer`](roles/producer/SKILL.md)
- **Department craft (`research`, `narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`, `engineer`, `qa`)** -> [`roles/README.md`](roles/README.md)
