import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { decodePngRgba } from '../art-qa-measure.mjs';
import {
  analyzeMotionFrames,
  computeForegroundCoverage,
  parseAudioFilterStderr,
  parseDbValue,
  parseRationalFps,
  parseSubtitlesToTranscript,
  parseWindowSpec,
  validateTargetUrl
} from '../lib/video-metrics.mjs';
import {
  assertCacheContained,
  assertValidSourceRef,
  pruneCache,
  readManifest,
  resolveBinaries,
  writeManifestAtomic
} from '../video-understand.mjs';

const CLI_PATH = path.resolve(import.meta.dirname, '..', 'video-understand.mjs');
const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const WORKSPACE_DEFAULT_CACHE = path.join(WORKSPACE_ROOT, '.cache', 'video-understand');
const PRE_CACHE_EXISTS = fs.existsSync(WORKSPACE_DEFAULT_CACHE);
const PRE_CACHE_MTIME = PRE_CACHE_EXISTS ? fs.statSync(WORKSPACE_DEFAULT_CACHE).mtimeMs : null;
const REAL_BIN_DIR = 'D:/tools/video-bin';

function makeTempDir(t, prefix = 'studio-vu-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function invokeCli(args, envOverrides = {}) {
  const env = { ...process.env };
  delete env.STUDIO_VIDEO_BIN_DIR;
  delete env.STUDIO_VIDEO_CACHE_DIR;
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    shell: false,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true
  });
  let json = null;
  const trimmed = String(res.stdout || '').trim();
  if (trimmed.startsWith('{')) {
    try { json = JSON.parse(trimmed); } catch { json = null; }
  }
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', json };
}

function csharpWin32QuoteMethod() {
  return `  static string Quote(string arg) {
    if (arg.Length > 0 && arg.IndexOfAny(new char[] { ' ', '\\t', '\\n', '\\v', '\\"' }) == -1) return arg;
    var q = new StringBuilder();
    q.Append('\\"');
    for (int i = 0; i < arg.Length; i++) {
      int bs = 0;
      while (i < arg.Length && arg[i] == '\\\\') { bs++; i++; }
      if (i == arg.Length) { q.Append('\\\\', bs * 2); break; }
      if (arg[i] == '\\"') { q.Append('\\\\', bs * 2 + 1); q.Append('\\"'); }
      else { q.Append('\\\\', bs); q.Append(arg[i]); }
    }
    q.Append('\\"');
    return q.ToString();
  }`;
}

function buildNativeExeForwarder(binDir, exeBaseName, targetExePath) {
  if (process.platform === 'win32') {
    const cscPath = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe';
    const csPath = path.join(binDir, `Fwd_${exeBaseName}.cs`);
    const outExe = path.join(binDir, `${exeBaseName}.exe`);
    const csCode = `using System;
using System.Diagnostics;
using System.Text;
class Program {
${csharpWin32QuoteMethod()}
  static int Main(string[] args) {
    var sb = new StringBuilder();
    foreach (var a in args) {
      if (sb.Length > 0) sb.Append(" ");
      sb.Append(Quote(a));
    }
    var psi = new ProcessStartInfo(${JSON.stringify(targetExePath)}, sb.ToString());
    psi.UseShellExecute = false;
    var p = Process.Start(psi);
    p.WaitForExit();
    return p.ExitCode;
  }
}`;
    fs.writeFileSync(csPath, csCode, 'utf8');
    const comp = spawnSync(cscPath, ['/nologo', `/out:${outExe}`, csPath], {
      shell: false,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(comp.status, 0, `csc forwarder compile failed: ${comp.stdout} ${comp.stderr}`);
    fs.rmSync(csPath, { force: true });
    return outExe;
  }
  const linkPath = path.join(binDir, exeBaseName);
  fs.symlinkSync(targetExePath, linkPath);
  return linkPath;
}

function buildNativeYtDlpStub(binDir, logFilePath, sampleMp4SourcePath = '') {
  const logicPath = path.join(binDir, 'yt-dlp-stub-logic.mjs');
  const logicSource = `import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const logFile = ${JSON.stringify(logFilePath)};
const sampleSource = ${JSON.stringify(sampleMp4SourcePath)};
const prev = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : [];
prev.push(args);
fs.writeFileSync(logFile, JSON.stringify(prev, null, 2));
if (args.includes('--version')) {
  process.stdout.write('2027.01.01-stub\\n');
  process.exit(0);
}
const dashIdx = args.indexOf('--');
const target = dashIdx !== -1 ? args[dashIdx + 1] : '';
if (args.includes('--dump-single-json')) {
  const isLong = target.includes('long1201');
  const isExact1200 = target.includes('exact1200');
  const isOversizedDl = target.includes('oversized_dl');
  const dur = isLong ? 1201 : (isExact1200 ? 1200 : (isOversizedDl ? 3 : 95));
  const payload = {
    id: 'stub123',
    title: 'Shader Graph & Rim Lighting Tutorial',
    duration: dur,
    chapters: [
      { title: 'Intro', start_time: 0, end_time: 20 },
      { title: 'Shader Node Setup', start_time: 20, end_time: 95 }
    ],
    automatic_captions: { en: [{ ext: 'vtt', url: 'https://example.com/sub.vtt' }] }
  };
  process.stdout.write(JSON.stringify(payload) + '\\n');
  process.exit(0);
}
const outIdx = args.indexOf('-o');
if (outIdx !== -1 && args.includes('--skip-download') && args.includes('--write-auto-subs')) {
  const tpl = args[outIdx + 1];
  const vttPath = tpl.replace('%(ext)s', 'en.vtt');
  const vtt = [
    'WEBVTT',
    '',
    '00:00:21.000 --> 00:00:23.000',
    '<c>Adjust the shader fresnel power</c>',
    '',
    '00:00:22.800 --> 00:00:25.500',
    'Adjust the shader fresnel power',
    'to 3.5 for crisp rim contrast.'
  ].join('\\n');
  fs.mkdirSync(path.dirname(vttPath), { recursive: true });
  fs.writeFileSync(vttPath, vtt, 'utf8');
  process.exit(0);
}
if (outIdx !== -1 && !args.includes('--skip-download')) {
  const tpl = args[outIdx + 1];
  fs.mkdirSync(path.dirname(tpl), { recursive: true });
  if (target.includes('fail_midway')) {
    fs.writeFileSync(tpl.replace('%(ext)s', 'mp4.part'), 'partial-broken-download');
    process.stderr.write('ERROR: simulated network drop\\n');
    process.exit(1);
  }
  if (target.includes('windowed_multilang') && sampleSource && fs.existsSync(sampleSource)) {
    fs.copyFileSync(sampleSource, tpl.replace('%(ext)s', 'mp4'));
    fs.writeFileSync(
      tpl.replace('%(ext)s', 'en-auto.vtt'),
      'WEBVTT\\n\\n00:00:22.000 --> 00:00:25.000\\nAuto caption fallback\\n',
      'utf8'
    );
    fs.writeFileSync(
      tpl.replace('%(ext)s', 'en.vtt'),
      'WEBVTT\\n\\n00:00:02.000 --> 00:00:05.000\\nIntro outside window\\n\\n00:00:22.000 --> 00:00:26.000\\nHuman EN window cue\\n',
      'utf8'
    );
    fs.writeFileSync(
      tpl.replace('%(ext)s', 'vi.vtt'),
      'WEBVTT\\n\\n00:00:22.000 --> 00:00:26.000\\nPhu de VI trong cua so\\n',
      'utf8'
    );
    process.exit(0);
  }
  if (sampleSource && fs.existsSync(sampleSource)) {
    fs.copyFileSync(sampleSource, tpl.replace('%(ext)s', 'mp4'));
    fs.writeFileSync(tpl.replace('%(ext)s', 'en.vtt'), 'WEBVTT\\n\\n00:00:00.200 --> 00:00:02.500\\nDownloaded slice cue\\n', 'utf8');
    process.exit(0);
  }
}
process.exit(0);
`;
  fs.writeFileSync(logicPath, logicSource, 'utf8');

  if (process.platform === 'win32') {
    const cscPath = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe';
    const csPath = path.join(binDir, 'StubLauncher.cs');
    const exePath = path.join(binDir, 'yt-dlp.exe');
    const csCode = `using System;
using System.Diagnostics;
using System.Text;
class Program {
${csharpWin32QuoteMethod()}
  static int Main(string[] args) {
    var sb = new StringBuilder();
    sb.Append(Quote(${JSON.stringify(logicPath)}));
    foreach (var a in args) { sb.Append(" "); sb.Append(Quote(a)); }
    var psi = new ProcessStartInfo(${JSON.stringify(process.execPath)}, sb.ToString());
    psi.UseShellExecute = false;
    var p = Process.Start(psi);
    p.WaitForExit();
    return p.ExitCode;
  }
}`;
    fs.writeFileSync(csPath, csCode, 'utf8');
    const comp = spawnSync(cscPath, ['/nologo', `/out:${exePath}`, csPath], {
      shell: false,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(comp.status, 0, `csc compile failed: ${comp.stdout} ${comp.stderr}`);
    return exePath;
  }

  const shPath = path.join(binDir, 'yt-dlp');
  fs.writeFileSync(shPath, `#!/usr/bin/env node\nimport ${JSON.stringify(logicPath)};\n`, { mode: 0o755 });
  return shPath;
}

test('Category 1: Binary resolution overrides, info/doctor status & CLI exit codes', t => {
  const cacheDir = makeTempDir(t, 'vu-cat1-cache-');
  const emptyBinDir = makeTempDir(t, 'vu-cat1-emptybin-');

  const helpRes = invokeCli(['--help']);
  assert.equal(helpRes.status, 0);
  assert.equal(helpRes.stdout.includes('--page-ms <ms>'), true);
  assert.equal(helpRes.stdout.includes('--cursor <ms>'), true);

  const badUsage = invokeCli(['unknown-subcmd', '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(badUsage.status, 2);
  assert.equal(badUsage.json?.ok, false);

  const badFlag = invokeCli(['info', '--not-a-real-flag', '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(badFlag.status, 2);

  const readyRes = invokeCli(['info', '--bin-dir', REAL_BIN_DIR, '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(readyRes.status, 0);
  assert.equal(readyRes.json?.ok, true);
  assert.equal(readyRes.json?.status, 'READY');
  assert.equal(readyRes.json?.cache.max_bytes, 4_000_000_000);
  assert.equal(readyRes.json?.cache.ttl_days, 5);

  const doctorRes = invokeCli(['doctor', '--bin-dir', REAL_BIN_DIR, '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(doctorRes.status, 0);
  assert.equal(doctorRes.json?.status, 'READY');

  const missingCliOverride = invokeCli(['info', '--bin-dir', emptyBinDir, '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(missingCliOverride.status, 1);
  assert.equal(missingCliOverride.json?.ok, false);
  assert.equal(missingCliOverride.json?.status, 'MISSING_DEPS');

  const emptyEnvOverride = resolveBinaries(undefined, { STUDIO_VIDEO_BIN_DIR: '', PATH: REAL_BIN_DIR });
  assert.equal(emptyEnvOverride.overrideActive, true);
  assert.equal(emptyEnvOverride.binaries.ffmpeg.found, false);
  assert.equal(emptyEnvOverride.binaries.ffprobe.found, false);
  assert.equal(emptyEnvOverride.binaries.yt_dlp.found, false);

  const nonExistentOverride = resolveBinaries(path.join(emptyBinDir, 'does-not-exist'), { PATH: REAL_BIN_DIR });
  assert.equal(nonExistentOverride.binaries.ffmpeg.found, false);

  const degradedDir = makeTempDir(t, 'vu-cat1-degraded-');
  const ext = process.platform === 'win32' ? '.exe' : '';
  fs.writeFileSync(path.join(degradedDir, `ffmpeg${ext}`), 'stub');
  fs.writeFileSync(path.join(degradedDir, `ffprobe${ext}`), 'stub');
  const degradedResolved = resolveBinaries(degradedDir, { PATH: REAL_BIN_DIR });
  assert.equal(degradedResolved.binaries.ffmpeg.found, true);
  assert.equal(degradedResolved.binaries.ffprobe.found, true);
  assert.equal(degradedResolved.binaries.yt_dlp.found, false);
});

test('Category 2: Pure unit tests for FPS den===0, -inf dB parser, subtitles & solid-frame NaN guards', () => {
  assert.equal(parseRationalFps('24/1', '24/1'), 24);
  assert.equal(parseRationalFps('30/0', '25/1'), 25);
  assert.equal(parseRationalFps('0/0', '0/0'), 0);
  assert.equal(parseRationalFps('N/A', '60000/1001'), 59.94006);

  assert.equal(parseDbValue('-inf'), -Infinity);
  assert.equal(parseDbValue('-inf dB'), -Infinity);
  assert.equal(parseDbValue('-18.5 dB'), -18.5);

  const silentAudio = parseAudioFilterStderr(
    '[silencedetect @ 0x1] silence_start: 0\n[Parsed_volumedetect_1 @ 0x2] max_volume: -inf dB\nmean_volume: -inf dB\n',
    1.2
  );
  assert.equal(silentAudio.audio_state, 'MOSTLY_SILENT');
  assert.equal(silentAudio.max_volume_db, -Infinity);

  const activeAudio = parseAudioFilterStderr(
    '[Parsed_volumedetect_1 @ 0x2] mean_volume: -14.0 dB\n[Parsed_volumedetect_1 @ 0x2] max_volume: -6.0 dB\n',
    3.0
  );
  assert.equal(activeAudio.audio_state, 'HAS_ACTIVE_AUDIO');
  assert.equal(activeAudio.active_audio_ratio, 1);

  const unassessedAudio = parseAudioFilterStderr('Error initializing filtergraph', 3.0);
  assert.equal(unassessedAudio.audio_state, 'NOT_ASSESSED');

  const vttText = [
    'WEBVTT',
    '',
    '00:00:01.000 --> 00:00:02.500 align:start',
    '<c.colorE5E5E5>First line</c> &amp; detail',
    '',
    '00:00:02.400 --> 00:00:04.000',
    'First line & detail',
    'Second rolling line'
  ].join('\n');
  const vttCues = parseSubtitlesToTranscript(vttText);
  assert.equal(vttCues.length, 2);
  assert.equal(vttCues[0].text, 'First line & detail');
  assert.equal(vttCues[1].text, 'Second rolling line');

  const srtText = '1\r\n00:01:02,250 --> 00:01:05,500\r\n<i>SubRip</i> comma cue\r\n';
  const srtCues = parseSubtitlesToTranscript(srtText);
  assert.equal(srtCues.length, 1);
  assert.equal(srtCues[0].start_ms, 62250);
  assert.equal(srtCues[0].end_ms, 65500);
  assert.equal(srtCues[0].text, 'SubRip comma cue');

  const solidBlack = new Uint8Array(64 * 36 * 3);
  const solidColor = new Uint8Array(64 * 36 * 3).fill(180);
  assert.equal(computeForegroundCoverage(solidBlack, 64, 36), 0);
  assert.equal(computeForegroundCoverage(solidColor, 64, 36), 0);
  const solidMotion = analyzeMotionFrames([solidBlack, solidBlack, solidBlack], { width: 64, height: 36, fps: 24 });
  assert.equal(solidMotion.foreground_coverage.mean, 0);
  assert.equal(Number.isNaN(solidMotion.foreground_coverage.silhouette_stability), false);
});

test('Category 3: Security guards, URL/window validation, symlink block & stubbed yt-dlp prefilter', t => {
  const cacheDir = makeTempDir(t, 'vu-cat3-cache-');
  const extDir = makeTempDir(t, 'vu-cat3-outside-');
  const stubBinDir = makeTempDir(t, 'vu-cat3-stubbin-');

  assert.equal(validateTargetUrl('file:///C:/Windows/win.ini', true).ok, false);
  assert.equal(validateTargetUrl('-o evil.mp4', true).ok, false);
  assert.equal(validateTargetUrl('https://example.com/has space', true).ok, false);
  assert.equal(validateTargetUrl('ytsearch0:blender', true).ok, false);
  assert.equal(validateTargetUrl('ytsearch11:blender', true).ok, false);
  assert.equal(validateTargetUrl('ytsearch10:blender rigging', true).ok, true);
  assert.equal(validateTargetUrl('ytsearch5:blender rigging', false).ok, false);

  assert.throws(() => parseWindowSpec('00:20-00:10'));
  assert.throws(() => parseWindowSpec('00:10-00:10'));
  assert.throws(() => parseWindowSpec('-00:05-00:10'));
  assert.throws(() => assertValidSourceRef('../escape'));
  assert.throws(() => assertValidSourceRef('ABCDEF0123456789'));

  const badRefRes = invokeCli(['view', '--source-ref', '../manifest', '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(badRefRes.status, 1);
  assert.equal(badRefRes.json?.error_code, 'INVALID_SOURCE_REF');

  const badUrlRes = invokeCli(['prefilter', '--url', 'file:///etc/passwd', '--json'], { STUDIO_VIDEO_CACHE_DIR: cacheDir });
  assert.equal(badUrlRes.status, 1);
  assert.equal(badUrlRes.json?.error_code, 'INVALID_URL');

  const badWindowRes = invokeCli(['fetch', '--url', 'https://example.com/v', '--window', '00:30-00:10', '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(badWindowRes.status, 1);
  assert.equal(badWindowRes.json?.error_code, 'INVALID_WINDOW');

  const realCache = fs.realpathSync(cacheDir);
  const victimFile = path.join(extDir, 'keep.txt');
  fs.writeFileSync(victimFile, 'untouched', 'utf8');
  const fakeRef = 'a'.repeat(64);
  const linkPath = path.join(realCache, fakeRef);
  fs.symlinkSync(extDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(
    () => assertCacheContained(realCache, path.join(linkPath, 'keep.txt')),
    err => err.errorCode === 'PATH_CONTAINMENT_VIOLATION'
  );
  assert.equal(fs.readFileSync(victimFile, 'utf8'), 'untouched');
  fs.rmSync(linkPath, { recursive: true, force: true });

  const argvLogPath = path.join(stubBinDir, 'argv-log.json');
  buildNativeYtDlpStub(stubBinDir, argvLogPath);

  const preRes = invokeCli(
    ['prefilter', '--bin-dir', stubBinDir, '--url', 'https://example.com/watch?v=stub123', '--query', 'fresnel', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(preRes.status, 0, preRes.stderr);
  assert.equal(preRes.json?.ok, true);
  assert.equal(preRes.json?.downloaded_video_bytes, 0);
  assert.equal(preRes.json?.subtitle_status, 'auto_cc');
  assert.equal(preRes.json?.matches.length >= 1, true);

  const recordedCalls = JSON.parse(fs.readFileSync(argvLogPath, 'utf8'));
  assert.equal(recordedCalls.length >= 1, true);
  for (const callArgs of recordedCalls) {
    const dashIdx = callArgs.indexOf('--');
    assert.notEqual(dashIdx, -1, `Expected '--' separator in yt-dlp args: ${JSON.stringify(callArgs)}`);
    assert.equal(callArgs.includes('--no-playlist') && callArgs.indexOf('--no-playlist') < dashIdx, true);
    assert.equal(callArgs.includes('--skip-download') && callArgs.indexOf('--skip-download') < dashIdx, true);
    assert.equal(callArgs[dashIdx + 1], 'https://example.com/watch?v=stub123');
  }
});

test('Category 4: metadata audio states, WebM nb_frames="N/A", corrupt/0-byte & fetch 1200s vs 1201s', t => {
  const cacheDir = makeTempDir(t, 'vu-cat4-cache-');
  const workDir = makeTempDir(t, 'vu-cat4-work-');
  const ffmpegExe = path.join(REAL_BIN_DIR, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

  const zeroPath = path.join(workDir, 'zero.mp4');
  fs.writeFileSync(zeroPath, Buffer.alloc(0));
  const zeroRes = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', zeroPath, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(zeroRes.status, 1);
  assert.equal(zeroRes.json?.error_code, 'CORRUPT_OR_UNREADABLE_MEDIA');
  assert.equal(zeroRes.json?.audio_state, 'NOT_ASSESSED');

  const corruptPath = path.join(workDir, 'corrupt.mp4');
  fs.writeFileSync(corruptPath, Buffer.from('not-a-valid-mp4-stream-payload'));
  const corruptRes = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', corruptPath, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(corruptRes.status, 1);
  assert.equal(corruptRes.json?.error_code, 'CORRUPT_OR_UNREADABLE_MEDIA');
  assert.equal(corruptRes.json?.audio_state, 'NOT_ASSESSED');

  const silentShort = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', path.join(workDir, 'silent_short.mp4'), '--duration', '1.2', '--fps', '20', '--inject', 'silent', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(silentShort.status, 0, silentShort.stderr);
  assert.equal(silentShort.json?.metadata.audio_state, 'MOSTLY_SILENT');

  const noAudio = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', path.join(workDir, 'no_audio.mp4'), '--duration', '1.0', '--fps', '20', '--inject', 'no-audio', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(noAudio.status, 0, noAudio.stderr);
  assert.equal(noAudio.json?.metadata.audio_state, 'NO_AUDIO_TRACK');

  const webmPath = path.join(workDir, 'sample.webm');
  const webmEnc = spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x120:r=10:d=1.2', '-c:v', 'libvpx', '-b:v', '128k', '-an', '--', webmPath],
    { shell: false, encoding: 'utf8', windowsHide: true }
  );
  assert.equal(webmEnc.status, 0, webmEnc.stderr);
  const webmMeta = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', webmPath, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(webmMeta.status, 0, webmMeta.stderr);
  assert.equal(webmMeta.json?.frame_count, 12);

  const clip1200 = path.join(workDir, 'clip1200.mp4');
  const enc1200 = spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=1:d=1200', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40', '-pix_fmt', 'yuv420p', '-an', '--', clip1200],
    { shell: false, encoding: 'utf8', windowsHide: true }
  );
  assert.equal(enc1200.status, 0, enc1200.stderr);
  const fetch1200 = invokeCli(['fetch', '--bin-dir', REAL_BIN_DIR, '--input', clip1200, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(fetch1200.status, 0, fetch1200.stderr);
  assert.equal(fetch1200.json?.ok, true);

  const clip1201 = path.join(workDir, 'clip1201.mp4');
  const enc1201 = spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=1:d=1201', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40', '-pix_fmt', 'yuv420p', '-an', '--', clip1201],
    { shell: false, encoding: 'utf8', windowsHide: true }
  );
  assert.equal(enc1201.status, 0, enc1201.stderr);
  const fetch1201Fail = invokeCli(['fetch', '--bin-dir', REAL_BIN_DIR, '--input', clip1201, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(fetch1201Fail.status, 1);
  assert.equal(fetch1201Fail.json?.error_code, 'WINDOW_REQUIRED');

  const fetch1201Win = invokeCli(['fetch', '--bin-dir', REAL_BIN_DIR, '--input', clip1201, '--window', '00:05-00:10', '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(fetch1201Win.status, 0, fetch1201Win.stderr);

  const capFail = invokeCli(['fetch', '--bin-dir', REAL_BIN_DIR, '--input', silentShort.json.path, '--max-slice-mb', '0.0005', '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(capFail.status, 1);
  assert.equal(capFail.json?.error_code, 'SLICE_CAP_EXCEEDED');
});

test('Category 5: view 600 vs 601 cap, sparse >=40s vs <40s, contact sheet RGBA cells, burned PTS & pagination', t => {
  const cacheDir = makeTempDir(t, 'vu-cat5-cache-');
  const workDir = makeTempDir(t, 'vu-cat5-work-');
  const ffmpegExe = path.join(REAL_BIN_DIR, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

  const clip45 = path.join(workDir, 'static45.mp4');
  const enc45 = spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#203048:s=320x180:r=20:d=45', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p', '-an', '--', clip45],
    { shell: false, encoding: 'utf8', windowsHide: true }
  );
  assert.equal(enc45.status, 0, enc45.stderr);
  fs.writeFileSync(
    path.join(workDir, 'static45.srt'),
    '1\n00:00:00,200 --> 00:00:00,900\nFirst page cue\n\n2\n00:00:01,100 --> 00:00:01,900\nSecond page cue\n',
    'utf8'
  );

  const meta45 = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', clip45, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(meta45.status, 0, meta45.stderr);
  const ref45 = meta45.json.source_ref;

  const sparseLong = invokeCli(['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', ref45, '--mode', 'sparse', '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(sparseLong.status, 0, sparseLong.stderr);
  assert.equal(sparseLong.json?.short_clip_sparse_override, false);
  assert.equal(sparseLong.json?.effective_fps <= 0.2, true);
  assert.equal(sparseLong.json?.sampled_frame_count, 9);
  assert.equal(sparseLong.json?.rendered_cell_count, 9);

  const pngLong = decodePngRgba(fs.readFileSync(sparseLong.json.contact_sheet_path));
  assert.equal(pngLong.width <= 1920, true);
  assert.equal(pngLong.hasAlpha, true);
  const cols = sparseLong.json.grid_cols;
  const rows = sparseLong.json.grid_rows;
  const pad = 4;
  const cellW = Math.floor((pngLong.width - pad * (cols + 1)) / cols);
  const cellH = Math.floor((pngLong.height - pad * (rows + 1)) / rows);
  let opaqueCellCenters = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = pad + c * (cellW + pad) + Math.floor(cellW / 2);
      const cy = pad + r * (cellH + pad) + Math.floor(cellH / 2);
      const alpha = pngLong.data[(cy * pngLong.width + cx) * 4 + 3];
      if (alpha === 255) opaqueCellCenters++;
    }
  }
  assert.equal(opaqueCellCenters, sparseLong.json.sampled_frame_count);

  const exact600 = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', ref45, '--start', '0', '--end', '30000', '--mode', 'dense', '--fps', '20', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(exact600.status, 0, exact600.stderr);
  assert.equal(exact600.json?.sampled_frame_count, 600);

  const over601 = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', ref45, '--start', '0', '--end', '30050', '--mode', 'dense', '--fps', '20', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(over601.status, 1);
  assert.equal(over601.json?.error_code, 'FRAME_WINDOW_EXCEEDED');
  assert.equal(over601.json?.message.includes('--page-ms'), true);
  assert.equal(over601.json?.message.includes('--cursor'), true);

  const viewSliceCapFail = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', ref45, '--mode', 'sparse', '--max-slice-mb', '0.001', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(viewSliceCapFail.status, 1);
  assert.equal(viewSliceCapFail.json?.error_code, 'SLICE_CAP_EXCEEDED');

  const allTimestamps = [];
  const cursorsSeen = [];
  const sheetBuffers = [];
  let cursor = null;
  for (let page = 0; page < 5; page++) {
    const args = ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', ref45, '--start', '0', '--end', '3000', '--page-ms', '1000', '--mode', 'dense', '--fps', '4', '--json'];
    if (cursor !== null) args.push('--cursor', String(cursor));
    const pageRes = invokeCli(args, { STUDIO_VIDEO_CACHE_DIR: cacheDir });
    assert.equal(pageRes.status, 0, pageRes.stderr);
    allTimestamps.push(...pageRes.json.sampled_timestamps_ms);
    sheetBuffers.push(fs.readFileSync(pageRes.json.contact_sheet_path));
    if (page === 0) assert.equal(pageRes.json.transcript_excerpt[0]?.text, 'First page cue');
    if (page === 1) assert.equal(pageRes.json.transcript_excerpt[0]?.text, 'Second page cue');
    if (pageRes.json.next_cursor === null) break;
    if (cursorsSeen.length > 0) {
      assert.equal(pageRes.json.next_cursor > cursorsSeen[cursorsSeen.length - 1], true);
    }
    cursorsSeen.push(pageRes.json.next_cursor);
    cursor = pageRes.json.next_cursor;
  }
  assert.deepEqual(cursorsSeen, [1000, 2000]);
  assert.deepEqual(allTimestamps, [0, 250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750]);
  assert.notEqual(Buffer.compare(sheetBuffers[0], sheetBuffers[1]), 0, 'Burned MM:SS.mmm stamp must reflect page_start_ms offset');
});

test('Category 6: mock-media defects (none/pop/freeze/loop-seam), zero-baseline guards, opt-in ignore-rect & TTL->LRU cache', t => {
  const cacheDir = makeTempDir(t, 'vu-cat6-cache-');
  const workDir = makeTempDir(t, 'vu-cat6-work-');
  const ffmpegExe = path.join(REAL_BIN_DIR, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

  const cleanMock = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', path.join(workDir, 'none.mp4'), '--inject', 'none', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(cleanMock.status, 0, cleanMock.stderr);
  assert.equal(cleanMock.json?.metadata.audio_state, 'HAS_ACTIVE_AUDIO');

  const cleanLoopMotion = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', cleanMock.json.source_ref, '--profile', 'loop', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(cleanLoopMotion.status, 0, cleanLoopMotion.stderr);
  assert.equal(cleanLoopMotion.json?.verdict, 'CLEAN_MOTION');
  assert.equal(cleanLoopMotion.json?.pop_spikes.length, 0);
  assert.equal(cleanLoopMotion.json?.frozen_spans.length, 0);
  assert.equal(cleanLoopMotion.json?.loop_seam_delta.flagged, false);

  const popMock = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', path.join(workDir, 'pop.mp4'), '--inject', 'pop', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(popMock.status, 0, popMock.stderr);
  const popMotion = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', popMock.json.source_ref, '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(popMotion.status, 0, popMotion.stderr);
  assert.equal(popMotion.json?.verdict, 'ANOMALY_FLAGGED');
  assert.equal(popMotion.json?.frozen_spans.length, 0);
  assert.equal(popMotion.json?.pop_spikes.length, 1);
  assert.equal(popMotion.json?.pop_spikes[0].from_frame, 35);
  assert.equal(popMotion.json?.pop_spikes[0].to_frame, 36);
  assert.equal(popMotion.json?.pop_spikes[0].timestamp_ms, 1500);
  assert.equal(popMotion.json?.anomaly_image_paths.length, 1);
  const anomalyPng = decodePngRgba(fs.readFileSync(popMotion.json.anomaly_image_paths[0]));
  assert.equal(anomalyPng.width <= 1920, true);
  assert.equal(anomalyPng.hasAlpha, true);

  const freezeMock = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', path.join(workDir, 'freeze.mp4'), '--inject', 'freeze', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(freezeMock.status, 0, freezeMock.stderr);
  const freezeMotion = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', freezeMock.json.source_ref, '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(freezeMotion.status, 0, freezeMotion.stderr);
  assert.equal(freezeMotion.json?.verdict, 'ANOMALY_FLAGGED');
  assert.equal(freezeMotion.json?.pop_spikes.length, 0);
  assert.equal(freezeMotion.json?.frozen_spans.length, 1);
  assert.equal(freezeMotion.json?.frozen_spans[0].start_frame, 48);
  assert.equal(freezeMotion.json?.frozen_spans[0].end_frame, 53);

  const seamMock = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', path.join(workDir, 'seam.mp4'), '--inject', 'loop-seam', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(seamMock.status, 0, seamMock.stderr);
  const seamGeneral = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', seamMock.json.source_ref, '--profile', 'general', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(seamGeneral.json?.verdict, 'CLEAN_MOTION');
  assert.equal(seamGeneral.json?.pop_spikes.length, 0);
  assert.equal(seamGeneral.json?.frozen_spans.length, 0);
  const seamLoop = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', seamMock.json.source_ref, '--profile', 'loop', '--fail-on-anomaly', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(seamLoop.status, 1);
  assert.equal(seamLoop.json?.verdict, 'ANOMALY_FLAGGED');
  assert.equal(seamLoop.json?.loop_seam_delta.flagged, true);

  const oneFramePath = path.join(workDir, 'one_frame.mp4');
  spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=160x120:r=24', '-frames:v', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', '--', oneFramePath],
    { shell: false, windowsHide: true }
  );
  const oneMeta = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', oneFramePath, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(oneMeta.status, 0);
  const oneView = invokeCli(['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', oneMeta.json.source_ref, '--mode', 'sparse', '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(oneView.status, 0);
  assert.equal(oneView.json?.short_clip_sparse_override, true);
  assert.equal(oneView.json?.sampled_frame_count, 1);

  const oneMotion = invokeCli(['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', oneMeta.json.source_ref, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(oneMotion.status, 1);
  assert.equal(oneMotion.json?.verdict, 'NOT_ASSESSED');
  assert.equal(oneMotion.json?.loop_seam_delta, null);

  const twoFramePath = path.join(workDir, 'two_frame.mp4');
  spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x120:r=24', '-frames:v', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', '--', twoFramePath],
    { shell: false, windowsHide: true }
  );
  const twoMeta = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', twoFramePath, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  const twoMotion = invokeCli(['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', twoMeta.json.source_ref, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(twoMotion.status, 0);
  assert.equal(twoMotion.json?.pop_spikes_status, 'NOT_ASSESSED');

  const truncPath = path.join(workDir, 'trunc.mp4');
  fs.copyFileSync(cleanMock.json.path, truncPath);
  const truncMeta = invokeCli(['metadata', '--bin-dir', REAL_BIN_DIR, '--input', truncPath, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(truncMeta.status, 0);
  const tsAfterMeta = readManifest(fs.realpathSync(cacheDir)).entries[truncMeta.json.source_ref].last_accessed_at;
  const origBytes = fs.readFileSync(truncPath);
  fs.writeFileSync(truncPath, origBytes.subarray(0, Math.floor(origBytes.length * 0.25)));
  const truncMotion = invokeCli(['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', truncMeta.json.source_ref, '--json'], {
    STUDIO_VIDEO_CACHE_DIR: cacheDir
  });
  assert.equal(truncMotion.status, 1);
  assert.equal(truncMotion.json?.verdict, 'NOT_ASSESSED');
  assert.equal(truncMotion.json?.decode_incomplete, true);
  assert.equal(truncMotion.json?.loop_seam_delta, null);
  const tsAfterMotion = readManifest(fs.realpathSync(cacheDir)).entries[truncMeta.json.source_ref].last_accessed_at;
  assert.equal(tsAfterMotion >= tsAfterMeta, true);

  const cornerFrames = [];
  for (let i = 0; i < 10; i++) {
    const f = new Uint8Array(100 * 100 * 3).fill(30);
    const barX = 10 + i * 2;
    for (let y = 40; y < 70; y++) {
      for (let x = barX; x < barX + 20; x++) {
        const p = (y * 100 + x) * 3;
        f[p] = 220; f[p + 1] = 200; f[p + 2] = 90;
      }
    }
    if (i === 5) {
      for (let y = 0; y < 35; y++) {
        for (let x = 0; x < 35; x++) {
          const p = (y * 100 + x) * 3;
          f[p] = 255; f[p + 1] = 255; f[p + 2] = 255;
        }
      }
    }
    cornerFrames.push(f);
  }
  const unmaskedCorner = analyzeMotionFrames(cornerFrames, { width: 100, height: 100, fps: 24 });
  assert.equal(unmaskedCorner.verdict, 'ANOMALY_FLAGGED');
  const maskedCorner = analyzeMotionFrames(cornerFrames, {
    width: 100,
    height: 100,
    fps: 24,
    ignoreRect: { x: 0, y: 0, w: 36, h: 36 }
  });
  assert.equal(maskedCorner.verdict, 'CLEAN_MOTION');

  const ttlCacheDir = fs.realpathSync(makeTempDir(t, 'vu-ttl-lru-'));
  const refExpired = '1'.repeat(64);
  const refOlderLru = '2'.repeat(64);
  const refNewest = '3'.repeat(64);
  const now = 1_800_000_000_000;
  const dayMs = 86_400_000;
  for (const r of [refExpired, refOlderLru, refNewest]) {
    fs.mkdirSync(path.join(ttlCacheDir, r), { recursive: true });
    fs.writeFileSync(path.join(ttlCacheDir, r, 'blob.bin'), Buffer.alloc(400_000, 7));
  }
  writeManifestAtomic(ttlCacheDir, {
    schema_version: 1,
    entries: {
      [refExpired]: { source_ref: refExpired, created_at: now - (6 * dayMs), last_accessed_at: now - 1000 },
      [refOlderLru]: { source_ref: refOlderLru, created_at: now - (2 * dayMs), last_accessed_at: now - (2 * dayMs) },
      [refNewest]: { source_ref: refNewest, created_at: now - dayMs, last_accessed_at: now - dayMs }
    }
  });

  const prune1 = pruneCache(ttlCacheDir, { maxBytes: 900_000, ttlMs: 5 * dayMs, nowMs: now });
  assert.equal(prune1.evicted.length, 1);
  assert.equal(prune1.evicted[0].source_ref, refExpired);
  assert.equal(prune1.evicted[0].reason, 'ttl');
  assert.equal(fs.existsSync(path.join(ttlCacheDir, refOlderLru)), true);

  const prune2 = pruneCache(ttlCacheDir, { maxBytes: 500_000, ttlMs: 5 * dayMs, nowMs: now, protectedRef: refOlderLru });
  assert.equal(prune2.evicted.length, 1);
  assert.equal(prune2.evicted[0].source_ref, refNewest);
  assert.equal(prune2.evicted[0].reason, 'lru');
  assert.equal(Boolean(readManifest(ttlCacheDir).entries[refOlderLru]), true);

  const cacheStatusCli = invokeCli(['cache', 'status', '--json'], { STUDIO_VIDEO_CACHE_DIR: ttlCacheDir });
  assert.equal(cacheStatusCli.status, 0);
  assert.equal(cacheStatusCli.json?.entries_count, 1);
  const cachePruneDry = invokeCli(['cache', 'prune', '--all', '--dry-run', '--json'], { STUDIO_VIDEO_CACHE_DIR: ttlCacheDir });
  assert.equal(cachePruneDry.status, 0);
  assert.equal(cachePruneDry.json?.dry_run, true);
  assert.equal(cachePruneDry.json?.evicted_count, 1);
  const cachePruneReal = invokeCli(['cache', 'prune', '--all', '--json'], { STUDIO_VIDEO_CACHE_DIR: ttlCacheDir });
  assert.equal(cachePruneReal.status, 0);
  assert.equal(cachePruneReal.json?.remaining_entries, 0);

  if (!PRE_CACHE_EXISTS) {
    assert.equal(fs.existsSync(WORKSPACE_DEFAULT_CACHE), false);
  } else {
    assert.equal(fs.statSync(WORKSPACE_DEFAULT_CACHE).mtimeMs, PRE_CACHE_MTIME);
  }
});

test('Category 7: Multi-slice fetch (--input & --url) across metadata/view/motion-measure & zero-orphan cache hygiene', t => {
  const multiCacheDir = makeTempDir(t, 'vu-cat7-multicache-');
  const cleanCacheDir = makeTempDir(t, 'vu-cat7-cleancache-');
  const workDir = makeTempDir(t, 'vu-cat7-work-');
  const hybridBinDir = makeTempDir(t, 'vu-cat7-hybridbin-');
  const ext = process.platform === 'win32' ? '.exe' : '';

  buildNativeExeForwarder(hybridBinDir, 'ffmpeg', path.join(REAL_BIN_DIR, `ffmpeg${ext}`));
  buildNativeExeForwarder(hybridBinDir, 'ffprobe', path.join(REAL_BIN_DIR, `ffprobe${ext}`));

  const freezeSrcPath = path.join(workDir, 'freeze_src.mp4');
  const freezeGen = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', freezeSrcPath, '--inject', 'freeze', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: multiCacheDir }
  );
  assert.equal(freezeGen.status, 0, freezeGen.stderr);

  buildNativeYtDlpStub(hybridBinDir, path.join(hybridBinDir, 'yt-log.json'), freezeSrcPath);

  const multiInputFetch = invokeCli(
    ['fetch', '--bin-dir', REAL_BIN_DIR, '--input', freezeSrcPath, '--max-slice-mb', '0.0724', '--window', '00:00-00:03', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: multiCacheDir }
  );
  assert.equal(multiInputFetch.status, 0, multiInputFetch.stderr);
  assert.equal(multiInputFetch.json?.ok, true);
  assert.equal(multiInputFetch.json?.slice_paths.length >= 2, true);
  assert.equal(multiInputFetch.json?.slices.length, multiInputFetch.json?.slice_paths.length);
  assert.equal(Boolean(multiInputFetch.json?.concat_path && fs.existsSync(multiInputFetch.json.concat_path)), true);
  for (const sp of multiInputFetch.json.slice_paths) {
    const sb = fs.statSync(sp).size;
    assert.equal(sb <= 72_400, true, `Expected slice ${sp} (${sb}B) <= 72400B`);
  }
  assert.equal(multiInputFetch.json?.metadata.duration_ms >= 2900, true);
  assert.equal(multiInputFetch.json?.metadata.frame_count, 72);
  assert.equal(multiInputFetch.json?.metadata.audio_state, 'HAS_ACTIVE_AUDIO');

  const multiMotion = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', multiInputFetch.json.source_ref, '--json'],
    { STUDIO_VIDEO_CACHE_DIR: multiCacheDir }
  );
  assert.equal(multiMotion.status, 0, multiMotion.stderr);
  assert.equal(multiMotion.json?.decoded_frames, 72);
  assert.equal(multiMotion.json?.verdict, 'ANOMALY_FLAGGED');
  assert.equal(multiMotion.json?.pop_spikes.length, 0);
  assert.equal(multiMotion.json?.frozen_spans.length, 1);
  assert.equal(multiMotion.json?.frozen_spans[0].start_frame, 48);
  assert.equal(multiMotion.json?.frozen_spans[0].end_frame, 53);

  const secondSliceView = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', multiInputFetch.json.source_ref, '--start', '2000', '--end', '2800', '--mode', 'dense', '--fps', '4', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: multiCacheDir }
  );
  assert.equal(secondSliceView.status, 0, secondSliceView.stderr);
  assert.equal(secondSliceView.json?.ok, true);
  assert.equal(fs.existsSync(secondSliceView.json.clip_slice_path), true);
  assert.equal(fs.existsSync(secondSliceView.json.contact_sheet_path), true);

  const multiUrlFetch = invokeCli(
    ['fetch', '--bin-dir', hybridBinDir, '--url', 'https://example.com/watch?v=oversized_dl', '--max-slice-mb', '0.0724', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: multiCacheDir }
  );
  assert.equal(multiUrlFetch.status, 0, multiUrlFetch.stderr);
  assert.equal(multiUrlFetch.json?.slice_paths.length >= 2, true);
  assert.equal(multiUrlFetch.json?.metadata.frame_count, 72);
  for (const sp of multiUrlFetch.json.slice_paths) {
    assert.equal(fs.statSync(sp).size <= 72_400, true);
  }
  const multiUrlMotion = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', multiUrlFetch.json.source_ref, '--json'],
    { STUDIO_VIDEO_CACHE_DIR: multiCacheDir }
  );
  assert.equal(multiUrlMotion.status, 0, multiUrlMotion.stderr);
  assert.equal(multiUrlMotion.json?.decoded_frames, 72);
  assert.equal(multiUrlMotion.json?.frozen_spans[0]?.start_frame, 48);

  const noOutMock = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--duration', '1.0', '--fps', '12', '--inject', 'none', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cleanCacheDir }
  );
  assert.equal(noOutMock.status, 0, noOutMock.stderr);
  assert.equal(fs.existsSync(path.join(cleanCacheDir, 'mock')), false);
  assert.equal(noOutMock.json?.path.includes(noOutMock.json.source_ref), true);

  const failedUrlFetch = invokeCli(
    ['fetch', '--bin-dir', hybridBinDir, '--url', 'https://example.com/watch?v=fail_midway', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cleanCacheDir }
  );
  assert.equal(failedUrlFetch.status, 1);

  const failedCapFetch = invokeCli(
    ['fetch', '--bin-dir', REAL_BIN_DIR, '--input', freezeSrcPath, '--max-slice-mb', '0.0005', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cleanCacheDir }
  );
  assert.equal(failedCapFetch.status, 1);
  assert.equal(failedCapFetch.json?.error_code, 'SLICE_CAP_EXCEEDED');

  const statusAfterFails = invokeCli(['cache', 'status', '--json'], { STUDIO_VIDEO_CACHE_DIR: cleanCacheDir });
  assert.equal(statusAfterFails.status, 0);
  assert.equal(statusAfterFails.json?.entries_count, 1);
  assert.equal(statusAfterFails.json?.orphan_count, 0);
  assert.equal(statusAfterFails.json?.orphan_bytes, 0);

  fs.mkdirSync(path.join(cleanCacheDir, 'stray_orphan_dir'), { recursive: true });
  fs.writeFileSync(path.join(cleanCacheDir, 'stray_orphan_dir', 'leak.mp4'), Buffer.alloc(2048, 1));
  const statusWithOrphan = invokeCli(['cache', 'status', '--json'], { STUDIO_VIDEO_CACHE_DIR: cleanCacheDir });
  assert.equal(statusWithOrphan.json?.orphan_count, 1);
  assert.equal(statusWithOrphan.json?.orphan_bytes, 2048);

  const pruneAllClean = invokeCli(['cache', 'prune', '--all', '--json'], { STUDIO_VIDEO_CACHE_DIR: cleanCacheDir });
  assert.equal(pruneAllClean.status, 0);
  assert.equal(pruneAllClean.json?.remaining_entries, 0);
  assert.equal(pruneAllClean.json?.remaining_bytes, 0);

  const remainingTopItems = fs.readdirSync(cleanCacheDir, { withFileTypes: true });
  const remainingSubdirs = remainingTopItems.filter(d => d.isDirectory());
  assert.equal(remainingSubdirs.length, 0);
  const remainingMp4s = remainingTopItems.filter(d => /\.mp4$/i.test(d.name));
  assert.equal(remainingMp4s.length, 0);
});

test('Category 8: Windowed fetch source-offset alignment (Playbook A, motion-measure, transcripts & multi-VTT cleanup)', t => {
  const cacheDir = makeTempDir(t, 'vu-cat8-cache-');
  const workDir = makeTempDir(t, 'vu-cat8-work-');
  const hybridBinDir = makeTempDir(t, 'vu-cat8-hybridbin-');
  const ext = process.platform === 'win32' ? '.exe' : '';
  const ffmpegExe = path.join(REAL_BIN_DIR, `ffmpeg${ext}`);

  buildNativeExeForwarder(hybridBinDir, 'ffmpeg', ffmpegExe);
  buildNativeExeForwarder(hybridBinDir, 'ffprobe', path.join(REAL_BIN_DIR, `ffprobe${ext}`));

  const tutorialPath = path.join(workDir, 'tutorial360.mp4');
  const encTut = spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#182436:s=64x36:r=2:d=360', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40', '-pix_fmt', 'yuv420p', '-an', '--', tutorialPath],
    { shell: false, encoding: 'utf8', windowsHide: true }
  );
  assert.equal(encTut.status, 0, encTut.stderr);
  fs.writeFileSync(
    path.join(workDir, 'tutorial360.vtt'),
    [
      'WEBVTT',
      '',
      '00:00:02.000 --> 00:00:05.000',
      'Intro greeting outside window',
      '',
      '00:03:20.000 --> 00:03:25.000',
      'Overview inside window before zoom',
      '',
      '00:03:50.000 --> 00:04:02.000',
      'Shader modifier tweak inside dense zoom',
      '',
      '00:05:50.000 --> 00:05:55.000',
      'Outro outside window'
    ].join('\n'),
    'utf8'
  );

  const pbFetch = invokeCli(
    ['fetch', '--bin-dir', REAL_BIN_DIR, '--input', tutorialPath, '--window', '03:10-05:40', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(pbFetch.status, 0, pbFetch.stderr);
  assert.equal(pbFetch.json?.window_offset_ms, 190_000);
  assert.deepEqual(pbFetch.json?.source_window_ms, { start_ms: 190_000, end_ms: 340_000 });

  const pbSparse = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', pbFetch.json.source_ref, '--mode', 'sparse', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(pbSparse.status, 0, pbSparse.stderr);
  assert.equal(pbSparse.json?.window_ms.start_ms, 190_000);
  assert.equal(pbSparse.json?.window_ms.end_ms, 340_000);
  assert.equal(pbSparse.json?.sampled_timestamps_ms[0], 190_000);
  assert.equal(pbSparse.json?.transcript_excerpt.length, 2);
  assert.equal(pbSparse.json?.transcript_excerpt.some(c => c.text.includes('Intro')), false);

  const pbDenseP1 = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', pbFetch.json.source_ref, '--mode', 'dense', '--start', '03:45', '--end', '04:15', '--fps', '2', '--page-ms', '15000', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(pbDenseP1.status, 0, pbDenseP1.stderr);
  assert.equal(pbDenseP1.json?.window_ms.start_ms, 225_000);
  assert.equal(pbDenseP1.json?.window_ms.end_ms, 240_000);
  assert.equal(pbDenseP1.json?.next_cursor, 240_000);
  assert.equal(pbDenseP1.json?.sampled_timestamps_ms[0], 225_000);
  assert.equal(pbDenseP1.json?.transcript_excerpt.length, 1);
  assert.equal(pbDenseP1.json?.transcript_excerpt[0].text, 'Shader modifier tweak inside dense zoom');

  const pbDenseP2 = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', pbFetch.json.source_ref, '--mode', 'dense', '--start', '03:45', '--end', '04:15', '--fps', '2', '--page-ms', '15000', '--cursor', String(pbDenseP1.json.next_cursor), '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(pbDenseP2.status, 0, pbDenseP2.stderr);
  assert.equal(pbDenseP2.json?.window_ms.start_ms, 240_000);
  assert.equal(pbDenseP2.json?.window_ms.end_ms, 255_000);
  assert.equal(pbDenseP2.json?.next_cursor, null);

  const outOfWinView = invokeCli(
    ['view', '--bin-dir', REAL_BIN_DIR, '--source-ref', pbFetch.json.source_ref, '--start', '00:10', '--end', '00:20', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(outOfWinView.status, 1);
  assert.equal(outOfWinView.json?.error_code, 'INVALID_WINDOW');

  const pop4Path = path.join(workDir, 'pop4s.mp4');
  const pop4Gen = invokeCli(
    ['mock-media', '--bin-dir', REAL_BIN_DIR, '--out', pop4Path, '--duration', '4.0', '--fps', '24', '--inject', 'pop', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(pop4Gen.status, 0, pop4Gen.stderr);
  const popWinFetch = invokeCli(
    ['fetch', '--bin-dir', REAL_BIN_DIR, '--input', pop4Path, '--window', '00:01-00:04', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(popWinFetch.status, 0, popWinFetch.stderr);
  const popWinMotion = invokeCli(
    ['motion-measure', '--bin-dir', REAL_BIN_DIR, '--source-ref', popWinFetch.json.source_ref, '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(popWinMotion.status, 0, popWinMotion.stderr);
  assert.equal(popWinMotion.json?.window_offset_ms, 1000);
  assert.equal(popWinMotion.json?.pop_spikes.length, 1);
  assert.equal(popWinMotion.json?.pop_spikes[0].timestamp_ms, 2000);

  const tenSecClip = path.join(workDir, 'ten_sec.mp4');
  spawnSync(
    ffmpegExe,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#223344:s=160x90:r=10:d=10', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p', '-an', '--', tenSecClip],
    { shell: false, windowsHide: true }
  );
  const ytLog = path.join(hybridBinDir, 'yt-cat8-log.json');
  buildNativeYtDlpStub(hybridBinDir, ytLog, tenSecClip);

  const remoteOobWin = invokeCli(
    ['fetch', '--bin-dir', hybridBinDir, '--url', 'https://example.com/watch?v=windowed_multilang', '--window', '02:00-02:30', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(remoteOobWin.status, 1);
  assert.equal(remoteOobWin.json?.error_code, 'INVALID_WINDOW');
  const callsAfterOob = JSON.parse(fs.readFileSync(ytLog, 'utf8'));
  assert.equal(callsAfterOob.length, 1, 'Expected pre-download INVALID_WINDOW rejection without 2nd yt-dlp download call');

  const urlWinFetch = invokeCli(
    ['fetch', '--bin-dir', hybridBinDir, '--url', 'https://example.com/watch?v=windowed_multilang', '--window', '00:20-00:30', '--json'],
    { STUDIO_VIDEO_CACHE_DIR: cacheDir }
  );
  assert.equal(urlWinFetch.status, 0, urlWinFetch.stderr);
  assert.equal(urlWinFetch.json?.window_offset_ms, 20_000);
  assert.deepEqual(urlWinFetch.json?.source_window_ms, { start_ms: 20_000, end_ms: 30_000 });

  const urlEntryDir = path.join(fs.realpathSync(cacheDir), urlWinFetch.json.source_ref);
  const entryFiles = fs.readdirSync(urlEntryDir);
  assert.equal(entryFiles.some(f => /\.(vtt|srt)$/i.test(f)), false, `Expected 0 leftover raw subtitle files, got: ${entryFiles.join(',')}`);
  const savedTranscript = JSON.parse(fs.readFileSync(urlWinFetch.json.transcript_path, 'utf8'));
  assert.equal(savedTranscript.cues.length, 1);
  assert.equal(savedTranscript.cues[0].text, 'Human EN window cue');
});
