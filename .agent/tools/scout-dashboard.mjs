#!/usr/bin/env node
// Local HTTP session efficiency dashboard for Local Context Scout (127.0.0.1:4319).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openContextDb, resolveDbPath } from './lib/context-db.mjs';

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(TOOLS_DIR, '..', '..');
const UI_DIR = path.join(TOOLS_DIR, 'dashboard');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8'
};

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function querySummary(db) {
  const agg = db.prepare(`
    SELECT
      COUNT(*) AS totalQueries,
      COALESCE(SUM(baseline_tokens_est - cloud_tokens_est), 0) AS netTokensSaved,
      COALESCE(AVG(savings_pct), 0) AS avgSavingsPct,
      COALESCE(AVG(cache_hit) * 100, 0) AS cacheHitPct,
      COALESCE(AVG(citation_valid_pct), 100) AS citationValidPct,
      COALESCE(AVG(reread_miss) * 100, 0) AS rereadMissPct,
      COALESCE(AVG(latency_ms), 0) AS avgLatencyMs
    FROM telemetry_events
  `).get();

  const cpDist = db.prepare(`
    SELECT cp, COUNT(*) AS count
    FROM telemetry_events
    GROUP BY cp
    ORDER BY cp
  `).all();

  return { ...agg, cpDistribution: cpDist };
}

function querySessions(db) {
  return db.prepare(`
    SELECT
      session_id AS sessionId,
      COUNT(*) AS queries,
      COALESCE(SUM(baseline_tokens_est - cloud_tokens_est), 0) AS tokensSaved,
      ROUND(COALESCE(AVG(savings_pct), 0), 1) AS avgSavingsPct,
      ROUND(COALESCE(AVG(cache_hit) * 100, 0), 1) AS cacheHitPct,
      ROUND(COALESCE(AVG(reread_miss) * 100, 0), 1) AS rereadMissPct,
      MAX(created_at) AS lastSeen
    FROM telemetry_events
    GROUP BY session_id
    ORDER BY lastSeen DESC
    LIMIT 50
  `).all();
}

function querySessionDetail(db, sessionId) {
  return db.prepare(`
    SELECT id, intent, cp, model, query, hits_count AS hitsCount,
           cloud_tokens_est AS cloudTokensEst, baseline_tokens_est AS baselineTokensEst,
           savings_pct AS savingsPct, cache_hit AS cacheHit, fallback_used AS fallbackUsed,
           citation_valid_pct AS citationValidPct, reread_miss AS rereadMiss,
           latency_ms AS latencyMs, created_at AS createdAt
    FROM telemetry_events
    WHERE session_id = ?
    ORDER BY id DESC
    LIMIT 100
  `).all(sessionId);
}

function queryEvals(db) {
  return db.prepare(`
    SELECT id, run_id AS runId, model, total_cases AS totalCases,
           recall_pct AS recallPct, contract_recall_pct AS contractRecallPct,
           citation_honesty_pct AS citationHonestyPct, negative_pass_pct AS negativePassPct,
           avg_savings_pct AS avgSavingsPct, p50_ms AS p50Ms, p95_ms AS p95Ms,
           passed, created_at AS createdAt
    FROM eval_runs
    ORDER BY id DESC
    LIMIT 30
  `).all();
}

export function createDashboardServer(dbPath = resolveDbPath(WORKSPACE_ROOT)) {
  const db = openContextDb(dbPath);
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/api/summary') return sendJson(res, 200, querySummary(db));
    if (url.pathname === '/api/sessions') return sendJson(res, 200, { sessions: querySessions(db) });
    if (url.pathname === '/api/session') {
      const id = url.searchParams.get('id') || 'default-session';
      return sendJson(res, 200, { sessionId: id, events: querySessionDetail(db, id) });
    }
    if (url.pathname === '/api/evals') return sendJson(res, 200, { evals: queryEvals(db) });

    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const filePath = path.resolve(UI_DIR, rel);
    if (!filePath.startsWith(UI_DIR) || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'text/plain; charset=utf-8' });
    fs.createReadStream(filePath).pipe(res);
  });
}

async function runSelfTest(jsonMode) {
  const server = createDashboardServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const checks = await Promise.all([
      fetch(`${base}/api/summary`).then(r => r.json()),
      fetch(`${base}/api/sessions`).then(r => r.json()),
      fetch(`${base}/api/evals`).then(r => r.json()),
      fetch(`${base}/`).then(r => ({ status: r.status }))
    ]);
    const ok = checks[3].status === 200 && typeof checks[0].totalQueries === 'number'
      && Array.isArray(checks[1].sessions) && Array.isArray(checks[2].evals);
    const out = { ok, port, endpointsChecked: 4 };
    process.stdout.write(jsonMode ? `${JSON.stringify(out)}\n` : `Self-test ok=${ok} (4 endpoints verified)\n`);
    process.exit(ok ? 0 : 1);
  } finally {
    server.close();
  }
}

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4319' },
    'self-test': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  }
});

if (values.help) {
  process.stdout.write('Usage: node --no-warnings scout-dashboard.mjs [--port 4319] [--self-test] [--json]\n');
  process.exit(0);
}

if (values['self-test']) {
  runSelfTest(values.json).catch(err => {
    process.stderr.write(`ERROR: ${err.message}\n`);
    process.exit(2);
  });
} else {
  const port = Number(values.port) || 4319;
  const server = createDashboardServer();
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`Local Context Scout Dashboard listening on http://127.0.0.1:${port}\n`);
  });
}
