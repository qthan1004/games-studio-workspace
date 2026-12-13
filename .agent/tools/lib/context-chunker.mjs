// Vietnamese diacritic folding, cold-archive excludes, format-aware blob guard, and chunking.
import path from 'node:path';

export const ALWAYS_EXCLUDE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'Library', 'Temp', '.agent-runs', '.cache'
]);
export const ARCHIVE_EXCLUDE_DIRS = new Set([
  '01_Nghien_Cuu_Tham_Chieu', '99_Archived_Outdated', 'archive'
]);
export const DATA_BLOB_EXTS = new Set(['.json', '.csv', '.tsv', '.yaml', '.yml']);
export const DATA_BLOB_LIMIT_BYTES = 262144;
export const DOMAIN_ID_RE = /\b([A-Z]{2,5}-\d{1,3}[A-Z]?|B\d{2}[A-Z]?|SB_[A-Z0-9_]+|TW_F\d+|DG_F\d+|HC\d{2}|MC\d{2})\b/g;

export function vnFold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function shouldExcludePath(relPath, { includeArchived = false } = {}) {
  const normalized = String(relPath || '').replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  for (const seg of segments) {
    if (ALWAYS_EXCLUDE_DIRS.has(seg)) return true;
    if (!includeArchived && ARCHIVE_EXCLUDE_DIRS.has(seg)) return true;
  }
  return false;
}

function buildBreadcrumb(relPath, stack) {
  const parts = [relPath, stack.h1, stack.h2, stack.h3].filter(Boolean);
  return `[${parts.join(' > ')}]`;
}

function splitWithOverlap(lines, startLine1, maxLines = 90, overlap = 5) {
  const windows = [];
  if (lines.length <= maxLines) {
    windows.push({ startLine: startLine1, endLine: startLine1 + lines.length - 1, lines });
    return windows;
  }
  const step = Math.max(1, maxLines - overlap);
  for (let i = 0; i < lines.length; i += step) {
    const slice = lines.slice(i, i + maxLines);
    const s = startLine1 + i;
    windows.push({ startLine: s, endLine: s + slice.length - 1, lines: slice });
    if (i + maxLines >= lines.length) break;
  }
  return windows;
}

export function chunkMarkdown(relPath, content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const stack = { h1: '', h2: '', h3: '' };
  const sections = [];
  let currentStart = 1;
  let currentLines = [];
  let currentStack = { ...stack };

  const flush = (endLine) => {
    if (currentLines.length === 0) return;
    sections.push({ startLine: currentStart, endLine, lines: currentLines, stack: currentStack });
    currentLines = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = /^(#{1,3})\s+(.+)$/.exec(line);
    if (m) {
      flush(i);
      const level = m[1].length;
      const title = m[2].trim();
      if (level === 1) { stack.h1 = title; stack.h2 = ''; stack.h3 = ''; }
      else if (level === 2) { stack.h2 = title; stack.h3 = ''; }
      else { stack.h3 = title; }
      currentStart = i + 1;
      currentStack = { ...stack };
    }
    currentLines.push(line);
  }
  flush(lines.length);

  const chunks = [];
  for (const sec of sections) {
    const breadcrumb = buildBreadcrumb(relPath, sec.stack);
    for (const win of splitWithOverlap(sec.lines, sec.startLine, 90, 5)) {
      const body = `${breadcrumb}\n${win.lines.join('\n')}`;
      chunks.push({ kind: 'markdown_section', breadcrumb, startLine: win.startLine, endLine: win.endLine, body });
    }
  }
  return chunks;
}

export function extractSymbols(relPath, content) {
  const ext = path.extname(relPath).toLowerCase();
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const found = [];
  const seen = new Set();
  const add = (symbol, kind, line) => {
    if (!symbol || symbol.length < 2) return;
    const key = `${symbol}:${line}:${kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ symbol, symbolLower: symbol.toLowerCase(), kind, startLine: line, endLine: line });
  };

  const declRes = [
    { kind: 'function', re: /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/ },
    { kind: 'class', re: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/ },
    { kind: 'symbol', re: /^\s*(?:export\s+)?(?:const|let|var|type|interface|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\s*[=:{<]/ },
    { kind: 'method', re: /^\s*(?:public|private|protected|internal|static|async|override|virtual)+\s+(?:[\w<>\[\]]+\s+)+([A-Za-z_][A-Za-z0-9_]*)\s*\(/ },
    { kind: 'gd_func', re: /^\s*(?:static\s+)?func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/ },
    { kind: 'gd_class', re: /^\s*(?:class_name|signal)\s+([A-Za-z_][A-Za-z0-9_]*)/ }
  ];

  const isRegistry = path.basename(relPath).toLowerCase() === 'registry.yaml';
  const isCode = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.cs', '.gd'].includes(ext);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    if (isRegistry) {
      const regM = /^\s*-?\s*id:\s*["']?([A-Za-z0-9_-]+)["']?/.exec(line);
      if (regM) add(regM[1], 'registry_id', lineNo);
    }
    if (isCode) {
      for (const { kind, re } of declRes) {
        const m = re.exec(line);
        if (m) add(m[1], kind, lineNo);
      }
    }
    let dm;
    DOMAIN_ID_RE.lastIndex = 0;
    while ((dm = DOMAIN_ID_RE.exec(line)) !== null) {
      add(dm[1], 'domain_id', lineNo);
    }
  }
  return found;
}

export function chunkDataBlobSummary(relPath, content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const ext = path.extname(relPath).toLowerCase();
  let schemaHint = '';
  if (ext === '.json') {
    try {
      const parsed = JSON.parse(content);
      schemaHint = Array.isArray(parsed)
        ? `Array(length=${parsed.length})`
        : `Keys: ${Object.keys(parsed).slice(0, 30).join(', ')}`;
    } catch {
      schemaHint = 'Large JSON blob (unparsed)';
    }
  } else {
    schemaHint = `Header: ${lines[0] || ''}`;
  }
  const endLine = Math.min(40, Math.max(1, lines.length));
  const preview = lines.slice(0, endLine).join('\n');
  const breadcrumb = `[${relPath} > data_blob_summary]`;
  return [{
    kind: 'data_blob_summary',
    breadcrumb,
    startLine: 1,
    endLine,
    body: `${breadcrumb}\n${schemaHint}\n${preview}`
  }];
}

export function chunkFileContent(relPath, content, sizeBytes) {
  const ext = path.extname(relPath).toLowerCase();
  if (DATA_BLOB_EXTS.has(ext) && sizeBytes > DATA_BLOB_LIMIT_BYTES) {
    return { chunks: chunkDataBlobSummary(relPath, content), symbols: [] };
  }
  const symbols = extractSymbols(relPath, content);
  if (ext === '.md') {
    return { chunks: chunkMarkdown(relPath, content), symbols };
  }
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const breadcrumb = `[${relPath}]`;
  const chunks = splitWithOverlap(lines, 1, 90, 5).map(win => ({
    kind: 'code_window',
    breadcrumb,
    startLine: win.startLine,
    endLine: win.endLine,
    body: `${breadcrumb}\n${win.lines.join('\n')}`
  }));
  return { chunks, symbols };
}
