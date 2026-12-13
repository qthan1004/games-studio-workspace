#!/usr/bin/env node
// Zero-cloud-token deterministic A/B/C evaluator for Local Context Scout.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openContextDb, resolveDbPath } from './lib/context-db.mjs';
import { getEvalDataset } from './lib/eval-dataset.mjs';
import { generateOllama } from './lib/ollama-client.mjs';
import { runScout } from './local-scout.mjs';

const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const USAGE = `Usage: node --no-warnings scout-eval.mjs [--models <m1,m2>] [--failures-only] [--no-llm] [--json] [--report] [--help]

Runs the 18-case Ground-Truth benchmark with 0 cloud tokens and emits a compact <350-token scorecard.
`;

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function matchesExpected(targets, expectedPaths) {
  const hitPaths = targets.map(t => t.path.replace(/\\/g, '/'));
  return expectedPaths.every(exp => hitPaths.some(hp => hp === exp || hp.startsWith(exp)));
}

async function evaluateModel(modelName, dataset, noLlm) {
  if (!noLlm) {
    try {
      await generateOllama({ model: modelName, userPrompt: 'OK', numCtx: 8192, numPredict: 2 });
    } catch { /* ignore warmup failure */ }
  }
  const results = [];
  for (const tc of dataset) {
    if (!fs.existsSync(tc.project)) {
      results.push({ id: tc.id, skipped: true, passed: true, reason: 'missing-project-dir' });
      continue;
    }
    const res = await runScout({
      intent: tc.intent,
      project: tc.project,
      query: tc.query,
      model: noLlm ? '' : modelName,
      noLlm,
      noCache: true,
      session: `eval-${modelName}`,
      workspaceRoot: WORKSPACE_ROOT
    });

    let passed = false;
    if (tc.isNegative) {
      passed = res.targets.length === 0 && res.digest.includes('NOT FOUND');
    } else {
      passed = matchesExpected(res.targets, tc.expectedPaths);
    }

    results.push({
      id: tc.id,
      cp: res.cp,
      isContract: Boolean(tc.isContract),
      isNegative: Boolean(tc.isNegative),
      passed,
      hits: res.targets.length,
      citationValidPct: res.citationValidPct,
      savingsPct: res.savingsPct,
      latencyMs: res.latencyMs,
      expectedPaths: tc.expectedPaths,
      gotPaths: res.targets.slice(0, 5).map(t => t.path)
    });
  }

  let cacheHitMs = 0;
  const posCase = dataset.find(tc => !tc.isNegative && fs.existsSync(tc.project));
  if (posCase) {
    const cacheOpts = {
      intent: posCase.intent, project: posCase.project, query: posCase.query,
      model: noLlm ? '' : modelName, noLlm, noCache: false,
      session: `eval-${modelName}-cache`, workspaceRoot: WORKSPACE_ROOT
    };
    await runScout(cacheOpts);
    const cachedRes = await runScout(cacheOpts);
    cacheHitMs = cachedRes.cacheHit ? cachedRes.latencyMs : 9999;
  }

  const active = results.filter(r => !r.skipped);
  const pos = active.filter(r => !r.isNegative);
  const contracts = active.filter(r => r.isContract);
  const negatives = active.filter(r => r.isNegative);

  const recallPct = pos.length ? Number(((pos.filter(r => r.passed).length / pos.length) * 100).toFixed(1)) : 100;
  const contractRecallPct = contracts.length ? Number(((contracts.filter(r => r.passed).length / contracts.length) * 100).toFixed(1)) : 100;
  const citationHonestyPct = active.length ? Number((active.reduce((a, r) => a + r.citationValidPct, 0) / active.length).toFixed(1)) : 100;
  const negativePassPct = negatives.length ? Number(((negatives.filter(r => r.passed).length / negatives.length) * 100).toFixed(1)) : 100;
  const avgSavingsPct = pos.length ? Number((pos.reduce((a, r) => a + r.savingsPct, 0) / pos.length).toFixed(1)) : 100;
  const latencies = active.map(r => r.latencyMs).sort((a, b) => a - b);
  const cp8Latencies = active.filter(r => (r.cp || 4) <= 8).map(r => r.latencyMs).sort((a, b) => a - b);
  const p50Ms = percentile(latencies, 50);
  const p95Ms = percentile(cp8Latencies.length ? cp8Latencies : latencies, 95);
  const allP95Ms = percentile(latencies, 95);

  const passedThresholds =
    recallPct >= 90 &&
    contractRecallPct === 100 &&
    citationHonestyPct === 100 &&
    negativePassPct === 100 &&
    avgSavingsPct >= 65 &&
    cacheHitMs < 10 &&
    (noLlm ? p95Ms <= 300 : (p50Ms <= 4000 && p95Ms <= 8000));

  return {
    model: noLlm ? 'fts5-direct' : modelName,
    totalCases: active.length,
    recallPct,
    contractRecallPct,
    citationHonestyPct,
    negativePassPct,
    avgSavingsPct,
    p50Ms,
    p95Ms,
    allP95Ms,
    cacheHitMs,
    passed: passedThresholds,
    failures: active.filter(r => !r.passed)
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      models: { type: 'string', default: 'qwen3:4b-instruct,qwen3:8b,qwen2.5-coder:14b' },
      'failures-only': { type: 'boolean', default: false },
      'no-llm': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      report: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    }
  });

  if (values.help) {
    process.stdout.write(USAGE);
    process.exit(0);
  }

  const noLlm = Boolean(values['no-llm']);
  const modelList = noLlm ? ['fts5-direct'] : values.models.split(',').map(s => s.trim()).filter(Boolean);
  const dataset = getEvalDataset(WORKSPACE_ROOT);
  const runId = crypto.randomUUID().slice(0, 8);
  const db = openContextDb(resolveDbPath(WORKSPACE_ROOT));

  const summaries = [];
  for (const m of modelList) {
    const summary = await evaluateModel(m, dataset, noLlm);
    summaries.push(summary);
    db.prepare(`
      INSERT INTO eval_runs (
        run_id, model, total_cases, recall_pct, contract_recall_pct, citation_honesty_pct,
        negative_pass_pct, avg_savings_pct, p50_ms, p95_ms, passed, report_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      runId, summary.model, summary.totalCases, summary.recallPct, summary.contractRecallPct,
      summary.citationHonestyPct, summary.negativePassPct, summary.avgSavingsPct,
      summary.p50Ms, summary.p95Ms, summary.passed ? 1 : 0,
      JSON.stringify(summary.failures), new Date().toISOString()
    );
  }

  if (values.json) {
    process.stdout.write(JSON.stringify({ runId, noLlm, summaries }, null, 2) + '\n');
    return;
  }

  process.stdout.write(`Local Context Scout Eval (${runId}) | Cases=${dataset.length} | Mode=${noLlm ? 'fts5-direct' : 'llm'}\n`);
  for (const s of summaries) {
    process.stdout.write(
      `[${s.passed ? 'PASS' : 'FAIL'}] ${s.model} | Recall=${s.recallPct}% Contract=${s.contractRecallPct}% ` +
      `Honesty=${s.citationHonestyPct}% Neg=${s.negativePassPct}% Savings=${s.avgSavingsPct}% p50=${s.p50Ms}ms p95=${s.p95Ms}ms allP95=${s.allP95Ms}ms cacheHit=${s.cacheHitMs}ms\n`
    );
    if (values['failures-only'] || s.failures.length > 0) {
      for (const f of s.failures.slice(0, 5)) {
        process.stdout.write(`  FAIL ${f.id}: got=[${f.gotPaths.join(', ')}] expected=[${f.expectedPaths.join(', ')}]\n`);
      }
    }
  }
}

main().catch(err => {
  process.stderr.write(`ERROR: ${err.message}\n`);
  process.exit(2);
});
