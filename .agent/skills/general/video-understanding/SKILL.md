---
name: video-understanding
version: "1.0.0"
released: "2027-01-02"
description: >
  Standalone opt-in multimodal video understanding and deterministic motion QA protocol powered
  by video-understand.mjs (0-byte prefilter, surgical window fetch, immutable source_ref manifest,
  Sparse -> Dense inspection, synchronized frames + audio honesty, and motion-measure anomaly
  detection). Use for local clip overview, targeted timestamp inspection, external technical
  tutorial extraction, or turntable/rig/animation/gameplay clip QA. Not for static 2D/3D asset
  step-gates without motion clips (use art-qa) or live web-app DOM debugging (use cli-bridge).
---

# Standalone Video Understanding & Motion QA

Operate a 100% self-contained Studio video pipeline via `node .agent/tools/video-understand.mjs` and the active runtime's file/media readers — zero reliance on external proprietary plugins or connectors. Pair with the opt-in playbook [`video-research-and-motion-qa.md`](../../../workflows/video-research-and-motion-qa.md).

## Opt-In Routing by Intent

Invoke this skill **on demand** only when a task inspects video tutorials or motion clips (`.mp4`/`.webm`); never force it onto static 2D/3D asset gates:

| Intent | Entry Command Sequence | Sampling & Budget Discipline |
|---|---|---|
| **1. Local Clip Overview** | `metadata` -> `view --mode sparse` | `<= 0.2 fps` for clips `>= 40s` (`8–12` frames); auto short-clip override for `< 40s`; `<= 600` frames/window. |
| **2. Targeted `[start, end]` Inspection** | Reuse `source_ref` -> `view --mode dense` | Narrow `--start`..`--end` at `2–24 fps`; paginate strictly via `--page-ms <ms> [--cursor <ms>]` (`next_cursor`). |
| **3. External Technical Tutorial Extraction** | Text docs first -> `prefilter` -> `fetch --window` -> `Sparse -> Dense` `view` | `0` video bytes during `prefilter`; surgical `--window MM:SS-MM:SS` (`<= 720p`, `<= 85 MB`, required `> 20 min`). |
| **4. Motion / Turntable / Loop / Gameplay QA** | `metadata` -> `motion-measure --profile <p>` -> dense `view` | Profiles: `general`, `turntable`, `rig-test`, `loop`, `gameplay` + `anomaly_pair_*.png` verification. |

## Core Engine (`node .agent/tools/video-understand.mjs`)

### `source_ref` Immutability Rule
- **Never pass raw web URLs directly to media readers** or re-probe raw media paths repeatedly.
- Run `prefilter -> fetch` once for remote URLs, or `metadata` once for local `.mp4`/`.webm` files, to register a SHA-256 `source_ref` in `<workspace>/.cache/video-understand/manifest.json`. Reuse `source_ref` across every subsequent `view`, `motion-measure`, and `cache` call.

### 8 Deterministic Subcommands (`--json`)
1. **`info`**: Audits binary health (`STUDIO_VIDEO_BIN_DIR` -> local `video-bin` -> `PATH` for `yt-dlp`, `ffmpeg`, `ffprobe`) and `<workspace>/.cache/video-understand/` quota (`<= 4.0 GB`, `5-day` TTL), returning `READY | DEGRADED | MISSING_DEPS`.
2. **`mock-media`**: Generates synthetic test `.mp4` clips via `ffmpeg` (`24 fps`, burned-in frame/timecode, dual-tone `440Hz -> 880Hz` audio, optional injected `pop`, `freeze`, or `loop-seam` faults) with exact `groundTruth`.
3. **`prefilter`**: Queries URL or `ytsearchN:` metadata (`title`, `duration_sec`, `chapters[]`) and `.vtt/.srt` -> `.transcript.json` (`subtitle_status: human_cc | auto_cc | none` + keyword `[start, end]` hits) while downloading **`0` video bytes**.
4. **`fetch`**: Downloads or slices `--url` / `--input` over `--window MM:SS-MM:SS` (mandatory when `duration_sec > 1200` / `20 min` unless `--allow-full`), enforcing `<= 720p`, `<= 85 MB` per slice, preserved audio, and automatic `5-day` TTL / `4.0 GB` cache eviction.
5. **`metadata`**: Registers a local `.mp4`/`.webm` into `manifest.json` (`source_ref`), probing `duration_ms`, `width`, `height`, `fps`, `frame_count`, `size_mb`, `audio_state`, and `active_audio_ratio` once via `ffprobe` + `silencedetect`/`volumedetect`.
6. **`view`**: Extracts window `[--start, --end]` for `--source-ref` in `--mode sparse` or `--mode dense` (bounded via `--page-ms <ms> [--cursor <ms>]` pagination and optional `--extract-frames`), emitting `clip_slice_path` (`<= 85 MB`), `MM:SS.mmm`-stamped `contact_sheet_path`, `frame_paths[]`, `audio_state`, `transcript_excerpt[]`, and `next_cursor`.
7. **`motion-measure`**: Pipes raw frames through `ffmpeg` under `--profile general|turntable|rig-test|loop|gameplay`, measuring frame-to-frame luminance/pixel deltas (`MAD`, `p95`) to flag `frozen_spans`, `pop_spikes`, `loop_seam_delta`, and `foreground_coverage` anomalies (`CLEAN_MOTION | ANOMALY_FLAGGED | NOT_ASSESSED`) plus side-by-side `anomaly_pair_*.png`.
8. **`cache`**: Runs `status` or `prune` on `<workspace>/.cache/video-understand/` (`--max-gb 4`, `--ttl-days 5`, `--source-ref <id>`, or `--all` via LRU + TTL eviction).

## Token-Efficient `Sparse -> Dense` Loop & Multi-Runtime Consumption

1. **`Sparse` First (`view --mode sparse`):** Always open clips `>= 40s` at `<= 0.2 fps` (`8–12` frames) first to map phases and UI layout; clips `< 40s` trigger automatic short-clip override so brief animations/turntables keep representative key poses. Never exceed **`600` frames per window**; paginate strictly with `--page-ms <ms> [--cursor <ms>]` (`next_cursor`).
2. **`Dense` Narrowing (`view --mode dense`):** Inspect narrow `[start, end]` timestamps at `2–24 fps` only around active viewport edits, shader/modifier tweaks, contact frames, or flagged motion spikes.
3. **Self-Contained Dual Runtime Consumption:**
   - **Native `.mp4` Multimodal Runtimes:** Call `read_file` on `clip_slice_path` (`<= 85 MB`) with `VideoOptions` (`ContentLayers: ["frames", "audio", "transcript"]`) to inspect synchronized visual action and spoken commentary directly.
   - **Image + Text Runtimes:** Open `contact_sheet_path` and `frame_paths[]` alongside `transcript_excerpt[]` and `audio_state` emitted by `view --json`.

## Audio & Motion Evidence Honesty

- **4 Audio Probe States + `AUDIO_UNREAD`:** Honor `audio_state` (`HAS_ACTIVE_AUDIO | MOSTLY_SILENT | NO_AUDIO_TRACK | NOT_ASSESSED`). When `audio_state === "HAS_ACTIVE_AUDIO"` has no verified transcript and the active runtime did not directly consume the audio stream, explicitly report **`AUDIO_UNREAD`** — **never fabricate or guess spoken parameters, numbers, or explanations**.
- **No Silent `--ignore-rect` Masking:** Never pass `--ignore-rect` on production motion, turntable, rig, or gameplay clips unless a specific non-diegetic overlay (such as a debug clock or watermark) is explicitly justified with exact coordinates in the QA evidence.

## Gotchas

- **Bypassing `prefilter` or `--window` on long videos.** Always run `0`-byte `prefilter` first and fetch surgical `MM:SS-MM:SS` windows (`<= 85 MB`) rather than pulling full multi-hour streams.
- **Dense-scanning whole clips (`> 600` frames).** Always narrow via `Sparse -> Dense` and `--page-ms <ms> [--cursor <ms>]` pagination instead of dumping `24 fps` frames across an entire video.
- **Hallucinating spoken values on `AUDIO_UNREAD` or muted tabs.** Keep `Confirmed Visual`, `Confirmed Audio`, and `Unverified / AUDIO_UNREAD` strictly separated.
- **Confusing intentional holds with motion bugs.** Always inspect `anomaly_pair_*.png` and dense `view` slices around `motion-measure` timestamps to separate true rig pops/freezes from deliberate hitstop or stepped poses.
