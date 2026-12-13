// Ollama HTTP client, think-tag stripping, CP 9-10 map-reduce, and disk citation validator.
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

export const FROZEN_SYSTEM_PREFIX = [
  'You are Local Context Scout, a strict code and GDD retrieval summarizer.',
  'Rules:',
  '1. ONLY cite file paths and line ranges explicitly provided in the Context Snippets.',
  '2. NEVER invent file paths, function names, symbol IDs, or line numbers.',
  '3. If the snippets do not contain the requested feature or symbol, state clearly: "NOT FOUND in indexed context."',
  '4. Output concise bullet points with exact coordinates in format `path#Lstart-Lend`.',
  '5. Keep output to at most 6 short bullets (<160 words total); stop immediately after listing key facts and path#Lstart-Lend citations.'
].join('\n');

export function stripThinkTags(text) {
  return String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export async function listAvailableModels(host = DEFAULT_OLLAMA_HOST, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${host}/api/tags`, { signal: controller.signal });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.models) ? data.models.map(m => m.name).filter(Boolean) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function generateOllama({
  host = DEFAULT_OLLAMA_HOST,
  model,
  systemPrefix = FROZEN_SYSTEM_PREFIX,
  userPrompt,
  numCtx = 4096,
  numPredict = 450,
  timeoutMs = 45000
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const keepAlive = model.includes('14b') ? '2m' : '5m';
    const res = await fetch(`${host}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        system: systemPrefix,
        prompt: userPrompt,
        think: false,
        stream: false,
        keep_alive: keepAlive,
        options: {
          num_ctx: numCtx,
          num_predict: numPredict,
          temperature: 0.1
        }
      })
    });
    if (!res.ok) {
      throw new Error(`Ollama HTTP ${res.status}`);
    }
    const data = await res.json();
    return {
      text: stripThinkTags(data.response || ''),
      evalCount: data.eval_count || 0,
      promptEvalCount: data.prompt_eval_count || 0
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildSnippetPrompt({ intent, query, snippets, extraNote = '' }) {
  const header = `Intent: ${intent}\nQuery: ${query}\n${extraNote ? `Note: ${extraNote}\n` : ''}--- Context Snippets ---\n`;
  const body = snippets.map(s => {
    const snippetBody = s.body.length > 1400 ? s.body.slice(0, 1400) + '\n...[truncated]' : s.body;
    return `### ${s.rel_path}#L${s.start_line}-L${s.end_line}\n${snippetBody}`;
  }).join('\n\n');
  return `${header}${body}\n\nProvide a concise digest with exact path#Lstart-Lend citations.`;
}

export async function synthesizeDigest({
  host = DEFAULT_OLLAMA_HOST,
  model,
  intent,
  query,
  snippets,
  cpConfig,
  extraNote = ''
}) {
  const passes = Math.max(1, cpConfig.passes || 1);
  if (passes === 1 || snippets.length <= 4) {
    const charBudget = (cpConfig.inputMax || 3000) * 3.0;
    const trimmed = [];
    let chars = 0;
    for (const s of snippets) {
      if (chars + s.body.length > charBudget && trimmed.length > 0) break;
      trimmed.push(s);
      chars += s.body.length;
    }
    const prompt = buildSnippetPrompt({ intent, query, snippets: trimmed, extraNote });
    return generateOllama({
      host,
      model,
      userPrompt: prompt,
      numCtx: cpConfig.numCtx || 4096,
      numPredict: cpConfig.outputMax || 450
    });
  }

  // Stateless Map-Reduce across CP 9-10 batches.
  const batchSize = Math.ceil(snippets.length / passes);
  const partials = [];
  for (let i = 0; i < snippets.length; i += batchSize) {
    const batch = snippets.slice(i, i + batchSize);
    const mapPrompt = buildSnippetPrompt({ intent, query, snippets: batch, extraNote });
    const res = await generateOllama({
      host,
      model,
      userPrompt: mapPrompt,
      numCtx: cpConfig.numCtx || 8192,
      numPredict: Math.min(240, cpConfig.outputMax || 240)
    });
    partials.push(res.text);
  }

  const reducePrompt = [
    `Intent: ${intent}`,
    `Query: ${query}`,
    'Merge these partial digests into one deduplicated summary preserving exact path#Lstart-Lend citations:',
    partials.map((p, idx) => `[Batch ${idx + 1}]\n${p}`).join('\n\n')
  ].join('\n\n');

  return generateOllama({
    host,
    model,
    userPrompt: reducePrompt,
    numCtx: cpConfig.numCtx || 8192,
    numPredict: cpConfig.outputMax || 500
  });
}

export function validateCitations(citations, projectRoot) {
  const normRoot = path.resolve(projectRoot);
  const valid = [];
  const rejected = [];
  const lineCache = new Map();

  for (const c of citations || []) {
    const rel = String(c.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel) { rejected.push({ ...c, reason: 'empty-path' }); continue; }
    const abs = path.resolve(normRoot, rel);
    if (!abs.startsWith(normRoot) || !fs.existsSync(abs)) {
      rejected.push({ ...c, reason: 'missing-file' });
      continue;
    }
    let totalLines = lineCache.get(abs);
    if (totalLines === undefined) {
      totalLines = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').split('\n').length;
      lineCache.set(abs, totalLines);
    }
    const startLine = Math.max(1, Math.min(totalLines, Number(c.startLine) || 1));
    const endLine = Math.max(startLine, Math.min(totalLines, Number(c.endLine) || startLine));
    valid.push({ path: rel, startLine, endLine });
  }
  return { valid, rejected };
}
