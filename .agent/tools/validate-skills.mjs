#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `Usage: node validate-skills.mjs [--root <skills-dir>] [--strict] [--general-purity] [--json] [--help]

Validates Studio & Project SKILL.md files and cluster README.md roadmaps:
  - Required frontmatter: name, version (SemVer), released (YYYY-MM-DD), description
  - Directory name matches frontmatter 'name'
  - Line count <= 150 lines (keeps skills concise)
  - No machine-specific absolute paths or file:// URIs
  - Strict mode checks: 'Not for' boundary in description and '## Gotchas' section
  - General purity mode (--general-purity): scans general/roles skills & workflows for project/vendor leaks
    (skills-lab, darking-saga/Darking Saga/Osterra, Grade I..V, Channel R, anime-body, Nano Banana,
    VRoid, FK-<n> packet labels, relative links into Projects/ or Artist-lab/, plus legacy terms),
    skipping Projects/**/.agent/
  - Purity escapes: add 'purity-allow: <term> <reason>' on a line (quote multi-word terms), or wrap
    illustrative text in a fenced block with exact 'example' or 'purity-example' tag (not counter-example).
`;

const { values } = parseArgs({
  options: {
    root: { type: 'string', default: path.resolve(import.meta.dirname, '..', 'skills') },
    strict: { type: 'boolean', default: false },
    'general-purity': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const rootDir = path.resolve(values.root);
const errors = [];
const warnings = [];
let filesChecked = 0;

function parseFrontmatter(content) {
  const norm = content.replace(/\r\n/g, '\n');
  if (!norm.startsWith('---\n')) return null;
  const end = norm.indexOf('\n---\n', 4);
  if (end < 0) return null;
  const raw = norm.slice(4, end);
  const body = norm.slice(end + 5);
  const fields = {};
  let currentKey = null;
  for (const line of raw.split('\n')) {
    const keyMatch = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      const val = keyMatch[2].trim();
      fields[currentKey] = (val === '>' || val === '|') ? '' : val.replace(/^["']|["']$/g, '');
    } else if (currentKey && /^\s+\S/.test(line)) {
      fields[currentKey] = (fields[currentKey] ? fields[currentKey] + ' ' : '') + line.trim();
    }
  }
  return { fields, body, totalLines: norm.split('\n').length };
}

function walkSkillFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSkillFiles(full, acc);
    else if (entry.isFile() && entry.name === 'SKILL.md') acc.push(full);
  }
  return acc;
}

if (!fs.existsSync(rootDir)) {
  const msg = `Skills root does not exist: ${rootDir}`;
  if (values.json) process.stdout.write(JSON.stringify({ ok: false, errors: [msg], warnings: [] }, null, 2) + '\n');
  else process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(2);
}

if (!fs.existsSync(path.join(rootDir, 'README.md'))) {
  errors.push(`${path.relative(process.cwd(), rootDir)}: missing cluster roadmap README.md`);
}
for (const sub of ['general', 'roles']) {
  const subDir = path.join(rootDir, sub);
  if (fs.existsSync(subDir) && !fs.existsSync(path.join(subDir, 'README.md'))) {
    errors.push(`${path.relative(process.cwd(), subDir)}: missing cluster roadmap README.md`);
  }
}

const skillFiles = walkSkillFiles(rootDir);
const seenNames = new Set();
const canonicalSkillsRoot = path.resolve(import.meta.dirname, '..', 'skills');
const enforceShortDispatchers = values.strict || rootDir === canonicalSkillsRoot;
const SHORT_DISPATCHER_SKILLS = new Set(['roles/art-qa/skill.md', 'roles/art-audio/skill.md']);

for (const file of skillFiles) {
  filesChecked++;
  const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
  const relFromRoot = path.relative(rootDir, file).replace(/\\/g, '/').toLowerCase();
  const dirName = path.basename(path.dirname(file));
  const content = fs.readFileSync(file, 'utf8');
  const parsed = parseFrontmatter(content);

  if (!parsed) {
    errors.push(`${rel}: missing or malformed YAML frontmatter`);
    continue;
  }

  const { fields, body, totalLines } = parsed;
  if (!fields.name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fields.name)) {
    errors.push(`${rel}: invalid or missing 'name' field`);
  } else if (fields.name !== dirName) {
    errors.push(`${rel}: frontmatter name '${fields.name}' does not match folder '${dirName}'`);
  } else if (seenNames.has(fields.name)) {
    errors.push(`${rel}: duplicate skill name '${fields.name}'`);
  } else {
    seenNames.add(fields.name);
  }

  if (!fields.version || !/^\d+\.\d+\.\d+$/.test(fields.version)) {
    errors.push(`${rel}: missing or invalid SemVer 'version' (expected X.Y.Z)`);
  }
  if (!fields.released || !/^\d{4}-\d{2}-\d{2}$/.test(fields.released)) {
    errors.push(`${rel}: missing or invalid 'released' date (expected YYYY-MM-DD)`);
  }
  if (!fields.description || fields.description.length < 30 || fields.description.length > 1024) {
    errors.push(`${rel}: 'description' must be between 30 and 1024 characters`);
  } else if (!/\bnot for\b/i.test(fields.description)) {
    (values.strict ? errors : warnings).push(`${rel}: description lacks 'Not for ...' boundary clause`);
  }

  if (totalLines > 150) {
    errors.push(`${rel}: ${totalLines} lines exceeds studio concise limit of 150 lines (extract complex steps to workflows/ or tools/)`);
  }
  if (enforceShortDispatchers && SHORT_DISPATCHER_SKILLS.has(relFromRoot) && totalLines > 85) {
    errors.push(`${rel}: ${totalLines} lines exceeds short dispatcher limit of 85 lines`);
  }
  if (!/^## Gotchas\b/m.test(body)) {
    (values.strict ? errors : warnings).push(`${rel}: missing '## Gotchas' section`);
  }
  if (/\]\(file:\/\/|[A-Za-z]:\\[A-Za-z]/.test(content)) {
    errors.push(`${rel}: contains non-portable absolute path or file:// URI`);
  }

  // Resolve relative links against canonical target directory so junctions work.
  const realDir = path.dirname(fs.realpathSync(file));
  for (const linkMatch of body.matchAll(/\]\(([^)#\s]+)(?:#[^)]+)?\)/g)) {
    const target = linkMatch[1];
    if (/^(https?:|mailto:)/i.test(target) || target.includes('<')) continue;
    const resolved = path.resolve(realDir, target);
    if (!fs.existsSync(resolved)) {
      errors.push(`${rel}: broken relative link '${target}'`);
    }
  }
}

// Lint sibling ../workflows/*.md files for frontmatter, line ceilings, portable paths, and valid links.
let workflowsChecked = 0;
const workflowsDir = path.resolve(rootDir, '..', 'workflows');
if (fs.existsSync(workflowsDir) && fs.statSync(workflowsDir).isDirectory()) {
  const wfFiles = fs.readdirSync(workflowsDir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.md'))
    .map(e => path.join(workflowsDir, e.name))
    .sort();
  for (const file of wfFiles) {
    workflowsChecked++;
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
    const stem = path.basename(file, '.md');
    const content = fs.readFileSync(file, 'utf8');
    const parsed = parseFrontmatter(content);
    if (!parsed) {
      errors.push(`${rel}: workflow missing or malformed YAML frontmatter`);
      continue;
    }
    const { fields, body, totalLines } = parsed;
    if (!fields.name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fields.name)) {
      errors.push(`${rel}: workflow invalid or missing 'name' field`);
    } else if (fields.name !== stem) {
      errors.push(`${rel}: workflow frontmatter name '${fields.name}' does not match filename '${stem}'`);
    }
    if (!fields.version || !/^\d+\.\d+\.\d+$/.test(fields.version)) {
      errors.push(`${rel}: workflow missing or invalid SemVer 'version' (expected X.Y.Z)`);
    }
    if (!fields.released || !/^\d{4}-\d{2}-\d{2}$/.test(fields.released)) {
      errors.push(`${rel}: workflow missing or invalid 'released' date (expected YYYY-MM-DD)`);
    }
    if (!fields.description || fields.description.length < 30 || fields.description.length > 1024) {
      errors.push(`${rel}: workflow 'description' must be between 30 and 1024 characters`);
    }
    const lineLimit = /^art-qa-/i.test(stem) ? 90 : 150;
    if (totalLines > lineLimit) {
      errors.push(`${rel}: ${totalLines} lines exceeds workflow limit of ${lineLimit} lines`);
    }
    if (/\]\(file:\/\/|[A-Za-z]:\\[A-Za-z]/.test(content)) {
      errors.push(`${rel}: workflow contains non-portable absolute path or file:// URI`);
    }
    // Resolve relative links against canonical target directory so junctions work.
    const realDir = path.dirname(fs.realpathSync(file));
    for (const linkMatch of body.matchAll(/\]\(([^)#\s]+)(?:#[^)]+)?\)/g)) {
      const target = linkMatch[1];
      if (/^(https?:|mailto:)/i.test(target) || target.includes('<')) continue;
      const resolved = path.resolve(realDir, target);
      if (!fs.existsSync(resolved)) {
        errors.push(`${rel}: workflow broken relative link '${target}'`);
      }
    }
  }
}

// Scan general/roles skills and workflows for project-specific or vendor-specific leaks.
const purityFindings = [];
const purityAllowed = [];
if (values['general-purity']) {
  const wsRoot = process.env.STUDIO_WORKSPACE
    ? path.resolve(process.env.STUDIO_WORKSPACE)
    : path.resolve(import.meta.dirname, '..', '..', '..');
  const leakPattern = /\b(?:skills-lab|darking[- ]saga|osterra|requiredweapon|allowedweapons|turn-end active main-hand|ca\/ap\/av|aether-magitech|fe10|gpt-6\.1-terra|gpt-6\.2-sol|gpt-6\.2-astra|grade\s+(?:iv|iii|ii|i|v)(?:\s*(?:\.\.|[-–—])\s*(?:iv|iii|ii|i|v))?|channel\s+r|anime-body|nano\s+banana|vroid|fk-\d+)\b/gi;
  const linkPattern = /\]\(([^)#\s]+)(?:#[^)]+)?\)/g;
  const badLinkSeg = /(?:^|\/)(?:projects|artist-lab)(?:\/|$)/i;
  const rootParent = path.resolve(rootDir, '..', '..');
  const purityTargets = [];
  const isProjectSkillPath = full => {
    const relWs = path.relative(wsRoot, full).replace(/\\/g, '/');
    return /^projects\/.*\/\.agent\//i.test(relWs);
  };
  const walkAllMd = dir => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkAllMd(full);
      else if (entry.isFile() && entry.name.endsWith('.md') && !isProjectSkillPath(full)) purityTargets.push(full);
    }
  };
  walkAllMd(path.join(rootDir, 'general'));
  walkAllMd(path.join(rootDir, 'roles'));
  walkAllMd(path.resolve(rootDir, '..', 'workflows'));
  const parseInlineAllow = line => {
    const m = line.match(/purity-allow:\s*(.+?)(?:\s*-->|$)/i);
    if (!m) return null;
    const rawPayload = m[1];
    const leadWs = rawPayload.length - rawPayload.trimStart().length;
    const trimmed = rawPayload.trim();
    const am = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))\s+(.+)$/);
    if (!am || !am[4].trim()) return null;
    const token = am[1] ?? am[2] ?? am[3];
    const tokenOffset = am[1] !== undefined || am[2] !== undefined ? 1 : 0;
    const colonEnd = m[0].indexOf(':') + 1;
    const payloadStart = m.index + colonEnd + m[0].slice(colonEnd).indexOf(m[1]) + leadWs;
    const termStart = payloadStart + tokenOffset;
    return {
      term: token.toLowerCase(),
      reason: am[4].trim(),
      termStart,
      termEnd: termStart + token.length
    };
  };
  for (const file of purityTargets) {
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
    const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
    const findings = [];
    let fenceChar = null;
    let fenceLen = 0;
    let fenceIsExample = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const info = fenceMatch[2] || '';
        if (!fenceChar) {
          fenceChar = marker[0];
          fenceLen = marker.length;
          const normInfo = info.trim().toLowerCase();
          const tokens = normInfo.split(/\s+/).filter(Boolean);
          fenceIsExample = !normInfo.includes('counter-example') && tokens.some(t => t === 'purity-example' || t === 'example');
          continue;
        }
        if (marker[0] === fenceChar && marker.length >= fenceLen && info.trim() === '') {
          fenceChar = null;
          fenceLen = 0;
          fenceIsExample = false;
          continue;
        }
      }
      if (fenceIsExample) {
        if (line.trim()) purityAllowed.push({ file: rel, line: i + 1, kind: 'fence', value: line.trim() });
        continue;
      }
      const allow = parseInlineAllow(line);
      for (const m of line.matchAll(leakPattern)) {
        if (allow && m.index >= allow.termStart && m.index + m[0].length <= allow.termEnd) continue;
        if (allow && m[0].toLowerCase() === allow.term) {
          purityAllowed.push({ file: rel, line: i + 1, kind: 'term', value: m[0], reason: allow.reason });
          continue;
        }
        findings.push({ line: i + 1, kind: 'term', value: m[0] });
      }
      for (const lm of line.matchAll(linkPattern)) {
        const target = lm[1];
        if (/^(https?:|mailto:)/i.test(target) || target.includes('<')) continue;
        const normTarget = target.replace(/\\/g, '/');
        const resolvedRel = path.relative(rootParent, path.resolve(path.dirname(file), target)).replace(/\\/g, '/');
        if (badLinkSeg.test(normTarget) || badLinkSeg.test(resolvedRel)) {
          if (allow && target.toLowerCase() === allow.term) {
            purityAllowed.push({ file: rel, line: i + 1, kind: 'link', value: target, reason: allow.reason });
            continue;
          }
          findings.push({ line: i + 1, kind: 'link', value: target });
        }
      }
    }
    if (findings.length > 0) {
      const uniqueValues = [...new Set(findings.map(f => f.value))];
      purityFindings.push({ file: rel, count: findings.length, terms: uniqueValues, findings });
      errors.push(`${rel}: general-purity violation (${findings.length} finding(s)), leaked project/vendor term(s): ${uniqueValues.join(', ')}`);
    }
  }
}

const ok = errors.length === 0;
if (values.json) {
  process.stdout.write(JSON.stringify({
    tool: 'validate-skills',
    ok,
    root: rootDir,
    filesChecked,
    workflowsChecked,
    errorCount: errors.length,
    warningCount: warnings.length,
    ...(values['general-purity'] ? { purityFindings, purityAllowed } : {}),
    errors,
    warnings
  }, null, 2) + '\n');
} else {
  for (const e of errors) process.stdout.write(`ERROR: ${e}\n`);
  for (const w of warnings) process.stdout.write(`WARN: ${w}\n`);
  process.stdout.write(`Summary: checked ${filesChecked} SKILL.md and ${workflowsChecked} workflow files — ${errors.length} error(s), ${warnings.length} warning(s).\n`);
}
process.exit(ok ? 0 : 1);
