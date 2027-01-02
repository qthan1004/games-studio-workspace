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
  resizeRgb24,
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
  node video-understand.mjs info|doctor [--bin-dir <dir>] [--cache-dir <dir>] [--max-gb 4] [--ttl-days 5] [--json]
  node video-understand.mjs mock-media [--out <mp4>] [--duration 3.0] [--fps 24] [--inject none|pop|freeze|loop-seam|silent|no-audio] [--json]
  node video-understand.mjs prefilter --url <url|ytsearchN:q> [--query <kw>] [--json]
  node video-understand.mjs fetch (--url <url> | --input <file>) [--window MM:SS-MM:SS] [--allow-full] [--max-height 720] [--max-slice-mb 85] [--max-gb 4] [--ttl-days 5] [--json]
  node video-understand.mjs metadata --input <file> [--json]
  node video-understand.mjs view --source-ref <id> [--start <MM:SS|ms>] [--end <MM:SS|ms>] [--mode sparse|dense] [--fps <n>] [--cursor <ms>] [--page-ms <ms>] [--max-slice-mb 85] [--frames-only | --audio-only] [--extract-frames] [--crop x,y,w,h] [--resolution <max-width up to 2048>] [--cols 4] [--json]
  node video-understand.mjs motion-measure --source-ref <id> [--profile general|turntable|rig-test|loop|gameplay] [--ignore-rect x,y,w,h] [--max-anomalies 5] [--fail-on-anomaly] [--json]
  node video-understand.mjs cache <status|prune> [--max-gb 4] [--ttl-days 5] [--source-ref <id>] [--all] [--dry-run] [--json]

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

function removeContainedPath(realCacheRoot, targetPath) {
  const safeTarget = assertCacheContained(realCacheRoot, targetPath);
  const lst = fs.lstatSync(safeTarget, { throwIfNoEntry: false });
  if (!lst) return;
  if (lst.isDirectory()) removeContainedDir(realCacheRoot, safeTarget);
  else fs.rmSync(safeTarget, { force: true });
}

// Scan unmanifested directories and stray files inside realCacheRoot without touching manifest.json.
function scanCacheOrphans(realCacheRoot, manifestEntries, nowMs = Date.now()) {
  const orphans = [];
  if (!fs.existsSync(realCacheRoot)) return orphans;
  for (const d of fs.readdirSync(realCacheRoot, { withFileTypes: true })) {
    if (d.name === 'manifest.json') continue;
    const childPath = assertCacheContained(realCacheRoot, path.join(realCacheRoot, d.name));
    if (d.name.startsWith('manifest.json.tmp.')) {
      const st = fs.statSync(childPath, { throwIfNoEntry: false });
      if (st && Math.abs(nowMs - st.mtimeMs) < 60_000) continue;
    }
    if (SOURCE_REF_RE.test(d.name) && Object.prototype.hasOwnProperty.call(manifestEntries, d.name)) {
      continue;
    }
    const bytes = d.isDirectory()
      ? computeContainedDirBytes(realCacheRoot, childPath)
      : (fs.statSync(childPath, { throwIfNoEntry: false })?.size || 0);
    orphans.push({
      name: d.name,
      path: childPath,
      kind: d.isDirectory() ? 'dir' : 'file',
      bytes
    });
  }
  orphans.sort((a, b) => a.name.localeCompare(b.name));
  return orphans;
}

// Execute deterministic orphan sweep + TTL-before-LRU cache eviction while protecting active source_ref.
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

  const orphans = scanCacheOrphans(realCacheRoot, manifest.entries, nowMs);
  let remainingBytes = items.reduce((acc, it) => acc + it.bytes, 0) + orphans.reduce((acc, o) => acc + o.bytes, 0);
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

  const evictOrphan = orphan => {
    if (orphan.name === protectedRef) return;
    if (!dryRun) removeContainedPath(realCacheRoot, orphan.path);
    remainingBytes = Math.max(0, remainingBytes - orphan.bytes);
    evicted.push({ source_ref: orphan.name, bytes: orphan.bytes, reason: 'orphan' });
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
        remainingBytes = Math.max(0, remainingBytes - orphanBytes);
        evicted.push({ source_ref: targetRef, bytes: orphanBytes, reason: 'targeted' });
      }
    }
  } else if (all) {
    for (const orphan of orphans) evictOrphan(orphan);
    const sortedAll = [...items].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt || a.ref.localeCompare(b.ref));
    for (const it of sortedAll) {
      if (it.ref === protectedRef) continue;
      evictItem(it, 'all');
    }
  } else {
    for (const orphan of orphans) evictOrphan(orphan);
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
  let manifestBytes = 0;
  const entries = [];
  for (const [ref, entry] of Object.entries(manifest.entries)) {
    if (!SOURCE_REF_RE.test(ref)) continue;
    const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, ref));
    const bytes = computeContainedDirBytes(realCacheRoot, entryDir);
    manifestBytes += bytes;
    entries.push({
      source_ref: ref,
      created_at: entry.created_at,
      last_accessed_at: entry.last_accessed_at,
      cache_bytes: bytes,
      origin_type: entry.origin_type || 'local',
      media_path: entry.media_path || null,
      slice_count: Array.isArray(entry.slice_paths) ? entry.slice_paths.length : 1
    });
  }
  const orphans = scanCacheOrphans(realCacheRoot, manifest.entries);
  const orphanBytes = orphans.reduce((acc, o) => acc + o.bytes, 0);
  const totalBytes = manifestBytes + orphanBytes;
  entries.sort((a, b) => (a.last_accessed_at || 0) - (b.last_accessed_at || 0));
  return {
    root: realCacheRoot,
    entries_count: entries.length,
    orphan_count: orphans.length,
    orphan_bytes: orphanBytes,
    orphan_dirs: orphans.filter(o => o.kind === 'dir').map(o => o.name),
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

function localMediaIdentity(stats) {
  return [stats.dev, stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].map(String).join(':');
}

function hasRegisteredLocalSourceChanged(entry, stats) {
  if (entry.origin_type !== 'local' || entry.origin !== entry.media_path) return false;
  if (entry.source_file_identity) return entry.source_file_identity !== localMediaIdentity(stats);

  // Older references fingerprint only the head and tail of large files. Check ctime too.
  const registeredAt = Number(entry.created_at) || 0;
  if (stats.size > 64n * 1024n * 1024n && Number(stats.ctimeMs) > registeredAt) return true;
  return hashFileSourceRef(entry.media_path) !== entry.source_ref;
}

function assertSafeInputPath(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim() || rawInput.startsWith('-')) {
    throw new StudioCliError('INVALID_INPUT_PATH', `Invalid --input path '${rawInput ?? ''}'.`, 1);
  }
  const resolved = path.resolve(rawInput);
  const st = fs.statSync(resolved, { bigint: true, throwIfNoEntry: false });
  if (!st || !st.isFile()) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', `Input file not found or not a regular file: ${rawInput}`, 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }
  if (st.size === 0n) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', `Input media file is 0 bytes: ${rawInput}`, 1, {
      audio_state: 'NOT_ASSESSED'
    });
  }
  return { resolved, size: Number(st.size), stats: st };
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
    slice_count: 1,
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

  const manifest = readManifest(realCacheRoot);
  const now = Date.now();
  const prev = manifest.entries[sourceRef] || {};
  const windowOffsetMs = Number.isFinite(Number(entryPatch.window_offset_ms))
    ? Math.max(0, Math.round(Number(entryPatch.window_offset_ms)))
    : Math.max(0, Math.round(Number(prev.window_offset_ms) || 0));
  const durationMs = Number(entryPatch.metadata?.duration_ms) || 0;
  const sourceWindowMs = entryPatch.source_window_ms || {
    start_ms: windowOffsetMs,
    end_ms: windowOffsetMs + durationMs
  };
  const enrichedMetadata = {
    ...entryPatch.metadata,
    window_offset_ms: windowOffsetMs,
    source_window_ms: sourceWindowMs
  };
  const metaCopyPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'metadata.json'));
  fs.writeFileSync(metaCopyPath, JSON.stringify(enrichedMetadata, null, 2) + '\n', 'utf8');

  const slicePaths = entryPatch.slice_paths || prev.slice_paths || [entryPatch.media_path];
  const updated = {
    source_ref: sourceRef,
    created_at: prev.created_at || now,
    last_accessed_at: now,
    origin_type: entryPatch.origin_type || prev.origin_type || 'local',
    origin: entryPatch.origin || prev.origin || entryPatch.media_path,
    window_offset_ms: windowOffsetMs,
    source_window_ms: sourceWindowMs,
    media_path: entryPatch.media_path,
    source_file_identity: entryPatch.source_file_identity ?? null,
    concat_path: entryPatch.concat_path ?? prev.concat_path ?? null,
    slice_paths: slicePaths,
    slices: entryPatch.slices || prev.slices || null,
    caption_status: entryPatch.caption_status ?? null,
    transcript_path: entryPatch.transcript_path === undefined ? (prev.transcript_path ?? null) : entryPatch.transcript_path,
    metadata: enrichedMetadata,
    cache_bytes: computeContainedDirBytes(realCacheRoot, entryDir)
  };
  manifest.entries[sourceRef] = updated;
  writeManifestAtomic(realCacheRoot, manifest);
  return updated;
}

function assertContainedIfInCache(realCacheRoot, candidatePath) {
  if (!candidatePath) return;
  const rel = path.relative(realCacheRoot, path.resolve(candidatePath));
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    assertCacheContained(realCacheRoot, candidatePath);
  }
}

function touchSourceRefEntry(realCacheRoot, sourceRef) {
  assertValidSourceRef(sourceRef);
  const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
  const manifest = readManifest(realCacheRoot);
  const entry = manifest.entries[sourceRef];
  if (!entry) {
    throw new StudioCliError('SOURCE_REF_NOT_FOUND', `Unknown source_ref '${sourceRef}'. Run metadata or fetch first.`, 1);
  }
  assertContainedIfInCache(realCacheRoot, entry.media_path);
  assertContainedIfInCache(realCacheRoot, entry.concat_path);
  if (Array.isArray(entry.slice_paths)) {
    for (const sp of entry.slice_paths) assertContainedIfInCache(realCacheRoot, sp);
  }
  entry.last_accessed_at = Date.now();
  entry.cache_bytes = computeContainedDirBytes(realCacheRoot, entryDir);
  writeManifestAtomic(realCacheRoot, manifest);
  return { entry, entryDir };
}

// Resolve single-file or multi-slice ffconcat ffmpeg input arguments with full containment verification.
function resolveEntryFfmpegInput(realCacheRoot, entry) {
  if (entry.concat_path && Array.isArray(entry.slice_paths) && entry.slice_paths.length > 1) {
    const safeConcat = assertCacheContained(realCacheRoot, entry.concat_path);
    if (!fs.existsSync(safeConcat) || fs.statSync(safeConcat).size === 0) {
      return { ok: false, inputArgs: [] };
    }
    for (const sp of entry.slice_paths) {
      const safeSlice = assertCacheContained(realCacheRoot, sp);
      if (!fs.existsSync(safeSlice) || fs.statSync(safeSlice).size === 0) {
        return { ok: false, inputArgs: [] };
      }
    }
    return { ok: true, inputArgs: ['-f', 'concat', '-safe', '0', '-i', safeConcat] };
  }
  const stats = entry.media_path && fs.statSync(entry.media_path, { bigint: true, throwIfNoEntry: false });
  if (!stats?.isFile() || stats.size === 0n) {
    return { ok: false, inputArgs: [] };
  }
  assertContainedIfInCache(realCacheRoot, entry.media_path);
  if (hasRegisteredLocalSourceChanged(entry, stats)) {
    return { ok: false, inputArgs: [], sourceChanged: true };
  }
  return { ok: true, inputArgs: ['-i', entry.media_path] };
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
        orphan_count: cacheSummary.orphan_count,
        orphan_bytes: cacheSummary.orphan_bytes,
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

  const hasExplicitOut = values.out !== undefined;
  const tmpScratchDir = hasExplicitOut ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'studio-vu-mock-'));
  const fileBaseName = `mock_${inject}_${duration}s_${fps}fps.mp4`;
  const encodeOutPath = hasExplicitOut ? path.resolve(values.out) : path.join(tmpScratchDir, fileBaseName);
  fs.mkdirSync(path.dirname(encodeOutPath), { recursive: true });

  const width = 640;
  const height = 360;
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const actualDuration = totalFrames / fps;
  const halfDur = actualDuration / 2;

  try {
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
      '-movflags', '+faststart', '--', encodeOutPath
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

    const sourceRef = hashFileSourceRef(encodeOutPath, `mock:${inject}`);
    let finalMediaPath = encodeOutPath;
    if (!hasExplicitOut) {
      const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
      fs.mkdirSync(entryDir, { recursive: true });
      finalMediaPath = assertCacheContained(realCacheRoot, path.join(entryDir, fileBaseName));
      fs.copyFileSync(encodeOutPath, finalMediaPath);
    }

    const st = fs.statSync(finalMediaPath);
    const metadata = probeMediaFile(finalMediaPath, st.size, ffprobePath, ffmpegPath);
    registerMediaInCache(realCacheRoot, sourceRef, {
      origin_type: 'mock',
      origin: `mock-media:${inject}`,
      media_path: finalMediaPath,
      slice_paths: [finalMediaPath],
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
        path: finalMediaPath,
        metadata,
        groundTruth
      }
    };
  } finally {
    if (tmpScratchDir) {
      fs.rmSync(tmpScratchDir, { recursive: true, force: true });
    }
  }
}

export function buildYtDlpBaseArgs() {
  return ['--no-playlist', '--js-runtimes', `node:${process.execPath}`];
}

function listUsableSubtitleKeys(map) {
  if (!map || typeof map !== 'object') return [];
  return Object.keys(map).filter(k => k !== 'live_chat' && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(k)
    && Array.isArray(map[k]) && map[k].length > 0);
}

// Pick one concrete human or original auto-caption track to avoid rate-limited auto-translations.
export function selectPreferredSubtitleRequest(ytInfo) {
  const rawLang = String(ytInfo?.language || '').trim().toLowerCase();
  const baseLang = rawLang ? rawLang.split(/[-_]/)[0] : '';
  const humanKeys = listUsableSubtitleKeys(ytInfo?.subtitles)
    .filter(k => /^(?:en|vi)(?:[-_][a-z0-9]+)?$/i.test(k));
  if (humanKeys.length > 0) {
    const rankHuman = key => {
      const lower = key.toLowerCase();
      const keyBase = lower.split(/[-_]/)[0];
      const exactOriginal = (rawLang && lower === rawLang) ? 0 : 1;
      const originalFamily = ((baseLang === 'en' || baseLang === 'vi') && keyBase === baseLang) ? 0 : 1;
      const familyRank = keyBase === 'en' ? 0 : 1;
      const regionalRank = lower === keyBase ? 0 : 1;
      return [exactOriginal, originalFamily, familyRank, regionalRank];
    };
    humanKeys.sort((a, b) => {
      const ra = rankHuman(a);
      const rb = rankHuman(b);
      for (let i = 0; i < ra.length; i++) {
        if (ra[i] !== rb[i]) return ra[i] - rb[i];
      }
      return a.localeCompare(b);
    });
    return { mode: 'human', lang: humanKeys[0] };
  }

  const autoKeys = listUsableSubtitleKeys(ytInfo?.automatic_captions);
  if (autoKeys.length === 0) return null;

  const findExactCi = target => autoKeys.find(k => k.toLowerCase() === target);
  const origKeys = autoKeys.filter(k => /-orig$/i.test(k)).sort((a, b) => a.localeCompare(b));
  if (origKeys.length > 0) {
    const origMatch = (baseLang && findExactCi(`${baseLang}-orig`))
      || findExactCi('en-orig')
      || findExactCi('vi-orig')
      || origKeys[0];
    return { mode: 'auto', lang: origMatch };
  }

  if (/^(?:en|vi)(?:[-_][a-z0-9]+)?$/i.test(rawLang)) {
    const exactRaw = findExactCi(rawLang);
    if (exactRaw) return { mode: 'auto', lang: exactRaw };
    const exactBase = findExactCi(baseLang);
    if (exactBase) return { mode: 'auto', lang: exactBase };
  }

  const exactEn = findExactCi('en');
  if (exactEn) return { mode: 'auto', lang: exactEn };
  const exactVi = findExactCi('vi');
  if (exactVi) return { mode: 'auto', lang: exactVi };
  return null;
}

function fetchBestEffortSubtitleCues(ytDlpPath, targetUrl, subReq) {
  if (!subReq) return null;
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-vu-sub-'));
  try {
    const outTpl = path.join(scratchDir, 'sub.%(ext)s');
    const modeFlag = subReq.mode === 'human' ? '--write-subs' : '--write-auto-subs';
    const subRes = spawnSync(
      ytDlpPath,
      [
        ...buildYtDlpBaseArgs(),
        '--skip-download',
        modeFlag,
        '--sub-langs', subReq.lang,
        '--sub-format', 'vtt/srt/best',
        '-o', outTpl,
        '--', targetUrl
      ],
      { shell: false, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
    );
    if (subRes.error || subRes.status !== 0) return null;
    for (const ext of ['vtt', 'srt']) {
      const subtitlePath = path.join(scratchDir, `sub.${subReq.lang}.${ext}`);
      if (!fs.statSync(subtitlePath, { throwIfNoEntry: false })?.isFile()) continue;
      const cues = parseSubtitlesToTranscript(fs.readFileSync(subtitlePath, 'utf8'));
      if (cues.length > 0) return cues;
    }
    return null;
  } catch {
    return null;
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

function describeCaptions(captionStatus, captionProvenance = null) {
  return { caption_status: captionStatus, caption_provenance: captionProvenance };
}

function readLocalCaptions(text) {
  if (text === null) return { ...describeCaptions('none'), cues: [] };
  const cues = parseSubtitlesToTranscript(text);
  const info = cues.length > 0 ? describeCaptions('available', { kind: 'local_unknown', language: null }) : describeCaptions('unavailable');
  return { ...info, cues };
}

function readRemoteCaptions(ytDlpPath, targetUrl, ytInfo, download = true) {
  const request = selectPreferredSubtitleRequest(ytInfo);
  if (!request) {
    const advertised = Object.values(ytInfo?.subtitles || {}).length > 0 || Object.values(ytInfo?.automatic_captions || {}).length > 0;
    return { ...describeCaptions(advertised ? 'unavailable' : 'none'), caption_request: null, cues: [] };
  }
  const captionRequest = { kind: request.mode === 'human' ? 'human_cc' : 'auto_cc', language: request.lang };
  const cues = download ? fetchBestEffortSubtitleCues(ytDlpPath, targetUrl, request) : null;
  const info = cues ? describeCaptions('available', captionRequest) : describeCaptions(download ? 'download_failed' : 'not_requested');
  return { ...info, caption_request: captionRequest, cues: cues || [] };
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
    [...buildYtDlpBaseArgs(), '--dump-single-json', '--skip-download', '--', urlCheck.target],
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
  const chapters = Array.isArray(primary.chapters)
    ? primary.chapters.map(ch => ({
      title: String(ch.title || ''),
      start_ms: Math.round(Number(ch.start_time || 0) * 1000),
      end_ms: Math.round(Number(ch.end_time || 0) * 1000)
    }))
    : [];

  const { cues, ...captionInfo } = readRemoteCaptions(ytDlpPath, urlCheck.target, primary, urlCheck.kind === 'url');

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
      subtitle_status: captionInfo.caption_request?.kind || 'none',
      ...captionInfo,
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
  const { resolved, size, stats } = assertSafeInputPath(values.input);
  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffprobePath = requireBinary(binaries, 'ffprobe', 'ffprobe');
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');

  const metadata = probeMediaFile(resolved, size, ffprobePath, ffmpegPath);
  let captions = null;
  const stem = resolved.slice(0, resolved.length - path.extname(resolved).length);
  for (const ext of ['.vtt', '.srt']) {
    const sidecar = stem + ext;
    if (sidecar !== resolved && fs.statSync(sidecar, { throwIfNoEntry: false })?.isFile()) {
      captions = fs.readFileSync(sidecar, 'utf8');
      break;
    }
  }

  const identity = localMediaIdentity(stats);
  const currentStats = fs.statSync(resolved, { bigint: true, throwIfNoEntry: false });
  if (!currentStats || localMediaIdentity(currentStats) !== identity) {
    throw new StudioCliError('SOURCE_CHANGED', 'Input media changed during metadata registration. Run metadata again.', 1);
  }
  const sourceRef = crypto.createHash('sha256')
    .update(JSON.stringify(['local-metadata-v2', resolved, identity, captions])).digest('hex');

  const { cues, ...captionInfo } = readLocalCaptions(captions);
  let transcriptPath = null;
  if (cues.length > 0) {
    const entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
    fs.mkdirSync(entryDir, { recursive: true });
    transcriptPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.transcript.json'));
    fs.writeFileSync(transcriptPath, JSON.stringify({ schema_version: 1, ...captionInfo, cues }, null, 2) + '\n', 'utf8');
  }

  registerMediaInCache(realCacheRoot, sourceRef, {
    origin_type: 'local',
    origin: resolved,
    media_path: resolved,
    source_file_identity: identity,
    slice_paths: [resolved],
    caption_status: captionInfo.caption_status,
    transcript_path: transcriptPath,
    metadata
  });

  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: sourceRef,
      path: resolved,
      ...captionInfo,
      transcript_path: transcriptPath,
      ...metadata
    }
  };
}

function sliceMediaSegmentWithInputArgs(ffmpegPath, srcInputArgs, dstPath, startMs, endMs, maxHeight, srcHeight, hasAudio, { preserveVideoPts = false } = {}) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  if (startMs !== null && endMs !== null) {
    args.push('-ss', (startMs / 1000).toFixed(6), '-t', Math.max(0.01, (endMs - startMs) / 1000).toFixed(6));
  }
  args.push(...srcInputArgs);
  if (srcHeight > maxHeight) {
    args.push('-vf', `scale='trunc(oh*a/2)*2':${maxHeight}`);
  }
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p');
  if (preserveVideoPts) args.push('-fps_mode', 'passthrough', '-enc_time_base', 'filter');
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

function probeSplitCadence(ffprobePath, mediaPath, frameCount, fps) {
  if (fps <= 0) return 'unverified';
  const streamProbe = spawnSync(ffprobePath, [
    '-v', 'error', '-show_entries', 'stream=codec_type,start_time,time_base:format=start_time',
    '-of', 'json', '--', mediaPath
  ], { shell: false, encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 });
  if (streamProbe.error || streamProbe.status !== 0) return 'unverified';
  let alignment;
  try {
    alignment = JSON.parse(streamProbe.stdout);
  } catch {
    return 'unverified';
  }
  const origin = Number(alignment.format?.start_time ?? NaN);
  const video = alignment.streams?.find(stream => stream.codec_type === 'video');
  if (!Number.isFinite(origin) || !video) return 'unverified';
  const timedStreams = [video, ...alignment.streams.filter(stream => stream.codec_type === 'audio')];
  // Use each stream's presentation start, which accounts for MP4 edit lists and AAC priming.
  const aligned = timedStreams.every(stream => {
    const [num, den] = String(stream.time_base ?? '').split('/').map(Number);
    const tick = num / den;
    const start = Number(stream.start_time ?? NaN);
    return Number.isFinite(tick) && tick > 0 && Math.abs(start - origin) <= tick + 1e-6;
  });
  if (!aligned) return 'unverified';

  const result = spawnSync(ffprobePath, [
    '-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_streams',
    '-show_entries', 'packet=pts:stream=time_base', '-of', 'json', '--', mediaPath
  ], { shell: false, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) return 'unverified';
  let timing;
  try {
    timing = JSON.parse(result.stdout);
  } catch {
    return 'unverified';
  }
  const [timeNumerator, timeDenominator] = String(timing.streams?.[0]?.time_base ?? '').split('/').map(Number);
  const period = timeDenominator / (timeNumerator * fps);
  const timestamps = timing.packets?.map(packet => packet.pts);
  if (!Number.isFinite(period) || period < 1 || timestamps?.length !== frameCount || !timestamps.every(Number.isSafeInteger)) {
    return 'unverified';
  }
  // Packet order can differ from presentation order. Allow a tick of container rounding.
  timestamps.sort((a, b) => a - b);
  const first = timestamps[0];
  return timestamps.some((pts, i) => pts === timestamps[i - 1] || Math.abs(pts - first - i * period) > 1.000001)
    ? 'variable'
    : 'constant';
}

function encodeExactFrameRangeSlice(ffmpegPath, srcPath, dstPath, f0, f1, totalFrames, fps, hasAudio) {
  const sliceFrames = Math.max(1, f1 - f0);
  const t0 = f0 / fps;
  const t1 = f1 / fps;
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  if (totalFrames <= 3000) {
    args.push('-i', srcPath);
    args.push('-vf', `select='between(n\\,${f0}\\,${f1 - 1})',setpts=N/(${fps}*TB)`, '-r', String(fps));
    if (hasAudio) {
      args.push('-af', `atrim=start=${t0.toFixed(6)}:end=${t1.toFixed(6)},asetpts=PTS-STARTPTS`, '-c:a', 'aac', '-b:a', '96k');
    } else {
      args.push('-an');
    }
  } else {
    args.push('-ss', t0.toFixed(6), '-t', Math.max(0.01, t1 - t0).toFixed(6), '-i', srcPath, '-frames:v', String(sliceFrames));
    if (hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '96k');
    } else {
      args.push('-an');
    }
  }
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', '12', '-movflags', '+faststart', '--', dstPath);
  const res = spawnSync(ffmpegPath, args, { shell: false, encoding: 'utf8', windowsHide: true });
  if (res.error || res.status !== 0) {
    throw new StudioCliError('FETCH_TRANSCODE_FAILED', `ffmpeg frame-range slice failed: ${(res.stderr || res.error?.message || '').trim()}`, 1);
  }
}

// Auto-slice transcoded or downloaded media into <= maxSliceBytes segments + ffconcat manifest.
function autoSliceMediaToCap({
  realCacheRoot,
  entryDir,
  rawSourcePath,
  isAlreadyInEntryDir,
  windowSpec,
  windowOffsetMs = 0,
  maxHeight,
  maxSliceBytes,
  ffmpegPath,
  ffprobePath
}) {
  const rawSize = fs.statSync(rawSourcePath).size;
  const rawMeta = probeMediaFile(rawSourcePath, rawSize, ffprobePath, ffmpegPath, { analyzeAudio: false });
  let needsWindowSlice = false;
  let effStartMs = 0;
  let effEndMs = rawMeta.duration_ms;

  if (windowSpec) {
    if (!isAlreadyInEntryDir) {
      effStartMs = windowSpec.startMs;
      effEndMs = Math.min(rawMeta.duration_ms, windowSpec.endMs);
      if (effEndMs <= effStartMs) {
        throw new StudioCliError('INVALID_WINDOW', `Window [${effStartMs}, ${effEndMs}] is outside clip duration (${rawMeta.duration_ms}ms).`, 1);
      }
      needsWindowSlice = true;
    } else if (rawMeta.duration_ms > windowSpec.durationMs + 500 && rawMeta.duration_ms >= windowSpec.endMs - 100) {
      effStartMs = windowSpec.startMs;
      effEndMs = Math.min(rawMeta.duration_ms, windowSpec.endMs);
      if (effEndMs > effStartMs) needsWindowSlice = true;
    }
  }

  const workingFullPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.mp4'));
  const isMp4 = /\.mp4$/i.test(rawSourcePath);

  if (!needsWindowSlice && rawMeta.height <= maxHeight && rawSize <= maxSliceBytes && isMp4) {
    if (isAlreadyInEntryDir) {
      if (path.resolve(rawSourcePath) !== workingFullPath) fs.renameSync(rawSourcePath, workingFullPath);
    } else {
      fs.copyFileSync(rawSourcePath, workingFullPath);
    }
  } else if (!needsWindowSlice && rawMeta.height <= maxHeight && isMp4 && isAlreadyInEntryDir) {
    if (path.resolve(rawSourcePath) !== workingFullPath) fs.renameSync(rawSourcePath, workingFullPath);
  } else {
    sliceMediaSegmentWithInputArgs(
      ffmpegPath,
      ['-i', rawSourcePath],
      workingFullPath,
      needsWindowSlice ? effStartMs : null,
      needsWindowSlice ? effEndMs : null,
      maxHeight,
      rawMeta.height,
      rawMeta.has_audio_stream,
      { preserveVideoPts: true }
    );
    if (isAlreadyInEntryDir && path.resolve(rawSourcePath) !== workingFullPath && fs.existsSync(rawSourcePath)) {
      fs.rmSync(rawSourcePath, { force: true });
    }
  }

  const candSize = fs.statSync(workingFullPath).size;
  const baseOffsetMs = Math.max(0, Math.round(Number(windowOffsetMs) || 0));
  if (candSize <= maxSliceBytes) {
    const meta = probeMediaFile(workingFullPath, candSize, ffprobePath, ffmpegPath, { analyzeAudio: true });
    const sourceWindowMs = { start_ms: baseOffsetMs, end_ms: baseOffsetMs + meta.duration_ms };
    const singleSlice = {
      index: 0,
      path: workingFullPath,
      start_ms: 0,
      end_ms: meta.duration_ms,
      source_start_ms: baseOffsetMs,
      source_end_ms: baseOffsetMs + meta.duration_ms,
      duration_ms: meta.duration_ms,
      frame_count: meta.frame_count,
      size_bytes: candSize
    };
    return {
      primaryMediaPath: workingFullPath,
      concatPath: null,
      slicePaths: [workingFullPath],
      slices: [singleSlice],
      metadata: { ...meta, slice_count: 1, window_offset_ms: baseOffsetMs, source_window_ms: sourceWindowMs }
    };
  }

  const workMeta = probeMediaFile(workingFullPath, candSize, ffprobePath, ffmpegPath, { analyzeAudio: false });
  const totalFrames = workMeta.frame_count;
  const fps = workMeta.fps > 0 ? workMeta.fps : 24;
  if (totalFrames < 2 || maxSliceBytes < 4096) {
    throw new StudioCliError(
      'SLICE_CAP_EXCEEDED',
      `Media (${candSize} bytes) exceeds --max-slice-mb ceiling (${maxSliceBytes} bytes) and cannot be subdivided.`,
      1,
      { actual_bytes: candSize, max_slice_bytes: maxSliceBytes }
    );
  }

  const cadence = probeSplitCadence(ffprobePath, workingFullPath, totalFrames, workMeta.fps);
  if (cadence !== 'constant') {
    const reason = cadence === 'variable' ? 'has variable frame timestamps' : 'has frame timing that could not be verified';
    throw new StudioCliError(
      cadence === 'variable' ? 'VFR_SPLIT_UNSUPPORTED' : 'SLICE_TIMING_UNVERIFIED',
      `Media (${candSize} bytes) exceeds --max-slice-mb and ${reason}. Narrow --window until it fits in one slice, or run metadata --input on the original local file.`,
      1,
      { actual_bytes: candSize, max_slice_bytes: maxSliceBytes }
    );
  }

  const splitSrcPath = assertCacheContained(realCacheRoot, path.join(entryDir, '_split_src.mp4'));
  fs.renameSync(workingFullPath, splitSrcPath);

  const initParts = Math.min(
    Math.floor(totalFrames / 2),
    Math.min(16, Math.max(2, Math.ceil(candSize / Math.max(1, maxSliceBytes * 0.78))))
  );
  const queue = [];
  for (let p = 0; p < initParts; p++) {
    const f0 = Math.floor((p * totalFrames) / initParts);
    const f1 = Math.floor(((p + 1) * totalFrames) / initParts);
    if (f1 > f0) queue.push([f0, f1]);
  }

  const accepted = [];
  let tmpSeq = 0;
  try {
    while (queue.length > 0) {
      const [f0, f1] = queue.shift();
      const tmpPart = assertCacheContained(realCacheRoot, path.join(entryDir, `_part_${tmpSeq++}.mp4`));
      encodeExactFrameRangeSlice(ffmpegPath, splitSrcPath, tmpPart, f0, f1, totalFrames, fps, workMeta.has_audio_stream);
      const partBytes = fs.statSync(tmpPart).size;
      if (partBytes <= maxSliceBytes) {
        accepted.push({ f0, f1, tmpPath: tmpPart, bytes: partBytes });
      } else {
        fs.rmSync(tmpPart, { force: true });
        if ((f1 - f0) < 4 || (accepted.length + queue.length + 2) > 32) {
          throw new StudioCliError(
            'SLICE_CAP_EXCEEDED',
            `Indivisible sub-slice (${partBytes} bytes for ${f1 - f0} frames) exceeds --max-slice-mb ceiling (${maxSliceBytes} bytes).`,
            1,
            { actual_bytes: partBytes, max_slice_bytes: maxSliceBytes }
          );
        }
        const mid = f0 + Math.floor((f1 - f0) / 2);
        queue.unshift([f0, mid], [mid, f1]);
      }
    }
  } finally {
    if (fs.existsSync(splitSrcPath)) fs.rmSync(splitSrcPath, { force: true });
  }

  const slicePaths = [];
  const slices = [];
  const ffconcatLines = ['ffconcat version 1.0'];
  let cursorMs = 0;
  let totalDurSec = 0;
  let totalFramesSum = 0;
  let totalBytesSum = 0;
  let allNbFramesKnown = true;

  for (let i = 0; i < accepted.length; i++) {
    const finalSlicePath = assertCacheContained(realCacheRoot, path.join(entryDir, `slice_${String(i).padStart(2, '0')}.mp4`));
    fs.renameSync(accepted[i].tmpPath, finalSlicePath);
    const sb = fs.statSync(finalSlicePath).size;
    if (sb > maxSliceBytes) {
      throw new StudioCliError(
        'SLICE_CAP_EXCEEDED',
        `Slice (${sb} bytes) exceeds --max-slice-mb ceiling (${maxSliceBytes} bytes).`,
        1,
        { actual_bytes: sb, max_slice_bytes: maxSliceBytes }
      );
    }
    const sm = probeMediaFile(finalSlicePath, sb, ffprobePath, ffmpegPath, { analyzeAudio: false });
    const durSec = sm.frame_count > 0 && fps > 0 ? (sm.frame_count / fps) : sm.video_stream_duration_sec;
    const nextMs = Math.round((totalDurSec + durSec) * 1000);
    slices.push({
      index: i,
      path: finalSlicePath,
      start_ms: cursorMs,
      end_ms: nextMs,
      source_start_ms: baseOffsetMs + cursorMs,
      source_end_ms: baseOffsetMs + nextMs,
      duration_ms: Math.max(1, nextMs - cursorMs),
      frame_count: sm.frame_count,
      size_bytes: sb
    });
    ffconcatLines.push(`file '${path.basename(finalSlicePath)}'`);
    ffconcatLines.push(`duration ${durSec.toFixed(6)}`);
    slicePaths.push(finalSlicePath);
    cursorMs = nextMs;
    totalDurSec += durSec;
    totalFramesSum += sm.frame_count;
    totalBytesSum += sb;
    if (!sm.nb_frames_known) allNbFramesKnown = false;
  }

  const concatPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.ffconcat'));
  fs.writeFileSync(concatPath, ffconcatLines.join('\n') + '\n', 'utf8');

  let audioInfo = {
    audio_state: workMeta.has_audio_stream ? 'NOT_ASSESSED' : 'NO_AUDIO_TRACK',
    active_audio_ratio: workMeta.has_audio_stream ? null : 0,
    max_volume_db: null
  };
  if (workMeta.has_audio_stream) {
    const audioRes = spawnSync(
      ffmpegPath,
      ['-hide_banner', '-nostats', '-f', 'concat', '-safe', '0', '-i', concatPath, '-vn', '-af', 'silencedetect=n=-45dB:d=0.1,volumedetect', '-f', 'null', '-'],
      { shell: false, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
    );
    if (!audioRes.error && audioRes.status === 0) {
      audioInfo = parseAudioFilterStderr(audioRes.stderr || '', totalDurSec);
    }
  }

  const aggDurationMs = Math.max(1, Math.round(totalDurSec * 1000));
  const sourceWindowMs = { start_ms: baseOffsetMs, end_ms: baseOffsetMs + aggDurationMs };
  const aggregatedMeta = {
    container_format: workMeta.container_format,
    duration_ms: aggDurationMs,
    duration_sec: Number(totalDurSec.toFixed(4)),
    video_stream_duration_sec: Number(totalDurSec.toFixed(4)),
    window_offset_ms: baseOffsetMs,
    source_window_ms: sourceWindowMs,
    width: workMeta.width,
    height: workMeta.height,
    fps: workMeta.fps,
    frame_count: totalFramesSum,
    frame_count_source: 'aggregated_slices',
    nb_frames_known: allNbFramesKnown,
    size_bytes: totalBytesSum,
    size_mb: Number((totalBytesSum / 1_000_000).toFixed(4)),
    slice_count: slicePaths.length,
    has_audio_stream: workMeta.has_audio_stream,
    audio_state: audioInfo.audio_state,
    active_audio_ratio: audioInfo.active_audio_ratio,
    max_volume_db: Number.isFinite(audioInfo.max_volume_db) ? Number(audioInfo.max_volume_db.toFixed(2)) : null
  };

  return {
    primaryMediaPath: slicePaths[0],
    concatPath,
    slicePaths,
    slices,
    metadata: aggregatedMeta
  };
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
  let transcriptPath = null;
  let captions = readLocalCaptions(null);
  let windowOffsetMs = 0;
  const originType = hasUrl ? 'url' : 'local';
  let originLabel = '';
  let sliceResult = null;

  try {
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
      if (effStartMs >= srcMeta.duration_ms || effEndMs <= effStartMs) {
        throw new StudioCliError('INVALID_WINDOW', `Window [${effStartMs}, ${effEndMs}] is outside clip duration (${srcMeta.duration_ms}ms).`, 1);
      }
      windowOffsetMs = effStartMs;

      const salt = `fetch:${windowSpec ? `${effStartMs}-${effEndMs}` : 'full'}:h${maxHeight}:s${maxSliceBytes}`;
      sourceRef = hashFileSourceRef(resolved, salt);
      entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
      fs.rmSync(entryDir, { recursive: true, force: true });
      fs.mkdirSync(entryDir, { recursive: true });

      const stem = resolved.slice(0, resolved.length - path.extname(resolved).length);
      for (const ext of ['.vtt', '.srt']) {
        if (fs.existsSync(stem + ext) && fs.statSync(stem + ext).isFile()) {
          captions = readLocalCaptions(fs.readFileSync(stem + ext, 'utf8'));
          break;
        }
      }

      sliceResult = autoSliceMediaToCap({
        realCacheRoot,
        entryDir,
        rawSourcePath: resolved,
        isAlreadyInEntryDir: false,
        windowSpec,
        windowOffsetMs,
        maxHeight,
        maxSliceBytes,
        ffmpegPath,
        ffprobePath
      });
    } else {
      const urlCheck = validateTargetUrl(values.url, false);
      if (!urlCheck.ok) {
        throw new StudioCliError('INVALID_URL', urlCheck.reason, 1);
      }
      originLabel = urlCheck.target;
      const ytDlpPath = requireBinary(binaries, 'yt_dlp', 'yt-dlp');
      const probeRes = spawnSync(
        ytDlpPath,
        [...buildYtDlpBaseArgs(), '--dump-single-json', '--skip-download', '--', urlCheck.target],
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
      const remoteDurationMs = Math.round(remoteDurationSec * 1000);
      if (windowSpec && remoteDurationMs > 0 && windowSpec.startMs >= remoteDurationMs) {
        throw new StudioCliError(
          'INVALID_WINDOW',
          `Window start ${windowSpec.startMs}ms is outside remote media duration (${remoteDurationMs}ms).`,
          1
        );
      }
      if (remoteDurationSec > MAX_UNWINDOWED_DURATION_SEC && !windowSpec && !allowFull) {
        throw new StudioCliError(
          'WINDOW_REQUIRED',
          `Remote media duration ${remoteDurationSec}s exceeds ${MAX_UNWINDOWED_DURATION_SEC}s; specify --window MM:SS-MM:SS or --allow-full.`,
          1,
          { duration_sec: remoteDurationSec, max_unwindowed_sec: MAX_UNWINDOWED_DURATION_SEC }
        );
      }
      windowOffsetMs = windowSpec ? windowSpec.startMs : 0;

      sourceRef = crypto
        .createHash('sha256')
        .update(`url:${urlCheck.target}:${windowSpec ? `${windowSpec.startMs}-${windowSpec.endMs}` : 'full'}:h${maxHeight}:s${maxSliceBytes}`, 'utf8')
        .digest('hex');
      entryDir = assertCacheContained(realCacheRoot, path.join(realCacheRoot, sourceRef));
      fs.rmSync(entryDir, { recursive: true, force: true });
      fs.mkdirSync(entryDir, { recursive: true });
      const outTpl = assertCacheContained(realCacheRoot, path.join(entryDir, 'downloaded_raw.%(ext)s'));
      const dlArgs = [
        ...buildYtDlpBaseArgs(),
        '--ffmpeg-location', path.dirname(ffmpegPath),
        '-f', `bestvideo[height<=${maxHeight}]+bestaudio/best[height<=${maxHeight}]/best`,
        '--merge-output-format', 'mp4',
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
      const downloadedRawPath = assertCacheContained(realCacheRoot, path.join(entryDir, mediaFile));
      for (const sf of dirFiles.filter(f => /\.(vtt|srt)$/i.test(f))) {
        fs.rmSync(assertCacheContained(realCacheRoot, path.join(entryDir, sf)), { force: true });
      }
      captions = readRemoteCaptions(ytDlpPath, urlCheck.target, ytInfo);

      sliceResult = autoSliceMediaToCap({
        realCacheRoot,
        entryDir,
        rawSourcePath: downloadedRawPath,
        isAlreadyInEntryDir: true,
        windowSpec,
        windowOffsetMs,
        maxHeight,
        maxSliceBytes,
        ffmpegPath,
        ffprobePath
      });
    }

    const clipStartMs = windowOffsetMs;
    const clipEndMs = clipStartMs + sliceResult.metadata.duration_ms;
    const sourceWindowMs = { start_ms: clipStartMs, end_ms: clipEndMs };

    if (captions.caption_status === 'available') {
      const filteredCues = captions.cues.filter(cue => cue.end_ms > clipStartMs && cue.start_ms < clipEndMs);
      transcriptPath = assertCacheContained(realCacheRoot, path.join(entryDir, 'media.transcript.json'));
      fs.writeFileSync(
        transcriptPath,
        JSON.stringify({
          schema_version: 1,
          source_window_ms: sourceWindowMs,
          ...describeCaptions(captions.caption_status, captions.caption_provenance),
          cues: filteredCues
        }, null, 2) + '\n',
        'utf8'
      );
    }

    registerMediaInCache(realCacheRoot, sourceRef, {
      origin_type: originType,
      origin: originLabel,
      window_offset_ms: clipStartMs,
      source_window_ms: sourceWindowMs,
      media_path: sliceResult.primaryMediaPath,
      concat_path: sliceResult.concatPath,
      slice_paths: sliceResult.slicePaths,
      slices: sliceResult.slices,
      caption_status: captions.caption_status,
      transcript_path: transcriptPath,
      metadata: sliceResult.metadata
    });
  } catch (err) {
    if (entryDir) {
      try { removeContainedDir(realCacheRoot, entryDir); } catch { /* ignore cleanup error */ }
      const manifest = readManifest(realCacheRoot);
      if (sourceRef && manifest.entries[sourceRef]) {
        delete manifest.entries[sourceRef];
        writeManifestAtomic(realCacheRoot, manifest);
      }
    }
    throw err;
  }

  const pruneReport = pruneCache(realCacheRoot, {
    maxBytes,
    ttlMs,
    protectedRef: sourceRef
  });

  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: sourceRef,
      window_offset_ms: sliceResult.metadata.window_offset_ms,
      source_window_ms: sliceResult.metadata.source_window_ms,
      media_path: sliceResult.primaryMediaPath,
      concat_path: sliceResult.concatPath,
      slice_paths: sliceResult.slicePaths,
      slices: sliceResult.slices,
      ...describeCaptions(captions.caption_status, captions.caption_provenance),
      caption_request: captions.caption_request ?? null,
      transcript_path: transcriptPath,
      size_bytes: sliceResult.metadata.size_bytes,
      size_mb: sliceResult.metadata.size_mb,
      metadata: sliceResult.metadata,
      cache_prune: pruneReport
    }
  };
}

function parseViewCrop(raw, width, height) {
  if (raw === undefined) return null;
  const parts = String(raw).split(',').map(part => part.trim());
  const [x, y, w, h] = parts.map(Number);
  if (parts.length !== 4 || parts.some(part => !/^\d+$/.test(part)) ||
      ![x, y, w, h].every(Number.isSafeInteger) || w < 1 || h < 1 || x + w > width || y + h > height) {
    throw new StudioCliError('INVALID_CROP', `--crop must be x,y,w,h within the ${width}x${height} source frame.`, 1);
  }
  return { x, y, width: w, height: h };
}

function fitViewFrame(width, height, maxWidth, maxHeight) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

async function decodeViewFrames({ ffmpegPath, inputArgs, startMs, endMs, fps, limit, crop, width, height, onFrame }) {
  const start = (startMs / 1000).toFixed(6);
  const end = (endMs / 1000).toFixed(6);
  const bucket = time => `min(${limit - 1},floor((${time}-${start})*${fps}+1e-7))`;
  // Select the first decoded frame in each occupied time bucket, preserving its PTS.
  const select = `select='gte(t,${start})*lt(t,${end})*if(isnan(prev_selected_t),1,gt(${bucket('t')},${bucket('prev_selected_t')}))'`;
  const filters = [
    `trim=end=${(endMs / 1000 + 1).toFixed(6)}`,
    select,
    'format=rgb24',
    ...(crop ? [`crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}:exact=1`] : []),
    `scale=${width}:${height}:flags=bicubic`,
    'showinfo=checksum=0'
  ];
  const args = [
    '-hide_banner', '-nostats', '-loglevel', 'info', '-xerror', '-copyts', '-start_at_zero',
    '-noautorotate', '-noaccurate_seek', '-ss', start, ...inputArgs,
    '-map', '0:v:0', '-an', '-filter_threads', '1', '-vf', filters.join(','),
    '-fps_mode', 'passthrough', '-enc_time_base', 'filter', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'
  ];
  const child = spawn(ffmpegPath, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let spawnError = null;
  child.on('error', err => { spawnError = err; });
  const finished = new Promise(resolve => child.once('close', resolve));

  const timestamps = [];
  let timeBaseMs = 0;
  let stderrTail = '';
  let stderrLine = '';
  let stderrEnded = false;
  let notifyTimestamp;
  // showinfo writes each selected frame's integer PTS and time base before raw pixels.
  // The OS can deliver the two pipes in either order, so wait for the matching PTS.
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    stderrTail = (stderrTail + chunk).slice(-8192);
    const lines = (stderrLine + chunk).split(/\r?\n/);
    stderrLine = lines.pop().slice(-8192);
    for (const line of lines) {
      if (!line.includes('Parsed_showinfo_')) continue;
      const config = /config in time_base:\s*(\d+)\/(\d+)/.exec(line);
      if (config) timeBaseMs = Number(config[1]) * 1000 / Number(config[2]);
      const pts = /\bn:\s*\d+\s+pts:\s*(-?\d+)\s+pts_time:/.exec(line);
      if (pts && timestamps.length <= limit) {
        timestamps.push(timeBaseMs > 0 ? Number(pts[1]) * timeBaseMs : NaN);
      }
    }
    notifyTimestamp?.();
  });
  child.stderr.on('close', () => {
    stderrEnded = true;
    notifyTimestamp?.();
  });

  const frame = Buffer.allocUnsafe(width * height * 3);
  let filled = 0;
  let index = 0;
  try {
    for await (const chunk of child.stdout) {
      let offset = 0;
      while (offset < chunk.length) {
        const length = Math.min(frame.length - filled, chunk.length - offset);
        chunk.copy(frame, filled, offset, offset + length);
        filled += length;
        offset += length;
        if (filled !== frame.length) continue;

        while (timestamps.length <= index && !stderrEnded) {
          await new Promise(resolve => { notifyTimestamp = resolve; });
        }
        notifyTimestamp = undefined;
        const timestampMs = timestamps[index];
        if (!Number.isFinite(timestampMs) || index >= limit) {
          throw new StudioCliError('VIEW_DECODE_FAILED', `Invalid decoded PTS for view frame ${index}.`, 1);
        }
        onFrame(frame, timestampMs);
        index++;
        filled = 0;
      }
    }
    const code = await finished;
    if (spawnError || code !== 0 || filled !== 0 || index !== timestamps.length) {
      const reason = spawnError?.message || (code !== 0 ? stderrTail.trim() : 'Unpaired pixels and decoded PTS.');
      throw new StudioCliError('VIEW_DECODE_FAILED', `ffmpeg frame decode failed: ${reason || `exit ${code}`}`, 1);
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await finished;
  }
}

function readTranscriptExcerpt(realCacheRoot, entry, startMs, endMs) {
  if (!entry.transcript_path) {
    return { ...describeCaptions(entry.caption_status || 'none'), transcript_excerpt: [] };
  }
  const transcriptPath = assertCacheContained(realCacheRoot, entry.transcript_path);
  try {
    const transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
    if (Array.isArray(transcript.cues)) {
      const provenance = transcript.caption_provenance;
      const validRemoteProvenance = (provenance?.kind === 'human_cc' || provenance?.kind === 'auto_cc')
        && typeof provenance.language === 'string' && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(provenance.language);
      const kind = entry.origin_type === 'local' ? 'local_unknown' : 'unknown';
      return {
        ...describeCaptions('available', validRemoteProvenance && entry.origin_type === 'url' ? provenance : { kind, language: null }),
        transcript_excerpt: transcript.cues.filter(cue => cue.end_ms > startMs && cue.start_ms < endMs)
      };
    }
  } catch { /* Keep unreadable caption artifacts unverified. */ }
  return { ...describeCaptions('unknown'), transcript_excerpt: [] };
}

function extractViewAudio({ ffmpegPath, inputArgs, realCacheRoot, entryDir, localPageStartMs, windowMs, maxBytes }) {
  const viewsDir = assertCacheContained(realCacheRoot, path.join(entryDir, 'views'));
  fs.mkdirSync(viewsDir, { recursive: true });
  const audioDir = fs.mkdtempSync(path.join(viewsDir, `audio_${localPageStartMs}_${windowMs}_`));
  const audioPath = assertCacheContained(realCacheRoot, path.join(audioDir, 'audio.m4a'));
  const seek = ['-ss', (localPageStartMs / 1000).toFixed(6)];
  // The concat demuxer does not support the same input seeking as a single file.
  const seekInput = inputArgs[0] === '-i' ? [...seek, ...inputArgs] : [...inputArgs, ...seek];
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-n', ...seekInput,
    '-t', (windowMs / 1000).toFixed(6), '-map', '0:a:0', '-vn', '-sn', '-dn',
    '-c:a', 'aac', '-b:a', '128k', '-abort_on', 'empty_output', '-fs', String(maxBytes + 1), '--', audioPath
  ];

  try {
    const result = spawnSync(ffmpegPath, args, { shell: false, encoding: 'utf8', windowsHide: true });
    const audioBytes = fs.statSync(audioPath, { throwIfNoEntry: false })?.size || 0;
    if (audioBytes > maxBytes) {
      throw new StudioCliError(
        'SLICE_CAP_EXCEEDED',
        `View audio exceeds the ${maxBytes}-byte slice cap. Narrow --start/--end or paginate with --page-ms and --cursor.`,
        1, { actual_bytes: audioBytes, max_slice_bytes: maxBytes }
      );
    }
    if (result.error || result.status !== 0 || audioBytes === 0) {
      const detail = (result.stderr || result.error?.message || 'empty output').trim();
      throw new StudioCliError('AUDIO_EXTRACT_FAILED', `ffmpeg audio extraction failed: ${detail}`, 1);
    }
    return { audio_path: audioPath, audio_bytes: audioBytes };
  } catch (error) {
    fs.rmSync(audioPath, { force: true });
    fs.rmdirSync(audioDir);
    throw error;
  }
}

async function runViewCommand(values) {
  if (values['source-ref'] === undefined) {
    throw new StudioCliError('CLI_USAGE_ERROR', 'view requires --source-ref <id>.', 2);
  }
  if (values['audio-only'] && values['frames-only']) {
    throw new StudioCliError('CLI_USAGE_ERROR', '--audio-only and --frames-only cannot be used together.', 2);
  }
  const mode = String(values.mode || 'sparse').trim().toLowerCase();
  if (mode !== 'sparse' && mode !== 'dense') {
    throw new StudioCliError('CLI_USAGE_ERROR', `Invalid --mode '${mode}' (expected sparse|dense).`, 2);
  }
  const cols = Math.round(parsePositiveNumber(values.cols ?? '4', '--cols'));
  if (cols < 1 || cols > 16) {
    throw new StudioCliError('CLI_USAGE_ERROR', '--cols must be between 1 and 16.', 2);
  }
  const maxSliceMb = parsePositiveNumber(values['max-slice-mb'] ?? DEFAULT_MAX_SLICE_MB, '--max-slice-mb');
  const maxSliceBytes = Math.round(maxSliceMb * 1_000_000);

  const realCacheRoot = ensureCacheRoot(values['cache-dir']);
  const { binaries } = resolveBinaries(values['bin-dir'], process.env);
  const ffmpegPath = requireBinary(binaries, 'ffmpeg', 'ffmpeg');
  const { entry, entryDir } = touchSourceRefEntry(realCacheRoot, values['source-ref']);
  const meta = entry.metadata;
  const resolvedInput = resolveEntryFfmpegInput(realCacheRoot, entry);
  if (resolvedInput.sourceChanged) {
    throw new StudioCliError('SOURCE_CHANGED', 'Local media changed since registration. Run metadata again.', 1, {
      source_ref: entry.source_ref
    });
  }
  if (!resolvedInput.ok) {
    throw new StudioCliError('CORRUPT_OR_UNREADABLE_MEDIA', `Cached media missing for source_ref '${entry.source_ref}'.`, 1);
  }

  const clipStartMs = Math.max(0, Math.round(Number(entry.window_offset_ms ?? meta.window_offset_ms ?? 0) || 0));
  const totalDurationMs = meta.duration_ms;
  const clipEndMs = clipStartMs + totalDurationMs;

  let totalStartMs = clipStartMs;
  let totalEndMs = clipEndMs;
  try {
    if (values.start !== undefined) totalStartMs = parseTimestampMs(values.start, 'ms');
    if (values.end !== undefined) totalEndMs = parseTimestampMs(values.end, 'ms');
  } catch (err) {
    throw new StudioCliError('INVALID_WINDOW', err.message, 1);
  }
  if (
    !Number.isFinite(totalStartMs) ||
    !Number.isFinite(totalEndMs) ||
    totalStartMs < clipStartMs ||
    totalEndMs > clipEndMs ||
    totalEndMs <= totalStartMs
  ) {
    throw new StudioCliError(
      'INVALID_WINDOW',
      `Invalid view window [${totalStartMs}, ${totalEndMs}] outside cached source range [${clipStartMs}, ${clipEndMs}].`,
      1,
      { source_window_ms: { start_ms: clipStartMs, end_ms: clipEndMs } }
    );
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
  const localPageStartMs = pageStartMs - clipStartMs;
  const localPageEndMs = pageEndMs - clipStartMs;
  const windowMs = pageEndMs - pageStartMs;
  const windowSec = windowMs / 1000;
  if (values['audio-only']) {
    const transcript = readTranscriptExcerpt(realCacheRoot, entry, pageStartMs, pageEndMs);
    const audioState = meta.audio_state || 'NOT_ASSESSED';
    const noTrack = audioState === 'NO_AUDIO_TRACK' || meta.has_audio_stream === false;
    const audio = noTrack
      ? { audio_path: null, audio_bytes: 0 }
      : extractViewAudio({
        ffmpegPath,
        inputArgs: resolvedInput.inputArgs,
        realCacheRoot,
        entryDir,
        localPageStartMs,
        windowMs,
        maxBytes: Math.min(maxSliceBytes, DEFAULT_MAX_SLICE_MB * 1_000_000)
      });
    touchSourceRefEntry(realCacheRoot, entry.source_ref);
    return {
      exitCode: 0,
      payload: {
        ok: true,
        source_ref: entry.source_ref,
        mode,
        audio_only: true,
        window_offset_ms: clipStartMs,
        source_window_ms: { start_ms: clipStartMs, end_ms: clipEndMs },
        window_ms: { start_ms: pageStartMs, end_ms: pageEndMs, duration_ms: windowMs },
        total_window_ms: { start_ms: totalStartMs, end_ms: totalEndMs },
        effective_fps: 0,
        sampled_frame_count: 0,
        sampled_timestamps_ms: [],
        clip_slice_path: null,
        clip_slice_bytes: 0,
        contact_sheet_path: null,
        frame_paths: [],
        ...audio,
        audio_state: noTrack ? 'NO_AUDIO_TRACK' : audioState,
        audio_consumption_status: noTrack ? 'NO_AUDIO_TRACK' : 'AUDIO_UNREAD',
        ...transcript,
        next_cursor: nextCursor
      }
    };
  }
  const maxFps = mode === 'sparse' ? 0.2 : 60;
  const shortClipSparseOverride = mode === 'sparse' && values.fps === undefined && windowSec < 40;
  const defaultSparseCount = shortClipSparseOverride ? 8 : Math.min(12, Math.floor(windowSec * 0.2));
  const effectiveFps = values.fps === undefined ? (mode === 'sparse' ? defaultSparseCount / windowSec : 4) : Number(values.fps);
  if (!Number.isFinite(effectiveFps) || effectiveFps <= 0 || (!shortClipSparseOverride && effectiveFps > maxFps)) {
    throw new StudioCliError('INVALID_FPS', `${mode} mode requires 0 < --fps <= ${maxFps} (got '${values.fps}').`, 1);
  }

  const requestedFrames = Math.round(windowSec * effectiveFps * 1e6) / 1e6;
  if (requestedFrames > MAX_VIEW_FRAMES) {
    throw new StudioCliError(
      'FRAME_WINDOW_EXCEEDED',
      `Window (${windowMs}ms @ ${effectiveFps} fps = ${requestedFrames} frames) exceeds ${MAX_VIEW_FRAMES}-frame limit; narrow --start/--end or paginate with --page-ms <ms> and --cursor <ms>.`,
      1,
      { requested_frames: requestedFrames, max_frames: MAX_VIEW_FRAMES }
    );
  }
  const sampleLimit = Math.max(1, mode === 'sparse' ? Math.floor(requestedFrames) : Math.ceil(requestedFrames));
  const sampleFps = mode === 'sparse' ? sampleLimit / windowSec : effectiveFps;

  const crop = parseViewCrop(values.crop, meta.width, meta.height);
  const sourceWidth = crop?.width ?? meta.width;
  const sourceHeight = crop?.height ?? meta.height;
  const resolution = values.resolution === undefined ? null : Number(values.resolution);
  if (resolution !== null && (!Number.isInteger(resolution) || resolution < 1 || resolution > 2048)) {
    throw new StudioCliError('INVALID_RESOLUTION', '--resolution must be a maximum width from 1 to 2048 pixels.', 1);
  }

  // Bound the combined pixel count of the retained thumbnails and composed sheet.
  const sheetCols = Math.min(cols, sampleLimit);
  const pixelsPerCell = Math.floor(8_000_000 / sampleLimit);
  const maxThumbWidth = Math.min(960, Math.floor((1920 - 4 * (sheetCols + 1)) / sheetCols), Math.floor(pixelsPerCell / 12));
  const thumbWidth = Math.min(maxThumbWidth, Math.max(1, Math.floor(Math.sqrt(pixelsPerCell * sourceWidth / sourceHeight))));
  const defaultWidth = values['extract-frames'] ? 1280 : thumbWidth;
  const { width: viewW, height: viewH } = fitViewFrame(sourceWidth, sourceHeight, resolution ?? defaultWidth, 4096);
  const thumb = fitViewFrame(viewW, viewH, thumbWidth, Math.floor(pixelsPerCell / thumbWidth));

  const viewsDir = assertCacheContained(realCacheRoot, path.join(entryDir, 'views'));
  fs.mkdirSync(viewsDir, { recursive: true });
  const settingsHash = crypto.createHash('sha256')
    .update(JSON.stringify([crop, resolution, viewW, viewH, sampleFps, effectiveFps, cols, values['frames-only'], values['extract-frames'], maxSliceBytes]))
    .digest('hex').slice(0, 12);
  const tag = `${mode}_${pageStartMs}_${pageEndMs}_${settingsHash}`;
  let clipSlicePath = null;
  let clipSliceBytes = 0;
  if (!values['frames-only']) {
    clipSlicePath = assertCacheContained(realCacheRoot, path.join(viewsDir, `slice_${tag}.mp4`));
    sliceMediaSegmentWithInputArgs(
      ffmpegPath,
      resolvedInput.inputArgs,
      clipSlicePath,
      localPageStartMs,
      localPageEndMs,
      Math.min(meta.height || 720, 720),
      meta.height || 720,
      meta.has_audio_stream
    );
    clipSliceBytes = fs.statSync(clipSlicePath).size;
    if (clipSliceBytes > maxSliceBytes) {
      fs.rmSync(clipSlicePath, { force: true });
      throw new StudioCliError(
        'SLICE_CAP_EXCEEDED',
        `View clip slice (${clipSliceBytes} bytes) exceeds --max-slice-mb ceiling (${maxSliceBytes} bytes); narrow --start/--end or paginate with --page-ms <ms> and --cursor <ms>.`,
        1,
        { actual_bytes: clipSliceBytes, max_slice_bytes: maxSliceBytes }
      );
    }
  }

  const framePaths = [];
  const sheetFrames = [];
  const framesDir = values['extract-frames'] ? assertCacheContained(realCacheRoot, path.join(viewsDir, `frames_${tag}`)) : null;
  await decodeViewFrames({
    ffmpegPath,
    inputArgs: resolvedInput.inputArgs,
    startMs: localPageStartMs,
    endMs: localPageEndMs,
    fps: sampleFps,
    limit: sampleLimit,
    crop,
    width: viewW,
    height: viewH,
    onFrame(rgb, localTimestampMs) {
      const timestampMs = Math.round(localTimestampMs + clipStartMs);
      if (framesDir) {
        if (framePaths.length === 0) fs.mkdirSync(framesDir, { recursive: true });
        const index = String(framePaths.length).padStart(4, '0');
        const framePath = assertCacheContained(realCacheRoot, path.join(framesDir, `frame_${index}_${timestampMs}ms.png`));
        fs.writeFileSync(framePath, encodeRgb24FramePng(rgb, viewW, viewH, '', viewW).png);
        framePaths.push(framePath);
      }
      const rgb24 = resizeRgb24(rgb, viewW, viewH, thumb.width, thumb.height);
      sheetFrames.push({ ...thumb, rgb24: rgb24 === rgb ? Buffer.from(rgb) : rgb24, timestampMs });
    }
  });

  let sheet = null;
  let contactSheetPath = null;
  if (sheetFrames.length > 0) {
    sheet = composeContactSheetRgba(sheetFrames, cols);
    contactSheetPath = assertCacheContained(realCacheRoot, path.join(viewsDir, `sheet_${tag}.png`));
    fs.writeFileSync(contactSheetPath, sheet.png);
  }

  const transcript = readTranscriptExcerpt(realCacheRoot, entry, pageStartMs, pageEndMs);

  touchSourceRefEntry(realCacheRoot, entry.source_ref);

  return {
    exitCode: 0,
    payload: {
      ok: true,
      source_ref: entry.source_ref,
      mode,
      window_offset_ms: clipStartMs,
      source_window_ms: { start_ms: clipStartMs, end_ms: clipEndMs },
      window_ms: { start_ms: pageStartMs, end_ms: pageEndMs, duration_ms: windowMs },
      total_window_ms: { start_ms: totalStartMs, end_ms: totalEndMs },
      effective_fps: Number(effectiveFps.toFixed(6)),
      short_clip_sparse_override: shortClipSparseOverride,
      timestamp_basis: entry.origin_type === 'url' || (entry.origin_type === 'local' && entry.media_path !== entry.origin)
        ? 'cached_media_pts_plus_window_offset'
        : 'local_media_pts',
      sampled_frame_count: sheetFrames.length,
      rendered_cell_count: sheet?.renderedCells ?? 0,
      grid_cols: sheet?.cols ?? 0,
      grid_rows: sheet?.rows ?? 0,
      contact_sheet_dimensions: sheet ? { width: sheet.width, height: sheet.height } : null,
      sampled_timestamps_ms: sheetFrames.map(f => f.timestampMs),
      frame_dimensions: sheet ? { width: viewW, height: viewH } : null,
      crop,
      clip_slice_path: clipSlicePath,
      clip_slice_bytes: clipSliceBytes,
      contact_sheet_path: contactSheetPath,
      frame_paths: framePaths,
      audio_state: meta.audio_state || 'NOT_ASSESSED',
      ...transcript,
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
  const resolvedInput = resolveEntryFfmpegInput(realCacheRoot, entry);

  if (!resolvedInput.ok) {
    return {
      exitCode: 1,
      payload: {
        ok: false,
        error_code: resolvedInput.sourceChanged ? 'SOURCE_CHANGED' : 'MOTION_NOT_ASSESSED',
        message: resolvedInput.sourceChanged
          ? 'Local media changed since registration. Run metadata again.'
          : 'Media file or slice is missing or 0 bytes.',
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

  const clipStartMs = Math.max(0, Math.round(Number(entry.window_offset_ms ?? meta.window_offset_ms ?? 0) || 0));
  const frameBytes = dstW * dstH * 3;
  const expectedFrames = meta.nb_frames_known && Number.isInteger(meta.frame_count) ? meta.frame_count : null;
  const acc = createMotionAccumulator({
    width: dstW,
    height: dstH,
    srcWidth: srcW,
    srcHeight: srcH,
    fps: meta.fps || 24,
    windowOffsetMs: clipStartMs,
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
        ...resolvedInput.inputArgs,
        '-an',
        '-fps_mode', 'passthrough',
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
      const leftTs = formatTimestampMs(clipStartMs + Math.round((pair.from_frame * 1000) / (meta.fps || 24)));
      const rightTs = formatTimestampMs(clipStartMs + Math.round((pair.to_frame * 1000) / (meta.fps || 24)));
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
      window_offset_ms: clipStartMs,
      source_window_ms: { start_ms: clipStartMs, end_ms: clipStartMs + (Number(meta.duration_ms) || 0) },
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
        'audio-only': { type: 'boolean', default: false },
        'frames-only': { type: 'boolean', default: false },
        'extract-frames': { type: 'boolean', default: false },
        crop: { type: 'string' },
        resolution: { type: 'string' },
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
