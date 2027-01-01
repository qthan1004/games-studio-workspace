#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { lintArtSubmission, measureArtTarget, verifyArtQaReport } from './art-qa-measure.mjs';
import { checkAssembly, rasterInfo, readGlb } from './check-modular-assembly.mjs';
import {
  decodeImageDimensions,
  getAssetAuthorProvenancePath,
  getQaFileProvenancePath,
  getQaSessionProvenancePath,
  getStepGateReceiptPath,
  getStepGateSlug,
  readStepGateReceipt,
  resolveWorkspace,
  validateQcPair
} from './lib/studio-gates.mjs';

const WORKFLOWS = new Set(['intake-split', 'modular-3d', 'character-fit', 'hair-npr']);
const GATES = new Set(['G0', 'G1', 'G2', 'G3']);
const HAIR_METHODS = new Set(['thick_mesh', 'hair_cards']);
const FAULT_LAYERS = new Set(['INTAKE_2D', 'CAGE_TOPOLOGY', 'VOLUME_PROPORTION', 'NORMAL_SHADER_LIGHT']);
const PIECE_RE = /^[a-zA-Z0-9_.-]+$/;

const USAGE = `Usage:
  node step-gate.mjs check --workflow <intake-split|modular-3d|character-fit|hair-npr> --gate <G0|G1|G2|G3> --asset-dir <dir> [options]
  node step-gate.mjs status --asset-dir <dir> [--json]
  node step-gate.mjs unlock-research --asset-dir <dir> [--piece <piece>] --gate <G1|G2|G3> --guide-ref <path> --hypothesis "<text>" [--json]
  node step-gate.mjs reset-andon --asset-dir <dir> [--piece <piece>] [--gate <G1|G2|G3>] --reason "<text>" [--json]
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
  if (Array.isArray(doc.scenes) && doc.scenes.length > 0) {
    const scene = doc.scenes[doc.scene ?? 0];
    if (!scene) throw new Error('GLB active scene index is invalid.');
    if (Array.isArray(doc.nodes)) {
      const visit = (idx, parentMat, seen) => {
        if (seen.has(idx)) return;
        const node = doc.nodes[idx];
        if (!node) return;
        const worldMat = mat4Mul(parentMat, nodeLocalMatrix(node));
        if (node.mesh !== undefined && doc.meshes?.[node.mesh]) {
          instances.push({ meshIndex: node.mesh, mesh: doc.meshes[node.mesh], worldMat });
        }
        if (Array.isArray(node.children)) {
          const next = new Set(seen);
          next.add(idx);
          for (const child of node.children) visit(child, worldMat, next);
        }
      };
      for (const rootIdx of scene.nodes || []) visit(rootIdx, mat4Identity(), new Set());
    }
    if (instances.length === 0) {
      throw new Error('GLB active scene has 0 reachable mesh nodes.');
    }
    return instances;
  }
  for (let mi = 0; mi < (doc.meshes || []).length; mi++) {
    instances.push({ meshIndex: mi, mesh: doc.meshes[mi], worldMat: mat4Identity() });
  }
  if (instances.length === 0) {
    throw new Error('GLB contains 0 mesh instances.');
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

function depthAtMm(triangles, x, y) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
    const bx = b[0] - a[0], by = b[1] - a[1];
    const cx = c[0] - a[0], cy = c[1] - a[1];
    const det = bx * cy - by * cx;
    if (!det) continue;
    const u = ((x - a[0]) * cy - (y - a[1]) * cx) / det;
    const v = ((y - a[1]) * bx - (x - a[0]) * by) / det;
    if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) continue;
    const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
    if (z < low) low = z;
    if (z > high) high = z;
  }
  if (!(high > low)) throw new Error('Missing front or back surface at blade edge.');
  return high - low;
}

function checkPartSectionAndEdge(part, bytes) {
  const glb = readGlb(bytes);
  const instances = collectMeshInstances(glb.doc);
  const triangles = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { mesh, worldMat } of instances) {
    for (const prim of mesh.primitives || []) {
      if ((prim.mode ?? 4) !== 4) continue;
      if (prim.attributes?.POSITION === undefined) throw new Error('Triangle primitive missing POSITION.');
      const points = readGlbAccessor(glb, prim.attributes.POSITION, true).map(pt => applyMat4Mm(worldMat, pt));
      const indices = prim.indices !== undefined
        ? readGlbAccessor(glb, prim.indices, false)
        : Array.from({ length: points.length }, (_, i) => i);
      if (indices.length % 3 !== 0) throw new Error('Incomplete triangle index buffer.');
      for (const idx of indices) {
        const pt = points[idx];
        if (!pt) throw new Error('Triangle index out of range.');
        if (pt[1] < minY) minY = pt[1];
        if (pt[1] > maxY) maxY = pt[1];
        triangles.push(pt);
      }
    }
  }
  if (!(maxY > minY)) throw new Error('No longitudinal span on local Y axis.');
  const samples = part.thickness_profile;
  if (!Array.isArray(samples) || samples.length < 3 || samples[0]?.position !== 0 || samples.at(-1)?.position !== 1) {
    throw new Error('thickness_profile needs root (0), interior, and tip (1) samples.');
  }
  let prevPos = -1;
  const depths = [];
  for (const sample of samples) {
    const { position, profile } = sample;
    if (!Number.isFinite(position) || position <= prevPos || position > 1 || !String(profile || '').trim()) {
      throw new Error('Require ordered section positions and named profiles.');
    }
    prevPos = position;
    const y = position === 1 ? maxY : minY + (maxY - minY) * position;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < triangles.length; i += 3) {
      for (let edge = 0; edge < 3; edge++) {
        const a = triangles[i + edge];
        const b = triangles[i + (edge + 1) % 3];
        if (y < Math.min(a[1], b[1]) || y > Math.max(a[1], b[1])) continue;
        const t = a[1] === b[1] ? 0 : (y - a[1]) / (b[1] - a[1]);
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[2] + (b[2] - a[2]) * t;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
    }
    if (!Number.isFinite(minX)) throw new Error(`No geometry at section position ${position}.`);
    const actual = { width_mm: maxX - minX, thickness_mm: maxZ - minZ };
    const endpoint = position === 0 || position === 1;
    for (const key of ['width_mm', 'thickness_mm']) {
      if (!Number.isFinite(sample[key]) || sample[key] < 0 || (!endpoint && !(sample[key] > 0 && actual[key] > 0)) ||
        Math.abs(sample[key] - actual[key]) > Math.max(0.05, actual[key] * 0.02)) {
        throw new Error(`${key} at ${position} measured ${actual[key].toFixed(3)}, declared ${sample[key]}`);
      }
    }
    if (position > 0 && position < 1 && part.edge !== undefined) {
      if (!['left', 'right', 'both'].includes(part.edge)) throw new Error('edge must be left, right, or both.');
      const limit = part.edge_max_ratio ?? 0.5;
      if (!Number.isFinite(limit) || limit <= 0 || limit >= 1 || (limit !== 0.5 && !String(part.edge_ratio_reason || '').trim())) {
        throw new Error('Invalid edge_max_ratio or missing edge_ratio_reason.');
      }
      for (const side of part.edge === 'both' ? ['left', 'right'] : [part.edge]) {
        const fraction = side === 'left' ? 0.05 : 0.95;
        const depth = depthAtMm(triangles, minX + fraction * actual.width_mm, y);
        const ratio = depth / actual.thickness_mm;
        if (ratio > limit + 1e-6) {
          throw new Error(`${side} edge ratio ${ratio.toFixed(3)} exceeds ${limit} at ${position}`);
        }
      }
    }
    depths.push(actual.thickness_mm);
  }
  const maxDepth = Math.max(...depths);
  if (maxDepth - Math.min(...depths) <= maxDepth * 0.02 && !String(part.constant_section_reason || '').trim()) {
    throw new Error('Uniform thickness requires constant_section_reason.');
  }
}

function validateUvAccessor(glb, uvIdx, posCount) {
  const { doc, bin } = glb;
  const spec = doc.accessors?.[uvIdx];
  if (!spec) return `missing accessor ${uvIdx}`;
  if (spec.type !== 'VEC2') return `expected VEC2, got ${spec.type || 'unknown'}`;
  const compSize = ({ 5126: 4, 5121: 1, 5123: 2 })[spec.componentType];
  if (!compSize) return `invalid componentType ${spec.componentType}`;
  if (!Number.isSafeInteger(spec.count) || spec.count <= 0) return `invalid count ${spec.count}`;
  if (posCount !== null && spec.count !== posCount) {
    return `count ${spec.count} does not match POSITION count ${posCount}`;
  }
  const view = doc.bufferViews?.[spec.bufferView];
  if (!view) return `missing bufferView ${spec.bufferView}`;
  const buf = doc.buffers?.[view.buffer];
  if (!buf) return `missing buffer ${view.buffer}`;
  const width = compSize * 2;
  const stride = view.byteStride ?? width;
  const base = view.byteOffset ?? 0;
  const offset = spec.byteOffset ?? 0;
  const end = offset + (spec.count - 1) * stride + width;
  if (![stride, base, offset, view.byteLength, buf.byteLength].every(Number.isSafeInteger) ||
    base < 0 || offset < 0 || stride < width ||
    end > view.byteLength || base + view.byteLength > buf.byteLength) {
    return 'accessor bounds outside bufferView/buffer';
  }
  if (view.buffer === 0 && !buf.uri && (!bin || base + view.byteLength > bin.length)) {
    return 'accessor bounds exceed GLB binary chunk';
  }
  return null;
}

function checkGlbSurfaceUvAndMaterials(bytes) {
  const glb = readGlb(bytes);
  const { doc } = glb;
  const instances = collectMeshInstances(doc);
  const errors = [];
  const matCount = Array.isArray(doc.materials) ? doc.materials.length : 0;
  const seenMeshes = new Set();
  let triPrims = 0;
  for (const { meshIndex, mesh } of instances) {
    if (seenMeshes.has(meshIndex)) continue;
    seenMeshes.add(meshIndex);
    for (let pi = 0; pi < (mesh.primitives || []).length; pi++) {
      const prim = mesh.primitives[pi];
      if ((prim.mode ?? 4) !== 4) continue;
      triPrims++;
      const posSpec = doc.accessors?.[prim.attributes?.POSITION];
      const posCount = (posSpec?.type === 'VEC3' && Number.isSafeInteger(posSpec.count) && posSpec.count > 0) ? posSpec.count : null;
      if (posCount === null) {
        errors.push(`GLB mesh[${meshIndex}].primitive[${pi}] missing valid VEC3 POSITION accessor.`);
      }
      const uvIdx = prim.attributes?.TEXCOORD_0;
      if (uvIdx === undefined) {
        errors.push(`GLB mesh[${meshIndex}].primitive[${pi}] missing TEXCOORD_0 UV attribute.`);
      } else {
        const uvErr = validateUvAccessor(glb, uvIdx, posCount);
        if (uvErr) errors.push(`GLB mesh[${meshIndex}].primitive[${pi}] invalid TEXCOORD_0 (${uvErr}).`);
      }
      if (!Number.isInteger(prim.material) || prim.material < 0 || prim.material >= matCount) {
        errors.push(`GLB mesh[${meshIndex}].primitive[${pi}] missing valid material index (got ${prim.material}, materials=${matCount}).`);
      }
    }
  }
  if (triPrims === 0) errors.push('GLB active scene contains 0 triangle primitives.');
  if (matCount < 1) errors.push('GLB must define at least 1 material (doc.materials.length >= 1).');
  return { errors, triPrims, materials: matCount };
}

function isValidReopenReport(data) {
  if (!data || typeof data !== 'object') return false;
  const tris = Number(data.tris);
  if (!(tris > 0)) return false;
  if (data.ok === true && data.materials_ok !== false) return true;
  if (data.ok === false || data.materials_ok === false || data.mesh_budget_ok === false) return false;
  return Number.isInteger(data.non_manifold_edges) && data.non_manifold_edges === 0 && Number(data.material_count) > 0;
}

function resolveGuideRefFile(ws, assetDir, rawRef) {
  const ref = String(rawRef || '').trim();
  if (!ref) return { guideRef: '', guidePath: '', guideSha256: null, exists: false };
  const filePart = ref.replace(/#.*$/, '').replace(/@[^/\\]*$/, '').trim();
  if (!filePart) return { guideRef: ref, guidePath: '', guideSha256: null, exists: false };
  const candidates = path.isAbsolute(filePart)
    ? [path.resolve(filePart)]
    : [
        path.resolve(ws, filePart),
        path.resolve(process.cwd(), filePart),
        ...(assetDir ? [path.resolve(assetDir, filePart)] : [])
      ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        return {
          guideRef: ref,
          guidePath: cand,
          guideSha256: sha256Bytes(fs.readFileSync(cand)),
          exists: true
        };
      }
    } catch { /* try next candidate */ }
  }
  return { guideRef: ref, guidePath: '', guideSha256: null, exists: false };
}

function readJsonSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function autoDetectSubmission(assetDir, piece, gate, explicitPath) {
  if (explicitPath) {
    const abs = resolveMaybeRelative(assetDir, explicitPath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return { path: null, error: `Submission file not found: ${explicitPath}` };
    }
    return { path: abs, error: null };
  }
  const gLower = String(gate || '').toLowerCase();
  const candidates = [];
  if (piece) candidates.push(path.join(assetDir, 'proof', `${piece}_${gLower}_submission.json`));
  candidates.push(path.join(assetDir, 'proof', `${gLower}_submission.json`));
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return { path: cand, error: null };
    }
  }
  return {
    path: null,
    error: `Missing --submission JSON (auto-detect checked proof/${piece ? `${piece}_` : ''}${gLower}_submission.json and proof/${gLower}_submission.json).`
  };
}

function validateDualTrackQaGate({
  workspace,
  assetDir,
  gate,
  effectiveTargetSha256,
  qcResult,
  submissionPath,
  allowOpenBoundary = false,
  expectedMode = ''
}) {
  const errors = [];
  let qaJsonPath = null;
  let qaConversationId = '';
  let qaVerdict = null;
  let sessionViolation = false;
  const expectedGate = String(gate || '').trim().toUpperCase();
  const modeRaw = String(expectedMode || '').trim().toLowerCase();
  const normalizedExpectedMode = ['2d', '3d'].includes(modeRaw) ? modeRaw : '';
  const pushUniqueErrors = list => {
    for (const err of list || []) {
      if (!errors.includes(err)) errors.push(err);
    }
  };

  if (!qcResult?.mdPath) {
    return { errors, qaJsonPath, qaConversationId, qaVerdict, sessionViolation };
  }

  if (!qcResult.hasMatchScoreLine) {
    errors.push("QC markdown missing Track match score line ('- Điểm khớp: Track A ...% | Track B ...%').");
  }

  qaJsonPath = `${qcResult.mdPath.slice(0, -3)}.qa.json`;
  let qaData = null;
  if (!fs.existsSync(qaJsonPath) || !fs.statSync(qaJsonPath).isFile()) {
    errors.push(`Missing sibling QA report JSON: ${qaJsonPath}`);
  } else {
    try {
      qaData = JSON.parse(fs.readFileSync(qaJsonPath, 'utf8'));
    } catch (err) {
      errors.push(`Invalid QA report JSON (${path.basename(qaJsonPath)}): ${err.message}`);
    }
  }

  if (qaData && qaData.gate !== undefined && String(qaData.gate || '').trim().toUpperCase() !== expectedGate) {
    errors.push(`QA_GATE_MISMATCH: qa.gate '${qaData.gate || 'missing'}' !== expected '${expectedGate}'.`);
  }
  if (qaData && normalizedExpectedMode && qaData.mode !== undefined && String(qaData.mode || '').trim().toLowerCase() !== normalizedExpectedMode) {
    errors.push(`QA_MODE_MISMATCH: qa.mode '${qaData.mode || 'missing'}' !== expected '${normalizedExpectedMode}'.`);
  }

  const fileProvQa = readJsonSafe(getQaFileProvenancePath(workspace, qaJsonPath));
  const fileProvMd = readJsonSafe(getQaFileProvenancePath(workspace, qcResult.mdPath));
  if (fileProvQa?.writerRole !== 'art-qa' || fileProvMd?.writerRole !== 'art-qa') {
    errors.push(`PROVENANCE_VIOLATION: both ${path.basename(qaJsonPath)} and ${path.basename(qcResult.mdPath)} must carry write-guard provenance with writerRole === 'art-qa'.`);
  } else {
    const qaConv = String(fileProvQa.conversationId || '').trim();
    const mdConv = String(fileProvMd.conversationId || '').trim();
    if (!qaConv || qaConv !== mdConv) {
      errors.push(`PROVENANCE_VIOLATION: missing or mismatched qaConversationId between ${path.basename(qaJsonPath)} and ${path.basename(qcResult.mdPath)}.`);
    } else {
      qaConversationId = qaConv;
      const authorProv = readJsonSafe(getAssetAuthorProvenancePath(workspace, assetDir));
      if (authorProv?.conversationId && String(authorProv.conversationId).trim() === qaConversationId) {
        errors.push(`SELF_JUDGING_DETECTED: art-qa conversationId '${qaConversationId}' matches asset author conversationId.`);
      }
      const sessionProv = readJsonSafe(getQaSessionProvenancePath(workspace, qaConversationId));
      const targetMismatch = Boolean(sessionProv?.targetSha256 && effectiveTargetSha256 && sessionProv.targetSha256 !== effectiveTargetSha256);
      const gateMismatch = Boolean(sessionProv?.gate && expectedGate && String(sessionProv.gate).trim().toUpperCase() !== expectedGate);
      if (targetMismatch || gateMismatch) {
        sessionViolation = true;
        errors.push(`FRESH_SESSION_VIOLATION: qaConversationId '${qaConversationId}' already judged (${sessionProv.gate || 'unknown'}, '${sessionProv.targetSha256 || 'unknown'}'), cannot judge (${expectedGate}, '${effectiveTargetSha256 || 'unknown'}').`);
      }
    }
  }

  if (qcResult.verdict && qcResult.verdict !== 'PASS') {
    if (submissionPath) {
      const subLint = lintArtSubmission(assetDir, submissionPath, { expectedGate, expectedMode: normalizedExpectedMode });
      if (!subLint.ok) pushUniqueErrors(subLint.errors);
    }
    if (!qcResult.hasFaultTraceLine) {
      errors.push("Non-PASS QC markdown requires '- Trace gốc lỗi:' line.");
    }
    const traces = qaData?.fault_traces;
    if (!Array.isArray(traces) || traces.length === 0) {
      errors.push('Non-PASS .qa.json requires non-empty fault_traces[] array.');
    } else {
      for (let i = 0; i < traces.length; i++) {
        const item = traces[i];
        const layer = String(item?.layer || '').trim().toUpperCase();
        const defect = String(item?.defect || item?.cause || item?.root_cause || item?.symptom || '').trim();
        const fix = String(item?.optimization_fix || '').trim();
        if (!FAULT_LAYERS.has(layer)) {
          errors.push(`fault_traces[${i}].layer '${item?.layer || ''}' must be one of INTAKE_2D|CAGE_TOPOLOGY|VOLUME_PROPORTION|NORMAL_SHADER_LIGHT.`);
        }
        if (!defect) errors.push(`fault_traces[${i}] requires non-empty defect/cause/root_cause/symptom.`);
        if (!fix) errors.push(`fault_traces[${i}] requires non-empty optimization_fix.`);
      }
    }
  } else if (qcResult.verdict === 'PASS' && submissionPath && qaData) {
    const measured = measureArtTarget(assetDir, submissionPath, {
      allowOpenBoundary,
      expectedGate,
      expectedMode: normalizedExpectedMode,
      forceUvScan: expectedGate === 'G2' || expectedGate === 'G3'
    });
    qaVerdict = verifyArtQaReport(assetDir, submissionPath, qaJsonPath, measured, {
      expectedGate,
      expectedMode: normalizedExpectedMode
    });
    if (effectiveTargetSha256 && qaVerdict.target_sha256 && qaVerdict.target_sha256 !== effectiveTargetSha256) {
      errors.push(`TARGET_SHA256_MISMATCH: submission target '${qaVerdict.target_sha256}' differs from gate target '${effectiveTargetSha256}'.`);
    }
    const hasOccludedRoi = (measured.submission?.aperture_rois || []).some(r => (r.expected ?? r.kind) === 'occluded_inner_wall');
    if (hasOccludedRoi && !qcResult.hasOcclusionLine) {
      errors.push("QC markdown requires '- Giải trình góc nhìn:' when submission declares occluded_inner_wall ROI.");
    }
    if (!qaVerdict.ok) {
      pushUniqueErrors(qaVerdict.errors);
    }
  } else if (submissionPath) {
    const subLint = lintArtSubmission(assetDir, submissionPath, { expectedGate, expectedMode: normalizedExpectedMode });
    if (!subLint.ok) pushUniqueErrors(subLint.errors);
  }

  return { errors, qaJsonPath, qaConversationId, qaVerdict, sessionViolation };
}

function recordQaSessionProvenance(workspace, qaConversationId, targetSha256, gate, assetDir, stamp) {
  if (!qaConversationId || !targetSha256) return;
  const sessionPath = getQaSessionProvenancePath(workspace, qaConversationId);
  if (fs.existsSync(sessionPath)) return;
  fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
  fs.writeFileSync(sessionPath, JSON.stringify({
    qaConversationId,
    targetSha256,
    gate,
    assetDir,
    ts: stamp
  }, null, 2) + '\n', 'utf8');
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
    submission: { type: 'string' },
    'guide-ref': { type: 'string' },
    hypothesis: { type: 'string' },
    reason: { type: 'string' },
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

if (!['check', 'status', 'prune-qc', 'reset-andon', 'unlock-research'].includes(command)) {
  outputAndExit({ ok: false, command, status: 'ERROR', errors: [`Unknown subcommand '${command}'. Expected check, status, unlock-research, reset-andon, or prune-qc.`] }, 2, asJson);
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

if (command === 'unlock-research') {
  const targetGate = String(values.gate || '').trim().toUpperCase();
  const guideRefRaw = String(values['guide-ref'] || '').trim();
  const hypothesis = String(values.hypothesis || '').trim();
  if (!['G1', 'G2', 'G3'].includes(targetGate) || !guideRefRaw || !hypothesis) {
    outputAndExit({
      ok: false,
      command: 'unlock-research',
      status: 'ERROR',
      errors: ['unlock-research requires --gate <G1|G2|G3>, --guide-ref <path>, and --hypothesis "<text>".']
    }, 2, asJson);
  }
  const existing = readStepGateReceipt(workspace, assetDir);
  if (!existing) {
    outputAndExit({ ok: false, command: 'unlock-research', status: 'BLOCKED', errors: ['No step-gate receipt found for this asset directory.'] }, 1, asJson);
  }
  const targetPiece = targetGate === 'G3'
    ? ''
    : String(values.piece || existing.gates?.[targetGate]?.piece || existing.activePiece || '').trim();
  const pieceState = targetPiece ? existing.pieces?.[targetPiece]?.[targetGate] : null;
  const gateState = existing.gates?.[targetGate];
  const currentState = pieceState || gateState;
  if (currentState?.status !== 'BLOCKED_NEEDS_RESEARCH') {
    outputAndExit({
      ok: false,
      command: 'unlock-research',
      gate: targetGate,
      piece: targetPiece || null,
      status: 'BLOCKED',
      errors: [`Target ${targetGate}${targetPiece ? ` (${targetPiece})` : ''} is not BLOCKED_NEEDS_RESEARCH (current: ${currentState?.status || 'MISSING'}).`]
    }, 1, asJson);
  }
  const guideInfo = resolveGuideRefFile(workspace, assetDir, guideRefRaw);
  if (!guideInfo.exists || !guideInfo.guideSha256) {
    outputAndExit({
      ok: false,
      command: 'unlock-research',
      gate: targetGate,
      piece: targetPiece || null,
      status: 'BLOCKED',
      errors: [`GUIDE_REF_NOT_FOUND: guide file could not be resolved from '${guideRefRaw}'.`]
    }, 1, asJson);
  }
  const prevLocked = currentState.lockedGuideSha256 || gateState?.lockedGuideSha256 || null;
  if (prevLocked && guideInfo.guideSha256 === prevLocked) {
    outputAndExit({
      ok: false,
      command: 'unlock-research',
      gate: targetGate,
      piece: targetPiece || null,
      status: 'BLOCKED_NEEDS_RESEARCH',
      lockedGuideSha256: prevLocked,
      errors: [`GUIDE_UNCHANGED: guide SHA-256 '${guideInfo.guideSha256}' matches lockedGuideSha256; update the guide with research findings before unlocking.`]
    }, 1, asJson);
  }
  const stamp = new Date().toISOString();
  const preservedAttempts = Number(currentState.attempts) || 0;
  const preservedFails = currentState.consecutiveFails !== undefined ? Number(currentState.consecutiveFails) : preservedAttempts;
  const unlockedPatch = {
    status: 'RESEARCH_UNLOCKED',
    researchRequired: false,
    attempts: preservedAttempts,
    consecutiveFails: preservedFails,
    unlockedGuideRef: guideInfo.guideRef,
    unlockedGuideSha256: guideInfo.guideSha256,
    guideRef: guideInfo.guideRef,
    guideSha256: guideInfo.guideSha256,
    ts: stamp
  };
  if (targetPiece && existing.pieces?.[targetPiece]?.[targetGate]) {
    existing.pieces[targetPiece][targetGate] = { ...existing.pieces[targetPiece][targetGate], ...unlockedPatch };
  }
  if (existing.gates?.[targetGate] && (!targetPiece || !existing.gates[targetGate].piece || existing.gates[targetGate].piece === targetPiece)) {
    existing.gates[targetGate] = { ...existing.gates[targetGate], ...unlockedPatch };
  }
  existing.researchHistory = Array.isArray(existing.researchHistory) ? existing.researchHistory : [];
  existing.researchHistory.push({
    gate: targetGate,
    piece: targetPiece || null,
    prevLockedGuideSha256: prevLocked,
    unlockedGuideRef: guideInfo.guideRef,
    unlockedGuideSha256: guideInfo.guideSha256,
    hypothesis,
    ts: stamp
  });
  const anyBlocked = Object.values(existing.gates || {}).some(g => g?.status === 'BLOCKED_NEEDS_RESEARCH') ||
    Object.values(existing.pieces || {}).some(p => p?.G1?.status === 'BLOCKED_NEEDS_RESEARCH' || p?.G2?.status === 'BLOCKED_NEEDS_RESEARCH');
  const anyIterating = Object.values(existing.gates || {}).some(g => g?.status === 'ITERATING') ||
    Object.values(existing.pieces || {}).some(p => p?.G1?.status === 'ITERATING' || p?.G2?.status === 'ITERATING');
  existing.status = anyBlocked ? 'BLOCKED_NEEDS_RESEARCH' : (anyIterating ? 'ITERATING' : 'RESEARCH_UNLOCKED');
  existing.updatedAt = stamp;
  writeReceipt(receiptPath, existing);
  outputAndExit({
    ok: true,
    command: 'unlock-research',
    gate: targetGate,
    piece: targetPiece || null,
    status: 'RESEARCH_UNLOCKED',
    attempts: preservedAttempts,
    prevLockedGuideSha256: prevLocked,
    unlockedGuideRef: guideInfo.guideRef,
    unlockedGuideSha256: guideInfo.guideSha256,
    hypothesis,
    researchHistory: existing.researchHistory,
    receiptPath
  }, 0, asJson);
}

if (command === 'reset-andon') {
  const reason = String(values.reason || '').trim();
  if (!reason) {
    outputAndExit({ ok: false, command: 'reset-andon', status: 'ERROR', errors: ['reset-andon requires non-empty --reason "<text>".'] }, 2, asJson);
  }
  const existing = readStepGateReceipt(workspace, assetDir);
  if (!existing) {
    outputAndExit({ ok: false, command: 'reset-andon', status: 'BLOCKED', errors: ['No step-gate receipt found for this asset directory.'] }, 1, asJson);
  }
  const targetGate = values.gate
    ? String(values.gate).toUpperCase()
    : (['G3', 'G2', 'G1'].find(g => existing.gates?.[g]?.status === 'ITERATING' || existing.gates?.[g]?.status === 'BLOCKED_NEEDS_RESEARCH' || Number(existing.gates?.[g]?.attempts) > 0) || 'G1');
  if (!['G1', 'G2', 'G3'].includes(targetGate)) {
    outputAndExit({ ok: false, command: 'reset-andon', status: 'ERROR', errors: [`Invalid --gate '${values.gate}'. Expected G1, G2, or G3.`] }, 2, asJson);
  }
  const targetPiece = String(values.piece || existing.gates?.[targetGate]?.piece || existing.activePiece || '').trim();
  const prevAttempts = Number(
    (targetPiece && existing.pieces?.[targetPiece]?.[targetGate]?.attempts) ??
    existing.gates?.[targetGate]?.attempts ??
    0
  );
  const stamp = new Date().toISOString();
  existing.andonHistory = Array.isArray(existing.andonHistory) ? existing.andonHistory : [];
  existing.andonHistory.push({ gate: targetGate, piece: targetPiece || null, prevAttempts, reason, ts: stamp });
  if (existing.gates?.[targetGate]) {
    existing.gates[targetGate].attempts = 0;
    existing.gates[targetGate].consecutiveFails = 0;
    existing.gates[targetGate].andonRecommended = false;
  }
  if (targetPiece && existing.pieces?.[targetPiece]?.[targetGate]) {
    existing.pieces[targetPiece][targetGate].attempts = 0;
    existing.pieces[targetPiece][targetGate].consecutiveFails = 0;
    existing.pieces[targetPiece][targetGate].andonRecommended = false;
  }
  existing.updatedAt = stamp;
  writeReceipt(receiptPath, existing);
  outputAndExit({
    ok: true,
    command: 'reset-andon',
    gate: targetGate,
    piece: targetPiece || null,
    status: 'RESET',
    prevAttempts,
    reason,
    andonHistory: existing.andonHistory,
    receiptPath
  }, 0, asJson);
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
  const existingReceipt = readStepGateReceipt(workspace, assetDir);
  const g4Blockers = [];
  if (!existingReceipt) {
    g4Blockers.push('No step-gate receipt found; at least one of G1..G3 must PASS before G4 prune-qc.');
  } else {
    if (existingReceipt.status === 'ITERATING' || existingReceipt.status === 'BLOCKED_NEEDS_RESEARCH' || existingReceipt.status === 'RESEARCH_UNLOCKED') {
      g4Blockers.push(`Receipt status is ${existingReceipt.status}; resolve active gate failures before G4 prune-qc.`);
    }
    if (existingReceipt.gates?.G0?.status === 'BLOCKED_NEEDS_SPLITTING' || existingReceipt.status === 'BLOCKED_NEEDS_SPLITTING') {
      g4Blockers.push('G0 status is BLOCKED_NEEDS_SPLITTING; cannot run G4 prune-qc.');
    }
    for (const [gKey, gVal] of Object.entries(existingReceipt.gates || {})) {
      if (gVal?.status === 'ITERATING' || gVal?.status === 'BLOCKED_NEEDS_SPLITTING' || gVal?.status === 'BLOCKED_NEEDS_RESEARCH' || gVal?.status === 'RESEARCH_UNLOCKED') {
        g4Blockers.push(`Gate ${gKey} status is ${gVal.status}; cannot run G4 prune-qc.`);
      }
    }
    for (const [pName, pGates] of Object.entries(existingReceipt.pieces || {})) {
      for (const [gKey, gVal] of Object.entries(pGates || {})) {
        if (gVal?.status === 'ITERATING' || gVal?.status === 'BLOCKED_NEEDS_SPLITTING' || gVal?.status === 'BLOCKED_NEEDS_RESEARCH' || gVal?.status === 'RESEARCH_UNLOCKED') {
          g4Blockers.push(`Piece '${pName}' gate ${gKey} status is ${gVal.status}; cannot run G4 prune-qc.`);
        }
      }
    }
    const hasPassedWorkGate = ['G1', 'G2', 'G3'].some(k => existingReceipt.gates?.[k]?.status === 'PASS') ||
      Object.values(existingReceipt.pieces || {}).some(p => ['G1', 'G2', 'G3'].some(k => p?.[k]?.status === 'PASS'));
    if (!hasPassedWorkGate) {
      g4Blockers.push('Zero G1..G3 gates have passed; cannot run G4 prune-qc.');
    }
  }
  if (g4Blockers.length > 0) {
    outputAndExit({
      ok: false,
      command: 'prune-qc',
      gate: 'G4',
      status: 'BLOCKED',
      assetDir,
      receiptPath,
      errors: g4Blockers
    }, 1, asJson);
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
  receipt.status = 'PASS';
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

function checkG0Prerequisites(rec, wf, currentGate) {
  const g0 = rec.gates?.G0;
  if (g0?.status !== 'PASS') {
    return `${currentGate} requires gates.G0.status === 'PASS' (current: ${g0?.status || 'MISSING'}).`;
  }
  if (wf !== 'intake-split') {
    if (g0.mode === 'splitting' || !(Number(g0.rgbaPartsFound) > 0)) {
      return `${currentGate} for workflow '${wf}' requires non-splitting G0 PASS with rgbaPartsFound > 0 (mode=${g0.mode || 'normal'}, rgbaPartsFound=${Number(g0.rgbaPartsFound) || 0}).`;
    }
    if (wf === 'hair-npr') {
      const lockedHairMethod = String(g0.hairMethod || '').trim();
      if (!HAIR_METHODS.has(lockedHairMethod)) {
        return `${currentGate} for workflow 'hair-npr' requires a locked hairMethod ('thick_mesh' or 'hair_cards') recorded from G0.`;
      }
    }
  }
  return null;
}

function invalidatePieceDownstream(rec, pieceName, stamp) {
  if (rec.pieces[pieceName]?.G2) {
    rec.pieces[pieceName].G2 = { status: 'STALE_G1_RERUN', invalidatedAt: stamp };
  }
  if (rec.gates.G2 && (!rec.gates.G2.piece || rec.gates.G2.piece === pieceName)) {
    rec.gates.G2 = { status: 'STALE_G1_RERUN', piece: pieceName, invalidatedAt: stamp };
  }
  if (rec.gates.G3) {
    rec.gates.G3 = { status: 'STALE_G1_RERUN', piece: pieceName, invalidatedAt: stamp };
  }
}

function hasAnyPieceIterating(rec) {
  const unresolved = new Set(['ITERATING', 'BLOCKED_NEEDS_RESEARCH', 'RESEARCH_UNLOCKED']);
  return Object.values(rec.pieces || {}).some(
    p => unresolved.has(p?.G1?.status) || unresolved.has(p?.G2?.status)
  );
}

function resolveAggregateStatusAfterPass(rec) {
  const hasStatus = target =>
    Object.values(rec.pieces || {}).some(p => p?.G1?.status === target || p?.G2?.status === target) ||
    Object.values(rec.gates || {}).some(g => g?.status === target);
  if (hasStatus('BLOCKED_NEEDS_RESEARCH')) return 'BLOCKED_NEEDS_RESEARCH';
  if (hasStatus('ITERATING')) return 'ITERATING';
  if (hasStatus('RESEARCH_UNLOCKED')) return 'RESEARCH_UNLOCKED';
  return 'PASS';
}

function checkPieceReadyForG3(rec, pieceName, label) {
  if (!pieceName) return `${label} is missing piece name.`;
  const pState = rec.pieces?.[pieceName];
  if (pState?.G1?.status !== 'PASS') {
    return `${label} '${pieceName}' requires G1 === PASS (current: ${pState?.G1?.status || 'MISSING'}).`;
  }
  if (pState?.G2?.status !== 'PASS') {
    return `${label} '${pieceName}' requires G2 === PASS (current: ${pState?.G2?.status || 'MISSING'}).`;
  }
  const g1Ts = Date.parse(pState.G1.ts || '');
  const g2Ts = Date.parse(pState.G2.ts || '');
  if (!Number.isFinite(g1Ts) || !Number.isFinite(g2Ts) || g2Ts < g1Ts) {
    return `${label} '${pieceName}' has stale G2 timestamp (${pState.G2.ts || 'missing'}) older than G1 (${pState.G1.ts || 'missing'}).`;
  }
  return null;
}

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
    receipt.workflow = workflow;
    receipt.assetDir = assetDir;
    delete receipt.hairMethod;
    receipt.activePiece = piece;
    receipt.updatedAt = ts;
    receipt.gates.G0 = { status: 'PASS', mode: 'splitting', activePiece: piece, rgbaPartsFound: validRgba.length, ts };
    receipt.status = resolveAggregateStatusAfterPass(receipt);
    writeReceipt(receiptPath, receipt);
    outputAndExit({ ok: true, command: 'check', gate: 'G0', status: 'PASS', mode: 'splitting', activePiece: piece, rgbaPartsFound: validRgba.length, sampleInfo, receiptPath }, 0, asJson);
  }

  receipt.workflow = workflow;
  receipt.assetDir = assetDir;
  if (hairMethod) receipt.hairMethod = hairMethod;
  else delete receipt.hairMethod;
  receipt.activePiece = piece;
  receipt.updatedAt = ts;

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
      errors: [`No valid RGBA sub-material parts found under ${assetDir}. STOP and propose local segmentation/diffusion pipeline or image-generator splitting before G1.`]
    }, 1, asJson);
  }

  receipt.gates.G0 = { status: 'PASS', activePiece: piece, rgbaPartsFound: validRgba.length, ...(hairMethod ? { hairMethod } : {}), ts };
  receipt.status = resolveAggregateStatusAfterPass(receipt);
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
  const g0Err = checkG0Prerequisites(receipt, workflow, 'G1');
  if (g0Err) {
    outputAndExit({ ok: false, command: 'check', gate: 'G1', status: 'BLOCKED', errors: [g0Err] }, 1, asJson);
  }
  if (workflow === 'hair-npr' && values['hair-method'] && String(values['hair-method']).trim() !== receipt.gates?.G0?.hairMethod) {
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G1',
      status: 'BLOCKED',
      errors: [`G1 --hair-method '${values['hair-method']}' conflicts with locked G0 hairMethod '${receipt.gates?.G0?.hairMethod}'.`]
    }, 1, asJson);
  }
  const piece = String(values.piece || receipt.activePiece || '').trim();
  if (!piece || !PIECE_RE.test(piece)) {
    outputAndExit({ ok: false, command: 'check', gate: 'G1', status: 'BLOCKED', errors: ['G1 requires valid --piece or activePiece from G0.'] }, 1, asJson);
  }
  if (receipt.pieces?.[piece]?.G1?.status === 'BLOCKED_NEEDS_RESEARCH') {
    const blockedState = receipt.pieces[piece].G1;
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G1',
      status: 'BLOCKED_NEEDS_RESEARCH',
      piece,
      attempts: Number(blockedState.attempts) || 2,
      lockedGuideSha256: blockedState.lockedGuideSha256 || null,
      receiptPath,
      errors: [
        `G1 for piece '${piece}' is BLOCKED_NEEDS_RESEARCH. Update the guide and run step-gate.mjs unlock-research --asset-dir "${assetDir}" --piece ${piece} --gate G1 --guide-ref <updated_guide> --hypothesis "<text>".`
      ]
    }, 1, asJson);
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
      const effectiveHairMethod = workflow === 'hair-npr' ? String(receipt.gates?.G0?.hairMethod || '') : '';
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

  if (values.graph) {
    const graphPath = resolveMaybeRelative(assetDir, values.graph);
    const graphRead = readJsonReport(assetDir, values.graph, 'graph');
    if (graphRead.error) {
      errors.push(graphRead.error);
    } else {
      const graphDoc = graphRead.data;
      const graphDir = path.dirname(graphPath);
      const parts = Array.isArray(graphDoc?.parts) ? graphDoc.parts : [];
      const matchingPart = parts.find(p => p?.part_id === piece) ||
        parts.find(p => p?.source && path.resolve(graphDir, p.source) === targetPath);
      if (!matchingPart) {
        errors.push(`G1 --graph: part '${piece}' not found in ${values.graph}.`);
      } else if (mode === '3d') {
        try {
          checkPartSectionAndEdge(matchingPart, targetBytes);
        } catch (err) {
          errors.push(`G1 --graph (${matchingPart.part_id}): ${err.message}`);
        }
      }
      const allSourcesExist = parts.length >= 2 && parts.every(p => p?.source && fs.existsSync(path.resolve(graphDir, p.source)));
      if (allSourcesExist && matchingPart?.source && path.resolve(graphDir, matchingPart.source) === targetPath) {
        try {
          checkAssembly(graphPath, undefined, { inputsOnly: true });
        } catch (err) {
          errors.push(`G1 --graph inputs check failed: ${err.message}`);
        }
      }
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

  const subAuto = autoDetectSubmission(assetDir, piece, 'G1', values.submission);
  if (subAuto.error) errors.push(subAuto.error);
  const g1OpenSheet = (workflow === 'hair-npr' && String(receipt.gates?.G0?.hairMethod || '') === 'hair_cards') || Boolean(values['allow-open-boundary']);
  const dualQa = validateDualTrackQaGate({
    workspace,
    assetDir,
    gate: 'G1',
    effectiveTargetSha256: targetSha256,
    qcResult,
    submissionPath: subAuto.path,
    allowOpenBoundary: g1OpenSheet,
    expectedMode: mode
  });
  errors.push(...dualQa.errors);
  if (dualQa.qaConversationId && !dualQa.sessionViolation) {
    recordQaSessionProvenance(workspace, dualQa.qaConversationId, targetSha256, 'G1', assetDir, ts);
  }

  const prevG1 = receipt.pieces[piece]?.G1;
  const prevG1Sha = prevG1?.targetSha256 || null;
  const planAuditG1 = receipt.planAudits?.[`${piece}:G1`];
  const subDocG1 = subAuto.path ? readJsonSafe(subAuto.path) : null;
  const guideG1 = resolveGuideRefFile(workspace, assetDir, values['guide-ref'] || subDocG1?.guide_ref || '');
  const curGuideRefG1 = guideG1.guideRef || prevG1?.unlockedGuideRef || prevG1?.guideRef || planAuditG1?.guideRef || '';
  const curGuideShaG1 = guideG1.guideSha256 || prevG1?.unlockedGuideSha256 || prevG1?.guideSha256 || planAuditG1?.guideSha256 || null;
  const guideStampG1 = {
    ...(curGuideRefG1 ? { guideRef: curGuideRefG1 } : {}),
    ...(curGuideShaG1 ? { guideSha256: curGuideShaG1 } : {})
  };
  receipt.pieces[piece] = receipt.pieces[piece] || {};
  const attempts = (Number(prevG1?.attempts) || 0) + 1;
  const prevFailsG1 = prevG1?.consecutiveFails !== undefined
    ? Number(prevG1.consecutiveFails)
    : (prevG1?.status === 'PASS' ? 0 : (Number(prevG1?.attempts) || 0));
  const consecutiveFails = prevFailsG1 + 1;
  const shouldBlockResearch = attempts === 2 && consecutiveFails === 2;
  const failStatus = shouldBlockResearch ? 'BLOCKED_NEEDS_RESEARCH' : 'ITERATING';
  const andonRecommended = attempts >= 3;
  receipt.workflow = workflow;
  receipt.assetDir = assetDir;
  receipt.activePiece = piece;
  receipt.updatedAt = ts;

  if (errors.length > 0) {
    invalidatePieceDownstream(receipt, piece, ts);
    const lockedGuideSha256 = shouldBlockResearch
      ? (curGuideShaG1 || prevG1?.lockedGuideSha256 || null)
      : (prevG1?.lockedGuideSha256 || null);
    const researchMeta = shouldBlockResearch ? { researchRequired: true, lockedGuideSha256 } : {};
    receipt.pieces[piece].G1 = { status: failStatus, targetSha256, mode, attempts, consecutiveFails, andonRecommended, verdict: qcResult?.verdict || null, ...guideStampG1, ...researchMeta, ts };
    receipt.gates.G1 = { status: failStatus, piece, attempts, consecutiveFails, andonRecommended, ...guideStampG1, ...researchMeta, ts };
    receipt.status = failStatus;
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G1',
      status: failStatus,
      piece,
      attempts,
      andonRecommended,
      ...(shouldBlockResearch ? { researchRequired: true, lockedGuideSha256 } : {}),
      targetSha256,
      targetMetrics,
      qc: qcResult,
      qaVerdict: dualQa.qaVerdict,
      receiptPath,
      errors
    }, 1, asJson);
  }

  if (prevG1Sha && prevG1Sha !== targetSha256) {
    invalidatePieceDownstream(receipt, piece, ts);
  }
  const qaStamp = {
    verifiedMatchPct: dualQa.qaVerdict?.verified_match_pct ?? null,
    verifiedTrackAPct: dualQa.qaVerdict?.verified_track_a_pct ?? null,
    verifiedTrackBPct: dualQa.qaVerdict?.verified_track_b_pct ?? null,
    qaConversationId: dualQa.qaConversationId
  };
  receipt.pieces[piece].G1 = { status: 'PASS', targetSha256, mode, attempts, consecutiveFails: 0, andonRecommended: false, ...guideStampG1, ...qaStamp, ts };
  receipt.gates.G1 = { status: 'PASS', piece, targetSha256, attempts, consecutiveFails: 0, ...guideStampG1, ...qaStamp, ts };
  receipt.status = resolveAggregateStatusAfterPass(receipt);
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
    qaVerdict: dualQa.qaVerdict,
    ...qaStamp,
    receiptPath
  }, 0, asJson);
}

if (gate === 'G2') {
  const g0Err = checkG0Prerequisites(receipt, workflow, 'G2');
  if (g0Err) {
    outputAndExit({ ok: false, command: 'check', gate: 'G2', status: 'BLOCKED', errors: [g0Err] }, 1, asJson);
  }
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
  if (receipt.pieces?.[piece]?.G2?.status === 'BLOCKED_NEEDS_RESEARCH') {
    const blockedState = receipt.pieces[piece].G2;
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G2',
      status: 'BLOCKED_NEEDS_RESEARCH',
      piece,
      attempts: Number(blockedState.attempts) || 2,
      lockedGuideSha256: blockedState.lockedGuideSha256 || null,
      receiptPath,
      errors: [
        `G2 for piece '${piece}' is BLOCKED_NEEDS_RESEARCH. Update the guide and run step-gate.mjs unlock-research --asset-dir "${assetDir}" --piece ${piece} --gate G2 --guide-ref <updated_guide> --hypothesis "<text>".`
      ]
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
  if (!['2d', '3d'].includes(mode)) {
    outputAndExit({ ok: false, command: 'check', gate: 'G2', status: 'BLOCKED', errors: [`Invalid --mode '${mode}'. Expected 2d or 3d.`] }, 1, asJson);
  }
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

  const subAuto = autoDetectSubmission(assetDir, piece, 'G2', values.submission);
  if (subAuto.error) errors.push(subAuto.error);
  const g2OpenSheet = (workflow === 'hair-npr' && String(receipt.gates?.G0?.hairMethod || '') === 'hair_cards') || Boolean(values['allow-open-boundary']);
  const dualQa = validateDualTrackQaGate({
    workspace,
    assetDir,
    gate: 'G2',
    effectiveTargetSha256: targetSha256,
    qcResult,
    submissionPath: subAuto.path,
    allowOpenBoundary: g2OpenSheet,
    expectedMode: mode
  });
  errors.push(...dualQa.errors);
  if (dualQa.qaConversationId && !dualQa.sessionViolation) {
    recordQaSessionProvenance(workspace, dualQa.qaConversationId, targetSha256, 'G2', assetDir, ts);
  }

  const prevG2 = receipt.pieces[piece]?.G2;
  const planAuditG2 = receipt.planAudits?.[`${piece}:G2`];
  const subDocG2 = subAuto.path ? readJsonSafe(subAuto.path) : null;
  const guideG2 = resolveGuideRefFile(workspace, assetDir, values['guide-ref'] || subDocG2?.guide_ref || '');
  const curGuideRefG2 = guideG2.guideRef || prevG2?.unlockedGuideRef || prevG2?.guideRef || planAuditG2?.guideRef || '';
  const curGuideShaG2 = guideG2.guideSha256 || prevG2?.unlockedGuideSha256 || prevG2?.guideSha256 || planAuditG2?.guideSha256 || null;
  const guideStampG2 = {
    ...(curGuideRefG2 ? { guideRef: curGuideRefG2 } : {}),
    ...(curGuideShaG2 ? { guideSha256: curGuideShaG2 } : {})
  };
  const attempts = (Number(prevG2?.attempts) || 0) + 1;
  const prevFailsG2 = prevG2?.consecutiveFails !== undefined
    ? Number(prevG2.consecutiveFails)
    : (prevG2?.status === 'PASS' ? 0 : (Number(prevG2?.attempts) || 0));
  const consecutiveFails = prevFailsG2 + 1;
  const shouldBlockResearch = attempts === 2 && consecutiveFails === 2;
  const failStatus = shouldBlockResearch ? 'BLOCKED_NEEDS_RESEARCH' : 'ITERATING';
  const andonRecommended = attempts >= 3;
  receipt.workflow = workflow;
  receipt.assetDir = assetDir;
  receipt.activePiece = piece;
  receipt.updatedAt = ts;

  if (errors.length > 0) {
    const lockedGuideSha256 = shouldBlockResearch
      ? (curGuideShaG2 || prevG2?.lockedGuideSha256 || null)
      : (prevG2?.lockedGuideSha256 || null);
    const researchMeta = shouldBlockResearch ? { researchRequired: true, lockedGuideSha256 } : {};
    receipt.pieces[piece].G2 = { status: failStatus, targetSha256, attempts, consecutiveFails, andonRecommended, verdict: qcResult?.verdict || null, ...guideStampG2, ...researchMeta, ts };
    receipt.gates.G2 = { status: failStatus, piece, attempts, consecutiveFails, andonRecommended, ...guideStampG2, ...researchMeta, ts };
    receipt.status = failStatus;
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G2',
      status: failStatus,
      piece,
      attempts,
      andonRecommended,
      ...(shouldBlockResearch ? { researchRequired: true, lockedGuideSha256 } : {}),
      targetSha256,
      surfaceMetrics,
      qc: qcResult,
      qaVerdict: dualQa.qaVerdict,
      receiptPath,
      errors
    }, 1, asJson);
  }

  const qaStamp = {
    verifiedMatchPct: dualQa.qaVerdict?.verified_match_pct ?? null,
    verifiedTrackAPct: dualQa.qaVerdict?.verified_track_a_pct ?? null,
    verifiedTrackBPct: dualQa.qaVerdict?.verified_track_b_pct ?? null,
    qaConversationId: dualQa.qaConversationId
  };
  receipt.pieces[piece].G2 = { status: 'PASS', targetSha256, attempts, consecutiveFails: 0, andonRecommended: false, ...guideStampG2, ...qaStamp, ts };
  receipt.gates.G2 = { status: 'PASS', piece, targetSha256, attempts, consecutiveFails: 0, ...guideStampG2, ...qaStamp, ts };
  receipt.status = resolveAggregateStatusAfterPass(receipt);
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
    qaVerdict: dualQa.qaVerdict,
    ...qaStamp,
    receiptPath
  }, 0, asJson);
}

if (gate === 'G3') {
  const g0Err = checkG0Prerequisites(receipt, workflow, 'G3');
  if (g0Err) {
    outputAndExit({ ok: false, command: 'check', gate: 'G3', status: 'BLOCKED', errors: [g0Err] }, 1, asJson);
  }
  if (receipt.gates?.G1?.status !== 'PASS') {
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G3',
      status: 'BLOCKED',
      errors: [`G3 requires gates.G1.status === 'PASS' (current: ${receipt.gates?.G1?.status || 'MISSING'}).`]
    }, 1, asJson);
  }
  if (receipt.gates?.G2?.status !== 'PASS') {
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G3',
      status: 'BLOCKED',
      errors: [`G3 requires gates.G2.status === 'PASS' (current: ${receipt.gates?.G2?.status || 'MISSING'}).`]
    }, 1, asJson);
  }
  if (receipt.gates?.G3?.status === 'BLOCKED_NEEDS_RESEARCH') {
    const blockedState = receipt.gates.G3;
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G3',
      status: 'BLOCKED_NEEDS_RESEARCH',
      attempts: Number(blockedState.attempts) || 2,
      lockedGuideSha256: blockedState.lockedGuideSha256 || null,
      receiptPath,
      errors: [
        `G3 is BLOCKED_NEEDS_RESEARCH. Update the guide and run step-gate.mjs unlock-research --asset-dir "${assetDir}" --gate G3 --guide-ref <updated_guide> --hypothesis "<text>".`
      ]
    }, 1, asJson);
  }
  const errors = [];
  let assemblyResult = null;
  const activePiece = String(values.piece || receipt.activePiece || '').trim();

  if (!values.graph && !values['single-piece-delivery']) {
    errors.push('G3 requires either --graph <assembly_graph.json> or --single-piece-delivery.');
  } else if (values.graph) {
    const graphPath = resolveMaybeRelative(assetDir, values.graph);
    const runtimePath = values.runtime ? resolveMaybeRelative(assetDir, values.runtime) : undefined;
    try {
      assemblyResult = checkAssembly(graphPath, runtimePath);
      const graphDoc = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
      if (values['single-piece-delivery']) {
        const pieceErr = checkPieceReadyForG3(receipt, activePiece, 'Active piece');
        if (pieceErr) errors.push(pieceErr);
      } else {
        for (const part of graphDoc.parts || []) {
          const partErr = checkPieceReadyForG3(receipt, part.part_id, 'Assembly part');
          if (partErr) errors.push(partErr);
        }
        if (activePiece && !(graphDoc.parts || []).some(p => p.part_id === activePiece)) {
          const activeErr = checkPieceReadyForG3(receipt, activePiece, 'Active piece');
          if (activeErr) errors.push(activeErr);
        }
      }
    } catch (err) {
      errors.push(`Assembly check failed: ${err.message}`);
    }
  } else if (values['single-piece-delivery']) {
    const singleErr = checkPieceReadyForG3(receipt, activePiece, 'Single-piece delivery piece');
    if (singleErr) errors.push(singleErr);
  }

  if (!values['reopen-report']) {
    errors.push('G3 requires --reopen-report <json>.');
  } else {
    const reopen = readJsonReport(assetDir, values['reopen-report'], 'reopen-report');
    if (reopen.error) {
      errors.push(reopen.error);
    } else if (!isValidReopenReport(reopen.data)) {
      errors.push('reopen-report failed: require {ok:true, tris>0, materials_ok!==false} or {tris>0, non_manifold_edges===0, material_count>0}.');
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

  const subAuto = autoDetectSubmission(assetDir, activePiece, 'G3', values.submission);
  if (subAuto.error) errors.push(subAuto.error);
  const subDoc = subAuto.path ? readJsonSafe(subAuto.path) : null;
  const g3TargetRaw = values.runtime || values.target || subDoc?.target_path || '';
  const g3TargetPath = g3TargetRaw ? resolveMaybeRelative(assetDir, g3TargetRaw) : '';
  const g3TargetSha256 = (g3TargetPath && fs.existsSync(g3TargetPath) && fs.statSync(g3TargetPath).isFile())
    ? sha256Bytes(fs.readFileSync(g3TargetPath))
    : '';
  const expectedMode = receipt.pieces?.[activePiece]?.G1?.mode || (workflow === 'intake-split' ? '2d' : '3d');
  const g3OpenSheet = (workflow === 'hair-npr' && String(receipt.gates?.G0?.hairMethod || '') === 'hair_cards') || Boolean(values['allow-open-boundary']);
  const dualQa = validateDualTrackQaGate({
    workspace,
    assetDir,
    gate: 'G3',
    effectiveTargetSha256: g3TargetSha256,
    qcResult,
    submissionPath: subAuto.path,
    allowOpenBoundary: g3OpenSheet,
    expectedMode
  });
  errors.push(...dualQa.errors);
  if (dualQa.qaConversationId && g3TargetSha256 && !dualQa.sessionViolation) {
    recordQaSessionProvenance(workspace, dualQa.qaConversationId, g3TargetSha256, 'G3', assetDir, ts);
  }

  const prevG3 = receipt.gates?.G3;
  const planAuditG3 = receipt.planAudits?.[`${activePiece}:G3`];
  const guideG3 = resolveGuideRefFile(workspace, assetDir, values['guide-ref'] || subDoc?.guide_ref || '');
  const curGuideRefG3 = guideG3.guideRef || prevG3?.unlockedGuideRef || prevG3?.guideRef || planAuditG3?.guideRef || '';
  const curGuideShaG3 = guideG3.guideSha256 || prevG3?.unlockedGuideSha256 || prevG3?.guideSha256 || planAuditG3?.guideSha256 || null;
  const guideStampG3 = {
    ...(curGuideRefG3 ? { guideRef: curGuideRefG3 } : {}),
    ...(curGuideShaG3 ? { guideSha256: curGuideShaG3 } : {})
  };
  const attempts = (Number(prevG3?.attempts) || 0) + 1;
  const prevFailsG3 = prevG3?.consecutiveFails !== undefined
    ? Number(prevG3.consecutiveFails)
    : (prevG3?.status === 'PASS' ? 0 : (Number(prevG3?.attempts) || 0));
  const consecutiveFails = prevFailsG3 + 1;
  const shouldBlockResearch = attempts === 2 && consecutiveFails === 2;
  const failStatus = shouldBlockResearch ? 'BLOCKED_NEEDS_RESEARCH' : 'ITERATING';
  const andonRecommended = attempts >= 3;
  receipt.workflow = workflow;
  receipt.assetDir = assetDir;
  receipt.updatedAt = ts;

  if (errors.length > 0) {
    const lockedGuideSha256 = shouldBlockResearch
      ? (curGuideShaG3 || prevG3?.lockedGuideSha256 || null)
      : (prevG3?.lockedGuideSha256 || null);
    const researchMeta = shouldBlockResearch ? { researchRequired: true, lockedGuideSha256 } : {};
    receipt.gates.G3 = { status: failStatus, attempts, consecutiveFails, andonRecommended, verdict: qcResult?.verdict || null, ...guideStampG3, ...researchMeta, ts };
    receipt.status = failStatus;
    writeReceipt(receiptPath, receipt);
    outputAndExit({
      ok: false,
      command: 'check',
      gate: 'G3',
      status: failStatus,
      attempts,
      andonRecommended,
      ...(shouldBlockResearch ? { researchRequired: true, lockedGuideSha256 } : {}),
      assemblyResult,
      qc: qcResult,
      qaVerdict: dualQa.qaVerdict,
      receiptPath,
      errors
    }, 1, asJson);
  }

  const qaStamp = {
    verifiedMatchPct: dualQa.qaVerdict?.verified_match_pct ?? null,
    verifiedTrackAPct: dualQa.qaVerdict?.verified_track_a_pct ?? null,
    verifiedTrackBPct: dualQa.qaVerdict?.verified_track_b_pct ?? null,
    qaConversationId: dualQa.qaConversationId,
    ...(g3TargetSha256 ? { targetSha256: g3TargetSha256 } : {})
  };
  receipt.gates.G3 = { status: 'PASS', attempts, consecutiveFails: 0, andonRecommended: false, ...guideStampG3, ...qaStamp, ts };
  receipt.status = resolveAggregateStatusAfterPass(receipt);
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
    qaVerdict: dualQa.qaVerdict,
    ...qaStamp,
    receiptPath
  }, 0, asJson);
}
