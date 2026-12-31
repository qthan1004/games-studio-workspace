import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { checkAssembly, rasterInfo } from '../check-modular-assembly.mjs';

function image(color) {
  function chunk(type, data) {
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(type,4);
    data.copy(bytes,8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length - 4);
    return bytes;
  }
  const pixels = Buffer.alloc(16 * 65, color);
  for (let i = 0; i < pixels.length; i += 65) pixels[i] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR', Buffer.from('00000010000000100806000000','hex')),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))
  ]);
}

// Two rectangular cross sections joined by triangles. The thickness tapers in Z.
function wedge(depth, tip, beveled = false) {
  const positions = [];
  const contour = beveled ? [[-1,0], [0,-1], [1,0], [0,1]] : [[-1,-1], [1,-1], [1,1], [-1,1]];
  for (const [y, thickness] of [[0, depth], [1, tip]]) {
    for (const [x, z] of contour) {
      positions.push(x * 0.01, y, z * thickness / 2000);
    }
  }
  const indices = [0,1,2, 0,2,3, 4,6,5, 4,7,6];
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    indices.push(i, i+4, next, next, i+4, next+4);
  }
  const bin = Buffer.concat([Buffer.from(new Float32Array(positions).buffer), Buffer.from(indices)]);
  const doc = {
    asset: {version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}, indices:1}]}],
    buffers:[{byteLength:bin.length}],
    bufferViews:[{buffer:0,byteLength:96},{buffer:0,byteOffset:96,byteLength:36}],
    accessors:[
      {bufferView:0,type:'VEC3',componentType:5126,count:8,min:[-0.01,0,-depth/2000],max:[0.01,1,depth/2000]},
      {bufferView:1,type:'SCALAR',componentType:5121,count:36}
    ]
  };
  const json = JSON.stringify(doc);
  const chunk = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const length = 28 + chunk.length + bin.length;
  const header = Buffer.from(new Uint32Array([0x46546c67,2,length,chunk.length,0x4e4f534a]).buffer);
  return Buffer.concat([header,chunk,Buffer.from(new Uint32Array([bin.length,0x004e4942]).buffer),bin]);
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'assembly-'));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const dir = path.join(root,'assets_source','weapons','example');
  fs.mkdirSync(dir,{recursive:true});
  const graph = path.join(dir,'assembly_graph.json');
  const write = (name, data) => fs.writeFileSync(path.join(dir,name), data);
  const parts = ['blade','guard'].map((role, i) => {
    const source = role + '.glb';
    write(source,wedge(10 + i, 2 + i));
    return {part_id:role,role:i === 0 ? 'plate' : role,source,thickness_profile:[0,0.5,1].map(position => ({
      position,width_mm:20,thickness_mm:10 + i - position * 8,profile:'rectangular'
    }))};
  });
  const evidence = {
    isolated_views:['blade.png','guard.png'], exploded_view:'exploded.png',
    assembled_views:['a.png','b.png','c.png','d.png'], native_view:'native.png'
  };
  for (const [index,name] of Object.values(evidence).flat().entries()) {
    write(name,image(index + 1));
  }
  const doc = {asset_id:'example',category:'weapons',mode:'3d',parts,evidence,
    modules:[{module_id:'head',parts:['blade','guard']}]};
  const save = () => write('assembly_graph.json',JSON.stringify(doc));
  save();
  return {root,graph,write,save,doc};
}

test('checks triangle sections against declared measurements and rejects unexplained flat extrusions', t => {
  const {graph,doc,write,save} = fixture(t);
  checkAssembly(graph);
  write('blade.glb', wedge(10,10));
  assert.throws(() => checkAssembly(graph), /thickness_mm/);
  const blade = doc.parts[0];
  for (const sample of blade.thickness_profile) sample.thickness_mm = 10;
  save();
  assert.throws(() => checkAssembly(graph), /constant_section_reason/);
  blade.constant_section_reason = 'Sheet cut from a single rolled plate';
  save();
  checkAssembly(graph);
  write('guard.glb',wedge(10,10));
  assert.throws(() => checkAssembly(graph), /duplicate|shared/i);
  const reexport = wedge(10,10);
  reexport.set([1,2,0], reexport.length - 36);
  write('guard.glb',reexport);
  assert.throws(() => checkAssembly(graph), /Duplicate part geometry/);
});

test('rejects bad PNG CRC and invalid compressed payload with correct CRC', () => {
  const bytes = image(30);
  const idat = bytes.indexOf('IDAT');
  bytes[idat + 4] = 0;
  assert.throws(() => rasterInfo(bytes,'bad.png'), /CRC/);
  const end = idat + 4 + bytes.readUInt32BE(idat - 4);
  bytes.writeUInt32BE(crc32(bytes.subarray(idat, end)), end);
  assert.throws(() => rasterInfo(bytes,'broken.png'));
});

test('measures blade bevels across X even when rectangular geometry tapers along Y', t => {
  const {graph,doc,write,save} = fixture(t);
  const blade = doc.parts[0];
  blade.role = 'blade';
  blade.edge = 'both';
  save();
  assert.throws(() => checkAssembly(graph), /edge ratio/);
  write('blade.glb',wedge(10,2,true));
  const middle = checkAssembly(graph).parts[0].measurements[1];
  assert.ok(Math.abs(middle.left_edge_mm - 0.6) < 1e-5);
  assert.ok(Math.abs(middle.right_edge_mm - 0.6) < 1e-5);
  blade.edge_max_ratio = 0.2;
  save();
  assert.throws(() => checkAssembly(graph), /edge_ratio_reason/);
  blade.edge_ratio_reason = 'Thin ground edge in the approved reference';
  save();
  checkAssembly(graph);
});

test('2D needs independent source files, valid references and visual evidence, no geometry', t => {
  const {graph,doc,save,write} = fixture(t);
  doc.mode = '2d';
  doc.canonical_canvas = [32,32];
  for (const part of doc.parts) {
    delete part.thickness_profile;
    part.source = part.part_id + '.png';
  }
  save();
  checkAssembly(graph);
  write('guard.png',image(1));
  assert.throws(() => checkAssembly(graph), /duplicate|shared/i);
  doc.parts[1].source = '../outside.png';
  save();
  assert.throws(() => checkAssembly(graph), /outside|relative/);
  delete doc.mode;
  save();
  assert.throws(() => checkAssembly(graph), /mode/);
});

test('art gate follows canonical runtime to graph and checks unrelated GLB headers', t => {
  const {root,doc,save} = fixture(t);
  const runtime = 'assets/weapons/example/example.glb';
  fs.mkdirSync(path.dirname(path.join(root,runtime)),{recursive:true});
  const bake = wedge(21,5);
  doc.runtime_sha256 = createHash('sha256').update(bake).digest('hex');
  save();
  fs.writeFileSync(path.join(root,runtime),bake);
  fs.writeFileSync(path.join(root,'bad.glb'),'x');
  const handoff = path.join(root,'handoff.md');
  fs.writeFileSync(handoff,'Status: VERIFIED\nEvidence: confirmed '+runtime+'\nMeasurements: parts 0 -> 2\nNotes: fixture');
  const gate = touched => {
    const run = spawnSync(process.execPath,[path.resolve(import.meta.dirname,'../dept-gate.mjs'),
      '--role','art-audio','--project',root,'--handoff',handoff,'--touched',touched,'--json'],
      {encoding:'utf8',env:{...process.env,STUDIO_WORKSPACE:root}});
    return JSON.parse(run.stdout);
  };
  assert.equal(gate(runtime).ok,true);
  assert.equal(gate(runtime).visualReview,'NOT_ASSESSED');
  fs.writeFileSync(path.join(root,'PROJECT.md'),'paths:\n  asset_root: "renders/"\n');
  fs.mkdirSync(path.join(root,'renders/weapons/example'), {recursive:true});
  const custom = 'renders/weapons/example/example.glb';
  fs.writeFileSync(path.join(root,custom),bake);
  assert.equal(gate(custom).ok,true);
  fs.writeFileSync(path.join(root,runtime),wedge(10,2));
  assert.match(gate(runtime).errors.join(), /copy of one part/);
  fs.writeFileSync(path.join(root,runtime),wedge(22,5));
  assert.match(gate(runtime).errors.join(), /runtime_sha256/);
  fs.writeFileSync(path.join(root,runtime),bake);
  delete doc.evidence;
  save();
  assert.equal(gate(runtime).status,'NOT_ASSESSED');
  assert.equal(gate(runtime).ok,false);
  assert.equal(gate(custom).ok,false);
  assert.equal(gate('assets_source/weapons/example/a.png').ok,false);
  assert.equal(gate('assets_source/weapons/example/assembly_graph.json').ok,false);
  assert.equal(gate('bad.glb').ok,false);
  assert.equal(gate('missing.glb').ok,false);
  fs.writeFileSync(path.join(root,'bad.png'), Buffer.from('89504e470d0a1a0a0000000d4948445200000003000000050806','hex'));
  fs.writeFileSync(path.join(root,'bad.webp'), Buffer.from('524946460d000000574542505650384c0000000000','hex'));
  assert.equal(gate('bad.png').ok,false);
  assert.equal(gate('bad.webp').ok,false);
});

test('FK-2: master phase defaults, family/params/generator, support rules, and report-only metrics', t => {
  const {graph,doc,write,save} = fixture(t);
  const resDefault = checkAssembly(graph);
  assert.equal(resDefault.phase, 'master');
  assert.equal(resDefault.budget_mode, 'report');

  doc.phase = 'prototype';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid phase/);
  doc.phase = 'master';

  doc.params = { length_mm: 900 };
  save();
  assert.throws(() => checkAssembly(graph), /params requires family_id/);
  doc.family_id = '';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid family_id/);
  doc.family_id = 'arming_sword';
  doc.params = ['bad'];
  save();
  assert.throws(() => checkAssembly(graph), /Invalid params/);
  doc.params = { length_mm: 900 };
  doc.generator = 'missing_gen.py';
  save();
  assert.throws(() => checkAssembly(graph), /ENOENT/);
  write('gen.py', '# generator\n');
  doc.generator = 'gen.py';
  save();
  checkAssembly(graph);

  doc.support = { surface: 'sky' };
  save();
  assert.throws(() => checkAssembly(graph), /Invalid support\.surface/);
  doc.support = { surface: 'floating_socket' };
  save();
  assert.throws(() => checkAssembly(graph), /exception_reason/);
  doc.support = { surface: 'none' };
  save();
  assert.throws(() => checkAssembly(graph), /exception_reason/);
  doc.support = { surface: 'floating_socket', exception_reason: 'Levitation relic' };
  save();
  checkAssembly(graph);

  doc.support = { surface: 'ground', pivot: 'middle' };
  save();
  assert.throws(() => checkAssembly(graph), /Invalid support\.pivot/);
  doc.support = { surface: 'ground', pivot: 'bottom_center', contact_tolerance_mm: 0 };
  save();
  assert.throws(() => checkAssembly(graph), /contact_tolerance_mm/);
  doc.support.contact_tolerance_mm = -1;
  save();
  assert.throws(() => checkAssembly(graph), /contact_tolerance_mm/);
  doc.support.contact_tolerance_mm = '2';
  save();
  assert.throws(() => checkAssembly(graph), /contact_tolerance_mm/);
  doc.support.contact_tolerance_mm = 2.5;
  save();
  checkAssembly(graph);

  doc.budget_mode = 'strict';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid budget_mode/);
  doc.budget_mode = 'enforce';
  save();
  assert.throws(() => checkAssembly(graph), /enforce is allowed only when phase is optimize/);
  doc.budget_mode = 'report';
  doc.metrics = { tris: 250000, materials: 12, bones: 40, morphs: 20, draw_calls: 15 };
  doc.budgets = { tris: 5000, materials: 2, draw_calls: 2 };
  save();
  const resMetrics = checkAssembly(graph);
  assert.equal(resMetrics.metrics.tris, 250000);
  assert.equal(resMetrics.metrics_status, 'self_reported');

  const cli = spawnSync(process.execPath, [
    path.resolve(import.meta.dirname, '../check-modular-assembly.mjs'), '--graph', graph
  ], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /metrics \(self_reported\):.*tris=250000/);
});

test('FK-2: optimize phase requires master_ref, runtime GLB, runtime_sha256, and enforces budgets', t => {
  const {root,graph,doc,write,save} = fixture(t);
  const runtimePath = path.join(root, 'example.glb');
  const runtimeBytes = wedge(21, 5);
  fs.writeFileSync(runtimePath, runtimeBytes);
  const runtimeHash = createHash('sha256').update(runtimeBytes).digest('hex');

  doc.phase = 'optimize';
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /master_ref is required/);
  doc.master_ref = '../escape.json';
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /outside graph folder/);
  doc.master_ref = 'master_graph.json';
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /ENOENT/);
  write('master_graph.json', '{}');
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /runtime_sha256 is required/);
  doc.runtime_sha256 = runtimeHash;
  save();
  assert.throws(() => checkAssembly(graph), /Runtime GLB \(--runtime\) is required/);
  checkAssembly(graph, undefined, { inputsOnly: true });
  checkAssembly(graph, runtimePath);

  doc.budget_mode = 'enforce';
  doc.metrics = { tris: 12, materials: 2, bones: 4, morphs: 2, draw_calls: 2 };
  doc.budgets = { tris: 10, materials: 2, bones: 4, morphs: 2, draw_calls: 2 };
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: runtime GLB tris 12 > budgets\.tris 10/);
  doc.budgets.tris = 12;
  doc.metrics.materials = 3;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: metrics\.materials/);
  doc.metrics.materials = 2;
  doc.metrics.draw_calls = 4;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: metrics\.draw_calls/);
  doc.metrics.draw_calls = 2;
  doc.budgets.bones = 2;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: metrics\.bones/);
  doc.budgets.bones = 4;
  doc.budgets.morphs = 1;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: metrics\.morphs/);
  doc.budgets.morphs = 2;
  doc.budgets.unknown_cap = 5;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Unknown budgets key: unknown_cap/);
  delete doc.budgets.unknown_cap;

  doc.metrics.draw_calls = null;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), err => err.code === 'NOT_ASSESSED' && /metrics\.draw_calls/.test(err.message));
  delete doc.metrics;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), err => err.code === 'NOT_ASSESSED' && /missing or null/.test(err.message));

  doc.budgets.tris = 1000;
  doc.metrics = { tris: 500, materials: 2, bones: 4, morphs: 2, draw_calls: 2 };
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /does not match runtime GLB triangle count 12/);

  doc.budgets.tris = 12;
  doc.metrics.tris = 12;
  save();
  const verified = checkAssembly(graph, runtimePath);
  assert.equal(verified.metrics_status, 'tris_verified');
  assert.equal(verified.runtime_tris, 12);

  doc.metrics.tris = 9999;
  doc.budget_mode = 'report';
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /does not match runtime GLB triangle count 12/);
  doc.metrics.tris = 12;
  doc.budgets.draw_calls = 1;
  save();
  checkAssembly(graph, runtimePath);
});

test('FK-2: part metadata (construction_tier, inferred, evidence_refs) and optional edge rule', t => {
  const {graph,doc,write,save} = fixture(t);
  const first = doc.parts[0];
  first.role = 'blade';
  delete first.edge;
  save();
  checkAssembly(graph);

  first.role = 'plate';
  first.edge = 'top';
  save();
  assert.throws(() => checkAssembly(graph), /edge must be left, right or both/);
  first.edge = 'both';
  write('blade.glb', wedge(10, 2, true));
  save();
  checkAssembly(graph);

  first.construction_tier = 'L0';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid construction_tier/);
  for (const tier of ['C0', 'C1', 'C2']) {
    first.construction_tier = tier;
    save();
    checkAssembly(graph);
  }

  first.inferred = 'yes';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid inferred/);
  first.inferred = true;
  save();
  checkAssembly(graph);

  first.evidence_refs = 'blade.png';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid evidence_refs/);
  first.evidence_refs = ['../escape.png'];
  save();
  assert.throws(() => checkAssembly(graph, undefined, { inputsOnly: true }), /outside graph folder/);
  first.evidence_refs = ['missing_ref.png'];
  save();
  checkAssembly(graph, undefined, { inputsOnly: true });
  assert.throws(() => checkAssembly(graph), /ENOENT/);
  first.evidence_refs = ['blade.png'];
  save();
  checkAssembly(graph);
});

test('FK-2: shared family generator path inside project/workspace root and null unmeasured metrics', t => {
  const {root,graph,doc,save} = fixture(t);
  const sharedGen = path.join(root, 'assets_source', 'generator', 'family_blade.py');
  fs.mkdirSync(path.dirname(sharedGen), { recursive: true });
  fs.writeFileSync(sharedGen, '# shared generator\n');
  const outsideGen = path.join(path.dirname(root), 'escape_gen.py');
  fs.writeFileSync(outsideGen, '# outside\n');
  t.after(() => fs.rmSync(outsideGen, { force: true }));

  fs.writeFileSync(path.join(root, 'PROJECT.md'), '# Fixture\n');
  doc.family_id = 'arming_sword';
  doc.generator = '../../generator/family_blade.py';
  doc.metrics = { tris: 1200, materials: 2, bones: 0, morphs: null, draw_calls: null };
  save();
  const okRes = checkAssembly(graph);
  assert.equal(okRes.metrics.draw_calls, null);

  doc.metrics.draw_calls = '2';
  save();
  assert.throws(() => checkAssembly(graph), /Invalid metrics\.draw_calls/);
  doc.metrics.draw_calls = -1;
  save();
  assert.throws(() => checkAssembly(graph), /Invalid metrics\.draw_calls/);
  doc.metrics.draw_calls = null;

  for (const badGen of ['../../../../escape_gen.py', outsideGen, 'C:\\temp\\gen.py', 'https://example.com/gen.py']) {
    doc.generator = badGen;
    save();
    assert.throws(() => checkAssembly(graph), /outside allowed root|relative file path/);
  }

  const agentGen = path.join(root, '.agent', 'tools', 'gen.py');
  const hiddenGen = path.join(root, 'assets_source', '.hidden', 'gen.py');
  fs.mkdirSync(path.dirname(agentGen), { recursive: true });
  fs.mkdirSync(path.dirname(hiddenGen), { recursive: true });
  fs.writeFileSync(agentGen, '# agent\n');
  fs.writeFileSync(hiddenGen, '# hidden\n');
  for (const dotGen of ['../../../.agent/tools/gen.py', '../../.hidden/gen.py']) {
    doc.generator = dotGen;
    save();
    assert.throws(() => checkAssembly(graph), /dot-directory|dotfile/);
  }
});

test('R2-01: enforce budgets.tris against actual reachable scene GLB triangles', t => {
  const {root,graph,doc,write,save} = fixture(t);
  const runtimePath = path.join(root, 'example.glb');
  const singleGlb = wedge(21, 5);
  const runtimeHash = createHash('sha256').update(singleGlb).digest('hex');
  fs.writeFileSync(runtimePath, singleGlb);
  write('master_graph.json', '{}');

  doc.phase = 'optimize';
  doc.master_ref = 'master_graph.json';
  doc.runtime_sha256 = runtimeHash;
  doc.budget_mode = 'enforce';
  doc.metrics = { tris: 10, materials: 1, bones: 0, morphs: 0, draw_calls: 1 };
  doc.budgets = { tris: 10, materials: 2, bones: 0, morphs: 0, draw_calls: 2 };
  save();
  // metrics.tris=10 is within tolerance of 12, but runtimeTris=12 exceeds budgets.tris=10.
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: runtime GLB tris 12 > budgets\.tris 10/);

  // Build GLB with scene node 0 -> child node 2 (both mesh 0 = 12 tris) + unreachable orphan node 1 (mesh 0).
  const jsonLen = singleGlb.readUInt32LE(12);
  const gltfDoc = JSON.parse(singleGlb.subarray(20, 20 + jsonLen).toString('utf8'));
  const binChunk = singleGlb.subarray(20 + jsonLen);
  gltfDoc.nodes = [{ mesh: 0, children: [2] }, { mesh: 0 }, { mesh: 0 }];
  gltfDoc.scenes = [{ nodes: [0] }];
  const jsonBuf = Buffer.from(JSON.stringify(gltfDoc).padEnd(Math.ceil(JSON.stringify(gltfDoc).length / 4) * 4));
  const totalLen = 20 + jsonBuf.length + binChunk.length;
  const header = Buffer.from(new Uint32Array([0x46546c67, 2, totalLen, jsonBuf.length, 0x4e4f534a]).buffer);
  const sceneGlb = Buffer.concat([header, jsonBuf, binChunk]);
  fs.writeFileSync(runtimePath, sceneGlb);
  doc.runtime_sha256 = createHash('sha256').update(sceneGlb).digest('hex');
  doc.metrics.tris = 24;
  doc.budgets.tris = 24;
  save();
  const res = checkAssembly(graph, runtimePath);
  assert.equal(res.runtime_tris, 24);
  doc.metrics.tris = 22;
  doc.budgets.tris = 22;
  save();
  assert.throws(() => checkAssembly(graph, runtimePath), /Budget exceeded: runtime GLB tris 24 > budgets\.tris 22/);
});

test('R2-04: Artist-lab lab root boundary, bench_05 layout, and dotfile generator rejection', t => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'artist-lab-'));
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const labRoot = path.join(ws, 'Artist-lab', 'Osterra-Artist-Workflow-Lab');
  const graphDir = path.join(labRoot, '_smoke_outputs', 'bench_05_after', 'variant_a');
  const familyGen = path.join(labRoot, 'bench_05_object_family', 'family_blade.py');
  const labDotEnv = path.join(labRoot, '.env');
  const wsLeak = path.join(ws, 'Projects', 'other', 'leak.py');
  const wsDotEnv = path.join(ws, '.env');
  for (const [p, content] of [
    [familyGen, '# family gen\n'],
    [labDotEnv, 'SECRET=1\n'],
    [wsLeak, '# leak\n'],
    [wsDotEnv, 'SECRET=2\n']
  ]) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  fs.mkdirSync(graphDir, { recursive: true });
  const write = (name, data) => fs.writeFileSync(path.join(graphDir, name), data);
  const parts = ['blade', 'guard'].map((role, i) => {
    write(role + '.glb', wedge(10 + i, 2 + i));
    return { part_id: role, role: i === 0 ? 'plate' : role, source: role + '.glb', thickness_profile: [0, 0.5, 1].map(position => ({
      position, width_mm: 20, thickness_mm: 10 + i - position * 8, profile: 'rectangular'
    })) };
  });
  const evidence = { isolated_views: ['blade.png', 'guard.png'], exploded_view: 'exploded.png', assembled_views: ['a.png', 'b.png', 'c.png', 'd.png'], native_view: 'native.png' };
  for (const [idx, name] of Object.values(evidence).flat().entries()) write(name, image(idx + 1));
  const graph = path.join(graphDir, 'assembly_graph.json');
  const doc = { asset_id: 'variant_a', category: 'weapons', mode: '3d', family_id: 'blade', generator: '../../../bench_05_object_family/family_blade.py', parts, evidence, modules: [{ module_id: 'm', parts: ['blade', 'guard'] }] };
  const save = () => write('assembly_graph.json', JSON.stringify(doc));
  save();
  checkAssembly(graph);

  doc.generator = '../../../.env';
  save();
  assert.throws(() => checkAssembly(graph), /dot-directory or dotfile/);

  for (const escape of ['../../../../Projects/other/leak.py', '../../../../../Projects/other/leak.py', '../../../../.env', '../../../../../.env']) {
    doc.generator = escape;
    save();
    assert.throws(() => checkAssembly(graph), /outside allowed root/);
  }
});

test('R3-01: resolveSharedRoot scopes graphs directly in Artist-lab/ or Projects/ to graphDir', t => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'direct-root-'));
  const prevWs = process.env.STUDIO_WORKSPACE;
  process.env.STUDIO_WORKSPACE = ws;
  t.after(() => {
    if (prevWs === undefined) delete process.env.STUDIO_WORKSPACE;
    else process.env.STUDIO_WORKSPACE = prevWs;
    fs.rmSync(ws, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(ws, '.agent', 'skills'), { recursive: true });
  const makeGraph = (dir, assetId, generator) => {
    fs.mkdirSync(dir, { recursive: true });
    const write = (name, data) => fs.writeFileSync(path.join(dir, name), data);
    const parts = ['blade', 'guard'].map((role, i) => {
      write(role + '.glb', wedge(10 + i, 2 + i));
      return { part_id: role, role: i === 0 ? 'plate' : role, source: role + '.glb', thickness_profile: [0, 0.5, 1].map(position => ({
        position, width_mm: 20, thickness_mm: 10 + i - position * 8, profile: 'rectangular'
      })) };
    });
    const evidence = { isolated_views: ['blade.png', 'guard.png'], exploded_view: 'exploded.png', assembled_views: ['a.png', 'b.png', 'c.png', 'd.png'], native_view: 'native.png' };
    for (const [idx, name] of Object.values(evidence).flat().entries()) write(name, image(idx + 1));
    const graphPath = path.join(dir, 'assembly_graph.json');
    const doc = { asset_id: assetId, category: 'weapons', mode: '3d', family_id: 'blade', generator, parts, evidence, modules: [{ module_id: 'm', parts: ['blade', 'guard'] }] };
    const save = () => write('assembly_graph.json', JSON.stringify(doc));
    save();
    return { graphPath, doc, save };
  };

  const artistDir = path.join(ws, 'Artist-lab');
  const projectsDir = path.join(ws, 'Projects');
  const leakPy = path.join(projectsDir, 'other', 'leak.py');
  const artistGen = path.join(artistDir, 'local_gen.py');
  const projGen = path.join(projectsDir, 'local_proj_gen.py');
  const benchDir = path.join(artistDir, 'Osterra-Artist-Workflow-Lab', '_smoke_outputs', 'bench_05_after', 'variant_a');
  const benchGen = path.join(artistDir, 'Osterra-Artist-Workflow-Lab', 'bench_05_object_family', 'family_blade.py');
  for (const [file, text] of [[leakPy, '# leak\n'], [artistGen, '# ok\n'], [projGen, '# ok\n'], [benchGen, '# bench\n']]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }

  const directArtist = makeGraph(artistDir, 'direct_artist', '../Projects/other/leak.py');
  assert.throws(() => checkAssembly(directArtist.graphPath), /outside graph folder/);
  directArtist.doc.generator = 'local_gen.py';
  directArtist.save();
  checkAssembly(directArtist.graphPath);

  const directProj = makeGraph(projectsDir, 'direct_proj', '../Artist-lab/local_gen.py');
  assert.throws(() => checkAssembly(directProj.graphPath), /outside graph folder/);
  directProj.doc.generator = 'local_proj_gen.py';
  directProj.save();
  checkAssembly(directProj.graphPath);

  const bench = makeGraph(benchDir, 'variant_a', '../../../bench_05_object_family/family_blade.py');
  checkAssembly(bench.graphPath);
});

test('R3-02: runtime GLB rejects count 0 POSITION accessor and empty active scene', t => {
  const { root, graph, doc, write, save } = fixture(t);
  const runtimePath = path.join(root, 'example.glb');
  const baseGlb = wedge(21, 5);
  const rebuild = mutate => {
    const jsonLen = baseGlb.readUInt32LE(12);
    const gltfDoc = JSON.parse(baseGlb.subarray(20, 20 + jsonLen).toString('utf8'));
    const binChunk = baseGlb.subarray(20 + jsonLen);
    mutate(gltfDoc);
    const raw = JSON.stringify(gltfDoc);
    const jsonBuf = Buffer.from(raw.padEnd(Math.ceil(raw.length / 4) * 4));
    const totalLen = 20 + jsonBuf.length + binChunk.length;
    const header = Buffer.from(new Uint32Array([0x46546c67, 2, totalLen, jsonBuf.length, 0x4e4f534a]).buffer);
    return Buffer.concat([header, jsonBuf, binChunk]);
  };
  const useRuntime = bytes => {
    fs.writeFileSync(runtimePath, bytes);
    doc.runtime_sha256 = createHash('sha256').update(bytes).digest('hex');
    save();
  };

  write('master_graph.json', '{}');
  doc.phase = 'optimize';
  doc.master_ref = 'master_graph.json';
  doc.budget_mode = 'enforce';
  doc.metrics = { tris: 0, materials: 1, bones: 0, morphs: 0, draw_calls: 1 };
  doc.budgets = { tris: 0, materials: 1, bones: 0, morphs: 0, draw_calls: 1 };

  useRuntime(rebuild(d => { d.accessors[0].count = 0; }));
  assert.throws(() => checkAssembly(graph, runtimePath), /non-empty POSITION/);

  useRuntime(rebuild(d => { delete d.meshes[0].primitives[0].indices; d.accessors[0].count = 0; }));
  assert.throws(() => checkAssembly(graph, runtimePath), /non-empty POSITION/);

  useRuntime(rebuild(d => { d.scenes = [{ nodes: [] }]; }));
  assert.throws(() => checkAssembly(graph, runtimePath), /no reachable meshes/);

  useRuntime(rebuild(d => { d.scenes = [{}]; }));
  assert.throws(() => checkAssembly(graph, runtimePath), /no reachable meshes/);

  useRuntime(baseGlb);
  doc.metrics.tris = 12;
  doc.budgets.tris = 12;
  save();
  const ok = checkAssembly(graph, runtimePath);
  assert.equal(ok.runtime_tris, 12);
  assert.equal(ok.metrics_status, 'tris_verified');
});
