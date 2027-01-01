#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { resolveWorkspace } from '../tools/lib/studio-gates.mjs';

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function parseReadmeSkills(readmePath) {
  if (!fs.existsSync(readmePath)) return [];
  try {
    const text = fs.readFileSync(readmePath, 'utf8');
    const names = [];
    for (const m of text.matchAll(/\[`([a-z0-9_-]+)`\]\([^)]*SKILL\.md\)/gi)) {
      names.push(m[1]);
    }
    return names;
  } catch {
    return [];
  }
}

function listWorkflowNames(workflowsDir) {
  if (!fs.existsSync(workflowsDir)) return [];
  try {
    return fs.readdirSync(workflowsDir, { withFileTypes: true })
      .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map(e => e.name.slice(0, -3))
      .sort();
  } catch {
    return [];
  }
}

function scanLabSkills(labRoot) {
  if (!fs.existsSync(labRoot)) return [];
  const found = [];
  const visit = (dir, depth) => {
    if (depth > 2) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'archive') continue;
      const full = path.join(dir, entry.name);
      if (fs.existsSync(path.join(full, 'SKILL.md'))) {
        found.push(path.relative(labRoot, full).replace(/\\/g, '/'));
      } else if (depth < 2) {
        visit(full, depth + 1);
      }
    }
  };
  try {
    visit(labRoot, 1);
  } catch { /* ignore unreadable lab directories */ }
  return found.sort();
}

function scanProjectSkills(projectsRoot) {
  if (!fs.existsSync(projectsRoot)) return [];
  const found = [];
  try {
    for (const proj of fs.readdirSync(projectsRoot, { withFileTypes: true })) {
      if (!proj.isDirectory() || proj.name.startsWith('.')) continue;
      const skillsDir = path.join(projectsRoot, proj.name, '.agent', 'skills');
      if (!fs.existsSync(skillsDir)) continue;
      const names = fs.readdirSync(skillsDir, { withFileTypes: true })
        .filter(e => e.isDirectory() && fs.existsSync(path.join(skillsDir, e.name, 'SKILL.md')))
        .map(e => e.name);
      if (names.length > 0) found.push(`${proj.name}:${names.join(',')}`);
    }
  } catch { /* ignore unreadable project directories */ }
  return found.sort();
}

function formatSlice(items, maxShow) {
  if (items.length <= maxShow) return items.join(',');
  return `${items.slice(0, maxShow).join(',')}+${items.length - maxShow}`;
}

let raw = '';
const timer = setTimeout(() => respond({}), 3500);
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('error', () => { clearTimeout(timer); respond({}); });
process.stdin.on('end', () => {
  clearTimeout(timer);
  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    const invNum = Number(payload.invocationNum ?? 0);
    const userPrompt = String(payload.lastUserInput || payload.prompt || '');
    if (invNum !== 0 || /^\s*ROLE\s*:/im.test(userPrompt)) {
      return respond({});
    }

    const ws = resolveWorkspace();
    const general = parseReadmeSkills(path.join(ws, '.agent', 'skills', 'general', 'README.md'));
    const roles = parseReadmeSkills(path.join(ws, '.agent', 'skills', 'roles', 'README.md'));
    const workflows = listWorkflowNames(path.join(ws, '.agent', 'workflows'));
    const labSkills = scanLabSkills(path.join(ws, 'Artist-lab', 'skills-lab'));
    const projSkills = scanProjectSkills(path.join(ws, 'Projects'));

    const parts = [
      `General(${general.length}): .agent/skills/general/README.md (${formatSlice(general, 3)})`,
      `Roles(${roles.length}): .agent/skills/roles/README.md (${formatSlice(roles, 4)})`,
      `Workflows(${workflows.length}): .agent/workflows/ (${formatSlice(workflows, 3)})`
    ];
    if (labSkills.length > 0) parts.push(`Lab(${labSkills.length}): Artist-lab/skills-lab/ (${formatSlice(labSkills, 2)})`);
    if (projSkills.length > 0) parts.push(`Projects(${projSkills.length}): ${formatSlice(projSkills, 2)}`);

    const suffix = 'Selectively read 1-4 matched skills/workflows and begin reply with: Matched Skills & Workflows: [...]';
    let summary = parts.join(' | ');
    if (summary.length > 420) summary = summary.slice(0, 417) + '...';
    const msg = `[Skill Map] ${summary}. ${suffix}`;
    return respond({
      injectSteps: [{ systemMessage: { systemMessage: msg } }],
      terminationBehavior: ''
    });
  } catch {
    return respond({});
  }
});
