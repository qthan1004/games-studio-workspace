#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  detectActiveRoleFromPayload,
  findProjectRoot,
  getGitStatusInfo,
  getProjectSlug,
  resolveWorkspace
} from '../tools/lib/studio-gates.mjs';

const WORKER_ROLES = new Set([
  'narrative', 'designer', 'balance', 'level',
  'art-audio', 'art-qa', 'architect', 'engineer', 'research', 'qa'
]);

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function isWorkerSubagent(payload) {
  return Boolean(detectActiveRoleFromPayload(payload, WORKER_ROLES));
}

function extractAssistantText(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (obj.type === 'PLANNER_RESPONSE' || (obj.source === 'MODEL' && String(obj.type || '').toUpperCase() !== 'GENERIC')) {
    if (typeof obj.content === 'string' && obj.content.trim()) return obj.content;
    if (typeof obj.text === 'string' && obj.text.trim()) return obj.text;
  }
  const role = String(obj.role || obj.type || obj.message?.role || '').toLowerCase();
  if (role === 'assistant') {
    const content = obj.content ?? obj.message?.content ?? obj.text;
    if (typeof content === 'string' && content.trim()) return content;
    if (Array.isArray(content)) {
      const joined = content
        .map(part => (typeof part === 'string' ? part : (part?.type === 'text' ? part.text : '')))
        .filter(Boolean)
        .join('\n');
      if (joined.trim()) return joined;
    }
  }
  return '';
}

// Tail-read the last 64 KB of a JSONL transcript to find the final assistant message.
function readLastAssistantFromTranscript(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return '';
  try {
    if (!fs.existsSync(transcriptPath)) return '';
    const stat = fs.statSync(transcriptPath);
    if (!stat.isFile() || stat.size === 0) return '';
    const maxBytes = 65536;
    const start = Math.max(0, stat.size - maxBytes);
    const len = stat.size - start;
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      fs.readSync(fd, buf, 0, len, start);
    } finally {
      fs.closeSync(fd);
    }
    const lines = buf.toString('utf8').split(/\r?\n/);
    if (start > 0 && lines.length > 1) lines.shift();
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const text = extractAssistantText(JSON.parse(line));
        if (text) return text;
      } catch { /* skip partial or non-JSON line */ }
    }
  } catch {
    return '';
  }
  return '';
}

function isAskingDirectorOrAndon(payload) {
  let text = String(payload?.lastResponse || payload?.last_assistant_message || payload?.assistant_message || '');
  if (!text.trim()) {
    text = readLastAssistantFromTranscript(payload?.transcriptPath || payload?.transcript_path || '');
  }
  if (!text.trim()) return false;
  if (/\[ASK_DIRECTOR\]|🚨\s*ANDON/i.test(text)) return true;
  const cleaned = text.replace(/[\s`*_\]\)"']+$/g, '');
  return cleaned.endsWith('?');
}

function hasProtectedChanges(porcelain) {
  if (!porcelain) return false;
  for (const line of porcelain.split('\n')) {
    if (!line.trim()) continue;
    const filePart = line.slice(3).trim().replace(/^"|"$/g, '');
    if (/^(departments\/|data\/|PROJECT\.md$|STYLE_ANCHOR\.md$)/i.test(filePart)) {
      return true;
    }
  }
  return false;
}

function incrementStrike(gateDir, slug, gitStatusHash) {
  const nudgePath = path.join(gateDir, `.nudge-${slug}.json`);
  let state = { gitStatusHash, strikes: 0 };
  if (fs.existsSync(nudgePath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(nudgePath, 'utf8'));
      if (prev.gitStatusHash === gitStatusHash) state.strikes = Number(prev.strikes) || 0;
    } catch { /* reset corrupted counter */ }
  }
  state.strikes += 1;
  fs.mkdirSync(gateDir, { recursive: true });
  fs.writeFileSync(nudgePath, JSON.stringify(state) + '\n', 'utf8');
  return state.strikes;
}

const BLOCKING_STEP_STATUSES = new Set(['ITERATING', 'BLOCKED_NEEDS_RESEARCH', 'RESEARCH_UNLOCKED']);

function isReceiptIterating(receipt) {
  if (!receipt || typeof receipt !== 'object') return false;
  if (BLOCKING_STEP_STATUSES.has(receipt.status)) return true;
  if (Object.values(receipt.gates || {}).some(g => BLOCKING_STEP_STATUSES.has(g?.status))) return true;
  return Object.values(receipt.pieces || {}).some(
    p => BLOCKING_STEP_STATUSES.has(p?.G1?.status) || BLOCKING_STEP_STATUSES.has(p?.G2?.status)
  );
}

function findRecentIteratingStepGate(workspace, cwd) {
  const stepGateDir = path.join(workspace, '.agent-runs', 'step-gates');
  if (!fs.existsSync(stepGateDir)) return null;
  const normCwd = path.resolve(cwd).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const maxAgeMs = 2 * 60 * 60 * 1000;
  const now = Date.now();
  let latest = null;
  for (const entry of fs.readdirSync(stepGateDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name.startsWith('.nudge-')) continue;
    const full = path.join(stepGateDir, entry.name);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (now - stat.mtimeMs > maxAgeMs) continue;
    let receipt;
    try {
      receipt = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      continue;
    }
    if (!isReceiptIterating(receipt) || !receipt?.assetDir) continue;
    const normAsset = path.resolve(receipt.assetDir).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const matchesCwd = normAsset === normCwd ||
      normAsset.startsWith(normCwd + '/') ||
      normCwd.startsWith(normAsset + '/');
    if (!matchesCwd) continue;
    if (!latest || stat.mtimeMs > latest.mtimeMs) {
      latest = { receipt, stepGateDir, mtimeMs: stat.mtimeMs };
    }
  }
  return latest;
}

let raw = '';
const timer = setTimeout(() => respond({ decision: 'allow' }), 4000);
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('error', () => { clearTimeout(timer); respond({ decision: 'allow' }); });
process.stdin.on('end', () => {
  clearTimeout(timer);
  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    if (payload.continuationActive || payload.stop_hook_active) {
      return respond({ decision: 'allow' });
    }
    if (payload.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL') {
      return respond({ decision: 'allow' });
    }
    if (payload.status && !['completed', 'done', 'end_turn'].includes(String(payload.status).toLowerCase())) {
      return respond({ decision: 'allow' });
    }
    if (payload.fullyIdle === false) {
      return respond({ decision: 'allow' });
    }

    const cwd = payload.cwd || process.cwd();
    const workspace = resolveWorkspace();
    const projectRoot = findProjectRoot(cwd);

    if (projectRoot) {
      const registryPath = path.join(projectRoot, 'departments', 'registry.yaml');
      if (fs.existsSync(registryPath)) {
        const regText = fs.readFileSync(registryPath, 'utf8');
        const pathMatches = [...regText.matchAll(/^\s*(?:owner|data_path)\s*:\s*["']?([^"'\r\n#]+)["']?/gm)];
        for (const match of pathMatches) {
          const rel = match[1].trim();
          if (rel && !fs.existsSync(path.join(projectRoot, rel))) {
            return respond({
              decision: 'continue',
              reason: `Full-Chain Sync Guard: departments/registry.yaml points to missing path '${rel}'. Reconcile registry.yaml and MOC.md before finishing.`
            });
          }
        }
      }
    }

    if (isWorkerSubagent(payload) || isAskingDirectorOrAndon(payload)) {
      return respond({ decision: 'allow' });
    }

    if (projectRoot) {
      const gitInfo = getGitStatusInfo(projectRoot);
      if (gitInfo.isGit && hasProtectedChanges(gitInfo.porcelain)) {
        const gateDir = path.join(workspace, '.agent-runs', 'producer-gate');
        const slug = getProjectSlug(projectRoot);
        const receiptPath = path.join(gateDir, `${slug}.json`);
        let hasValidReceipt = false;
        if (fs.existsSync(receiptPath)) {
          try {
            const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
            if (receipt.ok === true && receipt.gitStatusHash === gitInfo.hash) {
              hasValidReceipt = true;
            }
          } catch { /* treat invalid receipt as missing */ }
        }
        if (!hasValidReceipt) {
          const strikes = incrementStrike(gateDir, slug, gitInfo.hash);
          if (strikes < 3) {
            return respond({
              decision: 'continue',
              reason: `Producer Gate: modified departments/, data/, PROJECT.md, or STYLE_ANCHOR.md without a matching producer-reducer.mjs receipt for '${slug}' (strike ${strikes}/2). Run producer-reducer.mjs audit or end with a '?' question for the Director.`
            });
          }
        }
      }
    }

    const iterating = findRecentIteratingStepGate(workspace, cwd);
    if (iterating) {
      const slug = iterating.receipt.slug || 'step';
      const fingerprint = `${iterating.receipt.updatedAt || iterating.mtimeMs}:${iterating.receipt.status}`;
      const strikes = incrementStrike(iterating.stepGateDir, `step-${slug}`, fingerprint);
      if (strikes < 3) {
        return respond({
          decision: 'continue',
          reason: `Step Gate Guard: asset '${iterating.receipt.assetDir}' has an unresolved ${iterating.receipt.status || 'ITERATING'} step-gate receipt (strike ${strikes}/2). Resolve step-gate.mjs or end with '?' / 🚨 Andon to ask the Director.`
        });
      }
    }

    return respond({ decision: 'allow' });
  } catch {
    return respond({ decision: 'allow' });
  }
});
