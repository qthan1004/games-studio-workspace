# General Skills Cluster — Roadmap

**Version:** `2.4.0` | **Released:** `2027-01-02`

Universal rules that apply **regardless of which Studio Role you hold**. Load only the general skill(s) matching the active operation.

## Task Lifecycle Roadmap

```mermaid
flowchart LR
    Start["Start / Orient (guardrails, taste, clarify, critical-design-research, context-scout)"] --> Work["Execute Work (design-system, modular-asset-gen, character-gen, hygiene, cli-bridge, video-understanding, sync)"]
    Work --> Close["Review, Merge & Manual Clean (sync, git, mr, adversarial-review, clean-evidence)"]
```

## Catalog (`16` Skills)

| Skill | Version | Trigger — Load When... | Companion Tool / Workflow |
|---|---|---|---|
| [`guardrails`](guardrails/SKILL.md) | `2.1.0` | Setting up session boundaries, 2-Ring gates, `Lock Contracts Free Thinking`, or evidence honesty | [`PREFLIGHT.md`](../../PREFLIGHT.md) |
| [`critical-design-research`](critical-design-research/SKILL.md) | `2.0.0` | Critiquing/redesigning systems via `Reference-by-Default`, `10 Game Design Fallacies`, & `STYLE_ANCHOR.md` | [roles/research](../roles/research/SKILL.md) |
| [`sync`](sync/SKILL.md) | `2.1.0` | Creating or changing mechanics, `budgets:`, `lexical_guard:`, stats, schemas, or statuses | `check-sync.mjs` & `producer-reducer.mjs` |
| [`taste`](taste/SKILL.md) | `1.0.0` | Aligning output with Director taste / `STYLE_ANCHOR.md`, or recording a user correction | [`workflows/distill-taste.md`](../../workflows/distill-taste.md) |
| [`clarify`](clarify/SKILL.md) | `1.1.0` | Running upfront project/feature discovery interviews & High-Level Overview Plan sign-off | [`workflows/overview-plan.md`](../../workflows/overview-plan.md) |
| [`design-system`](design-system/SKILL.md) | `1.2.0` | Locking `2`-tier `data/design-tokens.json` (with optional stylized ramps) for prompts, `CIELAB`, `RGBA` masks, UI, & portals | [modular-asset-gen](modular-asset-gen/SKILL.md) |
| [`modular-asset-gen`](modular-asset-gen/SKILL.md) | `2.2.0` | Building modular assets & Object Families via `Master -> Optimize` + `step-gate.mjs` (`G0–G4`, `C0–C2`, `support/pivot`) | [`art-material-intake-and-split.md`](../../workflows/art-material-intake-and-split.md), [`modular-asset-assembly.md`](../../workflows/modular-asset-assembly.md) & `step-gate.mjs` |
| [`character-gen`](character-gen/SKILL.md) | `2.2.0` | Building open rigs, multi-angle packs, Reference-Fit, quadrupeds, & stylized hair/NPR via `step-gate.mjs` (`G0–G4`) | [`art-material-intake-and-split.md`](../../workflows/art-material-intake-and-split.md), [`multi-view-character.md`](../../workflows/multi-view-character.md), [`stylized-hair-and-npr-shading.md`](../../workflows/stylized-hair-and-npr-shading.md) & `step-gate.mjs` |
| [`git`](git/SKILL.md) | `1.0.0` | Creating a branch, staging files, writing a Conventional Commit, pushing, or cutting SemVer | `inspect-staging.mjs` & [`workflows/release-version.md`](../../workflows/release-version.md) |
| [`mr`](mr/SKILL.md) | `1.1.0` | Opening, reviewing, or auto-merging a Merge Request / Pull Request (`Name`, `Agent`, `Description`) | `gh-studio.mjs mr-create` / `mr-merge` |
| [`adversarial-review`](adversarial-review/SKILL.md) | `2.0.0` | Validating a finished MR in a fresh isolated session (auto-merge on `clean`, escalate after `3–4` fails) | `gh-studio.mjs comment` / `mr-merge` |
| [`hygiene`](hygiene/SKILL.md) | `2.0.0` | Enforcing 1-line English comments, `lexical_guard:`, `budgets:`, `draft\|locked`, & skill purity | `validate-skills.mjs --strict --general-purity` |
| [`cli-bridge`](cli-bridge/SKILL.md) | `1.0.0` | Calling project MCPs or bridging GUI DCC/profiling apps via JSON CLI | `gh-studio.mjs` |
| [`context-scout`](context-scout/SKILL.md) | `1.0.0` | Orienting on repos, searching features/bugs, tracing `registry.yaml` contracts, or building packets | `local-scout.mjs` & [`workflows/context-scout.md`](../../workflows/context-scout.md) |
| [`clean-evidence`](clean-evidence/SKILL.md) | `1.0.0` | **Manual-only:** Director explicitly asks to prune `.agent-runs/` evidence/junk (`--dry-run` -> `--apply`) | `clean-evidence.mjs` |
| [`video-understanding`](video-understanding/SKILL.md) | `1.1.0` | **Opt-in:** Learning and reproducing technical tutorials from timestamped visual, audio, and caption evidence, with optional motion clip QA | `video-understand.mjs` & [`workflows/video-research-and-motion-qa.md`](../../workflows/video-research-and-motion-qa.md) |
