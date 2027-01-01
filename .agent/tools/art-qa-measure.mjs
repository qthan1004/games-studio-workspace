#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { readGlb } from './check-modular-assembly.mjs';
import { decodeImageDimensions, validateQcPair } from './lib/studio-gates.mjs';

const USAGE = `Usage:
  node art-qa-measure.mjs lint-submission --asset-dir <dir> --submission <json> [--gate <G1|G2|G3>] [--mode <2d|3d>] [--json]
  node art-qa-measure.mjs measure --asset-dir <dir> --submission <json> [--gate <G1|G2|G3>] [--mode <2d|3d>] [--out-stem <stem>] [--json]
  node art-qa-measure.mjs verify-report --asset-dir <dir> --submission <json> --qa-json|--qa-report <qa.json> [--gate <G1|G2|G3>] [--mode <2d|3d>] [--qc-md <qc.md>] [--json]
`;

const PNG_SIG = '89504e470d0a1a0a';
const ORGANIC_DIR_RE = /(?:^|[\\/])(?:characters|creatures|hair)(?:[\\/]|$)/i;
const SUBSCORE_LIMITS = [35, 35, 30];
const SUBSCORE_FLOORS = [31.5, 31.5, 27.0];
const TRACK_A_KEYS = ['silhouette_proportions', 'macro_detail_cutouts', 'color_shading_fidelity'];
const TRACK_A_LEGACY_KEYS = ['silhouette_proportion', 'macro_detail_apertures', 'color_shading'];
const TRACK_B_KEYS = ['wireframe_edge_flow', 'curvature_matcap_rims', 'normals_uv_socket_hygiene'];
const TRACK_B_2D_ALIASES = ['alpha_matte_cleanliness', 'pixel_edge_integrity', 'layer_format_hygiene'];
const TRACK_B_LEGACY_KEYS = ['wireframe_edge_loop', 'specular_surface_continuity', 'orientation_uv_socket'];

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function resolveMaybeRelative(assetDir, rawPath) {
  if (!rawPath) return '';
  if (path.isAbsolute(rawPath)) return path.resolve(rawPath);
  const fromAsset = path.resolve(assetDir, rawPath);
  if (fs.existsSync(fromAsset)) return fromAsset;
  const fromCwd = path.resolve(process.cwd(), rawPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return fromAsset;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

// Decode 8-bit non-interlaced PNG (color types 0, 2, 4, 6; filters 0..4) to RGBA Uint8Array.
export function decodePngRgba(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length < 45 || buf.toString('hex', 0, 8) !== PNG_SIG) {
    throw new Error('Invalid PNG signature');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 0;
  let trns = null;
  const idatChunks = [];
  let sawIend = false;

  for (let offset = 8; offset + 12 <= buf.length;) {
    const size = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const end = offset + 8 + size;
    if (end + 4 > buf.length) throw new Error(`Truncated PNG chunk: ${type}`);
    if (crc32(buf.subarray(offset + 4, end)) !== buf.readUInt32BE(end)) {
      throw new Error(`Invalid PNG chunk CRC: ${type}`);
    }
    const chunkData = buf.subarray(offset + 8, end);
    if (type === 'IHDR') {
      if (size !== 13) throw new Error('Invalid PNG IHDR length');
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      interlace = chunkData[12];
    } else if (type === 'tRNS') {
      trns = Buffer.from(chunkData);
    } else if (type === 'IDAT' && size > 0) {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }
    offset = end + 4;
  }

  if (!sawIend || !(width > 0 && height > 0) || idatChunks.length === 0) {
    throw new Error('Incomplete PNG stream');
  }
  if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth: ${bitDepth}`);
  if (interlace !== 0) throw new Error('Interlaced PNG is not supported');
  const bpp = ({ 0: 1, 2: 3, 4: 2, 6: 4 })[colorType];
  if (!bpp) throw new Error(`Unsupported PNG color type: ${colorType}`);

  const stride = width * bpp;
  const rowBytes = 1 + stride;
  const inflated = inflateSync(Buffer.concat(idatChunks), { maxOutputLength: 512 * 1024 * 1024 });
  if (inflated.length !== height * rowBytes) {
    throw new Error(`PNG payload length mismatch (${inflated.length} !== ${height * rowBytes})`);
  }

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const srcRow = y * rowBytes;
    const dstRow = y * stride;
    const filter = inflated[srcRow];
    if (filter > 4) throw new Error(`Invalid PNG row filter ${filter} at row ${y}`);
    for (let x = 0; x < stride; x++) {
      const rawByte = inflated[srcRow + 1 + x];
      const left = x >= bpp ? recon[dstRow + x - bpp] : 0;
      const up = y > 0 ? recon[dstRow - stride + x] : 0;
      const upLeft = (x >= bpp && y > 0) ? recon[dstRow - stride + x - bpp] : 0;
      let val = rawByte;
      if (filter === 1) val = (rawByte + left) & 0xff;
      else if (filter === 2) val = (rawByte + up) & 0xff;
      else if (filter === 3) val = (rawByte + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (rawByte + paethPredictor(left, up, upLeft)) & 0xff;
      recon[dstRow + x] = val;
    }
  }

  const trnsGray = colorType === 0 && trns && trns.length >= 2 ? trns.readUInt16BE(0) & 0xff : -1;
  const trnsRgb = colorType === 2 && trns && trns.length >= 6
    ? [trns.readUInt16BE(0) & 0xff, trns.readUInt16BE(2) & 0xff, trns.readUInt16BE(4) & 0xff]
    : null;

  const data = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    const s = i * bpp;
    if (colorType === 0) {
      const g = recon[s];
      data[p] = g; data[p + 1] = g; data[p + 2] = g;
      data[p + 3] = g === trnsGray ? 0 : 255;
    } else if (colorType === 2) {
      const r = recon[s], g = recon[s + 1], b = recon[s + 2];
      data[p] = r; data[p + 1] = g; data[p + 2] = b;
      data[p + 3] = (trnsRgb && r === trnsRgb[0] && g === trnsRgb[1] && b === trnsRgb[2]) ? 0 : 255;
    } else if (colorType === 4) {
      const g = recon[s];
      data[p] = g; data[p + 1] = g; data[p + 2] = g; data[p + 3] = recon[s + 1];
    } else {
      data[p] = recon[s]; data[p + 1] = recon[s + 1]; data[p + 2] = recon[s + 2]; data[p + 3] = recon[s + 3];
    }
  }

  return {
    width,
    height,
    colorType,
    hasAlpha: colorType === 4 || colorType === 6 || Boolean(trns),
    data
  };
}

// Encode RGBA Uint8Array into a valid 8-bit colorType 6 PNG Buffer.
export function encodePngRgba(width, height, rgba) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PNG dimensions for encoding');
  }
  if (!rgba || rgba.length !== width * height * 4) {
    throw new Error('RGBA buffer length does not match width * height * 4');
  }
  const makeChunk = (type, payload) => {
    const out = Buffer.alloc(12 + payload.length);
    out.writeUInt32BE(payload.length, 0);
    out.write(type, 4, 'ascii');
    payload.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, out.length - 4)), out.length - 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + stride)] = 0;
    const srcStart = y * stride;
    for (let x = 0; x < stride; x++) {
      raw[y * (1 + stride) + 1 + x] = rgba[srcStart + x];
    }
  }
  return Buffer.concat([
    Buffer.from(PNG_SIG, 'hex'),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', deflateSync(raw)),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function parseHexRgb(hexStr) {
  const clean = String(hexStr || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) throw new Error(`Invalid hex color: ${hexStr}`);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16)
  ];
}

// Convert sRGB [0..255] to CIE L*a*b* under D65 reference white.
export function rgbToLab(r, g, b) {
  const lin = c => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const rl = lin(r);
  const gl = lin(g);
  const bl = lin(b);
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.00000;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function unpackLab(lab) {
  if (Array.isArray(lab)) return [Number(lab[0]), Number(lab[1]), Number(lab[2])];
  return [Number(lab.L ?? lab.l), Number(lab.a), Number(lab.b)];
}

// Compute perceptual color difference per Sharma-Wu-Dalal CIEDE2000 (kL=kC=kH=1).
export function ciede2000(lab1, lab2) {
  const [L1, a1, b1] = unpackLab(lab1);
  const [L2, a2, b2] = unpackLab(lab2);
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;
  const pow25_7 = 6103515625;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + pow25_7)));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = (b1 === 0 && a1p === 0) ? 0 : ((Math.atan2(b1, a1p) * deg) + 360) % 360;
  const h2p = (b2 === 0 && a2p === 0) ? 0 : ((Math.atan2(b2, a2p) * deg) + 360) % 360;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
  }

  const T = 1 -
    0.17 * Math.cos((hbarp - 30) * rad) +
    0.24 * Math.cos((2 * hbarp) * rad) +
    0.32 * Math.cos((3 * hbarp + 6) * rad) -
    0.20 * Math.cos((4 * hbarp - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + pow25_7));
  const L50 = Lbarp - 50;
  const SL = 1 + (0.015 * L50 * L50) / Math.sqrt(20 + L50 * L50);
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;

  const tL = dLp / SL;
  const tC = dCp / SC;
  const tH = dHp / SH;
  return Math.sqrt(Math.max(0, tL * tL + tC * tC + tH * tH + RT * tC * tH));
}

function parseRoi(roi, width, height) {
  let x, y, w, h;
  if (Array.isArray(roi) && roi.length === 4) {
    [x, y, w, h] = roi.map(Number);
  } else if (roi && typeof roi === 'object') {
    x = Number(roi.x); y = Number(roi.y); w = Number(roi.w ?? roi.width); h = Number(roi.h ?? roi.height);
  } else {
    throw new Error('ROI must be [x,y,w,h] or {x,y,w,h}');
  }
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(y)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(x + w)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(y + h)));
  return { x0, y0, x1, y1 };
}

function loadSubmissionJson(assetDir, submissionPath) {
  const absSub = resolveMaybeRelative(assetDir, submissionPath);
  if (!fs.existsSync(absSub) || !fs.statSync(absSub).isFile()) {
    throw new Error(`Submission file not found: ${submissionPath}`);
  }
  const submission = JSON.parse(fs.readFileSync(absSub, 'utf8'));
  return { absSub, submission };
}

// Lint artist submission bundle for target hash integrity, required diagnostic sheets, and uniqueness.
export function lintArtSubmission(assetDir, submissionPath, opts = {}) {
  const resolvedDir = path.resolve(assetDir);
  const expectedGateRaw = opts?.expectedGate ? String(opts.expectedGate).trim().toUpperCase() : '';
  const expectedGate = ['G1', 'G2', 'G3'].includes(expectedGateRaw) ? expectedGateRaw : '';
  const expectedModeRaw = opts?.expectedMode ? String(opts.expectedMode).trim().toLowerCase() : '';
  const expectedMode = ['2d', '3d'].includes(expectedModeRaw) ? expectedModeRaw : '';
  const errors = [];
  const warnings = [];
  const checkedFiles = [];

  let submission;
  let absSub;
  try {
    ({ absSub, submission } = loadSubmissionJson(resolvedDir, submissionPath));
  } catch (err) {
    return {
      ok: false,
      mode: expectedMode || 'unknown',
      gate: expectedGate || 'G1',
      targetPath: '',
      targetSha256: '',
      submission: null,
      errors: [err.message],
      warnings,
      checkedFiles
    };
  }

  const declaredGate = String(submission.gate || '').trim().toUpperCase();
  if (expectedGate && declaredGate !== expectedGate) {
    errors.push(`SUBMISSION_GATE_MISMATCH (submission.gate='${submission.gate || 'missing'}' !== expected '${expectedGate}').`);
  }
  const effectiveGate = expectedGate || declaredGate || 'G1';
  const targetRaw = String(submission.target_path || '').trim();
  const targetPath = targetRaw ? resolveMaybeRelative(resolvedDir, targetRaw) : '';
  const declaredMode = String(submission.mode || (/\.(png|webp)$/i.test(targetPath) ? '2d' : '3d')).trim().toLowerCase();
  if (expectedMode && declaredMode !== expectedMode) {
    errors.push(`SUBMISSION_MODE_MISMATCH (submission.mode='${declaredMode || 'missing'}' !== expected '${expectedMode}').`);
  }
  const mode = expectedMode || declaredMode;
  let actualSha = '';

  if (!targetPath || !fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    errors.push(`Missing target_path file: ${targetRaw || '(empty)'}`);
  } else {
    const targetBytes = fs.readFileSync(targetPath);
    actualSha = sha256Bytes(targetBytes);
    const declaredSha = String(submission.target_sha256 || '').trim().toLowerCase();
    if (!declaredSha || declaredSha !== actualSha) {
      errors.push(`target_sha256 mismatch: declared '${declaredSha || 'missing'}', actual '${actualSha}'.`);
    }
    checkedFiles.push({ role: 'target', path: targetPath, sha256: actualSha });
    if (mode === '2d') {
      try {
        const info = decodeImageDimensions(targetBytes, targetPath);
        if (!['png', 'webp'].includes(info.format)) {
          errors.push(`2D target must be PNG or WebP (got ${info.format}).`);
        }
        if (!info.hasAlpha) errors.push('2D target requires true alpha channel (hasAlpha === true).');
        if (info.width % 4 !== 0 || info.height % 4 !== 0) {
          errors.push(`2D target dimensions (${info.width}x${info.height}) must be multiples of 4.`);
        }
      } catch (err) {
        errors.push(`2D target decode failed: ${err.message}`);
      }
    }
  }

  const sheetHashes = new Map();
  const checkImage = (rawRel, label, { minW = 0, minH = 0, requirePngAlphaRatio = false } = {}) => {
    const abs = resolveMaybeRelative(resolvedDir, rawRel);
    if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      errors.push(`${label} file missing: ${rawRel}`);
      return null;
    }
    const bytes = fs.readFileSync(abs);
    const hash = sha256Bytes(bytes);
    const prev = sheetHashes.get(hash);
    if (prev) {
      errors.push(`Duplicate image SHA-256 across submission sheets: '${label}' duplicates '${prev}'.`);
    } else {
      sheetHashes.set(hash, label);
    }
    let info;
    try {
      info = decodeImageDimensions(bytes, abs);
    } catch (err) {
      errors.push(`${label} decode failed (${rawRel}): ${err.message}`);
      return null;
    }
    if (minW > 0 && info.width < minW) {
      errors.push(`${label} width ${info.width}px < required ${minW}px (${rawRel}).`);
    }
    if (minH > 0 && info.height < minH) {
      errors.push(`${label} height ${info.height}px < required ${minH}px (${rawRel}).`);
    }
    if (requirePngAlphaRatio) {
      if (info.format !== 'png') {
        errors.push(`${label} must be an RGBA PNG (got ${info.format}).`);
      } else {
        try {
          const png = decodePngRgba(bytes);
          if (!png.hasAlpha) {
            errors.push(`${label} PNG must include an alpha channel.`);
          } else {
            let zeroAlpha = 0;
            const total = png.width * png.height;
            for (let i = 3; i < png.data.length; i += 4) {
              if (png.data[i] === 0) zeroAlpha++;
            }
            const ratio = zeroAlpha / Math.max(1, total);
            if (ratio < 0.05) {
              errors.push(`${label} transparent alpha===0 ratio ${(ratio * 100).toFixed(2)}% < 5.0% (rejects opaque BackKey wash).`);
            }
          }
        } catch (err) {
          errors.push(`${label} RGBA decode failed: ${err.message}`);
        }
      }
    }
    checkedFiles.push({ role: label, path: abs, sha256: hash, width: info.width, height: info.height });
    return { abs, hash, info };
  };

  const visualSheets = Array.isArray(submission.visual_sheets) ? submission.visual_sheets : [];
  const macroCrops = Array.isArray(submission.macro_crops) ? submission.macro_crops : [];

  if (mode === '3d') {
    if (visualSheets.length < 1) {
      errors.push('3D submission requires >= 1 image in visual_sheets (height >= 960px).');
    } else {
      visualSheets.forEach((p, idx) => checkImage(p, `visual_sheets[${idx}]`, { minH: 960 }));
    }
    if (macroCrops.length < 3) {
      errors.push(`3D submission requires >= 3 unique macro_crops (>= 384x384px, got ${macroCrops.length}).`);
    } else {
      macroCrops.forEach((p, idx) => checkImage(p, `macro_crops[${idx}]`, { minW: 384, minH: 384 }));
    }
    if (['G1', 'G2', 'G3'].includes(effectiveGate)) {
      if (!submission.wireframe_sheet) errors.push(`3D ${effectiveGate} submission requires wireframe_sheet (height >= 960px).`);
      else checkImage(submission.wireframe_sheet, 'wireframe_sheet', { minH: 960 });

      if (!submission.matcap_orientation_sheet) errors.push(`3D ${effectiveGate} submission requires matcap_orientation_sheet (height >= 960px).`);
      else checkImage(submission.matcap_orientation_sheet, 'matcap_orientation_sheet', { minH: 960 });
    }
    if (effectiveGate === 'G1' || effectiveGate === 'G3') {
      if (!submission.flat_id_alpha) errors.push(`3D ${effectiveGate} submission requires flat_id_alpha PNG with alpha===0 ratio >= 0.05.`);
      else checkImage(submission.flat_id_alpha, 'flat_id_alpha', { requirePngAlphaRatio: true });
    } else if (submission.flat_id_alpha) {
      checkImage(submission.flat_id_alpha, 'flat_id_alpha', { requirePngAlphaRatio: true });
    }
    if (effectiveGate === 'G2' || effectiveGate === 'G3') {
      if (!submission.uv_checker_sheet) errors.push(`3D ${effectiveGate} submission requires uv_checker_sheet (height >= 960px).`);
      else checkImage(submission.uv_checker_sheet, 'uv_checker_sheet', { minH: 960 });
    } else if (submission.uv_checker_sheet) {
      checkImage(submission.uv_checker_sheet, 'uv_checker_sheet', { minH: 960 });
    }
    if (submission.topology_contract === 'subd_quad' && !submission.topology_dump) {
      errors.push('3D submission with topology_contract="subd_quad" requires topology_dump JSON.');
    }
    if (submission.topology_dump) {
      const dumpAbs = resolveMaybeRelative(resolvedDir, submission.topology_dump);
      if (!fs.existsSync(dumpAbs) || !fs.statSync(dumpAbs).isFile()) {
        errors.push(`topology_dump file missing: ${submission.topology_dump}`);
      } else {
        try {
          JSON.parse(fs.readFileSync(dumpAbs, 'utf8'));
        } catch (err) {
          errors.push(`topology_dump invalid JSON: ${err.message}`);
        }
      }
    }
  } else {
    if (visualSheets.length < 1) {
      errors.push('2D submission requires >= 1 image in visual_sheets (>= 512x256px).');
    } else {
      visualSheets.forEach((p, idx) => checkImage(p, `visual_sheets[${idx}]`, { minW: 512, minH: 256 }));
    }
    if (macroCrops.length < 2) {
      errors.push(`2D submission requires >= 2 unique macro_crops (>= 256x256px, got ${macroCrops.length}).`);
    } else {
      macroCrops.forEach((p, idx) => checkImage(p, `macro_crops[${idx}]`, { minW: 256, minH: 256 }));
    }
  }

  if (Array.isArray(submission.paired_views)) {
    submission.paired_views.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        errors.push(`paired_views[${idx}] must be an object.`);
        return;
      }
      if (entry.unpaired_holdout === true) return;
      const viewName = String(entry.view || `view_${idx}`);
      for (const field of ['ref_mask_png', 'render_mask_png']) {
        const rawRel = String(entry[field] || '').trim();
        if (!rawRel) {
          errors.push(`paired_views[${idx}] (${viewName}) missing ${field}.`);
          continue;
        }
        const abs = resolveMaybeRelative(resolvedDir, rawRel);
        if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          errors.push(`paired_views[${idx}] (${viewName}) ${field} file missing: ${rawRel}`);
          continue;
        }
        try {
          decodePngRgba(fs.readFileSync(abs));
        } catch (err) {
          errors.push(`paired_views[${idx}] (${viewName}) ${field} invalid PNG (${rawRel}): ${err.message}`);
        }
      }
    });
  }

  if (Array.isArray(submission.color_swatches)) {
    const defaultSwatchRel = mode === '2d' ? submission.target_path : submission.visual_sheets?.[0];
    submission.color_swatches.forEach((sw, idx) => {
      if (!sw || typeof sw !== 'object') {
        errors.push(`color_swatches[${idx}] must be an object.`);
        return;
      }
      const swLabel = sw.label || sw.name || `swatch_${idx}`;
      const imgRel = String(sw.image || sw.image_path || defaultSwatchRel || '').trim();
      if (!imgRel) {
        errors.push(`color_swatches[${idx}] (${swLabel}) missing image/image_path.`);
        return;
      }
      const abs = resolveMaybeRelative(resolvedDir, imgRel);
      if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        errors.push(`color_swatches[${idx}] (${swLabel}) image file missing: ${imgRel}`);
        return;
      }
      try {
        decodePngRgba(fs.readFileSync(abs));
      } catch (err) {
        errors.push(`color_swatches[${idx}] (${swLabel}) image invalid PNG (${imgRel}): ${err.message}`);
      }
    });
  }

  return {
    ok: errors.length === 0,
    mode,
    gate: effectiveGate,
    submissionPath: absSub,
    targetPath,
    targetSha256: actualSha,
    submission,
    errors,
    warnings,
    checkedFiles
  };
}

function extractBinaryMask(png) {
  const { width, height, hasAlpha, data } = png;
  const total = width * height;
  const mask = new Uint8Array(total);
  let transparentCount = 0;
  if (hasAlpha) {
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 128) transparentCount++;
    }
  }
  if (hasAlpha && transparentCount > 0 && transparentCount < total) {
    for (let i = 0; i < total; i++) {
      mask[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    }
    return mask;
  }
  let borderSum = 0;
  let borderCount = 0;
  for (let x = 0; x < width; x++) {
    for (const y of [0, height - 1]) {
      const p = (y * width + x) * 4;
      borderSum += 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      borderCount++;
    }
  }
  const lightBg = (borderSum / Math.max(1, borderCount)) > 127;
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    mask[i] = lightBg ? (luma < 128 ? 1 : 0) : (luma >= 128 ? 1 : 0);
  }
  return mask;
}

function resampleMaskNN(mask, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH) return mask;
  const out = new Uint8Array(dstW * dstH);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * srcH / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * srcW / dstW));
      out[y * dstW + x] = mask[sy * srcW + sx];
    }
  }
  return out;
}

function extractBoundaryMask(mask, width, height) {
  const edge = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!mask[idx]) continue;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1 ||
        !mask[idx - 1] || !mask[idx + 1] || !mask[idx - width] || !mask[idx + width]) {
        edge[idx] = 1;
      }
    }
  }
  return edge;
}

// Two-pass L1 distance transform in O(width * height) for boundary precision/recall.
function manhattanDistanceField(edgeMask, width, height) {
  const inf = width + height + 1;
  const dist = new Int32Array(width * height);
  for (let i = 0; i < dist.length; i++) dist[i] = edgeMask[i] ? 0 : inf;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let d = dist[idx];
      if (x > 0 && dist[idx - 1] + 1 < d) d = dist[idx - 1] + 1;
      if (y > 0 && dist[idx - width] + 1 < d) d = dist[idx - width] + 1;
      dist[idx] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const idx = y * width + x;
      let d = dist[idx];
      if (x + 1 < width && dist[idx + 1] + 1 < d) d = dist[idx + 1] + 1;
      if (y + 1 < height && dist[idx + width] + 1 < d) d = dist[idx + width] + 1;
      dist[idx] = d;
    }
  }
  return dist;
}

function detectBakedCheckerboard(png) {
  const { width, height, data } = png;
  for (const tile of [4, 8, 16, 32]) {
    const cols = Math.floor(width / tile);
    const rows = Math.floor(height / tile);
    if (cols < 4 || rows < 4) continue;
    const gridClass = new Int8Array(cols * rows);
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        let sumL = 0;
        let minL = 255;
        let maxL = 0;
        let valid = true;
        for (let dy = 0; dy < tile && valid; dy++) {
          for (let dx = 0; dx < tile; dx++) {
            const p = ((gy * tile + dy) * width + (gx * tile + dx)) * 4;
            const r = data[p], g = data[p + 1], b = data[p + 2], a = data[p + 3];
            if (a < 240 || Math.abs(r - g) > 8 || Math.abs(g - b) > 8 || Math.abs(r - b) > 8) {
              valid = false;
              break;
            }
            const l = (r + g + b) / 3;
            sumL += l;
            if (l < minL) minL = l;
            if (l > maxL) maxL = l;
          }
        }
        if (!valid || (maxL - minL) > 8) continue;
        const meanL = sumL / (tile * tile);
        if (meanL >= 232) gridClass[gy * cols + gx] = 2;
        else if (meanL >= 165 && meanL <= 228) gridClass[gy * cols + gx] = 1;
      }
    }
    let alternatingPairs = 0;
    let totalNeutralPairs = 0;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const c = gridClass[gy * cols + gx];
        if (!c) continue;
        if (gx + 1 < cols && gridClass[gy * cols + gx + 1]) {
          totalNeutralPairs++;
          if (gridClass[gy * cols + gx + 1] !== c) alternatingPairs++;
        }
        if (gy + 1 < rows && gridClass[(gy + 1) * cols + gx]) {
          totalNeutralPairs++;
          if (gridClass[(gy + 1) * cols + gx] !== c) alternatingPairs++;
        }
      }
    }
    if (alternatingPairs >= 12 && (alternatingPairs / Math.max(1, totalNeutralPairs)) >= 0.75) {
      return { detected: true, tileSize: tile, alternatingPairs, totalNeutralPairs };
    }
  }
  return { detected: false, tileSize: 0, alternatingPairs: 0, totalNeutralPairs: 0 };
}

function inspect2dRasterHygiene(png) {
  const { width, height, data } = png;
  const total = width * height;
  let nonZeroAlpha = 0;
  let semiAlpha = 0;
  let borderSemiBright = 0;
  let borderPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const a = data[p + 3];
      if (a === 0) continue;
      nonZeroAlpha++;
      const isSemi = a > 0 && a < 255;
      if (isSemi) semiAlpha++;
      const touchesTrans =
        (x > 0 && data[p - 1] === 0) ||
        (x + 1 < width && data[p + 7] === 0) ||
        (y > 0 && data[p - width * 4 + 3] === 0) ||
        (y + 1 < height && data[p + width * 4 + 3] === 0);
      if (touchesTrans) {
        borderPixels++;
        const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
        if (isSemi && luma > 220) borderSemiBright++;
      }
    }
  }
  const checker = detectBakedCheckerboard(png);
  const semiRatio = semiAlpha / Math.max(1, nonZeroAlpha);
  const brightFringeRatio = borderSemiBright / Math.max(1, borderPixels);
  return {
    width,
    height,
    opaqueRatio: Number((nonZeroAlpha / Math.max(1, total)).toFixed(4)),
    semiRatio: Number(semiRatio.toFixed(4)),
    brightFringeRatio: Number(brightFringeRatio.toFixed(4)),
    checkerboard: checker
  };
}

function mat4Identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mat4Mul(a, b) {
  const out = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function nodeLocalMatrix(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) {
    const m = [...node.matrix];
    m[12] *= 1000;
    m[13] *= 1000;
    m[14] *= 1000;
    return m;
  }
  const t = node.translation || [0, 0, 0];
  const r = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0] * 1000, t[1] * 1000, t[2] * 1000, 1
  ];
}

function applyMat4Mm(m, pt) {
  return [
    m[0] * pt[0] + m[4] * pt[1] + m[8] * pt[2] + m[12],
    m[1] * pt[0] + m[5] * pt[1] + m[9] * pt[2] + m[13],
    m[2] * pt[0] + m[6] * pt[1] + m[10] * pt[2] + m[14]
  ];
}

// Compute normal matrix (inverse-transpose of upper 3x3) for world-space vertex normals.
function normalMat3(m) {
  const a00 = m[0], a01 = m[4], a02 = m[8];
  const a10 = m[1], a11 = m[5], a12 = m[9];
  const a20 = m[2], a21 = m[6], a22 = m[10];
  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const c10 = -(a01 * a22 - a02 * a21);
  const c11 = a00 * a22 - a02 * a20;
  const c12 = -(a00 * a21 - a01 * a20);
  const c20 = a01 * a12 - a02 * a11;
  const c21 = -(a00 * a12 - a02 * a10);
  const c22 = a00 * a11 - a01 * a10;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const inv = 1 / det;
  return [
    c00 * inv, c01 * inv, c02 * inv,
    c10 * inv, c11 * inv, c12 * inv,
    c20 * inv, c21 * inv, c22 * inv
  ];
}

function applyNormalMat3(nm, n) {
  const x = nm[0] * n[0] + nm[1] * n[1] + nm[2] * n[2];
  const y = nm[3] * n[0] + nm[4] * n[1] + nm[5] * n[2];
  const z = nm[6] * n[0] + nm[7] * n[1] + nm[8] * n[2];
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function isNonUniformScaleMat(m) {
  const s0 = Math.hypot(m[0], m[1], m[2]);
  const s1 = Math.hypot(m[4], m[5], m[6]);
  const s2 = Math.hypot(m[8], m[9], m[10]);
  const mn = Math.min(s0, s1, s2);
  const mx = Math.max(s0, s1, s2);
  const det =
    m[0] * (m[5] * m[10] - m[9] * m[6]) -
    m[4] * (m[1] * m[10] - m[9] * m[2]) +
    m[8] * (m[1] * m[6] - m[5] * m[2]);
  return det < 0 || mn < 1e-6 || (mx / mn) > 1.01;
}

function collectMeshInstances(doc) {
  const instances = [];
  if (Array.isArray(doc.scenes) && doc.scenes.length > 0) {
    const scene = doc.scenes[doc.scene ?? 0];
    if (!scene) throw new Error('GLB active scene index is invalid.');
    if (Array.isArray(doc.nodes)) {
      const visit = (idx, parentMat, seen) => {
        if (seen.has(idx)) return;
        const node = doc.nodes[idx];
        if (!node) return;
        const worldMat = mat4Mul(parentMat, nodeLocalMatrix(node));
        if (node.mesh !== undefined && doc.meshes?.[node.mesh]) {
          instances.push({ meshIndex: node.mesh, mesh: doc.meshes[node.mesh], worldMat });
        }
        if (Array.isArray(node.children)) {
          const next = new Set(seen);
          next.add(idx);
          for (const child of node.children) visit(child, worldMat, next);
        }
      };
      for (const rootIdx of scene.nodes || []) visit(rootIdx, mat4Identity(), new Set());
    }
    if (instances.length === 0) throw new Error('GLB active scene has 0 reachable mesh nodes.');
    return instances;
  }
  for (let mi = 0; mi < (doc.meshes || []).length; mi++) {
    instances.push({ meshIndex: mi, mesh: doc.meshes[mi], worldMat: mat4Identity() });
  }
  if (instances.length === 0) throw new Error('GLB contains 0 mesh instances.');
  return instances;
}

function readGlbVecAccessor(glb, accessorIdx, expectedType, scale = 1) {
  const { doc, bin } = glb;
  const spec = doc.accessors?.[accessorIdx];
  if (!spec) throw new Error(`Missing GLB accessor ${accessorIdx}`);
  const view = doc.bufferViews?.[spec.bufferView];
  if (!bin || !view || view.buffer !== 0 || doc.buffers?.[0]?.uri || spec.sparse) {
    throw new Error('GLB forensics requires embedded non-sparse accessors');
  }
  const comps = expectedType === 'VEC3' ? 3 : 2;
  if (spec.type !== expectedType) throw new Error(`Expected ${expectedType} accessor, got ${spec.type}`);
  const compSize = ({ 5126: 4, 5121: 1, 5123: 2 })[spec.componentType];
  if (!compSize) throw new Error(`Unsupported componentType ${spec.componentType}`);
  const width = comps * compSize;
  const stride = view.byteStride ?? width;
  const base = view.byteOffset ?? 0;
  const offset = spec.byteOffset ?? 0;
  const end = spec.count > 0 ? offset + (spec.count - 1) * stride + width : offset;
  if (base < 0 || offset < 0 || stride < width || end > view.byteLength || base + view.byteLength > bin.length) {
    throw new Error('GLB accessor bounds outside binary chunk');
  }
  const out = new Array(spec.count);
  for (let i = 0; i < spec.count; i++) {
    const start = base + offset + i * stride;
    const vec = new Array(comps);
    for (let c = 0; c < comps; c++) {
      const pos = start + c * compSize;
      let val;
      if (spec.componentType === 5126) val = bin.readFloatLE(pos);
      else if (spec.componentType === 5121) val = spec.normalized ? bin.readUInt8(pos) / 255 : bin.readUInt8(pos);
      else val = spec.normalized ? bin.readUInt16LE(pos) / 65535 : bin.readUInt16LE(pos);
      if (!Number.isFinite(val)) throw new Error(`Non-finite value in ${expectedType} accessor`);
      vec[c] = val * scale;
    }
    out[i] = vec;
  }
  return out;
}

function readGlbIndexAccessor(glb, accessorIdx) {
  const { doc, bin } = glb;
  const spec = doc.accessors?.[accessorIdx];
  if (!spec) throw new Error(`Missing GLB index accessor ${accessorIdx}`);
  const view = doc.bufferViews?.[spec.bufferView];
  const width = ({ 5121: 1, 5123: 2, 5125: 4 })[spec.componentType];
  if (!bin || !view || spec.type !== 'SCALAR' || !width) {
    throw new Error('Expected embedded unsigned SCALAR index accessor');
  }
  const stride = view.byteStride ?? width;
  const base = view.byteOffset ?? 0;
  const offset = spec.byteOffset ?? 0;
  const out = new Array(spec.count);
  for (let i = 0; i < spec.count; i++) {
    out[i] = bin.readUIntLE(base + offset + i * stride, width);
  }
  return out;
}

function vecAngleDeg(a, b) {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  return Math.acos(dot) * (180 / Math.PI);
}

// Rasterize UV triangles onto a 256x256 grid to measure non-adjacent or folded UV overlap.
function scanUvEngineering(tris, hasAllUvs, allowMirroredUv) {
  const GRID = 256;
  const gridTri = new Int32Array(GRID * GRID).fill(-1);
  const overlapMask = new Uint8Array(GRID * GRID);
  let uvTriCount = 0;
  let collapsedUvTris = 0;
  const logDensities = [];

  for (let ti = 0; ti < tris.length; ti++) {
    const tri = tris[ti];
    if (!tri.uv0 || !tri.uv1 || !tri.uv2) continue;
    uvTriCount++;
    const [u0, v0] = tri.uv0;
    const [u1, v1] = tri.uv1;
    const [u2, v2] = tri.uv2;
    const signed2 = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    const uvArea = 0.5 * Math.abs(signed2);
    tri.uvSign = signed2 >= 0 ? 1 : -1;
    if (uvArea < 1e-9) {
      collapsedUvTris++;
      continue;
    }
    logDensities.push(Math.log(Math.sqrt(uvArea / Math.max(tri.area, 1e-9))));

    const minX = Math.max(0, Math.floor(Math.min(u0, u1, u2) * GRID));
    const maxX = Math.min(GRID - 1, Math.floor(Math.max(u0, u1, u2) * GRID));
    const minY = Math.max(0, Math.floor(Math.min(v0, v1, v2) * GRID));
    const maxY = Math.min(GRID - 1, Math.floor(Math.max(v0, v1, v2) * GRID));
    const invDet = 1 / signed2;

    for (let py = minY; py <= maxY; py++) {
      const cy = (py + 0.5) / GRID;
      for (let px = minX; px <= maxX; px++) {
        const cx = (px + 0.5) / GRID;
        const b1 = ((cx - u0) * (v2 - v0) - (u2 - u0) * (cy - v0)) * invDet;
        const b2 = ((u1 - u0) * (cy - v0) - (cx - u0) * (v1 - v0)) * invDet;
        const b0 = 1 - b1 - b2;
        if (b0 <= 1e-5 || b1 <= 1e-5 || b2 <= 1e-5) continue;
        const cell = py * GRID + px;
        const prevIdx = gridTri[cell];
        if (prevIdx === -1) {
          gridTri[cell] = ti;
        } else {
          const prev = tris[prevIdx];
          const sharesWelded =
            prev.w0 === tri.w0 || prev.w0 === tri.w1 || prev.w0 === tri.w2 ||
            prev.w1 === tri.w0 || prev.w1 === tri.w1 || prev.w1 === tri.w2 ||
            prev.w2 === tri.w0 || prev.w2 === tri.w1 || prev.w2 === tri.w2;
          if (!sharesWelded || prev.uvSign !== tri.uvSign) {
            overlapMask[cell] = 1;
          }
        }
      }
    }
  }

  let coveredPixels = 0;
  let overlappedPixels = 0;
  for (let i = 0; i < gridTri.length; i++) {
    if (gridTri[i] !== -1) coveredPixels++;
    if (overlapMask[i]) overlappedPixels++;
  }
  const overlapPct = coveredPixels > 0 ? (overlappedPixels / coveredPixels) * 100 : 0;
  const collapsedRatio = uvTriCount > 0 ? collapsedUvTris / uvTriCount : 0;

  let tdStd = 0;
  if (logDensities.length > 1) {
    const mean = logDensities.reduce((a, b) => a + b, 0) / logDensities.length;
    const variance = logDensities.reduce((s, v) => s + (v - mean) * (v - mean), 0) / logDensities.length;
    tdStd = Math.sqrt(variance);
  }

  return {
    hasAllUvs,
    uvTriCount,
    collapsedUvTris,
    collapsedRatio: Number(collapsedRatio.toFixed(5)),
    coveredPixels,
    overlappedPixels,
    overlapPct: Number(overlapPct.toFixed(3)),
    texelDensityLogStd: Number(tdStd.toFixed(4)),
    allowMirroredUv: Boolean(allowMirroredUv)
  };
}

function analyzeGlbForensics(bytes, { surfaceClass, allowOpenBoundary, checkUv, allowMirroredUv }) {
  const glb = readGlb(bytes);
  const instances = collectMeshInstances(glb.doc);
  const weldMap = new Map();
  const weldPts = [];
  const getWeldId = pt => {
    const key = `${Math.round(pt[0] * 10000)},${Math.round(pt[1] * 10000)},${Math.round(pt[2] * 10000)}`;
    let id = weldMap.get(key);
    if (id === undefined) {
      id = weldPts.length;
      weldMap.set(key, id);
      weldPts.push(pt);
    }
    return id;
  };

  const tris = [];
  const edges = new Map();
  const globalNormals = [];
  let totalTris = 0;
  let degenerateTris = 0;
  let sliverTris = 0;
  let nonUniformScaleNodes = 0;
  let hasAnyNormals = false;
  let hasAllUvs = true;

  for (const { mesh, worldMat } of instances) {
    if (isNonUniformScaleMat(worldMat)) nonUniformScaleNodes++;
    const nm = normalMat3(worldMat);
    for (const prim of mesh.primitives || []) {
      if ((prim.mode ?? 4) !== 4) continue;
      if (prim.attributes?.POSITION === undefined) throw new Error('Triangle primitive missing POSITION attribute');
      const rawPos = readGlbVecAccessor(glb, prim.attributes.POSITION, 'VEC3', 1000);
      const pts = rawPos.map(pt => applyMat4Mm(worldMat, pt));
      const baseNormalIdx = globalNormals.length;
      let primHasNormals = false;
      if (prim.attributes.NORMAL !== undefined) {
        primHasNormals = true;
        hasAnyNormals = true;
        const rawNrm = readGlbVecAccessor(glb, prim.attributes.NORMAL, 'VEC3', 1);
        for (const n of rawNrm) globalNormals.push(applyNormalMat3(nm, n));
      }
      let uvs = null;
      if (prim.attributes.TEXCOORD_0 !== undefined) {
        uvs = readGlbVecAccessor(glb, prim.attributes.TEXCOORD_0, 'VEC2', 1);
      } else {
        hasAllUvs = false;
      }
      const indices = prim.indices !== undefined
        ? readGlbIndexAccessor(glb, prim.indices)
        : Array.from({ length: pts.length }, (_, i) => i);
      if (indices.length % 3 !== 0) throw new Error('Incomplete triangle index buffer');

      for (let i = 0; i < indices.length; i += 3) {
        const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
        const p0 = pts[i0], p1 = pts[i1], p2 = pts[i2];
        if (!p0 || !p1 || !p2) throw new Error('Triangle index out of range');
        totalTris++;
        const w0 = getWeldId(p0), w1 = getWeldId(p1), w2 = getWeldId(p2);
        const ab = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const ac = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const bc = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
        const cx = ab[1] * ac[2] - ab[2] * ac[1];
        const cy = ab[2] * ac[0] - ab[0] * ac[2];
        const cz = ab[0] * ac[1] - ab[1] * ac[0];
        const crossLen = Math.hypot(cx, cy, cz);
        if (w0 === w1 || w1 === w2 || w2 === w0 || crossLen <= 1e-9) {
          degenerateTris++;
          continue;
        }
        const maxE = Math.max(Math.hypot(...ab), Math.hypot(...bc), Math.hypot(...ac));
        const alt = crossLen / maxE;
        if (maxE / (alt || 1e-12) > 25) sliverTris++;
        const fn = [cx / crossLen, cy / crossLen, cz / crossLen];
        const centroid = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3];
        const n0 = primHasNormals ? baseNormalIdx + i0 : -1;
        const n1 = primHasNormals ? baseNormalIdx + i1 : -1;
        const n2 = primHasNormals ? baseNormalIdx + i2 : -1;
        const tIdx = tris.length;
        tris.push({
          w0, w1, w2, n0, n1, n2, fn, centroid, area: crossLen * 0.5,
          uv0: uvs ? uvs[i0] : null,
          uv1: uvs ? uvs[i1] : null,
          uv2: uvs ? uvs[i2] : null,
          uvSign: 1
        });
        for (const [u, v, nu, nv] of [[w0, w1, n0, n1], [w1, w2, n1, n2], [w2, w0, n2, n0]]) {
          const key = u < v ? `${u}:${v}` : `${v}:${u}`;
          let arr = edges.get(key);
          if (!arr) { arr = []; edges.set(key, arr); }
          arr.push({ tIdx, dir: u < v ? 1 : -1, u, v, nu, nv });
        }
      }
    }
  }

  let boundaryEdges = 0;
  let overSharedEdges = 0;
  let windingFlips = 0;
  let foldsGt125 = 0;
  let foldsGt172 = 0;
  let creasedMaskedEdges = 0;
  const creaseThresh = surfaceClass === 'organic_subd' ? 45 : 95;
  const foldCandidates = [];
  const triQualifyingEdges = tris.map(() => []);

  for (const arr of edges.values()) {
    if (arr.length === 1) { boundaryEdges++; continue; }
    if (arr.length > 2) { overSharedEdges++; continue; }
    const [a, b] = arr;
    if (a.dir === b.dir) windingFlips++;
    const ta = tris[a.tIdx];
    const tb = tris[b.tIdx];
    const ang = vecAngleDeg(ta.fn, tb.fn);
    const pu = weldPts[a.u];
    const pv = weldPts[a.v];
    const ev = [pv[0] - pu[0], pv[1] - pu[1], pv[2] - pu[2]];
    const nx = ta.fn[1] * tb.fn[2] - ta.fn[2] * tb.fn[1];
    const ny = ta.fn[2] * tb.fn[0] - ta.fn[0] * tb.fn[2];
    const nz = ta.fn[0] * tb.fn[1] - ta.fn[1] * tb.fn[0];
    const sign = (nx * ev[0] + ny * ev[1] + nz * ev[2]) >= 0 ? 1 : -1;

    if (ang > 125) {
      foldsGt125++;
      foldCandidates.push({
        angleDeg: Number(ang.toFixed(2)),
        pointMm: [
          Number(((pu[0] + pv[0]) / 2).toFixed(2)),
          Number(((pu[1] + pv[1]) / 2).toFixed(2)),
          Number(((pu[2] + pv[2]) / 2).toFixed(2))
        ]
      });
    }
    if (ang > 172) foldsGt172++;
    if (ang >= 8 && ang <= 75) {
      const eLen = Math.hypot(ev[0], ev[1], ev[2]) || 1;
      const entry = { sign, ex: ev[0] / eLen, ey: ev[1] / eLen, ez: ev[2] / eLen, ang };
      triQualifyingEdges[a.tIdx].push(entry);
      triQualifyingEdges[b.tIdx].push(entry);
    }

    if (hasAnyNormals && ang > creaseThresh && a.nu >= 0 && a.nv >= 0 && b.nu >= 0 && b.nv >= 0) {
      const bNu = b.u === a.u ? b.nu : b.nv;
      const bNv = b.v === a.v ? b.nv : b.nu;
      const agreeU = vecAngleDeg(globalNormals[a.nu], globalNormals[bNu]);
      const agreeV = vecAngleDeg(globalNormals[a.nv], globalNormals[bNv]);
      if (Math.max(agreeU, agreeV) < 12) creasedMaskedEdges++;
    }
  }

  // Flag sawtooth oscillation only across roughly parallel opposite-sign edges to avoid smooth-saddle false positives.
  let oscillatingTris = 0;
  const oscCandidates = [];
  for (let i = 0; i < triQualifyingEdges.length; i++) {
    const qEdges = triQualifyingEdges[i];
    if (qEdges.length < 2) continue;
    let maxParallelSpread = 0;
    for (let p = 0; p < qEdges.length; p++) {
      if (qEdges[p].sign <= 0) continue;
      for (let n = 0; n < qEdges.length; n++) {
        if (qEdges[n].sign >= 0) continue;
        const dot = Math.abs(
          qEdges[p].ex * qEdges[n].ex +
          qEdges[p].ey * qEdges[n].ey +
          qEdges[p].ez * qEdges[n].ez
        );
        if (dot > 0.65) {
          const spread = Math.max(qEdges[p].ang, qEdges[n].ang);
          if (spread > maxParallelSpread) maxParallelSpread = spread;
        }
      }
    }
    if (maxParallelSpread > 0) {
      oscillatingTris++;
      oscCandidates.push({
        spreadDeg: Number(maxParallelSpread.toFixed(2)),
        pointMm: tris[i].centroid.map(v => Number(v.toFixed(2)))
      });
    }
  }

  let normalDeviatedCorners = 0;
  let normalCornersChecked = 0;
  if (hasAnyNormals) {
    for (const t of tris) {
      for (const ni of [t.n0, t.n1, t.n2]) {
        if (ni < 0) continue;
        normalCornersChecked++;
        if (vecAngleDeg(globalNormals[ni], t.fn) > 28) normalDeviatedCorners++;
      }
    }
  }
  const normalDeviatedRatio = normalCornersChecked > 0 ? normalDeviatedCorners / normalCornersChecked : 0;
  const nonManifoldEdges = allowOpenBoundary ? overSharedEdges : (boundaryEdges + overSharedEdges);
  const oscillationRatio = totalTris > 0 ? oscillatingTris / totalTris : 0;
  const uv = checkUv ? scanUvEngineering(tris, hasAllUvs, allowMirroredUv) : null;

  foldCandidates.sort((a, b) => b.angleDeg - a.angleDeg);
  oscCandidates.sort((a, b) => b.spreadDeg - a.spreadDeg);

  return {
    totalTris,
    validTris: tris.length,
    weldedVertices: weldPts.length,
    degenerateTris,
    sliverTris,
    sliverRatio: Number((sliverTris / Math.max(1, totalTris)).toFixed(5)),
    boundaryEdges,
    overSharedEdges,
    nonManifoldEdges,
    windingFlips,
    nonUniformScaleNodes,
    foldsGt125,
    foldsGt172,
    foldHotspots: foldCandidates.slice(0, 10),
    oscillatingTris,
    oscillationRatio: Number(oscillationRatio.toFixed(5)),
    sawtoothHotspots: oscCandidates.slice(0, 10),
    normalForensics: {
      hasNormals: hasAnyNormals,
      creaseThresholdDeg: creaseThresh,
      creasedMaskedEdges,
      normalDeviatedCorners,
      normalCornersChecked,
      normalDeviatedRatio: Number(normalDeviatedRatio.toFixed(5))
    },
    uv
  };
}

function writePrimaryQcImage(assetDir, submission, outStem) {
  const qcDir = path.join(assetDir, 'qc_evidence');
  fs.mkdirSync(qcDir, { recursive: true });
  const dstPath = path.join(qcDir, `${outStem}.png`);
  const primaryRel = Array.isArray(submission?.visual_sheets) ? submission.visual_sheets[0] : '';
  if (primaryRel) {
    const srcPath = resolveMaybeRelative(assetDir, primaryRel);
    if (fs.existsSync(srcPath) && /\.png$/i.test(srcPath)) {
      fs.copyFileSync(srcPath, dstPath);
      return dstPath;
    }
  }
  const tile = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    tile[i * 4] = 96; tile[i * 4 + 1] = 112; tile[i * 4 + 2] = 128; tile[i * 4 + 3] = 255;
  }
  fs.writeFileSync(dstPath, encodePngRgba(64, 64, tile));
  return dstPath;
}

// Execute objective Track A (Visual/Pixel) and Track B (3D Geometry/Normal/UV) measurement.
export function measureArtTarget(assetDir, submissionPath, opts = {}) {
  const resolvedDir = path.resolve(assetDir);
  const lint = lintArtSubmission(resolvedDir, submissionPath, opts);
  const submission = lint.submission || {};
  const mode = lint.mode === '2d' ? '2d' : '3d';
  const gate = lint.gate || 'G1';
  const workflow = String(submission.workflow || '').toLowerCase();

  let scoreA = 100.0;
  const vetoesA = [];
  const pairedViews = [];
  const notAssessedViews = [];
  const xorDiffPaths = [];
  const colorSwatches = [];
  const apertureChecks = [];
  let raster2d = null;

  if (Array.isArray(submission.paired_views) && submission.paired_views.length > 0) {
    const viewScores = [];
    for (let idx = 0; idx < submission.paired_views.length; idx++) {
      const entry = submission.paired_views[idx];
      const viewName = String(entry.view || `view_${idx}`);
      if (entry.unpaired_holdout === true) {
        const rec = { view: viewName, status: 'NOT_ASSESSED', iou: null, boundaryF1: null, reason: 'unpaired_holdout' };
        pairedViews.push(rec);
        notAssessedViews.push(viewName);
        continue;
      }
      const refPath = resolveMaybeRelative(resolvedDir, entry.ref_mask_png);
      const renPath = resolveMaybeRelative(resolvedDir, entry.render_mask_png);
      if (!refPath || !renPath || !fs.existsSync(refPath) || !fs.existsSync(renPath)) {
        pairedViews.push({ view: viewName, status: 'NOT_ASSESSED', iou: null, reason: 'missing_mask_png' });
        notAssessedViews.push(viewName);
        continue;
      }
      let refPng;
      let renPng;
      try {
        refPng = decodePngRgba(fs.readFileSync(refPath));
        renPng = decodePngRgba(fs.readFileSync(renPath));
      } catch {
        pairedViews.push({ view: viewName, status: 'NOT_ASSESSED', iou: null, reason: 'invalid_mask_png' });
        notAssessedViews.push(viewName);
        continue;
      }
      const ratioRef = refPng.width / refPng.height;
      const ratioRen = renPng.width / renPng.height;
      const aspectDelta = Math.abs(ratioRef - ratioRen) / Math.max(ratioRef, ratioRen);
      if (aspectDelta > 0.02) {
        vetoesA.push(`HARD_VETO: ASPECT_RATIO_WARP_DETECTED (${viewName} delta=${aspectDelta.toFixed(4)})`);
        scoreA -= 30;
      }

      let sourceCropAspectDelta = null;
      const hasSourceRef = entry.source_ref_png !== undefined && entry.source_ref_png !== null && String(entry.source_ref_png).trim() !== '';
      const hasSourceCrop = entry.source_crop_box !== undefined && entry.source_crop_box !== null;
      if (hasSourceRef || hasSourceCrop) {
        if (!hasSourceRef || !hasSourceCrop) {
          vetoesA.push(`HARD_VETO: SOURCE_CROP_MALFORMED (${viewName}: source_ref_png and source_crop_box must both be provided)`);
          scoreA -= 35;
        } else if (!Array.isArray(entry.source_crop_box) || entry.source_crop_box.length !== 4) {
          vetoesA.push(`HARD_VETO: SOURCE_CROP_MALFORMED (${viewName}: source_crop_box must be [x0,y0,x1,y1])`);
          scoreA -= 35;
        } else {
          const [x0, y0, x1, y1] = entry.source_crop_box.map(Number);
          const srcRefPath = resolveMaybeRelative(resolvedDir, entry.source_ref_png);
          let srcDims = null;
          if (srcRefPath && fs.existsSync(srcRefPath) && fs.statSync(srcRefPath).isFile()) {
            try {
              const srcBytes = fs.readFileSync(srcRefPath);
              if (/\.png$/i.test(srcRefPath)) {
                const sp = decodePngRgba(srcBytes);
                srcDims = { width: sp.width, height: sp.height };
              } else {
                const di = decodeImageDimensions(srcBytes, srcRefPath);
                srcDims = { width: di.width, height: di.height };
              }
            } catch (err) {
              vetoesA.push(`HARD_VETO: SOURCE_REF_DECODE_FAILED (${viewName}: ${err.message})`);
              scoreA -= 35;
            }
          } else {
            vetoesA.push(`HARD_VETO: SOURCE_REF_MISSING (${viewName}: ${entry.source_ref_png})`);
            scoreA -= 35;
          }
          if (srcDims) {
            const boxValid = [x0, y0, x1, y1].every(Number.isFinite) &&
              x0 >= 0 && y0 >= 0 && x1 > x0 && y1 > y0 &&
              x1 <= srcDims.width && y1 <= srcDims.height;
            if (!boxValid) {
              vetoesA.push(`HARD_VETO: SOURCE_CROP_OUT_OF_BOUNDS (${viewName}: box=[${x0},${y0},${x1},${y1}] outside ${srcDims.width}x${srcDims.height})`);
              scoreA -= 35;
            } else {
              const cropRatio = (x1 - x0) / (y1 - y0);
              sourceCropAspectDelta = Math.abs(cropRatio - ratioRef) / Math.max(cropRatio, ratioRef);
              if (sourceCropAspectDelta > 0.02) {
                vetoesA.push(`HARD_VETO: SOURCE_CROP_ASPECT_DRIFT (${viewName} delta=${sourceCropAspectDelta.toFixed(4)})`);
                scoreA -= 35;
              }
            }
          }
        }
      }

      const W = refPng.width;
      const H = refPng.height;
      const refMask = extractBinaryMask(refPng);
      const renMask = resampleMaskNN(extractBinaryMask(renPng), renPng.width, renPng.height, W, H);
      let evalRefMask = refMask;
      let evalRenMask = renMask;
      let occludedInAssembly = false;
      let unoccludedExtentRatio = null;

      const isOccluded = entry.occluded_in_assembly !== undefined
        ? entry.occluded_in_assembly === true
        : submission.occluded_in_assembly === true;
      if (isOccluded) {
        occludedInAssembly = true;
        const occRaw = String(entry.occluder_mask_png || '').trim();
        const occPath = occRaw ? resolveMaybeRelative(resolvedDir, occRaw) : '';
        if (!occPath || !fs.existsSync(occPath) || !fs.statSync(occPath).isFile()) {
          vetoesA.push(`HARD_VETO: OCCLUDER_MASK_INVALID (${viewName}: missing ${occRaw || 'occluder_mask_png'})`);
          scoreA -= 40;
        } else {
          try {
            const occPng = decodePngRgba(fs.readFileSync(occPath));
            const ratioOcc = occPng.width / occPng.height;
            const occAspectDelta = Math.abs(ratioOcc - ratioRef) / Math.max(ratioOcc, ratioRef);
            if (occAspectDelta > 0.02) {
              vetoesA.push(`HARD_VETO: OCCLUDER_MASK_INVALID (${viewName}: aspect delta=${occAspectDelta.toFixed(4)} > 0.02)`);
              scoreA -= 40;
            } else {
              const occMask = resampleMaskNN(extractBinaryMask(occPng), occPng.width, occPng.height, W, H);
              const visRenMask = new Uint8Array(W * H);
              let unoccludedPixels = 0;
              let visiblePixels = 0;
              for (let i = 0; i < W * H; i++) {
                if (renMask[i]) {
                  unoccludedPixels++;
                  if (!occMask[i]) {
                    visRenMask[i] = 1;
                    visiblePixels++;
                  }
                }
              }
              unoccludedExtentRatio = visiblePixels > 0 ? (unoccludedPixels / visiblePixels) : 0;
              const rawMinRatio = Number(entry.min_unoccluded_extent_ratio);
              const minExtentRatio = Math.max(1.15, Number.isFinite(rawMinRatio) ? rawMinRatio : 1.15);
              if (unoccludedExtentRatio < minExtentRatio) {
                vetoesA.push(`HARD_VETO: COOKIE_CUTOUT_PART_DETECTED (${viewName} ratio=${unoccludedExtentRatio.toFixed(3)})`);
                scoreA -= 40;
              }
              evalRenMask = visRenMask;
              if (entry.mask_both === true) {
                const visRefMask = new Uint8Array(W * H);
                for (let i = 0; i < W * H; i++) {
                  if (refMask[i] && !occMask[i]) visRefMask[i] = 1;
                }
                evalRefMask = visRefMask;
              }
            }
          } catch (err) {
            vetoesA.push(`HARD_VETO: OCCLUDER_MASK_INVALID (${viewName}: ${err.message})`);
            scoreA -= 40;
          }
        }
      }

      let inter = 0;
      let union = 0;
      for (let i = 0; i < W * H; i++) {
        if (evalRefMask[i] && evalRenMask[i]) inter++;
        if (evalRefMask[i] || evalRenMask[i]) union++;
      }
      const iou = union > 0 ? inter / union : 0;

      const refEdge = extractBoundaryMask(evalRefMask, W, H);
      const renEdge = extractBoundaryMask(evalRenMask, W, H);
      const refDist = manhattanDistanceField(refEdge, W, H);
      const renDist = manhattanDistanceField(renEdge, W, H);
      const tolPx = Math.max(1, Math.round(Math.min(W, H) * 0.008));

      let renEdgeCount = 0;
      let renEdgeHit = 0;
      let refEdgeCount = 0;
      let refEdgeHit = 0;
      for (let i = 0; i < W * H; i++) {
        if (renEdge[i]) {
          renEdgeCount++;
          if (refDist[i] <= tolPx) renEdgeHit++;
        }
        if (refEdge[i]) {
          refEdgeCount++;
          if (renDist[i] <= tolPx) refEdgeHit++;
        }
      }
      const precision = renEdgeCount > 0 ? renEdgeHit / renEdgeCount : 0;
      const recall = refEdgeCount > 0 ? refEdgeHit / refEdgeCount : 0;
      const boundaryF1 = (precision + recall) > 0 ? (2 * precision * recall) / (precision + recall) : 0;
      const viewScore = (iou * 0.7 + boundaryF1 * 0.3) * 100;
      viewScores.push(viewScore);

      let xorDiffPath = null;
      if (opts.outStem || opts.writeXorDiff) {
        const stem = opts.outStem || submission.piece || 'target';
        const suffix = idx === 0 ? `${stem}_xor_diff.png` : `${stem}_${viewName}_xor_diff.png`;
        const proofDir = path.join(resolvedDir, 'proof');
        fs.mkdirSync(proofDir, { recursive: true });
        xorDiffPath = path.join(proofDir, suffix);
        const diffRgba = new Uint8Array(W * H * 4);
        for (let i = 0; i < W * H; i++) {
          const p = i * 4;
          if (evalRefMask[i] && evalRenMask[i]) {
            diffRgba[p] = 180; diffRgba[p + 1] = 180; diffRgba[p + 2] = 180; diffRgba[p + 3] = 255;
          } else if (evalRefMask[i] && !evalRenMask[i]) {
            diffRgba[p] = 255; diffRgba[p + 1] = 40; diffRgba[p + 2] = 40; diffRgba[p + 3] = 255;
          } else if (!evalRefMask[i] && evalRenMask[i]) {
            diffRgba[p] = 0; diffRgba[p + 1] = 220; diffRgba[p + 2] = 255; diffRgba[p + 3] = 255;
          } else {
            diffRgba[p] = 20; diffRgba[p + 1] = 20; diffRgba[p + 2] = 20; diffRgba[p + 3] = 255;
          }
        }
        fs.writeFileSync(xorDiffPath, encodePngRgba(W, H, diffRgba));
        xorDiffPaths.push(xorDiffPath);
      }

      pairedViews.push({
        view: viewName,
        status: 'ASSESSED',
        aspectDelta: Number(aspectDelta.toFixed(5)),
        ...(sourceCropAspectDelta !== null ? { sourceCropAspectDelta: Number(sourceCropAspectDelta.toFixed(5)) } : {}),
        ...(occludedInAssembly ? { occludedInAssembly: true, unoccludedExtentRatio: unoccludedExtentRatio !== null ? Number(unoccludedExtentRatio.toFixed(4)) : null } : {}),
        iou: Number(iou.toFixed(4)),
        boundaryPrecision: Number(precision.toFixed(4)),
        boundaryRecall: Number(recall.toFixed(4)),
        boundaryF1: Number(boundaryF1.toFixed(4)),
        viewScorePct: Number(viewScore.toFixed(2)),
        ...(xorDiffPath ? { xorDiffPath } : {})
      });
    }
    if (viewScores.length > 0) {
      const meanView = viewScores.reduce((a, b) => a + b, 0) / viewScores.length;
      const minView = Math.min(...viewScores);
      const effectiveViewScore = 0.5 * meanView + 0.5 * minView;
      scoreA -= Math.max(0, 100 - effectiveViewScore);
    }
  }

  if (Array.isArray(submission.color_swatches)) {
    const pngCache = new Map();
    const loadPng = rel => {
      const abs = resolveMaybeRelative(resolvedDir, rel);
      if (!pngCache.has(abs)) pngCache.set(abs, decodePngRgba(fs.readFileSync(abs)));
      return pngCache.get(abs);
    };
    for (const sw of submission.color_swatches) {
      if (!sw || typeof sw !== 'object') continue;
      const imgRel = sw.image || sw.image_path || (mode === '2d' ? submission.target_path : submission.visual_sheets?.[0]);
      if (!imgRel) continue;
      const swLabel = sw.label || sw.name || 'swatch';
      let png;
      try {
        png = loadPng(imgRel);
      } catch {
        continue;
      }
      const { x0, y0, x1, y1 } = parseRoi(sw.roi, png.width, png.height);
      let rSum = 0, gSum = 0, bSum = 0, count = 0;
      let rAll = 0, gAll = 0, bAll = 0, allCount = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = (y * png.width + x) * 4;
          rAll += png.data[p]; gAll += png.data[p + 1]; bAll += png.data[p + 2]; allCount++;
          if (png.data[p + 3] > 0) {
            rSum += png.data[p]; gSum += png.data[p + 1]; bSum += png.data[p + 2]; count++;
          }
        }
      }
      const denom = count > 0 ? count : Math.max(1, allCount);
      const meanRgb = count > 0
        ? [rSum / denom, gSum / denom, bSum / denom]
        : [rAll / denom, gAll / denom, bAll / denom];
      const targetRgb = parseHexRgb(sw.target_hex);
      const deltaE = ciede2000(rgbToLab(...meanRgb), rgbToLab(...targetRgb));
      const maxDeltaE = Number.isFinite(Number(sw.max_delta_e)) ? Number(sw.max_delta_e) : 4.0;
      if (deltaE > 10.0) {
        vetoesA.push(`HARD_VETO: COLOR_DELTA_E_BREACH (${swLabel} DeltaE_00=${deltaE.toFixed(2)} > 10.0)`);
        scoreA -= Math.min(40, (deltaE - maxDeltaE) * 3.0);
      } else if (deltaE > maxDeltaE) {
        scoreA -= (deltaE - maxDeltaE) * 2.5;
      }
      colorSwatches.push({
        name: swLabel,
        targetHex: sw.target_hex,
        meanRgb: meanRgb.map(v => Math.round(v)),
        deltaE00: Number(deltaE.toFixed(3)),
        maxDeltaE
      });
    }
  }

  if (mode === '2d' && lint.targetPath && /\.png$/i.test(lint.targetPath) && fs.existsSync(lint.targetPath)) {
    const png = decodePngRgba(fs.readFileSync(lint.targetPath));
    raster2d = inspect2dRasterHygiene(png);
    if (raster2d.checkerboard.detected) {
      vetoesA.push(`HARD_VETO: BAKED_CHECKERBOARD_DETECTED (tile=${raster2d.checkerboard.tileSize}px)`);
      scoreA -= 40;
    }
    if (raster2d.semiRatio > 0.18) {
      scoreA -= Math.min(25, (raster2d.semiRatio - 0.18) * 100);
    }
    if (raster2d.brightFringeRatio > 0.25) {
      scoreA -= Math.min(20, (raster2d.brightFringeRatio - 0.25) * 60);
    }
  }

  if (mode === '3d' && submission.flat_id_alpha && Array.isArray(submission.aperture_rois) && submission.aperture_rois.length > 0) {
    const flatAbs = resolveMaybeRelative(resolvedDir, submission.flat_id_alpha);
    if (fs.existsSync(flatAbs)) {
      const flatPng = decodePngRgba(fs.readFileSync(flatAbs));
      for (const ap of submission.aperture_rois) {
        const apKind = ap.expected ?? ap.kind;
        const apId = ap.id || ap.name || 'aperture';
        const { x0, y0, x1, y1 } = parseRoi(ap.roi, flatPng.width, flatPng.height);
        const totalPx = Math.max(1, (x1 - x0) * (y1 - y0));
        if (apKind === 'open_alpha') {
          let openCount = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              if (flatPng.data[(y * flatPng.width + x) * 4 + 3] === 0) openCount++;
            }
          }
          const openRatio = openCount / totalPx;
          const minOpen = Number.isFinite(Number(ap.min_open_ratio)) ? Number(ap.min_open_ratio) : 0.5;
          if (openRatio < minOpen) {
            vetoesA.push(`HARD_VETO: APERTURE_PLUGGED_DETECTED (${apId} open=${openRatio.toFixed(3)} < ${minOpen})`);
            scoreA -= 30;
          }
          apertureChecks.push({ name: apId, kind: 'open_alpha', openRatio: Number(openRatio.toFixed(4)), minOpenRatio: minOpen });
        } else if (apKind === 'occluded_inner_wall') {
          const targetRgb = Array.isArray(ap.inner_wall_rgb) && ap.inner_wall_rgb.length === 3 ? ap.inner_wall_rgb.map(Number) : null;
          const tol = Number.isFinite(Number(ap.tolerance)) ? Number(ap.tolerance) : 35;
          const minMatch = Number.isFinite(Number(ap.min_match_ratio)) ? Number(ap.min_match_ratio) : 0.5;
          let matched = 0;
          if (targetRgb) {
            for (let y = y0; y < y1; y++) {
              for (let x = x0; x < x1; x++) {
                const p = (y * flatPng.width + x) * 4;
                if (flatPng.data[p + 3] === 0) continue;
                const dist = Math.hypot(
                  flatPng.data[p] - targetRgb[0],
                  flatPng.data[p + 1] - targetRgb[1],
                  flatPng.data[p + 2] - targetRgb[2]
                );
                if (dist <= tol) matched++;
              }
            }
          }
          const matchRatio = matched / totalPx;
          if (!targetRgb || matchRatio < minMatch) {
            vetoesA.push(`HARD_VETO: UNVERIFIED_OCCLUSION_CLAIM (${apId} match=${matchRatio.toFixed(3)} < ${minMatch})`);
            scoreA -= 25;
          }
          apertureChecks.push({ name: apId, kind: 'occluded_inner_wall', matchRatio: Number(matchRatio.toFixed(4)), minMatchRatio: minMatch });
        }
      }
    }
  }

  let scoreB = 100.0;
  const vetoesB = [];
  let surfaceClass = 'hard_surface';
  let glbForensics = null;
  let topologyDumpReport = null;

  if (mode === '2d') {
    surfaceClass = '2d_raster';
    if (raster2d?.checkerboard?.detected) {
      vetoesB.push(`HARD_VETO: BAKED_CHECKERBOARD_DETECTED (tile=${raster2d.checkerboard.tileSize}px)`);
      scoreB -= 40;
    }
    if (raster2d && raster2d.opaqueRatio < 0.01) {
      vetoesB.push('HARD_VETO: EMPTY_2D_RASTER');
      scoreB -= 40;
    }
    if (raster2d && raster2d.semiRatio > 0.18) {
      scoreB -= Math.min(20, (raster2d.semiRatio - 0.18) * 80);
    }
    if (!lint.ok && lint.errors.some(e => /2D target/.test(e))) {
      scoreB -= 30;
    }
  } else {
    const forceOrganic = workflow === 'character-fit' || workflow === 'hair-npr' || ORGANIC_DIR_RE.test(resolvedDir);
    const hasOverride = Boolean(String(submission.surface_class_override_reason || '').trim());
    surfaceClass = (forceOrganic && !hasOverride)
      ? 'organic_subd'
      : String(submission.surface_class || (forceOrganic ? 'organic_subd' : 'hard_surface'));

    const submissionRequestsOpenBoundary = submission.allow_open_boundary === true ||
      String(submission.hair_method || '').toLowerCase() === 'hair_cards';
    // Treat explicit caller open-boundary flag as authoritative over submission fields.
    const allowOpenBoundary = typeof opts.allowOpenBoundary === 'boolean'
      ? opts.allowOpenBoundary
      : Boolean(submission.allow_open_boundary || String(submission.hair_method || '').toLowerCase() === 'hair_cards');
    if (opts.allowOpenBoundary === false && submissionRequestsOpenBoundary) {
      vetoesB.push('HARD_VETO: OPEN_BOUNDARY_OVERRIDE_FORBIDDEN');
      scoreB -= 30;
    }

    if (lint.targetPath && fs.existsSync(lint.targetPath)) {
      const checkUv = gate === 'G2' || gate === 'G3' || Boolean(opts.forceUvScan);
      try {
        glbForensics = analyzeGlbForensics(fs.readFileSync(lint.targetPath), {
          surfaceClass,
          allowOpenBoundary,
          checkUv,
          allowMirroredUv: Boolean(submission.allow_mirrored_uv)
        });
      } catch (err) {
        vetoesB.push(`HARD_VETO: INVALID_TARGET_GLB (${err.message})`);
        scoreB = 0;
      }

      if (glbForensics) {
        if (glbForensics.nonManifoldEdges > 0) {
          vetoesB.push(`HARD_VETO: NON_MANIFOLD_MESH_DETECTED (edges=${glbForensics.nonManifoldEdges})`);
          scoreB -= Math.min(35, 10 + glbForensics.nonManifoldEdges * 0.5);
        }
        if (glbForensics.windingFlips > 0) {
          vetoesB.push(`HARD_VETO: FLIPPED_WINDING_DETECTED (flips=${glbForensics.windingFlips})`);
          scoreB -= 30;
        }
        if (glbForensics.degenerateTris > 0) {
          scoreB -= Math.min(20, glbForensics.degenerateTris * 2);
        }
        if (glbForensics.sliverRatio > 0.01) {
          scoreB -= Math.min(15, (glbForensics.sliverRatio - 0.01) * 150);
        }
        if (glbForensics.nonUniformScaleNodes > 0) {
          scoreB -= Math.min(15, glbForensics.nonUniformScaleNodes * 5);
        }
        if (surfaceClass === 'organic_subd' && glbForensics.foldsGt125 > 0) {
          vetoesB.push(`HARD_VETO: RAZOR_FOLD_SPUR_DETECTED (foldsGt125=${glbForensics.foldsGt125})`);
          scoreB -= Math.min(35, 10 + glbForensics.foldsGt125 * 0.5);
        } else if (surfaceClass === 'hard_surface' && glbForensics.foldsGt172 > 0) {
          vetoesB.push(`HARD_VETO: RAZOR_FOLD_SPUR_DETECTED (foldsGt172=${glbForensics.foldsGt172})`);
          scoreB -= Math.min(35, 10 + glbForensics.foldsGt172 * 1.5);
        }
        if (glbForensics.oscillationRatio > 0.02) {
          scoreB -= (glbForensics.oscillationRatio - 0.01) * 400;
        }
        if (glbForensics.normalForensics.creasedMaskedEdges >= 10 && glbForensics.normalForensics.normalDeviatedRatio > 0.01) {
          vetoesB.push(`HARD_VETO: NORMAL_MASKING_CHEAT_DETECTED (creasedMasked=${glbForensics.normalForensics.creasedMaskedEdges}, devRatio=${glbForensics.normalForensics.normalDeviatedRatio})`);
          scoreB -= 30;
        }

        if (submission.topology_dump) {
          const dumpAbs = resolveMaybeRelative(resolvedDir, submission.topology_dump);
          if (fs.existsSync(dumpAbs)) {
            const dump = JSON.parse(fs.readFileSync(dumpAbs, 'utf8'));
            const quadFaces = Number(dump.quad_faces ?? dump.quads ?? 0);
            const triFaces = Number(dump.tri_faces ?? dump.tris ?? 0);
            const ngonFaces = Number(dump.ngon_faces ?? dump.ngons ?? 0);
            const looseVerts = Number(dump.loose_verts ?? 0);
            const looseEdges = Number(dump.loose_edges ?? 0);
            const interiorFaces = Number(dump.interior_faces ?? 0);
            const poleValence6Plus = Number(dump.pole_valence_6plus ?? dump.high_poles ?? 0);
            const nonUniformScales = Number(
              dump.non_uniform_scale_nodes ??
              (Array.isArray(dump.non_uniform_scale_objects)
                ? dump.non_uniform_scale_objects.length
                : (dump.non_uniform_scales ?? 0))
            );

            const expectedTris = 2 * quadFaces + triFaces;
            const totalFaces = quadFaces + triFaces + ngonFaces;
            const quadRatio = totalFaces > 0 ? quadFaces / totalFaces : 0;
            if (expectedTris !== glbForensics.totalTris) {
              vetoesB.push(`HARD_VETO: TOPOLOGY_DUMP_MISMATCH (2*${quadFaces}+${triFaces}=${expectedTris} !== GLB ${glbForensics.totalTris})`);
              scoreB -= 30;
            }
            if (ngonFaces > 0) {
              vetoesB.push(`HARD_VETO: NGON_FACES_DETECTED (ngon_faces=${ngonFaces})`);
              scoreB -= 20;
            }
            if (quadRatio < 0.85 && (submission.topology_contract === 'subd_quad' || surfaceClass === 'organic_subd')) {
              vetoesB.push(`HARD_VETO: UNAUTHORIZED_TRI_SOUP (quad_ratio=${quadRatio.toFixed(3)} < 0.85)`);
              scoreB -= 30;
            }
            if (looseVerts > 0 || looseEdges > 0) {
              scoreB -= Math.min(15, (looseVerts + looseEdges) * 2);
            }
            if (interiorFaces > 0) {
              scoreB -= Math.min(20, interiorFaces * 3);
            }
            if (nonUniformScales > 0) {
              scoreB -= Math.min(15, nonUniformScales * 5);
            }
            const poleRatio = poleValence6Plus / Math.max(1, glbForensics.weldedVertices);
            if (poleRatio > 0.05) {
              scoreB -= Math.min(15, (poleRatio - 0.05) * 100);
            }
            topologyDumpReport = {
              quadFaces,
              triFaces,
              ngonFaces,
              quadRatio: Number(quadRatio.toFixed(4)),
              looseVerts,
              looseEdges,
              interiorFaces,
              nonUniformScales,
              poleValence6Plus,
              poleRatio: Number(poleRatio.toFixed(4))
            };
          }
        }

        if (glbForensics.uv) {
          if (!glbForensics.uv.hasAllUvs) {
            vetoesB.push('HARD_VETO: UV_MISSING_TEXCOORD_0');
            scoreB -= 30;
          }
          if (glbForensics.uv.collapsedRatio > 0.005) {
            vetoesB.push(`HARD_VETO: UV_COLLAPSED_TRIANGLES (ratio=${glbForensics.uv.collapsedRatio})`);
            scoreB -= 25;
          }
          if (glbForensics.uv.overlapPct > 1.0 && !glbForensics.uv.allowMirroredUv) {
            vetoesB.push(`HARD_VETO: UV_OVERLAP_DETECTED (overlapPct=${glbForensics.uv.overlapPct}%)`);
            scoreB -= 25;
          }
          if (glbForensics.uv.texelDensityLogStd > 0.75) {
            scoreB -= Math.min(12, (glbForensics.uv.texelDensityLogStd - 0.75) * 10);
          }
        }
      }
    } else {
      vetoesB.push('HARD_VETO: MISSING_TARGET_GLB');
      scoreB = 0;
    }
  }

  let qcImagePath = null;
  if (opts.outStem) {
    qcImagePath = writePrimaryQcImage(resolvedDir, submission, opts.outStem);
  }

  scoreA = Math.max(0, Math.min(100, Number(scoreA.toFixed(2))));
  scoreB = Math.max(0, Math.min(100, Number(scoreB.toFixed(2))));

  return {
    ok: lint.ok && vetoesA.length === 0 && vetoesB.length === 0,
    mode,
    gate,
    assetDir: resolvedDir,
    targetPath: lint.targetPath,
    targetSha256: lint.targetSha256,
    submission,
    lint,
    qcImagePath,
    trackA: {
      scorePct: scoreA,
      vetoes: vetoesA,
      pairedViews,
      notAssessedViews,
      xorDiffPaths,
      colorSwatches,
      apertureChecks,
      raster2d
    },
    trackB: {
      scorePct: scoreB,
      surfaceClass,
      vetoes: vetoesB,
      sawtoothHotspots: glbForensics ? glbForensics.sawtoothHotspots : [],
      foldHotspots: glbForensics ? glbForensics.foldHotspots : [],
      topology: glbForensics,
      topologyDump: topologyDumpReport
    }
  };
}

function validateRubricTrack(trackObj, label, keySets) {
  const errors = [];
  if (!trackObj || typeof trackObj !== 'object') {
    return { rubricPct: 0, errors: [`Missing ${label} object in QA report.`] };
  }
  const rubricPct = Number(trackObj.rubric_pct);
  if (!Number.isFinite(rubricPct)) {
    errors.push(`${label}.rubric_pct must be a finite number.`);
    return { rubricPct: 0, errors };
  }
  const sub = trackObj.subscores;
  let vals = null;
  if (Array.isArray(sub) && sub.length === 3) {
    vals = sub.map(Number);
  } else if (sub && typeof sub === 'object') {
    const subKeys = Object.keys(sub);
    const matchedKeys = keySets.find(
      keys => subKeys.length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(sub, k))
    );
    if (!matchedKeys) {
      errors.push(`${label}.subscores object keys [${subKeys.join(', ')}] do not match any allowed rubric key set.`);
      return { rubricPct, errors };
    }
    vals = matchedKeys.map(k => Number(sub[k]));
  }
  if (!vals || vals.length !== 3 || vals.some(v => !Number.isFinite(v))) {
    errors.push(`${label}.subscores must provide 3 numeric subscores summing to 100 max (35/35/30).`);
    return { rubricPct, errors };
  }
  for (let i = 0; i < 3; i++) {
    if (vals[i] < 0 || vals[i] > SUBSCORE_LIMITS[i]) {
      errors.push(`${label} subscore[${i}] (${vals[i]}) outside 0..${SUBSCORE_LIMITS[i]}.`);
    }
    if (vals[i] < SUBSCORE_FLOORS[i]) {
      errors.push(`SUBSCORE_FLOOR_BREACH (${label} subscore[${i}] ${vals[i]} < ${SUBSCORE_FLOORS[i]} [90% floor]).`);
    }
  }
  const sum = vals[0] + vals[1] + vals[2];
  if (Math.abs(sum - rubricPct) > 1e-6) {
    errors.push(`RUBRIC_SUM_MISMATCH (${label}: subscores sum ${sum} !== rubric_pct ${rubricPct}).`);
  }
  return { rubricPct, subscores: vals, errors };
}

// Verify independent art-qa report against live dual-track measurements and >= 95% no-averaging gates.
export function verifyArtQaReport(assetDir, submissionPath, qaReportPath, measurement = null, opts = {}) {
  const resolvedDir = path.resolve(assetDir);
  const measured = measurement || measureArtTarget(resolvedDir, submissionPath, opts);
  const errors = [];
  const warnings = [...(measured.lint?.warnings || [])];

  if (!measured.lint?.ok) {
    errors.push(...(measured.lint?.errors || ['Submission lint failed.']));
  }

  const absQa = resolveMaybeRelative(resolvedDir, qaReportPath);
  if (!fs.existsSync(absQa) || !fs.statSync(absQa).isFile()) {
    return {
      ok: false,
      errors: [...errors, `QA report JSON not found: ${qaReportPath}`],
      warnings,
      measurement: measured
    };
  }

  let qa;
  try {
    qa = JSON.parse(fs.readFileSync(absQa, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      errors: [...errors, `Invalid QA report JSON: ${err.message}`],
      warnings,
      measurement: measured
    };
  }

  const expectedGate = opts?.expectedGate ? String(opts.expectedGate).trim().toUpperCase() : '';
  if (expectedGate && qa.gate !== undefined && String(qa.gate || '').trim().toUpperCase() !== expectedGate) {
    errors.push(`QA_GATE_MISMATCH: qa.gate '${qa.gate || 'missing'}' !== expected '${expectedGate}'.`);
  }
  const expectedModeRaw = opts?.expectedMode ? String(opts.expectedMode).trim().toLowerCase() : '';
  const expectedMode = ['2d', '3d'].includes(expectedModeRaw) ? expectedModeRaw : '';
  if (expectedMode && qa.mode !== undefined && String(qa.mode || '').trim().toLowerCase() !== expectedMode) {
    errors.push(`QA_MODE_MISMATCH: qa.mode '${qa.mode || 'missing'}' !== expected '${expectedMode}'.`);
  }

  const qaVerdictStr = String(qa.verdict ?? '').trim().toUpperCase();
  if (qaVerdictStr !== 'PASS') {
    errors.push(`QA_VERDICT_NOT_PASS: qa.verdict is '${qa.verdict || 'missing'}', expected 'PASS'.`);
  }

  const qaSha = String(qa.target_sha256 || '').trim().toLowerCase();
  if (!qaSha || qaSha !== measured.targetSha256) {
    errors.push(`TARGET_SHA256_MISMATCH (qa report '${qaSha || 'missing'}' !== measured '${measured.targetSha256}').`);
  }

  const checkA = validateRubricTrack(qa.track_a_visual ?? qa.track_a, 'track_a_visual', [TRACK_A_KEYS, TRACK_A_LEGACY_KEYS]);
  const checkB = validateRubricTrack(qa.track_b_technical ?? qa.track_b, 'track_b_technical', [TRACK_B_KEYS, TRACK_B_2D_ALIASES, TRACK_B_LEGACY_KEYS]);
  errors.push(...checkA.errors, ...checkB.errors);

  const measuredA = measured.trackA.scorePct;
  const measuredB = measured.trackB.scorePct;
  const rubricA = checkA.rubricPct;
  const rubricB = checkB.rubricPct;

  if (rubricA > measuredA + 5.0) {
    errors.push(`QA_SCORE_INFLATION_DETECTED (Track A: rubric ${rubricA}% > measured ${measuredA}% + 5.0%).`);
  }
  if (rubricB > measuredB + 5.0) {
    errors.push(`QA_SCORE_INFLATION_DETECTED (Track B: rubric ${rubricB}% > measured ${measuredB}% + 5.0%).`);
  }

  const verifiedTrackA = Number(Math.min(measuredA, rubricA).toFixed(2));
  const verifiedTrackB = Number(Math.min(measuredB, rubricB).toFixed(2));
  const verifiedMatchPct = Number(Math.min(verifiedTrackA, verifiedTrackB).toFixed(2));

  if (verifiedTrackA < 95.0) {
    errors.push(`Track A below 95.0% threshold (verified=${verifiedTrackA}%, measured=${measuredA}%, rubric=${rubricA}%).`);
  }
  if (verifiedTrackB < 95.0) {
    errors.push(`Track B below 95.0% threshold (verified=${verifiedTrackB}%, measured=${measuredB}%, rubric=${rubricB}%).`);
  }
  if (verifiedMatchPct < 95.0) {
    errors.push(`Verified dual-track match below 95.0% (min(TrackA=${verifiedTrackA}%, TrackB=${verifiedTrackB}%) = ${verifiedMatchPct}%).`);
  }

  const hardVetoes = [
    ...(measured.trackA.vetoes || []),
    ...(measured.trackB.vetoes || []),
    ...(Array.isArray(qa.hard_vetoes) ? qa.hard_vetoes.filter(Boolean) : [])
  ];
  if (hardVetoes.length > 0) {
    errors.push(...hardVetoes);
  }

  const occludedRois = (measured.submission?.aperture_rois || []).filter(r => (r.expected ?? r.kind) === 'occluded_inner_wall');
  if (occludedRois.length > 0) {
    const explained = Array.isArray(qa.occlusions_explained) ? qa.occlusions_explained : [];
    for (const roi of occludedRois) {
      const name = String(roi.id ?? roi.name ?? '').trim();
      const hasMatch = explained.some(item => {
        if (typeof item === 'string') return name ? item.toLowerCase().includes(name.toLowerCase()) : item.trim().length > 0;
        if (item && typeof item === 'object') {
          const itemName = String(item.aperture_id || item.roi || item.name || item.id || item.view || item.region || '').trim();
          const detail = String(item.explanation || item.reason || item.note || '').trim();
          return detail.length > 0 && (!name || itemName.toLowerCase() === name.toLowerCase());
        }
        return false;
      });
      if (!hasMatch) {
        errors.push(`MISSING_OCCLUSION_EXPLANATION: occluded_inner_wall ROI '${name || 'unnamed'}' lacks entry in occlusions_explained.`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    target_sha256: measured.targetSha256,
    measured_track_a_pct: measuredA,
    measured_track_b_pct: measuredB,
    rubric_track_a_pct: rubricA,
    rubric_track_b_pct: rubricB,
    verified_track_a_pct: verifiedTrackA,
    verified_track_b_pct: verifiedTrackB,
    verified_match_pct: verifiedMatchPct,
    hardVetoes,
    errors,
    warnings,
    measurement: measured
  };
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const { values, positionals } = parseArgs({
    options: {
      'asset-dir': { type: 'string' },
      submission: { type: 'string' },
      gate: { type: 'string' },
      mode: { type: 'string' },
      'qa-report': { type: 'string' },
      'qa-json': { type: 'string' },
      'qc-md': { type: 'string' },
      'out-stem': { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    },
    allowPositionals: true
  });

  const sub = String(positionals[0] || '').toLowerCase();
  if (values.help || !sub) {
    process.stdout.write(USAGE);
    process.exit(values.help ? 0 : 2);
  }
  if (!['lint-submission', 'measure', 'verify-report'].includes(sub)) {
    process.stderr.write(`ERROR: Unknown subcommand '${sub}'.\n`);
    process.exit(2);
  }
  if (!values['asset-dir'] || !values.submission) {
    process.stderr.write('ERROR: --asset-dir and --submission are required.\n');
    process.exit(2);
  }

  const expectedGate = values.gate ? String(values.gate).trim().toUpperCase() : '';
  const expectedMode = values.mode ? String(values.mode).trim().toLowerCase() : '';
  if (expectedMode && !['2d', '3d'].includes(expectedMode)) {
    process.stderr.write(`ERROR: Invalid --mode '${values.mode}'. Expected 2d or 3d.\n`);
    process.exit(2);
  }
  let result;
  if (sub === 'lint-submission') {
    result = lintArtSubmission(values['asset-dir'], values.submission, { expectedGate, expectedMode });
  } else if (sub === 'measure') {
    result = measureArtTarget(values['asset-dir'], values.submission, { outStem: values['out-stem'] || '', expectedGate, expectedMode });
  } else {
    const qaPath = values['qa-json'] || values['qa-report'];
    if (!qaPath) {
      process.stderr.write('ERROR: verify-report requires --qa-json (or --qa-report) <qa.json>.\n');
      process.exit(2);
    }
    result = verifyArtQaReport(values['asset-dir'], values.submission, qaPath, null, { expectedGate, expectedMode });
    if (values['qc-md']) {
      const qcAbs = resolveMaybeRelative(path.resolve(values['asset-dir']), values['qc-md']);
      const qcResult = validateQcPair(qcAbs);
      result.qc = qcResult;
      if (!qcResult.ok) {
        result.ok = false;
        result.errors = [...(result.errors || []), ...qcResult.errors];
      } else if (qcResult.verdict !== 'PASS') {
        result.ok = false;
        result.errors = [
          ...(result.errors || []),
          `QC_VERDICT_NOT_PASS: qc markdown verdict is '${qcResult.verdict || 'missing'}', expected 'PASS'.`
        ];
      }
      if (!qcResult.hasMatchScoreLine) {
        result.ok = false;
        result.errors = [
          ...(result.errors || []),
          "QC markdown missing Track match score line ('- Điểm khớp: Track A ...% | Track B ...%')."
        ];
      }
    }
  }

  if (values.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    if (result.errors?.length) {
      for (const e of result.errors) process.stdout.write(`ERROR: ${e}\n`);
    }
    if (sub === 'measure') {
      process.stdout.write(`art-qa-measure: TrackA=${result.trackA.scorePct}% TrackB=${result.trackB.scorePct}% ok=${result.ok}\n`);
    } else if (sub === 'verify-report') {
      process.stdout.write(`art-qa-verify: match=${result.verified_match_pct ?? 0}% (A=${result.verified_track_a_pct ?? 0}%, B=${result.verified_track_b_pct ?? 0}%) ok=${result.ok}\n`);
    } else {
      process.stdout.write(`art-qa-lint: ok=${result.ok} errors=${result.errors.length}\n`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}
