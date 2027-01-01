import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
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

export function findLatestPrevPassingPart(stepReceipt, currentPiece) {
  let latest = null;
  for (const [otherPiece, pGates] of Object.entries(stepReceipt?.pieces || {})) {
    if (otherPiece === currentPiece || !pGates || typeof pGates !== 'object') continue;
    for (const gName of ['G2', 'G1']) {
      const g = pGates[gName];
      if (g?.status !== 'PASS' || !g?.targetSha256) continue;
      const tsMs = Date.parse(g.ts || '') || 0;
      const rank = gName === 'G2' ? 2 : 1;
      if (!latest || tsMs > latest.tsMs || (tsMs === latest.tsMs && rank > latest.rank)) {
        latest = {
          piece: otherPiece,
          gate: gName,
          targetSha256: String(g.targetSha256).trim().toLowerCase(),
          tsMs,
          rank
        };
      }
    }
  }
  return latest;
}

function normalizePathKey(targetPath) {
  return path.resolve(String(targetPath || ''))
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .replace(/^[A-Z]:/, m => m.toLowerCase());
}

export function getArtQaProvenanceDir(workspace) {
  const ws = path.resolve(workspace || resolveWorkspace());
  return path.join(ws, '.agent-runs', 'art-qa-provenance');
}

export function getQaFileProvenancePath(workspace, targetPath) {
  return path.join(getArtQaProvenanceDir(workspace), `file-${sha1(normalizePathKey(targetPath)).slice(0, 16)}.json`);
}

export function getAssetAuthorProvenancePath(workspace, assetDir) {
  const ws = path.resolve(workspace || resolveWorkspace());
  return path.join(getArtQaProvenanceDir(ws), `author-${getStepGateSlug(ws, assetDir)}.json`);
}

export function getQaSessionProvenancePath(workspace, qaConversationId) {
  return path.join(getArtQaProvenanceDir(workspace), `session-${sha1(String(qaConversationId || '')).slice(0, 16)}.json`);
}

export function sanitizePlanCouncilReceiptId(receiptId) {
  return String(receiptId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'receipt';
}

const VALID_CONV_ID_RE = /^[a-zA-Z0-9._-]+$/;

export function isValidConversationId(conversationId) {
  const trimmed = String(conversationId || '').trim();
  return Boolean(trimmed) && VALID_CONV_ID_RE.test(trimmed) && !trimmed.includes('..');
}

export function getPlanCouncilDir(workspace) {
  const ws = path.resolve(workspace || resolveWorkspace());
  return path.join(ws, '.agent-runs', 'plan-council');
}

export function getPlanCouncilSessionPath(workspace, conversationId) {
  const normId = String(conversationId || '').trim().toLowerCase();
  return path.join(getPlanCouncilDir(workspace), 'sessions', `session-${sha1(normId).slice(0, 16)}.json`);
}

export function getPlanCouncilReceiptPath(workspace, receiptId) {
  return path.join(getPlanCouncilDir(workspace), `receipt-${sanitizePlanCouncilReceiptId(receiptId)}.json`);
}

export function extractConversationIdFromPayload(payload) {
  const direct = String(
    payload?.conversationId ||
    payload?.conversation_id ||
    payload?.sessionId ||
    payload?.session_id ||
    process.env.STUDIO_CONVERSATION_ID ||
    ''
  ).trim();
  if (direct) return direct;
  const rawTranscript = String(payload?.transcriptPath || payload?.transcript_path || '').replace(/\\/g, '/');
  const m = rawTranscript.match(/brain\/([0-9a-f-]{8,})\//i);
  return m ? m[1] : '';
}

export function recordPlanCouncilSession(workspace, { conversationId, role, dispatchStage, councilSeat } = {}) {
  const rawConvId = String(conversationId || '').trim();
  const stage = String(dispatchStage || '').trim().toUpperCase();
  if (!isValidConversationId(rawConvId) || (stage !== 'PLAN' && stage !== 'COUNCIL_REVIEW')) return null;
  const convId = rawConvId.toLowerCase();
  const sessionPath = getPlanCouncilSessionPath(workspace, convId);
  let prevSeat = '';
  if (fs.existsSync(sessionPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
      if (String(prev?.conversationId || '').trim().toLowerCase() === convId && prev?.dispatchStage === stage) {
        prevSeat = String(prev.councilSeat || '').trim();
      }
    } catch { /* overwrite corrupted session file */ }
  }
  const record = {
    conversationId: convId,
    role: String(role || '').trim().toLowerCase(),
    dispatchStage: stage,
    councilSeat: String(councilSeat || '').trim() || prevSeat,
    ts: new Date().toISOString()
  };
  fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
  fs.writeFileSync(sessionPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
  return { sessionPath, record };
}

export function resolveAssetDirFromPath(filePath) {
  const norm = path.resolve(String(filePath || '')).replace(/\\/g, '/');
  const srcMatch = norm.match(/^(.*\/assets_source\/[^/]+\/[^/]+)(?:\/|$)/i);
  if (srcMatch) return path.resolve(srcMatch[1]);
  const subMatch = norm.match(/^(.*?)\/(?:2d|3d|proof|qc_evidence|parts|plates|reference_fit|assembled|showcase)(?:\/|$)/i);
  if (subMatch && subMatch[1]) return path.resolve(subMatch[1]);
  const labMatch = norm.match(/^(.*\/Artist-lab\/[^/]+)(?:\/|$)/i);
  if (labMatch) return path.resolve(labMatch[1]);
  return null;
}

const ROLE_NAME_RE = /^[a-z][a-z-]*$/;
const VALID_DISPATCH_STAGES = new Set(['PLAN', 'COUNCIL_REVIEW', 'EXECUTE']);
const DISPATCH_STAGE_LINE_RE = /^\s*DISPATCH_STAGE\s*:\s*([a-zA-Z0-9_-]+)/im;
const COUNCIL_SEAT_LINE_RE = /^\s*COUNCIL_SEAT\s*:\s*([^\r\n]+)/im;
const GUIDE_REF_LINE_RE = /^\s*GUIDE_REF\s*:\s*([^\r\n]+)/im;
const PLAN_RECEIPT_LINE_RE = /^\s*PLAN_RECEIPT\s*:\s*([^\r\n]+)/im;
const USER_ROLE_TAG_RE = /^\s*ROLE\s*:\s*([a-z-]+)\b/i;
const DIRECT_SYSTEM_MESSAGE_ROLE_RE = /^[ \t]*(?:The following is a <SYSTEM_MESSAGE>[^\r\n]*\r?\n\s*)?(?:<SYSTEM_MESSAGE>\s*)?\[Message\](?:(?!\bcontent=)[^\r\n])*\bcontent=\s*ROLE[ \t]*:[ \t]*([a-z-]+)\b/i;
const SYSTEM_DIRECT_ROLE_RE = /^\s*(?:The following is a <SYSTEM_MESSAGE>[^\r\n]*\r?\n\s*)?(?:<SYSTEM_MESSAGE>\s*)?ROLE[ \t]*:[ \t]*([a-z-]+)\b/i;
const TRANSCRIPT_CHUNK_BYTES = 32768;
const TRANSCRIPT_MAX_HEAD_BYTES = 524288;
const TRANSCRIPT_MAX_HEAD_LINES = 8;

function emptyDispatchMeta() {
  return { role: '', dispatchStage: '', councilSeat: '', guideRef: '', planReceipt: '' };
}

function normalizeDispatchStage(raw) {
  const upper = String(raw || '').trim().toUpperCase();
  return VALID_DISPATCH_STAGES.has(upper) ? upper : '';
}

function parseDispatchFieldsFromText(text) {
  const raw = String(text || '');
  const stageMatch = DISPATCH_STAGE_LINE_RE.exec(raw);
  const seatMatch = COUNCIL_SEAT_LINE_RE.exec(raw);
  const guideMatch = GUIDE_REF_LINE_RE.exec(raw);
  const receiptMatch = PLAN_RECEIPT_LINE_RE.exec(raw);
  return {
    dispatchStage: normalizeDispatchStage(stageMatch ? stageMatch[1] : ''),
    councilSeat: seatMatch ? seatMatch[1].trim() : '',
    guideRef: guideMatch ? guideMatch[1].trim() : '',
    planReceipt: receiptMatch ? receiptMatch[1].trim() : ''
  };
}

function isAllowedRole(role, allowedRoles) {
  const norm = String(role || '').trim().toLowerCase();
  if (!ROLE_NAME_RE.test(norm)) return false;
  if (allowedRoles === null || allowedRoles === undefined) return true;
  if (allowedRoles instanceof Set) return allowedRoles.has(norm);
  if (typeof allowedRoles === 'object') return Object.prototype.hasOwnProperty.call(allowedRoles, norm);
  return false;
}

function extractTextValue(val) {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val
      .map(part => (typeof part === 'string' ? part : (part && typeof part.text === 'string' ? part.text : '')))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function extractTranscriptStepText(step) {
  return (
    extractTextValue(step?.content) ||
    extractTextValue(step?.message?.content) ||
    extractTextValue(step?.text)
  );
}

function inspectTranscriptStepMeta(step, allowedRoles) {
  const src = String(step?.source || '').toUpperCase();
  const typ = String(step?.type || '').toUpperCase();
  const msgRole = String(step?.role || step?.message?.role || '').toLowerCase();

  if (src === 'MODEL' || msgRole === 'assistant' || typ === 'PLANNER_RESPONSE') {
    return { done: true, meta: emptyDispatchMeta() };
  }

  if (src.startsWith('USER') || typ === 'USER_INPUT' || msgRole === 'user') {
    const text = extractTranscriptStepText(step);
    const userMatch = USER_ROLE_TAG_RE.exec(text);
    if (userMatch) {
      const tagged = userMatch[1].toLowerCase();
      if (!isAllowedRole(tagged, allowedRoles)) return { done: true, meta: emptyDispatchMeta() };
      return { done: true, meta: { role: tagged, ...parseDispatchFieldsFromText(text) } };
    }
    return { done: true, meta: emptyDispatchMeta() };
  }

  const isSystemStep = src === 'SYSTEM' || (!src && msgRole === 'system');
  if (!isSystemStep) return { done: false };

  const text = extractTranscriptStepText(step);
  const sysMatch = SYSTEM_DIRECT_ROLE_RE.exec(text) || DIRECT_SYSTEM_MESSAGE_ROLE_RE.exec(text);
  if (sysMatch) {
    const tagged = sysMatch[1].toLowerCase();
    if (!isAllowedRole(tagged, allowedRoles)) return { done: true, meta: emptyDispatchMeta() };
    return { done: true, meta: { role: tagged, ...parseDispatchFieldsFromText(text) } };
  }

  return { done: false };
}

export function readDispatchMetaFromTranscriptHead(filePath, allowedRoles = null) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch {
    return emptyDispatchMeta();
  }

  try {
    const chunkBuf = Buffer.allocUnsafe(TRANSCRIPT_CHUNK_BYTES);
    const decoder = new StringDecoder('utf8');
    let totalRead = 0;
    let carry = '';
    let seen = 0;
    let isFirstChunk = true;

    const processLine = rawLine => {
      const line = rawLine.trim();
      if (!line) return { done: false };
      if (seen >= TRANSCRIPT_MAX_HEAD_LINES) return { done: true, meta: emptyDispatchMeta() };
      seen++;

      let step;
      try {
        step = JSON.parse(line);
      } catch {
        return { done: false };
      }
      if (!step || typeof step !== 'object') return { done: false };
      return inspectTranscriptStepMeta(step, allowedRoles);
    };

    while (totalRead < TRANSCRIPT_MAX_HEAD_BYTES && seen < TRANSCRIPT_MAX_HEAD_LINES) {
      const toRead = Math.min(TRANSCRIPT_CHUNK_BYTES, TRANSCRIPT_MAX_HEAD_BYTES - totalRead);
      const bytesRead = fs.readSync(fd, chunkBuf, 0, toRead, totalRead);
      if (bytesRead <= 0) break;
      totalRead += bytesRead;

      let chunkText = decoder.write(chunkBuf.subarray(0, bytesRead));
      if (isFirstChunk) {
        chunkText = chunkText.replace(/^\uFEFF/, '');
        isFirstChunk = false;
      }

      const combined = carry + chunkText;
      const lines = combined.split(/\r?\n/);
      carry = lines.pop() ?? '';

      for (const rawLine of lines) {
        const outcome = processLine(rawLine);
        if (outcome.done) return outcome.meta;
      }
    }

    const tail = carry + decoder.end();
    if (tail && seen < TRANSCRIPT_MAX_HEAD_LINES) {
      const outcome = processLine(tail);
      if (outcome.done) return outcome.meta;
    }

    return emptyDispatchMeta();
  } catch {
    return emptyDispatchMeta();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore close errors */ }
  }
}

function resolveTranscriptPathFromPayload(payload) {
  const rawPath = payload?.transcriptPath || payload?.transcript_path;
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) return '';
  const baseCwd = (typeof payload?.cwd === 'string' && payload.cwd.trim())
    ? path.resolve(payload.cwd.trim())
    : process.cwd();
  const trimmedPath = rawPath.trim();
  const resolvedPath = path.isAbsolute(trimmedPath) ? trimmedPath : path.resolve(baseCwd, trimmedPath);
  const candidates = [resolvedPath];
  if (path.basename(resolvedPath).toLowerCase() === 'transcript.jsonl') {
    candidates.push(path.join(path.dirname(resolvedPath), 'transcript_full.jsonl'));
  }
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 0) return candidate;
    } catch { /* try next candidate path */ }
  }
  return '';
}

// Detect active role and dispatch metadata from env, direct prompt, or pre-model transcript head.
export function detectDispatchMetaFromPayload(payload, allowedRoles = null) {
  const envRole = String(process.env.STUDIO_ROLE || '').trim().toLowerCase();
  const envStage = normalizeDispatchStage(process.env.STUDIO_DISPATCH_STAGE);
  const envSeat = String(process.env.STUDIO_COUNCIL_SEAT || '').trim();

  const applyEnvOverrides = meta => ({
    ...meta,
    dispatchStage: envStage || meta.dispatchStage,
    councilSeat: envSeat || meta.councilSeat
  });

  const directText = String(payload?.lastUserInput || payload?.prompt || '');
  const directMatch = USER_ROLE_TAG_RE.exec(directText) || DIRECT_SYSTEM_MESSAGE_ROLE_RE.exec(directText);

  if (envRole) {
    const role = isAllowedRole(envRole, allowedRoles) ? envRole : '';
    if (directMatch) {
      return applyEnvOverrides({ role, ...parseDispatchFieldsFromText(directText) });
    }
    const filePath = resolveTranscriptPathFromPayload(payload);
    const trMeta = filePath ? readDispatchMetaFromTranscriptHead(filePath, null) : emptyDispatchMeta();
    return applyEnvOverrides({ ...trMeta, role });
  }

  if (directMatch) {
    const tagged = directMatch[1].toLowerCase();
    if (!isAllowedRole(tagged, allowedRoles)) return applyEnvOverrides(emptyDispatchMeta());
    return applyEnvOverrides({ role: tagged, ...parseDispatchFieldsFromText(directText) });
  }

  const filePath = resolveTranscriptPathFromPayload(payload);
  if (!filePath) return applyEnvOverrides(emptyDispatchMeta());

  return applyEnvOverrides(readDispatchMetaFromTranscriptHead(filePath, allowedRoles));
}

// Detect active role from env, direct prompt, or pre-model JSONL transcript head.
export function detectActiveRoleFromPayload(payload, allowedRoles = null) {
  return detectDispatchMetaFromPayload(payload, allowedRoles).role;
}

// Verify PLAN or COUNCIL_REVIEW session provenance via recorded session or transcript fallback.
export function verifyPlanCouncilSession(workspace, conversationId, expectedStage) {
  const rawConvId = String(conversationId || '').trim();
  const expected = normalizeDispatchStage(expectedStage);
  if (!rawConvId) return { ok: false, reason: 'Missing conversationId.' };
  if (!isValidConversationId(rawConvId)) return { ok: false, reason: `Invalid conversationId '${rawConvId}'.` };
  if (expected !== 'PLAN' && expected !== 'COUNCIL_REVIEW') {
    return { ok: false, reason: `Invalid expectedStage '${expectedStage}'.` };
  }

  const convId = rawConvId.toLowerCase();
  const sessionPath = getPlanCouncilSessionPath(workspace, convId);
  if (fs.existsSync(sessionPath)) {
    try {
      const rec = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
      if (String(rec?.conversationId || '').trim().toLowerCase() === convId && normalizeDispatchStage(rec?.dispatchStage) === expected) {
        return { ok: true, meta: rec };
      }
      return {
        ok: false,
        meta: rec,
        reason: `Session '${rawConvId}' recorded stage '${rec?.dispatchStage || 'unknown'}', expected '${expected}'.`
      };
    } catch (err) {
      return { ok: false, reason: `Corrupted session file for '${rawConvId}': ${err.message}` };
    }
  }

  const transcriptRoot = process.env.STUDIO_TRANSCRIPT_ROOT
    ? path.resolve(process.env.STUDIO_TRANSCRIPT_ROOT)
    : path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
  const dirNames = rawConvId === convId ? [convId] : [rawConvId, convId];
  const candidates = [];
  for (const dName of dirNames) {
    const logDir = path.join(transcriptRoot, dName, '.system_generated', 'logs');
    candidates.push(path.join(logDir, 'transcript_full.jsonl'), path.join(logDir, 'transcript.jsonl'));
  }
  let lastMismatch = null;
  for (const cand of candidates) {
    try {
      const stat = fs.statSync(cand);
      if (!stat.isFile() || stat.size <= 0) continue;
    } catch {
      continue;
    }
    const meta = readDispatchMetaFromTranscriptHead(cand, null);
    if (meta.dispatchStage === expected) {
      const saved = recordPlanCouncilSession(workspace, {
        conversationId: convId,
        role: meta.role,
        dispatchStage: meta.dispatchStage,
        councilSeat: meta.councilSeat
      });
      return { ok: true, meta: saved?.record || { conversationId: convId, ...meta } };
    }
    lastMismatch = meta;
  }

  if (lastMismatch) {
    return {
      ok: false,
      meta: lastMismatch,
      reason: `Transcript for '${rawConvId}' has DISPATCH_STAGE '${lastMismatch.dispatchStage || 'none'}', expected '${expected}'.`
    };
  }

  return {
    ok: false,
    reason: `No verified ${expected} session or transcript found for conversationId '${rawConvId}'.`
  };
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

const VERDICT_LINE_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:kết\s+luận|ket\s+luan)\s*[*_`]*\s*[:\-–—]\s*[*_`]*\s*(.+)$/iu;
const REASON_FIELD_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:vì\s+sao|vi\s+sao|lý\s+do|ly\s+do)[^:\-–—\r\n]{0,24}[:\-–—]\s*(.*)$/iu;
const NEXT_FIELD_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:(?:prompt\s*\/\s*)?(?:giải\s*pháp|giai\s*phap|solution)(?:\s+delta)?|prompt(?:\s+delta)?|delta|bước\s+tiếp(?:\s+theo)?|buoc\s+tiep(?:\s+theo)?|hành\s+động|hanh\s+dong|chỉnh\s+sửa|chinh\s+sua|cần\s+chỉnh|can\s+chinh)[^:\-–—\r\n]{0,24}(?::|\s[-–—])\s*(.*)$/iu;
const WAIT_APPROVAL_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:chờ\s+duyệt|cho\s+duyet)(?![\p{L}\p{N}_])/iu;
const MATCH_SCORE_FIELD_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:điểm\s+khớp|diem\s+khop)[^:\-–—\r\n]{0,24}[:\-–—]\s*(.*)$/iu;
const OCCLUSION_FIELD_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:giải\s+trình\s+góc\s+nhìn|giai\s+trinh\s+goc\s+nhin)[^:\-–—\r\n]{0,24}[:\-–—]\s*(.*)$/iu;
const FAULT_TRACE_FIELD_RE = /^(?:(?:#{1,6}|\d+\.|[-*+])\s*)?[*_`]*\s*(?:trace\s+gốc\s+lỗi|trace\s+goc\s+loi)[^:\-–—\r\n]{0,24}[:\-–—]\s*(.*)$/iu;

function isQcFieldHeader(line) {
  return VERDICT_LINE_RE.test(line) ||
    REASON_FIELD_RE.test(line) ||
    NEXT_FIELD_RE.test(line) ||
    WAIT_APPROVAL_RE.test(line) ||
    MATCH_SCORE_FIELD_RE.test(line) ||
    OCCLUSION_FIELD_RE.test(line) ||
    FAULT_TRACE_FIELD_RE.test(line);
}

function parseQcVerdict(nfcLine, rawRhs) {
  const trimmed = rawRhs.trim().replace(/^[`*_[\]]+|[`*_[\]]+$/g, '').trim();
  const rhs = trimmed.replace(/[*`]+/g, '').replace(/(?<=\p{L})_(?=\s|$|[(\[,;:.—–-])/gu, '').trim();
  if (!rhs) return null;
  if (/^(?:cần\s+chỉnh|can\s+chinh)(?![\p{L}\p{N}_])/iu.test(rhs)) return 'NEEDS_REVISION';
  if (/^sai(?![\p{L}\p{N}_])/iu.test(rhs)) return 'FAIL';
  if (/^(?:không|khong|chưa|chua|not)(?![\p{L}\p{N}_])/iu.test(rhs)) return null;
  if (/^(?:đúng)(?:\s*$|(?=\s*[(\[,;:.—–-]))/iu.test(rhs)) return 'PASS';
  const isUnaccentedLine = !/[\u00C0-\u024F\u1E00-\u1EFF]/u.test(nfcLine);
  if (isUnaccentedLine && /^DUNG(?:\s*$|(?=\s*[(\[,;:.—–-]))/u.test(rhs)) return 'PASS';
  return null;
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
  let hasMatchScoreLine = false;
  let hasOcclusionLine = false;
  let hasFaultTraceLine = false;
  if (!fs.existsSync(mdPath) || !fs.statSync(mdPath).isFile()) {
    errors.push(`QC markdown file missing: ${mdPath}`);
  } else {
    const rawMd = fs.readFileSync(mdPath, 'utf8').replace(/^\uFEFF/, '');
    const nonEmpty = rawMd.split(/\r?\n/).map(l => l.trim().normalize('NFC')).filter(Boolean);
    lineCount = nonEmpty.length;
    if (lineCount < 5 || lineCount > 12) {
      errors.push(`QC markdown must contain 5-12 non-empty lines (found ${lineCount}).`);
    }

    let verdictLineIdx = -1;
    let reasonLineIdx = -1;
    let nextLineIdx = -1;
    for (let i = 0; i < nonEmpty.length; i++) {
      const line = nonEmpty[i];
      const msMatch = line.match(MATCH_SCORE_FIELD_RE);
      if (msMatch && msMatch[1].replace(/[*_`]+/g, '').trim().length > 0) {
        hasMatchScoreLine = true;
      }
      const occMatch = line.match(OCCLUSION_FIELD_RE);
      if (occMatch && occMatch[1].replace(/[*_`]+/g, '').trim().length > 0) {
        hasOcclusionLine = true;
      }
      const ftMatch = line.match(FAULT_TRACE_FIELD_RE);
      if (ftMatch && ftMatch[1].replace(/[*_`]+/g, '').trim().length > 0) {
        hasFaultTraceLine = true;
      }
      const vMatch = line.match(VERDICT_LINE_RE);
      if (vMatch) {
        if (verdictLineIdx < 0) {
          verdictLineIdx = i;
          verdict = parseQcVerdict(line, vMatch[1]);
        }
        continue;
      }
      const rMatch = line.match(REASON_FIELD_RE);
      if (rMatch) {
        const val = rMatch[1].replace(/[*_`]+/g, '').trim();
        const hasNextBody = i + 1 < nonEmpty.length && !isQcFieldHeader(nonEmpty[i + 1]);
        if (reasonLineIdx < 0 && (val.length > 0 || hasNextBody)) {
          reasonLineIdx = i;
        }
        continue;
      }
      const nMatch = line.match(NEXT_FIELD_RE);
      if (nMatch) {
        const val = nMatch[1].replace(/[*_`]+/g, '').trim();
        const hasNextBody = i + 1 < nonEmpty.length && !isQcFieldHeader(nonEmpty[i + 1]);
        if (nextLineIdx < 0 && (val.length > 0 || hasNextBody)) {
          nextLineIdx = i;
        }
        continue;
      }
      if (WAIT_APPROVAL_RE.test(line) && nextLineIdx < 0) {
        nextLineIdx = i;
      }
    }

    if (verdictLineIdx < 0 || !verdict) {
      errors.push('QC markdown missing valid verdict field (Kết luận: ĐÚNG | SAI | CẦN CHỈNH).');
    }
    if (reasonLineIdx < 0) {
      errors.push('QC markdown missing reason field (Vì sao / Lý do).');
    }
    if (nextLineIdx < 0) {
      errors.push('QC markdown missing next/delta field (Prompt/Solution Delta / Bước tiếp / Hành động / Chỉnh sửa / CHỜ DUYỆT).');
    }
  }

  return {
    ok: errors.length === 0,
    verdict,
    lineCount,
    hasMatchScoreLine,
    hasOcclusionLine,
    hasFaultTraceLine,
    mdPath,
    imagePath,
    imageInfo,
    errors
  };
}
