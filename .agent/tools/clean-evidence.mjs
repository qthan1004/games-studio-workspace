#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const USAGE = `Usage: node clean-evidence.mjs [options]

Safely cleans accumulated agent evidence under .agent-runs/ and Projects/*/.agent-runs/.
Defaults to --dry-run unless --apply is explicitly passed.

Options:
  --workspace <path>        Workspace root (default: repo root)
  --scope <list|all>        Comma-separated: handoffs,gates,decisions,sim-reports,patches or all (default: all)
  --older-than-days <N>     Only target files older than N days (default: 0)
  --keep-latest <K>         Preserve K newest files per group/project (default: 1)
  --dry-run                 Preview deletions without removing files (default)
  --apply                   Actually delete targeted files
  --json                    Output machine-readable JSON
  --help, -h                Show this help message
`;

const { values } = parseArgs({
  options: {
    workspace: { type: 'string', default: path.resolve(import.meta.dirname, '..', '..') },
    scope: { type: 'string', default: 'all' },
    'older-than-days': { type: 'string', default: '0' },
    'keep-latest': { type: 'string', default: '1' },
    'dry-run': { type: 'boolean', default: false },
    apply: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const dryRun = !values.apply || values['dry-run'];
const workspaceReal = fs.realpathSync.native(path.resolve(values.workspace));
const rawScopes = values.scope.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const isAll = rawScopes.includes('all');
const scopes = new Set(isAll ? ['handoffs', 'gates', 'decisions', 'sim-reports', 'patches'] : rawScopes);
const olderThanDays = Math.max(0, Number(values['older-than-days']) || 0);
const keepLatest = Math.max(0, Number.parseInt(values['keep-latest'] || '1', 10));
const cutoffMs = olderThanDays > 0 ? Date.now() - olderThanDays * 86400000 : Infinity;

function isInsideRunsDir(realFile) {
  const rel = path.relative(workspaceReal, realFile).replace(/\\/g, '/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  if (/^(departments|documents|data|src)\//i.test(rel)) return false;
  return rel.startsWith('.agent-runs/') || /^Projects\/[^/]+\/\.agent-runs\//i.test(rel);
}

function isGitTracked(filePath) {
  const dir = path.dirname(filePath);
  const res = spawnSync('git', ['ls-files', '--error-unmatch', filePath], { cwd: dir, encoding: 'utf8' });
  return res.status === 0;
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile()) out.push(path.join(dir, entry.name));
  }
  return out;
}

function collectRunsRoots() {
  const roots = [];
  const mainRuns = path.join(workspaceReal, '.agent-runs');
  if (fs.existsSync(mainRuns)) roots.push(mainRuns);
  const projectsDir = path.join(workspaceReal, 'Projects');
  if (fs.existsSync(projectsDir)) {
    for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const projRuns = path.join(projectsDir, entry.name, '.agent-runs');
      if (fs.existsSync(projRuns)) roots.push(projRuns);
    }
  }
  return roots;
}

const candidates = [];
const preserved = [];
const skippedTracked = [];

function enqueueGroup(files, keepCount) {
  const withStat = files.map(f => ({ file: f, mtimeMs: fs.statSync(f).mtimeMs })).sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (let i = 0; i < withStat.length; i++) {
    const item = withStat[i];
    if (i < keepCount) {
      preserved.push(item.file);
      continue;
    }
    if (item.mtimeMs > cutoffMs) {
      preserved.push(item.file);
      continue;
    }
    const real = fs.realpathSync.native(item.file);
    if (!isInsideRunsDir(real)) continue;
    if (isGitTracked(real)) {
      skippedTracked.push(real);
      continue;
    }
    candidates.push(real);
  }
}

for (const runsRoot of collectRunsRoots()) {
  if (scopes.has('handoffs')) {
    enqueueGroup(listFiles(path.join(runsRoot, 'handoffs')), keepLatest);
  }
  if (scopes.has('gates')) {
    const gateFiles = listFiles(path.join(runsRoot, 'producer-gate')).filter(f => !path.basename(f).startsWith('.nudge-'));
    // Keep newest receipt per project slug when receipts are named <slug>.json or <slug>-*.json.
    const bySlug = new Map();
    for (const f of gateFiles) {
      const slug = path.basename(f, '.json').replace(/-\d+$/, '');
      if (!bySlug.has(slug)) bySlug.set(slug, []);
      bySlug.get(slug).push(f);
    }
    for (const group of bySlug.values()) enqueueGroup(group, keepLatest);
  }
  if (scopes.has('decisions')) {
    const tsv = path.join(runsRoot, 'decisions.tsv');
    if (fs.existsSync(tsv)) enqueueGroup([tsv], 0);
  }
  if (scopes.has('patches')) {
    enqueueGroup(listFiles(runsRoot).filter(f => f.endsWith('.patch')), keepLatest);
  }
  if (scopes.has('sim-reports')) {
    enqueueGroup(listFiles(runsRoot).filter(f => f.endsWith('.log')), keepLatest);
    const scoutFiles = listFiles(path.join(runsRoot, 'context-scout')).filter(f => {
      if (f.endsWith('.jsonl')) return true;
      return isAll && /\.sqlite/.test(path.basename(f));
    });
    enqueueGroup(scoutFiles, keepLatest);
  }
}

const deleted = [];
if (!dryRun) {
  for (const file of candidates) {
    fs.unlinkSync(file);
    deleted.push(file);
  }
}

const report = {
  tool: 'clean-evidence',
  ok: true,
  dryRun,
  workspace: workspaceReal,
  scopes: [...scopes],
  keepLatest,
  olderThanDays,
  candidateCount: candidates.length,
  deletedCount: deleted.length,
  preservedCount: preserved.length,
  skippedTrackedCount: skippedTracked.length,
  candidates: candidates.map(f => path.relative(workspaceReal, f).replace(/\\/g, '/')),
  deleted: deleted.map(f => path.relative(workspaceReal, f).replace(/\\/g, '/'))
};

if (values.json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  const verb = dryRun ? 'Would delete' : 'Deleted';
  process.stdout.write(`clean-evidence (${dryRun ? 'dry-run' : 'apply'}): ${verb} ${candidates.length} file(s), preserved ${preserved.length}, skipped tracked ${skippedTracked.length}.\n`);
}
process.exit(0);
