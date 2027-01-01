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
  getPlanCouncilReceiptPath,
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

function makeSolidGlb({
  depth = 10,
  tip = 2,
  withUv = false,
  withMat = false,
  assignMat = true,
  uvType = 'VEC2',
  uvCountDelta = 0,
  uvOutOfBounds = false,
  emptyScene = false,
  diamondSection = false,
  dropLastTri = false,
  flatZ = false,
  degenerate = false,
  addTBranch = false
} = {}) {
  const contour = diamondSection
    ? [[-1, 0], [0, -1], [1, 0], [0, 1]]
    : [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const bot = contour.map(([x, z]) => [x * 0.01, 0, flatZ ? 0 : (z * depth) / 2000]);
  const top = contour.map(([x, z]) => [x * 0.01, 0.03, flatZ ? 0 : (z * tip) / 2000]);
  const positions = [];
  const uvs = [];
  const indices = [];

  const pushQuad = (qPts, cellIdx, altDiag = false) => {
    const col = cellIdx % 3;
    const row = Math.floor(cellIdx / 3);
    const u0 = col / 3 + 0.03;
    const u1 = (col + 1) / 3 - 0.03;
    const v0 = row / 2 + 0.03;
    const v1 = (row + 1) / 2 - 0.03;
    const quadUvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const base = positions.length / 3;
    for (let i = 0; i < 4; i++) {
      positions.push(...qPts[i]);
      uvs.push(quadUvs[i][0], quadUvs[i][1]);
      if (uvType === 'VEC3') uvs.push(0);
    }
    if (altDiag) indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    else indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  pushQuad([bot[0], bot[1], bot[2], bot[3]], 0);
  pushQuad([top[0], top[3], top[2], top[1]], 1);
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    pushQuad([bot[next], bot[i], top[i], top[next]], 2 + i, diamondSection && (i % 2 === 1));
  }
  if (addTBranch) {
    const base = positions.length / 3;
    positions.push(0.02, 0.03, 0.005);
    uvs.push(0.5, 0.5);
    if (uvType === 'VEC3') uvs.push(0);
    indices.push(0, 1, base);
  }
  if (dropLastTri) indices.splice(-3, 3);
  if (degenerate) indices.push(0, 0, 1);

  const posBuf = Buffer.from(new Float32Array(positions).buffer);
  const uvBuf = withUv ? Buffer.from(new Float32Array(uvs).buffer) : Buffer.alloc(0);
  const idxBuf = Buffer.from(indices);
  const bin = Buffer.concat([posBuf, uvBuf, idxBuf]);
  const bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: posBuf.length }];
  const accessors = [{ bufferView: 0, type: 'VEC3', componentType: 5126, count: positions.length / 3 }];
  const attributes = { POSITION: 0 };
  let offset = posBuf.length;
  if (withUv) {
    const compPerUv = uvType === 'VEC3' ? 3 : 2;
    const uvCount = Math.max(1, (uvs.length / compPerUv) + uvCountDelta);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: uvOutOfBounds ? 4 : uvBuf.length });
    accessors.push({ bufferView: bufferViews.length - 1, type: uvType, componentType: 5126, count: uvCount });
    attributes.TEXCOORD_0 = accessors.length - 1;
    offset += uvBuf.length;
  }
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: idxBuf.length });
  accessors.push({ bufferView: bufferViews.length - 1, type: 'SCALAR', componentType: 5121, count: indices.length });
  const prim = { attributes, indices: accessors.length - 1 };
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: emptyScene ? [] : [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [prim] }],
    bufferViews,
    accessors
  };
  if (withMat) {
    doc.materials = [{ name: 'NPR_Mat', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1] } }];
    if (assignMat) prim.material = 0;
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

function makeAlphaPng(width, height, { transparentRows = 8, fill = 90 } = {}) {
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
  ihdr[9] = 6;
  const rowBytes = 1 + width * 4;
  const pixels = Buffer.alloc(height * rowBytes, 0);
  for (let y = 0; y < height; y++) {
    pixels[y * rowBytes] = 0;
    if (y >= transparentRows) {
      for (let x = 0; x < width; x++) {
        const p = y * rowBytes + 1 + x * 4;
        pixels[p] = fill;
        pixels[p + 1] = fill;
        pixels[p + 2] = fill;
        pixels[p + 3] = 255;
      }
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function stampArtQaProvenance(ws, qaConvId, filePath) {
  const res = runNode(path.join(HOOKS_DIR, 'write-guard.mjs'), [], {
    env: { STUDIO_WORKSPACE: ws },
    input: JSON.stringify({
      cwd: ws,
      conversationId: qaConvId,
      lastUserInput: 'ROLE: art-qa\nTASK: visual audit',
      toolCall: { args: { Path: filePath } }
    })
  });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).decision, 'allow');
}

let qaConvCounter = 0;
function prepareDualTrackBundle({
  ws,
  assetDir,
  piece,
  gate,
  mode = '3d',
  workflow = 'modular-3d',
  targetPath,
  qcStem,
  verdict = 'PASS',
  extraSubmission = {}
}) {
  const proofDir = path.join(assetDir, 'proof');
  const qcDir = path.join(assetDir, 'qc_evidence');
  fs.mkdirSync(proofDir, { recursive: true });
  fs.mkdirSync(qcDir, { recursive: true });

  const tag = `${piece}_${gate.toLowerCase()}_${++qaConvCounter}`;
  const qaConvId = `qa-conv-${tag}`;
  const targetSha = sha256File(targetPath);
  const relTarget = path.relative(assetDir, targetPath).replace(/\\/g, '/');

  let submission;
  if (mode === '2d') {
    const vis = path.join(proofDir, `${tag}_vis.png`);
    const c1 = path.join(proofDir, `${tag}_c1.png`);
    const c2 = path.join(proofDir, `${tag}_c2.png`);
    fs.writeFileSync(vis, makePng(512, 256, { alpha: true, fill: (qaConvCounter * 7 + 11) % 200 }));
    fs.writeFileSync(c1, makePng(256, 256, { alpha: true, fill: (qaConvCounter * 7 + 21) % 200 }));
    fs.writeFileSync(c2, makePng(256, 256, { alpha: true, fill: (qaConvCounter * 7 + 31) % 200 }));
    submission = {
      gate,
      workflow,
      mode: '2d',
      piece,
      target_path: relTarget,
      target_sha256: targetSha,
      visual_sheets: [path.relative(assetDir, vis).replace(/\\/g, '/')],
      macro_crops: [c1, c2].map(p => path.relative(assetDir, p).replace(/\\/g, '/')),
      ...extraSubmission
    };
  } else {
    const vis = path.join(proofDir, `${tag}_vis.jpg`);
    const wire = path.join(proofDir, `${tag}_wire.jpg`);
    const matcap = path.join(proofDir, `${tag}_matcap.jpg`);
    const uvSheet = path.join(proofDir, `${tag}_uv.jpg`);
    const flatId = path.join(proofDir, `${tag}_flat.png`);
    const crops = [1, 2, 3].map(i => path.join(proofDir, `${tag}_c${i}.jpg`));
    fs.writeFileSync(vis, makeJpeg(1280 + qaConvCounter, 960));
    fs.writeFileSync(wire, makeJpeg(1281 + qaConvCounter, 960));
    fs.writeFileSync(matcap, makeJpeg(1282 + qaConvCounter, 960));
    fs.writeFileSync(uvSheet, makeJpeg(1283 + qaConvCounter, 960));
    fs.writeFileSync(flatId, makeAlphaPng(64, 64, { transparentRows: 16, fill: (qaConvCounter * 11 + 40) % 200 }));
    crops.forEach((p, idx) => fs.writeFileSync(p, makeJpeg(384 + idx + qaConvCounter, 384)));
    submission = {
      gate,
      workflow,
      mode: '3d',
      piece,
      target_path: relTarget,
      target_sha256: targetSha,
      visual_sheets: [path.relative(assetDir, vis).replace(/\\/g, '/')],
      macro_crops: crops.map(p => path.relative(assetDir, p).replace(/\\/g, '/')),
      wireframe_sheet: path.relative(assetDir, wire).replace(/\\/g, '/'),
      matcap_orientation_sheet: path.relative(assetDir, matcap).replace(/\\/g, '/'),
      flat_id_alpha: path.relative(assetDir, flatId).replace(/\\/g, '/'),
      ...(gate === 'G2' || gate === 'G3' ? { uv_checker_sheet: path.relative(assetDir, uvSheet).replace(/\\/g, '/') } : {}),
      ...extraSubmission
    };
  }

  const subPath = path.join(proofDir, `${piece}_${gate.toLowerCase()}_submission.json`);
  fs.writeFileSync(subPath, JSON.stringify(submission, null, 2), 'utf8');

  const stem = qcStem || `${piece}_${gate.toLowerCase()}`;
  const mdLines = verdict === 'PASS'
    ? [
        `# QC ${stem}`,
        '- Kết luận: ĐÚNG',
        '- Điểm khớp: Track A 97.0% | Track B 97.0%',
        '- Vì sao đúng: Khối sạch, đúng tỷ lệ và đạt kiểm toán kép.',
        '- Bước tiếp: CHỜ DUYỆT để chuyển cổng kế tiếp.',
        '- Ghi chú: Đã soi ảnh đa góc và crop 1:1.'
      ]
    : [
        `# QC ${stem}`,
        `- Kết luận: ${verdict === 'FAIL' ? 'SAI' : 'CẦN CHỈNH'}`,
        '- Điểm khớp: Track A 85.0% | Track B 80.0%',
        '- Vì sao sai: Phát hiện lệch hình khối cần dựng lại.',
        '- Trace gốc lỗi: [CAGE_TOPOLOGY] Chưa đạt độ mượt bề mặt.',
        '- Giải pháp Delta: Chỉnh lại control cage và xuất lại.'
      ];
  const pair = writeQcPair(qcDir, stem, { lines: mdLines });
  const qaJsonPath = path.join(qcDir, `${stem}.qa.json`);
  const qaPayload = verdict === 'PASS'
    ? {
        verdict: 'PASS',
        gate,
        target_sha256: targetSha,
        track_a: { rubric_pct: 97, subscores: { silhouette_proportion: 34, macro_detail_apertures: 34, color_shading: 29 } },
        track_b: { rubric_pct: 97, subscores: { wireframe_edge_loop: 34, specular_surface_continuity: 34, orientation_uv_socket: 29 } },
        hard_vetoes: []
      }
    : {
        verdict: verdict === 'FAIL' ? 'FAIL' : 'NEEDS_REVISION',
        gate,
        target_sha256: targetSha,
        track_a: { rubric_pct: 85, subscores: { silhouette_proportion: 30, macro_detail_apertures: 30, color_shading: 25 } },
        track_b: { rubric_pct: 80, subscores: { wireframe_edge_loop: 28, specular_surface_continuity: 27, orientation_uv_socket: 25 } },
        fault_traces: [{ layer: 'CAGE_TOPOLOGY', cause: 'Test failure trace', optimization_fix: 'Rebuild cage cleanly' }]
      };
  fs.writeFileSync(qaJsonPath, JSON.stringify(qaPayload, null, 2), 'utf8');

  stampArtQaProvenance(ws, qaConvId, pair.mdPath);
  stampArtQaProvenance(ws, qaConvId, qaJsonPath);
  return { subPath, qaJsonPath, mdPath: pair.mdPath, imgPath: pair.imgPath, qaConvId };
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
      'Chỉnh sửa: Làm mềm đường sống mũi.',
      'Ghi chú: Đổi sang SubD vòng sau.'
    ]
  });
  const revRes = validateQcPair(needsRev.mdPath);
  assert.equal(revRes.ok, true, JSON.stringify(revRes.errors));
  assert.equal(revRes.verdict, 'NEEDS_REVISION');

  // R1-02: reject Vietnamese negation prefixes, diacritic collisions, bare chinh, and merged lines.
  for (const [stem, verdictLine] of [
    ['neg_khong', 'Kết luận: KHÔNG ĐÚNG'],
    ['neg_chua', 'Kết luận: CHƯA ĐÚNG'],
    ['neg_khong_ascii', 'Ket luan: KHONG DUNG'],
    ['neg_chua_ascii', 'Ket luan: CHUA DUNG'],
    ['neg_not', 'Kết luận: NOT ĐÚNG'],
    ['col_dung_build', 'Kết luận: dựng khối sơ bộ'],
    ['col_dung_use', 'Kết luận: dùng tạm mesh này'],
    ['col_dung_stand', 'Kết luận: đứng dáng ổn'],
    ['col_lower_ascii', 'Ket luan: dung'],
    ['col_mixed_accent', 'Kết luận: DUNG'],
    ['col_dung_sai', 'Ket luan: DUNG SAI']
  ]) {
    const bad = writeQcPair(qcDir, stem, { verdictLine });
    const badRes = validateQcPair(bad.mdPath);
    assert.equal(badRes.ok, false, `Expected ${stem} (${verdictLine}) to fail`);
    assert.notEqual(badRes.verdict, 'PASS', `Expected ${stem} not to resolve as PASS`);
  }

  const asciiPass = writeQcPair(qcDir, 'ascii_pass', {
    lines: [
      '# QC ascii_pass',
      'Ket luan: DUNG (khop ty le)',
      'Ly do: Khoi kin sach khong loi bien.',
      'Ghi chu: Da kiem anh da goc.',
      'Buoc tiep: CHO DUYET sang buoc ke tiep.'
    ]
  });
  assert.equal(validateQcPair(asciiPass.mdPath).ok, true);
  assert.equal(validateQcPair(asciiPass.mdPath).verdict, 'PASS');

  const mergedReasonAndNext = writeQcPair(qcDir, 'merged_line', {
    lines: [
      '# QC merged',
      'Kết luận: ĐÚNG',
      'Vì sao: tỷ lệ chính xác, bước tiếp CHỜ DUYỆT.',
      'Góc chính diện: đạt chuẩn hình chiếu.',
      'Ghi chú: Đã chụp clay 2 góc.'
    ]
  });
  assert.equal(validateQcPair(mergedReasonAndNext.mdPath).ok, false);

  const bareChinhOnly = writeQcPair(qcDir, 'bare_chinh', {
    lines: [
      '# QC bare chinh',
      'Kết luận: ĐÚNG',
      'Vì sao: Đường viền sạch.',
      'Mặt chính diện: Khớp hình chiếu trước.',
      'Ghi chú: Ảnh clay đủ sáng.'
    ]
  });
  assert.equal(validateQcPair(bareChinhOnly.mdPath).ok, false);

  const standaloneWait = writeQcPair(qcDir, 'wait_approval', {
    lines: [
      '# QC wait',
      'Kết luận: **đúng**',
      'Lý do: Đạt mọi góc chiếu.',
      'CHỜ DUYỆT',
      'Ghi chú: Đã chụp 2 góc.'
    ]
  });
  assert.equal(validateQcPair(standaloneWait.mdPath).ok, true);
  assert.equal(validateQcPair(standaloneWait.mdPath).verdict, 'PASS');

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

  const twelveLines = writeQcPair(qcDir, 'twelve', {
    lines: Array.from({ length: 12 }, (_, i) => {
      if (i === 0) return 'Kết luận: ĐÚNG';
      if (i === 1) return '- Điểm khớp: Track A 97% | Track B 97%';
      if (i === 2) return 'Vì sao: Ổn';
      if (i === 3) return '- Giải trình góc nhìn: Lỗ mở thông suốt trên Flat-ID.';
      if (i === 4) return '- Trace gốc lỗi: Không phát sinh lỗi.';
      if (i === 5) return 'Bước tiếp: CHỜ DUYỆT';
      return `Dòng ${i + 1}`;
    })
  });
  const twelveRes = validateQcPair(twelveLines.mdPath);
  assert.equal(twelveRes.ok, true, JSON.stringify(twelveRes.errors));
  assert.equal(twelveRes.hasMatchScoreLine, true);
  assert.equal(twelveRes.hasOcclusionLine, true);
  assert.equal(twelveRes.hasFaultTraceLine, true);

  const tooLong = writeQcPair(qcDir, 'long', {
    lines: Array.from({ length: 13 }, (_, i) => i === 0 ? 'Kết luận: ĐÚNG' : i === 1 ? 'Vì sao: Ổn' : i === 2 ? 'Bước tiếp: CHỜ DUYỆT' : `Dòng ${i + 1}`)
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

  // 2. G0 blocks when no RGBA parts exist (even with root anchor, qc_evidence, or proof RGBA).
  fs.writeFileSync(path.join(assetDir, '00_face_front_anchor.png'), makePng(64, 64, { alpha: true, fill: 30 }));
  fs.writeFileSync(path.join(assetDir, 'proof', 'p1.png'), makePng(64, 64, { alpha: true, fill: 10 }));
  fs.writeFileSync(path.join(assetDir, 'proof', 'p2.png'), makePng(64, 64, { alpha: true, fill: 20 }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 1);
  const g0Blocked = JSON.parse(res.stdout);
  assert.equal(g0Blocked.status, 'BLOCKED_NEEDS_SPLITTING');
  assert.match(g0Blocked.errors[0], /local segmentation\/diffusion pipeline or image-generator/i);
  assert.equal(g0Blocked.errors[0].toLowerCase().includes('comfy' + 'ui'), false);

  // R1-04(c): G4 prune-qc refuses when G0 is BLOCKED_NEEDS_SPLITTING.
  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /BLOCKED_NEEDS_SPLITTING/.test(e)));

  // 3. G1 cannot bypass blocked G0.
  const solidPath = path.join(assetDir, 'blade.glb');
  fs.writeFileSync(solidPath, makeSolidGlb({ depth: 10, tip: 2, withUv: true, withMat: true }));
  const g1Bundle0 = prepareDualTrackBundle({ ws, assetDir, piece: 'blade', gate: 'G1', targetPath: solidPath, qcStem: 'blade_g1' });
  const qcOk = { mdPath: g1Bundle0.mdPath, imgPath: g1Bundle0.imgPath };
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'blade',
    '--target', solidPath, '--proof', `${path.join(assetDir, 'proof', 'p1.png')},${path.join(assetDir, 'proof', 'p2.png')}`,
    '--qc-pair', qcOk.mdPath, '--submission', g1Bundle0.subPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.match(JSON.parse(res.stdout).errors[0], /G0\.status === 'PASS'/);

  // 4. Add RGBA part -> G0 PASS (but G4 still refuses before any G1..G3 PASS).
  fs.mkdirSync(path.join(assetDir, '2d', 'parts'), { recursive: true });
  fs.writeFileSync(path.join(assetDir, '2d', 'parts', 'blade.png'), makePng(64, 64, { alpha: true, fill: 80 }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G0', '--asset-dir', assetDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /Zero G1\.\.G3/.test(e)));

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
  assert.equal(out.status, 'BLOCKED_NEEDS_RESEARCH');
  assert.ok(out.errors.some(e => /non-manifold/i.test(e)));

  // Unlock research before attempt 3 so Andon threshold at attempt 3 can be verified.
  const guideFile = path.join(assetDir, 'guide.md');
  fs.writeFileSync(guideFile, '# Guide v1\nUpdated after G1 research.\n', 'utf8');
  res = runNode(stepGate, ['unlock-research', '--asset-dir', assetDir, '--piece', 'blade', '--gate', 'G1', '--guide-ref', guideFile, '--hypothesis', 'Seal open boundary loop before export', '--json'], { env });
  assert.equal(res.status, 0, res.stdout);

  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', degenPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.attempts, 3);
  assert.equal(out.andonRecommended, true);
  assert.ok(out.errors.some(e => /degenerate/i.test(e)));

  // R1-04(c): G4 prune-qc refuses while receipt status is ITERATING and preserves qc_evidence.
  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 1);
  assert.equal(fs.existsSync(qcOk.mdPath), true);

  // R1-05: G1 rejects empty active scene even when unreachable mesh exists.
  const emptyScenePath = path.join(assetDir, 'empty_scene.glb');
  fs.writeFileSync(emptyScenePath, makeSolidGlb({ withUv: true, withMat: true, emptyScene: true }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', emptyScenePath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /0 reachable mesh/i.test(e)));

  // R1-05: G1 optional --graph enforces section and edge contracts on a single piece before siblings exist.
  const earlyGraphPath = path.join(assetDir, 'early_graph.json');
  fs.writeFileSync(earlyGraphPath, JSON.stringify({
    asset_id: 'blade_01',
    category: 'weapons',
    mode: '3d',
    parts: [
      {
        part_id: 'blade',
        role: 'plate',
        source: 'blade.glb',
        edge: 'both',
        thickness_profile: [0, 0.5, 1].map(p => ({ position: p, width_mm: 20, thickness_mm: 10 - p * 8, profile: 'diamond' }))
      },
      {
        part_id: 'guard',
        role: 'guard',
        source: 'guard_not_built_yet.glb',
        thickness_profile: [0, 0.5, 1].map(p => ({ position: p, width_mm: 20, thickness_mm: 11 - p * 8, profile: 'rect' }))
      }
    ],
    modules: [{ module_id: 'full', parts: ['blade', 'guard'] }]
  }), 'utf8');
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath, '--graph', earlyGraphPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /edge ratio/i.test(e)));

  const wrongThickPath = path.join(assetDir, 'blade_thick.glb');
  fs.writeFileSync(wrongThickPath, makeSolidGlb({ depth: 20, tip: 4, withUv: true, withMat: true, diamondSection: true }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', wrongThickPath, '--graph', earlyGraphPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /thickness_mm/i.test(e)));

  const diamondBladePath = path.join(assetDir, 'blade_diamond.glb');
  fs.writeFileSync(diamondBladePath, makeSolidGlb({ depth: 10, tip: 2, withUv: true, withMat: true, diamondSection: true }));
  const g1Diamond = prepareDualTrackBundle({ ws, assetDir, piece: 'blade', gate: 'G1', targetPath: diamondBladePath, qcStem: 'blade_g1' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', diamondBladePath, '--graph', earlyGraphPath, '--proof', proofCsv, '--submission', g1Diamond.subPath, '--json'], { env });
  assert.equal(res.status, 0, JSON.stringify(res.stdout));

  // 6. Valid solid with QC verdict SAI writes ITERATING; then free solution switch + replay check -> G1 PASS.
  const qcFail = prepareDualTrackBundle({ ws, assetDir, piece: 'blade', gate: 'G1', targetPath: solidPath, qcStem: 'blade_fail', verdict: 'FAIL' });
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath,
    '--proof', proofCsv, '--qc-pair', qcFail.mdPath, '--submission', qcFail.subPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.equal(out.status, 'ITERATING');
  assert.ok(out.attempts >= 4);
  assert.equal(out.andonRecommended, true);
  fs.rmSync(qcFail.mdPath);
  fs.rmSync(qcFail.imgPath);
  fs.rmSync(qcFail.qaJsonPath);

  const g1Solid = prepareDualTrackBundle({ ws, assetDir, piece: 'blade', gate: 'G1', targetPath: solidPath, qcStem: 'blade_g1' });
  const replayA = path.join(assetDir, 'replay_a.glb');
  const replayB = path.join(assetDir, 'replay_b.glb');
  fs.writeFileSync(replayA, fs.readFileSync(solidPath));
  fs.writeFileSync(replayB, makeSolidGlb({ depth: 12, tip: 3 }));
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath,
    '--proof', proofCsv, '--replay-a', replayA, '--replay-b', replayB, '--submission', g1Solid.subPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /Replay determinism/i.test(e)));

  fs.writeFileSync(replayB, fs.readFileSync(solidPath));
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--target', solidPath,
    '--proof', proofCsv, '--replay-a', replayA, '--replay-b', replayB, '--submission', g1Solid.subPath, '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  // 7. G2 rejects empty scenes, missing/bad TEXCOORD_0, and unassigned materials; passes with VEC2 UV + assigned material.
  const noUvPath = path.join(assetDir, 'no_uv.glb');
  fs.writeFileSync(noUvPath, makeSolidGlb({ withUv: false, withMat: false }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--target', noUvPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  out = JSON.parse(res.stdout);
  assert.ok(out.errors.some(e => /TEXCOORD_0/.test(e)));
  assert.ok(out.errors.some(e => /material/i.test(e)));

  for (const [fname, glbOpts, errRe] of [
    ['g2_empty_scene.glb', { withUv: true, withMat: true, emptyScene: true }, /0 reachable mesh/i],
    ['g2_unassigned_mat.glb', { withUv: true, withMat: true, assignMat: false }, /missing valid material index/i],
    ['g2_vec3_uv.glb', { withUv: true, withMat: true, uvType: 'VEC3' }, /expected VEC2/i],
    ['g2_count_uv.glb', { withUv: true, withMat: true, uvCountDelta: -2 }, /does not match POSITION count/i],
    ['g2_oob_uv.glb', { withUv: true, withMat: true, uvOutOfBounds: true }, /bounds outside bufferView/i]
  ]) {
    const fpath = path.join(assetDir, fname);
    fs.writeFileSync(fpath, makeSolidGlb(glbOpts));
    res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--target', fpath, '--proof', proofCsv, '--json'], { env });
    assert.equal(res.status, 1, `Expected G2 failure for ${fname}`);
    const g2Out = JSON.parse(res.stdout);
    assert.ok(g2Out.errors.some(e => errRe.test(e)), `Expected ${errRe} for ${fname}: ${res.stdout}`);
    if (g2Out.status === 'BLOCKED_NEEDS_RESEARCH') {
      fs.writeFileSync(guideFile, `# Guide G2 unlock ${fname}\n`, 'utf8');
      const uRes = runNode(stepGate, ['unlock-research', '--asset-dir', assetDir, '--piece', 'blade', '--gate', 'G2', '--guide-ref', guideFile, '--hypothesis', 'Fix G2 UV/material export', '--json'], { env });
      assert.equal(uRes.status, 0, uRes.stdout);
    }
  }

  const g2Solid = prepareDualTrackBundle({ ws, assetDir, piece: 'blade', gate: 'G2', targetPath: solidPath, qcStem: 'blade_g1' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--target', solidPath, '--proof', proofCsv, '--submission', g2Solid.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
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

  // R1-04(b): G3 without --graph or --single-piece-delivery fails, and unknown --piece fails.
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir,
    '--reopen-report', reopenPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /--graph.*--single-piece-delivery/.test(e)));

  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir,
    '--single-piece-delivery', '--piece', 'unverified_piece', '--reopen-report', reopenPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  const g3UnvOut = JSON.parse(res.stdout);
  assert.ok(g3UnvOut.errors.some(e => /unverified_piece/.test(e)));
  if (g3UnvOut.status === 'BLOCKED_NEEDS_RESEARCH') {
    fs.writeFileSync(guideFile, '# Guide G3 unlock\n', 'utf8');
    const uRes = runNode(stepGate, ['unlock-research', '--asset-dir', assetDir, '--gate', 'G3', '--guide-ref', guideFile, '--hypothesis', 'Fix G3 piece verification', '--json'], { env });
    assert.equal(uRes.status, 0, uRes.stdout);
  }

  // R1-08: G3 accepts standard mesh audit reopen schema and rejects non-manifold or zero-material audits.
  const auditReopenOk = path.join(assetDir, 'audit_reopen_ok.json');
  const auditReopenBadNm = path.join(assetDir, 'audit_reopen_nm.json');
  const auditReopenBadMat = path.join(assetDir, 'audit_reopen_mat.json');
  fs.writeFileSync(auditReopenOk, JSON.stringify({ tris: 420, non_manifold_edges: 0, material_count: 2, budget_mode: 'report', mesh_budget_ok: null }));
  fs.writeFileSync(auditReopenBadNm, JSON.stringify({ tris: 420, non_manifold_edges: 2, material_count: 2 }));
  fs.writeFileSync(auditReopenBadMat, JSON.stringify({ tris: 420, non_manifold_edges: 0, material_count: 0 }));

  const g3Solid = prepareDualTrackBundle({ ws, assetDir, piece: 'blade', gate: 'G3', targetPath: solidPath, qcStem: 'blade_g1' });
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir, '--single-piece-delivery',
    '--reopen-report', auditReopenBadNm, '--submission', g3Solid.subPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir, '--single-piece-delivery',
    '--reopen-report', auditReopenBadMat, '--submission', g3Solid.subPath, '--json'
  ], { env });
  assert.equal(res.status, 1);
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir, '--single-piece-delivery',
    '--reopen-report', auditReopenOk, '--submission', g3Solid.subPath, '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);

  // R1-04(b): G2 and G3 both block if G0 is not PASS.
  const rFile = getStepGateReceiptPath(ws, assetDir);
  const savedReceipt = fs.readFileSync(rFile, 'utf8');
  const tampered = JSON.parse(savedReceipt);
  tampered.gates.G0.status = 'BLOCKED_NEEDS_SPLITTING';
  fs.writeFileSync(rFile, JSON.stringify(tampered), 'utf8');
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--target', solidPath, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  assert.match(JSON.parse(res.stdout).errors[0], /G0\.status === 'PASS'/);
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir, '--single-piece-delivery', '--reopen-report', reopenPath, '--json'], { env });
  assert.equal(res.status, 1);
  assert.match(JSON.parse(res.stdout).errors[0], /G0\.status === 'PASS'/);
  fs.writeFileSync(rFile, savedReceipt, 'utf8');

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
    '--graph', graphPath, '--reopen-report', reopenPath, '--blind-report', blindPath, '--nonregress-report', nonregPath, '--submission', g3Solid.subPath, '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);

  // Complete guard G1 & G2 -> full assembly G3 PASS.
  const g1Guard = prepareDualTrackBundle({ ws, assetDir, piece: 'guard', gate: 'G1', targetPath: guardPath, qcStem: 'blade_g1' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', assetDir, '--piece', 'guard', '--target', guardPath, '--proof', proofCsv, '--submission', g1Guard.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
  const g2Guard = prepareDualTrackBundle({ ws, assetDir, piece: 'guard', gate: 'G2', targetPath: guardPath, qcStem: 'blade_g1' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', assetDir, '--piece', 'guard', '--target', guardPath, '--proof', proofCsv, '--submission', g2Guard.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
  const g3Full = prepareDualTrackBundle({ ws, assetDir, piece: 'guard', gate: 'G3', targetPath: guardPath, qcStem: 'blade_g1' });
  res = runNode(stepGate, [
    'check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', assetDir,
    '--graph', graphPath, '--reopen-report', reopenPath, '--blind-report', blindPath, '--nonregress-report', nonregPath, '--submission', g3Full.subPath, '--json'
  ], { env });
  assert.equal(res.status, 0, res.stdout);
  assert.equal(JSON.parse(res.stdout).status, 'PASS');

  // R1-04(c): piece-level ITERATING blocks G4 prune-qc even when top-level receipt status is PASS.
  const prePruneReceipt = fs.readFileSync(rFile, 'utf8');
  const pieceIterReceipt = JSON.parse(prePruneReceipt);
  pieceIterReceipt.pieces.guard.G2.status = 'ITERATING';
  fs.writeFileSync(rFile, JSON.stringify(pieceIterReceipt), 'utf8');
  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /Piece 'guard'.*ITERATING/.test(e)));
  fs.writeFileSync(rFile, prePruneReceipt, 'utf8');

  // 9. G4 prune-qc refuses without --approved (exit 2), supports --dry-run, deletes qc_evidence on --approved.
  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--json'], { env });
  assert.equal(res.status, 2);

  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--dry-run', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).prunedCount, 3);
  assert.equal(fs.existsSync(qcOk.mdPath), true);

  res = runNode(stepGate, ['prune-qc', '--asset-dir', assetDir, '--approved', '--json'], { env });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).prunedCount, 3);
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
  fs.writeFileSync(bad2d, makeAlphaPng(34, 34, { transparentRows: 8, fill: 120 }));
  fs.writeFileSync(ok2d, makeAlphaPng(64, 64, { transparentRows: 16, fill: 120 }));
  fs.writeFileSync(p1, makePng(64, 64, { alpha: false }));
  const splitBundleBad = prepareDualTrackBundle({
    ws, assetDir: splitDir, piece: 'cloak', gate: 'G1', mode: '2d', workflow: 'intake-split', targetPath: bad2d, qcStem: 'cloak_g1'
  });

  res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G1', '--asset-dir', splitDir, '--mode', '2d', '--target', bad2d, '--proof', p1, '--submission', splitBundleBad.subPath, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /multiples of 4/.test(e)));

  const splitBundleOk = prepareDualTrackBundle({
    ws, assetDir: splitDir, piece: 'cloak', gate: 'G1', mode: '2d', workflow: 'intake-split', targetPath: ok2d, qcStem: 'cloak_g1'
  });
  res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G1', '--asset-dir', splitDir, '--mode', '2d', '--target', ok2d, '--proof', p1, '--submission', splitBundleOk.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);

  const hairDir = path.join(ws, 'Artist-lab', 'hair_demo');
  fs.mkdirSync(path.join(hairDir, 'parts'), { recursive: true });
  fs.writeFileSync(path.join(hairDir, 'parts', 'bangs.png'), makePng(64, 64, { alpha: true }));
  fs.writeFileSync(path.join(hairDir, 'p1.png'), makePng(64, 64, { alpha: true, fill: 20 }));
  fs.writeFileSync(path.join(hairDir, 'p2.png'), makePng(64, 64, { alpha: true, fill: 40 }));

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
  const hairBundleBad = prepareDualTrackBundle({
    ws, assetDir: hairDir, piece: 'bangs', gate: 'G1', mode: '3d', workflow: 'hair-npr',
    targetPath: ribbonBad, qcStem: 'bangs_g1', extraSubmission: { hair_method: 'hair_cards', allow_open_boundary: true }
  });

  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G1', '--asset-dir', hairDir, '--target', ribbonBad, '--proof', proofs, '--submission', hairBundleBad.subPath, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /incidence > 2/.test(e)));

  const hairBundleOk = prepareDualTrackBundle({
    ws, assetDir: hairDir, piece: 'bangs', gate: 'G1', mode: '3d', workflow: 'hair-npr',
    targetPath: ribbonOk, qcStem: 'bangs_g1', extraSubmission: { hair_method: 'hair_cards', allow_open_boundary: true }
  });
  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G1', '--asset-dir', hairDir, '--target', ribbonOk, '--proof', proofs, '--submission', hairBundleOk.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
});

test('hooks: skill-map-reminder PreInvocation protojson contract, depth-2 projects, clean truncation, and skip rules', t => {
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
  assert.doesNotMatch(msg, /\.\.\.(?!\])/);
  assert.ok(msg.length < 580, `Expected compact <150-token message, got ${msg.length} chars`);

  // R1-09: discovers nested depth-2 projects and never slices tokens mid-word.
  const ws = makeTempDir('gs-skillmap-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  fs.mkdirSync(path.join(ws, '.agent', 'skills', 'general'), { recursive: true });
  fs.mkdirSync(path.join(ws, '.agent', 'skills', 'roles'), { recursive: true });
  fs.mkdirSync(path.join(ws, '.agent', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.agent', 'skills', 'general', 'README.md'), '[`guardrails`](guardrails/SKILL.md)\n', 'utf8');
  fs.writeFileSync(path.join(ws, '.agent', 'skills', 'roles', 'README.md'), '[`producer`](producer/SKILL.md)\n', 'utf8');
  fs.writeFileSync(path.join(ws, '.agent', 'workflows', 'alpha-workflow.md'), '# A\n', 'utf8');
  for (const rel of [
    'Projects/alpha-game/.agent/skills/alpha-skill-one/SKILL.md',
    'Projects/alpha-game/.agent/skills/alpha-skill-two/SKILL.md',
    'Projects/series-pack/nested-game/.agent/skills/nested-combat-contracts/SKILL.md',
    'Projects/series-pack/second-nested-game-with-a-very-long-name/.agent/skills/extra-long-skill-name/SKILL.md'
  ]) {
    const full = path.join(ws, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '# Skill\n', 'utf8');
  }
  res = runNode(hook, [], {
    env: { STUDIO_WORKSPACE: ws, STUDIO_ROLE: '' },
    input: JSON.stringify({ invocationNum: 0, lastUserInput: 'Plan milestone' })
  });
  assert.equal(res.status, 0);
  const wsMsg = JSON.parse(res.stdout).injectSteps[0].systemMessage.systemMessage;
  assert.match(wsMsg, /Projects\(3\):/);
  assert.match(wsMsg, /series-pack\/nested-game/);
  assert.doesNotMatch(wsMsg, /\.\.\.(?!\])/);
  assert.ok(wsMsg.length < 580);

  res = runNode(hook, [], {
    input: JSON.stringify({ invocationNum: 1, lastUserInput: 'Follow-up model call' })
  });
  assert.deepEqual(JSON.parse(res.stdout), {});

  res = runNode(hook, [], {
    input: JSON.stringify({ invocationNum: 0, lastUserInput: 'ROLE: engineer\nTASK: build tool' })
  });
  assert.deepEqual(JSON.parse(res.stdout), {});

  res = runNode(hook, [], {
    input: JSON.stringify({ invocationNum: 0, lastUserInput: '[Message] sender=abc content=ROLE: engineer\nTASK: fix' })
  });
  assert.deepEqual(JSON.parse(res.stdout), {});

  res = runNode(hook, [], {
    env: { STUDIO_ROLE: 'engineer' },
    input: JSON.stringify({ invocationNum: 0, lastUserInput: 'Normal prompt in worker env' })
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
  const makePrompt = ({ role = 'engineer', point = 3, vec = 'C: 2 | I: 2 | F: 2 | V: 2', task = 'Write tests', skills = '.agent/skills/roles/engineer/SKILL.md', extra = '' } = {}) =>
    `ROLE: ${role}\nTASK: ${task}\nSKILLS TO READ: ${skills}\n${vec} | POINT: ${point}\n${extra}`;

  // Utility subagents bypass guard.
  assert.equal(invoke({ TypeName: 'browser', Prompt: 'open localhost' }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'image-generator', Prompt: 'render icon' }).decision, 'allow');

  // Missing or inherit Model denied.
  assert.equal(invoke({ TypeName: 'self', Prompt: makePrompt() }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'inherit', Prompt: makePrompt() }).decision, 'deny');

  // Missing ROLE / vector / POINT / nonexistent skill path / POINT < max(C,I,F,V) denied.
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: 'TASK: x' }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ skills: '.agent/skills/missing.md' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ point: 1 }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ point: 3, vec: 'C: 4 | I: 2 | F: 2 | V: 2' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ point: 5, vec: 'C: 5 | I: 2 | F: 2 | V: 2' }) }).decision, 'deny');

  // R1-01: read-only research scouts on Point 2-4 allow Tier 1 models (flash_lite Point 2 only); visual critique elevates to Point 4+.
  assert.equal(invoke({ TypeName: 'research', Model: 'flash_lite', Prompt: makePrompt({ role: 'research', point: 2, task: 'Inspect blender .glb files', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'research', Model: 'terra (medium)', Prompt: makePrompt({ role: 'research', point: 2, task: 'Inspect paths', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'research', Model: 'flash', Prompt: makePrompt({ role: 'research', point: 3, vec: 'C: 3 | I: 2 | F: 2 | V: 2', task: 'Scan module contracts', extra: 'ALLOWED WRITE PATHS: none (read-only)' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'research', Model: 'haiku', Prompt: makePrompt({ role: 'research', point: 4, vec: 'C: 4 | I: 3 | F: 2 | V: 2', task: 'Scan blender .glb metadata', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'research', Model: 'terra (medium)', Prompt: makePrompt({ role: 'research', point: 4, vec: 'C: 4 | I: 3 | F: 2 | V: 2', task: 'Scan asset paths', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'research', Model: 'flash_lite', Prompt: makePrompt({ role: 'research', point: 3, vec: 'C: 3 | I: 2 | F: 2 | V: 2', task: 'Scan paths', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'research', Model: 'flash_lite', Prompt: makePrompt({ role: 'research', point: 4, vec: 'C: 4 | I: 3 | F: 2 | V: 2', task: 'Scan paths', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'research', Model: 'Gemini Neon (Low)', Prompt: makePrompt({ role: 'research', point: 2, task: 'Scan paths', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'research', Model: 'Gemini Hydrogen (High)', Prompt: makePrompt({ role: 'research', point: 2, task: 'Scan paths', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'research', Model: 'flash', Prompt: makePrompt({ role: 'research', point: 2, task: 'Visual QA review of renders', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'research', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'research', point: 2, task: 'Visual QA review of renders', extra: 'ALLOWED WRITE PATHS: none' }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'research', Model: 'flash', Prompt: makePrompt({ role: 'research', point: 4, vec: 'C: 4 | I: 3 | F: 2 | V: 2', task: 'Inspect', extra: 'ALLOWED WRITE PATHS: none, src/a.js' }) }).decision, 'deny');

  // Point 2 workers deny flash_lite, allow flash/terra (medium), deny Helium.
  assert.equal(invoke({ TypeName: 'self', Model: 'flash_lite', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'flash', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'terra (medium)', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Helium (High)', Prompt: makePrompt({ role: 'engineer', point: 2 }) }).decision, 'deny');

  // Point 3+ writers without DISPATCH_STAGE are denied; PLAN stage with read-only scope is allowed.
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ point: 3 }) }).decision, 'deny');
  const planExtra = 'DISPATCH_STAGE: PLAN\nALLOWED WRITE PATHS: none';

  // Point 3: denies flash/medium, allows pro/sonnet/Gemini Neon (High) with DISPATCH_STAGE.
  assert.equal(invoke({ TypeName: 'self', Model: 'flash', Prompt: makePrompt({ point: 3, extra: planExtra }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (Medium)', Prompt: makePrompt({ point: 3, extra: planExtra }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ point: 3, extra: planExtra }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (High)', Prompt: makePrompt({ point: 3, extra: planExtra }) }).decision, 'allow');

  // R1-06: expanded ART_DOMAIN_RE enforces Point 4+ floor for 2D/Visual-QA/shader/vfx/sprite/texture/qc_evidence/step-gate.
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ role: 'art-audio', point: 2, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: planExtra }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ role: 'engineer', point: 3, task: 'Fix stylized-hair mesh .glb export', extra: planExtra }) }).decision, 'deny');
  for (const artTask of ['Audit 2D sprite alpha', 'Run visual-qa pass', 'Check qc_evidence note', 'Tune toon shader', 'Build hit VFX', 'Bake texture atlas']) {
    assert.equal(invoke({ TypeName: 'self', Model: 'sonnet', Prompt: makePrompt({ role: 'qa', point: 3, task: artTask }) }).decision, 'deny', `Expected Point 4 floor for: ${artTask}`);
  }
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md' }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: planExtra }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'pro', Prompt: makePrompt({ role: 'engineer', point: 5, extra: planExtra }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'opus', Prompt: makePrompt({ role: 'qa', point: 4, task: 'Run visual-qa pass' }) }).decision, 'allow');

  // R1-06: strict STEP_GATE progression (G1 requires G0; G2 requires G0+G1; G3 requires G0+G1+G2) under EXECUTE with approved PLAN_RECEIPT.
  const assetDir = path.join(ws, 'assets_source', 'weapons', 'axe_01');
  fs.mkdirSync(assetDir, { recursive: true });
  const guideRel = '.agent/skills/roles/art-audio/SKILL.md';
  const guideSha = sha256File(path.join(ws, guideRel));
  const rPath = getStepGateReceiptPath(ws, assetDir);
  const writePlanReceipt = gate => {
    const recId = `${getStepGateSlug(ws, assetDir)}-axe-${gate}`.toLowerCase();
    const recPath = getPlanCouncilReceiptPath(ws, recId);
    fs.mkdirSync(path.dirname(recPath), { recursive: true });
    fs.writeFileSync(recPath, JSON.stringify({
      status: 'APPROVED',
      receiptId: recId,
      assetDir,
      piece: 'axe',
      gate,
      guideSha256: guideSha,
      planSession: `plan-sess-${gate}`,
      councilReviews: [
        { conversationId: `council-a-${gate}`, seat: 'art-audio', verdict: 'APPROVE' },
        { conversationId: `council-b-${gate}`, seat: 'art-qa', verdict: 'APPROVE' }
      ]
    }), 'utf8');
    return recId;
  };
  const makeExecExtra = gate => `DISPATCH_STAGE: EXECUTE\nGUIDE_REF: ${guideRel}\nPLAN_RECEIPT: ${writePlanReceipt(gate)}\nASSET_DIR: ${assetDir}\nPIECE: axe\nSTEP_GATE: ${gate}`;

  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G1') }) }).decision, 'deny');

  fs.mkdirSync(path.dirname(rPath), { recursive: true });
  fs.writeFileSync(rPath, JSON.stringify({ gates: { G0: { status: 'PASS' } } }), 'utf8');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G1') }) }).decision, 'allow');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G2') }) }).decision, 'deny');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G3') }) }).decision, 'deny');

  fs.writeFileSync(rPath, JSON.stringify({ gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G2') }) }).decision, 'allow');

  fs.writeFileSync(rPath, JSON.stringify({ gates: { G0: { status: 'BLOCKED_NEEDS_SPLITTING' }, G1: { status: 'PASS' }, G2: { status: 'PASS' } } }), 'utf8');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G3') }) }).decision, 'deny');

  fs.writeFileSync(rPath, JSON.stringify({ gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' }, G2: { status: 'PASS' } } }), 'utf8');
  assert.equal(invoke({ TypeName: 'self', Model: 'Gemini Neon (XHigh)', Prompt: makePrompt({ role: 'art-audio', point: 4, skills: '.agent/skills/roles/art-audio/SKILL.md', extra: makeExecExtra('G3') }) }).decision, 'allow');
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

  // Working folders & non-art paths always allowed; nested parts/proof/qc_evidence INSIDE assembled/showcase denied (R1-03a).
  assert.equal(runArtGuard({ Path: 'src/combat.js' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/parts/blade.glb' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/parts/assembled/ref.glb' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/qc_evidence/blade.md' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/assembled/parts/blade.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/assembled/proof/p1.png' }).decision, 'deny');
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/showcase/qc_evidence/note.md' }).decision, 'deny');

  // Assembled/showcase blocked before G0 & G1 PASS, both write_file and run_command.
  assert.equal(runArtGuard({ Path: 'assets_source/weapons/sword/3d/assembled/sword.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ CommandLine: 'blender -b --python make.py -- --out assets_source/weapons/sword/showcase/hero.png' }).decision, 'deny');
  assert.equal(runArtGuard({ CommandLine: 'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/sword' }).decision, 'allow');

  // R1-03(b) & R1-07: brand-new Artist-lab asset blocked by default; marker/smoke/legacy_diagnostics exemptions work neutrally.
  assert.equal(runArtGuard({ Path: 'Artist-lab/uncreated_hero/assembled/hero.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ Path: 'Artist-lab/uncreated_hero/assembled/parts/sub.glb' }).decision, 'deny');
  const labHair = path.join(ws, 'Artist-lab', 'demo_hair');
  fs.mkdirSync(path.join(labHair, 'qc_evidence'), { recursive: true });
  assert.equal(runArtGuard({ Path: 'Artist-lab/demo_hair/showcase/preview.png' }).decision, 'deny');
  const labReceipt = getStepGateReceiptPath(ws, labHair);
  fs.mkdirSync(path.dirname(labReceipt), { recursive: true });
  fs.writeFileSync(labReceipt, JSON.stringify({ assetDir: labHair, slug: getStepGateSlug(ws, labHair), status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(runArtGuard({ Path: 'Artist-lab/demo_hair/showcase/preview.png' }).decision, 'allow');

  const exemptMarkerLab = path.join(ws, 'Artist-lab', 'legacy-marker-lab');
  fs.mkdirSync(exemptMarkerLab, { recursive: true });
  fs.writeFileSync(path.join(exemptMarkerLab, '.step-gate-exempt'), '', 'utf8');
  assert.equal(runArtGuard({ Path: 'Artist-lab/legacy-marker-lab/sample_a/assembled/x.glb' }).decision, 'allow');

  const selftestLab = path.join(ws, 'Artist-lab', 'selftest-fixture-lab');
  fs.mkdirSync(selftestLab, { recursive: true });
  fs.writeFileSync(path.join(selftestLab, 'run_lab_selftest.mjs'), '// fixture\n', 'utf8');
  assert.equal(runArtGuard({ Path: 'Artist-lab/selftest-fixture-lab/sample_b/assembled/x.glb' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'Artist-lab/any-lab/_smoke_outputs/sample_c/assembled/x.glb' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'Artist-lab/any-lab/_legacy_diagnostics/sample_d/showcase/x.png' }).decision, 'allow');
  assert.equal(runArtGuard({ Path: 'Artist-lab/uncreated_hero/assembled/_smoke_outputs/cheat.glb' }).decision, 'deny');

  // R1-03(c): runtime exports under assets/, public/assets/, and Content/ blocked until matching source G0+G1 PASS.
  assert.equal(runArtGuard({ Path: 'Projects/demo/assets/weapons/sword/sword.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ CommandLine: 'blender -b --python exp.py -- --out Projects/demo/assets/weapons/sword/sword.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ Path: 'Projects/demo/public/assets/props/lantern/lantern.png' }).decision, 'deny');
  assert.equal(runArtGuard({ Path: 'Projects/demo/Content/characters/hero/hero.glb' }).decision, 'deny');

  const demoSwordSrc = path.join(ws, 'Projects', 'demo', 'assets_source', 'weapons', 'sword');
  const demoSwordReceipt = getStepGateReceiptPath(ws, demoSwordSrc);
  fs.mkdirSync(path.dirname(demoSwordReceipt), { recursive: true });
  fs.writeFileSync(demoSwordReceipt, JSON.stringify({ status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(runArtGuard({ Path: 'Projects/demo/assets/weapons/sword/sword.glb' }).decision, 'allow');

  const demoLanternFallback = path.join(ws, 'Projects', 'demo', 'public', 'assets', 'props', 'lantern');
  const demoLanternReceipt = getStepGateReceiptPath(ws, demoLanternFallback);
  fs.writeFileSync(demoLanternReceipt, JSON.stringify({ status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(runArtGuard({ Path: 'Projects/demo/public/assets/props/lantern/lantern.png' }).decision, 'allow');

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
  assert.ok(dgOut.errors.some(e => /5-12 non-empty lines/.test(e)));
  assert.ok(dgOut.errors.some(e => /BLOCKED_NEEDS_SPLITTING/.test(e)));

  // R1-10: dept-gate catches invalid qc_evidence when only the image is in --touched, and rejects ITERATING gates even after G4.
  res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
    '--role', 'art-audio', '--project', proj, '--handoff', handoff,
    '--touched', 'assets_source/weapons/lance/qc_evidence/p.png', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /5-12 non-empty lines/.test(e)));

  // Fix leak & QC note, but set ITERATING on G1 alongside G4 PASS -> still rejected.
  fs.rmSync(path.join(proj, 'assets', 'qc_evidence'), { recursive: true, force: true });
  writeQcPair(path.join(proj, 'assets_source', 'weapons', 'lance', 'qc_evidence'), 'p');
  fs.writeFileSync(lanceReceipt, JSON.stringify({
    status: 'PASS',
    gates: { G0: { status: 'PASS' }, G1: { status: 'ITERATING' }, G4: { status: 'PASS' } }
  }), 'utf8');
  res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
    '--role', 'art-audio', '--project', proj, '--handoff', handoff,
    '--touched', 'assets_source/weapons/lance/qc_evidence/p.png,assets_source/weapons/lance/qc_evidence/p.md', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /G1 status is 'ITERATING'/.test(e)));

  // Piece-level ITERATING also rejected even when top-level gates PASS.
  fs.writeFileSync(lanceReceipt, JSON.stringify({
    status: 'PASS',
    gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' }, G4: { status: 'PASS' } },
    pieces: { guard: { G2: { status: 'ITERATING' } } }
  }), 'utf8');
  res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
    '--role', 'art-audio', '--project', proj, '--handoff', handoff,
    '--touched', 'assets_source/weapons/lance/qc_evidence/p.md', '--json'
  ], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /piece 'guard'.*ITERATING/.test(e)));

  // Clean PASS receipt -> dept-gate passes.
  fs.writeFileSync(lanceReceipt, JSON.stringify({ status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
    '--role', 'art-audio', '--project', proj, '--handoff', handoff,
    '--touched', 'assets_source/weapons/lance/qc_evidence/p.png,assets_source/weapons/lance/qc_evidence/p.md', '--json'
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

test('R2 regressions: R2-01..R2-06 guards, step-gate state transitions, QC parser, and content=ROLE detection', t => {
  const ws = makeTempDir('gs-r2-');
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const env = { STUDIO_WORKSPACE: ws };

  const artGuard = path.join(HOOKS_DIR, 'art-step-guard.mjs');
  const writeGuard = path.join(HOOKS_DIR, 'write-guard.mjs');
  const syncGuard = path.join(HOOKS_DIR, 'sync-guard.mjs');
  const stepGate = path.join(TOOLS_DIR, 'step-gate.mjs');

  const runArtGuard = args => {
    const res = runNode(artGuard, [], { env, input: JSON.stringify({ cwd: ws, toolCall: { args } }) });
    assert.equal(res.status, 0);
    return JSON.parse(res.stdout);
  };

  // R2-01: allow src/assets, non-visual Unity/audio files, and read-only shell commands; gate depth-2/3 visual exports & matched assets_source.
  for (const safePath of [
    'src/assets/theme.css',
    'Projects/web/src/assets/weapons/sword.png',
    'Projects/MyUnityGame/Assets/Scripts/Combat/Player.cs',
    'Projects/MyUnityGame/Assets/Prefabs/Hero.prefab',
    'Projects/demo/assets/audio/hit.wav',
    'Projects/demo/assets/audio/bgm.ogg',
    'Projects/demo/assets/weapons/sword.json',
    'Projects/demo/Content/Shaders/toon.shader'
  ]) {
    assert.equal(runArtGuard({ Path: safePath }).decision, 'allow', `Expected allow for ${safePath}`);
  }

  for (const gatedPath of [
    'Projects/demo/assets/weapons/depth2_blade.glb',
    'Projects/demo/public/assets/icons/potion.png',
    'Projects/demo/Content/hair/bangs.fbx'
  ]) {
    assert.equal(runArtGuard({ Path: gatedPath }).decision, 'deny', `Expected deny for ${gatedPath}`);
  }
  assert.equal(runArtGuard({ CommandLine: 'blender -b --python exp.py -- --out Projects/demo/assets/weapons/depth2_blade.glb' }).decision, 'deny');

  // Existing assets_source/<cat>/<id> gates matching custom-category or non-visual runtime target until G0+G1 PASS.
  const customSrc = path.join(ws, 'Projects', 'demo', 'assets_source', 'custom_mounts', 'steed');
  fs.mkdirSync(customSrc, { recursive: true });
  assert.equal(runArtGuard({ Path: 'Projects/demo/assets/custom_mounts/steed/steed.glb' }).decision, 'deny');
  assert.equal(runArtGuard({ Path: 'Projects/demo/assets/custom_mounts/steed/meta.json' }).decision, 'deny');

  // Unlock depth-2 runtime export once matching assets_source/<cat>/<id> passes G0+G1.
  const d2Src = path.join(ws, 'Projects', 'demo', 'assets_source', 'weapons', 'depth2_blade');
  const d2Receipt = getStepGateReceiptPath(ws, d2Src);
  fs.mkdirSync(path.dirname(d2Receipt), { recursive: true });
  fs.writeFileSync(d2Receipt, JSON.stringify({ status: 'PASS', gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' } } }), 'utf8');
  assert.equal(runArtGuard({ Path: 'Projects/demo/assets/weapons/depth2_blade.glb' }).decision, 'allow');

  // R2-01 & R2-03: read-only single-line commands allowed; redirections, pipes, multi-line/chained scripts, and node -e/--eval/-p/--print denied.
  for (const roCmd of [
    'git status',
    'git diff -- Projects/demo/public/assets/icons/potion.png',
    'git log -n 3 -- Projects/demo/public/assets/icons/potion.png',
    'git show HEAD:Projects/demo/public/assets/icons/potion.png',
    'Get-Content Projects/demo/public/assets/icons/potion.png',
    'Get-ChildItem Projects/demo/public/assets/icons/potion.png',
    'Select-String foo Projects/demo/public/assets/icons/potion.png',
    'Test-Path Projects/demo/public/assets/icons/potion.png',
    'ls Projects/demo/public/assets/icons/potion.png',
    'cat Projects/demo/public/assets/icons/potion.png',
    'rg foo Projects/demo/public/assets/icons/potion.png',
    'dir Projects/demo/public/assets/icons/potion.png',
    'git status; git diff Projects/demo/public/assets/icons/potion.png',
    'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/r2_sword',
    'node --no-warnings .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/r2_sword',
    'node .agent/tools/dept-gate.mjs --role art-audio --project Projects/demo --handoff h.md --touched public/assets/icons/potion.png',
    'node .agent/tools/check-modular-assembly.mjs --graph g.json --runtime Projects/demo/public/assets/icons/potion.png'
  ]) {
    assert.equal(runArtGuard({ CommandLine: roCmd }).decision, 'allow', `Expected allow for cmd: ${roCmd}`);
  }

  for (const bypassCmd of [
    'Get-Content a.txt > Projects/demo/public/assets/icons/potion.png',
    'cat a.txt >> Projects/demo/public/assets/icons/potion.png',
    'git diff --output=Projects/demo/public/assets/icons/potion.png',
    'cat a.txt | Set-Content Projects/demo/public/assets/icons/potion.png',
    'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/r2_sword\nCopy-Item a.glb assets_source/weapons/r2_sword/3d/assembled/sword.glb',
    'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/r2_sword; Copy-Item a.glb assets_source/weapons/r2_sword/3d/assembled/sword.glb',
    'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/r2_sword && cp a.glb assets_source/weapons/r2_sword/3d/assembled/sword.glb',
    'node -e "fs.writeFileSync(\'assets_source/weapons/r2_sword/3d/assembled/sword.glb\',\'x\')" .agent/tools/step-gate.mjs',
    'node --eval "fs.writeFileSync(\'assets_source/weapons/r2_sword/3d/assembled/sword.glb\',\'x\')" .agent/tools/step-gate.mjs',
    'node -p "fs.writeFileSync(\'assets_source/weapons/r2_sword/3d/assembled/sword.glb\',\'x\')" .agent/tools/step-gate.mjs',
    'node --print "fs.writeFileSync(\'assets_source/weapons/r2_sword/3d/assembled/sword.glb\',\'x\')" .agent/tools/step-gate.mjs',
    'node .agent/tools/step-gate.mjs status --asset-dir assets_source/weapons/r2_sword > assets_source/weapons/r2_sword/3d/assembled/out.glb',
    'git status; Copy-Item a.glb assets_source/weapons/r2_sword/3d/assembled/sword.glb'
  ]) {
    assert.equal(runArtGuard({ CommandLine: bypassCmd }).decision, 'deny', `Expected deny for cmd: ${bypassCmd}`);
  }

  // R2-02: intake-split G0 cannot unlock non-splitting workflows, hair-npr requires locked G0 hairMethod, and failed checks never mutate workflow.
  const r2SplitDir = path.join(ws, 'assets_source', 'weapons', 'r2_split_guard');
  fs.mkdirSync(path.join(r2SplitDir, 'proof'), { recursive: true });
  const p1 = path.join(r2SplitDir, 'proof', 'p1.png');
  const p2 = path.join(r2SplitDir, 'proof', 'p2.png');
  fs.writeFileSync(p1, makePng(64, 64, { alpha: true, fill: 15 }));
  fs.writeFileSync(p2, makePng(64, 64, { alpha: true, fill: 25 }));
  const solidA = path.join(r2SplitDir, 'blade_a.glb');
  const solidB = path.join(r2SplitDir, 'blade_b.glb');
  fs.writeFileSync(solidA, makeSolidGlb({ depth: 10, tip: 2, withUv: true, withMat: true }));
  fs.writeFileSync(solidB, makeSolidGlb({ depth: 12, tip: 3, withUv: true, withMat: true }));
  writeQcPair(path.join(r2SplitDir, 'qc_evidence'), 'blade_qc');
  const proofCsv = `${p1},${p2}`;

  let res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G0', '--asset-dir', r2SplitDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 0);
  for (const wf of ['modular-3d', 'character-fit', 'hair-npr']) {
    res = runNode(stepGate, ['check', '--workflow', wf, '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--json'], { env });
    assert.equal(res.status, 1, `Expected splitting G0 to block ${wf} G1`);
    assert.match(JSON.parse(res.stdout).errors[0], /non-splitting G0 PASS/);
    assert.equal(readStepGateReceipt(ws, r2SplitDir).workflow, 'intake-split');
  }

  // Even after adding an RGBA part, splitting G0 still blocks until non-splitting G0 runs; modular-3d G0 cannot unlock hair-npr G1.
  fs.mkdirSync(path.join(r2SplitDir, 'parts'), { recursive: true });
  fs.writeFileSync(path.join(r2SplitDir, 'parts', 'blade.png'), makePng(64, 64, { alpha: true, fill: 50 }));
  res = runNode(stepGate, ['check', '--workflow', 'intake-split', '--gate', 'G0', '--asset-dir', r2SplitDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 0);
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  assert.equal(readStepGateReceipt(ws, r2SplitDir).workflow, 'intake-split');

  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G0', '--asset-dir', r2SplitDir, '--piece', 'blade', '--json'], { env });
  assert.equal(res.status, 0);
  res = runNode(stepGate, ['check', '--workflow', 'hair-npr', '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  assert.match(JSON.parse(res.stdout).errors[0], /locked hairMethod/);
  assert.equal(readStepGateReceipt(ws, r2SplitDir).workflow, 'modular-3d');

  // R2-04: G1 failure or new targetSha256 invalidates pieces[p].G2 and blocks G3; stale G2 timestamp blocks G3; sync-guard checks receipt.pieces.
  const reopenPath = path.join(r2SplitDir, 'reopen.json');
  fs.writeFileSync(reopenPath, JSON.stringify({ ok: true, tris: 24, materials_ok: true }));
  let r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G1', targetPath: solidA, qcStem: 'blade_qc' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--submission', r2Sub.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G2', targetPath: solidA, qcStem: 'blade_qc' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--submission', r2Sub.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G3', targetPath: solidA, qcStem: 'blade_qc' });
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', r2SplitDir, '--single-piece-delivery', '--reopen-report', reopenPath, '--submission', r2Sub.subPath, '--json'], { env });
  assert.equal(res.status, 0, res.stdout);

  // Failing G1 re-run marks G2 stale and blocks G3.
  const flatGlb = path.join(r2SplitDir, 'flat.glb');
  fs.writeFileSync(flatGlb, makeSolidGlb({ flatZ: true }));
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', flatGlb, '--proof', proofCsv, '--json'], { env });
  assert.equal(res.status, 1);
  let rec = readStepGateReceipt(ws, r2SplitDir);
  assert.equal(rec.pieces.blade.G2.status, 'STALE_G1_RERUN');
  assert.equal(rec.gates.G2.status, 'STALE_G1_RERUN');
  assert.equal(rec.gates.G3.status, 'STALE_G1_RERUN');
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', r2SplitDir, '--single-piece-delivery', '--reopen-report', reopenPath, '--json'], { env });
  assert.equal(res.status, 1);

  // Passing G1 + G2 on solidA, then passing G1 on different solidB invalidates G2 and blocks G3 until G2 re-runs.
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G1', targetPath: solidA, qcStem: 'blade_qc' });
  assert.equal(runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--submission', r2Sub.subPath, '--json'], { env }).status, 0);
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G2', targetPath: solidA, qcStem: 'blade_qc' });
  assert.equal(runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', r2SplitDir, '--target', solidA, '--proof', proofCsv, '--submission', r2Sub.subPath, '--json'], { env }).status, 0);
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G1', targetPath: solidB, qcStem: 'blade_qc' });
  assert.equal(runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G1', '--asset-dir', r2SplitDir, '--target', solidB, '--proof', proofCsv, '--submission', r2Sub.subPath, '--json'], { env }).status, 0);
  rec = readStepGateReceipt(ws, r2SplitDir);
  assert.equal(rec.pieces.blade.G2.status, 'STALE_G1_RERUN');
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', r2SplitDir, '--single-piece-delivery', '--reopen-report', reopenPath, '--json'], { env });
  assert.equal(res.status, 1);

  // Re-run G2 on solidB -> G3 passes; then tamper G2.ts older than G1.ts -> G3 fails.
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G2', targetPath: solidB, qcStem: 'blade_qc' });
  assert.equal(runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G2', '--asset-dir', r2SplitDir, '--target', solidB, '--proof', proofCsv, '--submission', r2Sub.subPath, '--json'], { env }).status, 0);
  r2Sub = prepareDualTrackBundle({ ws, assetDir: r2SplitDir, piece: 'blade', gate: 'G3', targetPath: solidB, qcStem: 'blade_qc' });
  assert.equal(runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', r2SplitDir, '--single-piece-delivery', '--reopen-report', reopenPath, '--submission', r2Sub.subPath, '--json'], { env }).status, 0);
  const r2RecPath = getStepGateReceiptPath(ws, r2SplitDir);
  const staleTsRec = JSON.parse(fs.readFileSync(r2RecPath, 'utf8'));
  staleTsRec.pieces.blade.G1.ts = '2027-01-01T12:00:00.000Z';
  staleTsRec.pieces.blade.G2.ts = '2027-01-01T11:59:59.000Z';
  fs.writeFileSync(r2RecPath, JSON.stringify(staleTsRec), 'utf8');
  res = runNode(stepGate, ['check', '--workflow', 'modular-3d', '--gate', 'G3', '--asset-dir', r2SplitDir, '--single-piece-delivery', '--reopen-report', reopenPath, '--json'], { env });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).errors.some(e => /stale G2 timestamp/i.test(e)));

  // sync-guard catches piece-level ITERATING in receipt.pieces even when top-level status and gates are PASS.
  for (const pieceState of [
    { G1: { status: 'ITERATING' }, G2: { status: 'PASS' } },
    { G1: { status: 'PASS' }, G2: { status: 'ITERATING' } }
  ]) {
    fs.writeFileSync(r2RecPath, JSON.stringify({
      assetDir: r2SplitDir,
      slug: getStepGateSlug(ws, r2SplitDir),
      status: 'PASS',
      updatedAt: new Date().toISOString(),
      gates: { G0: { status: 'PASS' }, G1: { status: 'PASS' }, G2: { status: 'PASS' } },
      pieces: { guard: pieceState }
    }), 'utf8');
    res = runNode(syncGuard, [], { env, input: JSON.stringify({ cwd: ws, terminationReason: 'NO_TOOL_CALL', lastResponse: 'Done.' }) });
    assert.equal(JSON.parse(res.stdout).decision, 'continue');
  }

  // R2-05: reject ĐÚNG SAI / ĐÚNG KHÔNG?, accept _ĐÚNG_, and accept - Giải pháp Delta (vòng 2): ... without Bước tiếp.
  const qcDir = path.join(ws, 'qc_r2');
  for (const [stem, verdictLine] of [
    ['accent_dung_sai', 'Kết luận: ĐÚNG SAI'],
    ['accent_dung_khong', 'Kết luận: ĐÚNG KHÔNG?']
  ]) {
    const pair = writeQcPair(qcDir, stem, { verdictLine });
    const parsed = validateQcPair(pair.mdPath);
    assert.equal(parsed.ok, false, `Expected ${verdictLine} to fail`);
    assert.notEqual(parsed.verdict, 'PASS');
  }
  for (const [stem, verdictLine] of [
    ['underscore_dung', 'Kết luận: _ĐÚNG_'],
    ['underscore_dung_note', 'Kết luận: _ĐÚNG_ (khớp tỷ lệ)'],
    ['bold_dung_note', 'Kết luận: **ĐÚNG** (đạt chuẩn)']
  ]) {
    const pair = writeQcPair(qcDir, stem, { verdictLine });
    const parsed = validateQcPair(pair.mdPath);
    assert.equal(parsed.ok, true, `Expected ${verdictLine} to pass: ${JSON.stringify(parsed.errors)}`);
    assert.equal(parsed.verdict, 'PASS');
  }
  const deltaV2 = writeQcPair(qcDir, 'delta_v2', {
    lines: [
      '# QC vòng 2',
      '- Kết luận: CẦN CHỈNH',
      '- Vì sao: Lưỡi kiếm hơi mỏng ở giữa.',
      '- Giải pháp Delta (vòng 2): Tăng độ dày sống lưỡi lên 6mm.',
      '- Ghi chú: Chụp lại 2 góc clay.'
    ]
  });
  const deltaV2Res = validateQcPair(deltaV2.mdPath);
  assert.equal(deltaV2Res.ok, true, JSON.stringify(deltaV2Res.errors));
  assert.equal(deltaV2Res.verdict, 'NEEDS_REVISION');

  // R2-06: write-guard and sync-guard recognize content=ROLE: subagent message wrapper.
  const runWriteRaw = (lastUserInput, filePath) => {
    const out = runNode(writeGuard, [], { input: JSON.stringify({ cwd: ws, lastUserInput, toolCall: { args: { Path: filePath } } }) });
    return JSON.parse(out.stdout).decision;
  };
  assert.equal(runWriteRaw('[Message] timestamp=2027-01-01T06:00:00Z sender=abc priority=HIGH content=ROLE: qa\nTASK: review', 'src/main.js'), 'deny');
  assert.equal(runWriteRaw('[Message] sender=abc content=ROLE: engineer\nTASK: fix', 'departments/02_game_design/combat.md'), 'deny');
  assert.equal(runWriteRaw('[Message] sender=abc content=ROLE: engineer\nTASK: fix', 'src/main.js'), 'allow');

  res = runNode(syncGuard, [], {
    env,
    input: JSON.stringify({
      cwd: ws,
      terminationReason: 'NO_TOOL_CALL',
      lastUserInput: '[Message] sender=abc content=ROLE: art-audio\nTASK: sculpt',
      lastResponse: 'Done.'
    })
  });
  assert.equal(JSON.parse(res.stdout).decision, 'allow');
});
