import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  chunkFileContent, chunkMarkdown, extractSymbols, shouldExcludePath, vnFold
} from '../lib/context-chunker.mjs';
import { openContextDb, sanitizeFtsQuery, searchChunksFts, searchExactSymbols, syncProjectIndex } from '../lib/context-db.mjs';
import { CP_MATRIX, getCpConfig, resolveModelRoute, scoreContextPoint } from '../lib/context-points.mjs';
import { stripThinkTags, validateCitations } from '../lib/ollama-client.mjs';
import { runScout } from '../local-scout.mjs';

test('CP_MATRIX and scoreContextPoint cover CP 1..10 and review coder-deep routing', () => {
  assert.equal(Object.keys(CP_MATRIX).length, 10);
  assert.equal(CP_MATRIX[1].tier, 'fts5-direct');
  assert.equal(getCpConfig(8, 'review').tier, 'coder-deep');
  assert.equal(getCpConfig(8, 'search').tier, 'balanced');

  const cp1 = scoreContextPoint({ intent: 'search', query: 'PSV-01', exactHits: 1, ftsHits: 1, distinctFiles: 1 });
  assert.equal(cp1, 1);

  const cpReview = scoreContextPoint({ intent: 'review', diffFiles: 10, distinctFiles: 10 });
  assert.equal(cpReview, 8);

  const routeOffline = resolveModelRoute({ cp: 4, intent: 'search', availableModels: [], noLlm: false });
  assert.equal(routeOffline.mode, 'fts5-direct');
  assert.equal(routeOffline.fallbackUsed, true);

  const routeFast = resolveModelRoute({
    cp: 3, intent: 'search', availableModels: ['qwen3:4b-instruct-q4', 'qwen3:8b']
  });
  assert.equal(routeFast.model, 'qwen3:4b-instruct-q4');
  assert.equal(routeFast.fallbackUsed, false);
});

test('vnFold and shouldExcludePath handle đ/Đ and cold archives', () => {
  assert.equal(vnFold('Đặc Tả Chiến Đấu Độ Khó'), 'Dac Ta Chien Dau Do Kho');
  assert.equal(shouldExcludePath('node_modules/pkg/index.js'), true);
  assert.equal(shouldExcludePath('wiki/archive/old.md'), true);
  assert.equal(shouldExcludePath('99_Archived_Outdated/doc.md'), true);
  assert.equal(shouldExcludePath('01_Nghien_Cuu_Tham_Chieu/ref.md'), true);
  assert.equal(shouldExcludePath('wiki/archive/old.md', { includeArchived: true }), false);
  assert.equal(shouldExcludePath('departments/02_game_design/combat.md'), false);
});

test('chunkMarkdown preserves breadcrumbs across >90 line sub-chunks and blob guard skips .md', () => {
  const longLines = ['# Top', '## SubSection'];
  for (let i = 1; i <= 120; i++) longLines.push(`Line ${i} content`);
  const mdText = longLines.join('\n');
  const chunks = chunkMarkdown('departments/gdd.md', mdText);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks[0].body.startsWith('[departments/gdd.md > Top]'));
  for (const c of chunks.slice(1)) {
    assert.ok(c.body.startsWith('[departments/gdd.md > Top > SubSection]'));
    assert.ok(c.startLine >= 1 && c.endLine >= c.startLine);
  }

  // .md > 256KB must NOT be capped as data_blob_summary.
  const bigMd = chunkFileContent('departments/huge.md', mdText, 300000);
  assert.equal(bigMd.chunks[0].kind, 'markdown_section');

  // .json > 256KB MUST emit 1 data_blob_summary chunk.
  const bigJson = chunkFileContent('data/wiki-db.json', '{"items":[1,2,3]}', 300000);
  assert.equal(bigJson.chunks.length, 1);
  assert.equal(bigJson.chunks[0].kind, 'data_blob_summary');
});

test('extractSymbols captures code declarations, registry IDs, and domain IDs', () => {
  const syms = extractSymbols('src/combat.ts', 'export class CombatEngine {}\n// PSV-01 and TW_F05');
  const names = syms.map(s => s.symbol);
  assert.ok(names.includes('CombatEngine'));
  assert.ok(names.includes('PSV-01'));
  assert.ok(names.includes('TW_F05'));
});

test('SQLite FTS5 incremental sync, hyphenated IDs, vnFold search, and contract mode', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-test-'));
  try {
    const proj = path.join(tmpDir, 'proj');
    fs.mkdirSync(path.join(proj, 'departments'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'wiki', 'archive'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'departments', 'registry.yaml'), 'items:\n  - id: PSV-01\n', 'utf8');
    fs.writeFileSync(path.join(proj, 'departments', 'gdd.md'), '# Chiến Đấu\nPSV-01 kích hoạt phản đòn.\n', 'utf8');
    fs.writeFileSync(path.join(proj, 'wiki', 'archive', 'old.md'), 'LegacyArchivedToken99\n', 'utf8');

    const dbPath = path.join(tmpDir, 'db', 'index.sqlite');
    const db = openContextDb(dbPath);
    const sync1 = syncProjectIndex(db, proj);
    assert.equal(sync1.indexed, 2);
    const sync2 = syncProjectIndex(db, proj);
    assert.equal(sync2.indexed, 0);

    assert.equal(sanitizeFtsQuery('PSV-01'), '"PSV-01"');
    const ftsVn = searchChunksFts(db, proj, 'Chien Dau phan don', 5);
    assert.ok(ftsVn.length >= 1);
    const exact = searchExactSymbols(db, proj, 'PSV-01');
    assert.ok(exact.length >= 2);
    db.close();

    const scoutRes = await runScout({
      intent: 'contract', project: proj, query: 'PSV-01', noLlm: true, dbPath, workspaceRoot: tmpDir
    });
    assert.ok(scoutRes.targets.length >= 2);
    assert.equal(scoutRes.citationValidPct, 100);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* ignore Windows WAL lock */ }
  }
});

test('stripThinkTags and validateCitations reject non-existent files and clamp lines', () => {
  assert.equal(stripThinkTags('<think>hidden</think>Visible'), 'Visible');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-cite-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'line1\nline2\nline3\n', 'utf8');
    const { valid, rejected } = validateCitations([
      { path: 'a.txt', startLine: 2, endLine: 999 },
      { path: 'missing.txt', startLine: 1, endLine: 5 }
    ], tmpDir);
    assert.equal(valid.length, 1);
    assert.equal(valid[0].endLine, 4);
    assert.equal(rejected.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Tier-1 fast cache hits in <10ms, invalidates on file change, and exact filename boost surfaces wiki-db.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-cache-'));
  try {
    const proj = path.join(tmpDir, 'proj');
    fs.mkdirSync(path.join(proj, 'data'), { recursive: true });
    const dbFile = path.join(proj, 'data', 'wiki-db.json');
    fs.writeFileSync(dbFile, '{"items":[1,2,3]}'.repeat(20000), 'utf8');

    const dbPath = path.join(tmpDir, 'db', 'index.sqlite');
    const opts = {
      intent: 'search', project: proj, query: 'data_blob_summary wiki-db.json',
      noLlm: true, dbPath, workspaceRoot: tmpDir
    };
    const r1 = await runScout(opts);
    assert.equal(r1.cacheHit, false);
    assert.ok(r1.targets.some(t => t.path === 'data/wiki-db.json'));

    const r2 = await runScout(opts);
    assert.equal(r2.cacheHit, true);
    assert.ok(r2.latencyMs < 10, `Expected <10ms cache hit, got ${r2.latencyMs}ms`);

    fs.appendFileSync(dbFile, ' ', 'utf8');
    const r3 = await runScout(opts);
    assert.equal(r3.cacheHit, false);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* ignore Windows WAL lock */ }
  }
});
