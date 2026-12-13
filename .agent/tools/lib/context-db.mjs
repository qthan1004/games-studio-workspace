// SQLite FTS5 + exact_symbols + cache + telemetry storage via Node v22 node:sqlite.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chunkFileContent, shouldExcludePath, vnFold } from './context-chunker.mjs';

const INDEXABLE_EXTS = new Set([
  '.md', '.yaml', '.yml', '.json', '.csv', '.tsv',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.cs', '.gd', '.html', '.css', '.txt'
]);

export function resolveDbPath(workspaceRoot) {
  return path.join(workspaceRoot, '.agent-runs', 'context-scout', 'context-index.sqlite');
}

export function openContextDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY,
      project_root TEXT NOT NULL,
      rel_path TEXT NOT NULL,
      abs_path TEXT NOT NULL,
      sha1 TEXT NOT NULL,
      mtime_ms REAL NOT NULL,
      size_bytes INTEGER NOT NULL,
      line_count INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_root, rel_path)
    );
    CREATE TABLE IF NOT EXISTS chunks (
      id INTEGER PRIMARY KEY,
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      project_root TEXT NOT NULL,
      rel_path TEXT NOT NULL,
      kind TEXT NOT NULL,
      breadcrumb TEXT NOT NULL,
      start_line INTEGER NOT NULL,
      end_line INTEGER NOT NULL,
      body TEXT NOT NULL,
      body_folded TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
      breadcrumb,
      body,
      body_folded,
      content='chunks',
      content_rowid='id',
      tokenize="unicode61 remove_diacritics 2 tokenchars '_-'"
    );
    CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
      INSERT INTO chunks_fts(rowid, breadcrumb, body, body_folded)
      VALUES (new.id, new.breadcrumb, new.body, new.body_folded);
    END;
    CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
      INSERT INTO chunks_fts(chunks_fts, rowid, breadcrumb, body, body_folded)
      VALUES ('delete', old.id, old.breadcrumb, old.body, old.body_folded);
    END;
    CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON chunks BEGIN
      INSERT INTO chunks_fts(chunks_fts, rowid, breadcrumb, body, body_folded)
      VALUES ('delete', old.id, old.breadcrumb, old.body, old.body_folded);
      INSERT INTO chunks_fts(rowid, breadcrumb, body, body_folded)
      VALUES (new.id, new.breadcrumb, new.body, new.body_folded);
    END;
    CREATE TABLE IF NOT EXISTS exact_symbols (
      id INTEGER PRIMARY KEY,
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      project_root TEXT NOT NULL,
      rel_path TEXT NOT NULL,
      symbol TEXT NOT NULL,
      symbol_lower TEXT NOT NULL,
      kind TEXT NOT NULL,
      start_line INTEGER NOT NULL,
      end_line INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exact_sym_lower ON exact_symbols(project_root, symbol_lower);
    CREATE INDEX IF NOT EXISTS idx_exact_sym_exact ON exact_symbols(project_root, symbol);
    CREATE TABLE IF NOT EXISTS digest_cache (
      lookup_key TEXT PRIMARY KEY,
      cache_key TEXT NOT NULL,
      project_root TEXT NOT NULL,
      intent TEXT NOT NULL,
      cp INTEGER NOT NULL,
      model TEXT NOT NULL,
      query TEXT NOT NULL,
      ref_files_json TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS telemetry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      project_root TEXT NOT NULL,
      intent TEXT NOT NULL,
      cp INTEGER NOT NULL,
      model TEXT NOT NULL,
      query TEXT NOT NULL,
      hits_count INTEGER NOT NULL,
      cloud_tokens_est INTEGER NOT NULL,
      baseline_tokens_est INTEGER NOT NULL,
      savings_pct REAL NOT NULL,
      cache_hit INTEGER NOT NULL,
      fallback_used INTEGER NOT NULL,
      citation_valid_pct REAL NOT NULL,
      reread_miss INTEGER NOT NULL,
      latency_ms REAL NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS eval_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      model TEXT NOT NULL,
      total_cases INTEGER NOT NULL,
      recall_pct REAL NOT NULL,
      contract_recall_pct REAL NOT NULL,
      citation_honesty_pct REAL NOT NULL,
      negative_pass_pct REAL NOT NULL,
      avg_savings_pct REAL NOT NULL,
      p50_ms REAL NOT NULL,
      p95_ms REAL NOT NULL,
      passed INTEGER NOT NULL,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const cacheCols = db.prepare('PRAGMA table_info(digest_cache)').all();
  if (cacheCols.length > 0 && !cacheCols.some(c => c.name === 'lookup_key')) {
    db.exec(`DROP TABLE digest_cache; CREATE TABLE digest_cache (lookup_key TEXT PRIMARY KEY, cache_key TEXT NOT NULL, project_root TEXT NOT NULL, intent TEXT NOT NULL, cp INTEGER NOT NULL, model TEXT NOT NULL, query TEXT NOT NULL, ref_files_json TEXT NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL);`);
  }
  return db;
}

function walkFiles(rootDir, includeArchived) {
  const results = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (shouldExcludePath(rel, { includeArchived })) continue;
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile() && INDEXABLE_EXTS.has(path.extname(ent.name).toLowerCase())) {
        results.push({ full, rel });
      }
    }
  }
  return results;
}

export function syncProjectIndex(db, projectRoot, { includeArchived = false } = {}) {
  const normRoot = path.resolve(projectRoot);
  const diskFiles = walkFiles(normRoot, includeArchived);
  const existingRows = db.prepare('SELECT id, rel_path, sha1, mtime_ms, size_bytes FROM files WHERE project_root = ?').all(normRoot);
  const existingMap = new Map(existingRows.map(r => [r.rel_path, r]));
  const diskSet = new Set(diskFiles.map(f => f.rel));

  const delFile = db.prepare('DELETE FROM files WHERE id = ?');
  const upsertFile = db.prepare(`
    INSERT INTO files (project_root, rel_path, abs_path, sha1, mtime_ms, size_bytes, line_count, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_root, rel_path) DO UPDATE SET
      abs_path=excluded.abs_path, sha1=excluded.sha1, mtime_ms=excluded.mtime_ms,
      size_bytes=excluded.size_bytes, line_count=excluded.line_count, updated_at=excluded.updated_at
    RETURNING id
  `);
  const delChunks = db.prepare('DELETE FROM chunks WHERE file_id = ?');
  const delSyms = db.prepare('DELETE FROM exact_symbols WHERE file_id = ?');
  const insChunk = db.prepare(`
    INSERT INTO chunks (file_id, project_root, rel_path, kind, breadcrumb, start_line, end_line, body, body_folded)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insSym = db.prepare(`
    INSERT INTO exact_symbols (file_id, project_root, rel_path, symbol, symbol_lower, kind, start_line, end_line)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let indexed = 0;
  let skipped = 0;
  let removed = 0;
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    for (const row of existingRows) {
      if (!diskSet.has(row.rel_path)) {
        delFile.run(row.id);
        removed++;
      }
    }

    for (const { full, rel } of diskFiles) {
      let stat;
      try { stat = fs.statSync(full); } catch { continue; }
      const prev = existingMap.get(rel);
      if (prev && prev.mtime_ms === stat.mtimeMs && prev.size_bytes === stat.size) {
        skipped++;
        continue;
      }
      const raw = fs.readFileSync(full, 'utf8');
      const sha1 = crypto.createHash('sha1').update(raw).digest('hex');
      const lineCount = raw.replace(/\r\n/g, '\n').split('\n').length;
      const { id: fileId } = upsertFile.get(normRoot, rel, full, sha1, stat.mtimeMs, stat.size, lineCount, now);

      if (prev && prev.sha1 === sha1) {
        skipped++;
        continue;
      }

      delChunks.run(fileId);
      delSyms.run(fileId);
      const { chunks, symbols } = chunkFileContent(rel, raw, stat.size);
      for (const c of chunks) {
        insChunk.run(fileId, normRoot, rel, c.kind, c.breadcrumb, c.startLine, c.endLine, c.body, vnFold(c.body));
      }
      for (const s of symbols) {
        insSym.run(fileId, normRoot, rel, s.symbol, s.symbolLower, s.kind, s.startLine, s.endLine);
      }
      indexed++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { totalFiles: diskFiles.length, indexed, skipped, removed };
}

export function sanitizeFtsQuery(query) {
  const folded = vnFold(query);
  const tokens = folded.match(/[A-Za-z0-9_-]+/g) || [];
  const unique = [...new Set(tokens.filter(t => t.length >= 1))].slice(0, 14);
  if (unique.length === 0) return '';
  return unique.map(t => {
    const clean = t.replace(/"/g, '');
    return clean.length >= 8 ? `"${clean}"*` : `"${clean}"`;
  }).join(' OR ');
}

export function searchChunksFts(db, projectRoot, query, limit = 15) {
  const normRoot = path.resolve(projectRoot);
  const seen = new Set();
  const boosted = [];
  const fileTokens = [...new Set(String(query || '').match(/[A-Za-z0-9_.-]+\.[A-Za-z0-9]+/g) || [])];
  if (fileTokens.length > 0) {
    const fStmt = db.prepare(`SELECT c.id, c.rel_path, c.kind, c.breadcrumb, c.start_line, c.end_line, c.body, f.sha1, f.line_count, 0 AS rank FROM chunks c JOIN files f ON c.file_id = f.id WHERE c.project_root = ? AND LOWER(c.rel_path) LIKE '%' || LOWER(?) ORDER BY LENGTH(c.rel_path) ASC, c.start_line ASC LIMIT 3`);
    for (const ft of fileTokens) {
      for (const r of fStmt.all(normRoot, ft)) { if (!seen.has(r.id)) { seen.add(r.id); boosted.push(r); } }
    }
  }
  const matchExpr = sanitizeFtsQuery(query);
  if (!matchExpr) return boosted.slice(0, limit);
  const stmt = db.prepare(`SELECT c.id, c.rel_path, c.kind, c.breadcrumb, c.start_line, c.end_line, c.body, f.sha1, f.line_count, bm25(chunks_fts, 4.0, 1.0, 1.0) AS rank FROM chunks_fts JOIN chunks c ON chunks_fts.rowid = c.id JOIN files f ON c.file_id = f.id WHERE chunks_fts MATCH ? AND c.project_root = ? ORDER BY rank LIMIT ?`);
  for (const r of stmt.all(matchExpr, normRoot, limit)) { if (!seen.has(r.id)) { seen.add(r.id); boosted.push(r); } }
  return boosted.slice(0, limit);
}

export function searchExactSymbols(db, projectRoot, query) {
  const normRoot = path.resolve(projectRoot);
  const tokens = (String(query || '').match(/[A-Za-z0-9_-]{2,}/g) || []).slice(0, 8);
  if (tokens.length === 0) return [];
  const placeholders = tokens.map(() => '?').join(', ');
  const lowers = tokens.map(t => t.toLowerCase());
  const stmt = db.prepare(`
    SELECT rel_path, symbol, kind, start_line, end_line
    FROM exact_symbols
    WHERE project_root = ? AND symbol_lower IN (${placeholders})
    ORDER BY rel_path, start_line
  `);
  return stmt.all(normRoot, ...lowers);
}

export function recordTelemetry(db, event) {
  db.prepare(`
    INSERT INTO telemetry_events (
      session_id, project_root, intent, cp, model, query, hits_count,
      cloud_tokens_est, baseline_tokens_est, savings_pct, cache_hit,
      fallback_used, citation_valid_pct, reread_miss, latency_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    event.sessionId, event.projectRoot, event.intent, event.cp, event.model || 'none',
    event.query, event.hitsCount, event.cloudTokensEst, event.baselineTokensEst,
    event.savingsPct, event.cacheHit ? 1 : 0, event.fallbackUsed ? 1 : 0,
    event.citationValidPct, event.rereadMiss ? 1 : 0, event.latencyMs, event.createdAt
  );
}
