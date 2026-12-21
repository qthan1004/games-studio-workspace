import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const DEFAULT_BUDGETS = {
  max_entities: 60,
  max_orphan_consumers: 0,
  max_systems: 12,
  max_assets: 120,
  max_levels: 20
};

export function resolveWorkspace() {
  if (process.env.STUDIO_WORKSPACE) return path.resolve(process.env.STUDIO_WORKSPACE);
  return path.resolve(import.meta.dirname, '..', '..', '..');
}

export function findProjectRoot(startDir) {
  let dir = path.resolve(startDir || process.cwd());
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'PROJECT.md')) && fs.existsSync(path.join(dir, 'departments', 'MOC.md'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function getProjectSlug(projectRoot) {
  const projPath = path.join(projectRoot, 'PROJECT.md');
  if (fs.existsSync(projPath)) {
    const head = fs.readFileSync(projPath, 'utf8').slice(0, 1500);
    const m = head.match(/^\s*slug\s*:\s*["']?([a-zA-Z0-9_.-]+)["']?\s*$/m);
    if (m) return m[1];
  }
  return path.basename(projectRoot);
}

export function sha1(text) {
  return crypto.createHash('sha1').update(String(text || ''), 'utf8').digest('hex');
}

export function getGitStatusInfo(projectRoot) {
  const res = spawnSync('git', ['status', '--porcelain'], { cwd: projectRoot, encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    return { isGit: false, porcelain: '', hash: sha1('no-git') };
  }
  const porcelain = res.stdout.replace(/\r\n/g, '\n').trimEnd();
  return { isGit: true, porcelain, hash: sha1(porcelain) };
}

export function parseBudgets(regText) {
  const budgets = { ...DEFAULT_BUDGETS };
  const match = regText.match(/^budgets\s*:\s*\r?\n((?:[ \t]+[^\r\n]+\r?\n?)*)/m);
  if (!match) return budgets;
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const kv = line.match(/^\s+([a-zA-Z0-9_]+)\s*:\s*([^\r\n#]+)/);
    if (!kv) continue;
    const num = Number(kv[2].trim());
    if (Number.isFinite(num) && num >= 0) budgets[kv[1]] = num;
  }
  return budgets;
}

export function parseRegistryEntities(regText) {
  const clean = regText.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n');
  const sectionMatch = clean.match(/^entities\s*:\s*(?:\[\s*\]|\r?\n([\s\S]*?))(?=^[a-zA-Z0-9_]+\s*:|(?![\s\S]))/m);
  const entities = [];
  if (!sectionMatch || !sectionMatch[1]) return entities;
  const lines = sectionMatch[1].split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    const idMatch = line.match(/^\s*-\s+id\s*:\s*["']?([^"'\r\n]+)["']?/);
    if (idMatch) {
      if (current) entities.push(current);
      current = { id: idMatch[1].trim(), consumers: [] };
      continue;
    }
    if (current) {
      const consInline = line.match(/^\s+consumers\s*:\s*\[([^\]]*)\]/);
      if (consInline) {
        current.consumers = consInline[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      }
    }
  }
  if (current) entities.push(current);
  return entities;
}

export function countRegistryStats(regText) {
  const entities = parseRegistryEntities(regText);
  let consumerCount = 0;
  let orphanCount = 0;
  for (const ent of entities) {
    consumerCount += ent.consumers.length;
    if (ent.consumers.length === 0) orphanCount++;
  }
  return { entityCount: entities.length, consumerCount, orphanCount, entities };
}

export function parseLexicalGuard(styleText) {
  const guardIdx = styleText.search(/^\s*lexical_guard\s*:/m);
  if (guardIdx < 0) return [];
  const slice = styleText.slice(guardIdx);
  const inline = slice.match(/^\s*banned_terms\s*:\s*\[([^\]]*)\]/m);
  if (inline) {
    return inline[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  }
  const block = slice.match(/^\s*banned_terms\s*:\s*\r?\n((?:[ \t]+-\s+[^\r\n]+\r?\n?)*)/m);
  if (!block) return [];
  const terms = [];
  for (const line of block[1].split(/\r?\n/)) {
    const m = line.match(/^\s+-\s+["']?([^"'\r\n]+)["']?/);
    if (m) terms.push(m[1].trim());
  }
  return terms;
}

export function scanBannedTerms(text, bannedTerms) {
  if (!bannedTerms || bannedTerms.length === 0) return [];
  const lower = text.toLowerCase();
  return bannedTerms.filter(term => lower.includes(term.toLowerCase()));
}
