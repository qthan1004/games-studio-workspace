#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { checkAssembly, failureStatus, rasterInfo, readGlb } from './check-modular-assembly.mjs';
import {
  getProjectSlug,
  parseLexicalGuard,
  parseRegistryEntities,
  readStepGateReceipt,
  resolveWorkspace,
  scanBannedTerms,
  validateQcPair
} from './lib/studio-gates.mjs';

const VALID_ROLES = ['narrative', 'designer', 'balance', 'level', 'art-audio', 'architect', 'engineer', 'research'];

const USAGE = `Usage: node dept-gate.mjs --role <role> --project <path> --handoff <path> [options]

Options:
  --role <role>        One of: ${VALID_ROLES.join('|')}
  --project <path>     Path to the target game project root
  --handoff <path>     Path to compact handoff Markdown (<= 30 non-empty lines)
  --iteration <1..3>   Current inner-loop iteration (default: 1)
  --sim-cmd "<cmd>"    Simulator command to run for balance role
  --touched "<r1,r2>"  Comma-separated relative paths touched by the worker
  --require-alpha      Require alpha channel on touched PNG/WebP for art-audio
  --json               Output machine-readable JSON
  --help, -h           Show this help message
`;

const { values } = parseArgs({
  options: {
    role: { type: 'string' },
    project: { type: 'string' },
    handoff: { type: 'string' },
    iteration: { type: 'string', default: '1' },
    'sim-cmd': { type: 'string', default: '' },
    touched: { type: 'string', default: '' },
    'require-alpha': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const role = String(values.role || '').toLowerCase();
const iteration = Math.max(1, Number.parseInt(values.iteration || '1', 10) || 1);
if (!VALID_ROLES.includes(role) || !values.project || !values.handoff) {
  const msg = 'Missing or invalid required flags: --role, --project, --handoff.';
  if (values.json) process.stdout.write(JSON.stringify({ ok: false, status: 'BLOCKED', errors: [msg] }, null, 2) + '\n');
  else process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(2);
}

const projectRoot = path.resolve(values.project);
const handoffPath = path.resolve(values.handoff);
const touchedList = String(values.touched || '').split(',').map(s => s.trim()).filter(Boolean);
const errors = [];
const warnings = [];
let forceNotAssessed = false;
let checkedAssembly = false;


function walkFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (entry.isFile()) acc.push(full);
  }
  return acc;
}

if (!fs.existsSync(handoffPath)) {
  errors.push(`Handoff file not found: ${handoffPath}`);
}

const handoffText = fs.existsSync(handoffPath) ? fs.readFileSync(handoffPath, 'utf8') : '';
const nonEmptyLines = handoffText.split(/\r?\n/).filter(l => l.trim().length > 0);
if (handoffText && nonEmptyLines.length > 30) {
  errors.push(`Compact handoff exceeds 30 non-empty lines (${nonEmptyLines.length} lines).`);
}

// Validate required handoff sections and markers.
const statusMatch = handoffText.match(/(?:^|\n)\s*(?:#{1,3}\s*)?\*{0,2}Status\*{0,2}\s*[:\n]\s*\*{0,2}(VERIFIED|BLOCKED|NOT_ASSESSED)\b/i);
const declaredStatus = statusMatch ? statusMatch[1].toUpperCase() : null;
if (!declaredStatus) {
  errors.push('Handoff missing Status (VERIFIED | BLOCKED | NOT_ASSESSED).');
} else if (declaredStatus !== 'VERIFIED') {
  errors.push(`Handoff declared Status: ${declaredStatus}.`);
}

const hasEvidenceHeader = /(?:^|\n)\s*(?:#{1,3}\s*)?\*{0,2}Evidence\*{0,2}\b/i.test(handoffText);
const evidenceTags = [...handoffText.matchAll(/\b(confirmed|assumed|unknown)\b/gi)].map(m => m[1].toLowerCase());
const hasPointers = /(?:[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_./-]+(?:#L\d+)?|`[^`]+\.[a-z0-9]+`)/i.test(handoffText);
if (!hasEvidenceHeader || evidenceTags.length === 0) {
  errors.push('Handoff missing Evidence section or confirmed|assumed|unknown tags.');
} else if (evidenceTags.includes('confirmed') && !hasPointers) {
  errors.push('Evidence tagged confirmed requires file/line pointers.');
}

const measMatch = handoffText.match(/(?:^|\n)\s*(?:#{1,3}\s*)?\*{0,2}Measurements\*{0,2}\s*:?\s*([\s\S]*?)(?=\n\s*(?:#{1,3}\s*)?\*{0,2}(?:Notes|Risks|Evidence|Status)\b|$)/i);
if (!measMatch) {
  errors.push('Handoff missing Measurements section.');
} else {
  const measBody = measMatch[1].trim();
  const hasNone = /\(none\)/i.test(measBody);
  const deltaLines = measBody.split(/\r?\n/).filter(l => /->/.test(l));
  if (!hasNone && deltaLines.length === 0) {
    errors.push('Measurements must contain (none) or metric: before -> after lines.');
  }
  for (const line of deltaLines) {
    const numDelta = line.match(/(-?\d+(?:\.\d+)?)\s*->\s*(-?\d+(?:\.\d+)?)/);
    if (numDelta && /%/.test(line) && Number(numDelta[1]) === 0) {
      forceNotAssessed = true;
      errors.push(`NOT_ASSESSED: percentage delta has before == 0 in '${line.trim()}'.`);
    }
    for (const ref of line.matchAll(/\b((?:src|data|departments|tools|assets|public|Content)\/[a-zA-Z0-9_./-]+)/g)) {
      const target = ref[1].split('#')[0];
      if (!fs.existsSync(path.join(projectRoot, target))) {
        forceNotAssessed = true;
        errors.push(`NOT_ASSESSED: measurement target path missing '${target}'.`);
      }
    }
  }
}

if (!/(?:^|\n)\s*(?:#{1,3}\s*)?\*{0,2}(?:Notes\s*\/\s*Risks|Notes|Risks)\*{0,2}\b/i.test(handoffText)) {
  errors.push('Handoff missing Notes / Risks section.');
}

// Role-specific deterministic checks.
const stylePath = path.join(projectRoot, 'STYLE_ANCHOR.md');
const bannedTerms = fs.existsSync(stylePath) ? parseLexicalGuard(fs.readFileSync(stylePath, 'utf8')) : [];
const regPath = path.join(projectRoot, 'departments', 'registry.yaml');
const regText = fs.existsSync(regPath) ? fs.readFileSync(regPath, 'utf8') : '';

if (role === 'research') {
  const sources = new Set();
  for (const m of handoffText.matchAll(/https?:\/\/[^\s)>]+/g)) sources.add(m[0]);
  for (const m of handoffText.matchAll(/\b(?:source|benchmark|ref)\s*:\s*([^\n;]+)/gi)) sources.add(m[1].trim());
  for (const m of handoffText.matchAll(/^\s*[-*]\s+\[(?:confirmed|assumed|unknown)\]\s+([^\n]+)/gmi)) sources.add(m[1].trim());
  if (sources.size < 2) {
    errors.push(`Research role requires >= 2 distinct sources/benchmarks (found ${sources.size}).`);
  }
}

if (role === 'narrative' || role === 'designer') {
  const mdTargets = touchedList.filter(r => r.endsWith('.md'));
  for (const rel of mdTargets) {
    const full = path.join(projectRoot, rel);
    if (!fs.existsSync(full)) {
      errors.push(`Touched file missing: ${rel}`);
      continue;
    }
    const text = fs.readFileSync(full, 'utf8');
    const hits = scanBannedTerms(text, bannedTerms);
    if (hits.length > 0) {
      errors.push(`${rel}: contains STYLE_ANCHOR banned_terms: ${hits.join(', ')}`);
    }
  }
  if (role === 'designer') {
    const combined = [handoffText, ...mdTargets.map(r => fs.existsSync(path.join(projectRoot, r)) ? fs.readFileSync(path.join(projectRoot, r), 'utf8') : '')].join('\n');
    if (!/(trade-?off|cost|chi ph[ií]|[đd][aá]nh [đd][oổ]i)/i.test(combined)) {
      errors.push('Designer role requires explicit trade-off or cost analysis.');
    }
    const slopTerms = ['standard health bar', 'grid-based inventory with rarity colors'];
    const slopHits = scanBannedTerms(combined, slopTerms);
    if (slopHits.length > 0) {
      warnings.push(`Designer generic UI slop detected: ${slopHits.join(', ')}`);
    }
  }
}

if (role === 'balance') {
  if (values['sim-cmd']) {
    const res = spawnSync(values['sim-cmd'], { cwd: projectRoot, shell: true, encoding: 'utf8' });
    if (res.error || res.status !== 0) {
      errors.push(`Balance simulator command failed (exit ${res.status ?? 'ERR'}): ${values['sim-cmd']}`);
    }
  } else {
    const simRefs = [...handoffText.matchAll(/\b(tools\/simulators\/[a-zA-Z0-9_.-]+\.mjs)\b/g)].map(m => m[1]);
    if (simRefs.length === 0) {
      errors.push('Balance role requires --sim-cmd or a referenced tools/simulators/*.mjs script.');
    }
    for (const sim of simRefs) {
      if (!fs.existsSync(path.join(projectRoot, sim))) {
        errors.push(`Referenced simulator missing: ${sim}`);
      }
    }
  }
}

if (role === 'level') {
  const knownIds = new Set(parseRegistryEntities(regText).map(e => e.id));
  const idRefs = new Set();
  for (const m of handoffText.matchAll(/\b(?:registry_ids?|entity_ids?)\s*:\s*([^\n]+)/gi)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().replace(/^[`"'[]|[`"'\]]$/g, '');
      if (id) idRefs.add(id);
    }
  }
  for (const id of idRefs) {
    if (!knownIds.has(id)) {
      errors.push(`Level handoff references unknown registry.yaml entity ID '${id}'.`);
    }
  }
  for (const rel of touchedList.filter(r => /^data\/levels\/.+\.json$/i.test(r))) {
    const full = path.join(projectRoot, rel);
    if (!fs.existsSync(full)) {
      errors.push(`Touched level JSON missing: ${rel}`);
      continue;
    }
    try {
      JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      errors.push(`Invalid JSON in ${rel}: ${err.message}`);
    }
  }
}

if (role === 'art-audio') {
  const leakExts = new Set(['.psd', '.blend', '.kra', '.xcf', '.ai']);
  const runtimeRoots = new Set(['assets', 'public/assets', 'Content']);
  const projectFile = path.join(projectRoot, 'PROJECT.md');
  if (fs.existsSync(projectFile)) {
    const configured = fs.readFileSync(projectFile, 'utf8').match(/^\s*asset_root:\s*["']?([^"'\r\n#]+)/m);
    if (configured) {
      const root = path.relative(projectRoot, path.resolve(projectRoot, configured[1].trim())).replace(/\\/g, '/');
      if (root && !root.startsWith('..') && !path.isAbsolute(root)) runtimeRoots.add(root);
    }
  }
  for (const dirName of runtimeRoots) {
    const dirPath = path.join(projectRoot, dirName);
    for (const file of walkFiles(dirPath)) {
      const relRuntime = path.relative(projectRoot, file).replace(/\\/g, '/');
      const ext = path.extname(file).toLowerCase();
      if (leakExts.has(ext)) {
        errors.push(`Leaked working source file in runtime dir: ${relRuntime}`);
      }
      if (/(?:^|\/)qc_evidence(?:\/|$)/i.test(relRuntime)) {
        errors.push(`Leaked temporary qc_evidence file in runtime dir: ${relRuntime}`);
      }
    }
  }
  if (!touchedList.length && (values['require-alpha'] || /\.(png|webp|glb|vrm)\b|assembly_graph\.json/i.test(handoffText))) {
    forceNotAssessed = true;
    errors.push('NOT_ASSESSED: supply --touched for asset evidence.');
  }
  const graphs = new Map();
  const touchedAssetDirs = new Set();
  const validatedQcStems = new Set();
  for (const rel of touchedList) {
    const file = path.resolve(projectRoot, rel);
    const relative = path.relative(projectRoot, file).replace(/\\/g, '/');
    if (relative.startsWith('../') || path.isAbsolute(relative) || !fs.statSync(file, {throwIfNoEntry:false})?.isFile()) {
      errors.push('Missing or out-of-project touched file: ' + rel);
      continue;
    }
    try {
      const isQcEvidenceFile = /(?:^|\/)qc_evidence\/[^/]+\.(?:md|png|webp|jpe?g)$/i.test(relative);
      if (isQcEvidenceFile) {
        const stemKey = file.slice(0, -path.extname(file).length).replace(/\\/g, '/').toLowerCase();
        if (!validatedQcStems.has(stemKey)) {
          validatedQcStems.add(stemKey);
          const qc = validateQcPair(file);
          if (!qc.ok) {
            for (const qcErr of qc.errors) errors.push(`${rel}: ${qcErr}`);
          }
        }
      }
      const assetDirMatch = relative.match(/^(assets_source\/[^/]+\/[^/]+)(?:\/|$)/i);
      if (assetDirMatch) {
        touchedAssetDirs.add(path.join(projectRoot, assetDirMatch[1]));
      }
      for (const root of runtimeRoots) {
        if (!relative.startsWith(root + '/')) continue;
        const segments = relative.slice(root.length + 1).split('/');
        if (segments.length >= 3) {
          touchedAssetDirs.add(path.join(projectRoot, 'assets_source', segments[0], segments[1]));
        }
      }
      if (/\.glb$/i.test(file)) {
        readGlb(fs.readFileSync(file));
        for (const root of runtimeRoots) {
          if (!relative.startsWith(root + '/')) continue;
          const segments = relative.slice(root.length + 1).split('/');
          if (segments.length !== 3) continue;
          const [category, id, name] = segments;
          const graph = path.join(projectRoot, 'assets_source', category, id, 'assembly_graph.json');
          if (fs.existsSync(graph) || (name === id + '.glb' && /^(weapons|armor|props|characters)$/i.test(category))) {
            graphs.set(graph, file);
          }
        }
      }
      if (/\.(png|webp)$/i.test(file)) {
        const info = rasterInfo(fs.readFileSync(file), file);
        if (!isQcEvidenceFile && values['require-alpha'] && !info.hasAlpha) errors.push('Missing required alpha channel in ' + rel);
      }
      if (path.basename(file) === 'assembly_graph.json' && !graphs.has(file)) graphs.set(file, undefined);
      const source = relative.match(/^assets_source\/([^/]+)\/([^/]+)\/.+\.(glb|png|webp)$/i);
      if (source) {
        const graph = path.join(projectRoot, 'assets_source', source[1], source[2], 'assembly_graph.json');
        if (fs.existsSync(graph) && !graphs.has(graph)) graphs.set(graph, undefined);
      }
    } catch (error) {
      errors.push(rel + ': ' + error.message);
    }
  }
  const wsForGates = resolveWorkspace();
  const badGateStatuses = new Set(['ITERATING', 'BLOCKED_NEEDS_SPLITTING', 'BLOCKED_NEEDS_RESEARCH', 'RESEARCH_UNLOCKED']);
  for (const assetDir of touchedAssetDirs) {
    const receipt = readStepGateReceipt(wsForGates, assetDir);
    if (!receipt) continue;
    const relAsset = path.relative(projectRoot, assetDir).replace(/\\/g, '/');
    if (badGateStatuses.has(receipt.status)) {
      errors.push(`${relAsset}: step-gate receipt status is '${receipt.status}'.`);
    }
    for (const [gKey, gVal] of Object.entries(receipt.gates || {})) {
      if (badGateStatuses.has(gVal?.status)) {
        errors.push(`${relAsset}: step-gate ${gKey} status is '${gVal.status}'.`);
      }
    }
    for (const [pName, pGates] of Object.entries(receipt.pieces || {})) {
      for (const [gKey, gVal] of Object.entries(pGates || {})) {
        if (badGateStatuses.has(gVal?.status)) {
          errors.push(`${relAsset}: piece '${pName}' step-gate ${gKey} status is '${gVal.status}'.`);
        }
      }
    }
    const latestKey = ['G4', 'G3', 'G2', 'G1', 'G0'].find(k => receipt.gates?.[k]);
    if (latestKey && receipt.gates[latestKey]?.status !== 'PASS' && !badGateStatuses.has(receipt.gates[latestKey]?.status)) {
      errors.push(`${relAsset}: latest step-gate ${latestKey} status is '${receipt.gates[latestKey]?.status}' (expected PASS).`);
    }
  }
  for (const [graph, runtime] of graphs) {
    checkedAssembly = true;
    try {
      checkAssembly(graph, runtime);
    } catch (error) {
      if (failureStatus(error) === 'NOT_ASSESSED') forceNotAssessed = true;
      errors.push(path.relative(projectRoot, graph) + ': ' + error.message);
    }
  }
}

if (role === 'architect') {
  const wsRoot = resolveWorkspace();
  const relFromWs = path.relative(wsRoot, projectRoot).replace(/\\/g, '/');
  const underProjects = /^projects(?:\/|$)/i.test(relFromWs) || /[\/\\]Projects[\/\\]/i.test(projectRoot);
  const isStudioWorkspace = !underProjects &&
    !fs.existsSync(path.join(projectRoot, 'PROJECT.md')) &&
    fs.existsSync(path.join(projectRoot, '.agent', 'PREFLIGHT.md')) &&
    fs.existsSync(path.join(projectRoot, '.agent', 'skills', 'general')) &&
    fs.existsSync(path.join(projectRoot, '.agent', 'skills', 'roles'));
  if (isStudioWorkspace) {
    warnings.push('check-sync: NOT_ASSESSED (studio workspace)');
    const validateSkillsPath = path.join(import.meta.dirname, 'validate-skills.mjs');
    const skillsRoot = path.join(projectRoot, '.agent', 'skills');
    const res = spawnSync(process.execPath, [validateSkillsPath, '--root', skillsRoot, '--strict', '--general-purity', '--json'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    if (res.error || res.status !== 0) {
      let detail = res.stderr || res.stdout || 'validate-skills failed';
      try {
        const parsed = JSON.parse(res.stdout);
        if (Array.isArray(parsed.errors) && parsed.errors.length) detail = parsed.errors.join('; ');
      } catch { /* ignore non-JSON fallback */ }
      errors.push(`Architect validate-skills failed: ${detail}`);
    }
  } else {
    const checkSyncPath = path.join(import.meta.dirname, 'check-sync.mjs');
    const res = spawnSync(process.execPath, [checkSyncPath, '--project', projectRoot, '--json'], { encoding: 'utf8' });
    let parsed = null;
    try {
      parsed = JSON.parse(res.stdout);
    } catch { /* ignore non-JSON fallback */ }
    if (parsed && Array.isArray(parsed.warnings)) {
      for (const w of parsed.warnings) warnings.push(w);
    }
    if (res.error || res.status !== 0) {
      const detail = (parsed && Array.isArray(parsed.errors) && parsed.errors.length)
        ? parsed.errors.join('; ')
        : (res.stderr || res.stdout || 'check-sync failed');
      errors.push(`Architect sync check failed: ${detail}`);
    }
  }
}

if (role === 'engineer') {
  const codeExts = new Set(['.js', '.mjs', '.ts', '.cs', '.gd', '.cpp', '.c', '.py']);
  const hotLoopRe = /\b(?:Update|FixedUpdate|_process|_physics_process|requestAnimationFrame)\s*\(/;
  for (const rel of touchedList.filter(r => codeExts.has(path.extname(r).toLowerCase()))) {
    const full = path.join(projectRoot, rel);
    if (!fs.existsSync(full)) {
      errors.push(`Touched code file missing: ${rel}`);
      continue;
    }
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    let consecutiveComments = 0;
    let inHotLoop = false;
    let braceDepth = 0;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (/^(\/\/|#|\*)/.test(trimmed) && !/^#!/.test(trimmed)) {
        consecutiveComments++;
        if (consecutiveComments === 3) {
          errors.push(`${rel}#L${i + 1}: >2 consecutive story comment lines violate code hygiene.`);
        }
      } else {
        consecutiveComments = 0;
      }
      if (hotLoopRe.test(lines[i])) {
        inHotLoop = true;
        braceDepth = 0;
      }
      if (inHotLoop) {
        braceDepth += (lines[i].match(/\{/g) || []).length - (lines[i].match(/\}/g) || []).length;
        if (/\bnew\s+[A-Za-z0-9_]+/.test(lines[i])) {
          warnings.push(`${rel}#L${i + 1}: allocation ('new ') inside hot-loop.`);
        }
        if (braceDepth <= 0 && lines[i].includes('}')) inHotLoop = false;
      }
    }
  }
}

const ok = errors.length === 0;
const finalStatus = ok ? 'VERIFIED' : (forceNotAssessed || declaredStatus === 'NOT_ASSESSED' ? 'NOT_ASSESSED' : 'BLOCKED');
const andonRecommended = !ok && iteration >= 3;

// Append single audit row to workspace decisions.tsv.
const workspace = resolveWorkspace();
const runsDir = path.join(workspace, '.agent-runs');
fs.mkdirSync(runsDir, { recursive: true });
const tsvPath = path.join(runsDir, 'decisions.tsv');
if (!fs.existsSync(tsvPath)) {
  fs.writeFileSync(tsvPath, 'ts\tproject\trole\titeration\tstatus\tevidence\tsummary\n', 'utf8');
}
const cleanCell = s => String(s || '').replace(/[\t\r\n]+/g, ' ').slice(0, 200);
const slug = fs.existsSync(projectRoot) ? getProjectSlug(projectRoot) : path.basename(projectRoot);
const summary = ok ? 'gate passed' : errors[0];
const row = [new Date().toISOString(), slug, role, iteration, finalStatus, evidenceTags[0] || 'unknown', summary].map(cleanCell).join('\t') + '\n';
fs.appendFileSync(tsvPath, row, 'utf8');

const result = {
  tool: 'dept-gate',
  ok,
  role,
  project: projectRoot,
  projectSlug: slug,
  iteration,
  status: finalStatus,
  ...(checkedAssembly ? {structuralOnly:true, visualReview:'NOT_ASSESSED'} : {}),
  andonRecommended,
  errors,
  warnings
};

if (values.json) {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else {
  for (const e of errors) process.stdout.write(`ERROR: ${e}\n`);
  for (const w of warnings) process.stdout.write(`WARN: ${w}\n`);
  if (checkedAssembly) process.stdout.write('Assembly structural checks only. Visual review NOT_ASSESSED.\n');
  if (andonRecommended) process.stdout.write('ANDON: iteration >= 3 failed; escalate blocker to Producer.\n');
  process.stdout.write(`dept-gate [${role}] iter ${iteration}: ${finalStatus} (${errors.length} error(s), ${warnings.length} warning(s))\n`);
}
process.exit(ok ? 0 : 1);
