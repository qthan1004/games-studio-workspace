#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { checkAssembly, rasterInfo, readGlb } from './check-modular-assembly.mjs';
import {
  decodeImageDimensions,
  getStepGateReceiptPath,
  getStepGateSlug,
  readStepGateReceipt,
  resolveWorkspace,
  validateQcPair
} from './lib/studio-gates.mjs';

const WORKFLOWS = new Set(['intake-split', 'modular-3d', 'character-fit', 'hair-npr']);
const GATES = new Set(['G0', 'G1', 'G2', 'G3']);
const HAIR_METHODS = new Set(['thick_mesh', 'hair_cards']);
const PIECE_RE = /^[a-zA-Z0-9_.-]+$/;

const USAGE = `Usage:
  node step-gate.mjs check --workflow <intake-split|modular-3d|character-fit|hair-npr> --gate <G0|G1|G2|G3> --asset-dir <dir> [options]
  node step-gate.mjs status --asset-dir <dir> [--json]
  node step-gate.mjs prune-qc --asset-dir <dir> --approved [--dry-run] [--json]
`;

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function writeReceipt(receiptPath, receipt) {
  fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
  fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
}

function outputAndExit(payload, exitCode, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } else {
    if (payload.errors?.length) {
      for (const e of payload.errors) process.stdout.write(`ERROR: ${e}\n`);
    }
    if (payload.warnings?.length) {
      for (const w of payload.warnings) process.stdout.write(`WARN: ${w}\n`);
    }
    const label = payload.command === 'status'
      ? `step-gate status: exists=${payload.exists}${payload.status ? ' status=' + payload.status : ''}`
      : `step-gate [${payload.gate || payload.command}]: ${payload.status || (payload.ok ? 'PASS' : 'FAIL')}`;
    process.stdout.write(label + '\n');
  }
  process.exit(exitCode);
}

function resolveMaybeRelative(assetDir, rawPath) {
  if (!rawPath) return '';
  if (path.isAbsolute(rawPath)) return path.resolve(rawPath);
  const fromCwd = path.resolve(process.cwd(), rawPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromAsset = path.resolve(assetDir, rawPath);
  if (fs.existsSync(fromAsset)) return fromAsset;
  return fromCwd;
}

function walkRasterCandidates(dir, out, recursive) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const lower = entry.name.toLowerCase();
    if (entry.isDirectory()) {
      if (!recursive || lower === 'qc_evidence' || lower === 'proof') continue;
      walkRasterCandidates(path.join(dir, entry.name), out, true);
    } else if (entry.isFile() && /\.(png|webp)$/i.test(lower)) {
      out.add(path.resolve(dir, entry.name));
    }
  }
}

function scanRgbaParts(assetDir) {
  const candidates = new Set();
  walkRasterCandidates(path.join(assetDir, '2d', 'parts'), candidates, true);
  walkRasterCandidates(path.join(assetDir, 'parts'), candidates, true);
  walkRasterCandidates(path.join(assetDir, 'plates'), candidates, true);
  walkRasterCandidates(assetDir, candidates, false);
  const validRgba = [];
  const invalid = [];
  for (const file of candidates) {
    try {
      const info = rasterInfo(fs.readFileSync(file), file);
      if (info.hasAlpha) validRgba.push(file);
    } catch (err) {
      invalid.push({ file, error: err.message });
    }
  }
  return { validRgba, invalid };
}

function autoDetectQcPair(assetDir, explicitPath) {
  if (explicitPath) return { path: resolveMaybeRelative(assetDir, explicitPath), error: null };
  const qcDir = path.join(assetDir, 'qc_evidence');
  if (!fs.existsSync(qcDir)) {
    return { path: null, error: `Missing --qc-pair and directory not found: ${qcDir}` };
  }
  const mdFiles = fs.readdirSync(qcDir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md'))
    .map(e => path.join(qcDir, e.name));
  if (mdFiles.length === 0) {
    return { path: null, error: `No .md QC note found in ${qcDir}; supply --qc-pair.` };
  }
  if (mdFiles.length > 1) {
    return { path: null, error: `Multiple .md files in ${qcDir} (${mdFiles.length}); specify --qc-pair explicitly.` };
  }
  return { path: mdFiles[0], error: null };
}

function validateProofImages(assetDir, proofCsv, minCount) {
  const list = String(proofCsv || '').split(',').map(s => s.trim()).filter(Boolean);
  const errors = [];
  const resolved = [];
  if (list.length < minCount) {
    errors.push(`Requires at least ${minCount} proof image(s) via --proof (got ${list.length}).`);
    return { errors, proofs: resolved };
  }
  const seen = new Set();
  for (const item of list) {
    const abs = resolveMaybeRelative(assetDir, item);
    const norm = abs.replace(/\\/g, '/').toLowerCase();
    if (seen.has(norm)) {
      errors.push(`Duplicate proof image path: ${item}`);
      continue;
    }
    seen.add(norm);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      errors.push(`Proof image missing: ${item}`);
      continue;
    }
    try {
      const info = decodeImageDimensions(fs.readFileSync(abs), abs);
      if (info.width < 32 || info.height < 32) {
        errors.push(`Proof image too small (${info.width}x${info.height}, require >= 32x32): ${item}`);
      } else {
        resolved.push({ path: abs, ...info });
      }
    } catch (err) {
      errors.push(`Invalid proof image (${item}): ${err.message}`);
    }
  }
  return { errors, proofs: resolved };
}

function readGlbAccessor(glb, accessorIdx, isPosition) {
  const { doc, bin } = glb;
  const spec = doc.accessors?.[accessorIdx];
  if (!spec) throw new Error(`Missing GLB accessor ${accessorIdx}`);
  const view = doc.bufferViews?.[spec.bufferView];
  if (!bin || !view || view.buffer !== 0 || doc.buffers?.[0]?.uri || spec.sparse || spec.normalized) {
    throw new Error('GLB inspection requires embedded, uncompressed accessors');
  }
  const width = isPosition ? 12 : ({ 5121: 1, 5123: 2, 5125: 4 })[spec.componentType];
  if (isPosition ? (spec.type !== 'VEC3' || spec.componentType !== 5126) : (spec.type !== 'SCALAR' || !width)) {
    throw new Error(isPosition ? 'Expected VEC3 float32 POSITION accessor' : 'Expected unsigned SCALAR index accessor');
  }
  const stride = view.byteStride ?? width;
  const base = view.byteOffset ?? 0;
  const offset = spec.byteOffset ?? 0;
  const end = spec.count > 0 ? offset + (spec.count - 1) * stride + width : offset;
  if (![stride, base, offset, spec.count, view.byteLength].every(Number.isSafeInteger) ||
    base < 0 || offset < 0 || spec.count <= 0 || stride < width ||
    end > view.byteLength || base + view.byteLength > doc.buffers[0].byteLength) {
    throw new Error('GLB accessor bounds outside buffer');
  }
  const out = new Array(spec.count);
  for (let i = 0; i < spec.count; i++) {
    const start = base + offset + i * stride;
    if (!isPosition) {
      out[i] = bin.readUIntLE(start, width);
    } else {
      const pt = [
        bin.readFloatLE(start) * 1000,
        bin.readFloatLE(start + 4) * 1000,
        bin.readFloatLE(start + 8) * 1000
      ];
      if (!pt.every(Number.isFinite)) throw new Error('Non-finite POSITION vertex in GLB');
      out[i] = pt;
    }
  }
  return out;
}

function mat4Identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mat4Mul(a, b) {
  const out = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function nodeLocalMatrix(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) {
    const m = [...node.matrix];
    m[12] *= 1000;
    m[13] *= 1000;
    m[14] *= 1000;
    return m;
  }
  const t = node.translation || [0, 0, 0];
  const r = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0] * 1000, t[1] * 1000, t[2] * 1000, 1
  ];
}

function applyMat4Mm(m, pt) {
  return [
    m[0] * pt[0] + m[4] * pt[1] + m[8] * pt[2] + m[12],
    m[1] * pt[0] + m[5] * pt[1] + m[9] * pt[2] + m[13],
    m[2] * pt[0] + m[6] * pt[1] + m[10] * pt[2] + m[14]
  ];
}

function collectMeshInstances(doc) {
  const instances = [];
  if (Array.isArray(doc.scenes) && doc.scenes.length > 0 && Array.isArray(doc.nodes)) {
    const scene = doc.scenes[doc.scene ?? 0];
    const visit = (idx, parentMat, seen) => {
      if (seen.has(idx)) return;
      const node = doc.nodes[idx];
      if (!node) return;
      const worldMat = mat4Mul(parentMat, nodeLocalMatrix(node));
      if (node.mesh !== undefined && doc.meshes?.[node.mesh]) {
        instances.push({ mesh: doc.meshes[node.mesh], worldMat });
      }
      if (Array.isArray(node.children)) {
        const next = new Set(seen);
        next.add(idx);
        for (const child of node.children) visit(child, worldMat, next);
      }
    };
    for (const rootIdx of scene?.nodes || []) visit(rootIdx, mat4Identity(), new Set());
    if (instances.length > 0) return instances;
  }
  for (const mesh of doc.meshes || []) {
    instances.push({ mesh, worldMat: mat4Identity() });
  }
  return instances;
}

function analyzeGlbTopology(bytes) {
  const glb = readGlb(bytes);
  const { doc } = glb;
  const instances = collectMeshInstances(doc);
  const vertexIds = new Map();
  let nextVertId = 0;
  const edgeCounts = new Map();
  let totalTris = 0;
  let degenerateTris = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  const weldId = pt => {
    const key = `${Math.round(pt[0] * 10000)},${Math.round(pt[1] * 10000)},${Math.round(pt[2] * 10000)}`;
    let id = vertexIds.get(key);
    if (id === undefined) {
      id = nextVertId++;
      vertexIds.set(key, id);
    }
    return id;
  };

  for (const { mesh, worldMat } of instances) {
    for (const prim of mesh.primitives || []) {
      const mode = prim.mode ?? 4;
      if (mode !== 4) continue;
      if (prim.attributes?.POSITION === undefined) throw new Error('Triangle primitive missing POSITION attribute');
      const rawPoints = readGlbAccessor(glb, prim.attributes.POSITION, true);
      const points = rawPoints.map(pt => applyMat4Mm(worldMat, pt));
      const indices = prim.indices !== undefined
        ? readGlbAccessor(glb, prim.indices, false)
        : Array.from({ length: points.length }, (_, i) => i);
      if (indices.length % 3 !== 0) throw new Error('Incomplete triangle index buffer');
      for (let i = 0; i < indices.length; i += 3) {
        const p0 = points[indices[i]];
        const p1 = points[indices[i + 1]];
        const p2 = points[indices[i + 2]];
        if (!p0 || !p1 || !p2) throw new Error('Triangle index out of range');
        for (const p of [p0, p1, p2]) {
          if (p[0] < minX) minX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[2] < minZ) minZ = p[2];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] > maxY) maxY = p[1];
          if (p[2] > maxZ) maxZ = p[2];
        }
        const id0 = weldId(p0);
        const id1 = weldId(p1);
        const id2 = weldId(p2);
        const abx = p1[0] - p0[0], aby = p1[1] - p0[1], abz = p1[2] - p0[2];
        const acx = p2[0] - p0[0], acy = p2[1] - p0[1], acz = p2[2] - p0[2];
        const cx = aby * acz - abz * acy;
        const cy = abz * acx - abx * acz;
        const cz = abx * acy - aby * acx;
        const crossLen = Math.hypot(cx, cy, cz);
        totalTris++;
        if (id0 === id1 || id1 === id2 || id2 === id0 || crossLen <= 1e-9) {
          degenerateTris++;
          continue;
        }
        for (const [u, v] of [[id0, id1], [id1, id2], [id2, id0]]) {
          const eKey = u < v ? `${u}:${v}` : `${v}:${u}`;
          edgeCounts.set(eKey, (edgeCounts.get(eKey) || 0) + 1);
        }
      }
    }
  }

  let boundaryEdges = 0;
  let overSharedEdges = 0;
  for (const count of edgeCounts.values()) {
    if (count === 1) boundaryEdges++;
    else if (count > 2) overSharedEdges++;
  }
  const spans = totalTris > 0 ? [maxX - minX, maxY - minY, maxZ - minZ] : [0, 0, 0];
  const sortedSpans = [...spans].sort((a, b) => b - a);
  return {
    totalTris,
    degenerateTris,
    weldedVertices: vertexIds.size,
    boundaryEdges,
    overSharedEdges,
    nonManifoldEdges: boundaryEdges + overSharedEdges,
    bboxSpansMm: spans,
    flatBbox: !(sortedSpans[0] > 1.0 && sortedSpans[1] > 1.0 && sortedSpans[2] > 0.05)
  };
}

function checkGlbSurfaceUvAndMaterials(bytes) {
  const { doc } = readGlb(bytes);
  const errors = [];
  const meshes = doc.meshes || [];
  let triPrims = 0;
  for (let mi = 0; mi < meshes.length; mi++) {
    for (let pi = 0; pi < (meshes[mi].primitives || []).length; pi++) {
      const prim = meshes[mi].primitives[pi];
      if ((prim.mode ?? 4) !== 4) continue;
      triPrims++;
      const uvIdx = prim.attributes?.TEXCOORD_0;
      if (uvIdx === undefined || !doc.accessors?.[uvIdx] || !(doc.accessors[uvIdx].count > 0)) {
        errors.push(`GLB mesh[${mi}].primitive[${pi}] missing valid TEXCOORD_0 UV attribute.`);
      }
    }
  }
  if (triPrims === 0) errors.push('GLB contains 0 triangle primitives.');
  const matCount = Array.isArray(doc.materials) ? doc.materials.length : 0;
  if (matCount < 1) errors.push('GLB must define at least 1 material (doc.materials.length >= 1).');
  return { errors, triPrims, materials: matCount };
}

function readJsonReport(assetDir, rawPath, label) {
  const abs = resolveMaybeRelative(assetDir, rawPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { data: null, error: `${label} file not found: ${rawPath}` };
  }
  try {
    return { data: JSON.parse(fs.readFileSync(abs, 'utf8')), error: null };
  } catch (err) {
    return { data: null, error: `${label} invalid JSON (${rawPath}): ${err.message}` };
  }
}

function loadOrInitReceipt(workspace, assetDir, workflow) {
  const slug = getStepGateSlug(workspace, assetDir);
  const receiptPath = getStepGateReceiptPath(workspace, assetDir);
  const existing = readStepGateReceipt(workspace, assetDir);
  if (existing && typeof existing === 'object') {
    existing.gates = existing.gates || {};
    existing.pieces = existing.pieces || {};
    return { slug, receiptPath, receipt: existing, existed: true };
  }
  return {
    slug,
    receiptPath,
    existed: false,
    receipt: {
      version: 1,
      slug,
      assetDir: path.resolve(assetDir),
      workflow: workflow || '',
      activePiece: '',
      status: 'INIT',
      updatedAt: new Date().toISOString(),
      gates: {},
      pieces: {}
    }
  };
}

const { values, positionals } = parseArgs({
  options: {
    workflow: { type: 'string' },
    gate: { type: 'string' },
    'asset-dir': { type: 'string' },
    asset: { type: 'string' },
    piece: { type: 'string' },
    sample: { type: 'string' },
    target: { type: 'string' },
    mode: { type: 'string' },
    'hair-method': { type: 'string' },
    'allow-open-boundary': { type: 'boolean', default: false },
    proof: { type: 'string' },
    'qc-pair': { type: 'string' },
    'replay-a': { type: 'string' },
    'replay-b': { type: 'string' },
    'reopen-report': { type: 'string' },
    'blind-report': { type: 'string' },
    'nonregress-report': { type: 'string' },
    graph: { type: 'string' },
    runtime: { type: 'string' },
    'single-piece-delivery': { type: 'boolean', default: false },
    approved: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  },
  allowPositionals: true
});

if (values.help || positionals.length === 0) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const command = String(positionals[0] || '').toLowerCase();
const assetDirRaw = values['asset-dir'] || values.asset || '';
const asJson = Boolean(values.json);
const workspace = resolveWorkspace();

if (!['check', 'status', 'prune-qc'].includes(command)) {
  outputAndExit({ ok: false, command, status: 'ERROR', errors: [`Unknown subcommand '${command}'. Expected check, status, or prune-qc.`] }, 2, asJson);
}

if (!assetDirRaw) {
  outputAndExit({ ok: false, command, status: 'ERROR', errors: ['Missing required flag: --asset-dir <dir>.'] }, 2, asJson);
}

const assetDir = path.resolve(assetDirRaw);
const slug = getStepGateSlug(workspace, assetDir);
const receiptPath = getStepGateReceiptPath(workspace, assetDir);

if (command === 'status') {
  const receipt = readStepGateReceipt(workspace, assetDir);
  if (!receipt) {
    outputAndExit({ ok: true, command: 'status', exists: false, slug, assetDir, receiptPath }, 0, asJson);
  }
  outputAndExit({ ok: true, command: 'status', exists: true, receiptPath, ...receipt }, 0, asJson);
}

if (command === 'prune-qc') {
  if (!values.approved) {
    outputAndExit({
      ok: false,
      command: 'prune-qc',
      gate: 'G4',
      status: 'BLOCKED',
      errors: ['Refused: G4 prune-qc requires explicit --approved flag after Director approval.']
    }, 2, asJson);
  }
  const qcDir = path.join(assetDir, 'qc_evidence');
  const targets = [];
  const collectFiles = dir => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collectFiles(full);
      else targets.push(full);
    }
  };
  collectFiles(qcDir);
  if (values['dry-run']) {
    outputAndExit({
      ok: true,
      command: 'prune-qc',
      gate: 'G4',
      dryRun: true,
      status: 'DRY_RUN',
      assetDir,
      prunedCount: targets.length,
      wouldPrune: targets
    }, 0, asJson);
  }
  for (const file of targets) {
    fs.rmSync(file, { force: true });
  }
  if (fs.existsSync(qcDir)) {
    fs.rmSync(qcDir, { recursive: true, force: true });
  }
  const ts = new Date().toISOString();
  const { receipt } = loadOrInitReceipt(workspace, assetDir, '');
  receipt.gates.G4 = { status: 'PASS', prunedCount: targets.length, ts };
  receipt.updatedAt = ts;
  if (receipt.status !== 'BLOCKED_NEEDS_SPLITTING') receipt.status = 'PASS';
  writeReceipt(receiptPath, receipt);
  outputAndExit({
    ok: true,
    command: 'prune-qc',
    gate: 'G4',
    status: 'PASS',
    assetDir,
    receiptPath,
    prunedCount: targets.length,
    ts
  }, 0, asJson);
}

// Handle 'check' subcommand for G0..G3.
const workflow = String(values.workflow || '').toLowerCase();
const gate = String(values.gate || '').toUpperCase();
if (!WORKFLOWS.has(workflow) || !GATES.has(gate)) {
  outputAndExit({
    ok: false,
    command: 'check',
    gate,
    status: 'ERROR',
    errors: ['Invalid or missing --workflow (intake-split|modular-3d|character-fit|hair-npr) or --gate (G0|G1|G2|G3).']
  }, 2, asJson);
}
if (!fs.existsSync(assetDir) || !fs.statSync(assetDir).isDirectory()) {
  outputAndExit({
    ok: false,
    command: 'check',
    gate,
    status: 'BLOCKED',
    errors: [`Asset directory not found: ${assetDir}`]
  }, 1, asJson);
}

const ts = new Date().toISOString();
const { receipt } = loadOrInitReceipt(workspace, assetDir, workflow);
receipt.workflow = workflow;
receipt.assetDir = assetDir;

if (gate === 'G0') {
  const errors = [];
  const piece = String(values.piece || '').trim();
  if (!piece || !PIECE_RE.test(piece)) {
    errors.push('G0 requires --piece matching /^[a-zA-Z0-9_.-]+$/.');
  }
  const hairMethod = String(values['hair-method'] || '').trim();
  if (workflow === 'hair-npr' && !HAIR_METHODS.has(hairMethod)) {
    errors.push('Workflow hair-npr requires --hair-method thick_mesh or hair_cards.');
  }
  if (errors.length > 0) {
    outputAndExit({ ok: false, command: 'check', gate: 'G0', status: 'BLOCKED', errors }, 1, asJson);
  }
  const { validRgba } = scanRgbaParts(assetDir);
  if (hairMethod) receipt.hairMethod = hairMethod;
  receipt.activePiece = piece;
  receipt.updatedAt = ts;

  if (workflow === 'intake-split') {
    let sampleInfo = null;
    if (values.sample) {
      const samplePath = resolveMaybeRelative(assetDir, values.sample);
      if (!fs.existsSync(samplePath) || !fs.statSync(samplePath).isFile()) {
        outputAndExit({ ok: false, command: 'check', gate: 'G0', status: 'BLOCKED', errors: [`Sample file not found: ${values.sample}`] }, 1, asJson);
      }
      try {
        sampleInfo = decodeImageDimensions(fs.readFileSync(samplePath), samplePath);
      } catch (err) {
        outputAndExit({ ok: false, command: 'check', gate: 'G0', status: 'BLOCKED', errors: [`Invalid sample image: ${err.message}`] }, 1, asJson);
      }
    }
    receipt.gates.G0 = { status: 'PASS', mode: 'splitting', activePiece: piece, rgbaPartsFound: validRgba.length, ts };
    receipt.status = 'PASS';
    writeReceipt(receiptPath, receipt);
    outputAndExit({ ok: true, command: 'check', gate: 'G0', status: 'PASS', mode: 'splitting', activePiece: piece, rgbaPartsFound: validRgba.length, sampleInfo, receiptPath }, 0, asJson);
  }

  if (validRgba.length === 0) {
    receipt.gates.G0 = { status: 'BLOCKED_NEEDS_SPLITTING', activePiece: piece, rgbaPartsFound: 0, ts };
    receipt.status = 'BLOCKED_NEEDS_SPLITTING';
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G0',
      status: 'BLOCKED_NEEDS_SPLITTING',
      activePiece: piece,
      rgbaPartsFound: 0,
      receiptPath,
      errors: [`No valid RGBA sub-material parts found under ${assetDir}. STOP and propose ComfyUI or image-generator splitting before G1.`]
    }, 1, asJson);
  }

  receipt.gates.G0 = { status: 'PASS', activePiece: piece, rgbaPartsFound: validRgba.length, ...(hairMethod ? { hairMethod } : {}), ts };
  receipt.status = 'PASS';
  writeReceipt(receiptPath, receipt);
  outputAndExit({
    ok: true,
    command: 'check',
    gate: 'G0',
    status: 'PASS',
    activePiece: piece,
    rgbaPartsFound: validRgba.length,
    receiptPath
  }, 0, asJson);
}

if (gate === 'G1') {
  if (receipt.gates?.G0?.status !== 'PASS') {
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G1',
      status: 'BLOCKED',
      errors: [`G1 requires gates.G0.status === 'PASS' (current: ${receipt.gates?.G0?.status || 'MISSING'}).`]
    }, 1, asJson);
  }
  const piece = String(values.piece || receipt.activePiece || '').trim();
  if (!piece || !PIECE_RE.test(piece)) {
    outputAndExit({ ok: false, command: 'check', gate: 'G1', status: 'BLOCKED', errors: ['G1 requires valid --piece or activePiece from G0.'] }, 1, asJson);
  }
  if (!values.target) {
    outputAndExit({ ok: false, command: 'check', gate: 'G1', status: 'BLOCKED', errors: ['G1 requires --target <glb_or_img>.'] }, 1, asJson);
  }
  const targetPath = resolveMaybeRelative(assetDir, values.target);
  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    outputAndExit({ ok: false, command: 'check', gate: 'G1', status: 'BLOCKED', errors: [`Target file not found: ${values.target}`] }, 1, asJson);
  }
  const mode = String(values.mode || (/\.(png|webp)$/i.test(targetPath) ? '2d' : '3d')).toLowerCase();
  if (!['2d', '3d'].includes(mode)) {
    outputAndExit({ ok: false, command: 'check', gate: 'G1', status: 'BLOCKED', errors: [`Invalid --mode '${mode}'. Expected 2d or 3d.`] }, 1, asJson);
  }

  const errors = [];
  const targetBytes = fs.readFileSync(targetPath);
  const targetSha256 = sha256Bytes(targetBytes);
  let targetMetrics = null;

  if (mode === '2d') {
    try {
      const info = decodeImageDimensions(targetBytes, targetPath);
      if (!['png', 'webp'].includes(info.format)) {
        errors.push(`2D target must be PNG or WebP (got ${info.format}).`);
      }
      if (!info.hasAlpha) errors.push('2D target requires a true alpha channel (hasAlpha === true).');
      if (info.width % 4 !== 0 || info.height % 4 !== 0) {
        errors.push(`2D target dimensions (${info.width}x${info.height}) must be multiples of 4.`);
      }
      targetMetrics = info;
    } catch (err) {
      errors.push(`2D target decode failed: ${err.message}`);
    }
  } else {
    try {
      const topo = analyzeGlbTopology(targetBytes);
      targetMetrics = topo;
      if (topo.totalTris <= 0) errors.push('3D target has 0 triangles.');
      if (topo.flatBbox) {
        errors.push(`3D target failed bbox span check (${topo.bboxSpansMm.map(n => n.toFixed(3)).join(' x ')} mm; require >=2 axes > 1.0mm and 3rd > 0.05mm).`);
      }
      if (topo.degenerateTris > 0) {
        errors.push(`3D target has ${topo.degenerateTris} degenerate triangle(s).`);
      }
      const effectiveHairMethod = values['hair-method'] || receipt.hairMethod || '';
      const isOpenSheet = effectiveHairMethod === 'hair_cards' || Boolean(values['allow-open-boundary']);
      if (isOpenSheet) {
        if (topo.overSharedEdges > 0) {
          errors.push(`Open sheet has ${topo.overSharedEdges} non-manifold edge(s) with incidence > 2.`);
        }
      } else if (topo.nonManifoldEdges > 0) {
        errors.push(`Closed solid has ${topo.nonManifoldEdges} non-manifold edge(s) after 0.0001mm weld (boundary=${topo.boundaryEdges}, overShared=${topo.overSharedEdges}).`);
      }
    } catch (err) {
      errors.push(`3D target GLB check failed: ${err.message}`);
    }
  }

  const proofCheck = validateProofImages(assetDir, values.proof, mode === '2d' ? 1 : 2);
  errors.push(...proofCheck.errors);

  if (values['replay-a'] || values['replay-b']) {
    if (!values['replay-a'] || !values['replay-b']) {
      errors.push('Both --replay-a and --replay-b must be provided together.');
    } else {
      const pathA = resolveMaybeRelative(assetDir, values['replay-a']);
      const pathB = resolveMaybeRelative(assetDir, values['replay-b']);
      if (!fs.existsSync(pathA) || !fs.existsSync(pathB)) {
        errors.push('Replay comparison file(s) missing.');
      } else if (sha256Bytes(fs.readFileSync(pathA)) !== sha256Bytes(fs.readFileSync(pathB))) {
        errors.push('Replay determinism check failed: --replay-a and --replay-b SHA-256 differ.');
      }
    }
  }

  const qcAuto = autoDetectQcPair(assetDir, values['qc-pair']);
  let qcResult = null;
  if (qcAuto.error) {
    errors.push(qcAuto.error);
  } else {
    qcResult = validateQcPair(qcAuto.path);
    if (!qcResult.ok) errors.push(...qcResult.errors);
    else if (qcResult.verdict !== 'PASS') errors.push(`QC verdict is ${qcResult.verdict} (requires PASS / ĐÚNG to advance).`);
  }

  receipt.pieces[piece] = receipt.pieces[piece] || {};
  const attempts = (Number(receipt.pieces[piece]?.G1?.attempts) || 0) + 1;
  const andonRecommended = attempts >= 3;
  receipt.activePiece = piece;
  receipt.updatedAt = ts;

  if (errors.length > 0) {
    receipt.pieces[piece].G1 = { status: 'ITERATING', targetSha256, mode, attempts, andonRecommended, verdict: qcResult?.verdict || null, ts };
    receipt.gates.G1 = { status: 'ITERATING', piece, attempts, andonRecommended, ts };
    receipt.status = 'ITERATING';
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G1',
      status: 'ITERATING',
      piece,
      attempts,
      andonRecommended,
      targetSha256,
      targetMetrics,
      qc: qcResult,
      receiptPath,
      errors
    }, 1, asJson);
  }

  receipt.pieces[piece].G1 = { status: 'PASS', targetSha256, mode, attempts, andonRecommended: false, ts };
  receipt.gates.G1 = { status: 'PASS', piece, targetSha256, attempts, ts };
  receipt.status = 'PASS';
  writeReceipt(receiptPath, receipt);
  outputAndExit({
    ok: true,
    command: 'check',
    gate: 'G1',
    status: 'PASS',
    piece,
    attempts,
    andonRecommended: false,
    targetSha256,
    targetMetrics,
    qc: qcResult,
    receiptPath
  }, 0, asJson);
}

if (gate === 'G2') {
  const piece = String(values.piece || receipt.activePiece || '').trim();
  if (!piece || receipt.pieces?.[piece]?.G1?.status !== 'PASS') {
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G2',
      status: 'BLOCKED',
      errors: [`G2 requires pieces['${piece || '?'}'].G1.status === 'PASS' first.`]
    }, 1, asJson);
  }
  if (!values.target) {
    outputAndExit({ ok: false, command: 'check', gate: 'G2', status: 'BLOCKED', errors: ['G2 requires --target <glb_or_img>.'] }, 1, asJson);
  }
  const targetPath = resolveMaybeRelative(assetDir, values.target);
  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    outputAndExit({ ok: false, command: 'check', gate: 'G2', status: 'BLOCKED', errors: [`Target file not found: ${values.target}`] }, 1, asJson);
  }
  const mode = String(values.mode || receipt.pieces[piece]?.G1?.mode || (/\.(png|webp)$/i.test(targetPath) ? '2d' : '3d')).toLowerCase();
  const errors = [];
  const targetBytes = fs.readFileSync(targetPath);
  const targetSha256 = sha256Bytes(targetBytes);
  let surfaceMetrics = null;

  if (mode === '3d') {
    try {
      surfaceMetrics = checkGlbSurfaceUvAndMaterials(targetBytes);
      errors.push(...surfaceMetrics.errors);
    } catch (err) {
      errors.push(`G2 3D target check failed: ${err.message}`);
    }
  } else {
    try {
      const info = decodeImageDimensions(targetBytes, targetPath);
      if (!info.hasAlpha) errors.push('G2 2D target requires alpha channel.');
      surfaceMetrics = info;
    } catch (err) {
      errors.push(`G2 2D target check failed: ${err.message}`);
    }
  }

  const proofCheck = validateProofImages(assetDir, values.proof, 2);
  errors.push(...proofCheck.errors);

  const qcAuto = autoDetectQcPair(assetDir, values['qc-pair']);
  let qcResult = null;
  if (qcAuto.error) {
    errors.push(qcAuto.error);
  } else {
    qcResult = validateQcPair(qcAuto.path);
    if (!qcResult.ok) errors.push(...qcResult.errors);
    else if (qcResult.verdict !== 'PASS') errors.push(`QC verdict is ${qcResult.verdict} (requires PASS / ĐÚNG to advance).`);
  }

  const attempts = (Number(receipt.pieces[piece]?.G2?.attempts) || 0) + 1;
  const andonRecommended = attempts >= 3;
  receipt.activePiece = piece;
  receipt.updatedAt = ts;

  if (errors.length > 0) {
    receipt.pieces[piece].G2 = { status: 'ITERATING', targetSha256, attempts, andonRecommended, verdict: qcResult?.verdict || null, ts };
    receipt.gates.G2 = { status: 'ITERATING', piece, attempts, andonRecommended, ts };
    receipt.status = 'ITERATING';
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G2',
      status: 'ITERATING',
      piece,
      attempts,
      andonRecommended,
      targetSha256,
      surfaceMetrics,
      qc: qcResult,
      receiptPath,
      errors
    }, 1, asJson);
  }

  receipt.pieces[piece].G2 = { status: 'PASS', targetSha256, attempts, andonRecommended: false, ts };
  receipt.gates.G2 = { status: 'PASS', piece, targetSha256, attempts, ts };
  receipt.status = 'PASS';
  writeReceipt(receiptPath, receipt);
  outputAndExit({
    ok: true,
    command: 'check',
    gate: 'G2',
    status: 'PASS',
    piece,
    attempts,
    andonRecommended: false,
    targetSha256,
    surfaceMetrics,
    qc: qcResult,
    receiptPath
  }, 0, asJson);
}

if (gate === 'G3') {
  if (receipt.gates?.G2?.status !== 'PASS') {
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G3',
      status: 'BLOCKED',
      errors: [`G3 requires gates.G2.status === 'PASS' (current: ${receipt.gates?.G2?.status || 'MISSING'}).`]
    }, 1, asJson);
  }
  const errors = [];
  let assemblyResult = null;
  const activePiece = String(values.piece || receipt.activePiece || '').trim();

  if (values.graph) {
    const graphPath = resolveMaybeRelative(assetDir, values.graph);
    const runtimePath = values.runtime ? resolveMaybeRelative(assetDir, values.runtime) : undefined;
    try {
      assemblyResult = checkAssembly(graphPath, runtimePath);
      const graphDoc = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
      if (values['single-piece-delivery']) {
        if (!activePiece || receipt.pieces?.[activePiece]?.G2?.status !== 'PASS') {
          errors.push(`Active piece '${activePiece || '?'}' does not have G2 === PASS.`);
        }
      } else {
        for (const part of graphDoc.parts || []) {
          if (receipt.pieces?.[part.part_id]?.G2?.status !== 'PASS') {
            errors.push(`Assembly part '${part.part_id}' is missing G2 === PASS receipt.`);
          }
        }
      }
    } catch (err) {
      errors.push(`Assembly check failed: ${err.message}`);
    }
  } else if (values['single-piece-delivery']) {
    if (!activePiece || receipt.pieces?.[activePiece]?.G2?.status !== 'PASS') {
      errors.push(`Single-piece delivery requires pieces['${activePiece || '?'}'].G2 === PASS.`);
    }
  }

  if (!values['reopen-report']) {
    errors.push('G3 requires --reopen-report <json>.');
  } else {
    const reopen = readJsonReport(assetDir, values['reopen-report'], 'reopen-report');
    if (reopen.error) {
      errors.push(reopen.error);
    } else if (!(reopen.data?.ok === true && Number(reopen.data?.tris) > 0 && reopen.data?.materials_ok !== false)) {
      errors.push('reopen-report failed: require ok === true, tris > 0, and materials_ok !== false.');
    }
  }

  if (values['nonregress-report']) {
    const nr = readJsonReport(assetDir, values['nonregress-report'], 'nonregress-report');
    if (nr.error) errors.push(nr.error);
    else if (nr.data?.ok !== true) errors.push('nonregress-report failed: require ok === true.');
  }

  if (values['blind-report']) {
    const blind = readJsonReport(assetDir, values['blind-report'], 'blind-report');
    if (blind.error) errors.push(blind.error);
    else if (!(blind.data?.ok === true || blind.data?.consistent_win === true)) {
      errors.push('blind-report failed: require ok === true or consistent_win === true.');
    }
  }

  const qcAuto = autoDetectQcPair(assetDir, values['qc-pair']);
  let qcResult = null;
  if (qcAuto.error) {
    errors.push(qcAuto.error);
  } else {
    qcResult = validateQcPair(qcAuto.path);
    if (!qcResult.ok) errors.push(...qcResult.errors);
    else if (qcResult.verdict !== 'PASS') errors.push(`QC verdict is ${qcResult.verdict} (requires PASS / ĐÚNG to complete G3).`);
  }

  const attempts = (Number(receipt.gates?.G3?.attempts) || 0) + 1;
  const andonRecommended = attempts >= 3;
  receipt.updatedAt = ts;

  if (errors.length > 0) {
    receipt.gates.G3 = { status: 'ITERATING', attempts, andonRecommended, verdict: qcResult?.verdict || null, ts };
    receipt.status = 'ITERATING';
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G3',
      status: 'ITERATING',
      attempts,
      andonRecommended,
      assemblyResult,
      qc: qcResult,
      receiptPath,
      errors
    }, 1, asJson);
  }

  receipt.gates.G3 = { status: 'PASS', attempts, andonRecommended: false, ts };
  receipt.status = 'PASS';
  writeReceipt(receiptPath, receipt);
  outputAndExit({
    ok: true,
    command: 'check',
    gate: 'G3',
    status: 'PASS',
    attempts,
    andonRecommended: false,
    assemblyResult,
    qc: qcResult,
    receiptPath
  }, 0, asJson);
}
