#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';

const { values } = parseArgs({ options: {
  check: { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false }
} });
if (values.help) {
  process.stdout.write('Usage: node .agent/tools/setup-codex-skills.mjs [--check] [--json] [--help]\n\nLink canonical Studio skills into workspace .agents/skills for Codex discovery.\n--check verifies without writing. Existing unrelated entries are never replaced.\n');
  process.exit(0);
}

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sourceRoot = path.join(workspace, '.agent', 'skills');
const discoveryRoot = path.join(workspace, '.agents');
const destinationRoot = path.join(discoveryRoot, 'skills');
const links = ['skills', 'workflows'].map(name => ({ name, source: path.join(workspace, '.agent', name), destination: path.join(discoveryRoot, name) }));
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
  const result = spawnSync(process.execPath, [path.join(workspace, '.agent', 'tools', 'validate-skills.mjs'), '--root', root, '--strict', '--json'], { encoding: 'utf8' });
  if (result.error) throw result.error;
  const report = JSON.parse(result.stdout);
  if (result.status !== 0) errors.push(...report.errors);
  return report.filesChecked;
};

try {
  skillsChecked = validate(sourceRoot);
  const rootStat = statIfPresent(discoveryRoot);
  if (rootStat && (!rootStat.isDirectory() || rootStat.isSymbolicLink())) errors.push('Refusing non-directory or linked .agents root.');
  if (errors.length === 0) {
    for (const link of links) {
      const stat = statIfPresent(link.destination);
      if (!stat) { missing.push(link); continue; }
      if (!stat.isSymbolicLink()) { errors.push('Refusing existing non-link entry: ' + link.destination); continue; }
      try {
        if (!samePath(canonical(link.destination), canonical(link.source))) errors.push('Refusing link to a different target: ' + link.destination);
      } catch { errors.push('Refusing broken or unreadable link: ' + link.destination); }
    }
  }
  if (errors.length === 0 && !values.check) {
    fs.mkdirSync(discoveryRoot, { recursive: true });
    for (const link of missing) {
      fs.symlinkSync(process.platform === 'win32' ? link.source : path.relative(discoveryRoot, link.source), link.destination, process.platform === 'win32' ? 'junction' : 'dir');
      created.push(link.name);
    }
  }
  if (values.check && missing.length) errors.push('Missing discovery links: ' + missing.map(link => link.name).join(', '));
  if (errors.length === 0) {
    for (const link of links) {
      if (!samePath(canonical(link.destination), canonical(link.source))) errors.push('Discovery link verification failed: ' + link.name);
    }
    const registeredCount = validate(destinationRoot);
    if (registeredCount !== skillsChecked) errors.push('Registered skill count differs from canonical source.');
  }
} catch (error) { errors.push(error.message); }

const result = { tool: 'setup-codex-skills', ok: errors.length === 0, mode: values.check ? 'check' : 'setup', skillsChecked, created, errors };
if (values.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
else {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.stdout.write(`Studio skills: ${skillsChecked} checked, ${created.length} links created; ${result.ok ? 'ready' : 'failed'}.\n`);
}
process.exitCode = result.ok ? 0 : 1;
