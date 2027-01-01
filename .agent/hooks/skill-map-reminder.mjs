#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  detectDispatchMetaFromPayload,
  extractConversationIdFromPayload,
  recordPlanCouncilSession,
  resolveWorkspace
} from '../tools/lib/studio-gates.mjs';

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
  const visit = (dir, depth) => {
    if (depth > 2) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      const skillsDir = path.join(full, '.agent', 'skills');
      if (fs.existsSync(skillsDir)) {
        const names = fs.readdirSync(skillsDir, { withFileTypes: true })
          .filter(e => e.isDirectory() && fs.existsSync(path.join(skillsDir, e.name, 'SKILL.md')))
          .map(e => e.name)
          .sort();
        if (names.length > 0) {
          const label = path.relative(projectsRoot, full).replace(/\\/g, '/');
          found.push({ label, names });
        }
      } else if (depth < 2) {
        visit(full, depth + 1);
      }
    }
  };
  try {
    visit(projectsRoot, 1);
  } catch { /* ignore unreadable project directories */ }
  return found.sort((a, b) => a.label.localeCompare(b.label));
}

function formatSlice(items, maxShow) {
  if (maxShow <= 0) return '';
  if (items.length <= maxShow) return items.join(',');
  return `${items.slice(0, maxShow).join(',')}+${items.length - maxShow}`;
}

function formatProjectItem(proj, maxSkills) {
  if (maxSkills <= 0) return `${proj.label}(${proj.names.length})`;
  return `${proj.label}:${formatSlice(proj.names, maxSkills)}`;
}

function renderSection(sec) {
  if (sec.kind === 'projects') {
    if (sec.maxShow <= 0) return `Projects(${sec.items.length})`;
    const shown = sec.items.slice(0, sec.maxShow).map(p => formatProjectItem(p, sec.maxSkills));
    const rem = sec.items.length - shown.length;
    return `Projects(${sec.items.length}): ${shown.join(',')}${rem > 0 ? `+${rem}` : ''}`;
  }
  const sliced = formatSlice(sec.items, sec.maxShow);
  return sliced ? `${sec.prefix} (${sliced})` : sec.prefix;
}

function buildCompactSummary(sections, maxLen) {
  const renderAll = () => sections.map(renderSection).join(' | ');
  let summary = renderAll();
  while (summary.length > maxLen) {
    let bestIdx = -1;
    let bestLen = -1;
    for (let i = 0; i < sections.length; i++) {
      const sec = sections[i];
      const canShrink = sec.kind === 'projects'
        ? (sec.maxSkills > 0 || sec.maxShow > 0)
        : sec.maxShow > 0;
      if (!canShrink) continue;
      const len = renderSection(sec).length;
      if (len > bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const target = sections[bestIdx];
    if (target.kind === 'projects' && target.maxSkills > 0) target.maxSkills--;
    else target.maxShow--;
    summary = renderAll();
  }
  return summary;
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
    if (invNum !== 0) {
      return respond({});
    }

    const ws = resolveWorkspace();
    const meta = detectDispatchMetaFromPayload(payload);
    if (meta.role) {
      if (meta.dispatchStage === 'PLAN' || meta.dispatchStage === 'COUNCIL_REVIEW') {
        const conversationId = extractConversationIdFromPayload(payload);
        if (conversationId) {
          try {
            recordPlanCouncilSession(ws, { conversationId, ...meta });
          } catch { /* ignore plan-council session I/O errors */ }
        }
      }
      return respond({});
    }
    const general = parseReadmeSkills(path.join(ws, '.agent', 'skills', 'general', 'README.md'));
    const roles = parseReadmeSkills(path.join(ws, '.agent', 'skills', 'roles', 'README.md'));
    const workflows = listWorkflowNames(path.join(ws, '.agent', 'workflows'));
    const labSkills = scanLabSkills(path.join(ws, 'Artist-lab', 'skills-lab'));
    const projSkills = scanProjectSkills(path.join(ws, 'Projects'));

    const sections = [
      { kind: 'list', prefix: `General(${general.length}): .agent/skills/general/README.md`, items: general, maxShow: 3 },
      { kind: 'list', prefix: `Roles(${roles.length}): .agent/skills/roles/README.md`, items: roles, maxShow: 4 },
      { kind: 'list', prefix: `Workflows(${workflows.length}): .agent/workflows/`, items: workflows, maxShow: 3 }
    ];
    if (labSkills.length > 0) {
      sections.push({ kind: 'list', prefix: `Lab(${labSkills.length}): Artist-lab/skills-lab/`, items: labSkills, maxShow: 2 });
    }
    if (projSkills.length > 0) {
      sections.push({ kind: 'projects', items: projSkills, maxShow: Math.min(2, projSkills.length), maxSkills: 2 });
    }

    const suffix = 'Selectively read 1-4 matched skills/workflows and begin reply with: Matched Skills & Workflows: [...]';
    const summary = buildCompactSummary(sections, 420);
    const msg = `[Skill Map] ${summary}. ${suffix}`;
    return respond({
      injectSteps: [{ systemMessage: { systemMessage: msg } }],
      terminationBehavior: ''
    });
  } catch {
    return respond({});
  }
});
