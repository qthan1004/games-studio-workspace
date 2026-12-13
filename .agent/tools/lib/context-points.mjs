// Context Point 1-10 matrix, fast auto-scorer, and dynamic Ollama model router.

export const CP_MATRIX = Object.freeze({
  1: Object.freeze({ topK: 2, lines: 15, numCtx: 0, inputMax: 0, outputMax: 180, passes: 0, tier: 'fts5-direct' }),
  2: Object.freeze({ topK: 3, lines: 25, numCtx: 8192, inputMax: 1200, outputMax: 200, passes: 1, tier: 'fast' }),
  3: Object.freeze({ topK: 5, lines: 35, numCtx: 8192, inputMax: 2000, outputMax: 250, passes: 1, tier: 'fast' }),
  4: Object.freeze({ topK: 5, lines: 40, numCtx: 8192, inputMax: 2400, outputMax: 240, passes: 1, tier: 'fast' }),
  5: Object.freeze({ topK: 6, lines: 45, numCtx: 8192, inputMax: 3000, outputMax: 260, passes: 1, tier: 'fast' }),
  6: Object.freeze({ topK: 7, lines: 50, numCtx: 8192, inputMax: 3600, outputMax: 280, passes: 1, tier: 'fast' }),
  7: Object.freeze({ topK: 8, lines: 55, numCtx: 8192, inputMax: 4200, outputMax: 300, passes: 1, tier: 'fast' }),
  8: Object.freeze({ topK: 10, lines: 65, numCtx: 8192, inputMax: 4800, outputMax: 340, passes: 1, tier: 'balanced' }),
  9: Object.freeze({ topK: 16, lines: 75, numCtx: 8192, inputMax: 4500, outputMax: 420, passes: 2, tier: 'balanced' }),
  10: Object.freeze({ topK: 24, lines: 80, numCtx: 8192, inputMax: 4500, outputMax: 480, passes: 3, tier: 'balanced' })
});

const TIER_PREFERENCES = {
  fast: ['qwen3:4b-instruct', 'qwen3:4b', 'qwen3:8b', 'qwen2.5-coder:14b'],
  balanced: ['qwen3:8b', 'qwen2.5-coder:14b', 'qwen3:4b-instruct', 'qwen3:4b'],
  'coder-deep': ['qwen2.5-coder:14b', 'qwen3:8b', 'qwen3:4b-instruct', 'qwen3:4b']
};

export function getCpConfig(cp, intent = 'search') {
  const clamped = Math.max(1, Math.min(10, Number(cp) || 4));
  const base = CP_MATRIX[clamped];
  const tier = intent === 'review' && clamped >= 8 ? 'coder-deep' : base.tier;
  const isContractLlm = intent === 'contract' && clamped >= 2;
  const passes = isContractLlm ? 1 : base.passes;
  const outputMax = intent === 'contract' ? Math.min(base.outputMax, 320) : base.outputMax;
  return { cp: clamped, ...base, tier, passes, outputMax };
}

export function scoreContextPoint({
  intent = 'search',
  query = '',
  exactHits = 0,
  ftsHits = 0,
  distinctFiles = 0,
  diffFiles = 0
} = {}) {
  const files = Math.max(0, Number(distinctFiles) || 0);
  const exact = Math.max(0, Number(exactHits) || 0);
  const fts = Math.max(0, Number(ftsHits) || 0);
  const diff = Math.max(0, Number(diffFiles) || 0);
  const looksExactId = /^[A-Za-z0-9_.-]{2,40}$/.test(String(query || '').trim());

  if (intent === 'review') {
    const scope = Math.max(diff, files);
    if (scope <= 2) return 4;
    if (scope <= 5) return 6;
    if (scope <= 12) return 8;
    if (scope <= 18) return 9;
    return 10;
  }

  if (intent === 'contract') {
    if (exact >= 1 && exact <= 2 && files <= 1) return 1;
    if (files <= 3) return 4;
    if (files <= 7) return 6;
    if (files <= 12) return 8;
    if (files <= 18) return 9;
    return 10;
  }

  if (intent === 'overview') {
    if (files <= 5) return 5;
    if (files <= 10) return 7;
    if (files <= 18) return 9;
    return 10;
  }

  if (intent === 'packet') {
    if (files <= 4) return 5;
    if (files <= 8) return 7;
    if (files <= 14) return 8;
    return 9;
  }

  if ((exact >= 1 && exact <= 2 && files <= 1 && fts <= 3) || (looksExactId && fts <= 2 && files <= 1)) return 1;
  if (files <= 1 && fts <= 4) return 2;
  if (files <= 2) return 3;
  if (files <= 3) return 4;
  if (files <= 5) return 5;
  if (files <= 8) return 6;
  if (files <= 12) return 7;
  if (files <= 16) return 8;
  if (files <= 22) return 9;
  return 10;
}

function matchModel(candidate, available) {
  const lower = candidate.toLowerCase();
  const exact = available.find(m => m.toLowerCase() === lower);
  if (exact) return exact;
  return available.find(m => m.toLowerCase().startsWith(lower)) || null;
}

export function resolveModelRoute({
  cp,
  intent = 'search',
  availableModels = [],
  overrideModel = '',
  noLlm = false
} = {}) {
  const cfg = getCpConfig(cp, intent);
  if (noLlm || cfg.tier === 'fts5-direct' || cfg.numCtx === 0) {
    return { mode: 'fts5-direct', tier: cfg.tier, model: null, fallbackUsed: false };
  }

  const list = Array.isArray(availableModels) ? availableModels.filter(Boolean) : [];
  if (overrideModel) {
    const matched = list.length ? (matchModel(overrideModel, list) || overrideModel) : overrideModel;
    return { mode: 'llm', tier: cfg.tier, model: matched, fallbackUsed: false };
  }

  const prefs = TIER_PREFERENCES[cfg.tier] || TIER_PREFERENCES.balanced;
  for (let i = 0; i < prefs.length; i++) {
    const found = matchModel(prefs[i], list);
    if (found) {
      return { mode: 'llm', tier: cfg.tier, model: found, fallbackUsed: i > 0 };
    }
  }

  if (list.length > 0) {
    return { mode: 'llm', tier: cfg.tier, model: list[0], fallbackUsed: true };
  }
  return { mode: 'fts5-direct', tier: cfg.tier, model: null, fallbackUsed: true };
}
