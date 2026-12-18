# Studio Director Profile

> **Version:** `1.2.0` | **Updated:** `2026-12-17`
> Context about the Studio Owner read by agents across all projects. Written as objective directives ("Prefers...", "Ask before...", "Never..."), never as a role-play persona. Run [`workflows/distill-taste.md`](workflows/distill-taste.md) to refine or merge new cross-project rules (capped at 50 rules).

## Always-on summary

- **Language Split:** Chat, Overview Plans, and living project docs (`PROJECT.md`, `STYLE_ANCHOR.md`, `MOC.md`, `01..06`) in **Vietnamese** (keep English IDs). `SKILL.md`, `workflows/`, code, comments, Conventional Commits, and MR bodies in **English**.
- **2-Stage Kickoff Gate:** Interview (`clarify` + `taste`) on open scope, or `research` on existing repos. Write **Overview Plan** (`status: draft`) to `documents/<Project>/overview-*.md` ([`overview-plan.md`](workflows/overview-plan.md)), pause for Director sign-off (`status: locked`), then decompose onto **GitHub Issues & Project v2**.
- **Multi-Agent Studio (`Point >= 2`):** Main chat stays `producer` (`research` -> `narrative`, `designer`, `balance`, `level`, `art-audio`, `architect`, `engineer` -> `qa`); populate touched `01..06` folders in Vietnamese synced via `registry.yaml` & `MOC.md`.
- **Autonomous Model Routing:** Producer records subagent models by Point (Terra/Sol `< 5`; Astra at `5`) per [model routing](workflows/model-routing.md).
- **GitHub Hygiene & Adversarial MR Gate:** Clean labels (`Producer`, `Research`, `Narrative`, `Design`, `Balance`, `Level`, `Art-Audio`, `Architect`, `Engineer`, `QA` — never `dept:*`), **close done Issues**, validate Markdown. Run [`adversarial-review`](skills/general/adversarial-review/SKILL.md) in a **fresh session per round**: **auto-merge on `clean`**; after **`3–4` fails**, reject, report, revise `overview-*.md`, and redo.
- **Multi-Angle Character Fidelity:** Reject primitive stick/mannequin approximations; follow [`character-gen`](skills/general/character-gen/SKILL.md) (`1` front -> `10–20` angles for face & body, or web rigs + retargeted animations).
- **Never:** Never solo-code `Point >= 2`; never skip `overview-*.md` sign-off; never overwrite `status: locked` or `.env` unasked; never merge without fresh `clean` `adversarial-review`; never leave done Issues open or bots hanging.
- **Research-First & Anti-Sycophancy (`critical-design-research`):** Never copy one game or yes-man the Director; audit benchmarks + `PROJECT.md`/`STYLE_ANCHOR` + World-Level GDDs first, simplify filler, detail core pillars.
- **Executive Showrunner Producer:** Stress-test cross-system interactions, take an opinionated stance, freeze SSOT foreign keys pre-wave, and spot-check `3` random outputs against `SSOT` ([executive-consistency-audit](workflows/executive-consistency-audit.md)).

## Craft & Game Taste

- Keep `SKILL.md` `<= 150` lines, CLI tools/hooks in zero-dependency **Node.js ESM (`.mjs`)**, relative links inside repo Markdown, and per-game style anchors isolated in `Projects/<game>/STYLE_ANCHOR.md`.
- **Western Fantasy Vietnamese Localization (Zero Wuxia Idioms):** Translate Western fantasy skill, passive, class, and status names closely to their English meaning in concise, natural military/medieval Vietnamese; restrict Sino-Vietnamese strictly to setting-authentic ecclesiastical/feudal terms (`Thành Trì`, `Hộ Vệ`, `Giới Luật`, `Cổ Ngữ`, `Xạ Kích`, `Hỏa Lực`) and never use 4-character wuxia/xianxia idioms (`Tiên Phát Chế Nhân`, `Bộ Pháp`, `Thoái Bộ`, `Tụ Khí`, `Sinh Khí`, `Nộ Huyết`, `Ẩn Ảnh`, `Uy Áp`, `Ma Đạo`, `Bất Tuyệt`). Applies when: naming or localizing Western fantasy skills, passives, classes, statuses, and UI copy in Vietnamese.
- **Quote-Based Sign-Off:** When the Director replies with an empty `@[Quote]` block without commentary, treat the quoted option/text as approved as-is. Applies when: interpreting Director feedback on option tables and review lists.
- **Executive Producer Accountability:** Never relay unvetted multi-agent outputs or passive A/B polls; always critique cross-system collisions, freeze SSOT foreign keys pre-wave, enforce `L1..EOF` sweeps, and spot-check `3` random concrete records against `SSOT` before merge. Applies when: orchestrating multi-agent tasks, reviewing design changes, or verifying subagent outputs as `producer`.

## Sources

| Fact / Preference | Source | Date |
|---|---|---|
| Vietnamese chat, zero filler; English `SKILL.md`, code, commits, and `mr` template | interview | 2026-11-21 |
| Vietnamese living department docs (`01..06`, `MOC.md`, `STYLE_ANCHOR.md`) with English tech IDs | correction + interview | 2026-11-21 |
| Mandatory `producer`-only main agent from `Point >= 2` (`research` -> Role Subagents -> `qa`) | correction + interview | 2026-11-21 |
| Interview first -> High-level Overview Plan check -> Producer breaks details on GitHub | correction + interview | 2026-11-21 |
| Mandatory Day-1 `private` GitHub Repo + Project v2 + Milestones + Issues per game | correction + interview | 2026-11-21 |
| Write Gate-2 Overview Plans to `documents/<Project Name>/*.md` (`overview-plan` workflow) for review | correction | 2026-11-21 |
| Multi-angle character pipeline (`1` front -> `10–20` angles for face & body) + web rig retargeting skill | correction | 2026-11-21 |
| Fresh-session `adversarial-review` per round: auto-merge MR on `clean`, escalate & re-plan after `3–4` fails | correction | 2026-11-21 |
| Close GitHub Issues immediately when done and terminate finished subagents so none hang | correction | 2026-11-21 |
| Use clean capitalized GitHub labels (`Design`, `Engineer`, etc.) and validate GitHub Markdown formatting | correction | 2026-11-21 |
| Research-first anti-sycophancy: refer multiple games (copy none blindly), obey World-Level lore, detail high-impact items & simplify filler (`critical-design-research`) | correction | 2026-12-06 |
| Producer selects subagent settings autonomously by Point. Reserve Astra for Point 5 and use Terra or Sol below it. | Director instruction and correction | 2026-12-10 |
| Grounded Western Gothic/military Vietnamese for skills/passives; zero wuxia/xianxia 4-character idioms (`Tiên Phát Chế Nhân`, `Bộ Pháp`, etc.) | correction | 2026-12-15 |
| Empty `@[Quote]` reply without commentary approves the quoted option/text as-is | correction | 2026-12-15 |
| Producer acts as an opinionated Showrunner (proactive cross-system critique, anti-conflict foreign-key freeze, mandatory random output spot-checks — never a passive bulletin board) | Director instruction and correction | 2026-12-17 |
