#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  MOTION_PROFILES,
  composeAnomalyPairRgba,
  composeContactSheetRgba,
  createMotionAccumulator,
  encodeRgb24FramePng,
  formatTimestampMs,
  parseAudioFilterStderr,
  parseIgnoreRect,
  parseRationalFps,
  parseSubtitlesToTranscript,
  parseTimestampMs,
  parseWindowSpec,
  renderMockFrameRgb24,
  validateTargetUrl
} from './lib/video-metrics.mjs';

export const SOURCE_REF_RE = /^(?:[a-f0-9]{16}|[a-f0-9]{64})$/;
export const DEFAULT_TTL_DAYS = 5;
export const DEFAULT_MAX_GB = 4;
export const DEFAULT_MAX_SLICE_MB = 85;
export const DEFAULT_MAX_HEIGHT = 720;
export const MAX_UNWINDOWED_DURATION_SEC = 1200;
export const MAX_VIEW_FRAMES = 600;
const DEFAULT_VIDEO_BIN_DIR = 'D:/tools/video-bin';

const USAGE = `Usage:
  node video-understand.mjs <subcommand> [options]

Subcommands:
  info (alias: doctor)   Check media binaries and cache health
  mock-media             Generate deterministic synthetic test video + groundTruth
  prefilter              Zero-video-byte URL/search metadata, chapter & subtitle scan
  fetch                  Download or slice media into managed cache (<= 4GB, 5d TTL)
  metadata               Probe local media FPS, frame count, audio activity & register source_ref
  view                   Extract synchronized sub-clip, timestamped contact sheet & transcript slice
  motion-measure         Measure MAD/p95 motion anomalies (pop, freeze, loop-seam) & export frame pairs
  cache <status|prune>   Inspect or prune cache using TTL-before-LRU policy

Global Options:
  --bin-dir <dir>        Authoritative binary directory override (disables fallback)
  --cache-dir <dir>      Cache directory override (default: STUDIO_VIDEO_CACHE_DIR or .cache/video-understand)
  --json                 Emit structured JSON output
  --help, -h             Show usage information
`;

export class StudioCliError extends Error {
  constructor(errorCode, message, exitCode = 1, details = {}) {
    super(message);
    this.name = 'StudioCliError';
    this.errorCode = errorCode;
    this.exitCode = exitCode;
    this.details = details;
  }
}

export function resolveWorkspace(env = process.env) {
  if (env.STUDIO_WORKSPACE && String(env.STUDIO_WORKSPACE).trim()) {
    return path.resolve(env.STUDIO_WORKSPACE);
  }
  return path.resolve(import.meta.dirname, '..', '..');
}

export function resolveCacheRootPath(cliCacheDir, env = process.env) {
  if (cliCacheDir !== undefined && String(cliCacheDir).trim()) {
    return path.resolve(String(cliCacheDir));
  }
  if (Object.prototype.hasOwnProperty.call(env, 'STUDIO_VIDEO_CACHE_DIR') && String(env.STUDIO_VIDEO_CACHE_DIR).trim()) {
    return path.resolve(String(env.STUDIO_VIDEO_CACHE_DIR));
  }
  return path.join(resolveWorkspace(env), '.cache', 'video-understand');
}

export function ensureCacheRoot(cliCacheDir, env = process.env) {
  const target = resolveCacheRootPath(cliCacheDir, env);
  fs.mkdirSync(target, { recursive: true });
  return fs.realpathSync(target);
}

// Validate lowercase 16- or 64-hex source_ref identifier strictly.
export function assertValidSourceRef(sourceRef) {
  if (typeof sourceRef !== 'string' || !SOURCE_REF_RE.test(sourceRef)) {
    throw new StudioCliError(
      'INVALID_SOURCE_REF',
      `Invalid --source-ref '${sourceRef ?? ''}' (expected 16 or 64 lowercase hex characters).`,
      1
    );
  }
  return sourceRef;
}

// Enforce realpath + relative containment inside realCacheRoot blocking traversal and symlink escapes.
export function assertCacheContained(realCacheRoot, targetPath, allowRoot = false) {
  const resolvedRoot = path.resolve(realCacheRoot);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel === '') {
    if (!allowRoot) {
      throw new StudioCliError('PATH_CONTAINMENT_VIOLATION', 'Target resolves to cache root itself.', 1);
    }
    return resolvedTarget;
  }
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new StudioCliError('PATH_CONTAINMENT_VIOLATION', `Path escapes cache root: ${targetPath}`, 1);
  }

  const chain = [];
  let cur = resolvedTarget;
  while (cur && cur !== resolvedRoot) {
    chain.push(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  chain.reverse();

  for (const segmentPath of chain) {
    const lst = fs.lstatSync(segmentPath, { throwIfNoEntry: false });
    if (!lst) continue;
    if (lst.isSymbolicLink()) {
      throw new StudioCliError('PATH_CONTAINMENT_VIOLATION', `Symlink inside cache root is forbidden: ${segmentPath}`, 1);
    }
    const realSeg = fs.realpathSync(segmentPath);
    const realRel = path.relative(resolvedRoot, realSeg);
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new StudioCliError('PATH_CONTAINMENT_VIOLATION', `Realpath escapes cache root: ${segmentPath}`, 1);
    }
  }
  return resolvedTarget;
}

function findExecutableInDir(dirPath, baseName) {
  if (!dirPath) return null;
  let st;
  try {
    st = fs.statSync(dirPath);
  } catch {
    return null;
  }
  if (!st.isDirectory()) return null;
  const candidates = process.platform === 'win32'
    ? [`${baseName}.exe`, baseName]
    : [baseName, `${baseName}.exe`];
  for (const name of candidates) {
    const full = path.join(dirPath, name);
    const fst = fs.statSync(full, { throwIfNoEntry: false });
    if (fst && fst.isFile()) return path.resolve(full);
  }
  return null;
}

function probeBinaryVersion(binPath, versionFlag) {
  if (!binPath) return { found: false, path: null, version: null };
  const res = spawnSync(binPath, [versionFlag], {
    shell: false,
    encoding: 'utf8',
    timeout: 8000,
    windowsHide: true
  });
  if (res.error || res.status !== 0) {
    return { found: false, path: null, version: null };
  }
  const firstLine = String(res.stdout || res.stderr || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .find(Boolean) || 'unknown';
  return { found: true, path: binPath, version: firstLine };
}

// Resolve yt-dlp, ffmpeg, ffprobe with strict zero-fallback when --bin-dir or STUDIO_VIDEO_BIN_DIR is set.
export function resolveBinaries(cliBinDir, env = process.env, { probeVersion = false } = {}) {
  const hasCliOverride = cliBinDir !== undefined;
  const hasEnvOverride = Object.prototype.hasOwnProperty.call(env, 'STUDIO_VIDEO_BIN_DIR');
  const overrideActive = hasCliOverride || hasEnvOverride;
  let searchDirs = [];
  if (overrideActive) {
    const rawDir = hasCliOverride ? String(cliBinDir) : String(env.STUDIO_VIDEO_BIN_DIR);
    if (rawDir.trim().length > 0) {
      const resolvedOverride = path.resolve(rawDir);
      const st = fs.statSync(resolvedOverride, { throwIfNoEntry: false });
      if (st && st.isDirectory()) searchDirs = [resolvedOverride];
    }
  } else {
    const pathEntries = String(env.PATH || '').split(path.delimiter).map(s => s.trim()).filter(Boolean);
    searchDirs = [DEFAULT_VIDEO_BIN_DIR, ...pathEntries];
  }

  const specs = [
    { key: 'yt_dlp', bin: 'yt-dlp', flag: '--version' },
    { key: 'ffmpeg', bin: 'ffmpeg', flag: '-version' },
    { key: 'ffprobe', bin: 'ffprobe', flag: '-version' }
  ];
  const binaries = {};
  for (const spec of specs) {
    let matchedPath = null;
    for (const dir of searchDirs) {
      const foundPath = findExecutableInDir(dir, spec.bin);
      if (foundPath) {
        matchedPath = foundPath;
        break;
      }
    }
    if (!matchedPath) {
      binaries[spec.key] = { found: false, path: null, version: null };
    } else if (probeVersion) {
      binaries[spec.key] = probeBinaryVersion(matchedPath, spec.flag);
    } else {
      binaries[spec.key] = { found: true, path: matchedPath, version: null };
    }
  }
  return { overrideActive, binaries };
}

function requireBinary(binaries, key, label) {
  const info = binaries[key];
  if (!info || !info.found || !info.path) {
    throw new StudioCliError('MISSING_BINARY', `Required executable '${label}' was not found in configured binary path.`, 1);
  }
  return info.path;
}

function sleepSyncMs(ms) {
  if (ms <= 0) return;
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

export function readManifest(realCacheRoot) {
  const manifestPath = assertCacheContained(realCacheRoot, path.join(realCacheRoot, 'manifest.json'));
  if (!fs.existsSync(manifestPath)) {
    return { schema_version: 1, updated_at: new Date().toISOString(), entries: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || typeof parsed.entries !== 'object' || parsed.entries === null) {
      return { schema_version: 1, updated_at: new Date().toISOString(), entries: {} };
    }
    return {
      schema_version: 1,
      updated_at: parsed.updated_at || new Date().toISOString(),
      entries: parsed.entries
    };
  } catch {
    return { schema_version: 1, updated_at: new Date().toISOString(), entries: {} };
  }
}

// Atomically write manifest.json using .tmp.<pid>.<nonce> + renameSync with Windows EPERM/EBUSY retry.
export function writeManifestAtomic(realCacheRoot, manifest) {
  const manifestPath = assertCacheContained(realCacheRoot, path.join(realCacheRoot, 'manifest.json'));
  const payload = {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    entries: manifest.entries || {}
  };
  const nonce = crypto.randomBytes(6).toString('hex');
  const tmpPath = assertCacheContained(realCacheRoot, `${manifestPath}.tmp.${process.pid}.${nonce}`);
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  let lastErr = null;
  try {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        fs.renameSync(tmpPath, manifestPath);
        return payload;
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES') && attempt < 5) {
          sleepSyncMs(15 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error('Failed atomic manifest rename.');
  } finally {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore cleanup race */ }
    }
  }
}

function computeContainedDirBytes(realCacheRoot, dirPath) {
  const safeDir = assertCacheContained(realCacheRoot, dirPath);
  if (!fs.existsSync(safeDir)) return 0;
  let total = 0;
  for (const d of fs.readdirSync(safeDir, { withFileTypes: true })) {
    const child = assertCacheContained(realCacheRoot, path.join(safeDir, d.name));
    if (d.isDirectory()) total += computeContainedDirBytes(realCacheRoot, child);
    else if (d.isFile()) total += fs.statSync(child).size;
  }
  return total;
}

function removeContainedDir(realCacheRoot, dirPath) {
  const safeDir = assertCacheContained(realCacheRoot, dirPath);
  if (fs.existsSync(safeDir)) {
    computeContainedDirBytes(realCacheRoot, safeDir);
    fs.rmSync(safeDir, { recursive: true, force: true });
  }
}

// Execute deterministic TTL-before-LRU cache eviction while protecting the active source_ref.
export function pruneCache(realCacheRoot, opts = {}) {
  const {
    maxBytes = DEFAULT_MAX_GB * 1_000_000_000,
    ttlMs = DEFAULT_TTL_DAYS * 86_400_000,
    nowMs = Date.now(),
    protectedRef = null,
    targetRef = null,
    all = false,
    dryRun = false
  } = opts;
  if (targetRef !== null && targetRef !== undefined) assertValidSourceRef(targetRef);
  if (protectedRef !== null && protectedRef !== undefined) assertValidSourceRef(protectedRef);

  const manifest = readManifest(realCacheRoot);
  const items = [];
  for (const [ref, entry] of Object.entries(manifest.entries)) {
    if (!SOURCE_REF_RE.test(ref)) continue;
    const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, ref));
    const bytes = computeContainedDirBytes(realCacheRoot, entryDir);
    entry.cache_bytes = bytes;
    const createdAt = Number.isFinite(Number(entry.created_at)) ? Number(entry.created_at) : nowMs;
    const lastAccessedAt = Number.isFinite(Number(entry.last_accessed_at)) ? Number(entry.last_accessed_at) : createdAt;
    items.push({ ref, entry, entryDir, bytes, createdAt, lastAccessedAt });
  }

  let remainingBytes = items.reduce((acc, it) => acc + it.bytes, 0);
  const evicted = [];
  const evictedSet = new Set();

  const evictItem = (it, reason) => {
    if (evictedSet.has(it.ref)) return;
    evictedSet.add(it.ref);
    if (!dryRun) {
      removeContainedDir(realCacheRoot, it.entryDir);
      delete manifest.entries[it.ref];
    }
    remainingBytes = Math.max(0, remainingBytes - it.bytes);
    evicted.push({ source_ref: it.ref, bytes: it.bytes, reason });
  };

  if (targetRef) {
    const found = items.find(it => it.ref === targetRef);
    if (found && found.ref !== protectedRef) {
      evictItem(found, 'targeted');
    } else if (!found) {
      const orphanDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, targetRef));
      if (fs.existsSync(orphanDir)) {
        const orphanBytes = computeContainedDirBytes(realCacheRoot, orphanDir);
        if (!dryRun) removeContainedDir(realCacheRoot, orphanDir);
        evicted.push({ source_ref: targetRef, bytes: orphanBytes, reason: 'targeted' });
      }
    }
  } else if (all) {
    const sortedAll = [...items].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt || a.ref.localeCompare(b.ref));
    for (const it of sortedAll) {
      if (it.ref === protectedRef) continue;
      evictItem(it, 'all');
    }
  } else {
    const expired = items
      .filter(it => it.ref !== protectedRef && (nowMs - Math.min(it.createdAt, it.lastAccessedAt)) > ttlMs)
      .sort((a, b) => Math.min(a.createdAt, a.lastAccessedAt) - Math.min(b.createdAt, b.lastAccessedAt) || a.ref.localeCompare(b.ref));
    for (const it of expired) evictItem(it, 'ttl');

    if (remainingBytes > maxBytes) {
      const candidates = items
        .filter(it => !evictedSet.has(it.ref) && it.ref !== protectedRef)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt || a.createdAt - b.createdAt || a.ref.localeCompare(b.ref));
      for (const it of candidates) {
        if (remainingBytes <= maxBytes) break;
        evictItem(it, 'lru');
      }
    }
  }

  if (!dryRun) writeManifestAtomic(realCacheRoot, manifest);
  const freedBytes = evicted.reduce((acc, e) => acc + e.bytes, 0);
  const remainingCount = items.filter(it => !evictedSet.has(it.ref)).length;
  return {
    ok: true,
    action: 'prune',
    dry_run: Boolean(dryRun),
    evicted_count: evicted.length,
    freed_bytes: freedBytes,
    freed_mb: Number((freedBytes / 1_000_000).toFixed(4)),
    evicted,
    remaining_entries: remainingCount,
    remaining_bytes: remainingBytes,
    remaining_mb: Number((remainingBytes / 1_000_000).toFixed(4)),
    max_bytes: maxBytes,
    ttl_days: Number((ttlMs / 86_400_000).toFixed(4))
  };
}

function getCacheSummary(realCacheRoot, maxBytes, ttlDays) {
  const manifest = readManifest(realCacheRoot);
  let totalBytes = 0;
  const entries = [];
  for (const [ref, entry] of Object.entries(manifest.entries)) {
    if (!SOURCE_REF_RE.test(ref)) continue;
    const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, ref));
    const bytes = computeContainedDirBytes(realCacheRoot, entryDir);
    totalBytes += bytes;
    entries.push({
      source_ref: ref,
      created_at: entry.created_at,
      last_accessed_at: entry.last_accessed_at,
      cache_bytes: bytes,
      origin_type: entry.origin_type || 'local',
      media_path: entry.media_path || null
    });
  }
  entries.sort((a, b) => (a.last_accessed_at || 0) - (b.last_accessed_at || 0));
  return {
    root: realCacheRoot,
    entries_count: entries.length,
    total_bytes: totalBytes,
    total_mb: Number((totalBytes / 1_000_000).toFixed(4)),
    max_bytes: maxBytes,
    ttl_days: ttlDays,
    entries
  };
}

function hashFileSourceRef(filePath, extraSalt = '') {
  const st = fs.statSync(filePath);
  const hash = crypto.createHash('sha256');
  if (extraSalt) hash.update(extraSalt + '\0', 'utf8');
  if (st.size <= 64 * 1024 * 1024) {
    hash.update(fs.readFileSync(filePath));
  } else {
    const fd = fs.openSync(filePath, 'r');
    try {
      const chunk = Buffer.alloc(1024 * 1024);
      const headRead = fs.readSync(fd, chunk, 0, chunk.length, 0);
      hash.update(chunk.subarray(0, headRead));
      const tailOffset = Math.max(0, st.size - chunk.length);
      const tailRead = fs.readSync(fd, chunk, 0, chunk.length, tailOffset);
      hash.update(chunk.subarray(0, tailRead));
      hash.update(`${st.size}:${st.mtimeMs}`, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
  }
  return hash.digest('hex');
}

function assertSafeInputPath(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim() || rawInput.startsWith('-')) {
    throw new StudioCliError('INVALID_INPUT_PATH', `Invalid --input path '${rawInput ?? ''}'.`, 1);
  }
  const resolved = path.resolve(rawInput);
  const st = fs.statSync(resolved, { throwIfNoEntry: false });
  if (!st || !st.isFile()) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', `Input file not found or not a regular file: ${rawInput}`, 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }
  if (st.size === 0) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', `Input media file is 0 bytes: ${rawInput}`, 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }
  return { resolved, size: st.size };
}

function probeMediaFile(resolvedInput, sizeBytes, ffprobePath, ffmpegPath, { analyzeAudio = true } = {}) {
  const probeRes = spawnSync(
    ffprobePath,
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', '--', resolvedInput],
    { shell: false, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
  );
  if (probeRes.error || probeRes.status !== 0) {
    throw new StudioCliError(
      'CORRUPT_OR_UNREADABLE_MEDIA',
      `ffprobe failed to read media: ${(probeRes.stderr || probeRes.error?.message || 'unreadable container').trim()}`,
      1,
      { audio_state: 'NOT_ASSESSED' }
    );
  }
  let probeJson;
  try {
    probeJson = JSON.parse(probeRes.stdout || '{}');
  } catch {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', 'ffprobe returned malformed JSON.', 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }
  const streams = Array.isArray(probeJson.streams) ? probeJson.streams : [];
  const videoStream = streams.find(s => s && s.codec_type === 'video');
  if (!videoStream) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', 'Media contains no readable video stream.', 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }
  const width = Number(videoStream.width) || 0;
  const height = Number(videoStream.height) || 0;
  if (width <= 0 || height <= 0) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', 'Video stream reports invalid dimensions.', 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }

  const fps = parseRationalFps(videoStream.avg_frame_rate, videoStream.r_frame_rate);
  const streamDurSec = Number(videoStream.duration);
  const formatDurSec = Number(probeJson.format?.duration);
  const videoStreamDurationSec = Number.isFinite(streamDurSec) && streamDurSec > 0 ? streamDurSec : 0;
  let durationSec = videoStreamDurationSec > 0
    ? videoStreamDurationSec
    : (Number.isFinite(formatDurSec) && formatDurSec > 0 ? formatDurSec : 0);

  const rawNbFrames = String(videoStream.nb_frames ?? '').trim();
  let frameCount = 0;
  let frameCountSource = 'container';
  let nbFramesKnown = false;
  if (/^\d+$/.test(rawNbFrames) && Number(rawNbFrames) > 0) {
    frameCount = Number(rawNbFrames);
    nbFramesKnown = true;
  } else {
    const countRes = spawnSync(
      ffprobePath,
      ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'json', '--', resolvedInput],
      { shell: false, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true }
    );
    if (!countRes.error && countRes.status === 0) {
      try {
        const countJson = JSON.parse(countRes.stdout || '{}');
        const readStr = String(countJson.streams?.[0]?.nb_read_frames ?? '').trim();
        if (/^\d+$/.test(readStr) && Number(readStr) > 0) {
          frameCount = Number(readStr);
          frameCountSource = 'counted';
          nbFramesKnown = true;
        }
      } catch { /* fall through to duration estimate */ }
    }
    if (frameCount <= 0 && durationSec > 0 && fps > 0) {
      frameCount = Math.max(1, Math.round(durationSec * fps));
      frameCountSource = 'estimated';
    }
  }

  if (durationSec <= 0 && frameCount > 0 && fps > 0) {
    durationSec = frameCount / fps;
  }
  if (frameCount <= 0 && durationSec <= 0) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', 'Media contains zero readable video frames.', 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }

  const durationMs = Math.max(1, Math.round(durationSec * 1000));
  const audioStream = streams.find(s => s && s.codec_type === 'audio');
  let audioInfo = {
    audio_state: audioStream ? 'NOT_ASSESSED' : 'NO_AUDIO_TRACK',
    active_audio_ratio: audioStream ? null : 0,
    max_volume_db: null,
    mean_volume_db: null
  };

  if (audioStream && analyzeAudio && ffmpegPath) {
    const audioRes = spawnSync(
      ffmpegPath,
      ['-hide_banner', '-nostats', '-i', resolvedInput, '-vn', '-af', 'silencedetect=n=-45dB:d=0.1,volumedetect', '-f', 'null', '-'],
      { shell: false, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
    );
    if (!audioRes.error && audioRes.status === 0) {
      audioInfo = parseAudioFilterStderr(audioRes.stderr || '', durationSec);
    } else {
      audioInfo = { audio_state: 'NOT_ASSESSED', active_audio_ratio: null, max_volume_db: null, mean_volume_db: null };
    }
  }

  return {
    container_format: String(probeJson.format?.format_name || path.extname(resolvedInput).slice(1) || 'unknown'),
    duration_ms: durationMs,
    duration_sec: Number(durationSec.toFixed(4)),
    video_stream_duration_sec: videoStreamDurationSec > 0 ? Number(videoStreamDurationSec.toFixed(4)) : Number(durationSec.toFixed(4)),
    width,
    height,
    fps,
    frame_count: frameCount,
    frame_count_source: frameCountSource,
    nb_frames_known: nbFramesKnown,
    size_bytes: sizeBytes,
    size_mb: Number((sizeBytes / 1_000_000).toFixed(4)),
    has_audio_stream: Boolean(audioStream),
    audio_state: audioInfo.audio_state,
    active_audio_ratio: audioInfo.active_audio_ratio,
    max_volume_db: Number.isFinite(audioInfo.max_volume_db) ? Number(audioInfo.max_volume_db.toFixed(2)) : null
  };
}

function registerMediaInCache(realCacheRoot, sourceRef, entryPatch) {
  assertValidSourceRef(sourceRef);
  const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
  fs.mkdirSync(entryDir, { recursive: true });
  const metaCopyPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'metadata.json'));
  fs.writeFileSync(metaCopyPath, JSON.stringify(entryPatch.metadata, null, 2) + '\n', 'utf8');

  const manifest = readManifest(realCacheRoot);
  const now = Date.now();
  const prev = manifest.entries[sourceRef] || {};
  const updated = {
    source_ref: sourceRef,
    created_at: prev.created_at || now,
    last_accessed_at: now,
    origin_type: entryPatch.origin_type || prev.origin_type || 'local',
    origin: entryPatch.origin || prev.origin || entryPatch.media_path,
    media_path: entryPatch.media_path,
    slice_paths: entryPatch.slice_paths || prev.slice_paths || [entryPatch.media_path],
    transcript_path: entryPatch.transcript_path ?? prev.transcript_path ?? null,
    metadata: entryPatch.metadata,
    cache_bytes: computeContainedDirBytes(realCacheRoot, entryDir)
  };
  manifest.entries[sourceRef] = updated;
  writeManifestAtomic(realCacheRoot, manifest);
  return updated;
}

function touchSourceRefEntry(realCacheRoot, sourceRef) {
  assertValidSourceRef(sourceRef);
  const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
  const manifest = readManifest(realCacheRoot);
  const entry = manifest.entries[sourceRef];
  if (!entry) {
    throw new StudioCliError('SOURCE_REF_NOT_FOUND', `Unknown source_ref '${sourceRef}'. Run metadata or fetch first.`, 1);
  }
  if (entry.media_path) {
    const relMedia = path.relative(realCacheRoot, path.resolve(entry.media_path));
    if (relMedia && !relMedia.startsWith('..') && !path.isAbsolute(relMedia)) {
      assertCacheContained(realCacheRoot, entry.media_path);
    }
  }
  entry.last_accessed_at = Date.now();
  entry.cache_bytes = computeContainedDirBytes(realCacheRoot, entryDir);
  writeManifestAtomic(realCacheRoot, manifest);
  return { entry, entryDir };
}

function runInfoCommand(values) {
  const maxGb = parseNonNegativeNumber(values['max-gb'] ?? DEFAULT_MAX_GB, '--max-gb');
  const ttlDays = parseNonNegativeNumber(values['ttl-days'] ?? DEFAULT_TTL_DAYS, '--ttl-days');
  const maxBytes = Math.round(maxGb * 1_000_000_000);
  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env, { probeVersion: true });
  const cacheSummary = getCacheSummary(realCacheRoot, maxBytes, ttlDays);

  let status = 'MISSING_DEPS';
  if (binaries.yt_dlp.found && binaries.ffmpeg.found && binaries.ffprobe.found) {
    status = 'READY';
  } else if (binaries.ffmpeg.found && binaries.ffprobe.found) {
    status = 'DEGRADED';
  }
  return {
    exitCode: status === 'READY' ? 0 : 1,
    payload: {
      ok: status === 'READY',
      status,
      binaries,
      cache: {
        root: cacheSummary.root,
        entries: cacheSummary.entries_count,
        total_bytes: cacheSummary.total_bytes,
        total_mb: cacheSummary.total_mb,
        max_bytes: maxBytes,
        ttl_days: ttlDays
      }
    }
  };
}

function parseNonNegativeNumber(raw, flagName) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new StudioCliError('CLI_USAGE_ERROR', `Invalid value for ${flagName}: ${raw}`, 2);
  }
  return n;
}

function parsePositiveNumber(raw, flagName) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new StudioCliError('CLI_USAGE_ERROR', `Invalid positive number for ${flagName}: ${raw}`, 2);
  }
  return n;
}

async function runMockMediaCommand(values) {
  const inject = String(values.inject || 'none').trim().toLowerCase();
  const validInjects = ['none', 'pop', 'freeze', 'loop-seam', 'silent', 'no-audio'];
  if (!validInjects.includes(inject)) {
    throw new StudioCliError('CLI_USAGE_ERROR', `Invalid --inject '${inject}' (expected ${validInjects.join('|')}).`, 2);
  }
  const duration = parsePositiveNumber(values.duration ?? '3.0', '--duration');
  const fps = parsePositiveNumber(values.fps ?? '24', '--fps');
  if (duration > 120 || fps > 120) {
    throw new StudioCliError('CLI_USAGE_ERROR', '--duration and --fps must be <= 120 for mock-media.', 2);
  }
  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');
  const ffprobePath = requireBinary(binaries, 'ffprobe', 'ffprobe');

  const outPath = values.out
    ? path.resolve(values.out)
    : assertCacheContained(realCacheRoot, path.join(realCacheRoot, 'mock', `mock_${inject}_${duration}s_${fps}fps.mp4`));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const width = 640;
  const height = 360;
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const actualDuration = totalFrames / fps;
  const halfDur = actualDuration / 2;

  const ffArgs = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0'
  ];
  if (inject === 'no-audio') {
    ffArgs.push('-an');
  } else if (inject === 'silent') {
    ffArgs.push(
      '-f', 'lavfi', '-t', actualDuration.toFixed(6), '-i', 'anullsrc=r=44100:cl=mono',
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:a', 'aac', '-b:a', '96k'
    );
  } else {
    ffArgs.push(
      '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${halfDur.toFixed(6)}`,
      '-f', 'lavfi', '-i', `sine=frequency=880:sample_rate=44100:duration=${halfDur.toFixed(6)}`,
      '-filter_complex', '[1:a][2:a]concat=n=2:v=0:a=1,volume=0.5[aout]',
      '-map', '0:v:0', '-map', '[aout]',
      '-c:a', 'aac', '-b:a', '128k'
    );
  }
  ffArgs.push(
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', '-g', '12',
    '-movflags', '+faststart', '--', outPath
  );

  await new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ffArgs, {
      shell: false,
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true
    });
    let stderrText = '';
    let stdinBroken = false;
    child.stderr.on('data', chunk => { stderrText += chunk.toString('utf8'); });
    child.on('error', err => reject(new StudioCliError('FFMPEG_EXEC_ERROR', err.message, 1)));
    child.stdin.on('error', err => {
      stdinBroken = true;
      if (err && err.code !== 'EPIPE' && err.code !== 'EOF') {
        reject(new StudioCliError('FFMPEG_PIPE_ERROR', err.message, 1));
      }
    });

    const pumpFrames = async () => {
      for (let i = 0; i < totalFrames; i++) {
        if (stdinBroken || child.stdin.destroyed) break;
        const rgb = renderMockFrameRgb24(i, totalFrames, fps, inject, width, height);
        const canContinue = child.stdin.write(rgb);
        if (!canContinue && !stdinBroken) {
          await new Promise(resDrain => child.stdin.once('drain', resDrain));
        }
      }
      if (!child.stdin.destroyed) child.stdin.end();
    };

    child.on('close', code => {
      if (code !== 0) {
        reject(new StudioCliError('FFMPEG_ENCODE_FAILED', `mock-media encode failed (exit ${code}): ${stderrText.trim()}`, 1));
      } else {
        resolve();
      }
    });

    pumpFrames().catch(reject);
  });

  const st = fs.statSync(outPath);
  const metadata = probeMediaFile(outPath, st.size, ffprobePath, ffmpegPath);
  const sourceRef = hashFileSourceRef(outPath, `mock:${inject}`);
  registerMediaInCache(realCacheRoot, sourceRef, {
    origin_type: 'mock',
    origin: `mock-media:${inject}`,
    media_path: outPath,
    metadata
  });

  const popFrame = totalFrames === 72 ? 36 : Math.max(1, Math.floor(totalFrames / 2));
  const freezeStart = totalFrames >= 55 ? 48 : Math.max(1, Math.floor(totalFrames * 0.5));
  const freezeEnd = totalFrames >= 55 ? 53 : Math.min(totalFrames - 1, freezeStart + 5);
  const groundTruth = {
    inject,
    width,
    height,
    fps,
    duration_sec: Number(actualDuration.toFixed(4)),
    frame_count: totalFrames,
    audio_switch_ms: inject === 'no-audio' || inject === 'silent' ? null : Math.round(halfDur * 1000),
    expected_audio_state: inject === 'no-audio'
      ? 'NO_AUDIO_TRACK'
      : (inject === 'silent' ? 'MOSTLY_SILENT' : 'HAS_ACTIVE_AUDIO'),
    expected_verdict: ['pop', 'freeze', 'loop-seam'].includes(inject) ? 'ANOMALY_FLAGGED' : 'CLEAN_MOTION',
    pop_transition: inject === 'pop' && totalFrames >= 3
      ? { from_frame: popFrame - 1, to_frame: popFrame, timestamp_ms: Math.round((popFrame * 1000) / fps) }
      : null,
    frozen_span: inject === 'freeze' && (freezeEnd - freezeStart) >= 3
      ? { start_frame: freezeStart, end_frame: freezeEnd }
      : null,
    loop_seam_defect: inject === 'loop-seam'
  };

  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: sourceRef,
      path: outPath,
      metadata,
      groundTruth
    }
  };
}

function detectSubtitleStatus(ytInfo) {
  const hasMapEntries = obj => obj && typeof obj === 'object' && Object.keys(obj).some(k => k !== 'live_chat' && Array.isArray(obj[k]) && obj[k].length > 0);
  if (hasMapEntries(ytInfo?.subtitles)) return 'human_cc';
  if (hasMapEntries(ytInfo?.automatic_captions)) return 'auto_cc';
  return 'none';
}

function runPrefilterCommand(values) {
  if (values.url === undefined) {
    throw new StudioCliError('CLI_USAGE_ERROR', 'prefilter requires --url <url|ytsearchN:query>.', 2);
  }
  const urlCheck = validateTargetUrl(values.url, true);
  if (!urlCheck.ok) {
    throw new StudioCliError('INVALID_URL', urlCheck.reason, 1);
  }
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ytDlpPath = requireBinary(binaries, 'yt_dlp', 'yt-dlp');

  const metaRes = spawnSync(
    ytDlpPath,
    ['--no-playlist', '--dump-single-json', '--skip-download', '--', urlCheck.target],
    { shell: false, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true }
  );
  if (metaRes.error || metaRes.status !== 0) {
    throw new StudioCliError(
      'PREFILTER_FAILED',
      `yt-dlp metadata query failed: ${(metaRes.stderr || metaRes.error?.message || 'exit ' + metaRes.status).trim()}`,
      1
    );
  }

  let rawJson;
  try {
    rawJson = JSON.parse(metaRes.stdout || '{}');
  } catch {
    throw new StudioCliError('PREFILTER_FAILED', 'yt-dlp returned invalid JSON payload.', 1);
  }

  const entries = Array.isArray(rawJson.entries) ? rawJson.entries.filter(Boolean) : [];
  const primary = entries.length > 0 ? entries[0] : rawJson;
  const subtitleStatus = detectSubtitleStatus(primary);
  const chapters = Array.isArray(primary.chapters)
    ? primary.chapters.map(ch => ({
      title: String(ch.title || ''),
      start_ms: Math.round(Number(ch.start_time || 0) * 1000),
      end_ms: Math.round(Number(ch.end_time || 0) * 1000)
    }))
    : [];

  let cues = [];
  if (urlCheck.kind === 'url' && subtitleStatus !== 'none') {
    const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-vu-sub-'));
    try {
      const outTpl = path.join(scratchDir, 'sub.%(ext)s');
      spawnSync(
        ytDlpPath,
        [
          '--no-playlist', '--skip-download', '--write-subs', '--write-auto-subs',
          '--sub-langs', 'en.*,vi.*,en,vi', '--sub-format', 'vtt/srt/best',
          '-o', outTpl, '--', urlCheck.target
        ],
        { shell: false, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
      );
      const subFile = fs.readdirSync(scratchDir).find(f => /\.(vtt|srt)$/i.test(f));
      if (subFile) {
        const subText = fs.readFileSync(path.join(scratchDir, subFile), 'utf8');
        cues = parseSubtitlesToTranscript(subText);
      }
    } finally {
      fs.rmSync(scratchDir, { recursive: true, force: true });
    }
  }

  const queryKw = String(values.query || '').trim().toLowerCase();
  const matches = [];
  if (queryKw) {
    for (const ch of chapters) {
      if (ch.title.toLowerCase().includes(queryKw)) {
        matches.push({
          source: 'chapter',
          start_ms: ch.start_ms,
          end_ms: ch.end_ms,
          start_tc: formatTimestampMs(ch.start_ms),
          end_tc: formatTimestampMs(ch.end_ms),
          text: ch.title
        });
      }
    }
    for (const cue of cues) {
      if (cue.text.toLowerCase().includes(queryKw)) {
        matches.push({
          source: 'transcript',
          start_ms: cue.start_ms,
          end_ms: cue.end_ms,
          start_tc: formatTimestampMs(cue.start_ms),
          end_tc: formatTimestampMs(cue.end_ms),
          text: cue.text
        });
      }
    }
  }

  const durationSec = Number(primary.duration) || 0;
  const approxBytes = Number(primary.filesize || primary.filesize_approx || 0);
  const estimatedMb = approxBytes > 0
    ? Number((approxBytes / 1_000_000).toFixed(2))
    : Number(((durationSec * 180_000) / 1_000_000).toFixed(2));

  return {
    exitCode: 0,
    payload: {
      ok: true,
      target: urlCheck.target,
      kind: urlCheck.kind,
      id: primary.id || null,
      title: primary.title || rawJson.title || '',
      duration_sec: durationSec,
      chapters,
      subtitle_status: subtitleStatus,
      transcript_cue_count: cues.length,
      transcript_preview: cues.slice(0, 20),
      matches,
      entries: entries.map(e => ({
        id: e.id || null,
        title: e.title || '',
        url: e.webpage_url || e.url || null,
        duration_sec: Number(e.duration) || 0
      })),
      estimated_size_mb: estimatedMb,
      downloaded_video_bytes: 0
    }
  };
}

function runMetadataCommand(values) {
  if (values.input === undefined) {
    throw new StudioCliError('CLI_USAGE_ERROR', 'metadata requires --input <file>.', 2);
  }
  const { resolved, size } = assertSafeInputPath(values.input);
  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffprobePath = requireBinary(binaries, 'ffprobe', 'ffprobe');
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');

  const metadata = probeMediaFile(resolved, size, ffprobePath, ffmpegPath);
  const sourceRef = hashFileSourceRef(resolved);

  let transcriptPath = null;
  const stem = resolved.slice(0, resolved.length - path.extname(resolved).length);
  for (const ext of ['.vtt', '.srt']) {
    if (fs.existsSync(stem + ext) && fs.statSync(stem + ext).isFile()) {
      const cues = parseSubtitlesToTranscript(fs.readFileSync(stem + ext, 'utf8'));
      const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
      fs.mkdirSync(entryDir, { recursive: true });
      transcriptPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.transcript.json'));
      fs.writeFileSync(transcriptPath, JSON.stringify({ schema_version: 1, cues }, null, 2) + '\n', 'utf8');
      break;
    }
  }

  registerMediaInCache(realCacheRoot, sourceRef, {
    origin_type: 'local',
    origin: resolved,
    media_path: resolved,
    transcript_path: transcriptPath,
    metadata
  });

  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: sourceRef,
      path: resolved,
      transcript_path: transcriptPath,
      ...metadata
    }
  };
}

function sliceLocalMediaSegment(ffmpegPath, srcPath, dstPath, startMs, endMs, maxHeight, srcHeight, hasAudio) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  if (startMs !== null && endMs !== null) {
    args.push('-ss', (startMs / 1000).toFixed(4), '-t', ((endMs - startMs) / 1000).toFixed(4));
  }
  args.push('-i', srcPath);
  if (srcHeight > maxHeight) {
    args.push('-vf', `scale='trunc(oh*a/2)*2':${maxHeight}`);
  }
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p');
  if (hasAudio) {
    args.push('-c:a', 'aac', '-b:a', '128k');
  } else {
    args.push('-an');
  }
  args.push('-movflags', '+faststart', '--', dstPath);
  const res = spawnSync(ffmpegPath, args, { shell: false, encoding: 'utf8', windowsHide: true });
  if (res.error || res.status !== 0) {
    throw new StudioCliError('FETCH_TRANSCODE_FAILED', `ffmpeg slice failed: ${(res.stderr || res.error?.message || '').trim()}`, 1);
  }
}

function runFetchCommand(values) {
  const hasUrl = values.url !== undefined;
  const hasInput = values.input !== undefined;
  if ((hasUrl && hasInput) || (!hasUrl && !hasInput)) {
    throw new StudioCliError('CLI_USAGE_ERROR', 'fetch requires exactly one of --url <url> or --input <file>.', 2);
  }

  let windowSpec = null;
  if (values.window !== undefined) {
    try {
      windowSpec = parseWindowSpec(values.window);
    } catch (err) {
      throw new StudioCliError('INVALID_WINDOW', err.message, 1);
    }
  }

  const maxHeight = Math.round(parsePositiveNumber(values['max-height'] ?? DEFAULT_MAX_HEIGHT, '--max-height'));
  const maxSliceMb = parsePositiveNumber(values['max-slice-mb'] ?? DEFAULT_MAX_SLICE_MB, '--max-slice-mb');
  const maxSliceBytes = Math.round(maxSliceMb * 1_000_000);
  const maxGb = parseNonNegativeNumber(values['max-gb'] ?? DEFAULT_MAX_GB, '--max-gb');
  const ttlDays = parseNonNegativeNumber(values['ttl-days'] ?? DEFAULT_TTL_DAYS, '--ttl-days');
  const maxBytes = Math.round(maxGb * 1_000_000_000);
  const ttlMs = Math.round(ttlDays * 86_400_000);
  const allowFull = Boolean(values['allow-full']);

  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');
  const ffprobePath = requireBinary(binaries, 'ffprobe', 'ffprobe');

  let sourceRef = '';
  let entryDir = '';
  let primaryMediaPath = '';
  let slicePaths = [];
  let transcriptPath = null;
  let originType = hasUrl ? 'url' : 'local';
  let originLabel = '';

  if (hasInput) {
    const { resolved, size } = assertSafeInputPath(values.input);
    originLabel = resolved;
    const srcMeta = probeMediaFile(resolved, size, ffprobePath, ffmpegPath, { analyzeAudio: false });
    if (srcMeta.video_stream_duration_sec > MAX_UNWINDOWED_DURATION_SEC && !windowSpec && !allowFull) {
      throw new StudioCliError(
        'WINDOW_REQUIRED',
        `Source duration ${srcMeta.video_stream_duration_sec}s exceeds ${MAX_UNWINDOWED_DURATION_SEC}s; specify --window MM:SS-MM:SS or --allow-full.`,
        1,
        { duration_sec: srcMeta.video_stream_duration_sec, max_unwindowed_sec: MAX_UNWINDOWED_DURATION_SEC }
      );
    }

    const effStartMs = windowSpec ? windowSpec.startMs : 0;
    const effEndMs = windowSpec ? Math.min(srcMeta.duration_ms, windowSpec.endMs) : srcMeta.duration_ms;
    if (effEndMs <= effStartMs) {
      throw new StudioCliError('INVALID_WINDOW', `Window [${effStartMs}, ${effEndMs}] is outside clip duration (${srcMeta.duration_ms}ms).`, 1);
    }

    const salt = `fetch:${windowSpec ? `${effStartMs}-${effEndMs}` : 'full'}:h${maxHeight}`;
    sourceRef = hashFileSourceRef(resolved, salt);
    entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
    fs.mkdirSync(entryDir, { recursive: true });
    primaryMediaPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.mp4'));

    const canDirectCopy = !windowSpec && srcMeta.height <= maxHeight && size <= maxSliceBytes && /\.mp4$/i.test(resolved);
    if (canDirectCopy) {
      fs.copyFileSync(resolved, primaryMediaPath);
      slicePaths = [primaryMediaPath];
    } else {
      sliceLocalMediaSegment(
        ffmpegPath,
        resolved,
        primaryMediaPath,
        windowSpec ? effStartMs : null,
        windowSpec ? effEndMs : null,
        maxHeight,
        srcMeta.height,
        srcMeta.has_audio_stream
      );
      const outSize = fs.statSync(primaryMediaPath).size;
      if (outSize <= maxSliceBytes) {
        slicePaths = [primaryMediaPath];
      } else {
        const spanMs = effEndMs - effStartMs;
        const partsCount = Math.min(16, Math.max(2, Math.ceil(outSize / Math.max(1, maxSliceBytes * 0.85))));
        if (spanMs >= 2000 && maxSliceBytes >= 65536) {
          fs.rmSync(primaryMediaPath, { force: true });
          const stepMs = Math.ceil(spanMs / partsCount);
          for (let idx = 0; idx < partsCount; idx++) {
            const subStart = effStartMs + idx * stepMs;
            const subEnd = Math.min(effEndMs, subStart + stepMs);
            if (subEnd <= subStart) break;
            const partPath = assertCacheContained(realCacheRoot, path.join(entryDir, `slice_${String(idx).padStart(2, '0')}.mp4`));
            sliceLocalMediaSegment(ffmpegPath, resolved, partPath, subStart, subEnd, maxHeight, srcMeta.height, srcMeta.has_audio_stream);
            slicePaths.push(partPath);
          }
          primaryMediaPath = slicePaths[0];
        } else {
          slicePaths = [primaryMediaPath];
        }
      }
    }
  } else {
    const urlCheck = validateTargetUrl(values.url, false);
    if (!urlCheck.ok) {
      throw new StudioCliError('INVALID_URL', urlCheck.reason, 1);
    }
    originLabel = urlCheck.target;
    const ytDlpPath = requireBinary(binaries, 'yt_dlp', 'yt-dlp');
    const probeRes = spawnSync(
      ytDlpPath,
      ['--no-playlist', '--dump-single-json', '--skip-download', '--', urlCheck.target],
      { shell: false, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true }
    );
    if (probeRes.error || probeRes.status !== 0) {
      throw new StudioCliError('FETCH_PROBE_FAILED', `yt-dlp probe failed: ${(probeRes.stderr || probeRes.error?.message || '').trim()}`, 1);
    }
    let ytInfo = {};
    try {
      ytInfo = JSON.parse(probeRes.stdout || '{}');
    } catch {
      throw new StudioCliError('FETCH_PROBE_FAILED', 'yt-dlp returned malformed JSON during fetch probe.', 1);
    }
    const remoteDurationSec = Number(ytInfo.duration) || 0;
    if (remoteDurationSec > MAX_UNWINDOWED_DURATION_SEC && !windowSpec && !allowFull) {
      throw new StudioCliError(
        'WINDOW_REQUIRED',
        `Remote media duration ${remoteDurationSec}s exceeds ${MAX_UNWINDOWED_DURATION_SEC}s; specify --window MM:SS-MM:SS or --allow-full.`,
        1,
        { duration_sec: remoteDurationSec, max_unwindowed_sec: MAX_UNWINDOWED_DURATION_SEC }
      );
    }

    sourceRef = crypto
      .createHash('sha256')
      .update(`url:${urlCheck.target}:${windowSpec ? `${windowSpec.startMs}-${windowSpec.endMs}` : 'full'}:h${maxHeight}`, 'utf8')
      .digest('hex');
    entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
    fs.mkdirSync(entryDir, { recursive: true });
    const outTpl = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.%(ext)s'));
    const dlArgs = [
      '--no-playlist',
      '--ffmpeg-location', path.dirname(ffmpegPath),
      '-f', `bestvideo[height<=${maxHeight}]+bestaudio/best[height<=${maxHeight}]/best`,
      '--merge-output-format', 'mp4',
      '--write-subs', '--write-auto-subs',
      '--sub-langs', 'en.*,vi.*,en,vi', '--sub-format', 'vtt/srt/best',
      '-o', outTpl
    ];
    if (windowSpec) {
      const sSec = (windowSpec.startMs / 1000).toFixed(3);
      const eSec = (windowSpec.endMs / 1000).toFixed(3);
      dlArgs.push('--download-sections', `*${sSec}-${eSec}`);
    }
    dlArgs.push('--', urlCheck.target);
    const dlRes = spawnSync(ytDlpPath, dlArgs, {
      shell: false,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true
    });
    if (dlRes.error || dlRes.status !== 0) {
      throw new StudioCliError('FETCH_DOWNLOAD_FAILED', `yt-dlp download failed: ${(dlRes.stderr || dlRes.error?.message || '').trim()}`, 1);
    }
    const dirFiles = fs.readdirSync(entryDir);
    const mediaFile = dirFiles.find(f => /\.(mp4|webm|mkv|mov)$/i.test(f));
    if (!mediaFile) {
      throw new StudioCliError('FETCH_DOWNLOAD_FAILED', 'yt-dlp exited 0 without producing a media file.', 1);
    }
    primaryMediaPath = assertCacheContained(realCacheRoot, path.join(entryDir, mediaFile));
    slicePaths = [primaryMediaPath];
    const subFile = dirFiles.find(f => /\.(vtt|srt)$/i.test(f));
    if (subFile) {
      const subFull = assertCacheContained(realCacheRoot, path.join(entryDir, subFile));
      const cues = parseSubtitlesToTranscript(fs.readFileSync(subFull, 'utf8'));
      transcriptPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.transcript.json'));
      fs.writeFileSync(transcriptPath, JSON.stringify({ schema_version: 1, cues }, null, 2) + '\n', 'utf8');
      fs.rmSync(subFull, { force: true });
    }
  }

  for (const sp of slicePaths) {
    const actualBytes = fs.statSync(sp).size;
    if (actualBytes > maxSliceBytes) {
      removeContainedDir(realCacheRoot, entryDir);
      throw new StudioCliError(
        'SLICE_CAP_EXCEEDED',
        `Sliced media (${actualBytes} bytes) exceeds --max-slice-mb ceiling (${maxSliceBytes} bytes).`,
        1,
        { actual_bytes: actualBytes, max_slice_bytes: maxSliceBytes }
      );
    }
  }

  const primarySize = fs.statSync(primaryMediaPath).size;
  const metadata = probeMediaFile(primaryMediaPath, primarySize, ffprobePath, ffmpegPath);
  registerMediaInCache(realCacheRoot, sourceRef, {
    origin_type: originType,
    origin: originLabel,
    media_path: primaryMediaPath,
    slice_paths: slicePaths,
    transcript_path: transcriptPath,
    metadata
  });

  const pruneReport = pruneCache(realCacheRoot, {
    maxBytes,
    ttlMs,
    protectedRef: sourceRef
  });

  const totalSliceBytes = slicePaths.reduce((acc, p) => acc + fs.statSync(p).size, 0);
  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: sourceRef,
      media_path: primaryMediaPath,
      slice_paths: slicePaths,
      transcript_path: transcriptPath,
      size_bytes: totalSliceBytes,
      size_mb: Number((totalSliceBytes / 1_000_000).toFixed(4)),
      metadata,
      cache_prune: pruneReport
    }
  };
}

function countFramesInHalfOpenWindow(totalFrameCount, sourceFps, startMs, endMs) {
  if (totalFrameCount <= 0 || sourceFps <= 0) return 1;
  const firstK = Math.max(0, Math.ceil(((startMs - 1e-6) * sourceFps) / 1000));
  const endExclusiveK = Math.min(totalFrameCount, Math.ceil(((endMs - 1e-6) * sourceFps) / 1000));
  return Math.max(0, endExclusiveK - firstK);
}

function decodeWindowFramesRgb24Stream(ffmpegPath, mediaPath, startMs, durationMs, dstW, dstH, filterExpr, maxFrames = 0) {
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-ss', (startMs / 1000).toFixed(6),
    '-t', Math.max(0.01, durationMs / 1000).toFixed(6),
    '-i', mediaPath,
    '-vf', filterExpr
  ];
  if (maxFrames > 0) args.push('-frames:v', String(maxFrames));
  args.push('-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');

  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    const frameBytes = dstW * dstH * 3;
    const frames = [];
    let carry = Buffer.alloc(0);
    let stderrText = '';
    let spawnErr = null;

    child.stdout.on('data', chunk => {
      const merged = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
      let offset = 0;
      while (offset + frameBytes <= merged.length) {
        frames.push(Uint8Array.from(merged.subarray(offset, offset + frameBytes)));
        offset += frameBytes;
      }
      carry = offset < merged.length ? Buffer.from(merged.subarray(offset)) : Buffer.alloc(0);
    });
    child.stderr.on('data', chunk => { stderrText += chunk.toString('utf8'); });
    child.on('error', err => { spawnErr = err; });
    child.on('close', code => {
      if (spawnErr || code !== 0) {
        reject(new StudioCliError('VIEW_DECODE_FAILED', `ffmpeg frame decode failed: ${(stderrText || spawnErr?.message || 'exit ' + code).trim()}`, 1));
        return;
      }
      resolve(frames);
    });
  });
}

async function runViewCommand(values) {
  if (values['source-ref'] === undefined) {
    throw new StudioCliError('CLI_USAGE_ERROR', 'view requires --source-ref <id>.', 2);
  }
  const mode = String(values.mode || 'sparse').trim().toLowerCase();
  if (mode !== 'sparse' && mode !== 'dense') {
    throw new StudioCliError('CLI_USAGE_ERROR', `Invalid --mode '${mode}' (expected sparse|dense).`, 2);
  }
  const cols = Math.round(parsePositiveNumber(values.cols ?? '4', '--cols'));
  if (cols < 1 || cols > 16) {
    throw new StudioCliError('CLI_USAGE_ERROR', '--cols must be between 1 and 16.', 2);
  }

  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');
  const { entry, entryDir } = touchSourceRefEntry(realCacheRoot, values['source-ref']);
  const meta = entry.metadata;
  if (!entry.media_path || !fs.existsSync(entry.media_path)) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', `Cached media missing for source_ref '${entry.source_ref}'.`, 1);
  }

  let totalStartMs = 0;
  let totalEndMs = meta.duration_ms;
  try {
    if (values.start !== undefined) totalStartMs = parseTimestampMs(values.start, 'ms');
    if (values.end !== undefined) totalEndMs = Math.min(meta.duration_ms, parseTimestampMs(values.end, 'ms'));
  } catch (err) {
    throw new StudioCliError('INVALID_WINDOW', err.message, 1);
  }
  if (!Number.isFinite(totalStartMs) || !Number.isFinite(totalEndMs) || totalStartMs < 0 || totalEndMs <= totalStartMs) {
    throw new StudioCliError('INVALID_WINDOW', `Invalid view window [${totalStartMs}, ${totalEndMs}].`, 1);
  }

  let pageStartMs = totalStartMs;
  if (values.cursor !== undefined) {
    let cursorMs;
    try {
      cursorMs = parseTimestampMs(values.cursor, 'ms');
    } catch (err) {
      throw new StudioCliError('INVALID_CURSOR', err.message, 1);
    }
    if (!Number.isFinite(cursorMs) || cursorMs < totalStartMs || cursorMs >= totalEndMs) {
      throw new StudioCliError('INVALID_CURSOR', `--cursor ${cursorMs}ms must lie within [${totalStartMs}, ${totalEndMs}).`, 1);
    }
    pageStartMs = Math.round(cursorMs);
  }

  let pageEndMs = totalEndMs;
  if (values['page-ms'] !== undefined) {
    let pageSpanMs;
    try {
      pageSpanMs = parseTimestampMs(values['page-ms'], 'ms');
    } catch (err) {
      throw new StudioCliError('INVALID_WINDOW', err.message, 1);
    }
    if (!Number.isFinite(pageSpanMs) || pageSpanMs <= 0) {
      throw new StudioCliError('INVALID_WINDOW', `--page-ms must be > 0 (got ${values['page-ms']}).`, 1);
    }
    pageEndMs = Math.min(totalEndMs, pageStartMs + Math.round(pageSpanMs));
  }
  if (pageEndMs <= pageStartMs) {
    throw new StudioCliError('INVALID_WINDOW', `Empty paginated window [${pageStartMs}, ${pageEndMs}).`, 1);
  }

  const nextCursor = pageEndMs < totalEndMs ? Math.round(pageEndMs) : null;
  const windowMs = pageEndMs - pageStartMs;
  const windowSec = windowMs / 1000;
  const sourceFps = meta.fps > 0 ? meta.fps : 24;
  const availableFrames = Math.max(1, countFramesInHalfOpenWindow(meta.frame_count || 1, sourceFps, pageStartMs, pageEndMs));

  let effectiveFps = 0;
  let shortClipSparseOverride = false;
  let sampleTimestampsMs = [];

  if (mode === 'sparse') {
    if (values.fps !== undefined) {
      const explicitFps = Number(values.fps);
      if (!Number.isFinite(explicitFps) || explicitFps <= 0 || explicitFps > 0.2) {
        throw new StudioCliError('INVALID_FPS', 'sparse mode requires 0 < --fps <= 0.2 (use --mode dense for higher FPS).', 1);
      }
      effectiveFps = explicitFps;
      const capFramesFloat = Math.round(windowSec * effectiveFps * 1e6) / 1e6;
      if (capFramesFloat > MAX_VIEW_FRAMES) {
        throw new StudioCliError('FRAME_WINDOW_EXCEEDED', `Requested ${capFramesFloat} frames exceeds ${MAX_VIEW_FRAMES}-frame cap.`, 1);
      }
      const target = Math.max(1, Math.min(availableFrames, Math.floor(capFramesFloat) || 1));
      for (let i = 0; i < target; i++) {
        sampleTimestampsMs.push(Math.round(pageStartMs + ((i * windowMs) / target)));
      }
    } else if (windowSec >= 40) {
      const targetFrames = Math.min(12, Math.max(8, Math.floor(windowSec * 0.2)));
      effectiveFps = targetFrames / windowSec;
      shortClipSparseOverride = false;
      for (let i = 0; i < targetFrames; i++) {
        sampleTimestampsMs.push(Math.round(pageStartMs + ((i * windowMs) / targetFrames)));
      }
    } else {
      const targetFrames = Math.max(1, Math.min(availableFrames, 8));
      effectiveFps = targetFrames / windowSec;
      shortClipSparseOverride = true;
      for (let i = 0; i < targetFrames; i++) {
        sampleTimestampsMs.push(Math.round(pageStartMs + ((i * windowMs) / targetFrames)));
      }
    }
  } else {
    if (values.fps === undefined) {
      effectiveFps = 4;
    } else {
      const explicitFps = Number(values.fps);
      if (!Number.isFinite(explicitFps) || explicitFps <= 0 || explicitFps > 24) {
        throw new StudioCliError('INVALID_FPS', `dense mode requires 0 < --fps <= 24 (got '${values.fps}').`, 1);
      }
      effectiveFps = explicitFps;
    }
    const requestedFrames = Math.round(((pageEndMs - pageStartMs) / 1000) * effectiveFps * 1e6) / 1e6;
    if (requestedFrames > MAX_VIEW_FRAMES) {
      throw new StudioCliError(
        'FRAME_WINDOW_EXCEEDED',
        `Window (${windowMs}ms @ ${effectiveFps} fps = ${requestedFrames} frames) exceeds ${MAX_VIEW_FRAMES}-frame limit.`,
        1,
        { requested_frames: requestedFrames, max_frames: MAX_VIEW_FRAMES }
      );
    }
    for (let k = 0; ; k++) {
      const ts = pageStartMs + ((k * 1000) / effectiveFps);
      if (ts >= pageEndMs - 1e-6) break;
      sampleTimestampsMs.push(Math.round(ts));
      if (sampleTimestampsMs.length >= Math.min(MAX_VIEW_FRAMES, availableFrames)) break;
    }
    if (sampleTimestampsMs.length === 0) {
      sampleTimestampsMs.push(pageStartMs);
    }
  }

  const capCheck = Math.round(((pageEndMs - pageStartMs) / 1000) * effectiveFps * 1e6) / 1e6;
  if (capCheck > MAX_VIEW_FRAMES) {
    throw new StudioCliError(
      'FRAME_WINDOW_EXCEEDED',
      `Window (${windowMs}ms @ ${effectiveFps} fps = ${capCheck} frames) exceeds ${MAX_VIEW_FRAMES}-frame limit.`,
      1,
      { requested_frames: capCheck, max_frames: MAX_VIEW_FRAMES }
    );
  }

  const viewsDir = assertCacheContained(realCacheRoot, path.join(entryDir, 'views'));
  fs.mkdirSync(viewsDir, { recursive: true });
  const tag = `${mode}_${pageStartMs}_${pageEndMs}_${sampleTimestampsMs.length}f`;
  const clipSlicePath = assertCacheContained(realCacheRoot, path.join(viewsDir, `slice_${tag}.mp4`));
  const contactSheetPath = assertCacheContained(realCacheRoot, path.join(viewsDir, `sheet_${tag}.png`));

  sliceLocalMediaSegment(
    ffmpegPath,
    entry.media_path,
    clipSlicePath,
    pageStartMs,
    pageEndMs,
    Math.min(meta.height || 720, 720),
    meta.height || 720,
    meta.has_audio_stream
  );

  const targetMaxW = values['extract-frames']
    ? 1280
    : Math.max(320, Math.min(960, Math.ceil(1920 / Math.max(1, Math.min(cols, sampleTimestampsMs.length)))));
  let viewW = Math.min(targetMaxW, meta.width || 640);
  if (viewW % 2 !== 0) viewW--;
  viewW = Math.max(16, viewW);
  let viewH = Math.max(16, Math.round(((meta.height || 360) * viewW) / (meta.width || 640)));
  if (viewH % 2 !== 0) viewH--;

  const selectedFrames = [];
  if (windowSec * sourceFps <= 600) {
    const rawWindowFrames = await decodeWindowFramesRgb24Stream(
      ffmpegPath,
      entry.media_path,
      pageStartMs,
      windowMs,
      viewW,
      viewH,
      `scale=${viewW}:${viewH}:flags=bilinear`
    );
    if (rawWindowFrames.length === 0) {
      throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', 'Zero frames decoded from requested view window.', 1);
    }
    for (const ts of sampleTimestampsMs) {
      const localIdx = Math.max(0, Math.min(rawWindowFrames.length - 1, Math.round(((ts - pageStartMs) / 1000) * sourceFps)));
      selectedFrames.push({
        rgb24: rawWindowFrames[localIdx],
        width: viewW,
        height: viewH,
        timestampMs: ts
      });
    }
  } else {
    const targetCount = sampleTimestampsMs.length;
    const filterFps = (targetCount / Math.max(0.001, windowSec * 0.999)).toFixed(6);
    const sampledRaw = await decodeWindowFramesRgb24Stream(
      ffmpegPath,
      entry.media_path,
      pageStartMs,
      windowMs,
      viewW,
      viewH,
      `fps=${filterFps},scale=${viewW}:${viewH}:flags=bilinear`,
      targetCount
    );
    if (sampledRaw.length === 0) {
      throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', 'Zero frames decoded from sparse window.', 1);
    }
    for (let i = 0; i < targetCount; i++) {
      const pick = sampledRaw[Math.min(sampledRaw.length - 1, i)];
      selectedFrames.push({
        rgb24: pick,
        width: viewW,
        height: viewH,
        timestampMs: sampleTimestampsMs[i]
      });
    }
  }

  const sheet = composeContactSheetRgba(selectedFrames, cols);
  fs.writeFileSync(contactSheetPath, sheet.png);

  const framePaths = [];
  if (values['extract-frames']) {
    const framesDir = assertCacheContained(realCacheRoot, path.join(viewsDir, `frames_${tag}`));
    fs.mkdirSync(framesDir, { recursive: true });
    for (let i = 0; i < selectedFrames.length; i++) {
      const f = selectedFrames[i];
      const encoded = encodeRgb24FramePng(f.rgb24, f.width, f.height, formatTimestampMs(f.timestampMs));
      const fp = assertCacheContained(realCacheRoot, path.join(framesDir, `frame_${String(i).padStart(4, '0')}_${f.timestampMs}ms.png`));
      fs.writeFileSync(fp, encoded.png);
      framePaths.push(fp);
    }
  }

  let transcriptExcerpt = [];
  if (entry.transcript_path && fs.existsSync(entry.transcript_path)) {
    try {
      const tJson = JSON.parse(fs.readFileSync(entry.transcript_path, 'utf8'));
      const allCues = Array.isArray(tJson.cues) ? tJson.cues : [];
      transcriptExcerpt = allCues.filter(cue => cue.end_ms > pageStartMs && cue.start_ms < pageEndMs);
    } catch { /* keep empty excerpt on unreadable sidecar */ }
  }

  touchSourceRefEntry(realCacheRoot, entry.source_ref);

  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: entry.source_ref,
      mode,
      window_ms: { start_ms: pageStartMs, end_ms: pageEndMs, duration_ms: windowMs },
      total_window_ms: { start_ms: totalStartMs, end_ms: totalEndMs },
      effective_fps: Number(effectiveFps.toFixed(6)),
      short_clip_sparse_override: shortClipSparseOverride,
      sampled_frame_count: selectedFrames.length,
      rendered_cell_count: sheet.renderedCells,
      grid_cols: sheet.cols,
      grid_rows: sheet.rows,
      contact_sheet_dimensions: { width: sheet.width, height: sheet.height },
      sampled_timestamps_ms: selectedFrames.map(f => f.timestampMs),
      clip_slice_path: clipSlicePath,
      contact_sheet_path: contactSheetPath,
      frame_paths: framePaths,
      audio_state: meta.audio_state || 'NOT_ASSESSED',
      transcript_excerpt: transcriptExcerpt,
      next_cursor: nextCursor
    }
  };
}

async function runMotionMeasureCommand(values) {
  if (values['source-ref'] === undefined) {
    throw new StudioCliError('CLI_USAGE_ERROR', 'motion-measure requires --source-ref <id>.', 2);
  }
  const profile = String(values.profile || 'general').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MOTION_PROFILES, profile)) {
    throw new StudioCliError(
      'CLI_USAGE_ERROR',
      `Invalid --profile '${profile}' (expected ${Object.keys(MOTION_PROFILES).join('|')}).`,
      2
    );
  }
  let ignoreRect = null;
  if (values['ignore-rect'] !== undefined) {
    try {
      ignoreRect = parseIgnoreRect(values['ignore-rect']);
    } catch (err) {
      throw new StudioCliError('INVALID_IGNORE_RECT', err.message, 1);
    }
  }
  const maxAnomalies = Math.round(parseNonNegativeNumber(values['max-anomalies'] ?? '5', '--max-anomalies'));
  const failOnAnomaly = Boolean(values['fail-on-anomaly']);

  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');
  const { entry, entryDir } = touchSourceRefEntry(realCacheRoot, values['source-ref']);
  const meta = entry.metadata || {};

  if (!entry.media_path || !fs.existsSync(entry.media_path) || fs.statSync(entry.media_path).size === 0) {
    return {
      exitCode: 1,
      payload: {
        ok: false,
        error_code: 'MOTION_NOT_ASSESSED',
        message: 'Media file is missing or 0 bytes.',
        source_ref: entry.source_ref,
        verdict: 'NOT_ASSESSED',
        profile,
        decoded_frames: 0,
        expected_frames: meta.nb_frames_known ? meta.frame_count : null,
        decode_incomplete: true,
        pop_spikes_status: 'NOT_ASSESSED',
        loop_seam_delta: null,
        frozen_spans: [],
        pop_spikes: [],
        anomaly_image_paths: []
      }
    };
  }

  const srcW = Math.max(2, Number(meta.width) || 320);
  const srcH = Math.max(2, Number(meta.height) || 180);
  let dstW = Math.min(320, srcW);
  if (dstW % 2 !== 0) dstW--;
  dstW = Math.max(2, dstW);
  let dstH = Math.max(2, Math.round((srcH * dstW) / srcW));
  if (dstH % 2 !== 0) dstH--;

  const frameBytes = dstW * dstH * 3;
  const expectedFrames = meta.nb_frames_known && Number.isInteger(meta.frame_count) ? meta.frame_count : null;
  const acc = createMotionAccumulator({
    width: dstW,
    height: dstH,
    srcWidth: srcW,
    srcHeight: srcH,
    fps: meta.fps || 24,
    profile,
    ignoreRect,
    expectedFrames,
    maxAnomalies
  });

  const decodeState = await new Promise(resolve => {
    const child = spawn(
      ffmpegPath,
      [
        '-hide_banner', '-loglevel', 'error',
        '-i', entry.media_path,
        '-vf', `scale=${dstW}:${dstH}:flags=bilinear`,
        '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'
      ],
      { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );
    let carry = Buffer.alloc(0);
    let stderrText = '';
    let hadSpawnError = false;

    child.stdout.on('data', chunk => {
      const merged = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
      let offset = 0;
      while (offset + frameBytes <= merged.length) {
        acc.pushFrame(merged.subarray(offset, offset + frameBytes));
        offset += frameBytes;
      }
      carry = offset < merged.length ? Buffer.from(merged.subarray(offset)) : Buffer.alloc(0);
    });
    child.stderr.on('data', chunk => { stderrText += chunk.toString('utf8'); });
    child.on('error', err => {
      hadSpawnError = true;
      stderrText += err.message;
    });
    child.on('close', code => {
      resolve({
        decodeError: hadSpawnError || code !== 0 || carry.length !== 0,
        stderr: stderrText.trim()
      });
    });
  });

  const report = acc.finalize({ decodeError: decodeState.decodeError });
  const anomalyImagePaths = [];
  if (report.verdict !== 'NOT_ASSESSED' && report.anomaly_pairs.length > 0 && maxAnomalies > 0) {
    const motionDir = assertCacheContained(realCacheRoot, path.join(entryDir, 'motion'));
    fs.mkdirSync(motionDir, { recursive: true });
    for (let i = 0; i < Math.min(maxAnomalies, report.anomaly_pairs.length); i++) {
      const pair = report.anomaly_pairs[i];
      const leftTs = formatTimestampMs(Math.round((pair.from_frame * 1000) / (meta.fps || 24)));
      const rightTs = formatTimestampMs(Math.round((pair.to_frame * 1000) / (meta.fps || 24)));
      const leftLabel = `F${pair.from_frame} ${leftTs}`;
      const rightLabel = `F${pair.to_frame} ${rightTs} MAD=${pair.mad}`;
      const composed = composeAnomalyPairRgba(pair.leftRgb, pair.rightRgb, dstW, dstH, leftLabel, rightLabel);
      const outFile = assertCacheContained(
        realCacheRoot,
        path.join(motionDir, `anomaly_pair_${String(i + 1).padStart(2, '0')}_${pair.kind}_${pair.from_frame}_${pair.to_frame}.png`)
      );
      fs.writeFileSync(outFile, composed.png);
      anomalyImagePaths.push(outFile);
    }
  }
  delete report.anomaly_pairs;
  touchSourceRefEntry(realCacheRoot, entry.source_ref);

  if (report.verdict === 'NOT_ASSESSED') {
    return {
      exitCode: 1,
      payload: {
        ok: false,
        error_code: 'MOTION_NOT_ASSESSED',
        message: decodeState.stderr || 'Insufficient or incomplete decoded frames for motion analysis.',
        source_ref: entry.source_ref,
        analysis_dimensions: { width: dstW, height: dstH },
        ignore_rect: ignoreRect,
        ...report,
        anomaly_image_paths: []
      }
    };
  }

  const failedGate = failOnAnomaly && report.verdict === 'ANOMALY_FLAGGED';
  return {
    exitCode: failedGate ? 1 : 0,
    payload: {
      ok: !failedGate,
      ...(failedGate ? { error_code: 'MOTION_ANOMALY_FLAGGED', message: 'Motion anomalies detected with --fail-on-anomaly.' } : {}),
      source_ref: entry.source_ref,
      analysis_dimensions: { width: dstW, height: dstH },
      ignore_rect: ignoreRect,
      ...report,
      anomaly_image_paths: anomalyImagePaths
    }
  };
}

function runCacheCommand(positionals, values) {
  const action = String(positionals[1] || 'status').trim().toLowerCase();
  if (action !== 'status' && action !== 'prune') {
    throw new StudioCliError('CLI_USAGE_ERROR', `Invalid cache action '${action}' (expected status|prune).`, 2);
  }
  const maxGb = parseNonNegativeNumber(values['max-gb'] ?? DEFAULT_MAX_GB, '--max-gb');
  const ttlDays = parseNonNegativeNumber(values['ttl-days'] ?? DEFAULT_TTL_DAYS, '--ttl-days');
  const maxBytes = Math.round(maxGb * 1_000_000_000);
  const ttlMs = Math.round(ttlDays * 86_400_000);
  const realCacheRoot = ensureCacheRoot(values['cache-dir']);

  if (action === 'status') {
    const summary = getCacheSummary(realCacheRoot, maxBytes, ttlDays);
    return {
      exitCode: 0,
      payload: {
        ok: true,
        action: 'status',
        ...summary
      }
    };
  }

  const report = pruneCache(realCacheRoot, {
    maxBytes,
    ttlMs,
    targetRef: values['source-ref'] !== undefined ? values['source-ref'] : null,
    all: Boolean(values.all),
    dryRun: Boolean(values['dry-run'])
  });
  return { exitCode: 0, payload: report };
}

function emitOutput(payload, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    return;
  }
  if (!payload.ok) {
    process.stderr.write(`ERROR [${payload.error_code || 'FAILED'}]: ${payload.message || payload.status || 'Command failed.'}\n`);
    return;
  }
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

export async function runCli(argv = process.argv.slice(2)) {
  const wantsJson = argv.includes('--json');
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        'bin-dir': { type: 'string' },
        'cache-dir': { type: 'string' },
        out: { type: 'string' },
        duration: { type: 'string' },
        fps: { type: 'string' },
        inject: { type: 'string' },
        url: { type: 'string' },
        query: { type: 'string' },
        input: { type: 'string' },
        window: { type: 'string' },
        'allow-full': { type: 'boolean', default: false },
        'max-height': { type: 'string' },
        'max-slice-mb': { type: 'string' },
        'max-gb': { type: 'string' },
        'ttl-days': { type: 'string' },
        'source-ref': { type: 'string' },
        start: { type: 'string' },
        end: { type: 'string' },
        mode: { type: 'string' },
        cursor: { type: 'string' },
        'page-ms': { type: 'string' },
        'extract-frames': { type: 'boolean', default: false },
        cols: { type: 'string' },
        profile: { type: 'string' },
        'ignore-rect': { type: 'string' },
        'max-anomalies': { type: 'string' },
        'fail-on-anomaly': { type: 'boolean', default: false },
        all: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false }
      },
      allowPositionals: true,
      strict: true
    });
  } catch (err) {
    const payload = { ok: false, error_code: 'CLI_USAGE_ERROR', message: err.message };
    emitOutput(payload, wantsJson);
    return 2;
  }

  const { values, positionals } = parsed;
  const sub = String(positionals[0] || '').trim().toLowerCase();
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (!sub) {
    if (values.json) {
      emitOutput({ ok: false, error_code: 'CLI_USAGE_ERROR', message: 'Missing subcommand.' }, true);
    } else {
      process.stderr.write(USAGE);
    }
    return 2;
  }

  try {
    let result;
    if (sub === 'info' || sub === 'doctor') result = runInfoCommand(values);
    else if (sub === 'mock-media') result = await runMockMediaCommand(values);
    else if (sub === 'prefilter') result = runPrefilterCommand(values);
    else if (sub === 'fetch') result = runFetchCommand(values);
    else if (sub === 'metadata') result = runMetadataCommand(values);
    else if (sub === 'view') result = await runViewCommand(values);
    else if (sub === 'motion-measure') result = await runMotionMeasureCommand(values);
    else if (sub === 'cache') result = runCacheCommand(positionals, values);
    else {
      throw new StudioCliError('CLI_USAGE_ERROR', `Unknown subcommand '${sub}'.`, 2);
    }
    emitOutput(result.payload, values.json);
    return result.exitCode;
  } catch (err) {
    if (err instanceof StudioCliError) {
      const payload = {
        ok: false,
        error_code: err.errorCode,
        message: err.message,
        ...err.details
      };
      emitOutput(payload, values.json || wantsJson);
      return err.exitCode;
    }
    const payload = {
      ok: false,
      error_code: 'INTERNAL_ERROR',
      message: err?.message || String(err)
    };
    emitOutput(payload, values.json || wantsJson);
    return 1;
  }
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const code = await runCli(process.argv.slice(2));
  process.exit(code);
}
