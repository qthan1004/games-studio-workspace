#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  detectDispatchMetaFromPayload,
  extractConversationIdFromPayload,
  readStepGateReceipt,
  recordPlanCouncilSession,
  resolveWorkspace
} from '../tools/lib/studio-gates.mjs';

const SAFE_WORKING_SUBDIRS = new Set(['parts', 'generators', 'sculpt', 'reference_fit', 'proof', 'qc_evidence']);
const GATE_SEG_RE = /^(?:assembled|showcase)$/i;
const LAB_EXEMPT_SEG_RE = /^_(?:smoke_outputs|legacy_diagnostics)$/i;
const LAB_EXEMPT_MARKERS = ['.step-gate-exempt', 'run_lab_selftest.mjs'];
const VISUAL_ART_EXT_RE = /\.(?:glb|gltf|fbx|vrm|obj|png|webp|jpg|jpeg)$/i;
const ART_CATEGORIES = new Set([
  'weapons', 'armor', 'props', 'characters', 'creatures',
  'hair', 'sprites', 'portraits', 'icons', 'environment', 'vfx'
]);
const SRC_ASSETS_RE = /(?:^|\/)src\/assets\//i;
const RUNTIME_BASE_RE = /^(.*?)\/(public\/assets|assets|Content)\/([^/]+)\/(.+)$/i;
const SHELL_META_RE = /[\r\n;|&><`]|(?:\$\()/;
const GATE_SCRIPT_RE = /(?:^|\/)\.agent\/tools\/(?:step-gate|dept-gate|check-modular-assembly|art-qa-measure|plan-council)\.mjs$/i;
const PLAN_STAGE_TOOL_RE = /(?:^|\/)\.agent\/tools\/(?:step-gate|plan-council|local-scout)\.mjs$/i;
const QC_EVIDENCE_ARTIFACT_RE = /(^|\/)qc_evidence\/[^/]+\.(?:md|qa\.json)$/i;
const PROTECTED_RUN_STATE_RE = /(^|\/)\.agent-runs\/(?:plan-council|step-gates|art-qa-provenance)(?:\/|$)/i;
const QC_EVIDENCE_DIR_RE = /(?:^|\/)qc_evidence(?:\/|$)/i;
const QC_EVIDENCE_SHELL_RE = /(?:^|[\\/\s"'`(=])qc_evidence(?:[\\/\s"'`)]|$)/i;
const ART_AUDIO_RESTRICTED_SHELL_RE = /(?:^|[\\/\s"'`(=])(?:step-gate\.mjs|plan-council\.mjs|art-qa-measure\.mjs\b.*--out-stem|\.agent-runs[\\/](?:art-qa-provenance|step-gates|plan-council)|qc_evidence)(?:[\\/\s"'`)=,]|$)/i;
const NON_PRODUCER_GATE_BYPASS_RE = /(?:^|[\\/\s"'`(=])(?:(?:step-gate\.mjs\b.*(?:unlock-research|reset-andon|prune-qc|\bcheck\b))|(?:plan-council\.mjs\b.*(?:approve|record-session))|(?:\.agent-runs[\\/](?:art-qa-provenance|step-gates|plan-council)))(?:[\\/\s"'`)=,]|$)/i;
const KNOWN_ROLES = new Set([
  'producer', 'research', 'narrative', 'designer', 'balance',
  'level', 'art-audio', 'art-qa', 'architect', 'engineer', 'qa'
]);
const READ_ONLY_CMDS = new Set(['get-content', 'get-childitem', 'select-string', 'test-path', 'ls', 'cat', 'rg', 'dir']);
const READ_ONLY_GIT_SUBS = new Set(['status', 'diff', 'log', 'show']);

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function tokenizeSimpleCommand(seg) {
  const tokens = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (quote) return null;
  if (cur) tokens.push(cur);
  return tokens;
}

function parseSafeGateToolCommand(cmd) {
  const trimmed = String(cmd || '').trim();
  if (!trimmed || SHELL_META_RE.test(trimmed)) return null;
  const tokens = tokenizeSimpleCommand(trimmed);
  if (!tokens || tokens.length < 2) return null;
  const exe = path.basename(tokens[0]).toLowerCase();
  if (exe !== 'node' && exe !== 'node.exe') return null;
  let idx = 1;
  while (idx < tokens.length && tokens[idx].startsWith('-')) {
    if (tokens[idx] === '--no-warnings') idx++;
    else return null;
  }
  if (idx >= tokens.length) return null;
  const normScript = tokens[idx].replace(/\\/g, '/');
  if (!GATE_SCRIPT_RE.test(normScript)) return null;
  return { scriptName: path.basename(normScript).toLowerCase(), args: tokens.slice(idx + 1) };
}

function getAllFlagValues(args, flagName) {
  const values = [];
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok === flagName) {
      if (i + 1 < args.length) {
        values.push(args[i + 1]);
        i++;
      } else {
        values.push('');
      }
    } else if (tok.startsWith(`${flagName}=`)) {
      values.push(tok.slice(flagName.length + 1));
    }
  }
  return values;
}

function isSafePlanStageToolCommand(cmd) {
  const trimmed = String(cmd || '').trim();
  if (!trimmed || SHELL_META_RE.test(trimmed)) return false;
  const tokens = tokenizeSimpleCommand(trimmed);
  if (!tokens || tokens.length < 2) return false;
  const exe = path.basename(tokens[0]).toLowerCase();
  if (exe !== 'node' && exe !== 'node.exe') return false;
  let idx = 1;
  while (idx < tokens.length && tokens[idx].startsWith('-')) {
    if (tokens[idx] === '--no-warnings') idx++;
    else return false;
  }
  if (idx >= tokens.length) return false;
  const normScript = tokens[idx].replace(/\\/g, '/');
  if (!PLAN_STAGE_TOOL_RE.test(normScript)) return false;
  const scriptName = path.basename(normScript).toLowerCase();
  const sub = String(tokens[idx + 1] || '').toLowerCase();
  if (scriptName === 'local-scout.mjs') return true;
  if (scriptName === 'plan-council.mjs' || scriptName === 'step-gate.mjs') return sub === 'status';
  return false;
}

function evaluateGateToolForRole(parsed, activeRole) {
  const { scriptName, args } = parsed;
  const sub = String(args[0] || '').toLowerCase();
  const isNonProducerRole = Boolean(activeRole && activeRole !== 'producer');
  if (scriptName === 'plan-council.mjs') {
    if (isNonProducerRole) {
      if (sub === 'status') return null;
      return `Art Step Guard: ROLE: ${activeRole} cannot execute plan-council.mjs ${sub || '(unknown)'} (only status is allowed).`;
    }
    return null;
  }
  if (scriptName === 'step-gate.mjs') {
    if (activeRole === 'art-audio') {
      if (sub === 'status') return null;
      if (sub === 'check') {
        const gates = getAllFlagValues(args, '--gate');
        if (gates.length === 1 && gates[0].toUpperCase() === 'G0') return null;
        const detail = gates.length === 0 ? '(missing)' : gates.map(g => g || '(missing)').join(', ');
        return `Art Step Guard: ROLE: art-audio cannot run step-gate.mjs check --gate ${detail} (Author != Judge; only a single --gate G0 is allowed).`;
      }
      if (sub === 'prune-qc' || sub === 'reset-andon' || sub === 'unlock-research') {
        return `Art Step Guard: ROLE: art-audio cannot execute step-gate.mjs ${sub}.`;
      }
      return `Art Step Guard: ROLE: art-audio cannot execute step-gate.mjs ${sub || '(unknown)'}.`;
    }
    if (isNonProducerRole) {
      if (sub === 'status') return null;
      return `Art Step Guard: ROLE: ${activeRole} cannot execute step-gate.mjs ${sub || '(unknown)'}; Producer runs step-gate.mjs.`;
    }
    return null;
  }
  if (scriptName === 'art-qa-measure.mjs') {
    const hasOutStem = args.some(t => /^--out-stem(?:=|$)/i.test(t));
    if (activeRole === 'art-audio' && hasOutStem) {
      return 'Art Step Guard: ROLE: art-audio cannot pass --out-stem to art-qa-measure.mjs (writes qc_evidence/).';
    }
    return null;
  }
  return null;
}

function isSafeReadOnlyCommand(cmd) {
  const trimmed = String(cmd || '').trim();
  if (!trimmed || SHELL_META_RE.test(trimmed)) return false;
  const tokens = tokenizeSimpleCommand(trimmed);
  if (!tokens || tokens.length === 0) return false;
  const bin = path.basename(tokens[0]).toLowerCase().replace(/\.exe$/, '');
  if (bin === 'git') {
    let idx = 1;
    while (idx < tokens.length && tokens[idx].startsWith('-')) {
      const flag = tokens[idx];
      if (flag === '--no-pager' || flag === '--literal-pathspecs' || /^--(?:git-dir|work-tree)=/i.test(flag)) {
        idx++;
      } else if (flag === '-C' && idx + 1 < tokens.length) {
        idx += 2;
      } else {
        return false;
      }
    }
    const sub = (tokens[idx] || '').toLowerCase();
    if (!READ_ONLY_GIT_SUBS.has(sub)) return false;
    return !tokens.slice(idx + 1).some(t => /^--output(?:=|$)/i.test(t));
  }
  if (READ_ONLY_CMDS.has(bin)) {
    if (bin === 'rg' && tokens.slice(1).some(t => /^--pre(?:-glob)?(?:=|$)/i.test(t))) return false;
    return true;
  }
  return false;
}

function splitCommandSegments(cmd) {
  const segments = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '\r' || ch === '\n' || ch === ';') {
      if (cur.trim()) segments.push(cur.trim());
      cur = '';
      continue;
    }
    if ((ch === '&' && cmd[i + 1] === '&') || (ch === '|' && cmd[i + 1] === '|')) {
      if (cur.trim()) segments.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) segments.push(cur.trim());
  return segments;
}

function extractSegmentPaths(seg) {
  const candidates = new Set();
  for (const m of seg.matchAll(/"([^"]+)"/g)) {
    const val = m[1].trim();
    if (val) {
      candidates.add(val);
      for (const inner of val.matchAll(/'([^']+)'/g)) {
        if (inner[1].trim()) candidates.add(inner[1].trim());
      }
    }
  }
  for (const m of seg.matchAll(/'([^']+)'/g)) {
    const val = m[1].trim();
    if (val) {
      candidates.add(val);
      for (const inner of val.matchAll(/"([^"]+)"/g)) {
        if (inner[1].trim()) candidates.add(inner[1].trim());
      }
    }
  }
  for (const rawTok of seg.split(/[\s"'`(),;=<>{}[\]]+/)) {
    const tok = rawTok.replace(/^[\\]+|[\\]+$/g, '');
    if (tok) candidates.add(tok);
  }
  return [...candidates].filter(c => /(?:assembled|showcase|(?:^|[\\/])(?:assets|Content)[\\/])/i.test(c));
}

function extractCommandPaths(cmd) {
  const out = new Set();
  for (const seg of splitCommandSegments(cmd)) {
    if (isSafeReadOnlyCommand(seg)) continue;
    for (const candidate of extractSegmentPaths(seg)) out.add(candidate);
  }
  return [...out];
}

function hasExistingDir(dirPath) {
  try {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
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

function findGatedAssetTarget(normPath, workspace) {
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
  if (SRC_ASSETS_RE.test(normPath)) return null;
  const rtMatch = normPath.match(RUNTIME_BASE_RE);
  if (rtMatch) {
    const root = rtMatch[1] || '';
    const runtimeBase = rtMatch[2];
    const category = rtMatch[3];
    const restSegs = rtMatch[4].split('/').filter(Boolean);
    if (restSegs.length === 0) return null;
    const fileName = restSegs[restSegs.length - 1];
    const id = restSegs.length === 1 ? path.parse(fileName).name : restSegs[0];
    if (!id) return null;
    const assetDir = `${root}/assets_source/${category}/${id}`;
    const fallbackDir = `${root}/${runtimeBase}/${category}/${id}`;
    const isVisualExt = VISUAL_ART_EXT_RE.test(fileName);
    const isArtCategory = ART_CATEGORIES.has(category.toLowerCase());
    const hasSourceMatch = hasExistingDir(assetDir) || Boolean(readStepGateReceipt(workspace, assetDir));
    if ((isVisualExt && isArtCategory) || hasSourceMatch) {
      return { kind: 'runtime_export', assetDir, fallbackDir };
    }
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
    const dispatchMeta = detectDispatchMetaFromPayload(payload, KNOWN_ROLES);
    const activeRole = dispatchMeta.role;
    const isPlanOrCouncil = dispatchMeta.dispatchStage === 'PLAN' || dispatchMeta.dispatchStage === 'COUNCIL_REVIEW';

    if (isPlanOrCouncil) {
      const convId = extractConversationIdFromPayload(payload);
      if (convId) {
        try {
          recordPlanCouncilSession(workspace, { conversationId: convId, ...dispatchMeta });
        } catch { /* ignore plan-council session I/O errors */ }
      }
    }

    const targets = [];
    const fileTarget = args.Path || args.TargetFile || args.file_path || args.target_file || args.path || '';
    const cmdLine = args.CommandLine || args.command || '';

    if (isPlanOrCouncil) {
      if (typeof fileTarget === 'string' && fileTarget.trim()) {
        return respond({
          decision: 'deny',
          reason: `Art Step Guard: DISPATCH_STAGE ${dispatchMeta.dispatchStage} is strictly read-only.`
        });
      }
      if (typeof cmdLine === 'string' && cmdLine.trim()) {
        const segs = splitCommandSegments(cmdLine);
        if (segs.length === 0 || !segs.every(seg => isSafeReadOnlyCommand(seg) || isSafePlanStageToolCommand(seg))) {
          return respond({
            decision: 'deny',
            reason: `Art Step Guard: DISPATCH_STAGE ${dispatchMeta.dispatchStage} only allows read-only commands, plan-council.mjs status, step-gate.mjs status, or local-scout.mjs.`
          });
        }
      }
      return respond({ decision: 'allow' });
    }

    if (typeof fileTarget === 'string' && fileTarget.trim()) {
      const absFile = path.resolve(cwd, fileTarget.trim());
      const normFile = absFile.replace(/\\/g, '/');
      if (PROTECTED_RUN_STATE_RE.test(normFile)) {
        return respond({
          decision: 'deny',
          reason: `Art Step Guard: direct edits to protected runtime state (${fileTarget.trim()}) are forbidden; use Studio CLI tools/hooks.`
        });
      }
      if (activeRole === 'art-qa' && !QC_EVIDENCE_ARTIFACT_RE.test(normFile)) {
        return respond({
          decision: 'deny',
          reason: `Art Step Guard: ROLE: art-qa may only write qc_evidence/*.md or *.qa.json (blocked: ${fileTarget.trim()}).`
        });
      }
      if (activeRole === 'art-audio' && QC_EVIDENCE_DIR_RE.test(normFile)) {
        return respond({
          decision: 'deny',
          reason: `Art Step Guard: ROLE: art-audio cannot write to qc_evidence/ (Author != Judge).`
        });
      }
      targets.push(fileTarget.trim());
    }
    if (typeof cmdLine === 'string' && cmdLine.trim()) {
      if (isSafeReadOnlyCommand(cmdLine)) {
        return respond({ decision: 'allow' });
      }
      const parsedGate = parseSafeGateToolCommand(cmdLine);
      if (parsedGate) {
        const denyReason = evaluateGateToolForRole(parsedGate, activeRole);
        if (denyReason) return respond({ decision: 'deny', reason: denyReason });
        return respond({ decision: 'allow' });
      }
      for (const seg of splitCommandSegments(cmdLine)) {
        if (isSafeReadOnlyCommand(seg)) continue;
        const parsedSegGate = parseSafeGateToolCommand(seg);
        if (parsedSegGate) {
          const denyReason = evaluateGateToolForRole(parsedSegGate, activeRole);
          if (denyReason) return respond({ decision: 'deny', reason: denyReason });
          continue;
        }
        if (activeRole === 'art-qa') {
          return respond({
            decision: 'deny',
            reason: 'Art Step Guard: ROLE: art-qa may only run read-only shell commands or art-qa-measure.mjs.'
          });
        }
        if (activeRole === 'art-audio' && ART_AUDIO_RESTRICTED_SHELL_RE.test(seg)) {
          return respond({
            decision: 'deny',
            reason: 'Art Step Guard: ROLE: art-audio cannot invoke restricted gate, provenance, or qc_evidence shell commands.'
          });
        }
        if (activeRole && activeRole !== 'producer' && NON_PRODUCER_GATE_BYPASS_RE.test(seg)) {
          return respond({
            decision: 'deny',
            reason: `Art Step Guard: ROLE: ${activeRole} cannot invoke Producer-only gate or plan-council shell commands.`
          });
        }
        if (QC_EVIDENCE_SHELL_RE.test(seg)) {
          return respond({
            decision: 'deny',
            reason: 'Art Step Guard: non-whitelisted shell command cannot touch qc_evidence/.'
          });
        }
      }
      targets.push(...extractCommandPaths(cmdLine));
    }

    for (const candidate of targets) {
      const absPath = path.resolve(cwd, candidate);
      const normPath = absPath.replace(/\\/g, '/');
      const match = findGatedAssetTarget(normPath, workspace);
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
