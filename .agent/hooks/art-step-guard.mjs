#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { readStepGateReceipt, resolveWorkspace } from '../tools/lib/studio-gates.mjs';

const SAFE_WORKING_SUBDIR_RE = /\/(?:parts|generators|sculpt|reference_fit|proof|qc_evidence)(?:\/|$)/i;
const ASSETS_SOURCE_GATE_RE = /(.*\/assets_source\/[^/]+\/[^/]+)\/(?:(?:3d|2d)\/)?(?:assembled|showcase)(?:\/|$)/i;
const ARTIST_LAB_GATE_RE = /(.*\/Artist-lab\/.+?)\/(?:(?:3d|2d)\/)?(?:assembled|showcase)(?:\/|$)/i;
const LEGACY_LAB_EXEMPT_RE = /\/Osterra-Artist-Workflow-Lab\/(?:bench_0[1-7][^/]*|_smoke_outputs|_legacy_diagnostics)(?:\/|$)/i;
const GATE_TOOL_CMD_RE = /^\s*node\s+[^;|&>]*\b(?:step-gate|dept-gate|check-modular-assembly|run_lab_selftest)\.mjs\b[^;|&>]*$/i;

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function extractCommandPaths(cmd) {
  const candidates = new Set();
  for (const m of cmd.matchAll(/"([^"]+)"|'([^']+)'/g)) {
    const val = (m[1] ?? m[2] ?? '').trim();
    if (val) candidates.add(val);
  }
  for (const rawTok of cmd.split(/\s+/)) {
    const tok = rawTok.replace(/^["'`(<>=,;]+|["'`)>,;]+$/g, '');
    if (!tok) continue;
    candidates.add(tok);
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0 && eqIdx < tok.length - 1) {
      candidates.add(tok.slice(eqIdx + 1).replace(/^["']|["']$/g, ''));
    }
  }
  return [...candidates].filter(c => /(?:assembled|showcase)/i.test(c));
}

function findGatedAssetDir(normPath) {
  const mSource = normPath.match(ASSETS_SOURCE_GATE_RE);
  if (mSource) {
    const relAfterSource = normPath.slice(mSource[1].length);
    if (SAFE_WORKING_SUBDIR_RE.test(relAfterSource)) return null;
    return { assetDir: mSource[1], isUnderAssetsSource: true };
  }
  const mLab = normPath.match(ARTIST_LAB_GATE_RE);
  if (mLab) {
    const labMarker = normPath.toLowerCase().indexOf('/artist-lab/');
    const relAfterLab = labMarker >= 0 ? normPath.slice(labMarker + '/artist-lab'.length) : normPath;
    if (SAFE_WORKING_SUBDIR_RE.test(relAfterLab)) return null;
    return { assetDir: mLab[1], isUnderAssetsSource: false };
  }
  return null;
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
    const args = payload?.toolCall?.args || payload?.tool_input || {};
    const cwd = payload?.cwd || process.cwd();
    const workspace = resolveWorkspace();

    const targets = [];
    const fileTarget = args.Path || args.TargetFile || args.file_path || args.target_file || args.path || '';
    if (typeof fileTarget === 'string' && fileTarget.trim()) {
      targets.push(fileTarget.trim());
    }
    const cmdLine = args.CommandLine || args.command || '';
    if (typeof cmdLine === 'string' && cmdLine.trim()) {
      if (GATE_TOOL_CMD_RE.test(cmdLine)) {
        return respond({ decision: 'allow' });
      }
      targets.push(...extractCommandPaths(cmdLine));
    }

    for (const candidate of targets) {
      const absPath = path.resolve(cwd, candidate);
      const normPath = absPath.replace(/\\/g, '/');
      const match = findGatedAssetDir(normPath);
      if (!match) continue;

      const receipt = readStepGateReceipt(workspace, match.assetDir);
      if (LEGACY_LAB_EXEMPT_RE.test(normPath) && !receipt) {
        continue;
      }

      const isActive = Boolean(receipt) ||
        match.isUnderAssetsSource ||
        fs.existsSync(path.join(match.assetDir, 'assembly_graph.json')) ||
        fs.existsSync(path.join(match.assetDir, 'qc_evidence'));

      if (!isActive) continue;

      const g0 = receipt?.gates?.G0?.status || 'MISSING';
      const g1 = receipt?.gates?.G1?.status || 'MISSING';
      if (g0 !== 'PASS' || g1 !== 'PASS') {
        return respond({
          decision: 'deny',
          reason: `Art Step Guard: blocked write/export into assembled/ or showcase/ for '${match.assetDir}' until step-gate.mjs G0 and G1 both PASS (current G0=${g0}, G1=${g1}).`
        });
      }
    }

    return respond({ decision: 'allow' });
  } catch {
    return respond({ decision: 'allow' });
  }
});
