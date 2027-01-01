---
name: model-routing
version: "2.2.0"
released: "2027-01-01"
description: Route Studio tasks across explicit Point 1-5 model floors (Local Tier 0, Claude, Gemini, GPT/Codex) with hard "inherit" ban, Point >= 4 Artist/3D/Visual-QA floor, and compact <= 30-line scout exchanges.
---

# Point-Based Multi-Host Model Routing (`Point 1–5`)

The Director authorizes `producer` to select subagent models and reasoning effort autonomously within these Point floors. Every non-utility `invoke_subagent` call (`Point >= 2`) is checked by [`hooks/subagent-dispatch-guard.mjs`](../hooks/subagent-dispatch-guard.mjs).

## 1. Score Each Slice (`Point = max(C, I, F, V)`) & Domain Floor

Score each bounded slice from `1` to `4` on **C** (design/technical reasoning), **I** (scope & cross-department contracts), **F** (state, frame loops, asynchrony), and **V** (verification & playtest difficulty). Mark unassessed dimensions `unknown` and run `Tier 0` (`local-scout.mjs`) or a `Tier 1` read-only `research` scout first.

- **Mandatory `Point >= 4` Artist / 2D-3D / Character / Visual-QA Floor:** Any non-read-only task involving `art-audio`, 2D/3D art, Blender, modular assets, characters, stylized hair, lookdev, meshes, `.glb`, or visual QA **automatically elevates to `Point >= 4`** — even for a single-piece test. Read-only `research` scouts (`ALLOWED WRITE PATHS: none`) scanning paths/metadata may stay at `Tier 1`, but visual critique elevates to `Tier 3-Top`.
- **Hard `"inherit"` Ban (`PreToolUse`):** Never omit `Model` or pass `"inherit"` on any department/scout/QA subagent (`hooks/subagent-dispatch-guard.mjs` denies it immediately). Utility subagents (`browser`, `image-generator`) are exempt.
- **Point 5 Criteria:** Use **Point 5** only when `C == 4` and another dimension `== 4`, an indivisible invariant/math/topology or first-piece art R&D problem remains after splitting, and evidence demonstrates it. Run a `Tier 3-Max` Solver + `qa` review before splitting into `Point 2–4` slices.

## 2. Tier 0 Deterministic Tools (`0` Cloud Tokens)

Before spawning cloud models, run deterministic local Node.js tools: `local-scout.mjs` (`FTS5` + optional local `Ollama 4B/8B`), `log-digest.mjs`, `step-gate.mjs` (`G0–G4`), `dept-gate.mjs`, and `producer-reducer.mjs` returning JSON receipts and `path#Lstart-Lend` coordinates.

## 3. Exact `Point 1–5` Subagent Routing Matrix

| Point | Scope & Task Nature | `research` Scout (`Tier 1`) | Department Worker / Authoring | `Devil's Advocate` & `qa` | Hard `PreToolUse` Model Rules (`subagent-dispatch-guard.mjs`) |
|---:|---|---|---|---|---|
| **Point 1** | **Solo Direct** (`max <= 1`): Pure Q&A, `1–2` line typo/config tweak | `0` subagents | Handle directly | No subagent needed | Do not invoke `invoke_subagent`. |
| **Point 2** | **Single-Dept Bounded** (`1–2` well-specified files/slices, simple logic/data/text) | **Gemini:** `flash` *(or `flash_lite` for path lookup only)* · **Claude:** `haiku` · **GPT:** `terra (medium)` | **`Tier 2-Std`:** **Gemini:** `flash` or `pro` *(explicit)* · **Claude:** `sonnet` · **GPT:** `terra (medium)` | **`>=` Worker model** | Denies missing `Model`, `"inherit"`, `*Hydrogen*`, `*Helium*`, `*(Low)*`; denies `flash_lite`/`haiku` for workers & `qa`. |
| **Point 3** | **Multi-Dept Feature / System Code / Standard UI-Data** | **Gemini:** `flash` · **Claude:** `haiku` · **GPT:** `terra (medium)` | **`Tier 2-High`:** **Gemini:** `pro` / `Gemini Neon (High)` / `Gemini Carbon (High)` · **Claude:** `sonnet` · **GPT:** `sol (high)` | **`Tier 3`:** `pro` / `Gemini Neon (High)` · `opus` · `sol (xhigh)` | Denies missing `Model`, `"inherit"`, `flash_lite`, `flash`, `haiku`, `*Hydrogen*`, `*Helium*`, `*(Low)*`, `*(Medium)*`. |
| **Point 4** | **Contract-Frozen Architecture, Scene-Locked Integration, OR Any Artist / 2D-3D / Blender / Character / Visual-QA** *(Mandatory Floor)* | **Gemini:** `flash` *(metadata/path only; visual review -> `Tier 3-Top`)* · **Claude:** `haiku` | **`Tier 3-Top`:** **Gemini:** `Gemini Neon (XHigh)` *(fallback `Gemini Neon (High)`, `Gemini Carbon (High)`, `pro`)* · **Claude:** `opus` · **GPT:** `astra (xhigh)` | **`Tier 3-Top` (Fresh Session):** `Gemini Neon (XHigh)` / `pro` · `opus` · `astra (xhigh)` | Denies missing `Model`, `"inherit"`, `flash_lite`, `flash`, `haiku`, `sonnet`, `*Hydrogen*`, `*Helium*`, `*(Low)*`, `*(Medium)*`. |
| **Point 5** | **Indivisible Invariant / Math / Topology / First-Piece Art R&D Solver** | Only if codebase verification is needed | **`Tier 3-Max` Solver:** `Gemini Neon (XHigh)` / `pro` · `opus` · `astra (xhigh)` running PoC + **1-Piece + `Why Right/Wrong` + `Prompt Delta`** loop | Mandatory **`qa` `Tier 3-Max`** sign-off before splitting into `Point 2–4` Issues | Never split to weaker tiers until the Solver locks the first verified standard. |

## 4. Dispatch & Verification Rules

- **Compact `Tier 1` Scout Exchanges:** Scouts run `local-scout.mjs` first, inspect only targeted slices, and return `<= 30` lines with `confirmed / assumed / unknown` evidence and `path#Lstart-Lend` coordinates (never raw file dumps).
- **QA & Devil's Advocate Floor:** `qa` and `Devil's Advocate` (`Point >= 3`) must run at a model floor `>=` the highest worker they review, in a fresh independent session.
- **Fallback & Telemetry:** If a preferred model/effort is unavailable, select the highest approved fallback in that Point row, record it in the `ROLE:` packet (`MODEL:` / `REASONING:`), and never claim backend verification unless the host confirms it.
- **Non-Linear Effort Cost:** Reasoning effort is non-linear — some hosts hold quality at `medium` while others need `high`, and `max` effort can cost `~2.5–3x` for flat gains; raise effort only on concrete evidence or Domain Floor rules.
- **Long-Context Cost Cliff & Thinking Sessions:** Some hosts reprice the whole request above a context threshold (e.g., `>272K` tokens), reinforcing `Tier 0`/`1` compact scouts over full-file dumps; editing earlier messages can break always-on-thinking sessions.

Example `ROLE:` scout dispatch (`Tier 1`, explicit `Model: flash`, `fork_turns: "none"`):

```text
ROLE: research
TASK: Trace save preview readers and schema version checks.
ROOTS: <workspace_root> and Projects/<game>
SKILLS TO READ: .agent/skills/roles/research/SKILL.md, .agent/skills/general/context-scout/SKILL.md
CONTEXT FILES: PROJECT.md, departments/registry.yaml, <code_root>/save/preview.<ext>
C: 2 | I: 2 | F: 1 | V: 1 | POINT: 2
MODEL: flash | REASONING: medium
ALLOWED WRITE PATHS: none (read-only)
VERIFY: Run local-scout.mjs --intent contract and trace callers.
STOP WHEN: Return <= 30-line digest with path#Lstart-Lend coordinates and C/I/F/V evidence.
```
