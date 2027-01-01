import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodePngRgba, measureArtTarget } from '../art-qa-measure.mjs';
import {
  detectActiveRoleFromPayload,
  detectDispatchMetaFromPayload,
  getPlanCouncilReceiptPath,
  getPlanCouncilSessionPath,
  getStepGateReceiptPath,
  getStepGateSlug,
  readStepGateReceipt,
  recordPlanCouncilSession,
  verifyPlanCouncilSession
} from '../lib/studio-gates.mjs';

const TOOLS_DIR = path.resolve(import.meta.dirname, '..');
const HOOKS_DIR = path.resolve(TOOLS_DIR, '..', 'hooks');
const WORKSPACE_ROOT = path.resolve(TOOLS_DIR, '..', '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runNode(scriptPath, args = [], opts = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...(opts.env || {}) },
    cwd: opts.cwd || WORKSPACE_ROOT,
    input: opts.input
  });
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function makeJpeg(width, height) {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0;
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  sof[9] = 3;
  sof[10] = 1; sof[11] = 0x11; sof[12] = 0;
  sof[13] = 2; sof[14] = 0x11; sof[15] = 1;
  sof[16] = 3; sof[17] = 0x11; sof[18] = 1;
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}

function makeMaskPng(width, height, predicate) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (predicate(x, y)) {
        rgba[p] = 255; rgba[p + 1] = 255; rgba[p + 2] = 255; rgba[p + 3] = 255;
      }
    }
  }
  return encodePngRgba(width, height, rgba);
}

function makeCleanBoxGlb({ flatZ = false, withUv = true, withMat = true } = {}) {
  const c = [
    [-0.02, -0.02, flatZ ? 0 : -0.02], [0.02, -0.02, flatZ ? 0 : -0.02],
    [0.02, 0.02, flatZ ? 0 : -0.02], [-0.02, 0.02, flatZ ? 0 : -0.02],
    [-0.02, -0.02, flatZ ? 0 : 0.02], [0.02, -0.02, flatZ ? 0 : 0.02],
    [0.02, 0.02, flatZ ? 0 : 0.02], [-0.02, 0.02, flatZ ? 0 : 0.02]
  ];
  const faces = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4],
    [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5]
  ];
  const positions = [];
  const uvs = [];
  const indices = [];
  faces.forEach((f, fi) => {
    const col = fi % 3;
    const row = Math.floor(fi / 3);
    const u0 = col / 3 + 0.04, u1 = (col + 1) / 3 - 0.04;
    const v0 = row / 2 + 0.04, v1 = (row + 1) / 2 - 0.04;
    const qUvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const base = positions.length / 3;
    for (let i = 0; i < 4; i++) {
      positions.push(...c[f[i]]);
      uvs.push(qUvs[i][0], qUvs[i][1]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const posBuf = Buffer.from(new Float32Array(positions).buffer);
  const uvBuf = withUv ? Buffer.from(new Float32Array(uvs).buffer) : Buffer.alloc(0);
  const idxBuf = Buffer.from(indices);
  const pad4 = b => (b.length % 4 === 0 ? b : Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]));
  const chunks = [pad4(posBuf)];
  const bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: posBuf.length }];
  const accessors = [{ bufferView: 0, type: 'VEC3', componentType: 5126, count: positions.length / 3 }];
  const attributes = { POSITION: 0 };
  let offset = chunks[0].length;
  if (withUv) {
    const pUv = pad4(uvBuf);
    chunks.push(pUv);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: uvBuf.length });
    accessors.push({ bufferView: bufferViews.length - 1, type: 'VEC2', componentType: 5126, count: uvs.length / 2 });
    attributes.TEXCOORD_0 = accessors.length - 1;
    offset += pUv.length;
  }
  const pIdx = pad4(idxBuf);
  chunks.push(pIdx);
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: idxBuf.length });
  accessors.push({ bufferView: bufferViews.length - 1, type: 'SCALAR', componentType: 5121, count: indices.length });
  const prim = { attributes, indices: accessors.length - 1 };
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [prim] }],
    bufferViews,
    accessors
  };
  if (withMat) {
    doc.materials = [{ name: 'EyeMat', pbrMetallicRoughness: { baseColorFactor: [0.9, 0.9, 0.9, 1] } }];
    prim.material = 0;
  }
  const bin = Buffer.concat(chunks);
  doc.buffers = [{ byteLength: bin.length }];
  const jsonStr = JSON.stringify(doc);
  const jsonBuf = Buffer.from(jsonStr.padEnd(Math.ceil(jsonStr.length / 4) * 4, ' '), 'utf8');
  const totalLen = 28 + jsonBuf.length + bin.length;
  const header = Buffer.from(new Uint32Array([0x46546c67, 2, totalLen, jsonBuf.length, 0x4e4f534a]).buffer);
  const binHdr = Buffer.from(new Uint32Array([bin.length, 0x004e4942]).buffer);
  return Buffer.concat([header, jsonBuf, binHdr, bin]);
}

function writeTranscriptFile(filePath, steps) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, steps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf8');
  return filePath;
}

test('studio-gates: detectDispatchMetaFromPayload, anti-spoofing, and verifyPlanCouncilSession transcript fallback', t => {
  const ws = makeTempDir('gs-meta-');
  const brainRoot = makeTempDir('gs-brain-');
  t.after(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(brainRoot, { recursive: true, force: true });
  });

  // Parses all dispatch fields from direct prompt with uppercase stage normalization.
  const directPrompt = [
    'ROLE: art-audio',
    'DISPATCH_STAGE: council_review',
    'COUNCIL_SEAT: Art & Tech-Art Specialist',
    'GUIDE_REF: references/eye.md#sec-2@v1',
    'PLAN_RECEIPT: receipt-eye-g1'
  ].join('\n');
  const metaDirect = detectDispatchMetaFromPayload({ lastUserInput: directPrompt });
  assert.deepEqual(metaDirect, {
    role: 'art-audio',
    dispatchStage: 'COUNCIL_REVIEW',
    councilSeat: 'Art & Tech-Art Specialist',
    guideRef: 'references/eye.md#sec-2@v1',
    planReceipt: 'receipt-eye-g1'
  });
  assert.equal(detectActiveRoleFromPayload({ lastUserInput: directPrompt }), 'art-audio');

  // Anti-spoofing: assistant MODEL turn before SYSTEM [Message] blocks role and dispatchStage extraction.
  const spoofTranscript = writeTranscriptFile(path.join(ws, 'spoof.jsonl'), [
    { step_index: 0, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'ROLE: art-audio\nDISPATCH_STAGE: PLAN' },
    { step_index: 1, source: 'SYSTEM', type: 'GENERIC', content: '[Message] content=ROLE: art-audio\nDISPATCH_STAGE: PLAN' }
  ]);
  const metaSpoof = detectDispatchMetaFromPayload({ lastUserInput: '', transcriptPath: spoofTranscript });
  assert.equal(metaSpoof.role, '');
  assert.equal(metaSpoof.dispatchStage, '');

  // verifyPlanCouncilSession falls back to STUDIO_TRANSCRIPT_ROOT transcript_full.jsonl and caches session.
  const prevRoot = process.env.STUDIO_TRANSCRIPT_ROOT;
  process.env.STUDIO_TRANSCRIPT_ROOT = brainRoot;
  t.after(() => {
    if (prevRoot === undefined) delete process.env.STUDIO_TRANSCRIPT_ROOT;
    else process.env.STUDIO_TRANSCRIPT_ROOT = prevRoot;
  });

  const convPlan = '11111111-aaaa-4444-8888-111111111111';
  writeTranscriptFile(
    path.join(brainRoot, convPlan, '.system_generated', 'logs', 'transcript_full.jsonl'),
    [
      { step_index: 0, source: 'SYSTEM_SDK', type: 'GENERIC', content: '[Skill Map]' },
      { step_index: 1, source: 'SYSTEM', type: 'GENERIC', content: '[Message] sender=parent content=ROLE: art-audio\nDISPATCH_STAGE: PLAN\nALLOWED WRITE PATHS: none' }
    ]
  );
  const vPlan = verifyPlanCouncilSession(ws, convPlan, 'PLAN');
  assert.equal(vPlan.ok, true);
  assert.equal(vPlan.meta.role, 'art-audio');
  assert.equal(vPlan.meta.dispatchStage, 'PLAN');
  assert.equal(fs.existsSync(getPlanCouncilSessionPath(ws, convPlan)), true);

  // Stage mismatch and path traversal conversation IDs are rejected.
  assert.equal(verifyPlanCouncilSession(ws, convPlan, 'COUNCIL_REVIEW').ok, false);
  assert.equal(verifyPlanCouncilSession(ws, '../escape', 'PLAN').ok, false);
});

test('hooks: skill-map-reminder, write-guard, and art-step-guard enforce read-only PLAN/COUNCIL_REVIEW and architect scope', t => {
  const ws = makeTempDir('gs-hooks-council-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws, STUDIO_ROLE: '', STUDIO_DISPATCH_STAGE: '', STUDIO_COUNCIL_SEAT: '' };

  const skillMapHook = path.join(HOOKS_DIR, 'skill-map-reminder.mjs');
  const writeGuard = path.join(HOOKS_DIR, 'write-guard.mjs');
  const artGuard = path.join(HOOKS_DIR, 'art-step-guard.mjs');

  // skill-map-reminder records PLAN session using brain/<uuid>/ fallback from transcriptPath and returns {}.
  const planConvUuid = '22222222-bbbb-4444-8888-222222222222';
  const planTranscript = writeTranscriptFile(
    path.join(ws, 'brain', planConvUuid, '.system_generated', 'logs', 'transcript.jsonl'),
    [{ step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] sender=parent content=ROLE: engineer\nDISPATCH_STAGE: PLAN\nALLOWED WRITE PATHS: none' }]
  );
  let res = runNode(skillMapHook, [], {
    env,
    input: JSON.stringify({ invocationNum: 0, lastUserInput: '', transcriptPath: planTranscript })
  });
  assert.equal(res.status, 0);
  assert.deepEqual(JSON.parse(res.stdout), {});
  assert.equal(verifyPlanCouncilSession(ws, planConvUuid, 'PLAN').ok, true);

  // write-guard records COUNCIL_REVIEW session and denies ANY file write in PLAN or COUNCIL_REVIEW.
  const runWg = payload => JSON.parse(runNode(writeGuard, [], { env, input: JSON.stringify({ cwd: ws, ...payload }) }).stdout);
  const wgPlan = runWg({
    conversationId: 'conv-wg-plan',
    lastUserInput: 'ROLE: engineer\nDISPATCH_STAGE: PLAN\nALLOWED WRITE PATHS: none',
    toolCall: { args: { Path: 'src/index.js' } }
  });
  assert.equal(wgPlan.decision, 'deny');
  assert.match(wgPlan.reason, /DISPATCH_STAGE PLAN is strictly read-only/);
  assert.equal(verifyPlanCouncilSession(ws, 'conv-wg-plan', 'PLAN').ok, true);

  const wgCouncil = runWg({
    conversationId: 'conv-wg-council',
    lastUserInput: 'ROLE: art-qa\nDISPATCH_STAGE: COUNCIL_REVIEW\nCOUNCIL_SEAT: Art-QA Lead\nALLOWED WRITE PATHS: none',
    toolCall: { args: { Path: 'assets_source/characters/hero/qc_evidence/a.md' } }
  });
  assert.equal(wgCouncil.decision, 'deny');
  assert.match(wgCouncil.reason, /DISPATCH_STAGE COUNCIL_REVIEW is strictly read-only/);
  const councilSession = verifyPlanCouncilSession(ws, 'conv-wg-council', 'COUNCIL_REVIEW');
  assert.equal(councilSession.ok, true);
  assert.equal(councilSession.meta.councilSeat, 'Art-QA Lead');

  // write-guard allows ROLE: architect on Projects/**/.agent/(skills|workflows), Projects/**/(AGENTS|CLAUDE|GEMINI).md, and .agent-runs handoffs.
  for (const allowedArchPath of [
    'Projects/demo-game/.agent/skills/combat/SKILL.md',
    'Projects/demo-game/.agent/workflows/release.md',
    'Projects/demo-game/AGENTS.md',
    'Projects/demo-game/CLAUDE.md',
    'Projects/demo-game/GEMINI.md',
    '.agent-runs/handoffs/50-architect.md',
    '.agent-runs/decisions.tsv'
  ]) {
    assert.equal(
      runWg({ lastUserInput: 'ROLE: architect\nDISPATCH_STAGE: EXECUTE', toolCall: { args: { Path: allowedArchPath } } }).decision,
      'allow',
      `Expected architect allow for ${allowedArchPath}`
    );
  }
  assert.equal(
    runWg({ lastUserInput: 'ROLE: architect\nDISPATCH_STAGE: EXECUTE', toolCall: { args: { Path: 'Projects/demo-game/src/main.js' } } }).decision,
    'deny'
  );

  // art-step-guard blocks writes and mutating shell in PLAN/COUNCIL_REVIEW while allowing read-only + status + local-scout.
  const runAg = payload => JSON.parse(runNode(artGuard, [], { env, input: JSON.stringify({ cwd: ws, ...payload }) }).stdout);
  const planInput = 'ROLE: art-audio\nDISPATCH_STAGE: PLAN\nALLOWED WRITE PATHS: none';
  const councilInput = 'ROLE: art-qa\nDISPATCH_STAGE: COUNCIL_REVIEW\nCOUNCIL_SEAT: Art-QA Lead\nALLOWED WRITE PATHS: none';
  assert.equal(runAg({ lastUserInput: planInput, toolCall: { args: { Path: 'assets_source/weapons/s1/3d/parts/a.glb' } } }).decision, 'deny');
  assert.equal(runAg({ lastUserInput: planInput, toolCall: { args: { CommandLine: 'blender -b --python make.py' } } }).decision, 'deny');
  assert.equal(runAg({ lastUserInput: planInput, toolCall: { args: { CommandLine: 'node .agent/tools/plan-council.mjs approve --receipt-id x' } } }).decision, 'deny');
  assert.equal(runAg({ lastUserInput: planInput, toolCall: { args: { CommandLine: 'node .agent/tools/step-gate.mjs check --gate G0 --workflow modular-3d --asset-dir x' } } }).decision, 'deny');
  assert.equal(runAg({ lastUserInput: planInput, toolCall: { args: { CommandLine: 'git status; node .agent/tools/plan-council.mjs status --receipt-id x; node .agent/tools/step-gate.mjs status --asset-dir x; node .agent/tools/local-scout.mjs --intent search --query eye' } } }).decision, 'allow');
  assert.equal(runAg({ lastUserInput: councilInput, toolCall: { args: { CommandLine: 'Get-Content docs/guide.md; node .agent/tools/local-scout.mjs --intent contract' } } }).decision, 'allow');
  assert.equal(runAg({ lastUserInput: councilInput, toolCall: { args: { CommandLine: 'python render.py' } } }).decision, 'deny');

  // art-step-guard denies art-audio and art-qa from plan-council approve/record-session and step-gate unlock-research; allows status and Producer.
  for (const role of ['art-audio', 'art-qa']) {
    const inp = `ROLE: ${role}\nDISPATCH_STAGE: EXECUTE`;
    assert.equal(runAg({ lastUserInput: inp, toolCall: { args: { CommandLine: 'node .agent/tools/plan-council.mjs status --receipt-id x' } } }).decision, 'allow');
    assert.equal(runAg({ lastUserInput: inp, toolCall: { args: { CommandLine: 'node .agent/tools/plan-council.mjs approve --receipt-id x' } } }).decision, 'deny');
    assert.equal(runAg({ lastUserInput: inp, toolCall: { args: { CommandLine: 'node .agent/tools/plan-council.mjs record-session --conversation-id a --transcript b' } } }).decision, 'deny');
    assert.equal(runAg({ lastUserInput: inp, toolCall: { args: { CommandLine: 'node .agent/tools/step-gate.mjs unlock-research --asset-dir x --gate G1 --guide-ref g.md --hypothesis h' } } }).decision, 'deny');
  }
  assert.equal(runAg({ lastUserInput: 'ROLE: art-audio', toolCall: { args: { CommandLine: 'Remove-Item -Recurse .agent-runs/plan-council' } } }).decision, 'deny');
  assert.equal(runAg({ lastUserInput: 'Producer shell', toolCall: { args: { CommandLine: 'node .agent/tools/plan-council.mjs approve --receipt-id x' } } }).decision, 'allow');
  assert.equal(runAg({ lastUserInput: 'Producer shell', toolCall: { args: { CommandLine: 'node .agent/tools/step-gate.mjs unlock-research --asset-dir x --gate G1 --guide-ref g.md --hypothesis h' } } }).decision, 'allow');
});

test('plan-council CLI: provenance, collision, blockers, non-art scope, and inter-part --prev-part-sha256 handoff lock', t => {
  const ws = makeTempDir('gs-council-cli-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws, STUDIO_CONVERSATION_ID: 'prod-conv-000' };
  const cli = path.join(TOOLS_DIR, 'plan-council.mjs');

  const assetDir = path.join(ws, 'assets_source', 'characters', 'hero_eye');
  fs.mkdirSync(assetDir, { recursive: true });
  const guidePath = path.join(ws, 'references', 'anime-eye.md');
  fs.mkdirSync(path.dirname(guidePath), { recursive: true });
  fs.writeFileSync(guidePath, '# Anime Eye Construction v1\nComplete sclera sphere behind lid shell.\n', 'utf8');

  // Record sessions via CLI record-session from JSONL transcripts.
  const trPlan = writeTranscriptFile(path.join(ws, 'tr_plan.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] sender=parent content=ROLE: art-audio\nDISPATCH_STAGE: PLAN' }
  ]);
  const trC1 = writeTranscriptFile(path.join(ws, 'tr_c1.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] sender=parent content=ROLE: art-audio\nDISPATCH_STAGE: COUNCIL_REVIEW\nCOUNCIL_SEAT: Tech-Art Rigging' }
  ]);
  const trC2 = writeTranscriptFile(path.join(ws, 'tr_c2.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] sender=parent content=ROLE: art-qa\nDISPATCH_STAGE: COUNCIL_REVIEW\nCOUNCIL_SEAT: Art-QA Lead' }
  ]);
  const trExec = writeTranscriptFile(path.join(ws, 'tr_exec.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] sender=parent content=ROLE: art-audio\nDISPATCH_STAGE: EXECUTE' }
  ]);

  assert.equal(runNode(cli, ['record-session', '--conversation-id', 'exec-1', '--transcript', trExec, '--json'], { env }).status, 1);
  assert.equal(runNode(cli, ['record-session', '--conversation-id', 'plan-1', '--transcript', trPlan, '--json'], { env }).status, 0);
  assert.equal(runNode(cli, ['record-session', '--conversation-id', 'c1', '--transcript', trC1, '--json'], { env }).status, 0);
  assert.equal(runNode(cli, ['record-session', '--conversation-id', 'c2', '--transcript', trC2, '--json'], { env }).status, 0);
  recordPlanCouncilSession(ws, { conversationId: 'prod-conv-000', role: 'art-qa', dispatchStage: 'COUNCIL_REVIEW', councilSeat: 'ProducerSpoof' });

  const baseApprove = [
    'approve', '--asset-dir', assetDir, '--piece', 'eyeball', '--gate', 'G1',
    '--plan-session', 'plan-1',
    '--guide-ref', 'references/anime-eye.md#section-3@v1',
    '--separation', 'Unoccluded full sclera + recessed iris disc + cornea dome',
    '--downstream', 'Centered bone pivot for gaze rotation without eyelid clipping',
    '--json'
  ];

  // Missing provenance, single seat for asset, author collision, producer collision, duplicate seat, unresolved blocker, missing guide, short text.
  let res = runNode(cli, [...baseApprove, '--plan-session', 'missing-plan', '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /PROVENANCE_MISSING_PLAN_SESSION/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /INSUFFICIENT_COUNCIL_SEATS/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'plan-1:TechArt:APPROVE,c2:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /COUNCIL_AUTHOR_COLLISION/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'prod-conv-000:TechArt:APPROVE,c2:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /COUNCIL_PRODUCER_COLLISION/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c1:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /DUPLICATE_COUNCIL_SESSION/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c2:ArtQA:NEEDS_RESEARCH'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /COUNCIL_BLOCKER_UNRESOLVED/.test(e)));

  res = runNode(cli, [...baseApprove, '--guide-ref', 'references/does-not-exist.md', '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /GUIDE_REF_NOT_FOUND/.test(e)));

  res = runNode(cli, [...baseApprove, '--separation', 'too short', '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /MISSING_OR_SHORT_SEPARATION/.test(e)));

  // Valid Part 1 approve succeeds, writes receipt, and updates stepReceipt.planAudits.
  res = runNode(cli, [
    'approve', '--asset-dir', assetDir, '--piece', 'face_mask_shell', '--gate', 'G1',
    '--plan-session', 'plan-1', '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE',
    '--guide-ref', 'references/anime-eye.md#section-3@v1',
    '--separation', 'Outer face mask shell with clean eye opening ring',
    '--downstream', 'Clear eye socket clearance for separate eyeball pivot',
    '--plan-summary', 'Build clean outer shell first', '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);
  const p1Approve = JSON.parse(res.stdout);
  assert.equal(p1Approve.status, 'APPROVED');
  assert.equal(p1Approve.guideSha256, sha256(fs.readFileSync(guidePath)));
  assert.equal(readStepGateReceipt(ws, assetDir).planAudits['face_mask_shell:G1'].receiptId, p1Approve.receiptId);

  // status retrieves the approved receipt.
  res = runNode(cli, ['status', '--asset-dir', assetDir, '--piece', 'face_mask_shell', '--gate', 'G1', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).status, 'APPROVED');

  // Non-asset scope approve succeeds with >= 1 council seat.
  res = runNode(cli, [
    'approve', '--scope', 'combat-system', '--step', 'wave-1',
    '--plan-session', 'plan-1', '--council', 'c1:Architect:APPROVE',
    '--guide-ref', 'references/anime-eye.md',
    '--separation', 'Pure deterministic state machine separated from view',
    '--downstream', 'Save migration v2 and 60 FPS frame allocation budget', '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);

  // Inter-part handoff lock: once Part 1 passes G1 with sha1, Part 2 requires matching --prev-part-sha256.
  const stepRecPath = getStepGateReceiptPath(ws, assetDir);
  const shaMaskG1 = '1'.repeat(64);
  const shaMaskG2 = '2'.repeat(64);
  const stepRec = readStepGateReceipt(ws, assetDir);
  stepRec.pieces = {
    face_mask_shell: {
      G1: { status: 'PASS', targetSha256: shaMaskG1, ts: '2027-01-01T10:00:00.000Z' }
    }
  };
  fs.writeFileSync(stepRecPath, JSON.stringify(stepRec, null, 2), 'utf8');

  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /MISSING_OR_STALE_PREV_PART_HANDOFF/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE', '--prev-part-sha256', '9'.repeat(64)], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /MISSING_OR_STALE_PREV_PART_HANDOFF/.test(e)));

  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE', '--prev-part-sha256', shaMaskG1], { env });
  assert.equal(res.status, 0, res.stdout);
  assert.equal(JSON.parse(res.stdout).prevPartSha256, shaMaskG1);

  // Once Part 1 passes G2 with newer targetSha256, stale G1 sha is rejected and G2 sha succeeds.
  stepRec.pieces.face_mask_shell.G2 = { status: 'PASS', targetSha256: shaMaskG2, ts: '2027-01-01T11:00:00.000Z' };
  fs.writeFileSync(stepRecPath, JSON.stringify(stepRec, null, 2), 'utf8');
  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE', '--prev-part-sha256', shaMaskG1], { env });
  assert.equal(res.status, 1);
  res = runNode(cli, [...baseApprove, '--council', 'c1:TechArt:APPROVE,c2:ArtQA:APPROVE', '--prev-part-sha256', shaMaskG2], { env });
  assert.equal(res.status, 0, res.stdout);
});

test('subagent-dispatch-guard: PLAN, COUNCIL_REVIEW, EXECUTE receipts, guide hash staleness, and BLOCKED_NEEDS_RESEARCH', t => {
  const ws = makeTempDir('gs-dispatch-council-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws };
  const dispatchGuard = path.join(HOOKS_DIR, 'subagent-dispatch-guard.mjs');

  const artSkill = path.join(ws, '.agent', 'skills', 'roles', 'art-audio', 'SKILL.md');
  const qaSkill = path.join(ws, '.agent', 'skills', 'roles', 'art-qa', 'SKILL.md');
  const engSkill = path.join(ws, '.agent', 'skills', 'roles', 'engineer', 'SKILL.md');
  const guidePath = path.join(ws, 'references', 'eye-guide.md');
  for (const fp of [artSkill, qaSkill, engSkill, guidePath]) {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, `# ${path.basename(fp)}\n`, 'utf8');
  }

  const assetDir = path.join(ws, 'assets_source', 'characters', 'mask_01');
  fs.mkdirSync(assetDir, { recursive: true });
  const stepPath = getStepGateReceiptPath(ws, assetDir);
  fs.mkdirSync(path.dirname(stepPath), { recursive: true });
  fs.writeFileSync(stepPath, JSON.stringify({ status: 'PASS', activePiece: 'eye', gates: { G0: { status: 'PASS' } }, pieces: {} }), 'utf8');

  const invoke = (Model, Prompt) => JSON.parse(runNode(dispatchGuard, [], {
    env,
    input: JSON.stringify({ cwd: ws, toolCall: { name: 'invoke_subagent', args: { TypeName: 'self', Model, Prompt } } })
  }).stdout);

  // COUNCIL_REVIEW requires COUNCIL_SEAT and ALLOWED WRITE PATHS: none, allows art-qa without TARGET_SHA256, and skips STEP_GATE blocks.
  assert.equal(invoke('Gemini Neon (XHigh)', 'ROLE: art-qa\nSKILLS TO READ: .agent/skills/roles/art-qa/SKILL.md\nC: 4 | I: 4 | F: 3 | V: 4 | POINT: 4\nDISPATCH_STAGE: COUNCIL_REVIEW\nALLOWED WRITE PATHS: none').decision, 'deny');
  assert.equal(invoke('Gemini Neon (XHigh)', 'ROLE: art-qa\nSKILLS TO READ: .agent/skills/roles/art-qa/SKILL.md\nC: 4 | I: 4 | F: 3 | V: 4 | POINT: 4\nDISPATCH_STAGE: COUNCIL_REVIEW\nCOUNCIL_SEAT: Art-QA Lead\nALLOWED WRITE PATHS: src/x.js').decision, 'deny');
  assert.equal(invoke('Gemini Neon (XHigh)', `ROLE: art-qa\nSKILLS TO READ: .agent/skills/roles/art-qa/SKILL.md\nC: 4 | I: 4 | F: 3 | V: 4 | POINT: 4\nDISPATCH_STAGE: COUNCIL_REVIEW\nCOUNCIL_SEAT: Art-QA Lead\nASSET_DIR: ${assetDir}\nSTEP_GATE: G2\nALLOWED WRITE PATHS: none`).decision, 'allow');

  // PLAN requires ALLOWED WRITE PATHS: none and still blocks STEP_GATE G1 when G0 is BLOCKED_NEEDS_SPLITTING.
  assert.equal(invoke('Gemini Neon (High)', 'ROLE: engineer\nSKILLS TO READ: .agent/skills/roles/engineer/SKILL.md\nC: 3 | I: 3 | F: 2 | V: 2 | POINT: 3\nDISPATCH_STAGE: PLAN\nALLOWED WRITE PATHS: src/**').decision, 'deny');
  fs.writeFileSync(stepPath, JSON.stringify({ status: 'BLOCKED_NEEDS_SPLITTING', gates: { G0: { status: 'BLOCKED_NEEDS_SPLITTING' } } }), 'utf8');
  assert.equal(invoke('Gemini Neon (XHigh)', `ROLE: art-audio\nSKILLS TO READ: .agent/skills/roles/art-audio/SKILL.md\nC: 4 | I: 4 | F: 3 | V: 4 | POINT: 4\nDISPATCH_STAGE: PLAN\nASSET_DIR: ${assetDir}\nSTEP_GATE: G1\nALLOWED WRITE PATHS: none`).decision, 'deny');

  // Restore G0 PASS and test EXECUTE checks (missing GUIDE_REF, missing/bad receipt, auto-derived receipt, stale guideSha256, BLOCKED_NEEDS_RESEARCH).
  fs.writeFileSync(stepPath, JSON.stringify({ status: 'PASS', activePiece: 'eye', gates: { G0: { status: 'PASS' } }, pieces: {} }), 'utf8');
  const execBase = (extra = '') => [
    'ROLE: art-audio',
    'SKILLS TO READ: .agent/skills/roles/art-audio/SKILL.md',
    'C: 4 | I: 4 | F: 3 | V: 4 | POINT: 4',
    'DISPATCH_STAGE: EXECUTE',
    `ASSET_DIR: ${assetDir}`,
    'PIECE: eye',
    'STEP_GATE: G1',
    extra
  ].join('\n');

  assert.equal(invoke('Gemini Neon (XHigh)', execBase()).decision, 'deny');
  assert.equal(invoke('Gemini Neon (XHigh)', execBase('GUIDE_REF: references/missing.md')).decision, 'deny');
  assert.equal(invoke('Gemini Neon (XHigh)', execBase('GUIDE_REF: references/eye-guide.md#sec@v1')).decision, 'deny');

  // Write auto-derived plan receipt with only 1 seat (insufficient for art domain -> deny), then 2 approved seats (-> allow).
  const autoRecId = `${getStepGateSlug(ws, assetDir)}-eye-G1`;
  const autoRecPath = getPlanCouncilReceiptPath(ws, autoRecId);
  fs.mkdirSync(path.dirname(autoRecPath), { recursive: true });
  fs.writeFileSync(autoRecPath, JSON.stringify({
    status: 'APPROVED',
    receiptId: autoRecId,
    assetDir,
    piece: 'eye',
    gate: 'G1',
    planSession: 'p-1',
    guideSha256: sha256(fs.readFileSync(guidePath)),
    councilReviews: [{ conversationId: 'c-1', seat: 'art-qa', verdict: 'APPROVE' }]
  }), 'utf8');
  assert.equal(invoke('Gemini Neon (XHigh)', execBase('GUIDE_REF: references/eye-guide.md#sec@v1')).decision, 'deny');

  fs.writeFileSync(autoRecPath, JSON.stringify({
    status: 'APPROVED',
    receiptId: autoRecId,
    assetDir,
    piece: 'eye',
    gate: 'G1',
    planSession: 'p-1',
    guideSha256: sha256(fs.readFileSync(guidePath)),
    councilReviews: [
      { conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' },
      { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }
    ]
  }), 'utf8');
  assert.equal(invoke('Gemini Neon (XHigh)', execBase('GUIDE_REF: references/eye-guide.md#sec@v1')).decision, 'allow');

  // Modifying guide without re-approving plan receipt fails staleness check.
  fs.appendFileSync(guidePath, 'Updated guide line.\n', 'utf8');
  const staleRes = invoke('Gemini Neon (XHigh)', execBase('GUIDE_REF: references/eye-guide.md#sec@v2'));
  assert.equal(staleRes.decision, 'deny');
  assert.match(staleRes.reason, /guideSha256/);

  // Update receipt guideSha256, then set step-gate piece status to BLOCKED_NEEDS_RESEARCH -> EXECUTE denied.
  const recObj = JSON.parse(fs.readFileSync(autoRecPath, 'utf8'));
  recObj.guideSha256 = sha256(fs.readFileSync(guidePath));
  fs.writeFileSync(autoRecPath, JSON.stringify(recObj), 'utf8');
  fs.writeFileSync(stepPath, JSON.stringify({
    status: 'BLOCKED_NEEDS_RESEARCH',
    activePiece: 'eye',
    gates: { G0: { status: 'PASS' }, G1: { status: 'BLOCKED_NEEDS_RESEARCH', piece: 'eye' } },
    pieces: { eye: { G1: { status: 'BLOCKED_NEEDS_RESEARCH', attempts: 2 } } }
  }), 'utf8');
  const researchBlocked = invoke('Gemini Neon (XHigh)', execBase('GUIDE_REF: references/eye-guide.md#sec@v2'));
  assert.equal(researchBlocked.decision, 'deny');
  assert.match(researchBlocked.reason, /BLOCKED_NEEDS_RESEARCH/);
});

test('step-gate & sync-guard: 2nd-failure BLOCKED_NEEDS_RESEARCH, unlock-research hash check, and 3rd-failure Andon', t => {
  const ws = makeTempDir('gs-research-gate-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws };
  const stepGate = path.join(TOOLS_DIR, 'step-gate.mjs');
  const syncGuard = path.join(HOOKS_DIR, 'sync-guard.mjs');

  const assetDir = path.join(ws, 'assets_source', 'characters', 'eye_research');
  fs.mkdirSync(path.join(assetDir, '2d', 'parts'), { recursive: true });
  fs.mkdirSync(path.join(assetDir, 'proof'), { recursive: true });
  fs.writeFileSync(path.join(assetDir, '2d', 'parts', 'eye.png'), makeMaskPng(64, 64, (x, y) => x >= 8 && x < 56 && y >= 8 && y < 56));
  const p1 = path.join(assetDir, 'proof', 'p1.jpg');
  const p2 = path.join(assetDir, 'proof', 'p2.jpg');
  fs.writeFileSync(p1, makeJpeg(64, 64));
  fs.writeFileSync(p2, makeJpeg(65, 64));
  const badGlb = path.join(assetDir, 'flat.glb');
  fs.writeFileSync(badGlb, makeCleanBoxGlb({ flatZ: true }));
  const guidePath = path.join(ws, 'references', 'eye-research-guide.md');
  fs.mkdirSync(path.dirname(guidePath), { recursive: true });
  fs.writeFileSync(guidePath, '# Eye Guide v1\nInitial method.\n', 'utf8');
  const initialGuideSha = sha256(fs.readFileSync(guidePath));

  assert.equal(runNode(stepGate, ['check', '--workflow', 'character-fit', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'eye', '--json'], { env }).status, 0);

  // Attempt 1 fails -> ITERATING with recorded guideSha256.
  let res = runNode(stepGate, [
    'check', '--workflow', 'character-fit', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'eye',
    '--target', badGlb, '--proof', `${p1},${p2}`, '--guide-ref', guidePath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  let out = JSON.parse(res.stdout);
  assert.equal(out.status, 'ITERATING');
  assert.equal(out.attempts, 1);

  // Attempt 2 fails -> BLOCKED_NEEDS_RESEARCH with lockedGuideSha256.
  res = runNode(stepGate, [
    'check', '--workflow', 'character-fit', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'eye',
    '--target', badGlb, '--proof', `${p1},${p2}`, '--guide-ref', guidePath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.status, 'BLOCKED_NEEDS_RESEARCH');
  assert.equal(out.researchRequired, true);
  assert.equal(out.attempts, 2);
  assert.equal(out.lockedGuideSha256, initialGuideSha);
  assert.equal(readStepGateReceipt(ws, assetDir).status, 'BLOCKED_NEEDS_RESEARCH');

  // sync-guard blocks Producer stop on BLOCKED_NEEDS_RESEARCH (and bypasses on '?').
  let sg = JSON.parse(runNode(syncGuard, [], {
    env,
    input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastResponse: 'Stopping turn.' })
  }).stdout);
  assert.equal(sg.decision, 'continue');
  assert.match(sg.reason, /BLOCKED_NEEDS_RESEARCH/);
  sg = JSON.parse(runNode(syncGuard, [], {
    env,
    input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastResponse: 'Approve research plan?' })
  }).stdout);
  assert.equal(sg.decision, 'allow');

  // Attempt 3 before unlock-research immediately fails BLOCKED_NEEDS_RESEARCH without incrementing attempts.
  res = runNode(stepGate, [
    'check', '--workflow', 'character-fit', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'eye',
    '--target', badGlb, '--proof', `${p1},${p2}`, '--json'
  ], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.status, 'BLOCKED_NEEDS_RESEARCH');
  assert.equal(out.attempts, 2);
  assert.ok(out.errors.some(e => /unlock-research/.test(e)));

  // prune-qc refuses while BLOCKED_NEEDS_RESEARCH.
  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /BLOCKED_NEEDS_RESEARCH/.test(e)));

  // unlock-research with unchanged guide file fails GUIDE_UNCHANGED.
  res = runNode(stepGate, [
    'unlock-research', '--asset-dir', assetDir, '--piece', 'eye', '--gate', 'G1',
    '--guide-ref', guidePath, '--hypothesis', 'Unchanged guide should fail', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /GUIDE_UNCHANGED/.test(e)));

  // Update guide -> unlock-research succeeds, preserves attempts === 2, appends researchHistory.
  fs.appendFileSync(guidePath, '## Research v2\nUse full sclera sphere and recessed cornea.\n', 'utf8');
  const updatedGuideSha = sha256(fs.readFileSync(guidePath));
  res = runNode(stepGate, [
    'unlock-research', '--asset-dir', assetDir, '--piece', 'eye', '--gate', 'G1',
    '--guide-ref', guidePath, '--hypothesis', 'Full sclera sphere prevents flat Z collapse', '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);
  out = JSON.parse(res.stdout);
  assert.equal(out.status, 'RESEARCH_UNLOCKED');
  assert.equal(out.attempts, 2);
  assert.equal(out.prevLockedGuideSha256, initialGuideSha);
  assert.equal(out.unlockedGuideSha256, updatedGuideSha);
  assert.equal(out.researchHistory.length, 1);

  // Attempt 3 after unlock-research fails -> ITERATING with attempts === 3 and andonRecommended === true.
  res = runNode(stepGate, [
    'check', '--workflow', 'character-fit', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'eye',
    '--target', badGlb, '--proof', `${p1},${p2}`, '--guide-ref', guidePath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.status, 'ITERATING');
  assert.equal(out.attempts, 3);
  assert.equal(out.andonRecommended, true);
});

test('art-qa-measure: SOURCE_CROP_ASPECT_DRIFT, COOKIE_CUTOUT_PART_DETECTED, and valid unoccluded eyeball pass', t => {
  const dir = makeTempDir('gs-art-occluded-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'proof'), { recursive: true });

  const boxPath = path.join(dir, 'eyeball.glb');
  fs.writeFileSync(boxPath, makeCleanBoxGlb());
  const boxSha = sha256(fs.readFileSync(boxPath));

  const vis = path.join(dir, 'proof', 'vis.jpg');
  const wire = path.join(dir, 'proof', 'wire.jpg');
  const matcap = path.join(dir, 'proof', 'matcap.jpg');
  const c1 = path.join(dir, 'proof', 'c1.jpg');
  const c2 = path.join(dir, 'proof', 'c2.jpg');
  const c3 = path.join(dir, 'proof', 'c3.jpg');
  const flat = path.join(dir, 'proof', 'flat.png');
  fs.writeFileSync(vis, makeJpeg(1280, 960));
  fs.writeFileSync(wire, makeJpeg(1281, 960));
  fs.writeFileSync(matcap, makeJpeg(1282, 960));
  fs.writeFileSync(c1, makeJpeg(384, 384));
  fs.writeFileSync(c2, makeJpeg(385, 384));
  fs.writeFileSync(c3, makeJpeg(386, 384));
  fs.writeFileSync(flat, makeMaskPng(64, 64, (_x, y) => y >= 10));

  // Source reference 200x200 and cropped ref masks (100x100 exact vs 130x100 warped).
  const srcRefPath = path.join(dir, 'proof', 'source_ref.png');
  fs.writeFileSync(srcRefPath, makeMaskPng(200, 200, () => true));

  const isAlmondOpening = (x, y) => {
    const dx = (x - 50) / 24;
    const dy = (y - 50) / 14;
    return (dx * dx + dy * dy) <= 1.0;
  };
  const isFullEyeball = (x, y) => {
    const dx = x - 50;
    const dy = y - 50;
    return (dx * dx + dy * dy) <= 30 * 30;
  };

  const refAlmond = path.join(dir, 'proof', 'ref_almond.png');
  const renCookie = path.join(dir, 'proof', 'ren_cookie.png');
  const renSphere = path.join(dir, 'proof', 'ren_sphere.png');
  const occLid = path.join(dir, 'proof', 'occ_lid.png');
  const warpedRef = path.join(dir, 'proof', 'ref_warped_crop.png');
  const warpedRen = path.join(dir, 'proof', 'ren_warped_crop.png');

  fs.writeFileSync(refAlmond, makeMaskPng(100, 100, isAlmondOpening));
  fs.writeFileSync(renCookie, makeMaskPng(100, 100, isAlmondOpening));
  fs.writeFileSync(renSphere, makeMaskPng(100, 100, isFullEyeball));
  fs.writeFileSync(occLid, makeMaskPng(100, 100, (x, y) => !isAlmondOpening(x, y)));
  fs.writeFileSync(warpedRef, makeMaskPng(130, 100, (x, y) => x >= 20 && x < 110 && y >= 20 && y < 80));
  fs.writeFileSync(warpedRen, makeMaskPng(130, 100, (x, y) => x >= 20 && x < 110 && y >= 20 && y < 80));

  const writeSub = (name, extra) => {
    const p = path.join(dir, 'proof', `${name}.json`);
    fs.writeFileSync(p, JSON.stringify({
      gate: 'G1',
      workflow: 'modular-3d',
      mode: '3d',
      piece: 'eyeball',
      target_path: 'eyeball.glb',
      target_sha256: boxSha,
      visual_sheets: ['proof/vis.jpg'],
      macro_crops: ['proof/c1.jpg', 'proof/c2.jpg', 'proof/c3.jpg'],
      wireframe_sheet: 'proof/wire.jpg',
      matcap_orientation_sheet: 'proof/matcap.jpg',
      flat_id_alpha: 'proof/flat.png',
      ...extra
    }, null, 2), 'utf8');
    return p;
  };

  // 1. SOURCE_CROP_ASPECT_DRIFT caught when crop box is 1:1 [0,0,100,100] but ref_mask_png is 130x100 (30% drift).
  const subDrift = writeSub('sub_drift', {
    paired_views: [{
      view: 'front',
      ref_mask_png: 'proof/ref_warped_crop.png',
      render_mask_png: 'proof/ren_warped_crop.png',
      source_ref_png: 'proof/source_ref.png',
      source_crop_box: [0, 0, 100, 100]
    }]
  });
  const mDrift = measureArtTarget(dir, subDrift);
  assert.equal(mDrift.ok, false);
  assert.ok(mDrift.trackA.vetoes.some(v => /SOURCE_CROP_ASPECT_DRIFT/.test(v)));
  assert.ok(mDrift.trackA.scorePct <= 65);

  // 2. COOKIE_CUTOUT_PART_DETECTED caught when occluded eyeball render is shaped only like the visible almond cutout (ratio 1.0 < 1.15).
  const subCookie = writeSub('sub_cookie', {
    occluded_in_assembly: true,
    paired_views: [{
      view: 'front',
      ref_mask_png: 'proof/ref_almond.png',
      render_mask_png: 'proof/ren_cookie.png',
      occluder_mask_png: 'proof/occ_lid.png',
      source_ref_png: 'proof/source_ref.png',
      source_crop_box: [10, 10, 110, 110]
    }]
  });
  const mCookie = measureArtTarget(dir, subCookie);
  assert.equal(mCookie.ok, false);
  assert.ok(mCookie.trackA.vetoes.some(v => /COOKIE_CUTOUT_PART_DETECTED/.test(v)));
  assert.equal(mCookie.trackA.pairedViews[0].occludedInAssembly, true);
  assert.equal(mCookie.trackA.pairedViews[0].unoccludedExtentRatio, 1);

  // 3. Full unoccluded eyeball behind eyelid occluder passes Track A at 100% with unoccludedExtentRatio > 1.15.
  const subSphere = writeSub('sub_sphere', {
    occluded_in_assembly: true,
    paired_views: [{
      view: 'front',
      ref_mask_png: 'proof/ref_almond.png',
      render_mask_png: 'proof/ren_sphere.png',
      occluder_mask_png: 'proof/occ_lid.png',
      source_ref_png: 'proof/source_ref.png',
      source_crop_box: [10, 10, 110, 110]
    }]
  });
  const mSphere = measureArtTarget(dir, subSphere, { outStem: 'eyeball_g1' });
  assert.equal(mSphere.ok, true, JSON.stringify({ lint: mSphere.lint.errors, a: mSphere.trackA.vetoes, b: mSphere.trackB.vetoes }));
  assert.equal(mSphere.trackA.scorePct, 100);
  assert.equal(mSphere.trackA.pairedViews[0].occludedInAssembly, true);
  assert.ok(mSphere.trackA.pairedViews[0].unoccludedExtentRatio > 1.5);
  assert.equal(mSphere.trackA.pairedViews[0].iou, 1);
  assert.equal(fs.existsSync(mSphere.trackA.xorDiffPaths[0]), true);

  // 4. mask_both: true masks both full-circle ref and full-circle render by occluder cleanly.
  const subBoth = writeSub('sub_both', {
    paired_views: [{
      view: 'front',
      occluded_in_assembly: true,
      mask_both: true,
      ref_mask_png: 'proof/ren_sphere.png',
      render_mask_png: 'proof/ren_sphere.png',
      occluder_mask_png: 'proof/occ_lid.png'
    }]
  });
  const mBoth = measureArtTarget(dir, subBoth);
  assert.equal(mBoth.ok, true, JSON.stringify(mBoth.trackA.vetoes));
  assert.equal(mBoth.trackA.scorePct, 100);
  assert.equal(mBoth.trackA.pairedViews[0].iou, 1);
});

test('R1 adversarial regressions: R1-01..R1-06 bypasses, RESEARCH_UNLOCKED blocks, non-producer roles, and transcript fallbacks', t => {
  const ws = makeTempDir('gs-r1-council-');
  const brainRoot = makeTempDir('gs-r1-brain-');
  t.after(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(brainRoot, { recursive: true, force: true });
  });
  const env = { STUDIO_WORKSPACE: ws, STUDIO_TRANSCRIPT_ROOT: brainRoot, STUDIO_ROLE: '', STUDIO_DISPATCH_STAGE: '' };
  const dispatchGuard = path.join(HOOKS_DIR, 'subagent-dispatch-guard.mjs');
  const artGuard = path.join(HOOKS_DIR, 'art-step-guard.mjs');
  const syncGuard = path.join(HOOKS_DIR, 'sync-guard.mjs');
  const planCouncil = path.join(TOOLS_DIR, 'plan-council.mjs');
  const stepGate = path.join(TOOLS_DIR, 'step-gate.mjs');
  const deptGate = path.join(TOOLS_DIR, 'dept-gate.mjs');

  const artSkill = path.join(ws, '.agent', 'skills', 'roles', 'art-audio', 'SKILL.md');
  const guideV1 = path.join(ws, 'references', 'eye-v1.md');
  const guideV2 = path.join(ws, 'references', 'eye-v2.md');
  fs.mkdirSync(path.dirname(artSkill), { recursive: true });
  fs.mkdirSync(path.dirname(guideV1), { recursive: true });
  fs.writeFileSync(artSkill, '# Art\n', 'utf8');
  fs.writeFileSync(guideV1, '# Guide v1\n', 'utf8');
  fs.writeFileSync(guideV2, '# Guide v2 updated after research\n', 'utf8');
  const shaV1 = sha256(fs.readFileSync(guideV1));
  const shaV2 = sha256(fs.readFileSync(guideV2));

  const assetDir = path.join(ws, 'assets_source', 'characters', 'r1_eye');
  fs.mkdirSync(path.join(assetDir, '2d', 'parts'), { recursive: true });
  fs.mkdirSync(path.join(assetDir, 'proof'), { recursive: true });
  fs.mkdirSync(path.join(assetDir, 'qc_evidence'), { recursive: true });
  fs.writeFileSync(path.join(assetDir, '2d', 'parts', 'eye.png'), makeMaskPng(64, 64, (x, y) => x >= 8 && x < 56 && y >= 8 && y < 56));
  const stepPath = getStepGateReceiptPath(ws, assetDir);
  fs.mkdirSync(path.dirname(stepPath), { recursive: true });

  const invokeDispatch = (prompt, extraPayload = {}, extraEnv = {}) => JSON.parse(runNode(dispatchGuard, [], {
    env: { ...env, ...extraEnv },
    input: JSON.stringify({ cwd: ws, toolCall: { name: 'invoke_subagent', args: { TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: prompt } }, ...extraPayload })
  }).stdout);

  // R1-01 & R1-02: outside plan-council dir, missing guideSha256, Producer collision, missing/stale prevPartSha256, piece/asset mismatch, post-unlock-research stale guide.
  const outsideReceipt = path.join(ws, 'forged_receipt.json');
  fs.writeFileSync(outsideReceipt, JSON.stringify({
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV1,
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  }), 'utf8');
  fs.writeFileSync(stepPath, JSON.stringify({
    status: 'PASS', activePiece: 'eye',
    gates: { G0: { status: 'PASS' } },
    pieces: { mask: { G1: { status: 'PASS', targetSha256: 'a'.repeat(64), ts: '2027-01-01T10:00:00.000Z' } } }
  }), 'utf8');

  const mkExec = extra => [
    'ROLE: art-audio',
    'SKILLS TO READ: .agent/skills/roles/art-audio/SKILL.md',
    'C: 4 | I: 4 | F: 3 | V: 4 | POINT: 4',
    'DISPATCH_STAGE: EXECUTE',
    `ASSET_DIR: ${assetDir}`,
    extra
  ].join('\n');

  // Outside-directory PLAN_RECEIPT rejected.
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${outsideReceipt}`)).decision, 'deny');

  // Non-asset receipt (assetDir: null) rejected when ASSET_DIR is dispatched even without STEP_GATE.
  const nonAssetRecId = 'non-asset-scope';
  const nonAssetRecPath = getPlanCouncilReceiptPath(ws, nonAssetRecId);
  fs.mkdirSync(path.dirname(nonAssetRecPath), { recursive: true });
  fs.writeFileSync(nonAssetRecPath, JSON.stringify({
    status: 'APPROVED', assetDir: null, piece: null, gate: null, guideSha256: shaV1,
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  }), 'utf8');
  assert.equal(invokeDispatch(mkExec(`GUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${nonAssetRecId}`)).decision, 'deny');

  // Missing guideSha256 in receipt rejected.
  const eyeRecId = `${getStepGateSlug(ws, assetDir)}-eye-g1`;
  const eyeRecPath = getPlanCouncilReceiptPath(ws, eyeRecId);
  const writeEyeRec = obj => fs.writeFileSync(eyeRecPath, JSON.stringify(obj), 'utf8');
  writeEyeRec({
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`)).decision, 'deny');

  // Missing/stale prevPartSha256 rejected on EXECUTE; matching prevPartSha256 succeeds.
  writeEyeRec({
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV1, prevPartSha256: 'b'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`)).decision, 'deny');

  writeEyeRec({
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV1, prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`)).decision, 'allow');

  // Producer conversationId colliding with planSession or councilReviews denied on EXECUTE.
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`), { conversationId: 'p-1' }).decision, 'deny');
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`), { conversationId: 'c-2' }).decision, 'deny');

  // Omitting PIECE: still validates receipt.piece against stepReceipt.activePiece.
  writeEyeRec({
    status: 'APPROVED', assetDir, piece: 'other_piece', gate: 'G1', guideSha256: shaV1, prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(mkExec(`STEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`)).decision, 'deny');

  // Post-unlock-research: old PLAN_RECEIPT + old GUIDE_REF rejected until re-approved with unlockedGuideSha256.
  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, slug: getStepGateSlug(ws, assetDir), updatedAt: new Date().toISOString(),
    status: 'RESEARCH_UNLOCKED', activePiece: 'eye',
    gates: { G0: { status: 'PASS' }, G1: { status: 'RESEARCH_UNLOCKED', piece: 'eye', unlockedGuideSha256: shaV2 } },
    pieces: {
      mask: { G1: { status: 'PASS', targetSha256: 'a'.repeat(64), ts: '2027-01-01T10:00:00.000Z' } },
      eye: { G1: { status: 'RESEARCH_UNLOCKED', attempts: 2, unlockedGuideSha256: shaV2 } }
    }
  }), 'utf8');
  writeEyeRec({
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV1, prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v1.md\nPLAN_RECEIPT: ${eyeRecId}`)).decision, 'deny');
  writeEyeRec({
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV2, prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(mkExec(`PIECE: eye\nSTEP_GATE: G1\nGUIDE_REF: references/eye-v2.md\nPLAN_RECEIPT: ${eyeRecId}`)).decision, 'allow');

  // R1-03: art-qa-measure clamps min_unoccluded_extent_ratio >= 1.15, vetoes missing/warped occluder, and vetoes incomplete/OOB source_crop_box.
  const boxPath = path.join(assetDir, 'eye.glb');
  fs.writeFileSync(boxPath, makeCleanBoxGlb());
  const boxSha = sha256(fs.readFileSync(boxPath));
  fs.writeFileSync(path.join(assetDir, 'proof', 'vis.jpg'), makeJpeg(1280, 960));
  fs.writeFileSync(path.join(assetDir, 'proof', 'wire.jpg'), makeJpeg(1281, 960));
  fs.writeFileSync(path.join(assetDir, 'proof', 'matcap.jpg'), makeJpeg(1282, 960));
  fs.writeFileSync(path.join(assetDir, 'proof', 'c1.jpg'), makeJpeg(384, 384));
  fs.writeFileSync(path.join(assetDir, 'proof', 'c2.jpg'), makeJpeg(385, 384));
  fs.writeFileSync(path.join(assetDir, 'proof', 'c3.jpg'), makeJpeg(386, 384));
  fs.writeFileSync(path.join(assetDir, 'proof', 'flat.png'), makeMaskPng(64, 64, (_x, y) => y >= 10));
  fs.writeFileSync(path.join(assetDir, 'proof', 'src.png'), makeMaskPng(100, 100, () => true));
  const isAlmond = (x, y) => (((x - 50) / 24) ** 2 + ((y - 50) / 14) ** 2) <= 1;
  fs.writeFileSync(path.join(assetDir, 'proof', 'ref.png'), makeMaskPng(100, 100, isAlmond));
  fs.writeFileSync(path.join(assetDir, 'proof', 'ren.png'), makeMaskPng(100, 100, isAlmond));
  fs.writeFileSync(path.join(assetDir, 'proof', 'occ_ok.png'), makeMaskPng(100, 100, (x, y) => !isAlmond(x, y)));
  fs.writeFileSync(path.join(assetDir, 'proof', 'occ_warp.png'), makeMaskPng(140, 100, (x, y) => !isAlmond(x, y)));

  const writeR1Sub = (name, pv, extra = {}) => {
    const p = path.join(assetDir, 'proof', `${name}.json`);
    fs.writeFileSync(p, JSON.stringify({
      gate: 'G1', workflow: 'modular-3d', mode: '3d', piece: 'eye',
      target_path: 'eye.glb', target_sha256: boxSha,
      visual_sheets: ['proof/vis.jpg'], macro_crops: ['proof/c1.jpg', 'proof/c2.jpg', 'proof/c3.jpg'],
      wireframe_sheet: 'proof/wire.jpg', matcap_orientation_sheet: 'proof/matcap.jpg', flat_id_alpha: 'proof/flat.png',
      paired_views: [pv], ...extra
    }), 'utf8');
    return p;
  };
  const mClamp = measureArtTarget(assetDir, writeR1Sub('clamp', { view: 'front', ref_mask_png: 'proof/ref.png', render_mask_png: 'proof/ren.png', occluder_mask_png: 'proof/occ_ok.png', min_unoccluded_extent_ratio: 0.5 }, { occluded_in_assembly: true }));
  assert.ok(mClamp.trackA.vetoes.some(v => /COOKIE_CUTOUT_PART_DETECTED/.test(v)));
  const mMissOcc = measureArtTarget(assetDir, writeR1Sub('miss_occ', { view: 'front', ref_mask_png: 'proof/ref.png', render_mask_png: 'proof/ren.png' }, { occluded_in_assembly: true }));
  assert.ok(mMissOcc.trackA.vetoes.some(v => /OCCLUDER_MASK_INVALID/.test(v)));
  const mWarpOcc = measureArtTarget(assetDir, writeR1Sub('warp_occ', { view: 'front', ref_mask_png: 'proof/ref.png', render_mask_png: 'proof/ren.png', occluder_mask_png: 'proof/occ_warp.png' }, { occluded_in_assembly: true }));
  assert.ok(mWarpOcc.trackA.vetoes.some(v => /OCCLUDER_MASK_INVALID/.test(v)));
  const mHalfCrop = measureArtTarget(assetDir, writeR1Sub('half_crop', { view: 'front', ref_mask_png: 'proof/ref.png', render_mask_png: 'proof/ren.png', source_ref_png: 'proof/src.png' }));
  assert.ok(mHalfCrop.trackA.vetoes.some(v => /SOURCE_CROP_MALFORMED/.test(v)));
  const mOobCrop = measureArtTarget(assetDir, writeR1Sub('oob_crop', { view: 'front', ref_mask_png: 'proof/ref.png', render_mask_png: 'proof/ren.png', source_ref_png: 'proof/src.png', source_crop_box: [10, 10, 120, 120] }));
  assert.ok(mOobCrop.trackA.vetoes.some(v => /SOURCE_CROP_OUT_OF_BOUNDS/.test(v)));

  // R1-04: RESEARCH_UNLOCKED blocks prune-qc, dept-gate, sync-guard, and unlock-research does not overwrite another piece's gates.G1.
  let res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /RESEARCH_UNLOCKED/.test(e)));

  const sgUnlocked = JSON.parse(runNode(syncGuard, [], { env, input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastResponse: 'Done.' }) }).stdout);
  assert.equal(sgUnlocked.decision, 'continue');

  const handoffPath = path.join(ws, 'r1_handoff.md');
  fs.writeFileSync(handoffPath, 'Status: VERIFIED\nEvidence: [confirmed] assets_source/characters/r1_eye/2d/parts/eye.png\nMeasurements: (none)\nNotes / Risks: none.\n', 'utf8');
  res = runNode(deptGate, ['--role', 'art-audio', '--project', ws, '--handoff', handoffPath, '--touched', 'assets_source/characters/r1_eye/2d/parts/eye.png', '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /RESEARCH_UNLOCKED/.test(e)));

  // Unlocking blocked piece 'eye' preserves gates.G1 belonging to piece 'mask'.
  fs.writeFileSync(stepPath, JSON.stringify({
    version: 1, slug: getStepGateSlug(ws, assetDir), assetDir, workflow: 'character-fit', activePiece: 'mask',
    status: 'BLOCKED_NEEDS_RESEARCH', updatedAt: new Date().toISOString(),
    gates: { G0: { status: 'PASS' }, G1: { status: 'PASS', piece: 'mask', targetSha256: 'a'.repeat(64) } },
    pieces: {
      mask: { G1: { status: 'PASS', targetSha256: 'a'.repeat(64) } },
      eye: { G1: { status: 'BLOCKED_NEEDS_RESEARCH', attempts: 2, lockedGuideSha256: shaV1 } }
    }
  }), 'utf8');
  res = runNode(stepGate, ['unlock-research', '--asset-dir', assetDir, '--piece', 'eye', '--gate', 'G1', '--guide-ref', guideV2, '--hypothesis', 'Fix eye', '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
  const afterUnlock = readStepGateReceipt(ws, assetDir);
  assert.equal(afterUnlock.pieces.eye.G1.status, 'RESEARCH_UNLOCKED');
  assert.equal(afterUnlock.gates.G1.piece, 'mask');
  assert.equal(afterUnlock.gates.G1.status, 'PASS');

  // R1-05: art-step-guard denies non-status plan-council and Producer-only step-gate for ALL non-producer roles.
  for (const role of ['engineer', 'architect', 'qa', 'designer']) {
    const runAg = CommandLine => JSON.parse(runNode(artGuard, [], {
      env,
      input: JSON.stringify({ cwd: ws, lastUserInput: `ROLE: ${role}\nDISPATCH_STAGE: EXECUTE`, toolCall: { args: { CommandLine } } })
    }).stdout);
    assert.equal(runAg('node .agent/tools/plan-council.mjs approve --receipt-id x').decision, 'deny', `Expected deny plan-council approve for ${role}`);
    assert.equal(runAg('node .agent/tools/step-gate.mjs unlock-research --asset-dir x --gate G1 --guide-ref g --hypothesis h').decision, 'deny', `Expected deny unlock-research for ${role}`);
    assert.equal(runAg('node .agent/tools/step-gate.mjs check --workflow modular-3d --gate G1 --asset-dir x').decision, 'deny', `Expected deny step-gate G1 for ${role}`);
    assert.equal(runAg('cd .agent/tools; node plan-council.mjs approve --receipt-id x').decision, 'deny', `Expected deny cd bypass for ${role}`);
    assert.equal(runAg('node .agent/tools/plan-council.mjs status --receipt-id x').decision, 'allow', `Expected allow plan-council status for ${role}`);
    assert.equal(runAg('node .agent/tools/step-gate.mjs status --asset-dir x').decision, 'allow', `Expected allow step-gate status for ${role}`);
  }

  // R1-06: record-session rejects env spoofing & path traversal; approve rejects PLAN_PRODUCER_COLLISION; verifyPlanCouncilSession checks both transcripts; detectDispatchMetaFromPayload reads transcript with STUDIO_ROLE.
  const execTr = writeTranscriptFile(path.join(ws, 'tr_exec_only.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] content=ROLE: engineer\nDISPATCH_STAGE: EXECUTE' }
  ]);
  res = runNode(planCouncil, ['record-session', '--conversation-id', 'spoof-1', '--transcript', execTr, '--json'], {
    env: { ...env, STUDIO_DISPATCH_STAGE: 'PLAN' }
  });
  assert.equal(res.status, 1);
  res = runNode(planCouncil, ['record-session', '--conversation-id', '../bad', '--transcript', execTr, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /INVALID_CONVERSATION_ID/.test(e)));

  recordPlanCouncilSession(ws, { conversationId: 'prod-self', role: 'engineer', dispatchStage: 'PLAN' });
  recordPlanCouncilSession(ws, { conversationId: 'c-other', role: 'architect', dispatchStage: 'COUNCIL_REVIEW', councilSeat: 'Architect' });
  res = runNode(planCouncil, [
    'approve', '--scope', 'core', '--step', 's1', '--plan-session', 'prod-self',
    '--council', 'c-other:Architect:APPROVE', '--guide-ref', 'references/eye-v1.md',
    '--separation', 'Clean separation of systems', '--downstream', 'Verified downstream contracts', '--json'
  ], { env: { ...env, STUDIO_CONVERSATION_ID: 'prod-self' } });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /PLAN_PRODUCER_COLLISION/.test(e)));

  // verifyPlanCouncilSession checks transcript_full.jsonl even when transcript.jsonl exists without DISPATCH_STAGE.
  const dualConv = '33333333-cccc-4444-8888-333333333333';
  const dualLogDir = path.join(brainRoot, dualConv, '.system_generated', 'logs');
  writeTranscriptFile(path.join(dualLogDir, 'transcript.jsonl'), [{ step_index: 0, source: 'SYSTEM_SDK', type: 'GENERIC', content: '[Skill Map]' }]);
  writeTranscriptFile(path.join(dualLogDir, 'transcript_full.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] content=ROLE: art-audio\nDISPATCH_STAGE: PLAN' }
  ]);
  const prevRoot = process.env.STUDIO_TRANSCRIPT_ROOT;
  process.env.STUDIO_TRANSCRIPT_ROOT = brainRoot;
  t.after(() => {
    if (prevRoot === undefined) delete process.env.STUDIO_TRANSCRIPT_ROOT;
    else process.env.STUDIO_TRANSCRIPT_ROOT = prevRoot;
  });
  assert.equal(verifyPlanCouncilSession(ws, dualConv, 'PLAN').ok, true);

  // detectDispatchMetaFromPayload reads transcriptPath when STUDIO_ROLE is set and lastUserInput is empty.
  const prevRole = process.env.STUDIO_ROLE;
  process.env.STUDIO_ROLE = 'art-audio';
  t.after(() => {
    if (prevRole === undefined) delete process.env.STUDIO_ROLE;
    else process.env.STUDIO_ROLE = prevRole;
  });
  const envTrMeta = detectDispatchMetaFromPayload({ lastUserInput: '', transcriptPath: path.join(dualLogDir, 'transcript_full.jsonl') });
  assert.equal(envTrMeta.role, 'art-audio');
  assert.equal(envTrMeta.dispatchStage, 'PLAN');
});

test('R2 adversarial regressions: R2-01..R2-05 omitted headers, protected .agent-runs writes, case-insensitive IDs, approve research guard, and G0 status preservation', t => {
  const ws = makeTempDir('gs-r2-council-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws, STUDIO_ROLE: '', STUDIO_DISPATCH_STAGE: '' };
  const dispatchGuard = path.join(HOOKS_DIR, 'subagent-dispatch-guard.mjs');
  const writeGuard = path.join(HOOKS_DIR, 'write-guard.mjs');
  const artGuard = path.join(HOOKS_DIR, 'art-step-guard.mjs');
  const planCouncil = path.join(TOOLS_DIR, 'plan-council.mjs');
  const stepGate = path.join(TOOLS_DIR, 'step-gate.mjs');

  const artSkill = path.join(ws, '.agent', 'skills', 'roles', 'art-audio', 'SKILL.md');
  const guideV1 = path.join(ws, 'references', 'r2-guide-v1.md');
  const guideV2 = path.join(ws, 'references', 'r2-guide-v2.md');
  fs.mkdirSync(path.dirname(artSkill), { recursive: true });
  fs.mkdirSync(path.dirname(guideV1), { recursive: true });
  fs.writeFileSync(artSkill, '# Art\n', 'utf8');
  fs.writeFileSync(guideV1, '# Guide V1\n', 'utf8');
  fs.writeFileSync(guideV2, '# Guide V2 post-research\n', 'utf8');
  const shaV1 = sha256(fs.readFileSync(guideV1));
  const shaV2 = sha256(fs.readFileSync(guideV2));

  const assetDir = path.join(ws, 'assets_source', 'characters', 'r2_eye');
  fs.mkdirSync(path.join(assetDir, '2d', 'parts'), { recursive: true });
  fs.writeFileSync(path.join(assetDir, '2d', 'parts', 'eye.png'), makeMaskPng(64, 64, (x, y) => x >= 8 && x < 56 && y >= 8 && y < 56));
  const stepPath = getStepGateReceiptPath(ws, assetDir);
  fs.mkdirSync(path.dirname(stepPath), { recursive: true });

  const invokeDispatch = (prompt, extraPayload = {}) => JSON.parse(runNode(dispatchGuard, [], {
    env,
    input: JSON.stringify({ cwd: ws, toolCall: { name: 'invoke_subagent', args: { TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: prompt } }, ...extraPayload })
  }).stdout);

  // R2-01: Omitting STEP_GATE: and/or ASSET_DIR: still enforces BLOCKED_NEEDS_RESEARCH, RESEARCH_UNLOCKED, prevPartSha256, and G0/G1/G2 prereqs via PLAN_RECEIPT.
  const eyeG1Id = `${getStepGateSlug(ws, assetDir)}-eye-g1`;
  const eyeG1Path = getPlanCouncilReceiptPath(ws, eyeG1Id);
  fs.mkdirSync(path.dirname(eyeG1Path), { recursive: true });
  const writeRec = (recPath, obj) => fs.writeFileSync(recPath, JSON.stringify(obj), 'utf8');
  const basePromptNoHeaders = (recId, guideRel) => [
    'ROLE: art-audio',
    'SKILLS TO READ: .agent/skills/roles/art-audio/SKILL.md',
    'C: 4 | I: 4 | F: 3 | V: 4 | POINT: 4',
    'DISPATCH_STAGE: EXECUTE',
    `GUIDE_REF: ${guideRel}`,
    `PLAN_RECEIPT: ${recId}`
  ].join('\n');

  // Missing G0 PASS blocks EXECUTE even when STEP_GATE and ASSET_DIR are omitted.
  writeRec(eyeG1Path, {
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV1,
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(basePromptNoHeaders(eyeG1Id, 'references/r2-guide-v1.md')).decision, 'deny');

  // BLOCKED_NEEDS_RESEARCH blocks EXECUTE even when STEP_GATE and ASSET_DIR are omitted.
  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, status: 'BLOCKED_NEEDS_RESEARCH', activePiece: 'eye',
    gates: { G0: { status: 'PASS' }, G1: { status: 'BLOCKED_NEEDS_RESEARCH', piece: 'eye' } },
    pieces: { eye: { G1: { status: 'BLOCKED_NEEDS_RESEARCH', attempts: 2, lockedGuideSha256: shaV1 } } }
  }), 'utf8');
  let r201 = invokeDispatch(basePromptNoHeaders(eyeG1Id, 'references/r2-guide-v1.md'));
  assert.equal(r201.decision, 'deny');
  assert.match(r201.reason, /BLOCKED_NEEDS_RESEARCH/);

  // Also blocked when ASSET_DIR is present but STEP_GATE is omitted.
  r201 = invokeDispatch(`${basePromptNoHeaders(eyeG1Id, 'references/r2-guide-v1.md')}\nASSET_DIR: ${assetDir}`);
  assert.equal(r201.decision, 'deny');
  assert.match(r201.reason, /BLOCKED_NEEDS_RESEARCH/);

  // RESEARCH_UNLOCKED with shaV2 blocks pre-research shaV1 when STEP_GATE and ASSET_DIR are omitted.
  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, status: 'RESEARCH_UNLOCKED', activePiece: 'eye',
    gates: { G0: { status: 'PASS' }, G1: { status: 'RESEARCH_UNLOCKED', piece: 'eye', unlockedGuideSha256: shaV2 } },
    pieces: {
      mask: { G1: { status: 'PASS', targetSha256: 'a'.repeat(64), ts: '2027-01-01T10:00:00.000Z' } },
      eye: { G1: { status: 'RESEARCH_UNLOCKED', attempts: 2, unlockedGuideSha256: shaV2 } }
    }
  }), 'utf8');
  assert.equal(invokeDispatch(basePromptNoHeaders(eyeG1Id, 'references/r2-guide-v1.md')).decision, 'deny');

  // Missing prevPartSha256 still blocks when STEP_GATE and ASSET_DIR are omitted; matching shaV2 + prevPartSha256 allows.
  writeRec(eyeG1Path, {
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV2,
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(basePromptNoHeaders(eyeG1Id, 'references/r2-guide-v2.md')).decision, 'deny');
  writeRec(eyeG1Path, {
    status: 'APPROVED', assetDir, piece: 'eye', gate: 'G1', guideSha256: shaV2, prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(basePromptNoHeaders(eyeG1Id, 'references/r2-guide-v2.md')).decision, 'allow');

  // Multi-piece isolation: piece 'mask' RESEARCH_UNLOCKED(shaV2) does NOT contaminate fresh piece 'brow'(shaV1), and mask G1 PASS does NOT unlock brow G2.
  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, status: 'RESEARCH_UNLOCKED', activePiece: 'brow',
    gates: { G0: { status: 'PASS' }, G1: { status: 'RESEARCH_UNLOCKED', piece: 'mask', unlockedGuideSha256: shaV2 } },
    pieces: { mask: { G1: { status: 'RESEARCH_UNLOCKED', attempts: 2, unlockedGuideSha256: shaV2 } } }
  }), 'utf8');
  const browG1Id = `${getStepGateSlug(ws, assetDir)}-brow-g1`;
  const browG1Path = getPlanCouncilReceiptPath(ws, browG1Id);
  writeRec(browG1Path, {
    status: 'APPROVED', assetDir, piece: 'brow', gate: 'G1', guideSha256: shaV1,
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(`${basePromptNoHeaders(browG1Id, 'references/r2-guide-v1.md')}\nASSET_DIR: ${assetDir}\nPIECE: brow\nSTEP_GATE: G1`).decision, 'allow');

  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, status: 'PASS', activePiece: 'brow',
    gates: { G0: { status: 'PASS' }, G1: { status: 'PASS', piece: 'mask' } },
    pieces: { mask: { G1: { status: 'PASS', targetSha256: 'a'.repeat(64), ts: '2027-01-01T10:00:00.000Z' } } }
  }), 'utf8');
  const browG2Id = `${getStepGateSlug(ws, assetDir)}-brow-g2`;
  const browG2Path = getPlanCouncilReceiptPath(ws, browG2Id);
  writeRec(browG2Path, {
    status: 'APPROVED', assetDir, piece: 'brow', gate: 'G2', guideSha256: shaV1, prevPartSha256: 'a'.repeat(64),
    planSession: 'p-1', councilReviews: [{ conversationId: 'c-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(`${basePromptNoHeaders(browG2Id, 'references/r2-guide-v1.md')}\nASSET_DIR: ${assetDir}\nPIECE: brow\nSTEP_GATE: G2`).decision, 'deny');

  // R2-02: write-guard and art-step-guard deny direct writes by ROLE: engineer to protected .agent-runs state dirs.
  for (const protectedPath of [
    '.agent-runs/plan-council/receipt-fake.json',
    '.agent-runs/step-gates/fake.json',
    '.agent-runs/art-qa-provenance/file-fake.json'
  ]) {
    const wgRes = JSON.parse(runNode(writeGuard, [], {
      env,
      input: JSON.stringify({ cwd: ws, lastUserInput: 'ROLE: engineer\nDISPATCH_STAGE: EXECUTE', toolCall: { args: { Path: protectedPath } } })
    }).stdout);
    assert.equal(wgRes.decision, 'deny', `write-guard must deny ${protectedPath}`);
    const agRes = JSON.parse(runNode(artGuard, [], {
      env,
      input: JSON.stringify({ cwd: ws, lastUserInput: 'ROLE: engineer\nDISPATCH_STAGE: EXECUTE', toolCall: { args: { Path: protectedPath } } })
    }).stdout);
    assert.equal(agRes.decision, 'deny', `art-step-guard must deny ${protectedPath}`);
  }
  const wgHandoff = JSON.parse(runNode(writeGuard, [], {
    env,
    input: JSON.stringify({ cwd: ws, lastUserInput: 'ROLE: engineer\nDISPATCH_STAGE: EXECUTE', toolCall: { args: { Path: '.agent-runs/handoffs/50-engineer.md' } } })
  }).stdout);
  assert.equal(wgHandoff.decision, 'allow');

  // R2-03: Case-insensitive conversationId dedup & collisions, plus invalid convId (':' or '..') rejection.
  assert.equal(verifyPlanCouncilSession(ws, 'bad:id', 'PLAN').ok, false);
  assert.equal(verifyPlanCouncilSession(ws, 'a..b', 'PLAN').ok, false);
  const trPlan = writeTranscriptFile(path.join(ws, 'r2_tr_plan.jsonl'), [
    { step_index: 0, source: 'SYSTEM', type: 'GENERIC', content: '[Message] content=ROLE: art-audio\nDISPATCH_STAGE: PLAN' }
  ]);
  let res = runNode(planCouncil, ['record-session', '--conversation-id', 'bad:id', '--transcript', trPlan, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /INVALID_CONVERSATION_ID/.test(e)));

  recordPlanCouncilSession(ws, { conversationId: 'plan-case-1', role: 'art-audio', dispatchStage: 'PLAN' });
  recordPlanCouncilSession(ws, { conversationId: 'council-case-1', role: 'art-audio', dispatchStage: 'COUNCIL_REVIEW', councilSeat: 'TechArt' });
  recordPlanCouncilSession(ws, { conversationId: 'council-case-2', role: 'art-qa', dispatchStage: 'COUNCIL_REVIEW', councilSeat: 'ArtQA' });

  // Mixed-case duplicate council seat (<uuid> + <UUID>) rejected.
  res = runNode(planCouncil, [
    'approve', '--scope', 'case-test', '--step', 's1', '--plan-session', 'plan-case-1',
    '--council', 'council-case-1:TechArt:APPROVE,COUNCIL-CASE-1:ArtQA:APPROVE',
    '--guide-ref', 'references/r2-guide-v1.md',
    '--separation', 'Unoccluded full sphere geometry', '--downstream', 'Rig pivot verified cleanly', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /DUPLICATE_COUNCIL_SESSION/.test(e)));

  // Mixed-case PLAN_PRODUCER_COLLISION & COUNCIL_PRODUCER_COLLISION rejected.
  res = runNode(planCouncil, [
    'approve', '--scope', 'case-test', '--step', 's2', '--plan-session', 'plan-case-1',
    '--council', 'council-case-1:TechArt:APPROVE',
    '--guide-ref', 'references/r2-guide-v1.md',
    '--separation', 'Unoccluded full sphere geometry', '--downstream', 'Rig pivot verified cleanly', '--json'
  ], { env: { ...env, STUDIO_CONVERSATION_ID: 'PLAN-CASE-1' } });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /PLAN_PRODUCER_COLLISION/.test(e)));

  res = runNode(planCouncil, [
    'approve', '--scope', 'case-test', '--step', 's3', '--plan-session', 'plan-case-1',
    '--council', 'council-case-1:TechArt:APPROVE',
    '--guide-ref', 'references/r2-guide-v1.md',
    '--separation', 'Unoccluded full sphere geometry', '--downstream', 'Rig pivot verified cleanly', '--json'
  ], { env: { ...env, STUDIO_CONVERSATION_ID: 'COUNCIL-CASE-1' } });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /COUNCIL_PRODUCER_COLLISION/.test(e)));

  // subagent-dispatch-guard rejects mixed-case duplicate council & mixed-case producer collisions.
  const mixRecId = 'mix-case-receipt';
  const mixRecPath = getPlanCouncilReceiptPath(ws, mixRecId);
  writeRec(mixRecPath, {
    status: 'APPROVED', assetDir: null, piece: null, gate: null, guideSha256: shaV1,
    planSession: 'p-mix', councilReviews: [{ conversationId: 'c-mix', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'C-MIX', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(basePromptNoHeaders(mixRecId, 'references/r2-guide-v1.md')).decision, 'deny');
  writeRec(mixRecPath, {
    status: 'APPROVED', assetDir: null, piece: null, gate: null, guideSha256: shaV1,
    planSession: 'p-mix', councilReviews: [{ conversationId: 'c-mix-1', seat: 'art-audio', verdict: 'APPROVE' }, { conversationId: 'c-mix-2', seat: 'art-qa', verdict: 'APPROVE' }]
  });
  assert.equal(invokeDispatch(basePromptNoHeaders(mixRecId, 'references/r2-guide-v1.md'), { conversationId: 'P-MIX' }).decision, 'deny');
  assert.equal(invokeDispatch(basePromptNoHeaders(mixRecId, 'references/r2-guide-v1.md'), { conversationId: 'C-MIX-2' }).decision, 'deny');

  // R2-04: plan-council.mjs approve rejects BLOCKED_NEEDS_RESEARCH and pre-research guide on RESEARCH_UNLOCKED.
  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, status: 'BLOCKED_NEEDS_RESEARCH', activePiece: 'eye',
    gates: { G0: { status: 'PASS' }, G1: { status: 'BLOCKED_NEEDS_RESEARCH', piece: 'eye' } },
    pieces: { eye: { G1: { status: 'BLOCKED_NEEDS_RESEARCH', attempts: 2, lockedGuideSha256: shaV1 } } }
  }), 'utf8');
  res = runNode(planCouncil, [
    'approve', '--asset-dir', assetDir, '--piece', 'eye', '--gate', 'G1',
    '--plan-session', 'plan-case-1', '--council', 'council-case-1:TechArt:APPROVE,council-case-2:ArtQA:APPROVE',
    '--guide-ref', 'references/r2-guide-v2.md',
    '--separation', 'Unoccluded full sphere geometry', '--downstream', 'Rig pivot verified cleanly', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /BLOCKED_NEEDS_RESEARCH/.test(e)));

  fs.writeFileSync(stepPath, JSON.stringify({
    assetDir, status: 'RESEARCH_UNLOCKED', activePiece: 'eye',
    gates: { G0: { status: 'PASS' }, G1: { status: 'RESEARCH_UNLOCKED', piece: 'eye', unlockedGuideSha256: shaV2 } },
    pieces: { eye: { G1: { status: 'RESEARCH_UNLOCKED', attempts: 2, unlockedGuideSha256: shaV2 } } }
  }), 'utf8');
  res = runNode(planCouncil, [
    'approve', '--asset-dir', assetDir, '--piece', 'eye', '--gate', 'G1',
    '--plan-session', 'plan-case-1', '--council', 'council-case-1:TechArt:APPROVE,council-case-2:ArtQA:APPROVE',
    '--guide-ref', 'references/r2-guide-v1.md',
    '--separation', 'Unoccluded full sphere geometry', '--downstream', 'Rig pivot verified cleanly', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /STALE_PRE_RESEARCH_GUIDE/.test(e)));

  res = runNode(planCouncil, [
    'approve', '--asset-dir', assetDir, '--piece', 'eye', '--gate', 'G1',
    '--plan-session', 'plan-case-1', '--council', 'council-case-1:TechArt:APPROVE,council-case-2:ArtQA:APPROVE',
    '--guide-ref', 'references/r2-guide-v2.md',
    '--separation', 'Unoccluded full sphere geometry', '--downstream', 'Rig pivot verified cleanly', '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);

  // R2-05: step-gate.mjs G0 preserves unresolved aggregate receipt.status (BLOCKED_NEEDS_RESEARCH / RESEARCH_UNLOCKED / ITERATING).
  for (const unresolvedStatus of ['BLOCKED_NEEDS_RESEARCH', 'RESEARCH_UNLOCKED', 'ITERATING']) {
    fs.writeFileSync(stepPath, JSON.stringify({
      version: 1, slug: getStepGateSlug(ws, assetDir), assetDir, workflow: 'character-fit', activePiece: 'eye',
      status: unresolvedStatus, updatedAt: new Date().toISOString(),
      gates: { G0: { status: 'PASS' } },
      pieces: { eye: { G1: { status: unresolvedStatus, attempts: 2 } } }
    }), 'utf8');
    res = runNode(stepGate, ['check', '--workflow', 'character-fit', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'brow', '--json'], { env });
    assert.equal(res.status, 0, res.stdout);
    assert.equal(readStepGateReceipt(ws, assetDir).status, unresolvedStatus, `G0 must preserve ${unresolvedStatus}`);

    res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'brow', '--json'], { env });
    assert.equal(res.status, 0, res.stdout);
    assert.equal(readStepGateReceipt(ws, assetDir).status, unresolvedStatus, `intake-split G0 must preserve ${unresolvedStatus}`);
  }
});

