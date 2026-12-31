---
name: model-routing
version: "2.1.0"
released: "2026-12-31"
description: Route Studio tasks across Tier 0-3 (Local Ollama, Claude, Gemini, GPT/Codex) by C/I/F/V Point score and enforce compact <= 30-line scout exchanges.
---

# Point-Based Multi-Host Model Routing (`Tier 0–3`)

The Director authorizes `producer` to select subagent models and reasoning effort autonomously where the host allows overrides. Use the active host's spawn catalog for exact supported model IDs.

## Score Each Slice (`Point = max(C, I, F, V)`)

Score each bounded slice from `1` to `4` on **C** (design/technical reasoning), **I** (scope & cross-department contracts), **F** (state, frame loops, asynchrony), and **V** (verification & playtest difficulty). Mark unassessed dimensions `unknown` and send a `Tier 1` read-only `research` scout first.

Use **Point 5** only when all three hold: `C == 4` and another dimension `== 4`, an indivisible invariant conflict remains after splitting independent work, and a counterexample/log/math proof demonstrates it. Dispatch a `Tier 3` `architect` or `balance` solver first, then split into Point `2–3` slices.

## 4-Tier Host-Agnostic Routing Matrix

| Tier / Point | Role & Workload | Claude | Gemini | GPT / Codex | Local / Deterministic | Mandatory Output Standard |
|---:|---|---|---|---|---|---|
| **Tier 0** (`0` cloud) | Indexing, math audit, log cut, sync & gates | — | — | — | `local-scout.mjs` (`FTS5` + `Ollama 4B/8B`), `log-digest.mjs`, `dept-gate.mjs`, `producer-reducer.mjs` | JSON receipt + `path#Lstart-Lend` |
| **Tier 1** (`Scout`) | Context search, cross-reading, compact triage | `haiku` | `flash_lite` / `flash` | `terra` (`low`–`medium`) | `Ollama 4B/8B` *(when offline)* | **Never dump full files**; return `path#Lstart-Lend` + `<= 30`-line digest |
| **Tier 2** (`Point 2–4` Exec) | Department specs, code, art/level Inner Loop | `sonnet` | `flash` / `pro` | `terra` (`medium`) / `sol` (`high`–`xhigh`) | — | Compact Handoff (`<= 30` lines) + reproducible `## Measurements` |
| **Tier 3** (`Point >= 3` Critique / `Point 5`) | `producer` Showrunner, `Devil's Advocate` (`Point >= 3`), `Point 5` Solver, high-risk `qa` | `opus` | `pro` (`high`) | `sol` (`xhigh`) / `astra` (`xhigh`) | — | Executive Digest `<= 45` lines (`🟢/🟡/🔴`) or verdict table |

Reserve top-tier (`Tier 3` / `astra` / `opus` / `pro high`) for `producer`, `Devil's Advocate` (`Point >= 3`), `Point 5` solvers, and high-risk `qa`.

## Dispatch & Verification Rules

- **Compact `Tier 1` Scout Exchanges:** Scouts must run `local-scout.mjs` first, inspect only targeted slices, and return `<= 30` lines with `confirmed / assumed / unknown` evidence and `path#Lstart-Lend` coordinates.
- **QA & Devil's Advocate Floor:** `qa` and `Devil's Advocate` (`Point >= 3`) must run at a tier and effort `>=` the highest worker they review, in a fresh independent session.
- **Fallback & Telemetry:** If a preferred model/effort is unavailable, select the closest comparable host tier, record the fallback in the `ROLE:` packet (`MODEL:` / `REASONING:`), and never claim backend verification unless the host confirms it.
- **Non-Linear Effort Cost:** Reasoning effort is non-linear — some hosts hold quality at `low`/`medium` while others need `high`, and `max` effort can cost ~2.5–3x for flat gains; raise effort only on concrete evidence.
- **Long-Context Cost Cliff & Thinking Sessions:** Some hosts reprice the whole request above a context threshold (e.g., `>272K` tokens), reinforcing `Tier 0`/`1` compact scouts over full-file dumps; editing earlier messages can break always-on-thinking sessions.

Example `ROLE:` scout dispatch (`Tier 1`, `fork_turns: "none"`):

```text
ROLE: research
TASK: Trace save preview readers and schema version checks.
ROOTS: <workspace_root> and Projects/<game>
SKILLS TO READ: .agent/skills/roles/research/SKILL.md, .agent/skills/general/context-scout/SKILL.md
CONTEXT FILES: PROJECT.md, departments/registry.yaml, <code_root>/save/preview.<ext>
C: unknown | I: unknown | F: unknown | V: unknown | POINT: 2 (provisional Tier 1 scout)
MODEL: <host Tier 1: haiku | flash | terra> | REASONING: medium
ALLOWED WRITE PATHS: none (read-only)
VERIFY: Run local-scout.mjs --intent contract and trace callers.
STOP WHEN: Return <= 30-line digest with path#Lstart-Lend coordinates and C/I/F/V evidence.
```
