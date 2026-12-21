#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import {
  countRegistryStats,
  getGitStatusInfo,
  getProjectSlug,
  parseBudgets,
  parseLexicalGuard,
  resolveWorkspace,
  scanBannedTerms,
  sha1
} from './lib/studio-gates.mjs';

const USAGE = `Usage: node producer-reducer.mjs <preflight|audit> [options]

Subcommands:
  preflight --project <path> [--json]
  audit     --project <path> --brief <json-path> --digest <md-path> [--json]

Options:
  --help, -h   Show this help message
`;

const args = process.argv.slice(2);
const subcmd = args[0] && !args[0].startsWith('-') ? args[0] : '';
const restArgs = subcmd ? args.slice(1) : args;

const { values } = parseArgs({
  args: restArgs,
  options: {
    project: { type: 'string', default: process.cwd() },
    brief: { type: 'string', default: '' },
    digest: { type: 'string', default: '' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help || !['preflight', 'audit'].includes(subcmd)) {
  process.stdout.write(USAGE);
  process.exit(values.help ? 0 : 2);
}

const projectRoot = path.resolve(values.project);
const anchorRelPaths = ['PROJECT.md', 'STYLE_ANCHOR.md', 'departments/MOC.md', 'departments/registry.yaml'];

function readAnchors() {
  const missing = [];
  const contents = {};
  for (const rel of anchorRelPaths) {
    const full = path.join(projectRoot, rel);
    if (!fs.existsSync(full)) missing.push(rel);
    else contents[rel] = fs.readFileSync(full, 'utf8');
  }
  const combined = anchorRelPaths.map(r => `${r}\n${contents[r] || ''}`).join('\n---\n');
  return { missing, contents, contextFingerprint: sha1(combined) };
}

function runPreflight() {
  const { missing, contents, contextFingerprint } = readAnchors();
  const gitInfo = getGitStatusInfo(projectRoot);
  const regText = contents['departments/registry.yaml'] || '';
  const styleText = contents['STYLE_ANCHOR.md'] || '';
  const budgets = parseBudgets(regText);
  const lexicalGuard = parseLexicalGuard(styleText);
  const stats = countRegistryStats(regText);
  const projectSlug = fs.existsSync(projectRoot) ? getProjectSlug(projectRoot) : path.basename(projectRoot);

  const report = {
    tool: 'producer-reducer',
    subcommand: 'preflight',
    ok: missing.length === 0,
    projectSlug,
    projectRoot,
    contextFingerprint,
    gitStatusHash: gitInfo.hash,
    missingAnchors: missing,
    budgets,
    lexicalGuard,
    registryStats: {
      entities: stats.entityCount,
      consumers: stats.consumerCount,
      orphans: stats.orphanCount
    }
  };

  if (values.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    process.stdout.write(`Preflight [${projectSlug}]: entities=${stats.entityCount}, consumers=${stats.consumerCount}, orphans=${stats.orphanCount}, missing=${missing.length}\n`);
  }
  process.exit(report.ok ? 0 : 1);
}

function walkMd(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMd(full, acc);
    else if (entry.isFile() && entry.name.endsWith('.md')) acc.push(full);
  }
  return acc;
}

function runAudit() {
  const errors = [];
  const warnings = [];
  const { missing, contents, contextFingerprint } = readAnchors();
  const gitInfo = getGitStatusInfo(projectRoot);
  const projectSlug = fs.existsSync(projectRoot) ? getProjectSlug(projectRoot) : path.basename(projectRoot);

  if (missing.length > 0) {
    errors.push(`Missing studio anchor file(s): ${missing.join(', ')}`);
  }

  if (!values.brief || !fs.existsSync(path.resolve(values.brief))) {
    errors.push('Missing or unreadable --brief JSON file.');
  }
  if (!values.digest || !fs.existsSync(path.resolve(values.digest))) {
    errors.push('Missing or unreadable --digest Markdown file.');
  }

  const checkSyncPath = path.join(import.meta.dirname, 'check-sync.mjs');
  if (missing.length === 0) {
    const syncRes = spawnSync(process.execPath, [checkSyncPath, '--project', projectRoot, '--json'], { encoding: 'utf8' });
    if (syncRes.error || syncRes.status !== 0) {
      let detail = 'check-sync.mjs failed';
      try {
        const parsed = JSON.parse(syncRes.stdout);
        if (Array.isArray(parsed.errors) && parsed.errors.length) detail = parsed.errors.join('; ');
      } catch { /* ignore */ }
      errors.push(`Sync audit failed: ${detail}`);
    }
  }

  let brief = {};
  if (values.brief && fs.existsSync(path.resolve(values.brief))) {
    try {
      brief = JSON.parse(fs.readFileSync(path.resolve(values.brief), 'utf8'));
    } catch (err) {
      errors.push(`Invalid JSON in --brief: ${err.message}`);
    }
  }

  const digestText = values.digest && fs.existsSync(path.resolve(values.digest))
    ? fs.readFileSync(path.resolve(values.digest), 'utf8')
    : '';

  // Gate 2: Reference-by-Default Anti-Sycophancy Gate.
  const mode = brief.director_input_mode === 'hard_lock' ? 'hard_lock' : 'hypothesis';
  const hasNonEmpty = val => Array.isArray(val) ? val.length > 0 : Boolean(String(val || '').trim());
  if (mode === 'hypothesis') {
    if (!hasNonEmpty(brief.independent_research)) {
      errors.push('Anti-sycophancy gate: hypothesis mode requires non-empty independent_research (>= 1 source).');
    }
    if (!hasNonEmpty(brief.premise_risks)) {
      errors.push('Anti-sycophancy gate: hypothesis mode requires non-empty premise_risks.');
    }
    if (!hasNonEmpty(brief.challenged_items) && !hasNonEmpty(brief.no_dissent_rationale)) {
      errors.push('Anti-sycophancy gate: hypothesis mode requires challenged_items or no_dissent_rationale.');
    }
  } else if (!hasNonEmpty(brief.verbatim_lock_quote)) {
    errors.push('Hard lock gate: hard_lock mode requires non-empty verbatim_lock_quote.');
  }

  // Gate 3: Resource Utilization & Scope Creep Math.
  const regText = contents['departments/registry.yaml'] || '';
  const budgets = parseBudgets(regText);
  const stats = countRegistryStats(regText);
  const overrideReason = String(brief.budget_override_reason || '').trim();
  const maxScopeDeltas = {};

  if (stats.orphanCount > budgets.max_orphan_consumers) {
    const msg = `Orphan entities (${stats.orphanCount}) exceed budgets.max_orphan_consumers (${budgets.max_orphan_consumers}).`;
    if (overrideReason || mode === 'hard_lock') warnings.push(`CONCERNS (override): ${msg}`);
    else errors.push(msg);
  }

  const budgetKeyMap = {
    entities: 'max_entities',
    systems: 'max_systems',
    assets: 'max_assets',
    levels: 'max_levels'
  };
  const resourceCounts = brief.resource_counts && typeof brief.resource_counts === 'object' ? brief.resource_counts : {};
  for (const [key, rawCount] of Object.entries(resourceCounts)) {
    const count = Number(rawCount);
    const budgetKey = key.startsWith('max_') ? key : (budgetKeyMap[key] || `max_${key}`);
    const budgetVal = budgets[budgetKey];
    if (budgetVal === undefined || !Number.isFinite(count)) continue;
    if (budgetVal === 0) {
      maxScopeDeltas[key] = 'NOT_ASSESSED';
      if (count > 0) errors.push(`NOT_ASSESSED: baseline budget '${budgetKey}' is 0 for ${key}=${count}.`);
      continue;
    }
    const deltaPct = Number((((count - budgetVal) / budgetVal) * 100).toFixed(1));
    maxScopeDeltas[key] = deltaPct;
    if (deltaPct > 25) {
      const msg = `RESOURCE_BLOAT: ${key}=${count} exceeds ${budgetKey}=${budgetVal} (+${deltaPct}% > 25%).`;
      if (mode === 'hard_lock') warnings.push(`blast_radius_warning: ${msg}`);
      else if (overrideReason) warnings.push(`CONCERNS (budget_override_reason): ${msg}`);
      else errors.push(msg);
    } else if (deltaPct > 10) {
      warnings.push(`CONCERNS: ${key}=${count} exceeds ${budgetKey}=${budgetVal} (+${deltaPct}%).`);
    }
  }

  // Gate 4: Art Direction & Lexical Guard.
  const styleText = contents['STYLE_ANCHOR.md'] || '';
  const bannedTerms = parseLexicalGuard(styleText);
  if (styleText && !/Golden Samples/i.test(styleText)) {
    warnings.push('STYLE_ANCHOR.md missing Golden Samples section.');
  }
  const scanTargets = [{ label: 'digest.md', text: digestText }];
  const touchedDepts = Array.isArray(brief.touched)
    ? brief.touched.filter(r => r.startsWith('departments/') && r.endsWith('.md')).map(r => path.join(projectRoot, r))
    : walkMd(path.join(projectRoot, 'departments'));
  for (const file of touchedDepts) {
    if (fs.existsSync(file)) {
      scanTargets.push({ label: path.relative(projectRoot, file).replace(/\\/g, '/'), text: fs.readFileSync(file, 'utf8') });
    }
  }
  for (const target of scanTargets) {
    const hits = scanBannedTerms(target.text, bannedTerms);
    if (hits.length > 0) {
      errors.push(`Lexical guard violation in ${target.label}: ${hits.join(', ')}`);
    }
  }

  // Gate 5: Executive Digest Compression.
  const digestLines = digestText.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (digestLines.length > 45) {
    errors.push(`Executive digest exceeds 45 non-empty lines (${digestLines.length} lines).`);
  }
  const verdictMatch = digestText.match(/(🟢|🟡|🔴)/);
  if (!verdictMatch) {
    errors.push('Executive digest missing Traffic-Light Verdict (🟢, 🟡, or 🔴).');
  }
  const questionLines = digestLines.filter(l => /\?\s*$/.test(l.replace(/[`*_]+$/g, '').trim()));
  if (questionLines.length > 3) {
    errors.push(`Executive digest has ${questionLines.length} open Director questions (max 3).`);
  }

  const ok = errors.length === 0;
  const verdict = !ok ? '🔴' : (warnings.length > 0 ? '🟡' : (verdictMatch ? verdictMatch[1] : '🟢'));
  const metrics = {
    entities: stats.entityCount,
    consumers: stats.consumerCount,
    orphans: stats.orphanCount,
    digestLines: digestLines.length,
    openQuestions: questionLines.length,
    scopeDeltas: maxScopeDeltas
  };

  let receiptPath = null;
  if (ok) {
    const workspace = resolveWorkspace();
    const gateDir = path.join(workspace, '.agent-runs', 'producer-gate');
    fs.mkdirSync(gateDir, { recursive: true });
    receiptPath = path.join(gateDir, `${projectSlug}.json`);
    const receipt = {
      ok: true,
      projectSlug,
      projectRoot,
      contextFingerprint,
      gitStatusHash: gitInfo.hash,
      mode,
      verdict,
      metrics,
      warnings,
      timestamp: new Date().toISOString()
    };
    fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
  }

  const report = {
    tool: 'producer-reducer',
    subcommand: 'audit',
    ok,
    projectSlug,
    mode,
    verdict,
    receiptPath,
    metrics,
    warnings,
    errors
  };

  if (values.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    for (const e of errors) process.stdout.write(`ERROR: ${e}\n`);
    for (const w of warnings) process.stdout.write(`WARN: ${w}\n`);
    process.stdout.write(`producer-reducer audit [${projectSlug}]: ${verdict} (${errors.length} error(s), ${warnings.length} warning(s))\n`);
  }
  process.exit(ok ? 0 : 1);
}

if (subcmd === 'preflight') runPreflight();
else runAudit();
