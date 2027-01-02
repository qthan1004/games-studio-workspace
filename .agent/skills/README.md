# Studio Skills — Master Roadmap

**Version:** `2.4.0` | **Released:** `2027-01-01`

Fast-scan navigation map for all studio skills and tactical workflows (`17` workflows) across Claude Code, Gemini/Antigravity, and GPT/Codex. Read only the `1–4` skills/workflows matched to the active task and open your reply with `Matched Skills & Workflows: [...]`.

## 3-Cluster Composition Formula

```text
Active Task Skills = [General Rules Touched] + [Active Studio Role(s)] + [Project Engine/Genre Specialists]
```

| Cluster | Path | Purpose | Roadmap |
|---|---|---|---|
| **1. General (`16`)** | `general/*` | Universal rules enforced across **every** role whenever touching that activity | [general/README.md](general/README.md) |
| **2. Roles (`11`)** | `roles/*` | Department playbooks (`01..06`, Code, Artist QA, Code/GDD QA, Research, Producer) | [roles/README.md](roles/README.md) |
| **3. Specialist** | `Projects/<game>/.agent/skills/*` | Per-game Engine & Genre skills isolated inside each game repo | `Projects/<game>/.agent/skills/README.md` |

## End-to-End Game Production Flow

```mermaid
flowchart LR
    P0["0. Reference-by-Default & Taste (producer, taste, clarify)"] --> P1["1. Research & Concept (research, narrative, designer)"]
    P1 --> P2["2. Math, World & Art Lock (balance, level, art-audio, architect, sync)"]
    P2 --> P3["3. Council & Gates (PLAN -> COUNCIL_REVIEW -> plan-council.mjs -> EXECUTE -> step-gate.mjs G0-G4 -> dept-gate.mjs)"]
    P3 --> P4["4. Critique, Playtest & Ship (qa, art-qa H1/H2 Audit Pack, polish-scorecard, git, mr, adversarial-review)"]
```

## Quick Lookup: Which Skill Owns What?

- **Behavioral boundaries, 2-Ring gates & evidence honesty** -> [`general/guardrails`](general/guardrails/SKILL.md)
- **Anti-sycophancy `Reference-by-Default` & multi-reference critique** -> [`general/critical-design-research`](general/critical-design-research/SKILL.md)
- **Full-chain sync (`PROJECT.md`, `STYLE_ANCHOR.md`, `registry.yaml`, `MOC.md`)** -> [`general/sync`](general/sync/SKILL.md) (`node .agent/tools/check-sync.mjs`)
- **Director preferences (`DIRECTOR_PROFILE.md`) & game soul (`STYLE_ANCHOR.md`)** -> [`general/taste`](general/taste/SKILL.md)
- **Resolving open gameplay/scope/architecture decisions** -> [`general/clarify`](general/clarify/SKILL.md)
- **Single-branch Git, staging safety, Conventional Commits & SemVer** -> [`general/git`](general/git/SKILL.md)
- **Layer 0 visual design tokens (`data/design-tokens.json`, `CIELAB/WCAG`, `RGBA` mask)** -> [`general/design-system`](general/design-system/SKILL.md)
- **Bottom-Up modular assets (`G0–G4` + `step-gate.mjs`)** -> [`general/modular-asset-gen`](general/modular-asset-gen/SKILL.md) ([W1: `art-material-intake-and-split.md`](../workflows/art-material-intake-and-split.md), [W2: `modular-asset-assembly.md`](../workflows/modular-asset-assembly.md))
- **Multi-angle characters, Reference-Fit, quadrupeds & stylized hair/NPR (`G0–G4`)** -> [`general/character-gen`](general/character-gen/SKILL.md) ([W1: `art-material-intake-and-split.md`](../workflows/art-material-intake-and-split.md), [W3: `multi-view-character.md`](../workflows/multi-view-character.md), [W4: `stylized-hair-and-npr-shading.md`](../workflows/stylized-hair-and-npr-shading.md))
- **Merge Request / Pull Request template (`Name`, `Agent`, `Description`)** -> [`general/mr`](general/mr/SKILL.md)
- **Fresh-session independent MR review, auto-merge & `3–4x` circuit-breaker** -> [`general/adversarial-review`](general/adversarial-review/SKILL.md)
- **1-line code comments, `lexical_guard:`, `data/` tables & skill purity** -> [`general/hygiene`](general/hygiene/SKILL.md)
- **MCP tools & deterministic JSON CLI bridges** -> [`general/cli-bridge`](general/cli-bridge/SKILL.md)
- **Opt-in multimodal video understanding (`Sparse -> Dense` + audio honesty) & motion/turntable/clip QA** -> [`general/video-understanding`](general/video-understanding/SKILL.md) (`node .agent/tools/video-understand.mjs`, [`workflows/video-research-and-motion-qa.md`](../workflows/video-research-and-motion-qa.md))
- **Local-Scout-First surgical retrieval (`Tier 0`)** -> [`general/context-scout`](general/context-scout/SKILL.md)
- **Manual-only `.agent-runs/` evidence cleanup (Director-triggered only)** -> [`general/clean-evidence`](general/clean-evidence/SKILL.md)
- **Single-chat `Producer-Reducer` Showrunner, Dynamic Review Council & `Point 1–5` dispatch** -> [`roles/producer`](roles/producer/SKILL.md) ([`workflows/model-routing.md`](../workflows/model-routing.md), [`workflows/parallel-dispatch.md`](../workflows/parallel-dispatch.md), [`workflows/task-workflow-research.md`](../workflows/task-workflow-research.md))
- **Independent Artist QA (`Author != Judge`, `Track A H1` & `Track B H2` `>= 95%`)** -> [`roles/art-qa`](roles/art-qa/SKILL.md) ([W6a: `art-qa-visual-match.md`](../workflows/art-qa-visual-match.md), [W6b: `art-qa-3d-specialist.md`](../workflows/art-qa-3d-specialist.md))
- **Department craft (`research`, `narrative`, `designer`, `balance`, `level`, `art-audio`, `art-qa`, `architect`, `engineer`, `qa`)** -> [`roles/README.md`](roles/README.md)
