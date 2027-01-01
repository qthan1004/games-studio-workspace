#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  detectDispatchMetaFromPayload,
  getPlanCouncilDir,
  getPlanCouncilReceiptPath,
  getStepGateReceiptPath,
  getStepGateSlug,
  readStepGateReceipt,
  recordPlanCouncilSession,
  resolveWorkspace,
  sanitizePlanCouncilReceiptId,
  verifyPlanCouncilSession
} from './lib/studio-gates.mjs';

const VALID_GATES = new Set(['G1', 'G2', 'G3']);
const VALID_VERDICTS = new Set(['APPROVE', 'REVISE', 'NEEDS_RESEARCH']);

const USAGE = `Usage:
  node plan-council.mjs record-session --conversation-id <id> --transcript <path> [--json]
  node plan-council.mjs approve [--asset-dir <dir> --piece <piece> --gate <G1|G2|G3>] [--scope <slug> --step <step>] [--receipt-id <id>] --plan-session <convId> --council "<convId>:<seat>:<APPROVE|REVISE|NEEDS_RESEARCH>[,...]" --guide-ref "<relPath[#sec][@ver]>" --separation "<text>" --downstream "<text>" [--prev-part-sha256 <sha>] [--plan-summary "<text>"] [--json]
  node plan-council.mjs status [--receipt-id <id>] [--asset-dir <dir> --piece <piece> --gate <G1|G2|G3>] [--json]
`;

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function outputAndExit(payload, exitCode, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } else {
    if (payload.errors?.length) {
      for (const e of payload.errors) process.stdout.write(`ERROR: ${e}\n`);
    }
    const label = payload.command === 'status'
      ? `plan-council status: exists=${payload.exists}${payload.status ? ' status=' + payload.status : ''}`
      : `plan-council [${payload.command || 'cli'}]: ${payload.status || (payload.ok ? 'OK' : 'FAIL')}`;
    process.stdout.write(label + '\n');
  }
  process.exit(exitCode);
}

function resolveAssetDir(ws, rawDir) {
  const clean = String(rawDir || '').trim();
  if (!clean) return '';
  if (path.isAbsolute(clean)) return path.resolve(clean);
  const fromCwd = path.resolve(process.cwd(), clean);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromWs = path.resolve(ws, clean);
  if (fs.existsSync(fromWs)) return fromWs;
  return fromCwd;
}

function resolveGuideFile(ws, assetDir, rawRef) {
  const ref = String(rawRef || '').trim();
  if (!ref) return null;
  const filePart = ref.replace(/#.*$/, '').replace(/@[^/\\]*$/, '').trim();
  if (!filePart) return null;
  const candidates = path.isAbsolute(filePart)
    ? [path.resolve(filePart)]
    : [
        path.resolve(ws, filePart),
        path.resolve(process.cwd(), filePart),
        ...(assetDir ? [path.resolve(assetDir, filePart)] : [])
      ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
    } catch { /* try next candidate */ }
  }
  return null;
}

function findLatestPrevPassingPart(stepReceipt, currentPiece) {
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

const { values, positionals } = parseArgs({
  options: {
    'conversation-id': { type: 'string' },
    transcript: { type: 'string' },
    'asset-dir': { type: 'string' },
    asset: { type: 'string' },
    piece: { type: 'string' },
    gate: { type: 'string' },
    scope: { type: 'string' },
    step: { type: 'string' },
    'receipt-id': { type: 'string' },
    'plan-session': { type: 'string' },
    council: { type: 'string' },
    'guide-ref': { type: 'string' },
    separation: { type: 'string' },
    downstream: { type: 'string' },
    'prev-part-sha256': { type: 'string' },
    'plan-summary': { type: 'string' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help || positionals.length === 0) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const command = String(positionals[0] || '').toLowerCase();
const asJson = Boolean(values.json);
const ws = resolveWorkspace();

if (!['record-session', 'approve', 'status'].includes(command)) {
  outputAndExit({ ok: false, command, status: 'ERROR', errors: [`Unknown subcommand '${command}'. Expected record-session, approve, or status.`] }, 2, asJson);
}

if (command === 'record-session') {
  const convId = String(values['conversation-id'] || '').trim();
  const transcriptRaw = String(values.transcript || '').trim();
  if (!convId || !transcriptRaw) {
    outputAndExit({ ok: false, command, status: 'ERROR', errors: ['record-session requires --conversation-id <id> and --transcript <path>.'] }, 2, asJson);
  }
  const transcriptPath = path.isAbsolute(transcriptRaw)
    ? path.resolve(transcriptRaw)
    : path.resolve(process.cwd(), transcriptRaw);
  if (!fs.existsSync(transcriptPath) || !fs.statSync(transcriptPath).isFile()) {
    outputAndExit({ ok: false, command, status: 'REJECTED', errors: [`Transcript file not found: ${transcriptRaw}`] }, 1, asJson);
  }
  const meta = detectDispatchMetaFromPayload({ transcriptPath, cwd: process.cwd() });
  if (meta.dispatchStage !== 'PLAN' && meta.dispatchStage !== 'COUNCIL_REVIEW') {
    outputAndExit({
      ok: false,
      command,
      status: 'REJECTED',
      errors: [`Transcript DISPATCH_STAGE '${meta.dispatchStage || 'none'}' must be PLAN or COUNCIL_REVIEW.`]
    }, 1, asJson);
  }
  const saved = recordPlanCouncilSession(ws, {
    conversationId: convId,
    role: meta.role,
    dispatchStage: meta.dispatchStage,
    councilSeat: meta.councilSeat
  });
  outputAndExit({
    ok: true,
    command,
    status: 'RECORDED',
    conversationId: convId,
    role: meta.role,
    dispatchStage: meta.dispatchStage,
    councilSeat: saved?.record?.councilSeat || '',
    sessionPath: saved?.sessionPath || ''
  }, 0, asJson);
}

if (command === 'status') {
  const assetDirRaw = values['asset-dir'] || values.asset || '';
  const assetDir = assetDirRaw ? resolveAssetDir(ws, assetDirRaw) : '';
  const piece = String(values.piece || '').trim();
  const gate = String(values.gate || '').trim().toUpperCase();
  const scope = String(values.scope || '').trim();
  const step = String(values.step || '').trim();

  let receiptId = '';
  if (values['receipt-id']) {
    receiptId = sanitizePlanCouncilReceiptId(values['receipt-id']);
  } else if (assetDir && piece && gate) {
    receiptId = sanitizePlanCouncilReceiptId(`${getStepGateSlug(ws, assetDir)}-${piece}-${gate}`);
  } else if (scope && step) {
    receiptId = sanitizePlanCouncilReceiptId(`${scope}-${step}`);
  }

  if (!receiptId) {
    const dir = getPlanCouncilDir(ws);
    const receipts = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter(f => f.startsWith('receipt-') && f.endsWith('.json')).sort()
      : [];
    outputAndExit({ ok: true, command, exists: receipts.length > 0, count: receipts.length, receipts }, 0, asJson);
  }

  const receiptPath = getPlanCouncilReceiptPath(ws, receiptId);
  if (!fs.existsSync(receiptPath)) {
    outputAndExit({ ok: true, command, exists: false, receiptId, receiptPath }, 0, asJson);
  }
  try {
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    outputAndExit({ ok: true, command, exists: true, receiptId, receiptPath, ...receipt }, 0, asJson);
  } catch (err) {
    outputAndExit({ ok: false, command, exists: true, receiptId, receiptPath, status: 'ERROR', errors: [`Invalid receipt JSON: ${err.message}`] }, 1, asJson);
  }
}

// Handle 'approve' subcommand.
const assetDirRaw = values['asset-dir'] || values.asset || '';
const assetDir = assetDirRaw ? resolveAssetDir(ws, assetDirRaw) : '';
const stepReceipt = assetDir ? readStepGateReceipt(ws, assetDir) : null;
const piece = String(values.piece || stepReceipt?.activePiece || '').trim();
const gate = String(values.gate || '').trim().toUpperCase();
const scope = String(values.scope || '').trim();
const step = String(values.step || '').trim();
const planSession = String(values['plan-session'] || '').trim();
const councilRaw = String(values.council || '').trim();
const guideRef = String(values['guide-ref'] || '').trim();
const separation = String(values.separation || '').trim();
const downstream = String(values.downstream || '').trim();
const planSummary = String(values['plan-summary'] || '').trim();
const providedPrevSha = String(values['prev-part-sha256'] || '').trim().toLowerCase();

const errors = [];

if (assetDir) {
  if (!piece) errors.push('approve with --asset-dir requires --piece <piece>.');
  if (!VALID_GATES.has(gate)) errors.push(`approve with --asset-dir requires --gate G1|G2|G3 (got '${values.gate || ''}').`);
} else if (!values['receipt-id'] && !(scope && step)) {
  errors.push('approve requires (--asset-dir --piece --gate), (--scope --step), or --receipt-id.');
}

if (!planSession) {
  errors.push('PROVENANCE_MISSING_PLAN_SESSION: --plan-session <convId> is required.');
} else {
  const planCheck = verifyPlanCouncilSession(ws, planSession, 'PLAN');
  if (!planCheck.ok) {
    errors.push(`PROVENANCE_MISSING_PLAN_SESSION: ${planCheck.reason}`);
  }
}

const councilItems = councilRaw.split(',').map(s => s.trim()).filter(Boolean);
const minSeats = assetDir ? 2 : 1;
if (councilItems.length < minSeats) {
  errors.push(`INSUFFICIENT_COUNCIL_SEATS: requires >= ${minSeats} council review(s), got ${councilItems.length}.`);
}

const producerConvId = String(process.env.STUDIO_CONVERSATION_ID || '').trim();
const seenCouncilConvs = new Set();
const councilReviews = [];

for (let i = 0; i < councilItems.length; i++) {
  const rawEntry = councilItems[i];
  const parts = rawEntry.split(':');
  if (parts.length < 3) {
    errors.push(`INVALID_COUNCIL_ENTRY: '${rawEntry}' must use format <convId>:<seat>:<APPROVE|REVISE|NEEDS_RESEARCH>.`);
    continue;
  }
  const convId = parts[0].trim();
  const verdict = parts[parts.length - 1].trim().toUpperCase();
  const seat = parts.slice(1, -1).join(':').trim();
  if (!convId || !seat || !VALID_VERDICTS.has(verdict)) {
    errors.push(`INVALID_COUNCIL_ENTRY: '${rawEntry}' requires non-empty convId, seat, and verdict in APPROVE|REVISE|NEEDS_RESEARCH.`);
    continue;
  }

  const councilCheck = verifyPlanCouncilSession(ws, convId, 'COUNCIL_REVIEW');
  if (!councilCheck.ok) {
    errors.push(`PROVENANCE_MISSING_COUNCIL_SESSION: seat '${seat}' (${convId}) — ${councilCheck.reason}`);
  }
  if (planSession && convId === planSession) {
    errors.push(`COUNCIL_AUTHOR_COLLISION: council session '${convId}' matches planSession '${planSession}'.`);
  }
  if (producerConvId && convId === producerConvId) {
    errors.push(`COUNCIL_PRODUCER_COLLISION: council session '${convId}' matches Producer STUDIO_CONVERSATION_ID.`);
  }
  if (seenCouncilConvs.has(convId)) {
    errors.push(`DUPLICATE_COUNCIL_SESSION: council session '${convId}' cannot be reused across multiple seats.`);
  } else {
    seenCouncilConvs.add(convId);
  }
  if (verdict !== 'APPROVE') {
    errors.push(`COUNCIL_BLOCKER_UNRESOLVED: seat '${seat}' returned '${verdict}' (all seats must APPROVE).`);
  }

  councilReviews.push({
    conversationId: convId,
    seat,
    verdict,
    role: councilCheck.meta?.role || ''
  });
}

let resolvedGuidePath = null;
let guideSha256 = null;
if (!guideRef) {
  errors.push('GUIDE_REF_NOT_FOUND: --guide-ref "<relPath[#section][@ver]>" is required.');
} else {
  resolvedGuidePath = resolveGuideFile(ws, assetDir, guideRef);
  if (!resolvedGuidePath) {
    errors.push(`GUIDE_REF_NOT_FOUND: guide file could not be resolved from '${guideRef}'.`);
  } else {
    guideSha256 = sha256File(resolvedGuidePath);
  }
}

if (separation.replace(/\s+/g, '').length < 12) {
  errors.push('MISSING_OR_SHORT_SEPARATION: --separation requires >= 12 non-whitespace characters.');
}
if (downstream.replace(/\s+/g, '').length < 12) {
  errors.push('MISSING_OR_SHORT_DOWNSTREAM: --downstream requires >= 12 non-whitespace characters.');
}

let prevPart = null;
if (assetDir && stepReceipt) {
  prevPart = findLatestPrevPassingPart(stepReceipt, piece);
  if (prevPart && providedPrevSha !== prevPart.targetSha256) {
    errors.push(
      `MISSING_OR_STALE_PREV_PART_HANDOFF: previous passing part '${prevPart.piece}' (${prevPart.gate}) has targetSha256 '${prevPart.targetSha256}', got '${providedPrevSha || 'missing'}'.`
    );
  }
}

if (errors.length > 0) {
  outputAndExit({ ok: false, command, status: 'REJECTED', errors }, 1, asJson);
}

const rawReceiptId = values['receipt-id']
  ? values['receipt-id']
  : (assetDir ? `${getStepGateSlug(ws, assetDir)}-${piece}-${gate}` : `${scope}-${step}`);
const receiptId = sanitizePlanCouncilReceiptId(rawReceiptId);
const receiptPath = getPlanCouncilReceiptPath(ws, receiptId);
const ts = new Date().toISOString();

const receipt = {
  version: 1,
  status: 'APPROVED',
  receiptId,
  assetDir: assetDir || null,
  piece: piece || null,
  gate: gate || null,
  scope: scope || null,
  step: step || null,
  planSession,
  councilReviews,
  guideRef,
  guidePath: resolvedGuidePath,
  guideSha256,
  separation,
  downstream,
  planSummary,
  prevPartSha256: providedPrevSha || null,
  prevPartRef: prevPart ? { piece: prevPart.piece, gate: prevPart.gate } : null,
  ts
};

fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', 'utf8');

if (assetDir && piece && gate) {
  const stepReceiptPath = getStepGateReceiptPath(ws, assetDir);
  const updatedStep = stepReceipt && typeof stepReceipt === 'object'
    ? stepReceipt
    : {
        version: 1,
        slug: getStepGateSlug(ws, assetDir),
        assetDir,
        workflow: '',
        activePiece: piece,
        status: 'INIT',
        updatedAt: ts,
        gates: {},
        pieces: {}
      };
  updatedStep.planAudits = updatedStep.planAudits || {};
  updatedStep.planAudits[`${piece}:${gate}`] = {
    receiptId,
    status: 'APPROVED',
    planSession,
    councilCount: councilReviews.length,
    guideRef,
    guideSha256,
    prevPartSha256: providedPrevSha || null,
    ts
  };
  updatedStep.updatedAt = ts;
  fs.mkdirSync(path.dirname(stepReceiptPath), { recursive: true });
  fs.writeFileSync(stepReceiptPath, JSON.stringify(updatedStep, null, 2) + '\n', 'utf8');
}

outputAndExit({
  ok: true,
  command,
  status: 'APPROVED',
  receiptId,
  receiptPath,
  assetDir: assetDir || null,
  piece: piece || null,
  gate: gate || null,
  planSession,
  councilCount: councilReviews.length,
  guideRef,
  guideSha256,
  prevPartSha256: providedPrevSha || null,
  ts
}, 0, asJson);
