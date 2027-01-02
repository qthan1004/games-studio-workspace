import { encodePngRgba } from '../art-qa-measure.mjs';

export const MOTION_PROFILES = {
  general: { k: 3.5, absPopFloor: 8.0, loopFactor: 3.0, absSeamFloor: 8.0, checkLoopSeam: false },
  turntable: { k: 3.0, absPopFloor: 6.0, loopFactor: 2.5, absSeamFloor: 6.0, checkLoopSeam: true },
  'rig-test': { k: 3.0, absPopFloor: 6.0, loopFactor: 3.0, absSeamFloor: 7.0, checkLoopSeam: false },
  loop: { k: 3.2, absPopFloor: 7.0, loopFactor: 2.5, absSeamFloor: 6.0, checkLoopSeam: true },
  gameplay: { k: 4.5, absPopFloor: 14.0, loopFactor: 3.5, absSeamFloor: 12.0, checkLoopSeam: false }
};

export const FREEZE_MAD_CEILING = 0.6;
export const FREEZE_MIN_TRANSITIONS = 3;

const FONT_5X7 = {
  '0': [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  '1': [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  '2': [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
  '3': [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  '4': [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  '5': [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  '6': [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  '7': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  '8': [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  '9': [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
  ':': [0b00000, 0b00100, 0b00100, 0b00000, 0b00100, 0b00100, 0b00000],
  '.': [0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b00110, 0b00110],
  '-': [0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000],
  '/': [0b00001, 0b00010, 0b00010, 0b00100, 0b01000, 0b01000, 0b10000],
  '=': [0b00000, 0b00000, 0b11111, 0b00000, 0b11111, 0b00000, 0b00000],
  ' ': [0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b00000],
  'A': [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  'C': [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
  'D': [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
  'E': [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  'F': [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  'L': [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  'M': [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  'N': [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
  'O': [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  'P': [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  'R': [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  'S': [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  'T': [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  'Z': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111]
};

function parseSingleRational(raw) {
  if (raw === null || raw === undefined) return 0;
  const s = String(raw).trim();
  if (!s || s === 'N/A') return 0;
  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length !== 2) return 0;
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0 || den < 0 || num <= 0) return 0;
    return num / den;
  }
  const val = Number(s);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

// Parse ffprobe avg_frame_rate with safe zero-denominator fallback to r_frame_rate.
export function parseRationalFps(avgFrameRate, rFrameRate = '') {
  const primary = parseSingleRational(avgFrameRate);
  if (primary > 0 && primary <= 1000) return Number(primary.toFixed(6));
  const fallback = parseSingleRational(rFrameRate);
  if (fallback > 0 && fallback <= 1000) return Number(fallback.toFixed(6));
  return 0;
}

// Parse dB text from ffmpeg volumedetect including explicit -inf digital silence.
export function parseDbValue(raw) {
  if (raw === null || raw === undefined) return Number.NaN;
  const s = String(raw).trim().replace(/\s*dB$/i, '').trim();
  if (!s) return Number.NaN;
  if (/^-inf(?:inity)?$/i.test(s)) return -Infinity;
  if (/^\+?inf(?:inity)?$/i.test(s)) return Infinity;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

// Classify audio activity from silencedetect + volumedetect stderr output.
export function parseAudioFilterStderr(stderrText, durationSec) {
  const text = String(stderrText || '');
  const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const maxMatch = text.match(/max_volume:\s*([^\r\n]+?)(?:\s*dB|\s*$)/im);
  const meanMatch = text.match(/mean_volume:\s*([^\r\n]+?)(?:\s*dB|\s*$)/im);
  const maxVolumeDb = maxMatch ? parseDbValue(maxMatch[1]) : Number.NaN;
  const meanVolumeDb = meanMatch ? parseDbValue(meanMatch[1]) : Number.NaN;
  const hasVolume = !Number.isNaN(maxVolumeDb);

  let totalSilenceSec = 0;
  let openStart = null;
  let sawSilenceTag = false;
  const eventRe = /silence_(start|end):\s*(-?\d+(?:\.\d+)?)/g;
  for (const m of text.matchAll(eventRe)) {
    sawSilenceTag = true;
    const kind = m[1];
    const ts = Math.max(0, Number(m[2]));
    if (!Number.isFinite(ts)) continue;
    if (kind === 'start') {
      if (openStart === null) openStart = ts;
    } else if (kind === 'end') {
      const start = openStart !== null ? openStart : 0;
      const clampedEnd = dur > 0 ? Math.min(dur, ts) : ts;
      const clampedStart = dur > 0 ? Math.min(dur, start) : start;
      if (clampedEnd > clampedStart) totalSilenceSec += (clampedEnd - clampedStart);
      openStart = null;
    }
  }
  if (openStart !== null && dur > 0) {
    const clampedStart = Math.min(dur, openStart);
    if (dur > clampedStart) totalSilenceSec += (dur - clampedStart);
  }
  if (!hasVolume && !sawSilenceTag) {
    return {
      audio_state: 'NOT_ASSESSED',
      active_audio_ratio: null,
      max_volume_db: null,
      mean_volume_db: null
    };
  }
  const activeRatio = dur > 0
    ? Number(Math.max(0, Math.min(1, (dur - Math.min(dur, totalSilenceSec)) / dur)).toFixed(4))
    : (hasVolume && maxVolumeDb > -45 ? 1 : 0);
  const isSilent = (hasVolume && maxVolumeDb <= -45) || activeRatio < 0.05;
  return {
    audio_state: isSilent ? 'MOSTLY_SILENT' : 'HAS_ACTIVE_AUDIO',
    active_audio_ratio: activeRatio,
    max_volume_db: hasVolume ? maxVolumeDb : null,
    mean_volume_db: !Number.isNaN(meanVolumeDb) ? meanVolumeDb : null
  };
}

function parseClockToMs(raw) {
  const s = String(raw).trim();
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
  if (!m) return Number.NaN;
  const hours = m[1] !== undefined ? Number(m[1]) : 0;
  const mins = Number(m[2]);
  const secs = Number(m[3]);
  if (secs >= 60 || (m[1] !== undefined && mins >= 60)) return Number.NaN;
  const frac = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
  return ((hours * 3600) + (mins * 60) + secs) * 1000 + frac;
}

// Parse MM:SS(.mmm), HH:MM:SS(.mmm), <n>ms, <n>s, or plain integer milliseconds.
export function parseTimestampMs(raw, plainUnit = 'ms') {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) throw new Error(`Invalid timestamp: ${raw}`);
    return Math.round(raw * (plainUnit === 's' ? 1000 : 1));
  }
  const s = String(raw ?? '').trim();
  if (!s || s.startsWith('-')) throw new Error(`Invalid timestamp: ${raw}`);
  if (s.includes(':')) {
    const ms = parseClockToMs(s);
    if (!Number.isFinite(ms) || ms < 0) throw new Error(`Invalid clock timestamp: ${raw}`);
    return Math.round(ms);
  }
  const msMatch = s.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msMatch) return Math.round(Number(msMatch[1]));
  const secMatch = s.match(/^(\d+(?:\.\d+)?)s$/i);
  if (secMatch) return Math.round(Number(secMatch[1]) * 1000);
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const v = Number(s);
    return Math.round(plainUnit === 's' ? v * 1000 : v);
  }
  throw new Error(`Invalid timestamp format: ${raw}`);
}

// Format integer milliseconds as MM:SS.mmm for burned contact sheet and QA stamps.
export function formatTimestampMs(ms) {
  const safe = Math.max(0, Math.round(Number(ms) || 0));
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const remMs = safe % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(remMs).padStart(3, '0')}`;
}

// Parse --window MM:SS-MM:SS rejecting negative values and end <= start.
export function parseWindowSpec(windowStr) {
  const raw = String(windowStr ?? '').trim();
  if (!raw || raw.startsWith('-')) throw new Error(`Invalid window: ${windowStr}`);
  const parts = raw.split('-');
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
    throw new Error(`Invalid window specification: ${windowStr}`);
  }
  const startMs = parseTimestampMs(parts[0].trim(), 's');
  const endMs = parseTimestampMs(parts[1].trim(), 's');
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs) {
    throw new Error(`Window end must exceed start: ${windowStr}`);
  }
  return { startMs, endMs, durationMs: endMs - startMs };
}

// Enforce strict http(s) or ytsearch1..10 target syntax without trimming whitespace leaks.
export function validateTargetUrl(rawUrl, allowSearch = false) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.startsWith('-')) {
    return { ok: false, reason: 'URL must be a non-empty string not starting with "-".' };
  }
  if (/^https?:\/\/\S+$/.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, reason: `Unsupported URL protocol: ${parsed.protocol}` };
      }
      return { ok: true, kind: 'url', target: rawUrl };
    } catch {
      return { ok: false, reason: 'Malformed HTTP(S) URL.' };
    }
  }
  if (allowSearch && /^ytsearch(?:[1-9]|10):[^\r\n]+$/.test(rawUrl)) {
    const query = rawUrl.slice(rawUrl.indexOf(':') + 1).trim();
    if (!query) return { ok: false, reason: 'Empty ytsearch query.' };
    return { ok: true, kind: 'ytsearch', target: rawUrl, query };
  }
  return {
    ok: false,
    reason: allowSearch
      ? 'Target must match ^https?://\\S+$ or ^ytsearch(1..10):<query>$.'
      : 'Target must match ^https?://\\S+$.'
  };
}

function cleanCueLine(line) {
  return String(line || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// Parse .vtt or .srt text into deduplicated transcript cues handling . and , separators.
export function parseSubtitlesToTranscript(rawText) {
  const normalized = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const timeRe = /^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})(?:\s+.*)?$/;
  const rawCues = [];

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/i.test(lines[0])) continue;
    let timeIdx = -1;
    for (let i = 0; i < Math.min(3, lines.length); i++) {
      if (timeRe.test(lines[i])) {
        timeIdx = i;
        break;
      }
    }
    if (timeIdx === -1) continue;
    const match = lines[timeIdx].match(timeRe);
    const startMs = parseClockToMs(match[1]);
    const endMs = parseClockToMs(match[2]);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const cleanedLines = lines.slice(timeIdx + 1).map(cleanCueLine).filter(Boolean);
    if (cleanedLines.length === 0) continue;
    const dedupedWithin = [];
    for (const cl of cleanedLines) {
      if (dedupedWithin.length === 0 || dedupedWithin[dedupedWithin.length - 1] !== cl) {
        dedupedWithin.push(cl);
      }
    }
    rawCues.push({ start_ms: startMs, end_ms: endMs, lines: dedupedWithin, text: dedupedWithin.join(' ') });
  }

  const cues = [];
  for (const cue of rawCues) {
    if (cues.length === 0) {
      cues.push({ start_ms: cue.start_ms, end_ms: cue.end_ms, text: cue.text });
      continue;
    }
    const prev = cues[cues.length - 1];
    if (cue.text === prev.text && cue.start_ms <= prev.end_ms + 500) {
      prev.end_ms = Math.max(prev.end_ms, cue.end_ms);
      continue;
    }
    if (cue.text.startsWith(prev.text + ' ') && (prev.end_ms - prev.start_ms) <= 250 && cue.start_ms <= prev.end_ms + 100) {
      prev.end_ms = cue.end_ms;
      prev.text = cue.text;
      continue;
    }
    let trimmedText = cue.text;
    if (cue.start_ms <= prev.end_ms + 400 && trimmedText.startsWith(prev.text + ' ')) {
      trimmedText = trimmedText.slice(prev.text.length).trim();
    } else if (cue.lines.length >= 2 && prev.text.endsWith(cue.lines[0]) && cue.start_ms <= prev.end_ms + 400) {
      trimmedText = cue.lines.slice(1).join(' ').trim();
    }
    if (!trimmedText) {
      prev.end_ms = Math.max(prev.end_ms, cue.end_ms);
      continue;
    }
    cues.push({ start_ms: cue.start_ms, end_ms: cue.end_ms, text: trimmedText });
  }
  return cues;
}

// Parse opt-in --ignore-rect x,y,w,h without ever masking pixels when omitted.
export function parseIgnoreRect(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const parts = String(raw).split(',').map(s => Number(s.trim()));
  if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) {
    throw new Error(`Invalid --ignore-rect '${raw}' (expected x,y,w,h).`);
  }
  const [x, y, w, h] = parts;
  if (x < 0 || y < 0 || w <= 0 || h <= 0) {
    throw new Error(`Invalid --ignore-rect bounds '${raw}' (x>=0, y>=0, w>0, h>0).`);
  }
  return { x, y, w, h };
}

function buildIgnoreMask(width, height, ignoreRect, srcWidth = width, srcHeight = height) {
  if (!ignoreRect) return { mask: null, activePixels: width * height };
  const scaleX = srcWidth > 0 ? width / srcWidth : 1;
  const scaleY = srcHeight > 0 ? height / srcHeight : 1;
  const x0 = Math.max(0, Math.min(width, Math.floor(ignoreRect.x * scaleX)));
  const y0 = Math.max(0, Math.min(height, Math.floor(ignoreRect.y * scaleY)));
  const x1 = Math.max(x0, Math.min(width, Math.ceil((ignoreRect.x + ignoreRect.w) * scaleX)));
  const y1 = Math.max(y0, Math.min(height, Math.ceil((ignoreRect.y + ignoreRect.h) * scaleY)));
  if (x1 <= x0 || y1 <= y0) return { mask: null, activePixels: width * height };
  const mask = new Uint8Array(width * height);
  let masked = 0;
  for (let y = y0; y < y1; y++) {
    const row = y * width;
    for (let x = x0; x < x1; x++) {
      mask[row + x] = 1;
      masked++;
    }
  }
  return { mask, activePixels: (width * height) - masked };
}

// Compute transition MAD and exact 256-bin p95 across unmasked RGB24 pixels.
export function computeFrameTransitionMetrics(prevRgb, curRgb, width, height, ignoreMask = null) {
  const totalPixels = width * height;
  const hist = new Uint32Array(256);
  let channelAbsSum = 0;
  let active = 0;
  for (let i = 0, p = 0; i < totalPixels; i++, p += 3) {
    if (ignoreMask && ignoreMask[i]) continue;
    const dr = Math.abs(curRgb[p] - prevRgb[p]);
    const dg = Math.abs(curRgb[p + 1] - prevRgb[p + 1]);
    const db = Math.abs(curRgb[p + 2] - prevRgb[p + 2]);
    const diffSum = dr + dg + db;
    channelAbsSum += diffSum;
    const bin = Math.min(255, Math.round(diffSum / 3));
    hist[bin]++;
    active++;
  }
  if (active === 0) return { mad: 0, p95: 0, activePixels: 0 };
  const mad = channelAbsSum / (active * 3);
  const targetRank = Math.ceil(0.95 * active);
  let acc = 0;
  let p95 = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= targetRank) {
      p95 = b;
      break;
    }
  }
  return { mad: Number(mad.toFixed(4)), p95, activePixels: active };
}

function histogramMedian256(hist, count) {
  if (count <= 0) return 0;
  const target = Math.ceil(count * 0.5);
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= target) return i;
  }
  return 0;
}

// Compute border-median foreground ratio returning 0 without NaN on solid frames.
export function computeForegroundCoverage(rgb, width, height, ignoreMask = null, diffThreshold = 20) {
  const totalPixels = width * height;
  if (totalPixels <= 0) return 0;
  const histR = new Uint32Array(256);
  const histG = new Uint32Array(256);
  const histB = new Uint32Array(256);
  let borderCount = 0;

  const sampleBorder = idx => {
    if (ignoreMask && ignoreMask[idx]) return;
    const p = idx * 3;
    histR[rgb[p]]++;
    histG[rgb[p + 1]]++;
    histB[rgb[p + 2]]++;
    borderCount++;
  };

  for (let x = 0; x < width; x++) {
    sampleBorder(x);
    if (height > 1) sampleBorder((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    sampleBorder(y * width);
    if (width > 1) sampleBorder(y * width + (width - 1));
  }

  if (borderCount === 0) {
    for (let i = 0; i < totalPixels; i++) sampleBorder(i);
  }
  if (borderCount === 0) return 0;

  const bgR = histogramMedian256(histR, borderCount);
  const bgG = histogramMedian256(histG, borderCount);
  const bgB = histogramMedian256(histB, borderCount);

  let fgPixels = 0;
  let active = 0;
  for (let i = 0, p = 0; i < totalPixels; i++, p += 3) {
    if (ignoreMask && ignoreMask[i]) continue;
    active++;
    const dist = Math.max(
      Math.abs(rgb[p] - bgR),
      Math.abs(rgb[p + 1] - bgG),
      Math.abs(rgb[p + 2] - bgB)
    );
    if (dist > diffThreshold) fgPixels++;
  }
  if (active === 0 || fgPixels === 0) return 0;
  return Number((fgPixels / active).toFixed(4));
}

function numericMedian(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Streaming single-pass motion accumulator with bounded anomaly frame snapshots.
export function createMotionAccumulator(opts) {
  const {
    width,
    height,
    srcWidth = width,
    srcHeight = height,
    fps = 24,
    windowOffsetMs = 0,
    profile = 'general',
    ignoreRect = null,
    expectedFrames = null,
    maxAnomalies = 5
  } = opts;
  const baseOffsetMs = Number.isFinite(Number(windowOffsetMs)) ? Math.max(0, Math.round(Number(windowOffsetMs))) : 0;
  const preset = MOTION_PROFILES[profile] || MOTION_PROFILES.general;
  const { mask: ignoreMask, activePixels } = buildIgnoreMask(width, height, ignoreRect, srcWidth, srcHeight);
  const snapshotCap = Math.max(24, maxAnomalies * 4);
  const transitions = [];
  const coverages = [];
  const topSnapshots = new Map();
  const freezeSnapshots = new Map();
  let frameCount = 0;
  let firstFrame = null;
  let prevFrame = null;
  let freezeRunStart = -1;
  let freezeRunStartRgb = null;
  let freezeRunLen = 0;

  const maybeStoreTopSnapshot = (fromIdx, mad, leftRgb, rightRgb) => {
    if (topSnapshots.size < snapshotCap) {
      topSnapshots.set(fromIdx, { mad, leftRgb: Uint8Array.from(leftRgb), rightRgb: Uint8Array.from(rightRgb) });
      return;
    }
    let minKey = -1;
    let minMad = Infinity;
    for (const [k, v] of topSnapshots.entries()) {
      if (v.mad < minMad) {
        minMad = v.mad;
        minKey = k;
      }
    }
    if (mad > minMad && minKey !== -1) {
      topSnapshots.delete(minKey);
      topSnapshots.set(fromIdx, { mad, leftRgb: Uint8Array.from(leftRgb), rightRgb: Uint8Array.from(rightRgb) });
    }
  };

  return {
    pushFrame(rgbFrame) {
      const copy = Uint8Array.from(rgbFrame);
      if (frameCount === 0) firstFrame = copy;
      coverages.push(computeForegroundCoverage(copy, width, height, ignoreMask));
      if (prevFrame !== null) {
        const fromIdx = frameCount - 1;
        const toIdx = frameCount;
        const m = computeFrameTransitionMetrics(prevFrame, copy, width, height, ignoreMask);
        transitions.push({
          from_frame: fromIdx,
          to_frame: toIdx,
          timestamp_ms: baseOffsetMs + (fps > 0 ? Math.round((toIdx * 1000) / fps) : 0),
          mad: m.mad,
          p95: m.p95
        });
        maybeStoreTopSnapshot(fromIdx, m.mad, prevFrame, copy);
        if (m.mad <= FREEZE_MAD_CEILING) {
          if (freezeRunLen === 0) {
            freezeRunStart = fromIdx;
            freezeRunStartRgb = prevFrame;
          }
          freezeRunLen++;
          if (freezeRunLen >= FREEZE_MIN_TRANSITIONS && freezeSnapshots.size < snapshotCap) {
            freezeSnapshots.set(freezeRunStart, {
              startFrame: freezeRunStart,
              endFrame: toIdx,
              leftRgb: Uint8Array.from(freezeRunStartRgb),
              rightRgb: copy
            });
          }
        } else {
          freezeRunLen = 0;
          freezeRunStart = -1;
          freezeRunStartRgb = null;
        }
      }
      prevFrame = copy;
      frameCount++;
    },
    finalize({ decodeError = false } = {}) {
      const hasExpected = Number.isInteger(expectedFrames) && expectedFrames > 0;
      const decodeIncomplete = Boolean(decodeError || (hasExpected && frameCount < expectedFrames));
      if (activePixels <= 0 || decodeIncomplete || frameCount < 2) {
        return {
          verdict: 'NOT_ASSESSED',
          profile,
          decoded_frames: frameCount,
          expected_frames: hasExpected ? expectedFrames : null,
          decode_incomplete: decodeIncomplete,
          pop_spikes_status: 'NOT_ASSESSED',
          median_mad: null,
          max_mad: null,
          frozen_spans: [],
          pop_spikes: [],
          loop_seam_delta: null,
          foreground_coverage: { min: 0, max: 0, mean: 0, stddev: 0, silhouette_stability: 1 },
          anomaly_pairs: []
        };
      }

      const madList = transitions.map(t => t.mad);
      const medianMad = Number(numericMedian(madList).toFixed(4));
      const maxMad = Number(Math.max(...madList).toFixed(4));

      const frozenSpans = [];
      let idx = 0;
      while (idx < transitions.length) {
        if (transitions[idx].mad <= FREEZE_MAD_CEILING) {
          let endIdx = idx;
          let spanMaxMad = transitions[idx].mad;
          while (endIdx + 1 < transitions.length && transitions[endIdx + 1].mad <= FREEZE_MAD_CEILING) {
            endIdx++;
            if (transitions[endIdx].mad > spanMaxMad) spanMaxMad = transitions[endIdx].mad;
          }
          const runCount = endIdx - idx + 1;
          if (runCount >= FREEZE_MIN_TRANSITIONS) {
            const startFrame = transitions[idx].from_frame;
            const endFrame = transitions[endIdx].to_frame;
            frozenSpans.push({
              start_frame: startFrame,
              end_frame: endFrame,
              frame_count: endFrame - startFrame + 1,
              transition_count: runCount,
              start_ms: baseOffsetMs + (fps > 0 ? Math.round((startFrame * 1000) / fps) : 0),
              end_ms: baseOffsetMs + (fps > 0 ? Math.round((endFrame * 1000) / fps) : 0),
              max_mad: Number(spanMaxMad.toFixed(4))
            });
          }
          idx = endIdx + 1;
        } else {
          idx++;
        }
      }

      const popSpikesStatus = frameCount < 3 ? 'NOT_ASSESSED' : 'ASSESSED';
      const popThreshold = Number(Math.max(preset.absPopFloor, preset.k * medianMad).toFixed(4));
      const popSpikes = [];
      if (popSpikesStatus === 'ASSESSED') {
        for (const t of transitions) {
          if (t.mad > popThreshold) {
            popSpikes.push({
              from_frame: t.from_frame,
              to_frame: t.to_frame,
              timestamp_ms: t.timestamp_ms,
              mad: t.mad,
              p95: t.p95,
              threshold: popThreshold,
              ratio: Number((t.mad / Math.max(medianMad, 0.0001)).toFixed(4))
            });
          }
        }
      }

      const seamMetrics = computeFrameTransitionMetrics(prevFrame, firstFrame, width, height, ignoreMask);
      const seamThreshold = Number(Math.max(preset.absSeamFloor, preset.loopFactor * medianMad).toFixed(4));
      const seamFlagged = Boolean(preset.checkLoopSeam && seamMetrics.mad > seamThreshold);
      const loopSeamDelta = {
        from_frame: frameCount - 1,
        to_frame: 0,
        mad: seamMetrics.mad,
        p95: seamMetrics.p95,
        threshold: seamThreshold,
        ratio: Number((seamMetrics.mad / Math.max(medianMad, 0.0001)).toFixed(4)),
        checked: preset.checkLoopSeam,
        flagged: seamFlagged
      };

      const covMin = coverages.length ? Math.min(...coverages) : 0;
      const covMax = coverages.length ? Math.max(...coverages) : 0;
      const covMean = coverages.length ? coverages.reduce((a, b) => a + b, 0) / coverages.length : 0;
      const variance = coverages.length
        ? coverages.reduce((acc, v) => acc + ((v - covMean) * (v - covMean)), 0) / coverages.length
        : 0;
      const covStd = Math.sqrt(Math.max(0, variance));
      const stability = covMean > 0 ? Math.max(0, Math.min(1, 1 - (covStd / covMean))) : 1;

      const anomalyPairs = [];
      const sortedPops = [...popSpikes].sort((a, b) => b.mad - a.mad);
      for (const pop of sortedPops) {
        if (anomalyPairs.length >= maxAnomalies) break;
        const snap = topSnapshots.get(pop.from_frame);
        if (snap) {
          anomalyPairs.push({
            kind: 'pop',
            from_frame: pop.from_frame,
            to_frame: pop.to_frame,
            timestamp_ms: pop.timestamp_ms,
            mad: pop.mad,
            leftRgb: snap.leftRgb,
            rightRgb: snap.rightRgb
          });
        }
      }
      if (seamFlagged && anomalyPairs.length < maxAnomalies) {
        anomalyPairs.push({
          kind: 'loop-seam',
          from_frame: frameCount - 1,
          to_frame: 0,
          timestamp_ms: baseOffsetMs + (fps > 0 ? Math.round(((frameCount - 1) * 1000) / fps) : 0),
          mad: seamMetrics.mad,
          leftRgb: prevFrame,
          rightRgb: firstFrame
        });
      }
      for (const span of frozenSpans) {
        if (anomalyPairs.length >= maxAnomalies) break;
        const snap = freezeSnapshots.get(span.start_frame);
        if (snap) {
          anomalyPairs.push({
            kind: 'freeze',
            from_frame: span.start_frame,
            to_frame: span.end_frame,
            timestamp_ms: span.start_ms,
            mad: span.max_mad,
            leftRgb: snap.leftRgb,
            rightRgb: snap.rightRgb
          });
        }
      }

      const hasAnomaly = popSpikes.length > 0 || frozenSpans.length > 0 || seamFlagged;
      return {
        verdict: hasAnomaly ? 'ANOMALY_FLAGGED' : 'CLEAN_MOTION',
        profile,
        decoded_frames: frameCount,
        expected_frames: hasExpected ? expectedFrames : null,
        decode_incomplete: false,
        pop_spikes_status: popSpikesStatus,
        median_mad: medianMad,
        max_mad: maxMad,
        frozen_spans: frozenSpans,
        pop_spikes: popSpikes,
        loop_seam_delta: loopSeamDelta,
        foreground_coverage: {
          min: Number(covMin.toFixed(4)),
          max: Number(covMax.toFixed(4)),
          mean: Number(covMean.toFixed(4)),
          stddev: Number(covStd.toFixed(4)),
          silhouette_stability: Number(stability.toFixed(4))
        },
        anomaly_pairs: anomalyPairs
      };
    }
  };
}

// Convenience wrapper for analyzing in-memory RGB24 frame arrays in tests.
export function analyzeMotionFrames(frames, opts) {
  const acc = createMotionAccumulator(opts);
  for (const frame of frames) acc.pushFrame(frame);
  return acc.finalize({ decodeError: Boolean(opts?.decodeError) });
}

// Convert RGB24 buffer (width * height * 3) to opaque RGBA (width * height * 4).
export function rgb24ToRgba(rgb, width, height) {
  const total = width * height;
  const rgba = new Uint8Array(total * 4);
  for (let i = 0, s = 0, d = 0; i < total; i++, s += 3, d += 4) {
    rgba[d] = rgb[s];
    rgba[d + 1] = rgb[s + 1];
    rgba[d + 2] = rgb[s + 2];
    rgba[d + 3] = 255;
  }
  return rgba;
}

// Resize RGB24 frame with box/nearest sampling to clamp exported PNG widths <= 1920px.
export function resizeRgb24(src, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH) return src;
  const out = new Uint8Array(dstW * dstH * 3);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor(((y + 0.5) * srcH) / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor(((x + 0.5) * srcW) / dstW));
      const sp = (sy * srcW + sx) * 3;
      const dp = (y * dstW + x) * 3;
      out[dp] = src[sp];
      out[dp + 1] = src[sp + 1];
      out[dp + 2] = src[sp + 2];
    }
  }
  return out;
}

// Draw 5x7 bitmap text badge onto an RGB24 buffer.
export function drawBitmapTextRgb24(rgb, width, height, x, y, text, scale = 1, fg = [235, 240, 245], bg = null) {
  const str = String(text || '').toUpperCase();
  const charAdvance = 6 * scale;
  const boxW = str.length * charAdvance + (2 * scale);
  const boxH = 7 * scale + (2 * scale);
  if (bg) {
    const bx0 = Math.max(0, x - scale);
    const by0 = Math.max(0, y - scale);
    const bx1 = Math.min(width, x + boxW - scale);
    const by1 = Math.min(height, y + boxH - scale);
    for (let py = by0; py < by1; py++) {
      for (let px = bx0; px < bx1; px++) {
        const p = (py * width + px) * 3;
        rgb[p] = bg[0];
        rgb[p + 1] = bg[1];
        rgb[p + 2] = bg[2];
      }
    }
  }
  for (let idx = 0; idx < str.length; idx++) {
    const glyph = FONT_5X7[str[idx]] || FONT_5X7[' '];
    const gx = x + idx * charAdvance;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if ((bits & (1 << (4 - col))) === 0) continue;
        for (let dy = 0; dy < scale; dy++) {
          const py = y + row * scale + dy;
          if (py < 0 || py >= height) continue;
          for (let dx = 0; dx < scale; dx++) {
            const px = gx + col * scale + dx;
            if (px < 0 || px >= width) continue;
            const p = (py * width + px) * 3;
            rgb[p] = fg[0];
            rgb[p + 1] = fg[1];
            rgb[p + 2] = fg[2];
          }
        }
      }
    }
  }
}

// Render synthetic 640x360 RGB24 test frame with controlled motion and tiny top-left 5x7 stamp.
export function renderMockFrameRgb24(frameIndex, totalFrames, fps, inject = 'none', width = 640, height = 360) {
  let effectiveFrame = frameIndex;
  const freezeStart = totalFrames >= 55 ? 48 : Math.max(1, Math.floor(totalFrames * 0.5));
  const freezeEnd = totalFrames >= 55 ? 53 : Math.min(totalFrames - 1, freezeStart + 5);
  if (inject === 'freeze') {
    if (frameIndex >= freezeStart && frameIndex <= freezeEnd) {
      effectiveFrame = freezeStart;
    } else if (frameIndex > freezeEnd) {
      effectiveFrame = frameIndex - (freezeEnd - freezeStart);
    }
  }

  let theta = (2 * Math.PI * effectiveFrame) / Math.max(1, totalFrames);
  if (inject === 'pop') {
    const popFrame = totalFrames === 72 ? 36 : Math.max(1, Math.floor(totalFrames / 2));
    if (effectiveFrame >= popFrame) theta += Math.PI;
  } else if (inject === 'loop-seam') {
    theta = (Math.PI * effectiveFrame) / Math.max(1, totalFrames - 1);
  }

  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i += 3) {
    rgb[i] = 20;
    rgb[i + 1] = 24;
    rgb[i + 2] = 32;
  }

  const radius = Math.min(width, height) * 0.265;
  const cx = Math.round((width * 0.5) + radius * Math.cos(theta));
  const cy = Math.round((height * 0.5) + radius * Math.sin(theta));
  const halfSize = 70;
  const x0 = Math.max(0, cx - halfSize);
  const x1 = Math.min(width, cx + halfSize);
  const y0 = Math.max(0, cy - halfSize);
  const y1 = Math.min(height, cy + halfSize);

  for (let y = y0; y < y1; y++) {
    const topHalf = y < cy;
    for (let x = x0; x < x1; x++) {
      const leftHalf = x < cx;
      const p = (y * width + x) * 3;
      if (topHalf && leftHalf) {
        rgb[p] = 242; rgb[p + 1] = 216; rgb[p + 2] = 78;
      } else if (topHalf && !leftHalf) {
        rgb[p] = 82; rgb[p + 1] = 210; rgb[p + 2] = 242;
      } else if (!topHalf && leftHalf) {
        rgb[p] = 240; rgb[p + 1] = 104; rgb[p + 2] = 132;
      } else {
        rgb[p] = 112; rgb[p + 1] = 236; rgb[p + 2] = 144;
      }
    }
  }

  const stampMs = Math.round((effectiveFrame * 1000) / Math.max(1, fps));
  const stampText = `F${String(effectiveFrame).padStart(3, '0')} ${formatTimestampMs(stampMs)}`;
  drawBitmapTextRgb24(rgb, width, height, 6, 6, stampText, 1, [168, 174, 184], [20, 24, 32]);
  return rgb;
}

// Encode a single RGB24 frame as an RGBA PNG with an optional stamp and width cap.
export function encodeRgb24FramePng(rgb, width, height, stampText = '', maxWidth = 1920) {
  const dstW = Math.min(maxWidth, width);
  const dstH = dstW === width ? height : Math.max(1, Math.round((height * dstW) / width));
  const scaled = Uint8Array.from(resizeRgb24(rgb, width, height, dstW, dstH));
  if (stampText) {
    const scale = dstW >= 480 ? 2 : 1;
    drawBitmapTextRgb24(scaled, dstW, dstH, 8, Math.max(4, dstH - (10 * scale)), stampText, scale, [245, 248, 252], [12, 14, 18]);
  }
  return {
    width: dstW,
    height: dstH,
    png: encodePngRgba(dstW, dstH, rgb24ToRgba(scaled, dstW, dstH))
  };
}

// Compose RGBA contact sheet with exact sampled_frame_count rendered cells and width <= 1920px.
export function composeContactSheetRgba(frames, cols = 4) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('Cannot compose contact sheet from 0 frames.');
  }
  const actualCols = Math.max(1, Math.min(Number(cols) || 4, frames.length));
  const rows = Math.ceil(frames.length / actualCols);
  const pad = 4;
  const srcW = frames[0].width;
  const srcH = frames[0].height;
  const maxCellW = Math.max(16, Math.floor((1920 - (pad * (actualCols + 1))) / actualCols));
  const cellW = Math.min(srcW, maxCellW);
  const cellH = Math.max(12, Math.round((srcH * cellW) / srcW));
  const sheetW = (actualCols * cellW) + ((actualCols + 1) * pad);
  const sheetH = (rows * cellH) + ((rows + 1) * pad);
  const rgba = new Uint8Array(sheetW * sheetH * 4);

  for (let idx = 0; idx < frames.length; idx++) {
    const f = frames[idx];
    const col = idx % actualCols;
    const row = Math.floor(idx / actualCols);
    const ox = pad + col * (cellW + pad);
    const oy = pad + row * (cellH + pad);
    const cellRgb = Uint8Array.from(resizeRgb24(f.rgb24, f.width, f.height, cellW, cellH));
    const scale = cellW >= 240 ? 2 : 1;
    const stamp = formatTimestampMs(f.timestampMs);
    drawBitmapTextRgb24(cellRgb, cellW, cellH, 6, Math.max(2, cellH - (9 * scale)), stamp, scale, [250, 250, 252], [12, 14, 20]);
    for (let y = 0; y < cellH; y++) {
      const dstRow = ((oy + y) * sheetW + ox) * 4;
      const srcRow = y * cellW * 3;
      for (let x = 0; x < cellW; x++) {
        const dp = dstRow + (x * 4);
        const sp = srcRow + (x * 3);
        rgba[dp] = cellRgb[sp];
        rgba[dp + 1] = cellRgb[sp + 1];
        rgba[dp + 2] = cellRgb[sp + 2];
        rgba[dp + 3] = 255;
      }
    }
  }

  return {
    width: sheetW,
    height: sheetH,
    cols: actualCols,
    rows,
    cellWidth: cellW,
    cellHeight: cellH,
    renderedCells: frames.length,
    png: encodePngRgba(sheetW, sheetH, rgba)
  };
}

// Compose side-by-side RGBA anomaly comparison PNG clamped to <= 1920px wide.
export function composeAnomalyPairRgba(leftFrame, rightFrame, width, height, leftLabel, rightLabel) {
  const pad = 6;
  const maxCellW = Math.floor((1920 - (pad * 3)) / 2);
  const cellW = Math.min(Math.max(width, 240), maxCellW);
  const cellH = Math.max(16, Math.round((height * cellW) / width));
  const outW = (cellW * 2) + (pad * 3);
  const outH = cellH + (pad * 2);
  const rgba = new Uint8Array(outW * outH * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 16; rgba[i + 1] = 18; rgba[i + 2] = 24; rgba[i + 3] = 255;
  }

  const panels = [
    { rgb: leftFrame, label: leftLabel, ox: pad },
    { rgb: rightFrame, label: rightLabel, ox: (pad * 2) + cellW }
  ];
  const scale = cellW >= 240 ? 2 : 1;
  for (const panel of panels) {
    const scaled = Uint8Array.from(resizeRgb24(panel.rgb, width, height, cellW, cellH));
    drawBitmapTextRgb24(scaled, cellW, cellH, 6, Math.max(2, cellH - (9 * scale)), panel.label, scale, [252, 232, 120], [12, 14, 20]);
    for (let y = 0; y < cellH; y++) {
      const dstRow = ((pad + y) * outW + panel.ox) * 4;
      const srcRow = y * cellW * 3;
      for (let x = 0; x < cellW; x++) {
        const dp = dstRow + (x * 4);
        const sp = srcRow + (x * 3);
        rgba[dp] = scaled[sp];
        rgba[dp + 1] = scaled[sp + 1];
        rgba[dp + 2] = scaled[sp + 2];
        rgba[dp + 3] = 255;
      }
    }
  }
  return {
    width: outW,
    height: outH,
    png: encodePngRgba(outW, outH, rgba)
  };
}
