#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { readStepGateReceipt, resolveWorkspace } from '../tools/lib/studio-gates.mjs';

const VALID_ROLES = new Set([
  'producer', 'research', 'narrative', 'designer', 'balance',
  'level', 'art-audio', 'architect', 'engineer', 'qa'
]);
const UTILITY_SUBAGENTS = new Set(['browser', 'image-generator']);
const ART_DOMAIN_RE = /\b(artist-lab|blender|modular-asset|character-gen|stylized-hair|anime-character-3d|art-material-intake|lookdev|mesh|3d|hair)\b|\.glb\b/i;

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function deny(reason) {
  return respond({ decision: 'deny', reason });
}

function resolveSkillPath(rawPath, workspace, cwd, workspacePaths) {
  const norm = rawPath.trim().replace(/^["'`]|["'`]$/g, '').replace(/\\/g, '/');
  if (!norm) return null;
  if (path.isAbsolute(norm) && fs.existsSync(norm)) return norm;
  const bases = [workspace, cwd, ...(Array.isArray(workspacePaths) ? workspacePaths : [])].filter(Boolean);
  for (const base of bases) {
    const candidate = path.resolve(base, norm);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveAssetDir(rawDir, workspace, cwd) {
  const clean = rawDir.trim().replace(/^["'`]|["'`]$/g, '');
  if (!clean) return '';
  if (path.isAbsolute(clean)) return path.resolve(clean);
  const fromCwd = path.resolve(cwd, clean);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromWs = path.resolve(workspace, clean);
  if (fs.existsSync(fromWs)) return fromWs;
  return fromCwd;
}

function checkModelFloor(modelRaw, requiredPoint, role, isArtDomain) {
  const model = String(modelRaw || '').trim();
  const lower = model.toLowerCase();
  if (!model || lower === 'inherit') {
    return 'Explicit args.Model is required (never omit or pass "inherit").';
  }
  if (/hydrogen|helium|\(low\)/i.test(lower)) {
    return `Model '${model}' is below studio floor for Point ${requiredPoint}.`;
  }

  if (requiredPoint >= 4) {
    const allowedP4 = /^(pro|opus|astra|astra\s*\(xhigh\)|gemini neon\s*\((?:high|xhigh)\)|gemini carbon\s*\(high\))$/i;
    if (!allowedP4.test(lower)) {
      const floorTag = isArtDomain ? 'Point 4+ (Artist/3D/Visual-QA Floor)' : `Point ${requiredPoint}`;
      return `Model '${model}' denied for ${floorTag}. Allowed: Gemini Neon (XHigh), Gemini Neon (High), Gemini Carbon (High), pro, opus, astra.`;
    }
    return null;
  }

  if (requiredPoint === 3) {
    if (/^(flash_lite|flash|haiku)$|\(medium\)/i.test(lower)) {
      return `Model '${model}' denied for Point 3. Allowed: pro, Gemini Neon (High|XHigh), Gemini Carbon (High), sonnet, opus, sol, astra.`;
    }
    const allowedP3 = /^(pro|sonnet|opus|sol|sol\s*\((?:high|xhigh)\)|astra|astra\s*\((?:high|xhigh)\)|gemini neon\s*\((?:high|xhigh)\)|gemini carbon\s*\(high\))$/i;
    if (!allowedP3.test(lower)) {
      return `Model '${model}' is not an approved Point 3 model.`;
    }
    return null;
  }

  if (role === 'research') {
    const allowedScout = /^(flash_lite|flash|pro|haiku|sonnet|opus|gemini neon(?:\s*\((?:medium|high|xhigh)\))?|gemini carbon\s*\(high\))$/i;
    if (!allowedScout.test(lower)) {
      return `Model '${model}' is not allowed for Point 2 research scout.`;
    }
    return null;
  }

  if (/^(flash_lite|haiku)$/i.test(lower)) {
    return `Model '${model}' denied for Point 2 worker/qa role '${role}'.`;
  }
  const allowedP2 = /^(flash|pro|sonnet|opus|sol|sol\s*\((?:high|xhigh)\)|astra|astra\s*\((?:high|xhigh)\)|terra\s*\(medium\)|gemini neon\s*\((?:medium|high|xhigh)\)|gemini carbon\s*\((?:medium|high)\))$/i;
  if (!allowedP2.test(lower)) {
    return `Model '${model}' is not an approved Point 2 worker model.`;
  }
  return null;
}

let raw = '';
const timer = setTimeout(() => respond({ decision: 'allow' }), 4000);
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('error', () => { clearTimeout(timer); respond({ decision: 'allow' }); });
process.stdin.on('end', () => {
  clearTimeout(timer);
  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    const args = payload?.toolCall?.args || payload?.tool_input || {};
    const typeName = String(args.TypeName || args.typeName || args.subagent_type || '').trim().toLowerCase();
    if (UTILITY_SUBAGENTS.has(typeName)) {
      return respond({ decision: 'allow' });
    }

    const model = args.Model ?? args.model ?? '';
    if (!model || /^inherit$/i.test(String(model).trim())) {
      return deny('Subagent Dispatch Guard: explicit args.Model is required (missing or "inherit" is forbidden).');
    }

    const prompt = String(args.Prompt || args.prompt || '');
    const roleMatch = prompt.match(/^\s*ROLE\s*:\s*([a-z-]+)\b/im);
    const role = roleMatch ? roleMatch[1].toLowerCase() : '';
    if (!role || !VALID_ROLES.has(role)) {
      return deny(`Subagent Dispatch Guard: Prompt must declare a valid ROLE: (${[...VALID_ROLES].join('|')}).`);
    }

    if (!/\bC\s*:\s*\d+\s*\|\s*I\s*:\s*\d+\s*\|\s*F\s*:\s*\d+\s*\|\s*V\s*:\s*\d+/i.test(prompt)) {
      return deny('Subagent Dispatch Guard: Prompt must include complexity vector "C: <n> | I: <n> | F: <n> | V: <n>".');
    }

    const pointMatch = prompt.match(/\bPOINT\s*:\s*(\d+)\b/i);
    const declaredPoint = pointMatch ? Number.parseInt(pointMatch[1], 10) : NaN;
    if (!Number.isInteger(declaredPoint) || declaredPoint < 2 || declaredPoint > 5) {
      return deny('Subagent Dispatch Guard: Prompt must declare POINT: 2..5 for subagent dispatch.');
    }

    const skillsMatch = prompt.match(/^\s*SKILLS\s+TO\s+READ\s*:\s*(.+)$/im);
    if (!skillsMatch) {
      return deny('Subagent Dispatch Guard: Prompt must include "SKILLS TO READ: <path1>, <path2>".');
    }
    const workspace = resolveWorkspace();
    const cwd = payload?.cwd || process.cwd();
    const skillEntries = skillsMatch[1].split(/[,;]/).map(s => s.trim()).filter(Boolean);
    if (skillEntries.length === 0) {
      return deny('Subagent Dispatch Guard: SKILLS TO READ cannot be empty.');
    }
    for (const entry of skillEntries) {
      if (!resolveSkillPath(entry, workspace, cwd, payload?.workspacePaths)) {
        return deny(`Subagent Dispatch Guard: SKILLS TO READ path does not exist: ${entry}`);
      }
    }

    const isReadOnlyResearch = role === 'research' && /^\s*ALLOWED\s+WRITE\s+PATHS\s*:\s*none\b/im.test(prompt);
    const isArtDomain = role === 'art-audio' || (!isReadOnlyResearch && ART_DOMAIN_RE.test(prompt));
    const requiredPoint = Math.max(declaredPoint, isArtDomain ? 4 : 2);

    const modelErr = checkModelFloor(model, requiredPoint, role, isArtDomain);
    if (modelErr) {
      return deny(`Subagent Dispatch Guard: ${modelErr}`);
    }

    const assetDirMatch = prompt.match(/^\s*ASSET_DIR\s*:\s*([^\r\n]+)/im);
    const stepGateMatch = prompt.match(/^\s*STEP_GATE\s*:\s*(G[1-3])\b/im);
    if (assetDirMatch && stepGateMatch) {
      const assetDir = resolveAssetDir(assetDirMatch[1], workspace, cwd);
      const gate = stepGateMatch[1].toUpperCase();
      const receipt = readStepGateReceipt(workspace, assetDir);
      if (gate === 'G1' || gate === 'G2') {
        if (receipt?.gates?.G0?.status !== 'PASS') {
          return deny(`Subagent Dispatch Guard: cannot dispatch STEP_GATE ${gate} for '${assetDirMatch[1].trim()}' because G0 status is '${receipt?.gates?.G0?.status || 'MISSING'}' (expected PASS).`);
        }
      } else if (gate === 'G3') {
        if (receipt?.gates?.G1?.status !== 'PASS' || receipt?.gates?.G2?.status !== 'PASS') {
          return deny(`Subagent Dispatch Guard: cannot dispatch STEP_GATE G3 for '${assetDirMatch[1].trim()}' until both G1 and G2 PASS (G1=${receipt?.gates?.G1?.status || 'MISSING'}, G2=${receipt?.gates?.G2?.status || 'MISSING'}).`);
        }
      }
    }

    return respond({ decision: 'allow' });
  } catch {
    return respond({ decision: 'allow' });
  }
});
