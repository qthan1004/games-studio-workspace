---
name: context-scout
version: "1.0.0"
released: "2026-12-13"
description: >
  Enforces Local-Scout-First surgical retrieval via .agent/tools/local-scout.mjs (CP 1-10,
  FTS5 + vnFold, exact_symbols, and local Ollama digests) before reading large files. Use
  when orienting on a project, searching features/bugs, tracing registry contracts, building
  Producer Context Packets, or reviewing diffs. Not for editing files or replacing read_file
  verification of exact target lines.
---

# Local Context Scout (`Local-Scout-First`)

Always scout with `local-scout.mjs` (see [context-scout workflow](../../../workflows/context-scout.md)) before performing broad multi-file reads. Cloud Agents must call `read_file(StartLine, EndLine)` only on verified `path#Lstart-Lend` coordinates returned by the scout.

## 5 Retrieval Intents

| Intent | Purpose | Key Behavior |
|---|---|---|
| `overview` | Project or module orientation | Summarizes `PROJECT.md`, `STYLE_ANCHOR.md`, `departments/MOC.md`, `01..06`, `registry.yaml`, and code tree |
| `search` | Surgical feature or bug lookup | Updates incremental `FTS5` + `vnFold` index (`< 200ms`) and returns Top-K digests + `path#Lstart-Lend` |
| `contract` | Exact `registry.yaml` & blast-radius trace | **Uncapped 100%** deterministic `exact_symbols` + literal scan across `01..06 <-> registry.yaml <-> data/ <-> src/` |
| `packet` | Producer Gate 3 Context Packet builder | Outputs `CONTEXT FILES` + `SURGICAL TARGETS (path#Lstart-Lend)` for [parallel-dispatch](../../../workflows/parallel-dispatch.md) |
| `review` | QA & `adversarial-review` blast-radius pack | Reads `git diff`, traces callers and `registry.yaml`/GDD links, routes `CP >= 8` to `coder-deep` (`14B`) |

## Context Points (`--cp auto | 1..10`)

- `CP 1`: `fts5-direct` (0 GPU, `< 30ms`) for 1 exact ID or constant (`1-2` hits).
- `CP 2-5`: `fast` tier (`qwen3:4b-instruct` / `8B`) for single-symbol, local bug, or single-packet lookups (`2-5` files).
- `CP 6-8`: `balanced` tier (`qwen3:8b`) or `coder-deep` (`14B` for `review`) across `5-12` files.
- `CP 9-10`: `2-Pass` / `3-Pass` Map-Reduce across `12-18+` files for large GDDs or wide `adversarial-review`.
- Pass `--no-llm` for deterministic Mode B (`FTS5` + `exact_symbols` only, 0 GPU). Automatic fallback triggers if Ollama is offline.

## CLI, Benchmark & Dashboard

```bash
node --no-warnings .agent/tools/local-scout.mjs --intent <overview|search|contract|packet|review> --project "<project_root>" --query "<topic_or_symbol>" --cp auto --json
node --no-warnings .agent/tools/scout-eval.mjs --no-llm
node --no-warnings .agent/tools/scout-dashboard.mjs --port 4319
```

- **`scout-eval.mjs`:** Zero-cloud-token A/B/C grader (`4B` vs `8B` vs `14B`) outputting a compact scorecard (`--failures-only` supported).
- **`scout-dashboard.mjs`:** Local UI (`127.0.0.1:4319`) tracking `% Savings`, `Re-Read Miss Rate`, `CP 1-10` distribution, and `scout-eval` history per `--session <id>`.

## Gotchas

- **Reading full 300KB+ GDDs or code files blindly.** Always run `local-scout.mjs` first, then `read_file` only the returned `StartLine`–`EndLine` slices.
- **Expecting `contract` to truncate like `search`.** `contract` always emits 100% of deterministic `exact_symbols` + literal coordinates regardless of `CP` Top-K limits.
- **Querying archived/reference folders by default.** Cold archives (`99_Archived_Outdated/`, `01_Nghien_Cuu_Tham_Chieu/`, `**/archive/**`) are excluded unless `--include-archived` is passed.
