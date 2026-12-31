#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `Usage: node check-sync.mjs [--project <game-root>] [options]

Audits full-chain synchronization inside a game repository:
  - Verifies PROJECT.md, STYLE_ANCHOR.md, departments/MOC.md, and departments/registry.yaml
  - Validates relative links across MOC.md and living department specs (01..06)
  - Validates 'status: draft | locked' frontmatter on department specs
  - Ensures all owner/data_path/consumers entries in registry.yaml exist and flags [SYNC-REQUIRED]
  - P3 data-JSON gate on changed data/**/*.json and *manifest*.json (git diff vs HEAD):
    parses JSON, validates sibling schema (<name>.schema.json or data/<name>.schema.json)
    using minimal JSON-Schema subset (type, required, properties, enum, additionalProperties:false),
    and reports CONCERNS when line delta exceeds max(--json-delta-max, --json-delta-pct% of prev)

Options:
  --project <game-root>           Target game root (default: cwd)
  --json-delta-max <lines>        Absolute line-delta threshold (default: 200)
  --json-delta-pct <percent>      Percent of HEAD line count threshold (default: 30)
  --json-delta-rationale <text>   Rationale allowing a line delta above threshold
  --handoff <path>                Handoff Markdown scanned for 'json_delta_rationale:' line
  --strict                        Turn P3 CONCERNS into errors (non-zero exit)
  --json                          Output machine-readable JSON
  --help, -h                      Show this help message
`;

const { values } = parseArgs({
  options: {
    project: { type: 'string', default: process.cwd() },
    'json-delta-max': { type: 'string', default: '200' },
    'json-delta-pct': { type: 'string', default: '30' },
    'json-delta-rationale': { type: 'string' },
    handoff: { type: 'string', default: '' },
    strict: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const deltaMax = Number(values['json-delta-max']);
const deltaPct = Number(values['json-delta-pct']);
if (!Number.isFinite(deltaMax) || deltaMax < 0 || !Number.isFinite(deltaPct) || deltaPct < 0) {
  const msg = 'Invalid --json-delta-max or --json-delta-pct (expected non-negative numbers).';
  if (values.json) process.stdout.write(JSON.stringify({ ok: false, errors: [msg], warnings: [] }, null, 2) + '\n');
  else process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(2);
}

const projectRoot = path.resolve(values.project);
const errors = [];
const warnings = [];
const concerns = [];
let jsonFilesChecked = 0;

const requiredCore = ['PROJECT.md', 'STYLE_ANCHOR.md', 'departments/MOC.md', 'departments/registry.yaml'];
if (!fs.existsSync(path.join(projectRoot, 'PROJECT.md'))) {
  const msg = `No PROJECT.md found at ${projectRoot} (run inside a bootstrapped game repo under Projects/<slug>/)`;
  if (values.json) process.stdout.write(JSON.stringify({ ok: false, errors: [msg], warnings: [] }, null, 2) + '\n');
  else process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(2);
}

for (const req of requiredCore) {
  if (!fs.existsSync(path.join(projectRoot, req))) {
    errors.push(`Missing required studio anchor file: ${req}`);
  }
}

function walkMarkdown(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdown(full, acc);
    else if (entry.isFile() && entry.name.endsWith('.md')) acc.push(full);
  }
  return acc;
}

const deptDir = path.join(projectRoot, 'departments');
const mdFiles = walkMarkdown(deptDir);

for (const file of mdFiles) {
  const rel = path.relative(projectRoot, file).replace(/\\/g, '/');
  const text = fs.readFileSync(file, 'utf8');

  if (rel !== 'departments/MOC.md') {
    const fmMatch = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
    if (!fmMatch) {
      warnings.push(`${rel}: missing YAML frontmatter (expected title, owner, status: draft|locked)`);
    } else if (!/^\s*status\s*:\s*["']?(draft|locked)["']?\s*$/m.test(fmMatch[1])) {
      errors.push(`${rel}: frontmatter missing valid 'status: draft | locked'`);
    }
  }

  if (/\[SYNC-REQUIRED\]|sync-required/i.test(text)) {
    warnings.push(`${rel}: contains unresolved [SYNC-REQUIRED] marker`);
  }

  for (const m of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]+)?\)/g)) {
    const link = m[1];
    if (/^(https?:|mailto:)/i.test(link) || link.includes('<')) continue;
    if (!fs.existsSync(path.resolve(path.dirname(file), link))) {
      errors.push(`${rel}: broken relative link '${link}'`);
    }
  }
}

const regFile = path.join(deptDir, 'registry.yaml');
if (fs.existsSync(regFile)) {
  const rawReg = fs.readFileSync(regFile, 'utf8');
  const regText = rawReg.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n');
  if (/\[SYNC-REQUIRED\]|sync-required/i.test(regText)) {
    warnings.push('departments/registry.yaml: contains unresolved [SYNC-REQUIRED] marker');
  }
  for (const m of regText.matchAll(/^\s*(?:owner|data_path)\s*:\s*["']?([^"'\r\n#]+)["']?/gm)) {
    const target = m[1].trim();
    if (target && !fs.existsSync(path.join(projectRoot, target))) {
      errors.push(`departments/registry.yaml: referenced path '${target}' does not exist`);
    }
  }
  for (const m of regText.matchAll(/consumers\s*:\s*\[([^\]]*)\]/g)) {
    const items = m[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    for (const c of items) {
      if (!fs.existsSync(path.join(projectRoot, c))) {
        errors.push(`departments/registry.yaml: consumer path '${c}' does not exist`);
      }
    }
  }

  // Validate optional budgets block numeric fields in registry.yaml.
  const budgetMatch = regText.match(/^budgets\s*:\s*\r?\n((?:[ \t]+[^\r\n]+\r?\n?)*)/m);
  if (budgetMatch) {
    const blockLines = budgetMatch[1].split(/\r?\n/).filter(l => l.trim() && !/^\s*#/.test(l));
    for (const line of blockLines) {
      const kv = line.match(/^\s+([a-zA-Z0-9_]+)\s*:\s*([^\r\n#]+)/);
      if (!kv) {
        errors.push(`departments/registry.yaml: malformed budgets entry '${line.trim()}'`);
        continue;
      }
      const key = kv[1];
      const rawVal = kv[2].trim();
      if (key.endsWith('_gate')) {
        if (!rawVal.replace(/^["']|["']$/g, '').trim()) {
          errors.push(`departments/registry.yaml: budgets.${key} must be a non-empty string`);
        }
        continue;
      }
      const num = Number(rawVal);
      if (rawVal === '' || !Number.isFinite(num) || num < 0) {
        errors.push(`departments/registry.yaml: budgets.${key} must be a non-negative number (got '${rawVal}')`);
      }
    }
  }
}

// Validate optional lexical_guard block in STYLE_ANCHOR.md.
const stylePath = path.join(projectRoot, 'STYLE_ANCHOR.md');
if (fs.existsSync(stylePath)) {
  const styleText = fs.readFileSync(stylePath, 'utf8');
  if (/^\s*lexical_guard\s*:/m.test(styleText)) {
    const hasBanned = /^\s*banned_terms\s*:/m.test(styleText);
    if (!hasBanned) {
      errors.push('STYLE_ANCHOR.md: lexical_guard block must define banned_terms');
    } else {
      const emptyInline = /^\s*banned_terms\s*:\s*\[\s*\]/m.test(styleText);
      const hasItems = /^\s*-\s+\S+/m.test(styleText.slice(styleText.indexOf('banned_terms:'))) || /^\s*banned_terms\s*:\s*\[[^\]]+\]/m.test(styleText);
      if (!emptyInline && !hasItems) {
        warnings.push('STYLE_ANCHOR.md: lexical_guard.banned_terms has no items');
      }
    }
  }
}

// Validate minimal JSON-Schema subset (type, required, properties, enum, additionalProperties:false).
function matchesJsonType(val, expected) {
  if (expected === 'null') return val === null;
  if (expected === 'array') return Array.isArray(val);
  if (expected === 'object') return val !== null && typeof val === 'object' && !Array.isArray(val);
  if (expected === 'integer') return typeof val === 'number' && Number.isInteger(val);
  if (expected === 'number') return typeof val === 'number' && Number.isFinite(val);
  if (expected === 'string') return typeof val === 'string';
  if (expected === 'boolean') return typeof val === 'boolean';
  return true;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

function validateJsonSchema(value, schema, jsonPath, out) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return;
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some(t => matchesJsonType(value, t))) {
      out.push(`${jsonPath}: expected type ${types.join('|')}`);
      return;
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.some(opt => deepEqual(value, opt))) {
    out.push(`${jsonPath}: value not in enum [${schema.enum.map(v => JSON.stringify(v)).join(', ')}]`);
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, reqKey)) {
          out.push(`${jsonPath}: missing required property '${reqKey}'`);
        }
      }
    }
    const props = schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? schema.properties
      : null;
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!props || !Object.prototype.hasOwnProperty.call(props, key)) {
          out.push(`${jsonPath}: additional property '${key}' not allowed`);
        }
      }
    }
    if (props) {
      for (const [key, subSchema] of Object.entries(props)) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          validateJsonSchema(value[key], subSchema, `${jsonPath}.${key}`, out);
        }
      }
    }
  }
}

function countLines(text) {
  if (!text) return 0;
  const parts = text.split(/\r?\n/);
  return /\r?\n$/.test(text) ? parts.length - 1 : parts.length;
}

function readRationale() {
  const flagProvided = values['json-delta-rationale'] !== undefined;
  let raw = flagProvided ? values['json-delta-rationale'].trim() : '';
  if (flagProvided && !raw) {
    errors.push('Invalid json_delta_rationale: empty');
    return '';
  }
  if (!raw && values.handoff) {
    const hPath = path.resolve(values.handoff);
    if (fs.existsSync(hPath)) {
      const content = fs.readFileSync(hPath, 'utf8').replace(/\r\n/g, '\n');
      const m = content.match(/^[ \t]*(?:[-*][ \t]*)?\*{0,2}json_delta_rationale\*{0,2}[ \t]*:[ \t]*(.*)$/im);
      if (m) {
        raw = m[1].trim();
        if (!raw) {
          errors.push('Invalid json_delta_rationale: empty');
          return '';
        }
      }
    }
  }
  if (!raw) return '';
  if (raw.replace(/\s+/g, '').length < 10) {
    errors.push(`Invalid json_delta_rationale '${raw}': must contain at least 10 non-space characters`);
    return '';
  }
  return raw;
}

function isDataJsonTarget(rel) {
  return /^data\/.+\.json$/i.test(rel) || /(?:^|\/)[^/]*manifest[^/]*\.json$/i.test(rel);
}

function walkJsonTargets(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJsonTargets(full, acc);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
      const rel = path.relative(projectRoot, full).replace(/\\/g, '/');
      if (isDataJsonTarget(rel)) acc.push(rel);
    }
  }
  return acc;
}

function findSiblingSchema(rel, fullPath) {
  if (/\.schema\.json$/i.test(rel)) return null;
  const base = path.basename(rel, '.json');
  const candidates = [
    path.join(path.dirname(fullPath), `${base}.schema.json`),
    path.join(projectRoot, 'data', `${base}.schema.json`)
  ];
  return candidates.find(p => fs.existsSync(p)) || null;
}

function validateDataJsonFile(rel) {
  const fullPath = path.join(projectRoot, rel);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return false;
  jsonFilesChecked++;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    errors.push(`${rel}: invalid JSON (${err.message})`);
    return false;
  }
  const schemaPath = findSiblingSchema(rel, fullPath);
  if (schemaPath) {
    const schemaRel = path.relative(projectRoot, schemaPath).replace(/\\/g, '/');
    try {
      const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
      const schemaErrors = [];
      validateJsonSchema(parsed, schema, '$', schemaErrors);
      for (const se of schemaErrors) {
        errors.push(`${rel} (${schemaRel}): ${se}`);
      }
    } catch (err) {
      errors.push(`${schemaRel}: invalid JSON schema (${err.message})`);
    }
  }
  return true;
}

// P3: audit changed data/**/*.json and *manifest*.json against git HEAD.
const jsonDeltaRationales = [];
const headCheck = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' });
if (!headCheck.error && headCheck.status === 0) {
  const prefixRes = spawnSync('git', ['rev-parse', '--show-prefix'], { cwd: projectRoot, encoding: 'utf8' });
  const repoPrefix = prefixRes.status === 0 ? prefixRes.stdout.trim() : '';
  const diffRes = spawnSync('git', ['-c', 'core.quotepath=false', 'diff', '--relative', '--no-renames', '--numstat', 'HEAD', '--', '.'], {
    cwd: projectRoot,
    encoding: 'utf8'
  });
  const rationale = readRationale();
  if (!diffRes.error && diffRes.status === 0) {
    for (const line of diffRes.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const [addStr, delStr] = parts;
      const rel = parts.slice(2).join('\t').replace(/\\/g, '/');
      if (!isDataJsonTarget(rel)) continue;
      if (!validateDataJsonFile(rel)) continue;
      if (addStr !== '-' && delStr !== '-') {
        const added = Number(addStr);
        const deleted = Number(delStr);
        const delta = added + deleted;
        const prevRes = spawnSync('git', ['show', `HEAD:${repoPrefix}${rel}`], { cwd: projectRoot, encoding: 'utf8' });
        const prevLines = prevRes.status === 0 ? countLines(prevRes.stdout) : 0;
        const threshold = Math.max(deltaMax, prevLines * (deltaPct / 100));
        if (delta > threshold) {
          if (rationale) {
            jsonDeltaRationales.push({ file: rel, delta, threshold, rationale });
            warnings.push(`P3 override applied: ${rel} +${added}/-${deleted} (${delta} lines, threshold ${threshold}) — rationale: "${rationale}"`);
          } else {
            const msg = `CONCERNS: ${rel} line delta ${delta} (+${added}/-${deleted}) exceeds threshold ${threshold} (max=${deltaMax}, ${deltaPct}% of ${prevLines} prev lines); supply --json-delta-rationale or json_delta_rationale: in handoff`;
            concerns.push(msg);
            if (values.strict) errors.push(msg);
            else warnings.push(msg);
          }
        }
      }
    }
  }
  const untrackedRes = spawnSync('git', ['-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard', '--', '.'], {
    cwd: projectRoot,
    encoding: 'utf8'
  });
  if (!untrackedRes.error && untrackedRes.status === 0) {
    for (const raw of untrackedRes.stdout.split(/\r?\n/)) {
      const rel = raw.trim().replace(/\\/g, '/');
      if (!rel || !isDataJsonTarget(rel)) continue;
      warnings.push(`NOT_ASSESSED: ${rel} is untracked (not in git diff HEAD); stage or commit to run line-delta gate`);
      validateDataJsonFile(rel);
    }
  }
} else {
  warnings.push('P3 data-JSON gate: NOT_ASSESSED (no git HEAD)');
  for (const rel of walkJsonTargets(projectRoot)) {
    validateDataJsonFile(rel);
  }
}

const ok = errors.length === 0;
if (values.json) {
  process.stdout.write(JSON.stringify({
    tool: 'check-sync',
    ok,
    project: projectRoot,
    docsChecked: mdFiles.length,
    jsonFilesChecked,
    jsonDeltaRationales,
    concerns,
    errors,
    warnings
  }, null, 2) + '\n');
} else {
  for (const e of errors) process.stdout.write(`ERROR: ${e}\n`);
  for (const w of warnings) process.stdout.write(`WARN: ${w}\n`);
  process.stdout.write(`Sync check (${mdFiles.length} docs): ${errors.length} error(s), ${warnings.length} warning(s).\n`);
}
process.exit(ok ? 0 : 1);
