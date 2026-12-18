---
name: model-routing
version: "1.0.0"
released: "2026-12-10"
description: Select and record a subagent model and reasoning effort for each scored Studio work slice.
---

# Point-Based Subagent Model Routing

The Director authorizes the producer to select the subagent model and reasoning effort autonomously where the host and active instructions allow overrides. These are tunable Codex defaults. Use the current host's spawn catalog for supported model IDs and reasoning efforts.

## Score each slice

Before dispatch, score each bounded work slice from 1 to 4 on C (design or technical reasoning), I (scope and cross-department contracts), F (state, frame loops, and asynchrony), and V (verification and playtest difficulty). Record brief evidence for each dimension and use `Point = max(C, I, F, V)`. The [Studio architecture blueprint §4.1](../../documents/game-studio-architecture-blueprint.md#41-bảng-tiêu-chí-đánh-point-c--i--f--v-cho-game-studio) defines the levels.

Mark unassessed dimensions `unknown`. Send a read-only `research` scout with provisional Point 2 routing, then score the implementation slice from the evidence. Resolve material unknowns before dispatching implementation.

Use Point 5 only when all three conditions hold. C is 4 and at least one other dimension is 4. After removing independent work, an indivisible conflict between invariants remains. A counterexample, reproducible failure log, or mathematical conflict demonstrates it. Dispatch an `architect` or `balance` solver first, then split the resolved implementation into Point 2–3 slices.

| Point | Codex model | Reasoning effort |
|---:|---|---|
| 1 | Current main session | Current setting. Handle directly without spawning or switching models. |
| 2 | `gpt-6.1-terra` | `medium` |
| 3 | `gpt-6.2-sol` | `high` |
| 4 | `gpt-6.2-sol` | `xhigh` |
| 5 | `gpt-6.2-astra` | `xhigh` |

Reserve Astra for Point 5 across dispatch, QA, fallback, and escalation. Use supported Sol or Terra settings below Point 5.

## Dispatch and verify

- Build a self-contained [ROLE packet](parallel-dispatch.md#2-build-role-tagged-context-packets) with the task, referenced code and docs, available evidence, permitted writes, and completion checks. Research and QA have read-only local scope.
- In Codex, set `fork_turns: "none"` with explicit `model` and `reasoning_effort` in `collaboration.spawn_agent`. Inherit full history (`fork_turns: "all"`) only when the known parent settings meet the slice's model and effort requirements. Omit both overrides and record the inherited settings.
- Route QA from the risk of the slices it covers. Within the Point's model limit, its model tier and reasoning effort must each meet or exceed the highest worker setting it covers. Preserve independent QA and the fresh independent session required for each adversarial review round.
- If a preferred setting is unavailable or rejected, report the failure and select an available tier the host declares comparable or newer, with sufficient reasoning effort. If the catalog offers no qualifying option, record the constraint and keep the required review and high-risk gates pending wherever you cannot meet them.
- If a worker reproduces a substantive unresolved complexity issue, record the evidence, reassess the score, and allow at most one model escalation for that slice before replanning or reporting the blocker. Apply the three Point 5 conditions before changing the score to 5.
- Record the requested settings, tool acceptance or rejection, any fallback, and the actual settings when the host exposes them. Tool acceptance verifies the request, while the backend model remains unverified unless the host confirms it.

Example `collaboration.spawn_agent` arguments for a Point 2 research scout

```json
{
  "task_name": "research_save_contract",
  "fork_turns": "none",
  "model": "gpt-6.1-terra",
  "reasoning_effort": "medium",
  "message": "ROLE: research\nTASK: Identify what the save preview reads and which compatibility checks it needs.\nROOTS: D:/Games studio and its Projects/example-game repo\nSKILLS TO READ: .agent/skills/roles/research/SKILL.md in the Studio workspace\nCONTEXT FILES: PROJECT.md, departments/registry.yaml, src/save/preview.ts in the game repo\nC: unknown\nI: unknown\nF: unknown\nV: unknown\nPOINT: 2 (provisional scout)\nMODEL: gpt-6.1-terra\nREASONING: medium\nRATIONALE: Save preview callers and schema dependencies need confirmation.\nALLOWED WRITE PATHS: none (read-only)\nVERIFY: Trace callers and check the schema used by each.\nSTOP WHEN: Return file references, findings, and evidence for each implementation score."
}
```
