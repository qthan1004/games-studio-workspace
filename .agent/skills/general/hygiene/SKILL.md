---
name: hygiene
version: "2.0.0"
released: "2026-12-21"
description: >
  Enforces 1-line rule-free English code comments, data-driven tables, substantive Vietnamese
  department specs compliant with STYLE_ANCHOR lexical_guard, relative links, draft/locked
  frontmatter, and <= 150-line host-agnostic skills. Use whenever authoring or editing source
  code, data files, department docs, or skills. Not for module architecture choice (use architect).
---

# Code, Data, Department & Skill Hygiene

Keep source code clean in English, tuning parameters data-driven in `data/`, living department specs substantive in Vietnamese, and studio skills pure and concise across all hosts.

## When to Use

- Writing, editing, or reviewing code comments, `data/` tables, `departments/` Markdown specs, or `SKILL.md` files.
- **Not for:** system architecture paradigm selection (`architect`) or cross-file sync validation (`sync`).

## Core Rules

1. **Single-Line, Mechanism-Only Code Comments (English):**
   - Inline comments must be **at most one short line** explaining *what technical mechanism* runs (e.g., `// Clamp frame delta to prevent tab-switch tunneling.`). Write **no comment** when names/types are self-evident.
   - **Zero gameplay rules or multi-line stories in code:** Never put `STEP 1/2`, ticket IDs, or design rules inside comments; put rules in `departments/` and numbers in `data/`.
2. **Vietnamese Living Department Docs & `STYLE_ANCHOR.md` `lexical_guard:`:**
   - Author `PROJECT.md` prose, `STYLE_ANCHOR.md`, `MOC.md`, and `departments/01..06/*.md` in **clear Vietnamese**, keeping technical terms, paths, and `registry.yaml` / `data/` IDs in **English**.
   - Obey the active game's `STYLE_ANCHOR.md` `lexical_guard:` banned-term list; never hardcode one project's vocabulary into global workspace rules. Populate every touched `01..06` folder with real specs.
3. **Data-Driven Values & Registry Budgets:**
   - Store all tunables in `data/` and register shared entities plus `budgets:` ceilings in `departments/registry.yaml`.
4. **Frontmatter, Relative Links & Multi-Host Skill Purity:**
   - Start `departments/01..06` specs with YAML frontmatter (`title`, `owner`, `status: draft | locked`, `updated: YYYY-MM-DD`). Never edit `status: locked` files unasked.
   - Use relative Markdown links only (zero absolute paths or `file://` URIs). Keep workspace `SKILL.md` files `<= 150` lines in English, 100% free of project-specific or single-host model leaks (`validate-skills.mjs --strict --general-purity`).
   - Keep `dept-gate.mjs` handoffs `<= 30` lines in `.agent-runs/handoffs/` and `Executive Digest <= 45` lines.

## Gotchas

- **Stub 10-line placeholder GDDs or empty baselines.** Provide concrete baselines and metrics so `dept-gate.mjs` does not flag `NOT_ASSESSED`.
- **Duplicating raw tables into prose.** Keep canonical datasets in `data/` and cite `registry.yaml` IDs from docs.
