---
name: video-research-and-motion-qa
version: "1.1.0"
released: "2027-01-02"
description: >
  Opt-in workflow for learning and reproducing technical video demonstrations with timestamped
  visual, audio, and caption evidence. Includes optional independent motion QA for local clips.
---

# Study a Technical Tutorial

Use this with the [video-understanding skill](../skills/general/video-understanding/SKILL.md) for viewport techniques, shader graphs, rigging, timelines, gameplay timing, or technical talks. Start with the question the video should answer and the task a learner should be able to repeat. Use written docs or project guides to check tool names, terms, and version-specific behavior as needed.

## 1. Register the Source and Find the Action

Run `node .agent/tools/video-understand.mjs info --json`. A missing `yt-dlp` can return `DEGRADED` while local study remains available with `ffmpeg` and `ffprobe`.

```sh
node .agent/tools/video-understand.mjs metadata --input "<local-file.mp4>" --json
node .agent/tools/video-understand.mjs prefilter --url "<remote-url>" --query "<control or technique>" --json
node .agent/tools/video-understand.mjs fetch --url "<remote-url>" --window "03:10-05:40" --json
```

Use the first command for a local file. For a remote source, use the latter two to locate chapters and caption cues with zero video bytes during `prefilter`, then cache the relevant footage. Fetch targets 720p or less and at most 85 MB per slice. For sources over 20 minutes a fetch window is required unless full download is authorized. For browser research, follow the [dedicated-tab protocol](../skills/general/cli-bridge/SKILL.md).

If an oversized variable-frame-rate source cannot be split safely, use a narrower `--window` or register a local copy with `metadata`.

Keep the returned `source_ref` and only open local artifact paths in readers. If the registered file changes and the tool returns `SOURCE_CHANGED`, register the current file before proceeding.

If you already know the time of the demonstration, start with a targeted view. For an unknown time, use chapter or caption hits or scan with `view --source-ref <ref> --mode sparse --json` to find the setup, the action, and the outcome. For long tutorials, select chapters and windows by learning goal and report which sections you inspected.

## 2. Review the Action and Its Result

Read the frames immediately before and after each edit as well as the frames where it happens. Inspect the UI, the relevant input when visible, and what changes. The examples below reuse the same absolute source time range from a fetched window.

```sh
node .agent/tools/video-understand.mjs view --source-ref "<ref>" --mode dense --start "03:45" --end "03:49" --fps 12 --extract-frames --json
node .agent/tools/video-understand.mjs view --source-ref "<ref>" --mode dense --start "03:45" --end "03:49" --fps 12 --crop "80,50,560,230" --resolution 560 --extract-frames --frames-only --json
node .agent/tools/video-understand.mjs view --source-ref "<ref>" --start "03:45" --end "03:49" --audio-only --json
```

- Open `clip_slice_path` for synchronized playback when the runtime supports it. Use the stamped `contact_sheet_path` and clean `frame_paths` for visual details. A crop uses unrotated encoded pixel coordinates `x,y,w,h` before resizing. Choose an output width up to 2048, bounded by available pixels.
- `--frames-only` skips the MP4. `--audio-only` skips frames and returns `audio_path` (null for a source without audio). Open it with a local audio reader if available. Keep `transcript_excerpt` as a reference.
- Increase dense sampling up to 60 fps for quick menus or transitions. At most 600 frames can be requested per page. Set `--page-ms` and continue with `--cursor` set to `next_cursor`. A timestamp at a page boundary belongs to the page beginning there.
- Cite `sampled_timestamps_ms` for the decoded frames. These are actual presentation timestamps rounded to milliseconds. For fetched media, they use cached-media presentation time plus the source window offset. Transcoding can shift individual frames relative to the upstream original.

## 3. Write the Reproducible Method

Fill in one record per demonstrated step and link its supporting frame paths or cue times. Group meaningful edits in the order needed to repeat the method. Keep the title, source URL or path, duration, known app/version, and source timestamps with the written steps so the method remains usable after cache eviction.

| Field | Notes for each step |
|---|---|
| Before | Starting state and version if known, selected item, mode, prerequisites. |
| Action and values | Control or command, operation order, exact readable values and units. Leave hidden shortcuts or unreadable values unknown. |
| After | What changed and which state or output to compare. |
| Reason | Stated rationale with a heard or caption citation, or an explicitly labeled inference. |
| Transfer | Conditions this depends on. Label untested applications as untested. |
| Evidence and unknowns | `source_ref`, `MM:SS.mmm` or a time range, frame or cue, evidence kind and remaining gaps. |
| Reproduction and validation | Minimal setup and steps, one check with an observable outcome, and the result if tested. Mark validation pending if it could not be run. |

Record the evidence kind for each claim.

- **Visual** covers what the frames show, including visible control labels, shortcut overlays, values, and changes.
- **Heard** covers statements directly heard from the clip or extracted audio.
- **Caption** covers text from a timed cue. Record the `caption_provenance` kind and language and check `caption_status` for availability. A `caption_request` records the selected remote track, which may still have a failed download. Local sidecars use `local_unknown`. Mark unclear or conflicting values for verification.
- **`AUDIO_UNREAD`** applies when an audio track exists and was not heard, even when there are captions. Record `NO_AUDIO_TRACK` for a source with no track. Use probe states only as clues about the track.

If a value or action is unclear, recheck the adjacent frames or a smaller crop, listen to the matching audio span if possible, or leave the gap explicit. If a caption says `0.35` and the applied UI field reads `0.375`, record both with their evidence and identify `0.375` as the applied value. Leave the cause of the discrepancy unknown unless the evidence explains it. Validation in a different setup needs its own recorded result.

## Optional Motion Review

1. Register the local clip with `metadata`. Run `motion-measure --source-ref <ref> --profile <general|turntable|rig-test|loop|gameplay> --json` to flag freezes, pops, or loop seams and measure foreground coverage. Document the exact coordinates and reason for any `--ignore-rect` used on a non-diegetic overlay.
2. Open emitted `anomaly_pair_*.png` files and inspect nearby dense frames. Use the observed poses, intent, and timing to distinguish intentional holds from unplanned freezes or pops.
3. Have an independent reviewer report `PASS | CONCERN | FAIL | NOT_ASSESSED` against the task criteria with frame and source-time evidence. `CLEAN_MOTION` means the mechanical scan found no flagged pattern under its profile. Use `cache status --json` and `cache prune --json` for cache maintenance (default 4 GB and five days).
