#!/usr/bin/env node
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { crc32, inflateSync } from 'node:zlib';
import { resolveWorkspace } from './lib/studio-gates.mjs';

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function nonempty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const PHASES = ['master', 'optimize'];
const SUPPORT_SURFACES = ['ground', 'table_top', 'wall_mount', 'hand_socket', 'floating_socket', 'none'];
const SUPPORT_PIVOTS = ['bottom_center', 'grip_origin', 'socket_origin', 'custom'];
const BUDGET_MODES = ['off', 'report', 'enforce'];
const CONSTRUCTION_TIERS = ['C0', 'C1', 'C2'];
const METRIC_KEYS = ['tris', 'materials', 'bones', 'morphs', 'draw_calls'];

export function failureStatus(error) {
  return ['ENOENT','NOT_ASSESSED'].includes(error.code) ? 'NOT_ASSESSED' : 'BLOCKED';
}

// Runtime may use compressed meshes or external buffers. Only part proofs need raw position data.
export function readGlb(bytes) {
  requireValue(bytes.length >= 24 && bytes.toString('ascii', 0, 4) === 'glTF' &&
    bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) === bytes.length, 'Invalid GLB v2 header or length');
  let doc;
  let bin;
  for (let offset = 12; offset < bytes.length;) {
    requireValue(offset + 8 <= bytes.length, 'Truncated GLB chunk');
    const size = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + size;
    requireValue(size % 4 === 0 && end <= bytes.length, 'Invalid GLB chunk length');
    if (offset === 12) {
      requireValue(type === 0x4e4f534a, 'GLB missing initial JSON chunk');
      doc = JSON.parse(bytes.toString('utf8', offset + 8, end));
    } else if (type === 0x004e4942) {
      requireValue(!bin, 'Duplicate GLB BIN chunk');
      bin = bytes.subarray(offset + 8, end);
    }
    offset = end;
  }
  requireValue(doc?.asset?.version === '2.0', 'Invalid glTF version');
  requireValue(doc.nodes?.length || doc.meshes?.length || doc.animations?.length, 'Empty GLB scene');
  const first = doc.buffers?.[0];
  if (first && !first.uri) requireValue(bin && first.byteLength > 0 && first.byteLength <= bin.length,
    'GLB missing or truncated binary payload');
  return {doc, bin};
}

function accessor({doc, bin}, id, positions) {
  const spec = doc.accessors?.[id];
  const view = doc.bufferViews?.[spec?.bufferView];
  requireValue(bin && view?.buffer === 0 && !doc.buffers[0].uri && !spec.sparse && !spec.normalized,
    'Part proof requires embedded, uncompressed accessors');
  const width = positions ? 12 : ({5121:1, 5123:2, 5125:4})[spec.componentType];
  requireValue(positions ? spec.type === 'VEC3' && spec.componentType === 5126 : spec.type === 'SCALAR' && width,
    'Expected float POSITION or unsigned indices');
  const stride = view.byteStride ?? width;
  const base = view.byteOffset ?? 0;
  const offset = spec.byteOffset ?? 0;
  const end = offset + (spec.count - 1) * stride + width;
  requireValue([stride, base, offset, spec.count, view.byteLength].every(Number.isSafeInteger) &&
    base >= 0 && offset >= 0 && spec.count > 0 && stride >= width &&
    end <= view.byteLength && base + view.byteLength <= doc.buffers[0].byteLength, 'Accessor outside GLB buffer');
  return Array.from({length:spec.count}, (_, i) => {
    const start = base + offset + i * stride;
    if (!positions) return bin.readUIntLE(start, width);
    const point = [0,4,8].map(delta => bin.readFloatLE(start + delta) * 1000);
    requireValue(point.every(Number.isFinite), 'Non-finite POSITION');
    return point;
  });
}

function partMesh(glb) {
  const {doc} = glb;
  const nodes = doc.nodes?.filter(node => node.mesh !== undefined);
  requireValue(doc.meshes?.length === 1 && nodes?.length === 1 && nodes[0].mesh === 0,
    'Provide a standalone part with one local mesh');
  for (const node of doc.nodes) {
    for (const [key, identity] of Object.entries({
      scale:[1,1,1], translation:[0,0,0], rotation:[0,0,0,1], matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
    })) {
      requireValue(node[key] === undefined || JSON.stringify(node[key]) === JSON.stringify(identity),
        'Apply transforms to the local part mesh before export');
    }
  }
  const triangles = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const primitive of doc.meshes[0].primitives) {
    requireValue((primitive.mode ?? 4) === 4, 'Part proof needs triangle primitives');
    const points = accessor(glb, primitive.attributes.POSITION, true);
    const indices = primitive.indices === undefined ? points.keys() : accessor(glb, primitive.indices, false);
    for (const index of indices) {
      const point = points[index];
      requireValue(point, 'Invalid triangle index');
      minY = Math.min(minY, point[1]);
      maxY = Math.max(maxY, point[1]);
      triangles.push(point);
    }
    requireValue(triangles.length % 3 === 0, 'Incomplete triangles');
  }
  requireValue(maxY > minY, 'No longitudinal span on local Y axis');
  return {triangles, minY, maxY};
}

// Intersect a line parallel to Z with triangles at the requested transverse station.
function depthAt(triangles, x, y) {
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
    low = Math.min(low, z);
    high = Math.max(high, z);
  }
  requireValue(high > low, 'Missing front or back surface at blade edge');
  return high - low;
}

// Intersect the actual triangle edges with a plane, including coplanar edges at either cap.
function section({triangles, minY, maxY}, position, part) {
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
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  requireValue(Number.isFinite(minX), 'No geometry at position ' + position);
  const result = {position, width_mm:maxX - minX, thickness_mm:maxZ - minZ};
  if (position > 0 && position < 1 && part.edge !== undefined) {
    requireValue(['left','right','both'].includes(part.edge), 'edge must be left, right or both');
    const limit = part.edge_max_ratio ?? 0.5;
    requireValue(Number.isFinite(limit) && limit > 0 && limit < 1 &&
      (limit === 0.5 || nonempty(part.edge_ratio_reason)), 'Invalid edge_max_ratio or missing edge_ratio_reason');
    for (const side of part.edge === 'both' ? ['left','right'] : [part.edge]) {
      const fraction = side === 'left' ? 0.05 : 0.95;
      const depth = depthAt(triangles, minX + fraction * result.width_mm, y);
      const ratio = depth / result.thickness_mm;
      requireValue(ratio <= limit + 1e-6, side + ' edge ratio ' + ratio + ' exceeds ' + limit + ' at ' + position);
      result[side + '_edge_mm'] = depth;
    }
  }
  return result;
}

function measure(part, bytes, geometries) {
  const mesh = partMesh(readGlb(bytes));
  // Re-exporting a mesh with new metadata or triangle order still reuses its point set.
  const vertices = new Set(mesh.triangles.map(point => point.join(',')));
  const key = digest([...vertices].sort().join('\n'));
  requireValue(!geometries.has(key), 'Duplicate part geometry. Instance repeated hardware from one source');
  geometries.add(key);
  const samples = part.thickness_profile;
  requireValue(Array.isArray(samples) && samples.length >= 3 && samples[0]?.position === 0 &&
    samples.at(-1)?.position === 1, 'thickness_profile needs root, interior and tip');
  let previous = -1;
  const measured = samples.map(sample => {
    const {position, profile} = sample;
    requireValue(Number.isFinite(position) && position > previous && position <= 1 && nonempty(profile),
      'Require ordered section positions and named profiles');
    previous = position;
    const actual = section(mesh, position, part);
    for (const key of ['width_mm','thickness_mm']) {
      const endpoint = position === 0 || position === 1;
      requireValue(Number.isFinite(sample[key]) && sample[key] >= 0 && (endpoint || (sample[key] > 0 && actual[key] > 0)) &&
        Math.abs(sample[key] - actual[key]) <= Math.max(0.05, actual[key] * 0.02),
        key + ' at ' + position + ' measured ' + actual[key] + ', declared ' + sample[key]);
    }
    return actual;
  });
  const depths = measured.map(s => s.thickness_mm);
  const maxDepth = Math.max(...depths);
  requireValue(maxDepth - Math.min(...depths) > maxDepth * 0.02 || nonempty(part.constant_section_reason),
    'Uniform thickness requires constant_section_reason');
  return measured;
}

function uniqueIds(items, key) {
  requireValue(Array.isArray(items) && items.length, 'Missing list for ' + key);
  const ids = new Set();
  for (const item of items) {
    requireValue(nonempty(item?.[key]) && !ids.has(item[key]), 'Missing or duplicate ' + key);
    ids.add(item[key]);
  }
  return ids;
}

function isWithin(base, target) {
  const rel = path.relative(base, target);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function checkRelativeSyntax(root, name) {
  requireValue(
    nonempty(name) && !path.isAbsolute(name) && !/^[a-zA-Z]:/.test(name) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(name),
    'Expected a relative file path'
  );
  const file = path.resolve(root, name);
  requireValue(isWithin(root, file), 'Path outside graph folder');
  return file;
}

function resolveSharedRoot(graphDir) {
  let dir = graphDir;
  while (true) {
    if (fs.existsSync(path.join(dir, 'PROJECT.md'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const segments = graphDir.split(path.sep);
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i].toLowerCase();
    if (seg === 'artist-lab' || seg === 'projects') {
      return i + 1 < segments.length ? segments.slice(0, i + 2).join(path.sep) : graphDir;
    }
  }
  dir = graphDir;
  while (true) {
    if (fs.existsSync(path.join(dir, '.agent', 'skills'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const ws = resolveWorkspace();
  if (fs.existsSync(ws)) {
    const realWs = fs.realpathSync(ws);
    if (isWithin(realWs, graphDir)) return realWs;
  }
  return graphDir;
}

function glbSceneStats(doc) {
  const meshTris = mesh => {
    let count = 0;
    for (const p of mesh?.primitives || []) {
      const mode = p.mode ?? 4;
      if (mode !== 4 && mode !== 5 && mode !== 6) continue;
      const elemCount = p.indices !== undefined
        ? doc.accessors?.[p.indices]?.count
        : doc.accessors?.[p.attributes?.POSITION]?.count;
      if (!Number.isSafeInteger(elemCount) || elemCount <= 0) continue;
      if (mode === 4) count += elemCount / 3;
      else if (elemCount >= 3) count += elemCount - 2;
    }
    return count;
  };
  if (Array.isArray(doc.scenes) && doc.scenes.length > 0) {
    const scene = doc.scenes[doc.scene ?? 0];
    if (!scene) return { tris: 0, reachableMeshes: 0 };
    let total = 0;
    let reachableMeshes = 0;
    const visit = (idx, ancestors) => {
      if (ancestors.has(idx)) return;
      const node = doc.nodes?.[idx];
      if (!node) return;
      if (node.mesh !== undefined && doc.meshes?.[node.mesh]) {
        reachableMeshes++;
        total += meshTris(doc.meshes[node.mesh]);
      }
      if (Array.isArray(node.children) && node.children.length) {
        const next = new Set(ancestors);
        next.add(idx);
        for (const child of node.children) visit(child, next);
      }
    };
    if (Array.isArray(scene.nodes)) {
      for (const rootIdx of scene.nodes) visit(rootIdx, new Set());
    }
    return { tris: total, reachableMeshes };
  }
  const nodesWithMesh = (doc.nodes || []).filter(n => n.mesh !== undefined && doc.meshes?.[n.mesh]);
  if (nodesWithMesh.length) {
    return {
      tris: nodesWithMesh.reduce((sum, n) => sum + meshTris(doc.meshes[n.mesh]), 0),
      reachableMeshes: nodesWithMesh.length
    };
  }
  return {
    tris: (doc.meshes || []).reduce((sum, m) => sum + meshTris(m), 0),
    reachableMeshes: (doc.meshes || []).length
  };
}

function hasDotSegment(base, target) {
  const rel = path.relative(base, target).replace(/\\/g, '/');
  return rel.split('/').some(seg => seg.startsWith('.') && seg !== '.' && seg !== '..');
}

function localFilePath(root, name, allowedRoot = root, { forbidDotDirs = false } = {}) {
  requireValue(
    nonempty(name) && !path.isAbsolute(name) && !/^[a-zA-Z]:/.test(name) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(name),
    'Expected a relative file path'
  );
  const file = path.resolve(root, name);
  const outsideMsg = allowedRoot === root ? 'Path outside graph folder' : 'Path outside allowed root';
  requireValue(isWithin(allowedRoot, file), outsideMsg);
  if (forbidDotDirs) {
    requireValue(!hasDotSegment(allowedRoot, file), 'Path cannot resolve inside a dot-directory or dotfile');
  }
  const real = fs.realpathSync(file);
  requireValue(isWithin(allowedRoot, real), outsideMsg);
  if (forbidDotDirs) {
    requireValue(!hasDotSegment(allowedRoot, real), 'Path cannot resolve inside a dot-directory or dotfile');
  }
  requireValue(fs.statSync(real).isFile(), 'Expected a file path: ' + name);
  return real;
}

function localFile(root, name) {
  return fs.readFileSync(localFilePath(root, name));
}

export function rasterInfo(bytes, name) {
  if (/\.png$/i.test(name)) {
    requireValue(bytes.length >= 45 && bytes.toString('hex',0,8) === '89504e470d0a1a0a' &&
      bytes.readUInt32BE(8) === 13 && bytes.toString('ascii',12,16) === 'IHDR' &&
      bytes.readUInt32BE(16) && bytes.readUInt32BE(20), 'Invalid PNG header');
    let hasAlpha = [4,6].includes(bytes[25]);
    const chunks = [];
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const size = bytes.readUInt32BE(offset);
      const type = bytes.toString('ascii',offset + 4,offset + 8);
      const end = offset + 8 + size;
      requireValue(end + 4 <= bytes.length && crc32(bytes.subarray(offset + 4,end)) === bytes.readUInt32BE(end),
        'Invalid PNG chunk length or CRC: ' + type);
      if (type === 'IDAT' && size) chunks.push(bytes.subarray(offset + 8,end));
      offset += 12 + size;
      if (type === 'tRNS' && size) hasAlpha = true;
      if (type === 'IEND' && !size && chunks.length && offset === bytes.length) {
        const channels = {0:1,2:3,3:1,4:2,6:4}[bytes[25]];
        const rowBytes = 1 + Math.ceil(bytes.readUInt32BE(16) * channels * bytes[24] / 8);
        const expected = rowBytes * bytes.readUInt32BE(20);
        const pixels = inflateSync(Buffer.concat(chunks), {maxOutputLength:512 * 1024 * 1024});
        requireValue(channels && pixels.length && (bytes[28] === 1 || pixels.length === expected), 'Invalid PNG payload');
        if (bytes[28] === 0) {
          for (let row = 0; row < pixels.length; row += rowBytes) requireValue(pixels[row] <= 4, 'Invalid PNG row filter');
        }
        return {hasAlpha};
      }
    }
    throw new Error('PNG missing image payload or IEND');
  }
  requireValue(/\.webp$/i.test(name) && bytes.length >= 26 && bytes.toString('ascii',0,4) === 'RIFF' &&
    bytes.readUInt32LE(4) + 8 === bytes.length && bytes.toString('ascii',8,12) === 'WEBP', 'Invalid WebP container');
  let hasAlpha = false;
  let payload = false;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const size = bytes.readUInt32LE(offset + 4);
    const type = bytes.toString('ascii',offset,offset + 4);
    offset += 8;
    requireValue(offset + size <= bytes.length, 'Truncated WebP chunk');
    if (type === 'VP8X' && size === 10) hasAlpha = Boolean(bytes[offset] & 0x10);
    if (type === 'VP8L' && size > 5 && bytes[offset] === 0x2f) {
      hasAlpha ||= Boolean(bytes[offset + 4] & 0x10);
      payload = true;
    }
    if ((type === 'VP8 ' && size > 10) || (type === 'ANMF' && size > 24)) payload = true;
    offset += size + size % 2;
  }
  requireValue(payload && offset === bytes.length, 'WebP missing complete image payload');
  return {hasAlpha};
}

function imageFile(root, name, requireAlpha = false) {
  const bytes = localFile(root, name);
  const info = rasterInfo(bytes, name);
  requireValue(!requireAlpha || info.hasAlpha, '2D source requires an alpha channel: ' + name);
  return bytes;
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function proofViews(root, graph) {
  const evidence = graph.evidence;
  if (!Array.isArray(evidence?.isolated_views) || evidence.isolated_views.length !== graph.parts.length ||
      !Array.isArray(evidence.assembled_views) || evidence.assembled_views.length < (graph.mode === '3d' ? 4 : 1) ||
      !nonempty(evidence.exploded_view) || !nonempty(evidence.native_view)) {
    const error = new Error('Missing isolated, exploded, assembled or native evidence views');
    error.code = 'NOT_ASSESSED';
    throw error;
  }
  const views = [...evidence.isolated_views, evidence.exploded_view, ...evidence.assembled_views, evidence.native_view];
  const hashes = views.map(name => digest(imageFile(root, name)));
  requireValue(new Set(hashes).size === views.length, 'Use distinct view captures');
}

function pixelPair(value, minimum, label) {
  requireValue(Array.isArray(value) && value.length === 2 && value.every(n => Number.isSafeInteger(n) && n >= minimum),
    'Invalid ' + label + ': expected two integers >= ' + minimum);
  return value;
}

export function planLayers(graph, graphPath) {
  requireValue(graph.mode === '2d', 'Expected mode 2d. Assemble 3D sources in the DCC.');
  const canvas = pixelPair(graph.canonical_canvas, 1, 'canonical_canvas');
  const parts = new Map(graph.parts.map(part => [part.part_id, part]));
  const useZ = graph.parts.some(part => part.z_index !== undefined);
  const used = new Set();
  const names = new Set();
  const modules = graph.modules.map(({module_id, parts:ids}) => {
    requireValue(/^[a-zA-Z0-9_-]+$/.test(module_id) && !names.has(module_id.toLowerCase()),
      'Invalid or duplicate module filename: ' + module_id);
    names.add(module_id.toLowerCase());
    requireValue(Array.isArray(ids) && ids.length, 'Empty module ' + module_id);
    const layers = ids.map(id => {
      const part = parts.get(id);
      requireValue(part && !used.has(id), 'Unknown or reused part: ' + id);
      used.add(id);
      const offset_px = pixelPair(part.offset_px ?? [0,0], 0, id + '.offset_px');
      const z_index = useZ ? part.z_index : used.size;
      requireValue(Number.isSafeInteger(z_index), 'Missing or invalid z_index: ' + id);
      return {
        part_id:id, offset_px, z_index, source:part.source,
        input_path:path.resolve(path.dirname(graphPath), part.source)
      };
    });
    layers.sort((a,b) => a.z_index - b.z_index);
    return {module_id, parts:layers};
  });
  requireValue(used.size === graph.parts.length, 'Every source must appear once');
  modules.sort((a,b) => a.parts[0].z_index - b.parts[0].z_index);
  let previous = -Infinity;
  for (const module of modules) {
    for (const part of module.parts) {
      requireValue(part.z_index > previous, 'Duplicate z_index or interleaved modules');
      previous = part.z_index;
    }
  }
  return {canvas, modules};
}

function validateGraphMetadata(root, graph, { hasRuntime = false } = {}) {
  const phase = graph.phase === undefined ? 'master' : graph.phase;
  requireValue(PHASES.includes(phase), 'Invalid phase: expected master or optimize');
  if (graph.family_id !== undefined) {
    requireValue(nonempty(graph.family_id), 'Invalid family_id: expected non-empty string');
  }
  if (graph.params !== undefined) {
    requireValue(isPlainObject(graph.params), 'Invalid params: expected object');
    requireValue(nonempty(graph.family_id), 'params requires family_id');
  }
  if (graph.generator !== undefined) {
    localFilePath(root, graph.generator, resolveSharedRoot(root), { forbidDotDirs: true });
  }
  if (graph.support !== undefined) {
    requireValue(isPlainObject(graph.support), 'Invalid support: expected object');
    requireValue(SUPPORT_SURFACES.includes(graph.support.surface), 'Invalid support.surface');
    if (graph.support.pivot !== undefined) {
      requireValue(SUPPORT_PIVOTS.includes(graph.support.pivot), 'Invalid support.pivot');
    }
    const tol = graph.support.contact_tolerance_mm === undefined ? 2 : graph.support.contact_tolerance_mm;
    requireValue(typeof tol === 'number' && Number.isFinite(tol) && tol > 0,
      'Invalid support.contact_tolerance_mm: expected positive number');
    if (['floating_socket', 'none'].includes(graph.support.surface)) {
      requireValue(nonempty(graph.support.exception_reason),
        'support.exception_reason required for surface ' + graph.support.surface);
    }
  }
  const budget_mode = graph.budget_mode === undefined ? 'report' : graph.budget_mode;
  requireValue(BUDGET_MODES.includes(budget_mode), 'Invalid budget_mode: expected off, report or enforce');
  requireValue(budget_mode !== 'enforce' || phase === 'optimize',
    'budget_mode enforce is allowed only when phase is optimize');
  if (phase === 'optimize') {
    requireValue(nonempty(graph.master_ref), 'master_ref is required when phase is optimize');
    localFilePath(root, graph.master_ref);
  } else if (graph.master_ref !== undefined) {
    localFilePath(root, graph.master_ref);
  }
  if (graph.metrics !== undefined) {
    requireValue(isPlainObject(graph.metrics), 'Invalid metrics: expected object');
    for (const key of METRIC_KEYS) {
      if (graph.metrics[key] !== undefined && graph.metrics[key] !== null) {
        requireValue(typeof graph.metrics[key] === 'number' && Number.isFinite(graph.metrics[key]) && graph.metrics[key] >= 0,
          'Invalid metrics.' + key + ': expected non-negative number or null');
      }
    }
  }
  if (graph.budgets !== undefined) {
    requireValue(isPlainObject(graph.budgets), 'Invalid budgets: expected object');
    for (const key of Object.keys(graph.budgets)) {
      requireValue(METRIC_KEYS.includes(key), 'Unknown budgets key: ' + key);
      const val = graph.budgets[key];
      requireValue(typeof val === 'number' && Number.isFinite(val) && val >= 0,
        'Invalid budgets.' + key + ': expected non-negative number');
    }
  }
  if (phase === 'optimize' && budget_mode === 'enforce' && graph.budgets) {
    for (const key of Object.keys(graph.budgets)) {
      if (key === 'tris' && hasRuntime) continue;
      const limit = graph.budgets[key];
      const actual = graph.metrics?.[key];
      if (actual === undefined || actual === null) {
        const error = new Error('Budget cannot be enforced: missing or null metrics.' + key);
        error.code = 'NOT_ASSESSED';
        throw error;
      }
      requireValue(actual <= limit, 'Budget exceeded: metrics.' + key + ' ' + actual + ' > budgets.' + key + ' ' + limit);
    }
  }
  return { phase, budget_mode, metrics: graph.metrics, budgets: graph.budgets };
}

function validatePartMetadata(root, part, inputsOnly) {
  if (part.construction_tier !== undefined) {
    requireValue(CONSTRUCTION_TIERS.includes(part.construction_tier),
      'Invalid construction_tier: expected C0, C1 or C2');
  }
  if (part.inferred !== undefined) {
    requireValue(typeof part.inferred === 'boolean', 'Invalid inferred: expected boolean');
  }
  if (part.evidence_refs !== undefined) {
    requireValue(Array.isArray(part.evidence_refs), 'Invalid evidence_refs: expected array of relative paths');
    for (const ref of part.evidence_refs) {
      if (inputsOnly) checkRelativeSyntax(root, ref);
      else localFilePath(root, ref);
    }
  }
}

export function checkAssembly(graphPath, runtimePath, {inputsOnly = false} = {}) {
  const root = fs.realpathSync(path.dirname(graphPath));
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  requireValue(['2d','3d'].includes(graph.mode), 'Explicit mode 2d or 3d required. Legacy graph lacks production proof');
  requireValue(nonempty(graph.asset_id) && nonempty(graph.category), 'Require asset_id and category');
  const { phase, budget_mode, metrics, budgets } = validateGraphMetadata(root, graph, { hasRuntime: Boolean(runtimePath) });
  const unused = uniqueIds(graph.parts, 'part_id');
  requireValue(unused.size >= 2, 'Modular assembly needs independent parts');
  uniqueIds(graph.modules, 'module_id');
  const allParts = new Set(unused);
  if (graph.mode === '2d') planLayers(graph, graphPath);
  for (const module of graph.modules) {
    requireValue(Array.isArray(module.parts) && module.parts.length, 'Empty module ' + module.module_id);
    for (const id of module.parts) {
      requireValue(allParts.has(id), 'Unknown part ' + id);
      requireValue(unused.delete(id), 'Duplicate module ownership for ' + id);
    }
  }
  requireValue(!unused.size, 'Unused parts: ' + [...unused].join(', '));
  const hashes = new Set();
  const geometries = new Set();
  const parts = graph.parts.map(part => {
    try {
      requireValue(nonempty(part.role) && nonempty(part.source), 'Missing role or source');
      validatePartMetadata(root, part, inputsOnly);
      const isMesh = graph.mode === '3d';
      if (isMesh) requireValue(/\.glb$/i.test(part.source), 'Expected standalone local GLB');
      const bytes = isMesh ? localFile(root, part.source) : imageFile(root, part.source, true);
      const hash = digest(bytes);
      requireValue(!hashes.has(hash), 'Duplicate source content across parts');
      hashes.add(hash);
      return {part_id:part.part_id, measurements:isMesh ? measure(part, bytes, geometries) : undefined};
    } catch (error) {
      error.message = part.part_id + ': ' + error.message;
      throw error;
    }
  });
  if (!inputsOnly) proofViews(root, graph);
  let primitiveCount;
  let runtimeTris;
  if (phase === 'optimize' && !inputsOnly) {
    requireValue(nonempty(graph.runtime_sha256), 'runtime_sha256 is required when phase is optimize');
    requireValue(nonempty(runtimePath), 'Runtime GLB (--runtime) is required when phase is optimize');
  }
  if (runtimePath) {
    requireValue(!inputsOnly, 'Runtime validation requires complete evidence');
    requireValue(graph.mode === '3d' && path.parse(runtimePath).name === graph.asset_id, 'Runtime asset identity mismatch');
    const runtime = fs.readFileSync(runtimePath);
    const hash = digest(runtime);
    requireValue(!hashes.has(hash), 'Runtime is a copy of one part');
    requireValue(graph.runtime_sha256 === hash, 'Runtime differs from runtime_sha256');
    const {doc} = readGlb(runtime);
    const primitives = doc.meshes?.flatMap(mesh => mesh.primitives);
    requireValue(primitives?.length && primitives.every(p => {
      const pos = doc.accessors?.[p.attributes?.POSITION];
      return pos?.type === 'VEC3' && Number.isSafeInteger(pos.count) && pos.count > 0;
    }), 'Expected runtime primitives with non-empty POSITION');
    primitiveCount = primitives.length;
    const stats = glbSceneStats(doc);
    requireValue(!doc.meshes?.length || stats.reachableMeshes > 0,
      'Runtime GLB active scene has no reachable meshes');
    runtimeTris = stats.tris;
    if (metrics?.tris !== undefined && metrics?.tris !== null) {
      const tol = Math.max(2, Math.ceil(runtimeTris * 0.02));
      requireValue(Math.abs(metrics.tris - runtimeTris) <= tol,
        'metrics.tris ' + metrics.tris + ' does not match runtime GLB triangle count ' + runtimeTris);
    }
    if (phase === 'optimize' && budget_mode === 'enforce' && budgets?.tris !== undefined) {
      requireValue(runtimeTris <= budgets.tris,
        'Budget exceeded: runtime GLB tris ' + runtimeTris + ' > budgets.tris ' + budgets.tris);
    }
  }
  const metrics_status = metrics === undefined
    ? undefined
    : (runtimePath && metrics.tris !== undefined && metrics.tris !== null ? 'tris_verified' : 'self_reported');
  return {
    asset_id:graph.asset_id, mode:graph.mode, phase, budget_mode,
    ...(metrics !== undefined ? {metrics, metrics_status} : {}),
    ...(runtimeTris !== undefined ? {runtime_tris:runtimeTris} : {}),
    parts, primitiveCount, inputsOnly, structuralOnly:true, visualReview:'NOT_ASSESSED'
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values} = parseArgs({options:{
    graph:{type:'string'}, runtime:{type:'string'}, json:{type:'boolean'}, 'inputs-only':{type:'boolean'}
  }});
  try {
    requireValue(values.graph, 'Usage: check-modular-assembly.mjs --graph <path> [--runtime <asset.glb> | --inputs-only] [--json]');
    const result = checkAssembly(values.graph, values.runtime, {inputsOnly:values['inputs-only']});
    const metricsLine = result.metrics
      ? '\nmetrics (' + result.metrics_status + '): ' + Object.entries(result.metrics).map(([k, v]) => k + '=' + v).join(', ')
      : '';
    console.log(values.json ? JSON.stringify({ok:true, ...result}) : result.asset_id + ' structural checks passed; visual review NOT_ASSESSED' + metricsLine);
  } catch (error) {
    const status = failureStatus(error);
    console.log(values.json ? JSON.stringify({ok:false, status, errors:[error.message]}) : status + ': ' + error.message);
    process.exitCode = 1;
  }
}
