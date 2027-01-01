import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import {
  decodeImageDimensions,
  getStepGateReceiptPath,
  getStepGateSlug,
  readStepGateReceipt,
  validateQcPair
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

function makePng(width, height, { alpha = true, fill = 40 } = {}) {
  const chunk = (type, data) => {
    const buf = Buffer.alloc(12 + data.length);
    buf.writeUInt32BE(data.length, 0);
    buf.write(type, 4, 'ascii');
    data.copy(buf, 8);
    buf.writeUInt32BE(crc32(buf.subarray(4, buf.length - 4)), buf.length - 4);
    return buf;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  const bpp = alpha ? 4 : 3;
  const rowBytes = 1 + width * bpp;
  const pixels = Buffer.alloc(height * rowBytes, fill);
  for (let y = 0; y < height; y++) pixels[y * rowBytes] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ]);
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

function makeWebpVp8x(width, height, { alpha = true } = {}) {
  const vp8x = Buffer.alloc(18);
  vp8x.write('VP8X', 0, 'ascii');
  vp8x.writeUInt32LE(10, 4);
  vp8x[8] = alpha ? 0x10 : 0x00;
  const w1 = width - 1;
  const h1 = height - 1;
  vp8x[12] = w1 & 0xff; vp8x[13] = (w1 >> 8) & 0xff; vp8x[14] = (w1 >> 16) & 0xff;
  vp8x[15] = h1 & 0xff; vp8x[16] = (h1 >> 8) & 0xff; vp8x[17] = (h1 >> 16) & 0xff;
  const vp8 = Buffer.alloc(20);
  vp8.write('VP8 ', 0, 'ascii');
  vp8.writeUInt32LE(12, 4);
  vp8[11] = 0x9d; vp8[12] = 0x01; vp8[13] = 0x2a;
  vp8.writeUInt16LE(width, 14);
  vp8.writeUInt16LE(height, 16);
  const body = Buffer.concat([Buffer.from('WEBP', 'ascii'), vp8x, vp8]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

function packGlb(doc, bin) {
  const padBin = bin.length % 4 === 0 ? bin : Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))]);
  doc.buffers = [{ byteLength: padBin.length }];
  const jsonStr = JSON.stringify(doc);
  const jsonBuf = Buffer.from(jsonStr.padEnd(Math.ceil(jsonStr.length / 4) * 4, ' '), 'utf8');
  const totalLen = 28 + jsonBuf.length + padBin.length;
  const header = Buffer.from(new Uint32Array([0x46546c67, 2, totalLen, jsonBuf.length, 0x4e4f534a]).buffer);
  const binHdr = Buffer.from(new Uint32Array([padBin.length, 0x004e4942]).buffer);
  return Buffer.concat([header, jsonBuf, binHdr, padBin]);
}

function makeSolidGlb({ depth = 10, tip = 2, withUv = false, withMat = false, dropLastTri = false, flatZ = false, degenerate = false, addTBranch = false } = {}) {
  const positions = [];
  const uvs = [];
  const contour = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [y, thickness] of [[0, depth], [1, tip]]) {
    for (const [x, z] of contour) {
      positions.push(x * 0.01, y, flatZ ? 0 : (z * thickness) / 2000);
      uvs.push(x > 0 ? 1 : 0, y);
    }
  }
  if (addTBranch) {
    positions.push(0.02, 0.5, 0.005);
    uvs.push(0.5, 0.5);
  }
  const indices = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6];
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    indices.push(i, i + 4, next, next, i + 4, next + 4);
  }
  if (dropLastTri) indices.splice(-3, 3);
  if (degenerate) indices.push(0, 0, 1);
  if (addTBranch) indices.push(0, 1, 8);

  const posBuf = Buffer.from(new Float32Array(positions).buffer);
  const uvBuf = withUv ? Buffer.from(new Float32Array(uvs).buffer) : Buffer.alloc(0);
  const idxBuf = Buffer.from(indices);
  const bin = Buffer.concat([posBuf, uvBuf, idxBuf]);
  const bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: posBuf.length }];
  const accessors = [{ bufferView: 0, type: 'VEC3', componentType: 5126, count: positions.length / 3 }];
  const attributes = { POSITION: 0 };
  let offset = posBuf.length;
  if (withUv) {
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: uvBuf.length });
    accessors.push({ bufferView: bufferViews.length - 1, type: 'VEC2', componentType: 5126, count: uvs.length / 2 });
    attributes.TEXCOORD_0 = accessors.length - 1;
    offset += uvBuf.length;
  }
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
    doc.materials = [{ name: 'NPR_Mat', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1] } }];
    prim.material = 0;
  }
  return packGlb(doc, bin);
}

function makeCurvedRibbonGlb({ overShared = false } = {}) {
  const positions = [
    0.0, 0.0, 0.0,
    0.02, 0.0, 0.0,
    0.0, 0.05, 0.004,
    0.02, 0.05, 0.004,
    0.0, 0.1, 0.0,
    0.02, 0.1, 0.0
  ];
  const indices = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4];
  if (overShared) {
    positions.push(0.01, 0.05, 0.02);
    indices.push(2, 3, 6);
  }
  const posBuf = Buffer.from(new Float32Array(positions).buffer);
  const idxBuf = Buffer.from(indices);
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBuf.length },
      { buffer: 0, byteOffset: posBuf.length, byteLength: idxBuf.length }
    ],
    accessors: [
      { bufferView: 0, type: 'VEC3', componentType: 5126, count: positions.length / 3 },
      { bufferView: 1, type: 'SCALAR', componentType: 5121, count: indices.length }
    ]
  };
  return packGlb(doc, Buffer.concat([posBuf, idxBuf]));
}

function writeQcPair(dir, stem, { verdictLine = 'Kết luận: ĐÚNG', ext = '.png', size = 64, lines = null } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const imgPath = path.join(dir, stem + ext);
  const mdPath = path.join(dir, stem + '.md');
  if (ext === '.jpg' || ext === '.jpeg') fs.writeFileSync(imgPath, makeJpeg(size, size));
  else if (ext === '.webp') fs.writeFileSync(imgPath, makeWebpVp8x(size, size, { alpha: true }));
  else fs.writeFileSync(imgPath, makePng(size, size, { alpha: true, fill: 60 }));
  const content = lines || [
    `# QC ${stem}`,
    verdictLine,
    'Vì sao đúng: Khối kín sạch không lỗi biên và khớp hình chiếu.',
    'Tỷ lệ đo: Đạt sai số nhỏ hơn 2mm trên mọi lát cắt.',
    'Bước tiếp: CHỜ DUYỆT để chuyển sang bước kế tiếp.',
    'Ghi chú: Đã kiểm ảnh đa góc clay.'
  ];
  fs.writeFileSync(mdPath, content.join('\n') + '\n', 'utf8');
  return { mdPath, imgPath, stemPath: path.join(dir, stem) };
}

test('studio-gates: slug stability, image decoders (PNG/WebP/JPEG), and Vietnamese validateQcPair', t => {
  const dir = makeTempDir('gs-sg-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const assetDir = path.join(dir, 'assets_source', 'weapons', 'sword_01');
  const slugA = getStepGateSlug(dir, assetDir);
  const slugB = getStepGateSlug(dir, assetDir + path.sep);
  assert.equal(slugA, slugB);
  assert.match(slugA, /^assets-source-weapons-sword-01-[0-9a-f]{8}$/);
  assert.equal(readStepGateReceipt(dir, assetDir), null);
  const receiptPath = getStepGateReceiptPath(dir, assetDir);
  assert.ok(receiptPath.endsWith(`${slugA}.json`));

  const pngInfo = decodeImageDimensions(makePng(64, 48, { alpha: true }), 'a.png');
  assert.deepEqual(pngInfo, { format: 'png', width: 64, height: 48, hasAlpha: true });
  const webpInfo = decodeImageDimensions(makeWebpVp8x(80, 40, { alpha: true }), 'a.webp');
  assert.deepEqual(webpInfo, { format: 'webp', width: 80, height: 40, hasAlpha: true });
  const jpgInfo = decodeImageDimensions(makeJpeg(128, 96), 'a.jpg');
  assert.deepEqual(jpgInfo, { format: 'jpeg', width: 128, height: 96, hasAlpha: false });
  assert.throws(() => decodeImageDimensions(Buffer.from('not-jpg'), 'bad.jpg'), /Invalid JPEG/);

  const qcDir = path.join(assetDir, 'qc_evidence');
  const okPair = writeQcPair(qcDir, 'piece_pass', { ext: '.jpg', size: 64 });
  for (const input of [okPair.mdPath, okPair.imgPath, okPair.stemPath]) {
    const res = validateQcPair(input);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.verdict, 'PASS');
    assert.equal(res.lineCount, 6);
    assert.equal(res.imageInfo.format, 'jpeg');
  }

  const noDiacritics = writeQcPair(qcDir, 'piece_fail', {
    lines: [
      'Ghi chu: Kiem tra nhanh',
      'Ket luan: SAI (chua dung ty le)',
      'Ly do: Chan toc bi ho sau tai.',
      'Prompt Delta: Keo chan toc om ranh so sau tai.',
      'Ghi nhan: Thu lai vong 2.'
    ]
  });
  const failRes = validateQcPair(noDiacritics.mdPath);
  assert.equal(failRes.ok, true);
  assert.equal(failRes.verdict, 'FAIL');

  const needsRev = writeQcPair(qcDir, 'piece_rev', {
    lines: [
      'Kiem tra G1',
      'Kết luận: CẦN CHỈNH',
      'Vì sao: Viền mũi còn hơi gắt.',
      'Chỉnh: Làm mềm đường sống mũi.',
      'Ghi chú: Đổi sang SubD vòng sau.'
    ]
  });
  assert.equal(validateQcPair(needsRev.mdPath).verdict, 'NEEDS_REVISION');

  const noDelta = writeQcPair(qcDir, 'no_delta', {
    lines: [
      'Kiem tra G1',
      'Kết luận: CẦN CHỈNH',
      'Vì sao: Viền mũi hơi gắt.',
      'Chi tiết A: Góc 45 độ.',
      'Chi tiết B: Góc 90 độ.'
    ]
  });
  assert.equal(validateQcPair(noDelta.mdPath).ok, false);

  const tooShort = writeQcPair(qcDir, 'short', {
    lines: ['Kết luận: ĐÚNG', 'Vì sao: Ổn.', 'Bước tiếp: CHỜ DUYỆT', 'Dòng 4']
  });
  assert.equal(validateQcPair(tooShort.mdPath).ok, false);

  const tooLong = writeQcPair(qcDir, 'long', {
    lines: Array.from({ length: 11 }, (_, i) => i === 0 ? 'Kết luận: ĐÚNG' : i === 1 ? 'Vì sao: Ổn' : i === 2 ? 'Bước tiếp: CHỜ DUYỆT' : `Dòng ${i + 1}`)
  });
  assert.equal(validateQcPair(tooLong.mdPath).ok, false);

  const tinyImg = writeQcPair(qcDir, 'tiny', { size: 16 });
  assert.equal(validateQcPair(tinyImg.mdPath).ok, false);
});

test('step-gate: enforces G0 -> G1 (2d/3d/open-sheet/retries) -> G2 -> G3 -> G4 prune-qc', t => {
  const ws = makeTempDir('gs-step-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws };
  const stepGate = path.join(TOOLS_DIR, 'step-gate.mjs');
  const assetDir = path.join(ws, 'assets_source', 'weapons', 'blade_01');
  fs.mkdirSync(path.join(assetDir, 'proof'), { recursive: true });
  fs.mkdirSync(path.join(assetDir, 'qc_evidence'), { recursive: true });

  // 1. Status before any receipt.
  let res = runNode(stepGate, ['status', '--asset-dir', assetDir, '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).exists, false);

  // 2. G0 blocks when no RGBA parts exist (even if qc_evidence/proof has RGBA).
  fs.writeFileSync(path.join(assetDir, 'proof', 'p1.png'), makePng(64, 64, { alpha: true, fill: 10 }));
  fs.writeFileSync(path.join(assetDir, 'proof', 'p2.png'), makePng(64, 64, { alpha: true, fill: 20 }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 1);
  const g0Blocked = JSON.parse(res.stdout);
  assert.equal(g0Blocked.status, 'BLOCKED_NEEDS_SPLITTING');
  assert.match(g0Blocked.errors[0], /ComfyUI|image-generator/i);

  // 3. G1 cannot bypass blocked G0.
  const solidPath = path.join(assetDir, 'blade.glb');
  fs.writeFileSync(solidPath, makeSolidGlb({ depth: 10, tip: 2, withUv: true, withMat: true }));
  const qcOk = writeQcPair(path.join(assetDir, 'qc_evidence'), 'blade_g1', { verdictLine: 'Kết luận: ĐÚNG' });
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'blade',
    '--target', solidPath, '--proof', `${path.join(assetDir, 'proof', 'p1.png')},${path.join(assetDir, 'proof', 'p2.png')}`,
    '--qc-pair', qcOk.mdPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.match(JSON.parse(res.stdout).errors[0], /G0\.status === 'PASS'/);

  // 4. Add RGBA part -> G0 PASS.
  fs.mkdirSync(path.join(assetDir, '2d', 'parts'), { recursive: true });
  fs.writeFileSync(path.join(assetDir, '2d', 'parts', 'blade.png'), makePng(64, 64, { alpha: true, fill: 80 }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  // 5. G1 rejects flat, degenerate, and non-manifold solids, incrementing attempts to Andon at 3.
  const flatPath = path.join(assetDir, 'flat.glb');
  fs.writeFileSync(flatPath, makeSolidGlb({ flatZ: true }));
  const openSolidPath = path.join(assetDir, 'open.glb');
  fs.writeFileSync(openSolidPath, makeSolidGlb({ dropLastTri: true }));
  const degenPath = path.join(assetDir, 'degen.glb');
  fs.writeFileSync(degenPath, makeSolidGlb({ degenerate: true }));
  const proofCsv = `${path.join(assetDir, 'proof', 'p1.png')},${path.join(assetDir, 'proof', 'p2.png')}`;

  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', flatPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  let out = JSON.parse(res.stdout);
  assert.equal(out.status, 'ITERATING');
  assert.equal(out.attempts, 1);
  assert.equal(out.andonRecommended, false);
  assert.ok(out.errors.some(e => /bbox/i.test(e)));

  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', openSolidPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.attempts, 2);
  assert.ok(out.errors.some(e => /non-manifold/i.test(e)));

  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', degenPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.attempts, 3);
  assert.equal(out.andonRecommended, true);
  assert.ok(out.errors.some(e => /degenerate/i.test(e)));

  // 6. Valid solid with QC verdict SAI writes ITERATING; then free solution switch + replay check -> G1 PASS.
  const qcFail = writeQcPair(path.join(assetDir, 'qc_evidence'), 'blade_fail', { verdictLine: 'Kết luận: SAI' });
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath,
    '--proof', proofCsv, '--qc-pair', qcFail.mdPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.status, 'ITERATING');
  assert.equal(out.attempts, 4);
  assert.equal(out.andonRecommended, true);
  fs.rmSync(qcFail.mdPath);
  fs.rmSync(qcFail.imgPath);

  const replayA = path.join(assetDir, 'replay_a.glb');
  const replayB = path.join(assetDir, 'replay_b.glb');
  fs.writeFileSync(replayA, fs.readFileSync(solidPath));
  fs.writeFileSync(replayB, makeSolidGlb({ depth: 12, tip: 3 }));
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath,
    '--proof', proofCsv, '--replay-a', replayA, '--replay-b', replayB, '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /Replay determinism/i.test(e)));

  fs.writeFileSync(replayB, fs.readFileSync(solidPath));
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath,
    '--proof', proofCsv, '--replay-a', replayA, '--replay-b', replayB, '--json'
  ], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  // 7. G2 rejects GLB without UV/materials, passes with TEXCOORD_0 + material.
  const noUvPath = path.join(assetDir, 'no_uv.glb');
  fs.writeFileSync(noUvPath, makeSolidGlb({ withUv: false, withMat: false }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--target', noUvPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.ok(out.errors.some(e => /TEXCOORD_0/.test(e)));
  assert.ok(out.errors.some(e => /material/i.test(e)));

  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--target', solidPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  // 8. G3 validates assembly_graph + per-part G2 + reopen/nonregress/blind reports.
  const guardPath = path.join(assetDir, 'guard.glb');
  fs.writeFileSync(guardPath, makeSolidGlb({ depth: 11, tip: 3, withUv: true, withMat: true }));
  const views = {
    isolated_views: ['v_blade.png', 'v_guard.png'],
    exploded_view: 'v_exp.png',
    assembled_views: ['v_a.png', 'v_b.png', 'v_c.png', 'v_d.png'],
    native_view: 'v_nat.png'
  };
  Object.values(views).flat().forEach((name, idx) => {
    fs.writeFileSync(path.join(assetDir, name), makePng(32, 32, { alpha: true, fill: 10 + idx * 5 }));
  });
  const graphPath = path.join(assetDir, 'assembly_graph.json');
  fs.writeFileSync(graphPath, JSON.stringify({
    asset_id: 'blade_01',
    category: 'weapons',
    mode: '3d',
    parts: [
      { part_id: 'blade', role: 'plate', source: 'blade.glb', thickness_profile: [0, 0.5, 1].map(p => ({ position: p, width_mm: 20, thickness_mm: 10 - p * 8, profile: 'rect' })) },
      { part_id: 'guard', role: 'guard', source: 'guard.glb', thickness_profile: [0, 0.5, 1].map(p => ({ position: p, width_mm: 20, thickness_mm: 11 - p * 8, profile: 'rect' })) }
    ],
    modules: [{ module_id: 'full', parts: ['blade', 'guard'] }],
    evidence: views
  }), 'utf8');
  const reopenPath = path.join(assetDir, 'reopen.json');
  const blindPath = path.join(assetDir, 'blind.json');
  const nonregPath = path.join(assetDir, 'nonreg.json');
  fs.writeFileSync(reopenPath, JSON.stringify({ ok: true, tris: 24, materials_ok: true }));
  fs.writeFileSync(blindPath, JSON.stringify({ consistent_win: true }));
  fs.writeFileSync(nonregPath, JSON.stringify({ ok: true }));

  // Missing guard G2 fails unless --single-piece-delivery is set or guard completes G1+G2.
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir,
    '--graph', graphPath, '--reopen-report', reopenPath, '--blind-report', blindPath, '--nonregress-report', nonregPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /guard/.test(e)));

  // Reject bad reopen / blind / nonregress reports.
  const badReopen = path.join(assetDir, 'bad_reopen.json');
  const badBlind = path.join(assetDir, 'bad_blind.json');
  const badNonreg = path.join(assetDir, 'bad_nonreg.json');
  fs.writeFileSync(badReopen, JSON.stringify({ ok: true, tris: 24, materials_ok: false }));
  fs.writeFileSync(badBlind, JSON.stringify({ ok: false, consistent_win: false }));
  fs.writeFileSync(badNonreg, JSON.stringify({ ok: false }));
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir, '--single-piece-delivery',
    '--graph', graphPath, '--reopen-report', badReopen, '--blind-report', badBlind, '--nonregress-report', badNonreg, '--json'
  ], { env });
  assert.equal(res.status, 1);
  const badG3Errs = JSON.parse(res.stdout).errors.join('\n');
  assert.match(badG3Errs, /reopen-report/);
  assert.match(badG3Errs, /blind-report/);
  assert.match(badG3Errs, /nonregress-report/);

  // Single-piece delivery passes when active piece has G2 === PASS.
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir, '--single-piece-delivery',
    '--graph', graphPath, '--reopen-report', reopenPath, '--blind-report', blindPath, '--nonregress-report', nonregPath, '--json'
  ], { env });
  assert.equal(res.status, 0);

  // Complete guard G1 & G2 -> full assembly G3 PASS.
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'guard', '--target', guardPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 0);
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--piece', 'guard', '--target', guardPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 0);
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir,
    '--graph', graphPath, '--reopen-report', reopenPath, '--blind-report', blindPath, '--nonregress-report', nonregPath, '--json'
  ], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  // 9. G4 prune-qc refuses without --approved (exit 2), supports --dry-run, deletes qc_evidence on --approved.
  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--json'], { env });
  assert.equal(res.status, 2);

  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--dry-run', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).prunedCount, 2);
  assert.equal(fs.existsSync(qcOk.mdPath), true);

  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).prunedCount, 2);
  assert.equal(fs.existsSync(path.join(assetDir, 'qc_evidence')), false);
  const receipt = readStepGateReceipt(ws, assetDir);
  assert.equal(receipt.gates.G4.status, 'PASS');
});

test('step-gate: intake-split 2D checks and hair-npr hair_cards open-boundary rules', t => {
  const ws = makeTempDir('gs-step-2d-hair-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws };
  const stepGate = path.join(TOOLS_DIR, 'step-gate.mjs');

  const splitDir = path.join(ws, 'assets_source', 'props', 'split_demo');
  fs.mkdirSync(splitDir, { recursive: true });
  const sampleJpg = path.join(splitDir, 'sample.jpg');
  fs.writeFileSync(sampleJpg, makeJpeg(128, 128));
  let res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G0', '--asset-dir', splitDir, '--piece', 'cloak', '--sample', sampleJpg, '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).mode, 'splitting');

  const bad2d = path.join(splitDir, 'cloak_bad.png');
  const ok2d = path.join(splitDir, 'cloak_ok.png');
  const p1 = path.join(splitDir, 'p1.png');
  fs.writeFileSync(bad2d, makePng(34, 34, { alpha: true }));
  fs.writeFileSync(ok2d, makePng(64, 64, { alpha: true }));
  fs.writeFileSync(p1, makePng(64, 64, { alpha: false }));
  writeQcPair(path.join(splitDir, 'qc_evidence'), 'cloak_g1');

  res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G1', '--asset-dir', splitDir, '--mode', '2d', '--target', bad2d, '--proof', p1, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /multiples of 4/.test(e)));

  res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G1', '--asset-dir', splitDir, '--mode', '2d', '--target', ok2d, '--proof', p1, '--json'], { env });
  assert.equal(res.status, 0);

  const hairDir = path.join(ws, 'Artist-lab', 'hair_demo');
  fs.mkdirSync(path.join(hairDir, 'parts'), { recursive: true });
  fs.writeFileSync(path.join(hairDir, 'parts', 'bangs.png'), makePng(64, 64, { alpha: true }));
  fs.writeFileSync(path.join(hairDir, 'p1.png'), makePng(64, 64, { alpha: true, fill: 20 }));
  fs.writeFileSync(path.join(hairDir, 'p2.png'), makePng(64, 64, { alpha: true, fill: 40 }));
  writeQcPair(path.join(hairDir, 'qc_evidence'), 'bangs_g1');

  // hair-npr without --hair-method fails.
  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G0', '--asset-dir', hairDir, '--piece', 'bangs', '--json'], { env });
  assert.equal(res.status, 1);

  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G0', '--asset-dir', hairDir, '--piece', 'bangs', '--hair-method', 'hair_cards', '--json'], { env });
  assert.equal(res.status, 0);

  const ribbonOk = path.join(hairDir, 'ribbon_ok.glb');
  const ribbonBad = path.join(hairDir, 'ribbon_t.glb');
  fs.writeFileSync(ribbonOk, makeCurvedRibbonGlb({ overShared: false }));
  fs.writeFileSync(ribbonBad, makeCurvedRibbonGlb({ overShared: true }));
  const proofs = `${path.join(hairDir, 'p1.png')},${path.join(hairDir, 'p2.png')}`;

  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G1', '--asset-dir', hairDir, '--target', ribbonBad, '--proof', proofs, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /incidence > 2/.test(e)));

  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G1', '--asset-dir', hairDir, '--target', ribbonOk, '--proof', proofs, '--json'], { env });
  assert.equal(res.status, 0);
});

test('hooks: skill-map-reminder PreInvocation protojson contract, skip rules, and token budget', () => {
  const hook = path.join(HOOKS_DIR, 'skill-map-reminder.mjs');
  let res = runNode(hook, [], {
    input: JSON.stringify({ invocationNum: 0, lastUserInput: 'Thiết kế hệ thống chiến đấu mới' })
  });
  assert.equal(res.status, 0);
  const out = JSON.parse(res.stdout);
  assert.deepEqual(Object.keys(out).sort(), ['injectSteps', 'terminationBehavior']);
  assert.equal(out.terminationBehavior, '');
  const msg = out.injectSteps[0].systemMessage.systemMessage;
  assert.ok(msg.includes('Matched Skills & Workflows: [...]'));
  assert.ok(msg.includes('General(') && msg.includes('Roles(') && msg.includes('Workflows('));
  assert.ok(msg.length < 580, `Expected compact <150-token message, got ${msg.length} chars`);

  res = runNode(hook, [], {
    input: JSON.stringify({ invocationNum: 1, lastUserInput: 'Follow-up model call' })
  });
  assert.deepEqual(JSON.parse(res.stdout), {});

  res = runNode(hook, [], {
    input: JSON.stringify({ invocationNum: 0, lastUserInput: 'ROLE: engineer\nTASK: build tool' })
  });
  assert.deepEqual(JSON.parse(res.stdout), {});
});

test('hooks: subagent-dispatch-guard enforces Point 2..5 models, Art floor, skills, and step-gate receipts', t => {
  const ws = makeTempDir('gs-dispatch-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const skillPath = path.join(ws, '.agent', 'skills', 'roles', 'engineer', 'SKILL.md');
  const artSkillPath = path.join(ws, '.agent', 'skills', 'roles', 'art-audio', 'SKILL.md');
  fs.mkdirSync(path.dirname(skillPath), { recursive: true });
  fs.mkdirSync(path.dirname(artSkillPath), { recursive: true });
  fs.writeFileSync(skillPath, '# Eng\n', 'utf8');
  fs.writeFileSync(artSkillPath, '# Art\n', 'utf8');

  const hook = path.join(HOOKS_DIR, 'subagent-dispatch-guard.mjs');
  const invoke = (args, extra = {}) => {
    const res = runNode(hook, [], {
      env: { STUDIO_WORKSPACE: ws },
      input: JSON.stringify({ cwd: ws, toolCall: { name: 'invoke_subagent', args }, ...extra })
    });
    assert.equal(res.status, 0);
    const out = JSON.parse(res.stdout);
    for (const k of Object.keys(out)) assert.ok(['decision', 'reason'].includes(k), `Unexpected key ${k}`);
    return out;
  };
  const makePrompt = ({ role = 'engineer', point = 3, task = 'Write tests', skills = '.agent/skills/roles/engineer/SKILL.md', extra = '' } = {}) =>
    `ROLE: ${role}\nTASK: ${task}\nSKILLS TO READ: ${skills}\nC: 2 | I: 2 | F: 2 | V: 2 | POINT: ${point}\n${extra}`;

  // Utility subagents bypass guard.
  assert.equal(invoke({ TypeName: 'browser', Prompt: 'open localhost' }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'image-generator', Prompt: 'render icon' }).decision, 'allow');

  // Missing or inherit Model denied.
  assert.equal(invoke({ TypeName: 'self', Prompt: makePrompt() }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'inherit', Prompt: makePrompt() }).decision, 'deny');

  // Missing ROLE / vector / POINT / nonexistent skill path denied.
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: 'TASK: x' }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ skills: '.agent/skills/missing.md' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ point: 1 }) }).decision, 'deny');

  // Point 2: research scout allows flash_lite & art keywords with ALLOWED WRITE PATHS: none; worker denies flash_lite.
  assert.equal(invoke({ TypeName: 'research', Model: 'flash_lite', Prompt: makePrompt({ role: 'research', point: 2, task: 'Inspect blender .glb files', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'flash_lite', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'flash', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Helium (High)', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'deny');

  // Point 3: denies flash/medium, allows pro/sonnet/Gemini Neon (High).
  assert.equal(invoke({ TypeName: 'self', Model: 'flash', Prompt: makePrompt({ point: 3 }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (Medium)', Prompt: makePrompt({ point: 3 }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ point: 3 }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (High)', Prompt: makePrompt({ point: 3 }) }).decision, 'allow');

  // Point 4 & Art/3D Floor: even declared POINT 2 on blender/art-audio denies sonnet/flash and requires top tier.
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ role: 'art-audio', point: 2, skills: '.agent/skills/roles/art-audio/SKILL.md' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ role: 'engineer', point: 3, task: 'Fix stylized-hair mesh .glb export' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ role: 'engineer', point: 5 }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'opus', Prompt: makePrompt({ role: 'qa', point: 4 }) }).decision, 'allow');

  // Step-gate receipt enforcement on ASSET_DIR + STEP_GATE.
  const assetDir = path.join(ws, 'assets_source', 'weapons', 'axe_01');
  fs.mkdirSync(assetDir, { recursive: true });
  const rPath = getStepGateReceiptPath(ws, assetDir);
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: `ASSET_DIR: ${assetDir}\nSTEP_GATE: G1` }) }).decision, 'deny');

  fs.mkdirSync(path.dirname(rPath), { recursive: true });
  fs.writeFileSync(rPath, JSON.stringify({ gates: { G0: { status: 'PASS' } } }), 'utf8');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: `ASSET_DIR: ${assetDir}\nSTEP_GATE: G1` }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: `ASSET_DIR: ${assetDir}\nSTEP_GATE: G3` }) }).decision, 'deny');

  fs.writeFileSync(rPath, JSON.stringify({ gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' }, G2: { status: 'PASS' } } }), 'utf8');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: `ASSET_DIR: ${assetDir}\nSTEP_GATE: G3` }) }).decision, 'allow');
});

test('hooks: art-step-guard, write-guard extensions, sync-guard ITERATING strikes, dept-gate art-audio, and hooks.json', t => {
  const ws = makeTempDir('gs-art-hooks-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws };

  const artGuard = path.join(HOOKS_DIR, 'art-step-guard.mjs');
  const writeGuard = path.join(HOOKS_DIR, 'write-guard.mjs');
  const syncGuard = path.join(HOOKS_DIR, 'sync-guard.mjs');

  const runArtGuard = args => {
    const res = runNode(artGuard, [], { env, input: JSON.stringify({ cwd: ws, toolCall: { args } }) });
    assert.equal(res.status, 0);
    return JSON.parse(res.stdout);
  };

  // Working folders & non-art paths always allowed.
  assert.equal(runArtGuard({ Path: 'src/combat.js' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/parts/blade.glb' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/qc_evidence/blade.md' }).decision, 'allow');

  // Assembled/showcase blocked before G0 & G1 PASS, both write_file and run_command.
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/assembled/sword.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ CommandLine: 'blender -b --python make.py -- --out assets_source/weapons/sword/showcase/hero.png' }).decision, 'deny');
  assert.equal(runArtGuard({ CommandLine: 'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/sword' }).decision, 'allow');

  // Active Artist-lab asset with qc_evidence/ blocked until G0 & G1 PASS.
  const labHair = path.join(ws, 'Artist-lab', 'demo_hair');
  fs.mkdirSync(path.join(labHair, 'qc_evidence'), { recursive: true });
  assert.equal(runArtGuard({ Path: 'Artist-lab/demo_hair/showcase/preview.png' }).decision, 'deny');
  const labReceipt = getStepGateReceiptPath(ws, labHair);
  fs.mkdirSync(path.dirname(labReceipt), { recursive: true });
  fs.writeFileSync(labReceipt, JSON.stringify({ assetDir: labHair, slug: getStepGateSlug(ws, labHair), status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(runArtGuard({ Path: 'Artist-lab/demo_hair/showcase/preview.png' }).decision, 'allow');

  // Legacy Osterra-Artist-Workflow-Lab fixture without receipt stays exempt.
  assert.equal(runArtGuard({ Path: 'Artist-lab/Osterra-Artist-Workflow-Lab/_smoke_outputs/bench_05/assembled/x.glb' }).decision, 'allow');

  // Unlock once G0 & G1 PASS.
  const swordDir = path.join(ws, 'assets_source', 'weapons', 'sword');
  const rPath = getStepGateReceiptPath(ws, swordDir);
  fs.mkdirSync(path.dirname(rPath), { recursive: true });
  fs.writeFileSync(rPath, JSON.stringify({ assetDir: swordDir, slug: getStepGateSlug(ws, swordDir), status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/assembled/sword.glb' }).decision, 'allow');

  // Write-guard extended architect & art-audio scopes.
  const runWriteGuard = (role, filePath) => {
    const res = runNode(writeGuard, [], {
      input: JSON.stringify({ cwd: ws, lastUserInput: `ROLE: ${role}`, toolCall: { args: { Path: filePath } } })
    });
    return JSON.parse(res.stdout).decision;
  };
  assert.equal(runWriteGuard('architect', '.agent/PREFLIGHT.md'), 'allow');
  assert.equal(runWriteGuard('architect', '.agent/skills/general/sync/SKILL.md'), 'allow');
  assert.equal(runWriteGuard('architect', 'GEMINI.md'), 'allow');
  assert.equal(runWriteGuard('architect', 'Artist-lab/skills-lab/anime-character-3d/SKILL.md'), 'allow');
  assert.equal(runWriteGuard('architect', 'src/main.js'), 'deny');
  assert.equal(runWriteGuard('art-audio', 'Artist-lab/Weapons/gen.py'), 'allow');
  assert.equal(runWriteGuard('art-audio', 'documents/Artist-lab/plan.md'), 'allow');
  assert.equal(runWriteGuard('art-audio', 'src/main.js'), 'deny');

  // Sync-guard catches recent ITERATING step-gate receipt for 2 strikes, bypasses on '?' or worker role.
  fs.writeFileSync(rPath, JSON.stringify({
    assetDir: swordDir,
    slug: getStepGateSlug(ws, swordDir),
    status: 'ITERATING',
    updatedAt: new Date().toISOString(),
    gates: { G0: { status: 'PASS' }, G1: { status: 'ITERATING' } }
  }), 'utf8');
  let res = runNode(syncGuard, [], { env, input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastResponse: 'Do we keep this version?' }) });
  assert.equal(JSON.parse(res.stdout).decision, 'allow');
  res = runNode(syncGuard, [], { env, input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastUserInput: 'ROLE: art-audio', lastResponse: 'Iterating.' }) });
  assert.equal(JSON.parse(res.stdout).decision, 'allow');
  for (let strike = 1; strike <= 3; strike++) {
    res = runNode(syncGuard, [], { env, input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastResponse: 'Done.' }) });
    assert.equal(JSON.parse(res.stdout).decision, strike < 3 ? 'continue' : 'allow');
  }

  // dept-gate art-audio checks runtime qc_evidence leak, touched qc_evidence validation, and step-gate receipt status.
  const proj = path.join(ws, 'Projects', 'demo');
  fs.mkdirSync(path.join(proj, 'assets', 'qc_evidence'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'assets_source', 'weapons', 'lance', 'qc_evidence'), { recursive: true });
  const handoff = path.join(ws, 'handoff.md');
  fs.writeFileSync(handoff, 'Status: VERIFIED\nEvidence: [confirmed] assets_source/weapons/lance/qc_evidence/p.md\nMeasurements: (none)\nNotes / Risks: ok.\n', 'utf8');
  fs.writeFileSync(path.join(proj, 'assets', 'qc_evidence', 'leak.md'), 'leak', 'utf8');
  writeQcPair(path.join(proj, 'assets_source', 'weapons', 'lance', 'qc_evidence'), 'p', { lines: ['Kết luận: ĐÚNG', 'Vì sao: ngắn'] });

  const lanceDir = path.join(proj, 'assets_source', 'weapons', 'lance');
  const lanceReceipt = getStepGateReceiptPath(ws, lanceDir);
  fs.mkdirSync(path.dirname(lanceReceipt), { recursive: true });
  fs.writeFileSync(lanceReceipt, JSON.stringify({ gates: { G0: { status: 'BLOCKED_NEEDS_SPLITTING' } } }), 'utf8');

  res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
    '--role', 'art-audio', '--project', proj, '--handoff', handoff,
    '--touched', 'assets_source/weapons/lance/qc_evidence/p.md', '--json'
  ], { env });
  assert.equal(res.status, 1);
  const dgOut = JSON.parse(res.stdout);
  assert.ok(dgOut.errors.some(e => /Leaked temporary qc_evidence/.test(e)));
  assert.ok(dgOut.errors.some(e => /5-10 non-empty lines/.test(e)));
  assert.ok(dgOut.errors.some(e => /BLOCKED_NEEDS_SPLITTING/.test(e)));

  // Fix all three issues -> dept-gate passes.
  fs.rmSync(path.join(proj, 'assets', 'qc_evidence'), { recursive: true, force: true });
  writeQcPair(path.join(proj, 'assets_source', 'weapons', 'lance', 'qc_evidence'), 'p');
  fs.writeFileSync(lanceReceipt, JSON.stringify({ gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
    '--role', 'art-audio', '--project', proj, '--handoff', handoff,
    '--touched', 'assets_source/weapons/lance/qc_evidence/p.md', '--json'
  ], { env });
  assert.equal(res.status, 0);

  // Verify hooks.json registers all required hooks and scripts exist.
  const hooksCfg = JSON.parse(fs.readFileSync(path.join(WORKSPACE_ROOT, '.agent', 'hooks.json'), 'utf8'));
  for (const name of ['studio-board-pulse', 'studio-skill-map-reminder', 'subagent-point-dispatch-guard', 'art-sequential-step-guard', 'department-write-guard', 'full-chain-sync-guard']) {
    assert.ok(hooksCfg[name] && hooksCfg[name].enabled === true, `Missing enabled hook ${name}`);
  }
  assert.ok(Array.isArray(hooksCfg['studio-skill-map-reminder'].PreInvocation));
  assert.equal(hooksCfg['subagent-point-dispatch-guard'].PreToolUse[0].matcher, 'invoke_subagent');
  assert.match(hooksCfg['art-sequential-step-guard'].PreToolUse[0].matcher, /run_command/);
  for (const rel of ['skill-map-reminder.mjs', 'subagent-dispatch-guard.mjs', 'art-step-guard.mjs', 'write-guard.mjs', 'sync-guard.mjs', 'board-pulse.mjs']) {
    assert.equal(fs.existsSync(path.join(HOOKS_DIR, rel)), true, `Missing hook script ${rel}`);
  }
});
