#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { readStepGateReceipt, resolveWorkspace } from '../tools/lib/studio-gates.mjs';

const SAFE_WORKING_SUBDIRS = new Set(['parts', 'generators', 'sculpt', 'reference_fit', 'proof', 'qc_evidence']);
const GATE_SEG_RE = /^(?:assembled|showcase)$/i;
const LAB_EXEMPT_SEG_RE = /^_(?:smoke_outputs|legacy_diagnostics)$/i;
const LAB_EXEMPT_MARKERS = ['.step-gate-exempt', 'run_lab_selftest.mjs'];
const RUNTIME_ASSET_RE = /^(.*?)\/(public\/assets|assets|Content)\/([^/]+)\/([^/]+)\/.+$/i;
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
  return [...candidates].filter(c => /(?:assembled|showcase|(?:^|[\\/])(?:assets|Content)[\\/])/i.test(c));
}

function hasLabExemptAncestor(labRoot, assetDir, relSegments) {
  if (relSegments.some(seg => LAB_EXEMPT_SEG_RE.test(seg))) return true;
  const resolvedRoot = path.resolve(labRoot);
  let cur = path.resolve(assetDir);
  while (true) {
    const rel = path.relative(resolvedRoot, cur);
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) break;
    for (const marker of LAB_EXEMPT_MARKERS) {
      if (fs.existsSync(path.join(cur, marker))) return true;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return false;
}

function findGatedAssetTarget(normPath) {
  const srcMatch = normPath.match(/^(.*\/assets_source\/[^/]+\/[^/]+)\/(.+)$/i);
  if (srcMatch) {
    const assetDir = srcMatch[1];
    const relSegs = srcMatch[2].split('/').filter(Boolean);
    const gateIdx = relSegs.findIndex(seg => GATE_SEG_RE.test(seg));
    if (gateIdx < 0) return null;
    if (relSegs.slice(0, gateIdx).some(seg => SAFE_WORKING_SUBDIRS.has(seg.toLowerCase()))) return null;
    return { kind: 'assets_source', assetDir };
  }

  const labMatch = normPath.match(/^(.*\/Artist-lab)\/(.+)$/i);
  if (labMatch) {
    const labRoot = labMatch[1];
    const relSegs = labMatch[2].split('/').filter(Boolean);
    const gateIdx = relSegs.findIndex(seg => GATE_SEG_RE.test(seg));
    if (gateIdx < 1) return null;
    const prefixSegs = relSegs.slice(0, gateIdx);
    if (prefixSegs.some(seg => SAFE_WORKING_SUBDIRS.has(seg.toLowerCase()))) return null;
    const assetEndIdx = (gateIdx >= 2 && /^(?:2d|3d)$/i.test(relSegs[gateIdx - 1])) ? gateIdx - 1 : gateIdx;
    const assetDir = `${labRoot}/${relSegs.slice(0, assetEndIdx).join('/')}`;
    return { kind: 'artist_lab', labRoot, assetDir, prefixSegs };
  }

  if (/\/(?:assets_source|node_modules|dist|\.git)\//i.test(normPath)) return null;
  const rtMatch = normPath.match(RUNTIME_ASSET_RE);
  if (rtMatch) {
    const root = rtMatch[1] || '';
    const runtimeBase = rtMatch[2];
    const category = rtMatch[3];
    const id = rtMatch[4];
    return {
      kind: 'runtime_export',
      assetDir: `${root}/assets_source/${category}/${id}`,
      fallbackDir: `${root}/${runtimeBase}/${category}/${id}`
    };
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
      const match = findGatedAssetTarget(normPath);
      if (!match) continue;

      let receipt = readStepGateReceipt(workspace, match.assetDir);
      if (!receipt && match.fallbackDir) {
        receipt = readStepGateReceipt(workspace, match.fallbackDir);
      }

      if (match.kind === 'artist_lab' && !receipt && hasLabExemptAncestor(match.labRoot, match.assetDir, match.prefixSegs)) {
        continue;
      }

      const g0 = receipt?.gates?.G0?.status || 'MISSING';
      const g1 = receipt?.gates?.G1?.status || 'MISSING';
      if (g0 !== 'PASS' || g1 !== 'PASS') {
        const scope = match.kind === 'runtime_export' ? 'runtime export' : 'assembled/ or showcase/';
        return respond({
          decision: 'deny',
          reason: `Art Step Guard: blocked ${scope} write for '${match.assetDir}' until step-gate.mjs G0 and G1 both PASS (current G0=${g0}, G1=${g1}).`
        });
      }
    }

    return respond({ decision: 'allow' });
  } catch {
    return respond({ decision: 'allow' });
  }
});
