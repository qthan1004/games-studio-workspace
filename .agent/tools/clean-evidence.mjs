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
  --scope <list|all>        Comma-separated: handoffs,gates,decisions,sim-reports,patches,scout-db or all (default: handoffs,gates,decisions,sim-reports,patches)
  --older-than-days <N>     Only target files older than N days (default: 0)
  --keep-latest <K>         Preserve K newest files per group/project (default: 1)
  --dry-run                 Preview deletions without removing files (default)
  --apply                   Actually delete targeted files
  --json                    Output machine-readable JSON
  --help, -h                Show this help message
`;

const DEFAULT_SCOPES = ['handoffs', 'gates', 'decisions', 'sim-reports', 'patches'];

const { values } = parseArgs({
  options: {
    workspace: { type: 'string', default: path.resolve(import.meta.dirname, '..', '..') },
    scope: { type: 'string', default: DEFAULT_SCOPES.join(',') },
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
const scopes = new Set(isAll ? [...DEFAULT_SCOPES, 'scout-db'] : rawScopes);
const olderThanDays = Math.max(0, Number(values['older-than-days']) || 0);
const keepLatest = Math.max(0, Number.parseInt(values['keep-latest'] || '1', 10));
const cutoffMs = olderThanDays > 0 ? Date.now() - olderThanDays * 86400000 : Infinity;

function isInsideRunsDir(realFile) {
  const rel = path.relative(workspaceReal, realFile).replace(/\\/g, '/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  if (/^(departments|documents|data|src)\//i.test(rel)) return false;
  return rel.startsWith('.agent-runs/') || /^Projects\/(?:[^/]+\/){1,3}\.agent-runs\//i.test(rel);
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

const SKIP_DIRS = new Set(['node_modules', '.git', 'Library', 'Temp', 'dist']);

function collectRunsRoots() {
  const roots = [];
  const mainRuns = path.join(workspaceReal, '.agent-runs');
  if (fs.existsSync(mainRuns)) roots.push(mainRuns);
  const projectsDir = path.join(workspaceReal, 'Projects');
  function walkProjects(dir, depth) {
    if (depth > 3 || !fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === '.agent-runs') {
        roots.push(path.join(dir, entry.name));
        continue;
      }
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      walkProjects(path.join(dir, entry.name), depth + 1);
    }
  }
  walkProjects(projectsDir, 0);
  return roots;
}

const candidates = [];
const preserved = [];
const skippedTracked = [];

function enqueueAtomicGroups(groups, keepCount) {
  const withStat = groups
    .filter(g => g.length > 0)
    .map(files => ({
      files,
      mtimeMs: Math.max(...files.map(f => fs.statSync(f).mtimeMs))
    }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (let i = 0; i < withStat.length; i++) {
    const group = withStat[i];
    if (i < keepCount || group.mtimeMs > cutoffMs) {
      preserved.push(...group.files);
      continue;
    }
    for (const file of group.files) {
      const real = fs.realpathSync.native(file);
      if (!isInsideRunsDir(real)) continue;
      if (isGitTracked(real)) {
        skippedTracked.push(real);
        continue;
      }
      candidates.push(real);
    }
  }
}

function enqueueGroup(files, keepCount) {
  enqueueAtomicGroups(files.map(f => [f]), keepCount);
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
    enqueueGroup(listFiles(path.join(runsRoot, 'context-scout')).filter(f => f.endsWith('.jsonl')), keepLatest);
  }
  if (scopes.has('scout-db')) {
    const dbFiles = listFiles(path.join(runsRoot, 'context-scout')).filter(f => /\.sqlite(?:-(?:wal|shm))?$/i.test(path.basename(f)));
    // Group SQLite WAL companions by base name so keep-latest never splits .sqlite from -wal/-shm.
    const byBase = new Map();
    for (const f of dbFiles) {
      const base = f.replace(/\.(sqlite)(?:-(?:wal|shm))?$/i, '.$1');
      if (!byBase.has(base)) byBase.set(base, []);
      byBase.get(base).push(f);
    }
    enqueueAtomicGroups([...byBase.values()], keepLatest);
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
