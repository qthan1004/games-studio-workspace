#!/usr/bin/env node
// Single CLI router for Local Context Scout: 5 intents, CP 1-10, FTS5/exact_symbols, and Ollama synthesis.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { getCpConfig, resolveModelRoute, scoreContextPoint } from './lib/context-points.mjs';
import {
  openContextDb, recordTelemetry, resolveDbPath,
  searchChunksFts, searchExactSymbols, syncProjectIndex
} from './lib/context-db.mjs';
import { listAvailableModels, synthesizeDigest, validateCitations } from './lib/ollama-client.mjs';

const VALID_INTENTS = new Set(['overview', 'search', 'contract', 'packet', 'review']);
const DEFAULT_WORKSPACE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const USAGE = `Usage: node --no-warnings local-scout.mjs --intent <overview|search|contract|packet|review> --project <path> [--query <text>] [--cp auto|1..10] [--model <name>] [--no-llm] [--session <id>] [--include-archived] [--json]`;

function getGitDiffFiles(projectRoot) {
  try {
    const out = execFileSync('git', ['diff', '--name-only', 'HEAD'], {
      cwd: projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    });
    return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function literalScanContract(db, projectRoot, query) {
  const tokens = [...new Set((String(query || '').match(/[A-Za-z0-9_-]{2,}/g) || []))];
  if (tokens.length === 0) return [];
  const rows = db.prepare('SELECT rel_path, kind, start_line, body FROM chunks WHERE project_root = ?').all(projectRoot);
  const hits = [];
  const seen = new Set();
  for (const row of rows) {
    if (!tokens.some(t => row.body.includes(t))) continue;
    const lines = row.body.split('\n');
    const offset = row.kind === 'markdown_section' ? 1 : 0;
    for (let i = offset; i < lines.length; i++) {
      if (!tokens.some(t => lines[i].includes(t))) continue;
      const ln = row.start_line + i - offset;
      const k = `${row.rel_path}:${ln}`;
      if (!seen.has(k)) {
        seen.add(k);
        hits.push({ rel_path: row.rel_path, symbol: tokens[0], kind: 'literal', start_line: ln, end_line: ln });
      }
    }
  }
  return hits;
}

function gatherOverviewChunks(db, projectRoot, query, limit) {
  const rows = db.prepare(`
    SELECT c.id, c.rel_path, c.kind, c.breadcrumb, c.start_line, c.end_line, c.body, f.sha1, f.line_count
    FROM chunks c JOIN files f ON c.file_id = f.id
    WHERE c.project_root = ? AND (
      c.rel_path IN ('PROJECT.md', 'STYLE_ANCHOR.md', 'departments/MOC.md', 'departments/registry.yaml')
      OR c.rel_path LIKE 'departments/%'
    )
    ORDER BY CASE WHEN c.rel_path IN ('PROJECT.md', 'STYLE_ANCHOR.md', 'departments/MOC.md', 'departments/registry.yaml') THEN 0 ELSE 1 END, c.rel_path, c.start_line
    LIMIT ?
  `).all(projectRoot, limit * 4);
  const priority = samplePerFile(rows, 1, limit);
  if (!query) return priority;
  const fts = searchChunksFts(db, projectRoot, query, limit);
  const seen = new Set(priority.map(r => r.id));
  for (const r of fts) {
    if (!seen.has(r.id) && priority.length < limit) priority.push(r);
  }
  return priority.slice(0, limit);
}

function samplePerFile(chunks, maxPerFile = 2, maxTotal = 16) {
  const counts = new Map();
  const out = [];
  for (const c of chunks) {
    const n = counts.get(c.rel_path) || 0;
    if (n >= maxPerFile) continue;
    counts.set(c.rel_path, n + 1);
    out.push(c);
    if (out.length >= maxTotal) break;
  }
  return out;
}

function buildDeterministicDigest(intent, query, targets, exactHits) {
  if (targets.length === 0 && exactHits.length === 0) {
    return `NOT FOUND in indexed context for query "${query}".`;
  }
  const lines = [`Deterministic ${intent} hits (${targets.length} target(s)):`];
  for (const t of targets.slice(0, 40)) {
    lines.push(`- ${t.path}#L${t.startLine}-L${t.endLine}`);
  }
  if (targets.length > 40) lines.push(`- ... and ${targets.length - 40} more coordinates.`);
  return lines.join('\n');
}

function emitTelemetry(db, workspaceRoot, event) {
  recordTelemetry(db, event);
  const jsonlPath = path.join(workspaceRoot, '.agent-runs', 'context-scout', 'scout-metrics.jsonl');
  fs.mkdirSync(path.dirname(jsonlPath), { recursive: true });
  fs.appendFileSync(jsonlPath, JSON.stringify(event) + '\n', 'utf8');
}

export async function runScout(opts = {}) {
  const t0 = performance.now();
  const intent = VALID_INTENTS.has(opts.intent) ? opts.intent : 'search';
  const projectRoot = path.resolve(opts.project || process.cwd());
  const workspaceRoot = path.resolve(opts.workspaceRoot || DEFAULT_WORKSPACE);
  const query = String(opts.query || '').trim();
  const sessionId = String(opts.session || 'default-session');
  const includeArchived = Boolean(opts.includeArchived);
  const noLlm = Boolean(opts.noLlm);
  const cpArg = String(opts.cp || 'auto');
  const modelArg = noLlm ? '__no_llm__' : String(opts.model || '');
  const lookupKey = crypto.createHash('sha256')
    .update(`${projectRoot}|${intent}|${cpArg}|${modelArg}|${includeArchived}|${query || 'project overview'}`)
    .digest('hex');

  const dbPath = opts.dbPath || resolveDbPath(workspaceRoot);
  const db = openContextDb(dbPath);
  try {
  if (!opts.noCache && intent !== 'review') {
    const cached = db.prepare('SELECT ref_files_json, response_json FROM digest_cache WHERE lookup_key = ?').get(lookupKey);
    if (cached) {
      const refFiles = JSON.parse(cached.ref_files_json);
      let fresh = Array.isArray(refFiles) && refFiles.length > 0;
      for (const rf of refFiles) {
        if (!fresh) break;
        try {
          const st = fs.statSync(rf.absPath);
          if (st.mtimeMs !== rf.mtimeMs || st.size !== rf.size) fresh = false;
        } catch { fresh = false; }
      }
      if (fresh) {
        const parsed = JSON.parse(cached.response_json);
        const latencyMs = Number((performance.now() - t0).toFixed(2));
        const createdAt = new Date().toISOString();
        emitTelemetry(db, workspaceRoot, {
          sessionId, projectRoot, intent, cp: parsed.cp, model: parsed.model, query: query || 'project overview',
          hitsCount: parsed.targets.length, cloudTokensEst: parsed.cloudTokensEst, baselineTokensEst: parsed.baselineTokensEst,
          savingsPct: parsed.savingsPct, cacheHit: true, fallbackUsed: false,
          citationValidPct: parsed.citationValidPct, rereadMiss: false, latencyMs, createdAt
        });
        return {
          tool: 'local-scout', intent, projectRoot, query: query || 'project overview',
          ...parsed, cacheHit: true, fallbackUsed: false, latencyMs,
          syncStats: { totalFiles: 0, indexed: 0, skipped: 0, removed: 0 }
        };
      }
    }
  }
  const syncStats = syncProjectIndex(db, projectRoot, { includeArchived });

  const diffFiles = intent === 'review' ? getGitDiffFiles(projectRoot) : [];
  const effectiveQuery = query || (diffFiles.length ? diffFiles.slice(0, 5).join(' ') : 'project overview');

  const exactSymHits = searchExactSymbols(db, projectRoot, effectiveQuery);
  const literalHits = intent === 'contract' ? literalScanContract(db, projectRoot, effectiveQuery) : [];
  const ftsInitial = intent === 'overview'
    ? gatherOverviewChunks(db, projectRoot, query, 12)
    : searchChunksFts(db, projectRoot, effectiveQuery, 30);

  const distinctFiles = new Set([
    ...exactSymHits.map(h => h.rel_path),
    ...literalHits.map(h => h.rel_path),
    ...ftsInitial.map(h => h.rel_path)
  ]).size;

  const cp = opts.cp && opts.cp !== 'auto'
    ? Math.max(1, Math.min(10, Number(opts.cp) || 4))
    : scoreContextPoint({
        intent,
        query: effectiveQuery,
        exactHits: exactSymHits.length + literalHits.length,
        ftsHits: ftsInitial.length,
        distinctFiles,
        diffFiles: diffFiles.length
      });

  const cpConfig = getCpConfig(cp, intent);
  const availableModels = noLlm || cp === 1 ? [] : await listAvailableModels();
  const route = resolveModelRoute({
    cp, intent, availableModels, overrideModel: opts.model || '', noLlm
  });

  // Uncapped 100% deterministic targets for contract; Top-K for other intents.
  const selectedChunks = intent === 'contract'
    ? samplePerFile(ftsInitial, 2, Math.max(cpConfig.topK, 12))
    : ftsInitial.slice(0, cpConfig.topK);

  const rawTargets = [];
  const seenCoord = new Set();
  const addCoord = (p, s, e) => {
    const k = `${p}:${s}:${e}`;
    if (seenCoord.has(k)) return;
    seenCoord.add(k);
    rawTargets.push({ path: p, startLine: s, endLine: e });
  };

  if (intent === 'contract') {
    for (const h of [...exactSymHits, ...literalHits]) addCoord(h.rel_path, h.start_line, h.end_line);
  }
  for (const c of selectedChunks) addCoord(c.rel_path, c.start_line, c.end_line);

  const { valid: targets, rejected: rejectedCitations } = validateCitations(rawTargets, projectRoot);
  const cacheKey = crypto.createHash('sha256')
    .update(`${projectRoot}|${intent}|${cp}|${route.model || 'none'}|${effectiveQuery}|${selectedChunks.map(c => `${c.rel_path}:${c.start_line}:${c.sha1}`).join('|')}`)
    .digest('hex');

  let digest = '';
  let fallbackUsed = route.fallbackUsed;
  if (route.mode === 'llm' && route.model && selectedChunks.length > 0) {
    try {
      const extraNote = intent === 'contract'
        ? `Total deterministic matches: ${targets.length}. Summarize blast radius without truncating impact.`
        : '';
      const llmRes = await synthesizeDigest({
        model: route.model, intent, query: effectiveQuery, snippets: selectedChunks, cpConfig, extraNote
      });
      digest = llmRes.text || buildDeterministicDigest(intent, effectiveQuery, targets, exactSymHits);
    } catch {
      fallbackUsed = true;
      digest = buildDeterministicDigest(intent, effectiveQuery, targets, exactSymHits);
    }
  } else {
    digest = buildDeterministicDigest(intent, effectiveQuery, targets, exactSymHits);
  }

  const baselineFiles = [...new Set(targets.map(t => t.path))];
  let baselineBytes = 0;
  const refFiles = [];
  for (const rel of baselineFiles) {
    const absPath = path.join(projectRoot, rel);
    try {
      const st = fs.statSync(absPath);
      baselineBytes += st.size;
      refFiles.push({ absPath, mtimeMs: st.mtimeMs, size: st.size });
    } catch { /* ignore */ }
  }
  const baselineTokensEst = Math.max(1500, Math.round(baselineBytes / 4));
  const sliceTokens = targets.slice(0, cpConfig.topK).reduce((acc, t) => acc + (t.endLine - t.startLine + 1) * 10, 0);
  const cloudTokensEst = Math.round(digest.length / 4) + Math.min(sliceTokens, baselineTokensEst);
  const savingsPct = Number(Math.max(0, ((baselineTokensEst - cloudTokensEst) / baselineTokensEst) * 100).toFixed(1));
  const citationValidPct = rawTargets.length === 0 ? 100 : Number(((targets.length / rawTargets.length) * 100).toFixed(1));
  const createdAt = new Date().toISOString();
  const payload = {
    cp, mode: route.mode, tier: route.tier, model: route.model || 'fts5-direct',
    targets, digest, citationValidPct, rejectedCitationsCount: rejectedCitations.length,
    savingsPct, baselineTokensEst, cloudTokensEst
  };
  if (intent !== 'review') {
    db.prepare(`
      INSERT OR REPLACE INTO digest_cache (lookup_key, cache_key, project_root, intent, cp, model, query, ref_files_json, response_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(lookupKey, cacheKey, projectRoot, intent, cp, payload.model, effectiveQuery, JSON.stringify(refFiles), JSON.stringify(payload), createdAt);
  }

  const latencyMs = Number((performance.now() - t0).toFixed(2));
  emitTelemetry(db, workspaceRoot, {
    sessionId, projectRoot, intent, cp, model: payload.model, query: effectiveQuery,
    hitsCount: targets.length, cloudTokensEst, baselineTokensEst, savingsPct,
    cacheHit: false, fallbackUsed, citationValidPct, rereadMiss: false, latencyMs, createdAt
  });

  return {
    tool: 'local-scout', intent, projectRoot, query: effectiveQuery,
    ...payload, cacheHit: false, fallbackUsed, latencyMs, syncStats
  };
  } finally {
    db.close();
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const { values } = parseArgs({
    options: {
      intent: { type: 'string', default: 'search' }, project: { type: 'string', default: process.cwd() },
      query: { type: 'string', default: '' }, cp: { type: 'string', default: 'auto' },
      model: { type: 'string', default: '' }, 'no-llm': { type: 'boolean', default: false },
      'no-cache': { type: 'boolean', default: false }, session: { type: 'string', default: 'default-session' },
      'include-archived': { type: 'boolean', default: false }, json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    }
  });
  if (values.help) { process.stdout.write(USAGE); process.exit(0); }
  runScout({
    intent: values.intent, project: values.project, query: values.query, cp: values.cp,
    model: values.model, noLlm: values['no-llm'], noCache: values['no-cache'],
    session: values.session, includeArchived: values['include-archived']
  }).then(res => {
    if (values.json) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(`[local-scout] intent=${res.intent} cp=${res.cp} model=${res.model} hits=${res.targets.length} savings=${res.savingsPct}% (${res.latencyMs}ms)\n${res.digest}\n`);
  }).catch(err => { process.stderr.write(`ERROR: ${err.message}\n`); process.exit(2); });
}
