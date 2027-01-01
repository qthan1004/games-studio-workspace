import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { rasterInfo } from '../check-modular-assembly.mjs';

export const DEFAULT_BUDGETS = {
  max_entities: 60,
  max_orphan_consumers: 0,
  max_systems: 12,
  max_assets: 120,
  max_levels: 20
};

export function resolveWorkspace() {
  if (process.env.STUDIO_WORKSPACE) return path.resolve(process.env.STUDIO_WORKSPACE);
  return path.resolve(import.meta.dirname, '..', '..', '..');
}

export function findProjectRoot(startDir) {
  let dir = path.resolve(startDir || process.cwd());
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'PROJECT.md')) && fs.existsSync(path.join(dir, 'departments', 'MOC.md'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function getProjectSlug(projectRoot) {
  const projPath = path.join(projectRoot, 'PROJECT.md');
  if (fs.existsSync(projPath)) {
    const head = fs.readFileSync(projPath, 'utf8').slice(0, 1500);
    const m = head.match(/^\s*slug\s*:\s*["']?([a-zA-Z0-9_.-]+)["']?\s*$/m);
    if (m) return m[1];
  }
  return path.basename(projectRoot);
}

export function sha1(text) {
  return crypto.createHash('sha1').update(String(text || ''), 'utf8').digest('hex');
}

export function getGitStatusInfo(projectRoot) {
  const res = spawnSync('git', ['status', '--porcelain'], { cwd: projectRoot, encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    return { isGit: false, porcelain: '', hash: sha1('no-git') };
  }
  const porcelain = res.stdout.replace(/\r\n/g, '\n').trimEnd();
  return { isGit: true, porcelain, hash: sha1(porcelain) };
}

export function parseBudgets(regText) {
  const budgets = { ...DEFAULT_BUDGETS };
  const match = regText.match(/^budgets\s*:\s*\r?\n((?:[ \t]+[^\r\n]+\r?\n?)*)/m);
  if (!match) return budgets;
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const kv = line.match(/^\s+([a-zA-Z0-9_]+)\s*:\s*([^\r\n#]+)/);
    if (!kv) continue;
    const num = Number(kv[2].trim());
    if (Number.isFinite(num) && num >= 0) budgets[kv[1]] = num;
  }
  return budgets;
}

export function parseRegistryEntities(regText) {
  const clean = regText.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n');
  const sectionMatch = clean.match(/^entities\s*:\s*(?:\[\s*\]|\r?\n([\s\S]*?))(?=^[a-zA-Z0-9_]+\s*:|(?![\s\S]))/m);
  const entities = [];
  if (!sectionMatch || !sectionMatch[1]) return entities;
  const lines = sectionMatch[1].split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    const idMatch = line.match(/^\s*-\s+id\s*:\s*["']?([^"'\r\n]+)["']?/);
    if (idMatch) {
      if (current) entities.push(current);
      current = { id: idMatch[1].trim(), consumers: [] };
      continue;
    }
    if (current) {
      const consInline = line.match(/^\s+consumers\s*:\s*\[([^\]]*)\]/);
      if (consInline) {
        current.consumers = consInline[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      }
    }
  }
  if (current) entities.push(current);
  return entities;
}

export function countRegistryStats(regText) {
  const entities = parseRegistryEntities(regText);
  let consumerCount = 0;
  let orphanCount = 0;
  for (const ent of entities) {
    consumerCount += ent.consumers.length;
    if (ent.consumers.length === 0) orphanCount++;
  }
  return { entityCount: entities.length, consumerCount, orphanCount, entities };
}

export function parseLexicalGuard(styleText) {
  const guardIdx = styleText.search(/^\s*lexical_guard\s*:/m);
  if (guardIdx < 0) return [];
  const slice = styleText.slice(guardIdx);
  const inline = slice.match(/^\s*banned_terms\s*:\s*\[([^\]]*)\]/m);
  if (inline) {
    return inline[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  }
  const block = slice.match(/^\s*banned_terms\s*:\s*\r?\n((?:[ \t]+-\s+[^\r\n]+\r?\n?)*)/m);
  if (!block) return [];
  const terms = [];
  for (const line of block[1].split(/\r?\n/)) {
    const m = line.match(/^\s+-\s+["']?([^"'\r\n]+)["']?/);
    if (m) terms.push(m[1].trim());
  }
  return terms;
}

export function scanBannedTerms(text, bannedTerms) {
  if (!bannedTerms || bannedTerms.length === 0) return [];
  const lower = text.toLowerCase();
  return bannedTerms.filter(term => lower.includes(term.toLowerCase()));
}

export function getStepGateSlug(workspace, assetDir) {
  const ws = path.resolve(workspace || resolveWorkspace());
  const abs = path.resolve(assetDir);
  const normAbs = abs.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^[A-Z]:/, m => m.toLowerCase());
  const rel = path.relative(ws, abs).replace(/\\/g, '/');
  const rawBase = (!rel || rel.startsWith('..') || path.isAbsolute(rel)) ? (path.basename(abs) || 'asset') : rel;
  let slugBase = rawBase.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
  if (slugBase.length > 64) slugBase = slugBase.slice(-64).replace(/^-+/, '') || 'asset';
  return `${slugBase}-${sha1(normAbs).slice(0, 8)}`;
}

export function getStepGateReceiptPath(workspace, assetDir) {
  const ws = path.resolve(workspace || resolveWorkspace());
  return path.join(ws, '.agent-runs', 'step-gates', `${getStepGateSlug(ws, assetDir)}.json`);
}

export function readStepGateReceipt(workspace, assetDir) {
  const receiptPath = getStepGateReceiptPath(workspace, assetDir);
  if (!fs.existsSync(receiptPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  } catch {
    return null;
  }
}

export function decodeImageDimensions(bytes, filePath) {
  const name = String(filePath || '');
  if (/\.png$/i.test(name)) {
    const info = rasterInfo(bytes, name);
    return { format: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), hasAlpha: info.hasAlpha };
  }
  if (/\.webp$/i.test(name)) {
    const info = rasterInfo(bytes, name);
    let width = 0;
    let height = 0;
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const type = bytes.toString('ascii', offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      offset += 8;
      if (type === 'VP8X' && size === 10) {
        width = 1 + (bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16));
        height = 1 + (bytes[offset + 7] | (bytes[offset + 8] << 8) | (bytes[offset + 9] << 16));
        break;
      }
      if (type === 'VP8L' && size > 5 && bytes[offset] === 0x2f) {
        const bits = bytes.readUInt32LE(offset + 1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
        break;
      }
      if (type === 'VP8 ' && size > 10 && bytes[offset + 3] === 0x9d && bytes[offset + 4] === 0x01 && bytes[offset + 5] === 0x2a) {
        width = bytes.readUInt16LE(offset + 6) & 0x3fff;
        height = bytes.readUInt16LE(offset + 8) & 0x3fff;
        break;
      }
      offset += size + (size % 2);
    }
    if (!(width > 0 && height > 0)) throw new Error('WebP missing frame dimensions');
    return { format: 'webp', width, height, hasAlpha: info.hasAlpha };
  }
  if (/\.jpe?g$/i.test(name)) {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      throw new Error('Invalid JPEG header');
    }
    let offset = 2;
    while (offset < bytes.length) {
      if (bytes[offset] !== 0xff) throw new Error('Invalid JPEG marker alignment');
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) throw new Error('Truncated JPEG segment length');
      const segLen = bytes.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > bytes.length) throw new Error('Invalid JPEG segment length');
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (segLen < 7) throw new Error('Truncated JPEG SOF segment');
        const height = bytes.readUInt16BE(offset + 3);
        const width = bytes.readUInt16BE(offset + 5);
        if (!(width > 0 && height > 0)) throw new Error('Invalid JPEG SOF dimensions');
        return { format: 'jpeg', width, height, hasAlpha: false };
      }
      offset += segLen;
    }
    throw new Error('JPEG missing SOF frame dimensions');
  }
  throw new Error(`Unsupported image format: ${name}`);
}

function foldVietnamese(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function validateQcPair(qcInputPath) {
  const errors = [];
  const imgExts = ['.png', '.webp', '.jpg', '.jpeg'];
  const resolved = path.resolve(String(qcInputPath || ''));
  const ext = path.extname(resolved).toLowerCase();
  let stem = resolved;
  let mdPath = `${resolved}.md`;
  let imagePath = null;

  if (ext === '.md') {
    stem = resolved.slice(0, -3);
    mdPath = resolved;
  } else if (imgExts.includes(ext)) {
    stem = resolved.slice(0, -ext.length);
    mdPath = `${stem}.md`;
    imagePath = resolved;
  }
  if (!imagePath) {
    for (const candidateExt of imgExts) {
      const candidate = `${stem}${candidateExt}`;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        imagePath = candidate;
        break;
      }
    }
  }

  let imageInfo = null;
  if (!imagePath || !fs.existsSync(imagePath) || !fs.statSync(imagePath).isFile()) {
    errors.push(`QC sibling image missing for stem: ${stem} (.png|.jpg|.jpeg|.webp).`);
  } else {
    try {
      imageInfo = decodeImageDimensions(fs.readFileSync(imagePath), imagePath);
      if (imageInfo.width < 32 || imageInfo.height < 32) {
        errors.push(`QC image dimensions (${imageInfo.width}x${imageInfo.height}) must be >= 32x32.`);
      }
    } catch (err) {
      errors.push(`QC image decode failed (${path.basename(imagePath)}): ${err.message}`);
    }
  }

  let lineCount = 0;
  let verdict = null;
  if (!fs.existsSync(mdPath) || !fs.statSync(mdPath).isFile()) {
    errors.push(`QC markdown file missing: ${mdPath}`);
  } else {
    const rawMd = fs.readFileSync(mdPath, 'utf8').replace(/^\uFEFF/, '');
    const nonEmpty = rawMd.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    lineCount = nonEmpty.length;
    if (lineCount < 5 || lineCount > 10) {
      errors.push(`QC markdown must contain 5-10 non-empty lines (found ${lineCount}).`);
    }

    let verdictLineIdx = -1;
    let hasReason = false;
    let hasNext = false;
    for (let i = 0; i < nonEmpty.length; i++) {
      const folded = foldVietnamese(nonEmpty[i]);
      const vMatch = folded.match(/\bket\s+luan\b\s*\*{0,2}\s*[:\-–—]\s*(.+)$/i);
      if (vMatch && verdict === null) {
        verdictLineIdx = i;
        const rhs = vMatch[1].replace(/[*`[\]]+/g, '').trim().toUpperCase();
        const lead = rhs.match(/^(CAN\s+CHINH|SAI|DUNG)\b/);
        const token = lead ? lead[1] : (rhs.match(/\b(CAN\s+CHINH|SAI|DUNG)\b/)?.[1] || '');
        if (/^CAN\s+CHINH$/.test(token)) verdict = 'NEEDS_REVISION';
        else if (token === 'SAI') verdict = 'FAIL';
        else if (token === 'DUNG') verdict = 'PASS';
        continue;
      }
      if (/\b(vi\s+sao|ly\s+do)\b/i.test(folded)) {
        const afterSep = folded.split(/[:\-–—]/).slice(1).join(':').trim();
        if (afterSep.length > 0 || i + 1 < nonEmpty.length) hasReason = true;
      }
      if (/\b(delta|prompt|buoc\s+tiep|chinh|cho\s+duyet)\b/i.test(folded)) {
        const afterSep = folded.split(/[:\-–—]/).slice(1).join(':').trim();
        if (afterSep.length > 0 || /\bcho\s+duyet\b/i.test(folded) || i + 1 < nonEmpty.length) hasNext = true;
      }
    }

    if (verdictLineIdx < 0 || !verdict) {
      errors.push('QC markdown missing valid verdict field (Kết luận: ĐÚNG | SAI | CẦN CHỈNH).');
    }
    if (!hasReason) {
      errors.push('QC markdown missing reason field (Vì sao / Lý do).');
    }
    if (!hasNext) {
      errors.push('QC markdown missing next/delta field (Delta / Prompt / Bước tiếp / Chỉnh / CHỜ DUYỆT).');
    }
  }

  return { ok: errors.length === 0, verdict, lineCount, mdPath, imagePath, imageInfo, errors };
}
