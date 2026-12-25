#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';

const defaultWorkspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values } = parseArgs({ options: {
  check: { type: 'boolean', default: false },
  host: { type: 'string', default: 'codex' },
  workspace: { type: 'string', default: defaultWorkspace },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false }
} });
if (values.help) {
  process.stdout.write('Usage: node .agent/tools/setup-codex-skills.mjs [--workspace <dir>] [--host <codex|claude|all>] [--check] [--json] [--help]\n\nLink canonical Studio skills and workflows into workspace .agents/ (Codex) and/or .claude/ (Claude) skills and workflows.\n--check verifies without writing. Existing unrelated entries are never replaced.\n');
  process.exit(0);
}

const host = String(values.host || 'codex').toLowerCase();
if (!['codex', 'claude', 'all'].includes(host)) {
  process.stderr.write(`ERROR: Invalid --host '${values.host}'. Expected codex, claude, or all.\n`);
  process.exit(2);
}

const workspace = path.resolve(values.workspace || defaultWorkspace);
const sourceRoot = path.join(workspace, '.agent', 'skills');
const hostConfigs = [];
if (host === 'codex' || host === 'all') {
  const codexRoot = path.join(workspace, '.agents');
  hostConfigs.push({
    host: 'codex',
    root: codexRoot,
    links: ['skills', 'workflows'].map(name => ({ name: `.agents/${name}`, source: path.join(workspace, '.agent', name), destination: path.join(codexRoot, name) }))
  });
}
if (host === 'claude' || host === 'all') {
  const claudeRoot = path.join(workspace, '.claude');
  hostConfigs.push({
    host: 'claude',
    root: claudeRoot,
    links: ['skills', 'workflows'].map(name => ({ name: `.claude/${name}`, source: path.join(workspace, '.agent', name), destination: path.join(claudeRoot, name) }))
  });
}

const errors = [];
const created = [];
const missing = [];
let skillsChecked = 0;
const canonical = target => fs.realpathSync.native(target);
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const statIfPresent = target => {
  try { return fs.lstatSync(target); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};
const validate = root => {
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'validate-skills.mjs'), '--root', root, '--strict', '--json'], { encoding: 'utf8' });
  if (result.error) throw result.error;
  const report = JSON.parse(result.stdout);
  if (result.status !== 0) errors.push(...report.errors);
  return report.filesChecked;
};

try {
  skillsChecked = validate(sourceRoot);
  for (const cfg of hostConfigs) {
    const rootStat = statIfPresent(cfg.root);
    if (rootStat && (!rootStat.isDirectory() || rootStat.isSymbolicLink())) {
      errors.push(`Refusing non-directory or linked ${path.basename(cfg.root)} root.`);
      continue;
    }
    for (const link of cfg.links) {
      const stat = statIfPresent(link.destination);
      if (!stat) { missing.push({ ...link, root: cfg.root }); continue; }
      if (!stat.isSymbolicLink()) { errors.push('Refusing existing non-link entry: ' + link.destination); continue; }
      try {
        if (!samePath(canonical(link.destination), canonical(link.source))) errors.push('Refusing link to a different target: ' + link.destination);
      } catch { errors.push('Refusing broken or unreadable link: ' + link.destination); }
    }
  }
  if (errors.length === 0 && !values.check) {
    for (const link of missing) {
      fs.mkdirSync(link.root, { recursive: true });
      fs.symlinkSync(process.platform === 'win32' ? link.source : path.relative(link.root, link.source), link.destination, process.platform === 'win32' ? 'junction' : 'dir');
      created.push(link.name);
    }
  }
  if (values.check && missing.length) errors.push('Missing discovery links: ' + missing.map(link => link.name).join(', '));
  if (errors.length === 0) {
    for (const cfg of hostConfigs) {
      for (const link of cfg.links) {
        if (!samePath(canonical(link.destination), canonical(link.source))) errors.push('Discovery link verification failed: ' + link.name);
      }
      const skillsLink = cfg.links.find(l => l.destination.endsWith(`${path.sep}skills`) || l.destination.endsWith('/skills'));
      if (skillsLink) {
        const registeredCount = validate(skillsLink.destination);
        if (registeredCount !== skillsChecked) errors.push(`Registered skill count differs for ${cfg.host}.`);
      }
    }
  }
} catch (error) { errors.push(error.message); }

const result = { tool: 'setup-codex-skills', ok: errors.length === 0, host, mode: values.check ? 'check' : 'setup', skillsChecked, created, errors };
if (values.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
else {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.stdout.write(`Studio skills: ${skillsChecked} checked, ${created.length} links created; ${result.ok ? 'ready' : 'failed'}.\n`);
}
process.exitCode = result.ok ? 0 : 1;
