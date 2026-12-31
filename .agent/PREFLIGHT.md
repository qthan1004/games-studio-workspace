# Studio Agent Preflight

**Version:** `2.1.0` | **Released:** `2026-12-31`

Goal: run every non-trivial task as a **single human-facing `producer` session** leading a **multi-department AI Game Studio** under **Lock Contracts, Free Thinking** — locking cross-system contracts and quantitative evidence via 2-Ring Verification while freeing creative and technical problem-solving.

## 1. Mandatory 4-Gate Studio Execution Flow & 2-Ring Verification

Never let a single agent silently solo a `Point >= 2` feature or project. Follow this studio flow:

1. **Gate 1 — Discovery, `Reference-by-Default` & Research Scout (`clarify` + `taste` + `research`):**
   - **Treat Director Inputs as `hypothesis` by Default:** Every idea, target number, or reference game from the Director starts as `director_input_mode: "hypothesis"`, switching to `"hard_lock"` only with an explicit verbatim lock quote (`"100%..."` or `@[Quote]`).
   - **New Project / Open Scope:** Interview (`clarify` + `taste`) to lock core fantasy, `STYLE_ANCHOR.md`, and boundaries.
   - **Existing Project:** Dispatch a read-only `research` scout (`Tier 1`) first to audit the repo and `2–4` multi-game benchmarks before proposing changes.
2. **Gate 2 — Cross-System Stress-Test & Overview Plan Approval (`STOP & ASK DIRECTOR`):**
   - Run Stage 0 & Stage 1 of [`workflows/executive-consistency-audit.md`](workflows/executive-consistency-audit.md), then write a concise Vietnamese **Executive Overview Plan** (`status: draft`) to `documents/<Project Name>/overview-plan.md` (or `overview-<feature-slug>.md`) per [`workflows/overview-plan.md`](workflows/overview-plan.md), link it, and **pause for sign-off** (`<= 3` focused questions ending with `?` when needed). Flip to `status: locked` upon approval.
3. **Gate 3 — Contract Freeze, GitHub Breakdown & 2-Ring Verification:**
   - `producer` provisions/updates the standalone repo (`Projects/<slug>/`), **GitHub Project v2**, Milestones, and per-department Issues, freezes shared **SSOT Foreign-Key & Parameter Dictionaries** + **Scene Locks**, and dispatches `ROLE:` subagents using [`workflows/model-routing.md`](workflows/model-routing.md) (`Tier 0–3` across Claude/Gemini/GPT/Local).
   - **Asset Phases:** Asset work follows **Master -> Optimize** (no authoring-time performance caps; measure-only until Optimize) per `DIRECTOR_PROFILE.md` `2.2.0` — see [`skills/general/modular-asset-gen/SKILL.md`](skills/general/modular-asset-gen/SKILL.md).
   - **Ring 1 — Inner Department Loop (`<= 3x` via `dept-gate.mjs`):** Departments iterate internally until `node .agent/tools/dept-gate.mjs` passes quantitative `## Measurements` (returning `NOT_ASSESSED` on empty baselines) and emits a **Compact Handoff (`<= 30` lines)** in `.agent-runs/handoffs/<issue>-<role>.md` + `1` row in `.agent-runs/decisions.tsv`. Exceeding `3` failed loops triggers `🚨 Andon` escalation to `producer`.
   - **Ring 2 — Outer `Producer-Reducer` Gate (`producer-reducer.mjs` + `sync-guard.mjs`):** `producer` runs `node .agent/tools/producer-reducer.mjs` (`context` SHA1 fingerprint, `utilization` solo-dev math, `art-audit` via `STYLE_ANCHOR.md` `lexical_guard:`, and `receipt` verifying `challenged_items` dissent and `Executive Digest <= 45` lines). The `Stop` hook [`hooks/sync-guard.mjs`](hooks/sync-guard.mjs) **Hard-Blocks** turn completion if living specs/`data/` changed without a matching receipt — automatically unlocking when `producer` ends its reply with `?` to ask the Director (exempt for worker subagents).
4. **Gate 4 — `3`-Sample Spot-Check, Fresh-Session Adversarial Review & Auto-Merge:**
   - Execute `producer`'s **`3`-Sample Random End-to-End Spot-Check** against `SSOT` (ratchet deterministic validators on any drift), run `check-sync.mjs`, close completed Issues (`gh-studio.mjs close`), open an MR (`mr`), and run [`skills/general/adversarial-review/SKILL.md`](skills/general/adversarial-review/SKILL.md) in a **fresh session per round**:
     - **`Verdict: clean`:** Auto-merge into `main` (`gh-studio.mjs mr-merge`) and confirm all target Issues are closed.
     - **Fails `3–4` sessions:** Halt, reject MR, report to Director, revise `overview-*.md`, and redo cleanly.

## 2. Non-Negotiable Studio Guardrails

1. **Single Human-Facing Producer Session (`Point >= 2`):** Only `producer` speaks to the Director and grants write scopes via `ROLE:` packets (`hooks/write-guard.mjs`). Never self-author production code or specialist GDDs on `Point >= 2`.
2. **Lock Contracts, Free Thinking:** Scripts enforce contract integrity and measurable evidence — never rigid prose templates. Deliberate soft-ceiling exceptions use `budget_override_reason` / `rationale` to surface as transparent `🟡 CONCERNS` for Director review.
3. **Language Split & Zero Empty Touched Departments:** Vietnamese (with English tech/schema IDs) for Director chat, Overview Plans, and living project docs (`PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, `01..06`). English for `SKILL.md`, `workflows/*.md`, code, 1-line comments, JSON/YAML keys, commits, and MR headers.
4. **Full-Chain Sync & Manual-Only `clean-evidence`:** Keep `PROJECT.md <-> STYLE_ANCHOR.md <-> 01..06 <-> registry.yaml <-> data/ <-> Code <-> MOC.md <-> GitHub` synced. Never run `clean-evidence` autonomously — only when the Director explicitly asks to clean `.agent-runs/` evidence/junk.
5. **Local-Scout-First, Testing Cap & Evidence Honesty:** Run [`workflows/context-scout.md`](workflows/context-scout.md) (`Tier 0`: `local-scout.mjs`) before broad reads; only call `read_file(StartLine, EndLine)` on verified targets. Run targeted tests for changed paths once (full suite once at completion for `Point >= 2`) — never re-run passing tests, run unrequested benchmarks, or edit out of scope. Never claim visual/feel verification without real execution.

## 3. Need-Driven Skill Selection (`15` General + `10` Roles + Project Specialists)

Read [`skills/README.md`](skills/README.md) on demand (zero bulk-loading):
- **General (`skills/general/README.md`):** `guardrails`, `critical-design-research`, `sync`, `taste`, `clarify`, `design-system`, `modular-asset-gen`, `character-gen`, `git`, `mr`, `adversarial-review`, `hygiene`, `cli-bridge`, `context-scout`, `clean-evidence` *(manual-only)*.
- **Roles (`skills/roles/README.md`):** `producer`, `research`, `narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`, `engineer`, `qa`.
- **Project Specialists (`Projects/<game>/.agent/skills/README.md`):** Engine & genre skills for the active game.

## 4. `1–5` Point Scoring (`Point = max(C, I, F, V)`) & `Tier 0–3` Routing

| Point | Execution Mode | Mandatory Studio Routing |
|---:|---|---|
| **1** | **Solo Direct** | Pure Q&A or 1–2 line typo/config tweak; handle directly and verify. |
| **2** | **Producer + Specialist(s)** | Overview check -> `research` scout (`Tier 1`) -> `1–2` Role Subagents (`Tier 2` + `dept-gate.mjs`) -> `qa` + `producer-reducer.mjs`. |
| **3** | **Full Studio Crew** | Interview + Overview Gate -> Issues -> `research` -> parallel Role Subagents (`dept-gate.mjs <= 3x`) -> `Devil's Advocate` (`Tier 3`) -> `qa` -> MR. |
| **4** | **Contract-Frozen + 2-Stage QA** | Freeze `registry.yaml`/schemas + **Scene Lock** -> isolated Role Subagents (`share`/`branch`) -> `Devil's Advocate` -> 2-stage `qa` -> MR. |
| **5** | **Architect / Balance Solver** | Resolve invariant/math conflict via `Tier 3` PoC/simulator subagent first, then split into Point 2–3 Issues. |

Use [`workflows/model-routing.md`](workflows/model-routing.md) to map `Tier 0–3` across Claude, Gemini, GPT/Codex, and Local Ollama. `qa` and `research` remain strictly `read-only` on local product files.
