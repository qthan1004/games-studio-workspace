---
name: video-research-and-motion-qa
version: "1.0.0"
released: "2027-01-02"
description: >
  Standalone opt-in playbooks for 4-stage technical video/tutorial extraction and 3-step
  deterministic + multimodal motion, turntable, rig, loop, and gameplay clip QA using
  video-understand.mjs.
---

# Workflow: Standalone Video Research & Motion QA (`Opt-In`)

> **Opt-In Scope:** This is a **standalone, opt-in workflow** paired with [`video-understanding`](../skills/general/video-understanding/SKILL.md). Invoke it on demand (`research`, `art-qa`, `qa`, `engineer`, `art-audio`) only when a task inspects external/local video tutorials or `.mp4`/`.webm` motion clips — **never force it onto static 2D/3D modeling or rendering step-gates**.

## Preflight Health Check

Verify local media binaries (`yt-dlp`, `ffmpeg`, `ffprobe`) and `<workspace>/.cache/video-understand/` quota (`<= 4.0 GB`, `5-day` TTL) before starting:

```bash
node .agent/tools/video-understand.mjs info --json
```

If `status` is `MISSING_DEPS` or `DEGRADED`, halt and report the missing binary instead of guessing video contents.

---

## Playbook A — 4-Stage Tutorial & Technical Video Extraction Funnel

Use when extracting 3D viewport workflows, modifier/shader setups, rigging steps, combat frame timing, or technical talks into evidence-backed research briefs.

### Stage 1 — Canonical Text Docs First + `0`-Byte `prefilter`
1. Consult official written manuals, API docs, and repo guides first; reserve video extraction for visual or temporal steps absent from text documentation.
2. Probe remote metadata, chapters, and `.vtt/.srt` -> `.transcript.json` hits with **`0` downloaded video bytes**:
   ```bash
   node .agent/tools/video-understand.mjs prefilter \
     --url "<video_url_or_ytsearchN:query>" \
     --query "<keywords>" \
     --json
   ```
3. Inspect `duration_sec`, `chapters[]`, `subtitle_status` (`human_cc | auto_cc | none`), and matched `[start, end]` intervals. *(When opening external web pages via Silent Chrome Debugging per [`cli-bridge`](../skills/general/cli-bridge/SKILL.md), always use a dedicated tab, run `video.muted = true; video.pause()` immediately, and close agent-opened tabs before returning.)*

### Stage 2 — Surgical Window `fetch` (`<= 720p`, `<= 85 MB`, Cached)
1. Download only the targeted `--window MM:SS-MM:SS` (`--window` is **mandatory** for sources `> 20 min` / `1200s` unless `--allow-full` is explicitly authorized):
   ```bash
   node .agent/tools/video-understand.mjs fetch \
     --url "<video_url>" \
     --window "03:10-05:40" \
     --json
   ```
2. Slices are stored under `<workspace>/.cache/video-understand/` (`<= 720p`, `<= 85 MB`, audio preserved, auto-evicted past `5-day` TTL or `4.0 GB` LRU ceiling). Record the returned SHA-256 `source_ref` and reuse it for all subsequent calls.

### Stage 3 — `Sparse -> Dense` Synchronized `frames + audio` Inspection
1. **Overview (`sparse`):** Map sequence structure (`<= 0.2 fps` for `>= 40s` targeting `8–12` frames; auto short-clip override `< 40s`; `<= 600` frames per window, paginating via `--page-ms <ms> [--cursor <ms>]` and `next_cursor`):
   ```bash
   node .agent/tools/video-understand.mjs view --source-ref "<source_ref>" --mode sparse --page-ms 300000 --json
   ```
2. **Zoom (`dense`):** Inspect key actions and UI parameters at `2–24 fps` (pass `--page-ms <ms> [--cursor <ms>]` when paging dense windows):
   ```bash
   node .agent/tools/video-understand.mjs view \
     --source-ref "<source_ref>" \
     --mode dense --start "03:45" --end "04:15" --fps 6 --extract-frames --json
   ```
3. **Multimodal Read:**
   - **Native `.mp4` runtimes:** Open `clip_slice_path` (`<= 85 MB`) via `read_file` with `VideoOptions` (`ContentLayers: ["frames", "audio", "transcript"]`).
   - **Image + text runtimes:** Open `contact_sheet_path` / `frame_paths[]` alongside `transcript_excerpt[]` and `audio_state`.

### Stage 4 — Timestamped `[MM:SS–MM:SS]` Evidence Table
Emit a clean separation table ready for 8-part `references/<topic>.md` guides ([`task-workflow-research.md`](task-workflow-research.md)):

| Window `[MM:SS–MM:SS]` | Confirmed Visual (Viewport / UI / Motion) | Confirmed Audio / Transcript | Unverified / `AUDIO_UNREAD` |
|---|---|---|---|
| `[03:45–04:02]` | Modifier stack order & gizmo axis | Spoken parameter & rationale | `AUDIO_UNREAD` if `HAS_ACTIVE_AUDIO` lacks transcript and audio was not consumed |

Never infer spoken numbers when a cell belongs in `Unverified / AUDIO_UNREAD`.

---

## Playbook B — 3-Step On-Demand Motion, Turntable & Clip QA

Use when auditing local `.mp4`/`.webm` turntables, deformation/rig tests, animation loops, or gameplay feel captures.

### Step 1 — Register Clip via `metadata`
```bash
node .agent/tools/video-understand.mjs metadata --input "<path/to/clip.mp4>" --json
```
Lock `source_ref`, `fps`, `duration_ms`, `frame_count`, dimensions, and `audio_state` (`HAS_ACTIVE_AUDIO | MOSTLY_SILENT | NO_AUDIO_TRACK | NOT_ASSESSED`).

### Step 2 — Run Deterministic `motion-measure` Scan
```bash
node .agent/tools/video-understand.mjs motion-measure \
  --source-ref "<source_ref>" \
  --profile <general|turntable|rig-test|loop|gameplay> \
  --json
```
- Evaluates frame-to-frame `MAD` and `p95` deltas across four anomaly axes: `frozen_spans`, `pop_spikes` (`> threshold * median_delta`), `loop_seam_delta` (end-to-start seam jump), and `foreground_coverage` stability, emitting `verdict` (`CLEAN_MOTION | ANOMALY_FLAGGED | NOT_ASSESSED`) + side-by-side `anomaly_pair_*.png`.
- Corrupt or `< 2`-frame clips return `NOT_ASSESSED` (never a false pass). Never pass `--ignore-rect` on production clips without explicit coordinate justification.

### Step 3 — Dense Multimodal Inspection & QA Verdict (`Author != Judge`)
1. When evaluating deliverables, inspect in a fresh reviewer session (`qa` or `art-qa`, `Author != Judge`).
2. Open every emitted `anomaly_pair_*.png` and run `view --source-ref "<source_ref>" --mode dense --start <t0> --end <t1> --fps 12 --extract-frames --json` around flagged timestamps to distinguish true defects (rig pops, IK flips, gimbal snaps, loop seams, dropped-frame freezes) from intentional artistic timing (combat hitstop, anticipation holds, stepped poses).
3. Report final verdict (`PASS | CONCERN | FAIL | NOT_ASSESSED`) with exact `[MM:SS.mmm]` / frame citations, and run `node .agent/tools/video-understand.mjs cache prune --json` when scratch slices are no longer needed.
