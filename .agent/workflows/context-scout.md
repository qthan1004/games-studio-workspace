---
name: context-scout
version: "1.0.0"
released: "2026-12-21"
description: Standardized Local Context Scout workflow (CP 1-10 + FTS5/exact_symbols + Ollama) for surgical codebase and GDD retrieval.
---

# Workflow: Local Context Scout (`context-scout`)

Use `local-scout.mjs` before reading large files or broad directories so Cloud Agents only call `read_file(StartLine, EndLine)` on verified `path#Lstart-Lend` coordinates.

## 5 Retrieval Intents

1. **`overview`**: Project/module orientation (`PROJECT.md`, `STYLE_ANCHOR.md`, `departments/MOC.md`, `registry.yaml`).
2. **`search`**: Incremental FTS5 + `vnFold` retrieval returning Top-K digests and `path#Lstart-Lend` targets.
3. **`contract`**: Uncapped 100% deterministic symbol and literal trace across `01..06 <-> registry.yaml <-> data/ <-> src/`.
4. **`packet`**: Builds `CONTEXT FILES` + `SURGICAL TARGETS` for `producer` Gate 3 parallel dispatch.
5. **`review`**: Reads `git diff --name-only HEAD`, traces blast-radius callers/specs, and routes `CP >= 8` to `coder-deep` (`14B`).

## CLI Usage

```bash
node --no-warnings .agent/tools/local-scout.mjs \
  --intent <overview|search|contract|packet|review> \
  --project "<project_root>" \
  --query "<topic_or_symbol>" \
  --cp auto \
  --json
```

### Key Flags
- `--cp <auto|1..10>`: Complexity point (`1` = `fts5-direct` 0 GPU; `2..5` = `fast`; `6..10` = `balanced` / `coder-deep`; `9..10` = 2x/3x Map-Reduce).
- `--no-llm`: Deterministic Mode B only (FTS5 + `exact_symbols`, zero GPU).
- `--include-archived`: Include cold-archive folders (`99_Archived_Outdated`, `01_Nghien_Cuu_Tham_Chieu`, `**/archive/**`).
- `--session <id>`: Group telemetry in `.agent-runs/context-scout/` for `scout-dashboard.mjs`.

## Evaluation & Dashboard

- **Run Benchmark (`0` cloud tokens):**
  ```bash
  node --no-warnings .agent/tools/scout-eval.mjs --no-llm
  ```
- **Start Session Efficiency Dashboard (`http://127.0.0.1:4319`):**
  ```bash
  node --no-warnings .agent/tools/scout-dashboard.mjs --port 4319
  ```
