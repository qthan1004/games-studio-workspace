#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  findProjectRoot,
  getGitStatusInfo,
  getProjectSlug,
  resolveWorkspace
} from '../tools/lib/studio-gates.mjs';

const WORKER_ROLES = new Set([
  'narrative', 'designer', 'balance', 'level',
  'art-audio', 'architect', 'engineer', 'research', 'qa'
]);

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function isWorkerSubagent(payload) {
  const envRole = (process.env.STUDIO_ROLE || '').trim().toLowerCase();
  if (WORKER_ROLES.has(envRole)) return true;
  const promptText = String(payload?.lastUserInput || payload?.prompt || '');
  const m = promptText.match(/^\s*ROLE\s*:\s*([a-z-]+)\b/im);
  return Boolean(m && WORKER_ROLES.has(m[1].toLowerCase()));
}

function isAskingDirectorOrAndon(payload) {
  const text = String(payload?.lastResponse || payload?.last_assistant_message || payload?.assistant_message || '');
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

    const projectRoot = findProjectRoot(payload.cwd || process.cwd());
    if (!projectRoot) return respond({ decision: 'allow' });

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

    if (isWorkerSubagent(payload) || isAskingDirectorOrAndon(payload)) {
      return respond({ decision: 'allow' });
    }

    const gitInfo = getGitStatusInfo(projectRoot);
    if (!gitInfo.isGit || !hasProtectedChanges(gitInfo.porcelain)) {
      return respond({ decision: 'allow' });
    }

    const workspace = resolveWorkspace();
    const gateDir = path.join(workspace, '.agent-runs', 'producer-gate');
    const slug = getProjectSlug(projectRoot);
    const receiptPath = path.join(gateDir, `${slug}.json`);
    if (fs.existsSync(receiptPath)) {
      try {
        const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
        if (receipt.ok === true && receipt.gitStatusHash === gitInfo.hash) {
          return respond({ decision: 'allow' });
        }
      } catch { /* treat invalid receipt as missing */ }
    }

    const strikes = incrementStrike(gateDir, slug, gitInfo.hash);
    if (strikes >= 3) {
      return respond({ decision: 'allow' });
    }

    return respond({
      decision: 'continue',
      reason: `Producer Gate: modified departments/, data/, PROJECT.md, or STYLE_ANCHOR.md without a matching producer-reducer.mjs receipt for '${slug}' (strike ${strikes}/2). Run producer-reducer.mjs audit or end with a '?' question for the Director.`
    });
  } catch {
    return respond({ decision: 'allow' });
  }
});
