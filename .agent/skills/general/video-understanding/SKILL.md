---
name: video-understanding
version: "1.1.0"
released: "2027-01-02"
description: >
  Learn a technical workflow from a local video or targeted tutorial window with verified frame
  timestamps, readable UI details, audio, and caption evidence. Use for tool, rigging, shader,
  animation, and gameplay techniques, or optional motion measurements for clip QA.
  Not for static asset grading or live web-app debugging.
---

# Technical Tutorial Study from Video

Use `node .agent/tools/video-understand.mjs` and the runtime's readers for local media files. Pair with the [video research workflow](../../../workflows/video-research-and-motion-qa.md). The goal is a method someone can reproduce, with enough evidence to tell which details still need a check.

## Reach the Relevant Moment

1. Run `info --json` to check dependencies. Local study works in `DEGRADED` when only `yt-dlp` is missing and `ffmpeg` and `ffprobe` are available.
2. For local media, run `metadata --input <path> --json` once. For a remote tutorial, use `prefilter --url <url> [--query <keywords>] --json` to find chapters and caption hits with zero video bytes, then `fetch --url <url> --window <MM:SS-MM:SS> --json`. Use narrow windows, with a window required for sources over 20 minutes unless full download is authorized. Fetch targets up to 720p and 85 MB per slice.
3. Reuse the returned `source_ref`. Give readers the generated local paths. If `view` or `motion-measure` returns `SOURCE_CHANGED`, register the current file with `metadata` before further inspection.
4. When the requested action's times are known, go straight to the narrow window. Use `view --mode sparse` for navigation if the time is unknown. A default sparse window of 40 seconds or longer targets 8–12 frames at up to 0.2 fps. Short windows use the auto short-clip override.

## Recover the Details

- Run `view --source-ref <ref> --mode dense --start <time> --end <time> --fps <n> --json`. Use a few frames per second for ordinary actions and up to 60 fps for brief, fast gestures. There are at most 600 requested frames per page. Set `--page-ms <ms>` and pass the returned `next_cursor` as `--cursor` until the needed evidence is covered.
- `--start` and `--end` use the absolute source clock, even for a fetched window. Pages include their start and exclude their end. Cite `sampled_timestamps_ms`, the actual decoded frame presentation times rounded to milliseconds. A fetched window uses cached-media time plus its source offset. Transcoding can retime the frames, so precision claims about the original need direct source evidence.
- The stamped `contact_sheet_path` helps locate actions. `--extract-frames` adds clean individual PNGs in `frame_paths`. For small UI, use `--crop x,y,w,h` in integer source pixels before scaling and `--resolution <width>` up to 2048 pixels without upscaling. Compare a tight crop for legibility with a wider view for context.
- The default `view` makes a local MP4 at `clip_slice_path` for synchronized playback. Use `--frames-only` to skip that MP4 or `--audio-only` to skip frames and export the interval at `audio_path` (null if the source has no audio track). Each mode retains `transcript_excerpt`. Use an available local video, image, or audio reader to inspect evidence directly.

## Record Evidence and a Testable Method

Record one entry per meaningful action. Keep the source title, URL or path, duration, and app/version if known with the timestamped method so it can be revisited after cache eviction. Cite the exact frame, audio span, or caption cue supporting each claim.

| Field | Record |
|---|---|
| Before | App/version if known, selected object or panel, mode, setup and prerequisites. |
| Action and values | Ordered operations, visible menu path or control, and readable values with units. Mark obscured UI, unobserved shortcuts, and ambiguous values unknown. |
| After | Visible or audible change and the state to compare during reproduction. |
| Reason | Instructor-stated rationale with its evidence, or explicitly labeled inference. |
| Transfer | Dependencies and conditions to check in the target setup. Mark transfer untested until reproduced there. |
| Evidence and unknowns | `source_ref`, precise times, frame or cue references, evidence kind, and remaining questions. |
| Minimal reproduction | The smallest setup and steps to repeat, the expected observable result, and actual validation status. |

Keep visually confirmed actions and values, directly heard statements, and caption text in distinct evidence fields. Cite the `caption_provenance` kind and language from `view`. Remote transcripts record `human_cc` or `auto_cc` with the downloaded track's language key. Local sidecars use `local_unknown`, and older evidence may have unknown provenance. `prefilter` can show a `caption_request` even when `caption_status` shows `download_failed` or `not_requested`. An audio export starts with `audio_consumption_status: AUDIO_UNREAD`. Keep `AUDIO_UNREAD` whenever an existing track was not heard, including when captions are available. `audio_state` reports a probe (`HAS_ACTIVE_AUDIO`, `MOSTLY_SILENT`, `NO_AUDIO_TRACK`, or `NOT_ASSESSED`). Record unheard or unclear words as unknown.

## Optional Motion QA

Use `motion-measure --source-ref <ref> --profile <general|turntable|rig-test|loop|gameplay>` when clip QA is requested. Review the emitted anomaly pairs and dense frames around the reported times. `CLEAN_MOTION` describes the mechanical scan only. An independent reviewer evaluates the clip against its QA criteria.

## Gotchas

- Cite the actual decoded timestamps from `sampled_timestamps_ms`. A requested sample time can fall between frames, especially in variable-frame-rate footage.
- Check exact values in the applied UI state. An auto-caption or a briefly hovered control can describe a different value from the one applied.
- Keep version dependencies and reproduction status with each method. A demonstrated result may depend on defaults or add-ons absent in the target setup.
