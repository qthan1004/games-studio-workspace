#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractConversationIdFromPayload,
  findLatestPrevPassingPart,
  getPlanCouncilDir,
  getPlanCouncilReceiptPath,
  getStepGateSlug,
  readStepGateReceipt,
  resolveWorkspace
} from '../tools/lib/studio-gates.mjs';

const VALID_ROLES = new Set([
  'producer', 'research', 'narrative', 'designer', 'balance',
  'level', 'art-audio', 'art-qa', 'architect', 'engineer', 'qa'
]);
const WRITER_ROLES = new Set([
  'narrative', 'designer', 'balance', 'level', 'art-audio', 'architect', 'engineer'
]);
const VALID_DISPATCH_STAGES = new Set(['PLAN', 'COUNCIL_REVIEW', 'EXECUTE']);
const UTILITY_SUBAGENTS = new Set(['browser', 'image-generator']);
const ART_DOMAIN_RE = /\b(artist-lab|blender|modular-asset|character-gen|stylized-hair|anime-character-3d|art-material-intake|lookdev|mesh|3d|2d|hair|visual[- ]qa|qc_evidence|step-gate|sprite|shader|vfx|texture)\b|\.glb\b/i;
const VISUAL_CRITIQUE_RE = /\b(visual[- ]qa|visual\s+(?:review|critique|audit|verdict|judge)|blind\s*a\/b|qc_evidence|art\s+(?:critique|review)|lookdev\s+(?:review|critique|judge)|likeness\s+(?:review|critique|check)|critique\s+(?:(?:the|these|our|final)\s+)?(?:render|renders|image|images|visual|visuals|mesh|art|silhouette|character)|review\s+(?:(?:the|these|our|final)\s+)?(?:render|renders|screenshot|screenshots|image|images|visuals|lookdev))\b/i;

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

function isInsideDir(parentDir, targetPath) {
  const normParent = path.resolve(parentDir).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const normTarget = path.resolve(targetPath).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return normTarget.startsWith(normParent + '/');
}

function resolvePlanReceiptPath(planReceiptRaw, { workspace, cwd, workspacePaths, assetDir, piece, gate, stepReceipt }) {
  const councilDir = getPlanCouncilDir(workspace);
  const clean = String(planReceiptRaw || '').trim().replace(/^["'`]|["'`]$/g, '');
  if (clean) {
    if (/[\\/]|(?:\.json)$/i.test(clean)) {
      const direct = resolveSkillPath(clean, workspace, cwd, workspacePaths);
      if (!direct) return { path: '', error: `PLAN_RECEIPT file not found: '${clean}'.` };
      const realCouncil = fs.existsSync(councilDir) ? fs.realpathSync(councilDir) : path.resolve(councilDir);
      const realDirect = fs.realpathSync(direct);
      if (!isInsideDir(realCouncil, realDirect) || !/^receipt-[^/\\]+\.json$/i.test(path.basename(realDirect))) {
        return { path: '', error: `PLAN_RECEIPT path '${clean}' must reside inside '${councilDir}' as receipt-*.json.` };
      }
      return { path: realDirect, error: null };
    }
    return { path: getPlanCouncilReceiptPath(workspace, clean), error: null };
  }
  if (assetDir && gate) {
    const effectivePiece = piece || stepReceipt?.activePiece || '';
    if (effectivePiece) {
      return { path: getPlanCouncilReceiptPath(workspace, `${getStepGateSlug(workspace, assetDir)}-${effectivePiece}-${gate}`), error: null };
    }
  }
  return { path: '', error: null };
}

function resolvePieceGateState(rec, gateName, pieceName) {
  if (!rec || !gateName) return null;
  if (gateName === 'G3') return rec.gates?.G3 || null;
  if (pieceName && rec.pieces?.[pieceName]?.[gateName]) return rec.pieces[pieceName][gateName];
  const topGate = rec.gates?.[gateName];
  if (topGate && (!topGate.piece || !pieceName || topGate.piece === pieceName)) return topGate;
  return null;
}

function checkGatePrerequisites(stepRec, gateName, pieceName, label) {
  if (!gateName || !['G1', 'G2', 'G3'].includes(gateName)) return null;
  const g0 = stepRec?.gates?.G0?.status || 'MISSING';
  if (gateName === 'G1' && g0 !== 'PASS') {
    return `cannot dispatch STEP_GATE G1 for '${label}' until G0 PASS (G0=${g0}).`;
  }
  if (gateName === 'G2') {
    const g1 = resolvePieceGateState(stepRec, 'G1', pieceName)?.status || 'MISSING';
    if (g0 !== 'PASS' || g1 !== 'PASS') {
      return `cannot dispatch STEP_GATE G2 for '${label}' until G0 and G1 PASS (G0=${g0}, G1=${g1}).`;
    }
  }
  if (gateName === 'G3') {
    const g1 = stepRec?.gates?.G1?.status || 'MISSING';
    const g2 = stepRec?.gates?.G2?.status || 'MISSING';
    if (g0 !== 'PASS' || g1 !== 'PASS' || g2 !== 'PASS') {
      return `cannot dispatch STEP_GATE G3 for '${label}' until G0, G1, and G2 PASS (G0=${g0}, G1=${g1}, G2=${g2}).`;
    }
  }
  return null;
}

function validateApprovedPlanReceipt(receiptPath, {
  workspace,
  isArtDomain,
  gate,
  piece,
  assetDir,
  resolvedGuide,
  stepReceipt,
  producerConvId
}) {
  if (!receiptPath || !fs.existsSync(receiptPath) || !fs.statSync(receiptPath).isFile()) {
    return `PLAN_RECEIPT not found (${receiptPath || 'missing'}); run plan-council.mjs approve before DISPATCH_STAGE EXECUTE.`;
  }
  let receipt;
  try {
    receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  } catch (err) {
    return `PLAN_RECEIPT invalid JSON (${path.basename(receiptPath)}): ${err.message}`;
  }
  if (receipt?.status !== 'APPROVED') {
    return `PLAN_RECEIPT status must be 'APPROVED' (got '${receipt?.status || 'missing'}').`;
  }
  const minSeats = isArtDomain ? 2 : 1;
  const reviews = receipt.councilReviews;
  if (!Array.isArray(reviews) || reviews.length < minSeats) {
    return `PLAN_RECEIPT requires >= ${minSeats} council review(s) (got ${Array.isArray(reviews) ? reviews.length : 0}).`;
  }
  const planSession = String(receipt.planSession || '').trim();
  if (!planSession) {
    return 'PLAN_RECEIPT missing verified non-empty planSession.';
  }
  const planSessionNorm = planSession.toLowerCase();
  const producerConvNorm = String(producerConvId || '').trim().toLowerCase();
  if (producerConvNorm && planSessionNorm === producerConvNorm) {
    return `PLAN_RECEIPT planSession '${planSession}' collides with Producer conversationId.`;
  }
  const seenConvs = new Set();
  for (let i = 0; i < reviews.length; i++) {
    const r = reviews[i];
    const convId = String(r?.conversationId || '').trim();
    const verdict = String(r?.verdict || '').trim().toUpperCase();
    if (!convId) return `PLAN_RECEIPT councilReviews[${i}] missing conversationId.`;
    if (verdict !== 'APPROVE') {
      return `PLAN_RECEIPT councilReviews[${i}] verdict is '${verdict || 'missing'}' (all seats must APPROVE).`;
    }
    const convNorm = convId.toLowerCase();
    if (convNorm === planSessionNorm) {
      return `PLAN_RECEIPT councilReviews[${i}] conversationId collides with planSession '${planSession}'.`;
    }
    if (producerConvNorm && convNorm === producerConvNorm) {
      return `PLAN_RECEIPT councilReviews[${i}] conversationId '${convId}' collides with Producer conversationId.`;
    }
    if (seenConvs.has(convNorm)) {
      return `PLAN_RECEIPT duplicates council conversationId '${convId}'.`;
    }
    seenConvs.add(convNorm);
  }
  if (assetDir) {
    const recAssetDir = String(receipt.assetDir || '').trim();
    if (!recAssetDir || path.resolve(recAssetDir).toLowerCase() !== path.resolve(assetDir).toLowerCase()) {
      return `PLAN_RECEIPT assetDir '${recAssetDir || 'missing'}' !== dispatched ASSET_DIR '${assetDir}'.`;
    }
  }
  const effectiveAssetDir = assetDir || (receipt.assetDir ? path.resolve(String(receipt.assetDir).trim()) : '');
  const effectiveStepReceipt = stepReceipt || (effectiveAssetDir ? readStepGateReceipt(workspace, effectiveAssetDir) : null);
  const effectiveGate = gate || String(receipt.gate || '').trim().toUpperCase();
  const effectivePiece = piece || String(receipt.piece || '').trim() || effectiveStepReceipt?.activePiece || '';

  if (gate && String(receipt.gate || '').trim().toUpperCase() !== gate) {
    return `PLAN_RECEIPT gate '${receipt.gate || 'missing'}' !== dispatched STEP_GATE '${gate}'.`;
  }
  const requiredPiece = piece || (assetDir ? (effectiveStepReceipt?.activePiece || '') : '');
  if (requiredPiece && String(receipt.piece || '').trim() !== requiredPiece) {
    return `PLAN_RECEIPT piece '${receipt.piece || 'missing'}' !== expected piece '${requiredPiece}'.`;
  }
  const receiptGuideSha = String(receipt.guideSha256 || '').trim().toLowerCase();
  if (!receiptGuideSha) {
    return 'PLAN_RECEIPT missing required guideSha256; re-run plan-council.mjs approve.';
  }
  const actualGuideSha = crypto.createHash('sha256').update(fs.readFileSync(resolvedGuide)).digest('hex');
  if (actualGuideSha !== receiptGuideSha) {
    return `PLAN_RECEIPT guideSha256 '${receiptGuideSha}' is stale against current GUIDE_REF SHA-256 '${actualGuideSha}'; re-run plan-council.mjs approve.`;
  }
  if (effectiveAssetDir) {
    if (effectiveGate) {
      const prereqErr = checkGatePrerequisites(effectiveStepReceipt, effectiveGate, effectivePiece, effectiveAssetDir);
      if (prereqErr) return prereqErr;
    }
    if (effectiveStepReceipt) {
      const targetState = resolvePieceGateState(effectiveStepReceipt, effectiveGate, effectivePiece);
      const isBlockedResearch = targetState?.status === 'BLOCKED_NEEDS_RESEARCH' ||
        (!targetState && !effectivePiece && effectiveStepReceipt.status === 'BLOCKED_NEEDS_RESEARCH');
      if (isBlockedResearch) {
        return `'${effectiveAssetDir}' (${effectiveGate || 'gate'}${effectivePiece ? `/${effectivePiece}` : ''}) is BLOCKED_NEEDS_RESEARCH. Run task-workflow-research, update the guide, execute step-gate.mjs unlock-research, and re-run plan-council.mjs approve before EXECUTE.`;
      }
      if (targetState && (targetState.status === 'RESEARCH_UNLOCKED' || targetState.unlockedGuideSha256)) {
        const unlockedSha = String(targetState.unlockedGuideSha256 || '').trim().toLowerCase();
        if (!unlockedSha || actualGuideSha !== unlockedSha || receiptGuideSha !== unlockedSha) {
          return `PLAN_RECEIPT and GUIDE_REF must match post-research unlockedGuideSha256 '${unlockedSha || 'missing'}'; re-run plan-council.mjs approve with the updated guide.`;
        }
      }
      const prevPart = findLatestPrevPassingPart(effectiveStepReceipt, effectivePiece);
      if (prevPart) {
        const recPrevSha = String(receipt.prevPartSha256 || '').trim().toLowerCase();
        if (recPrevSha !== prevPart.targetSha256) {
          return `PLAN_RECEIPT prevPartSha256 '${recPrevSha || 'missing'}' !== latest passing part '${prevPart.piece}' (${prevPart.gate}) targetSha256 '${prevPart.targetSha256}'; re-run plan-council.mjs approve with --prev-part-sha256.`;
        }
      }
    }
  }
  return null;
}

function checkModelFloor(modelRaw, requiredPoint, role, isArtDomain, isReadOnlyResearch) {
  const model = String(modelRaw || '').trim();
  const lower = model.toLowerCase();
  if (!model || lower === 'inherit') {
    return 'Explicit args.Model is required (never omit or pass "inherit").';
  }
  if (/hydrogen|helium|\(low\)/i.test(lower)) {
    return `Model '${model}' is below studio floor for Point ${requiredPoint}.`;
  }

  if (isReadOnlyResearch && requiredPoint <= 4) {
    if (requiredPoint > 2 && /^flash_lite$/i.test(lower)) {
      return `Model '${model}' denied for Point ${requiredPoint} research scout (flash_lite is Point 2 only).`;
    }
    const allowedScout = requiredPoint === 2
      ? /^(flash_lite|flash|pro|haiku|sonnet|opus|terra\s*\(medium\)|sol(?:\s*\((?:high|xhigh)\))?|astra(?:\s*\((?:high|xhigh)\))?|gemini neon(?:\s*\((?:medium|high|xhigh)\))?|gemini carbon\s*\(high\))$/i
      : /^(flash|pro|haiku|sonnet|opus|terra\s*\(medium\)|sol(?:\s*\((?:high|xhigh)\))?|astra(?:\s*\((?:high|xhigh)\))?|gemini neon(?:\s*\((?:medium|high|xhigh)\))?|gemini carbon\s*\(high\))$/i;
    if (!allowedScout.test(lower)) {
      return `Model '${model}' is not allowed for Point ${requiredPoint} read-only research scout.`;
    }
    return null;
  }

  if (requiredPoint >= 4) {
    const allowedP4 = /^(pro|opus|astra|astra\s*\(xhigh\)|gemini neon\s*\((?:high|xhigh)\)|gemini carbon\s*\(high\))$/i;
    if (!allowedP4.test(lower)) {
      const floorTag = isArtDomain ? 'Point 4+ (Artist/2D-3D/Visual-QA Floor)' : `Point ${requiredPoint}`;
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

    const vecMatch = prompt.match(/\bC\s*:\s*(\d+)\s*\|\s*I\s*:\s*(\d+)\s*\|\s*F\s*:\s*(\d+)\s*\|\s*V\s*:\s*(\d+)\b/i);
    if (!vecMatch) {
      return deny('Subagent Dispatch Guard: Prompt must include complexity vector "C: <1-4> | I: <1-4> | F: <1-4> | V: <1-4>".');
    }
    const scores = vecMatch.slice(1, 5).map(n => Number.parseInt(n, 10));
    if (scores.some(n => !Number.isInteger(n) || n < 1 || n > 4)) {
      return deny(`Subagent Dispatch Guard: C/I/F/V scores must each be in 1..4 (got C:${scores[0]} I:${scores[1]} F:${scores[2]} V:${scores[3]}).`);
    }
    const maxScore = Math.max(...scores);

    const pointMatch = prompt.match(/\bPOINT\s*:\s*(\d+)\b/i);
    const declaredPoint = pointMatch ? Number.parseInt(pointMatch[1], 10) : NaN;
    if (!Number.isInteger(declaredPoint) || declaredPoint < 2 || declaredPoint > 5) {
      return deny('Subagent Dispatch Guard: Prompt must declare POINT: 2..5 for subagent dispatch.');
    }
    if (declaredPoint < maxScore) {
      return deny(`Subagent Dispatch Guard: declared POINT (${declaredPoint}) cannot be less than max(C,I,F,V) (${maxScore}).`);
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

    const isVisualCritique = VISUAL_CRITIQUE_RE.test(prompt);
    const isReadOnlyResearch = role === 'research' &&
      /^\s*ALLOWED\s+WRITE\s+PATHS\s*:\s*none(?:\s*\([^)\r\n]*\))?\s*$/im.test(prompt) &&
      !isVisualCritique;
    const isArtDomain = role === 'art-audio' || role === 'art-qa' || isVisualCritique || (!isReadOnlyResearch && ART_DOMAIN_RE.test(prompt));
    const requiredPoint = Math.max(declaredPoint, isArtDomain ? 4 : 2);

    const modelErr = checkModelFloor(model, requiredPoint, role, isArtDomain, isReadOnlyResearch);
    if (modelErr) {
      return deny(`Subagent Dispatch Guard: ${modelErr}`);
    }

    const dispatchStageMatch = prompt.match(/^\s*DISPATCH_STAGE\s*:\s*([a-zA-Z0-9_-]+)/im);
    const dispatchStage = dispatchStageMatch ? dispatchStageMatch[1].trim().toUpperCase() : '';
    const councilSeatMatch = prompt.match(/^\s*COUNCIL_SEAT\s*:\s*([^\r\n]+)/im);
    const councilSeat = councilSeatMatch ? councilSeatMatch[1].trim() : '';
    const planReceiptMatch = prompt.match(/^\s*PLAN_RECEIPT\s*:\s*([^\r\n]+)/im);
    const planReceiptRaw = planReceiptMatch ? planReceiptMatch[1].trim() : '';
    const guideRefMatch = prompt.match(/^\s*GUIDE_REF\s*:\s*([^\r\n]+)/im);
    const guideRefRaw = guideRefMatch ? guideRefMatch[1].trim() : '';
    const pieceMatch = prompt.match(/^\s*PIECE\s*:\s*([a-zA-Z0-9_.-]+)/im);
    const piece = pieceMatch ? pieceMatch[1].trim() : '';
    const isReadOnlyWriteScope = /^\s*ALLOWED\s+WRITE\s+PATHS\s*:\s*none(?:\s*\([^)\r\n]*\))?\s*$/im.test(prompt);

    const assetDirMatch = prompt.match(/^\s*ASSET_DIR\s*:\s*([^\r\n]+)/im);
    const stepGateMatch = prompt.match(/^\s*STEP_GATE\s*:\s*(G[1-3])\b/im);
    const resolvedAssetDir = assetDirMatch ? resolveAssetDir(assetDirMatch[1], workspace, cwd) : '';
    const stepGate = stepGateMatch ? stepGateMatch[1].toUpperCase() : '';
    const stepReceipt = resolvedAssetDir ? readStepGateReceipt(workspace, resolvedAssetDir) : null;

    if (dispatchStage && !VALID_DISPATCH_STAGES.has(dispatchStage)) {
      return deny(`Subagent Dispatch Guard: invalid DISPATCH_STAGE '${dispatchStage}' (expected PLAN, COUNCIL_REVIEW, or EXECUTE).`);
    }

    if (dispatchStage === 'COUNCIL_REVIEW') {
      if (!councilSeat) {
        return deny('Subagent Dispatch Guard: DISPATCH_STAGE COUNCIL_REVIEW requires non-empty COUNCIL_SEAT:.');
      }
      if (!isReadOnlyWriteScope) {
        return deny('Subagent Dispatch Guard: DISPATCH_STAGE COUNCIL_REVIEW requires ALLOWED WRITE PATHS: none.');
      }
      return respond({ decision: 'allow' });
    }

    if (dispatchStage === 'PLAN') {
      if (!isReadOnlyWriteScope) {
        return deny('Subagent Dispatch Guard: DISPATCH_STAGE PLAN requires ALLOWED WRITE PATHS: none.');
      }
      if (resolvedAssetDir && stepGate === 'G1') {
        const g0Status = stepReceipt?.gates?.G0?.status || '';
        if (g0Status === 'BLOCKED_NEEDS_SPLITTING' || stepReceipt?.status === 'BLOCKED_NEEDS_SPLITTING') {
          return deny(`Subagent Dispatch Guard: cannot dispatch PLAN for STEP_GATE G1 while G0 is BLOCKED_NEEDS_SPLITTING.`);
        }
      }
      return respond({ decision: 'allow' });
    }

    if (WRITER_ROLES.has(role) && requiredPoint >= 3) {
      if (!dispatchStage) {
        return deny(`Subagent Dispatch Guard: Point ${requiredPoint} writer role '${role}' requires DISPATCH_STAGE: PLAN | COUNCIL_REVIEW | EXECUTE.`);
      }
      if (dispatchStage === 'EXECUTE') {
        if (resolvedAssetDir && stepGate && stepReceipt) {
          const effectivePiece = piece || stepReceipt.activePiece || '';
          const targetState = resolvePieceGateState(stepReceipt, stepGate, effectivePiece);
          const isBlockedResearch = targetState?.status === 'BLOCKED_NEEDS_RESEARCH' ||
            (!targetState && !effectivePiece && stepReceipt.status === 'BLOCKED_NEEDS_RESEARCH');
          if (isBlockedResearch) {
            return deny(
              `Subagent Dispatch Guard: '${assetDirMatch[1].trim()}' (${stepGate}${effectivePiece ? `/${effectivePiece}` : ''}) is BLOCKED_NEEDS_RESEARCH. Run task-workflow-research, update the guide, execute step-gate.mjs unlock-research, and re-run plan-council.mjs approve before EXECUTE.`
            );
          }
        }
        const guideFilePart = guideRefRaw.replace(/#.*$/, '').replace(/@[^/\\]*$/, '').trim();
        const resolvedGuide = guideFilePart ? resolveSkillPath(guideFilePart, workspace, cwd, payload?.workspacePaths) : null;
        if (!resolvedGuide || !fs.statSync(resolvedGuide).isFile()) {
          return deny(`Subagent Dispatch Guard: DISPATCH_STAGE EXECUTE requires an existing GUIDE_REF: file (got '${guideRefRaw || 'missing'}').`);
        }
        const producerConvId = extractConversationIdFromPayload(payload);
        const receiptLookup = resolvePlanReceiptPath(planReceiptRaw, {
          workspace,
          cwd,
          workspacePaths: payload?.workspacePaths,
          assetDir: resolvedAssetDir,
          piece,
          gate: stepGate,
          stepReceipt
        });
        if (receiptLookup.error) {
          return deny(`Subagent Dispatch Guard: ${receiptLookup.error}`);
        }
        const receiptErr = validateApprovedPlanReceipt(receiptLookup.path, {
          workspace,
          isArtDomain,
          gate: stepGate,
          piece,
          assetDir: resolvedAssetDir,
          resolvedGuide,
          stepReceipt,
          producerConvId
        });
        if (receiptErr) {
          return deny(`Subagent Dispatch Guard: ${receiptErr}`);
        }
      }
    }

    if (role === 'art-qa') {
      const hasAssetDir = /^\s*ASSET_DIR\s*:\s*\S+/im.test(prompt);
      const hasSha = /^\s*(?:TARGET_SHA256|SUBMISSION_SHA256)\s*:\s*[0-9a-f]{8,64}\b/im.test(prompt);
      if (!hasAssetDir || !hasSha) {
        return deny('Subagent Dispatch Guard: ROLE: art-qa requires ASSET_DIR: and TARGET_SHA256: (or SUBMISSION_SHA256:) in prompt.');
      }
    }

    if (resolvedAssetDir && stepGate) {
      const effectivePiece = piece || stepReceipt?.activePiece || '';
      const targetState = resolvePieceGateState(stepReceipt, stepGate, effectivePiece);
      const isBlockedResearch = targetState?.status === 'BLOCKED_NEEDS_RESEARCH' ||
        (!targetState && !effectivePiece && stepReceipt?.status === 'BLOCKED_NEEDS_RESEARCH');
      if (isBlockedResearch) {
        return deny(
          `Subagent Dispatch Guard: '${assetDirMatch[1].trim()}' (${stepGate}${effectivePiece ? `/${effectivePiece}` : ''}) is BLOCKED_NEEDS_RESEARCH. Run task-workflow-research, update the guide, execute step-gate.mjs unlock-research, and re-run plan-council.mjs approve.`
        );
      }
      const prereqErr = checkGatePrerequisites(stepReceipt, stepGate, effectivePiece, assetDirMatch[1].trim());
      if (prereqErr) {
        return deny(`Subagent Dispatch Guard: ${prereqErr}`);
      }
    }

    return respond({ decision: 'allow' });
  } catch {
    return respond({ decision: 'allow' });
  }
});
