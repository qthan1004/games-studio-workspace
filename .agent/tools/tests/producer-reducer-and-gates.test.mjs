import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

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

function createMinimalProject(root, opts = {}) {
  fs.mkdirSync(path.join(root, 'departments', '02_game_design'), { recursive: true });
  fs.mkdirSync(path.join(root, 'departments', '04_level_world'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data', 'levels'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tools', 'simulators'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });

  fs.writeFileSync(path.join(root, 'PROJECT.md'), `---\nslug: "${opts.slug || 'test-game'}"\n---\n# Test Game\n`, 'utf8');
  fs.writeFileSync(
    path.join(root, 'STYLE_ANCHOR.md'),
    `# Style Anchor\n\n## Golden Samples\n- [GDD](departments/02_game_design/core.md)\n\nlexical_guard:\n  banned_terms:\n    - "forbidden_slop"\n    - "crimson_mana"\n`,
    'utf8'
  );
  fs.writeFileSync(path.join(root, 'departments', 'MOC.md'), '# MOC\n- [Core](02_game_design/core.md)\n', 'utf8');
  fs.writeFileSync(
    path.join(root, 'departments', '02_game_design', 'core.md'),
    `---\ntitle: Core\nowner: designer\nstatus: ${opts.coreStatus || 'draft'}\n---\n# Core\nTrade-off: stamina cost per dash.\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(root, 'departments', 'registry.yaml'),
    `schema_version: 1
project: "${opts.slug || 'test-game'}"
entities:
  - id: "player_hero"
    owner: "departments/02_game_design/core.md"
    consumers: ["departments/MOC.md"]
budgets:
  max_entities: ${opts.maxEntities ?? 10}
  max_orphan_consumers: ${opts.maxOrphans ?? 0}
  max_systems: ${opts.maxSystems ?? 5}
`,
    'utf8'
  );
}

function makePngBuffer(width, height, colorType) {
  const buf = Buffer.alloc(29, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf.writeUInt8(8, 24);
  buf.writeUInt8(colorType, 25);
  return buf;
}

function makeWebpVp8xBuffer(hasAlpha) {
  const buf = Buffer.alloc(24, 0);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(16, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8X', 12, 'ascii');
  buf.writeUInt32LE(10, 16);
  buf.writeUInt8(hasAlpha ? 0x10 : 0x00, 20);
  return buf;
}

test('dept-gate: validates handoff length, NOT_ASSESSED guard, and role checks', () => {
  const ws = makeTempDir('gs-ws-');
  const proj = path.join(ws, 'Projects', 'test-game');
  createMinimalProject(proj);

  try {
    const handoffDir = path.join(ws, '.agent-runs', 'handoffs');
    fs.mkdirSync(handoffDir, { recursive: true });

    // 1. NOT_ASSESSED when percentage delta has before == 0.
    const hZero = path.join(handoffDir, '1-designer.md');
    fs.writeFileSync(
      hZero,
      `Status: VERIFIED\nEvidence: [confirmed] departments/02_game_design/core.md#L1\nMeasurements:\n- entities: 0 -> 5 (+50%)\nNotes / Risks: Trade-off documented.\n`,
      'utf8'
    );
    let res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'designer', '--project', proj, '--handoff', hZero, '--iteration', '3', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const jZero = JSON.parse(res.stdout);
    assert.equal(jZero.status, 'NOT_ASSESSED');
    assert.equal(jZero.andonRecommended, true);

    // 2. Research requires >= 2 sources.
    const hResFail = path.join(handoffDir, '2-research.md');
    fs.writeFileSync(
      hResFail,
      `Status: VERIFIED\nEvidence: [confirmed] departments/02_game_design/core.md#L1\n- Source: https://example.com/a\nMeasurements: (none)\nNotes / Risks: single source.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'research', '--project', proj, '--handoff', hResFail, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);

    const hResPass = path.join(handoffDir, '2-research-ok.md');
    fs.writeFileSync(
      hResPass,
      `Status: VERIFIED\nEvidence: [confirmed] departments/02_game_design/core.md#L1\n- Source: https://example.com/a\n- Benchmark: https://example.com/b\nMeasurements: (none)\nNotes / Risks: solid.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'research', '--project', proj, '--handoff', hResPass, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);

    // 3. Designer banned_terms & slop warning.
    const badMd = path.join(proj, 'departments', '02_game_design', 'bad.md');
    fs.writeFileSync(badMd, '---\nstatus: draft\n---\nUses forbidden_slop and standard health bar.\n', 'utf8');
    const hDes = path.join(handoffDir, '3-designer.md');
    fs.writeFileSync(
      hDes,
      `Status: VERIFIED\nEvidence: [confirmed] departments/02_game_design/core.md#L1\nMeasurements: (none)\nNotes / Risks: trade-off checked.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'designer', '--project', proj, '--handoff', hDes, '--touched', 'departments/02_game_design/bad.md', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const jDes = JSON.parse(res.stdout);
    assert.ok(jDes.errors.some(e => e.includes('forbidden_slop')));
    assert.ok(jDes.warnings.some(w => w.includes('standard health bar')));

    // 4. Balance --sim-cmd.
    const simOk = path.join(proj, 'tools', 'simulators', 'ok.mjs');
    fs.writeFileSync(simOk, 'console.log("sim ok");\n', 'utf8');
    const hBal = path.join(handoffDir, '4-balance.md');
    fs.writeFileSync(
      hBal,
      `Status: VERIFIED\nEvidence: [confirmed] tools/simulators/ok.mjs#L1\nMeasurements:\n- dps: 10 -> 12 (+20%)\nNotes / Risks: none.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'balance', '--project', proj, '--handoff', hBal, '--sim-cmd', 'node tools/simulators/ok.mjs', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);

    // 5. Level JSON & registry ID check.
    const lvlJson = path.join(proj, 'data', 'levels', 'arena1.json');
    fs.writeFileSync(lvlJson, '{"id":"arena1","spawns":["player_hero"]}', 'utf8');
    const hLvl = path.join(handoffDir, '5-level.md');
    fs.writeFileSync(
      hLvl,
      `Status: VERIFIED\nEvidence: [confirmed] data/levels/arena1.json#L1\nregistry_ids: player_hero\nMeasurements: (none)\nNotes / Risks: none.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'level', '--project', proj, '--handoff', hLvl, '--touched', 'data/levels/arena1.json', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);

    // 6. Art-Audio binary header & leak check.
    const pngNoAlpha = path.join(proj, 'assets', 'hero_rgb.png');
    const pngAlpha = path.join(proj, 'assets', 'hero_rgba.png');
    const webpAlpha = path.join(proj, 'assets', 'icon.webp');
    fs.writeFileSync(pngNoAlpha, makePngBuffer(64, 64, 2));
    fs.writeFileSync(pngAlpha, makePngBuffer(64, 64, 6));
    fs.writeFileSync(webpAlpha, makeWebpVp8xBuffer(true));
    const hArt = path.join(handoffDir, '6-art.md');
    fs.writeFileSync(
      hArt,
      `Status: VERIFIED\nEvidence: [confirmed] assets/hero_rgba.png\nMeasurements: (none)\nNotes / Risks: none.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'art-audio', '--project', proj, '--handoff', hArt, '--touched', 'assets/hero_rgb.png', '--require-alpha', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);

    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'art-audio', '--project', proj, '--handoff', hArt, '--touched', 'assets/hero_rgba.png,assets/icon.webp', '--require-alpha', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);

    // Leaked .psd fails.
    fs.writeFileSync(path.join(proj, 'assets', 'source.psd'), 'fake-psd', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'art-audio', '--project', proj, '--handoff', hArt, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);

    // 7. Architect & Engineer checks.
    const hArch = path.join(handoffDir, '7-arch.md');
    fs.writeFileSync(
      hArch,
      `Status: VERIFIED\nEvidence: [confirmed] departments/registry.yaml#L1\nMeasurements: (none)\nNotes / Risks: none.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'architect', '--project', proj, '--handoff', hArch, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);

    const engFile = path.join(proj, 'src', 'loop.js');
    fs.writeFileSync(engFile, '// story 1\n// story 2\n// story 3\nfunction Update() {\n  const x = new Vector2();\n}\n', 'utf8');
    const hEng = path.join(handoffDir, '8-eng.md');
    fs.writeFileSync(
      hEng,
      `Status: VERIFIED\nEvidence: [confirmed] src/loop.js#L1\nMeasurements: (none)\nNotes / Risks: none.\n`,
      'utf8'
    );
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'engineer', '--project', proj, '--handoff', hEng, '--touched', 'src/loop.js', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const jEng = JSON.parse(res.stdout);
    assert.ok(jEng.errors.some(e => e.includes('>2 consecutive story comment')));
    assert.ok(jEng.warnings.some(w => w.includes('hot-loop')));

    // Verify decisions.tsv has appended rows.
    const tsv = fs.readFileSync(path.join(ws, '.agent-runs', 'decisions.tsv'), 'utf8').trim().split('\n');
    assert.ok(tsv.length >= 10);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('producer-reducer: preflight, anti-sycophancy, bloat override, and receipt generation', () => {
  const ws = makeTempDir('gs-pr-');
  const proj = path.join(ws, 'Projects', 'test-game');
  createMinimalProject(proj, { maxEntities: 10, maxOrphans: 0 });

  try {
    // Preflight check.
    let res = runNode(path.join(TOOLS_DIR, 'producer-reducer.mjs'), [
      'preflight', '--project', proj, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);
    const pre = JSON.parse(res.stdout);
    assert.equal(pre.registryStats.entities, 1);
    assert.equal(pre.registryStats.orphans, 0);
    assert.ok(pre.lexicalGuard.includes('forbidden_slop'));

    const briefPath = path.join(ws, 'brief.json');
    const digestPath = path.join(ws, 'digest.md');
    fs.writeFileSync(digestPath, '🟢 Ready for review.\n- Everything synced.\n', 'utf8');

    // Hypothesis without dissent fails.
    fs.writeFileSync(briefPath, JSON.stringify({
      director_input_mode: 'hypothesis',
      independent_research: ['https://example.com/ref'],
      premise_risks: ['Risk of scope bloat']
    }), 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'producer-reducer.mjs'), [
      'audit', '--project', proj, '--brief', briefPath, '--digest', digestPath, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);

    // Bloat > 25% without override fails.
    fs.writeFileSync(briefPath, JSON.stringify({
      director_input_mode: 'hypothesis',
      independent_research: ['https://example.com/ref'],
      premise_risks: ['Risk A'],
      challenged_items: ['Cut extra weapon tier'],
      resource_counts: { entities: 15 }
    }), 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'producer-reducer.mjs'), [
      'audit', '--project', proj, '--brief', briefPath, '--digest', digestPath, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).errors.some(e => e.includes('RESOURCE_BLOAT')));

    // Bloat > 25% WITH budget_override_reason converts to CONCERNS warning and writes receipt.
    fs.writeFileSync(briefPath, JSON.stringify({
      director_input_mode: 'hypothesis',
      independent_research: ['https://example.com/ref'],
      premise_risks: ['Risk A'],
      challenged_items: ['Cut extra weapon tier'],
      resource_counts: { entities: 15 },
      budget_override_reason: 'Boss rush requires 5 extra phases'
    }), 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'producer-reducer.mjs'), [
      'audit', '--project', proj, '--brief', briefPath, '--digest', digestPath, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);
    const auditOk = JSON.parse(res.stdout);
    assert.equal(auditOk.verdict, '🟡');
    assert.ok(fs.existsSync(auditOk.receiptPath));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('clean-evidence: dry-run default, keep-latest preservation, and scope isolation', () => {
  const ws = makeTempDir('gs-clean-');
  try {
    const gateDir = path.join(ws, '.agent-runs', 'producer-gate');
    const scoutDir = path.join(ws, '.agent-runs', 'context-scout');
    const deptDir = path.join(ws, 'departments');
    fs.mkdirSync(gateDir, { recursive: true });
    fs.mkdirSync(scoutDir, { recursive: true });
    fs.mkdirSync(deptDir, { recursive: true });

    const oldGate = path.join(gateDir, 'game-100.json');
    const newGate = path.join(gateDir, 'game-200.json');
    const sqliteFile = path.join(scoutDir, 'index.sqlite');
    const deptFile = path.join(deptDir, 'MOC.md');
    fs.writeFileSync(oldGate, '{}', 'utf8');
    fs.writeFileSync(newGate, '{}', 'utf8');
    fs.writeFileSync(sqliteFile, 'db', 'utf8');
    fs.writeFileSync(deptFile, '# MOC', 'utf8');
    const past = new Date(Date.now() - 10 * 86400000);
    fs.utimesSync(oldGate, past, past);

    // Default dry-run deletes nothing.
    let res = runNode(path.join(TOOLS_DIR, 'clean-evidence.mjs'), ['--workspace', ws, '--json']);
    assert.equal(res.status, 0);
    assert.equal(JSON.parse(res.stdout).dryRun, true);
    assert.equal(fs.existsSync(oldGate), true);

    // --apply with --scope gates preserves newest receipt and deletes old one.
    res = runNode(path.join(TOOLS_DIR, 'clean-evidence.mjs'), ['--workspace', ws, '--scope', 'gates', '--apply', '--json']);
    assert.equal(res.status, 0);
    assert.equal(fs.existsSync(oldGate), false);
    assert.equal(fs.existsSync(newGate), true);
    assert.equal(fs.existsSync(sqliteFile), true);
    assert.equal(fs.existsSync(deptFile), true);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('hooks: sync-guard & write-guard multi-host compatibility, bypasses, and 2-strike counter', () => {
  const ws = makeTempDir('gs-hooks-');
  const proj = path.join(ws, 'Projects', 'test-game');
  createMinimalProject(proj);

  try {
    spawnSync('git', ['init'], { cwd: proj });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: proj });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: proj });
    spawnSync('git', ['add', '.'], { cwd: proj });
    spawnSync('git', ['commit', '-m', 'init'], { cwd: proj });

    // Modify departments/ to trigger producer receipt check.
    fs.appendFileSync(path.join(proj, 'departments', 'MOC.md'), '\n- extra\n', 'utf8');

    // 1. Worker subagent is exempt.
    let res = runNode(path.join(HOOKS_DIR, 'sync-guard.mjs'), [], {
      env: { STUDIO_WORKSPACE: ws },
      input: JSON.stringify({ cwd: proj, terminationReason: 'NO_TOOL_CALL', lastUserInput: 'ROLE: engineer\nTASK: code' })
    });
    assert.equal(JSON.parse(res.stdout).decision, 'allow');

    // 2. ASK_DIRECTOR '?' bypass.
    res = runNode(path.join(HOOKS_DIR, 'sync-guard.mjs'), [], {
      env: { STUDIO_WORKSPACE: ws },
      input: JSON.stringify({ cwd: proj, stop_hook_active: false, last_assistant_message: 'Should we proceed with **Option A?**' })
    });
    assert.equal(JSON.parse(res.stdout).decision, 'allow');

    // 3. Strikes 1 & 2 return continue; strike 3 returns allow.
    for (let strike = 1; strike <= 3; strike++) {
      res = runNode(path.join(HOOKS_DIR, 'sync-guard.mjs'), [], {
        env: { STUDIO_WORKSPACE: ws },
        input: JSON.stringify({ cwd: proj, status: 'completed', lastResponse: 'Done without receipt.' })
      });
      const out = JSON.parse(res.stdout);
      assert.equal(out.decision, strike < 3 ? 'continue' : 'allow');
    }

    // 4. Write-guard multi-host Claude Code tool_input.
    res = runNode(path.join(HOOKS_DIR, 'write-guard.mjs'), [], {
      input: JSON.stringify({
        cwd: proj,
        lastUserInput: 'ROLE: engineer',
        tool_input: { file_path: 'departments/02_game_design/core.md' }
      })
    });
    assert.equal(JSON.parse(res.stdout).decision, 'deny');

    res = runNode(path.join(HOOKS_DIR, 'write-guard.mjs'), [], {
      input: JSON.stringify({
        cwd: proj,
        lastUserInput: 'ROLE: engineer',
        toolCall: { args: { Path: 'src/player.js' } }
      })
    });
    assert.equal(JSON.parse(res.stdout).decision, 'allow');
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('validate-skills --general-purity catches leaked terms & setup-codex-skills supports --host', () => {
  const ws = makeTempDir('gs-skills-');
  try {
    const skillsDir = path.join(ws, '.agent', 'skills');
    const genDir = path.join(skillsDir, 'general', 'sample');
    fs.mkdirSync(genDir, { recursive: true });
    fs.writeFileSync(path.join(skillsDir, 'README.md'), '# Skills\n', 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'general', 'README.md'), '# General\n', 'utf8');
    fs.writeFileSync(
      path.join(genDir, 'SKILL.md'),
      `---\nname: sample\nversion: "1.0.0"\nreleased: "2026-12-21"\ndescription: "Sample skill for testing general purity. Not for production."\n---\n# Sample\n\nMentions Darking Saga leak.\n\n## Gotchas\n- None.\n`,
      'utf8'
    );

    const res = runNode(path.join(TOOLS_DIR, 'validate-skills.mjs'), [
      '--root', skillsDir, '--strict', '--general-purity', '--json'
    ]);
    assert.equal(res.status, 1);
    const out = JSON.parse(res.stdout);
    assert.ok(out.errors.some(e => e.includes('general-purity violation') && e.includes('Darking Saga')));

    const helpRes = runNode(path.join(TOOLS_DIR, 'setup-codex-skills.mjs'), ['--help']);
    assert.equal(helpRes.status, 0);
    assert.ok(helpRes.stdout.includes('--workspace <dir>'));
    assert.ok(helpRes.stdout.includes('--host <codex|claude|all>'));

    const gitignore = fs.readFileSync(path.join(WORKSPACE_ROOT, '.gitignore'), 'utf8');
    assert.ok(gitignore.includes('/.claude/skills') && gitignore.includes('/.claude/workflows'));

    const ws2 = makeTempDir('gs-host-links-');
    try {
      const ws2Skills = path.join(ws2, '.agent', 'skills');
      const ws2Gen = path.join(ws2Skills, 'general', 'sample');
      const ws2Workflows = path.join(ws2, '.agent', 'workflows');
      fs.mkdirSync(ws2Gen, { recursive: true });
      fs.mkdirSync(ws2Workflows, { recursive: true });
      fs.writeFileSync(path.join(ws2Skills, 'README.md'), '# Skills\n', 'utf8');
      fs.writeFileSync(path.join(ws2Skills, 'general', 'README.md'), '# General\n', 'utf8');
      fs.writeFileSync(path.join(ws2Workflows, 'sample.md'), '# Sample Workflow\n', 'utf8');
      fs.writeFileSync(
        path.join(ws2Gen, 'SKILL.md'),
        `---\nname: sample\nversion: "1.0.0"\nreleased: "2026-12-21"\ndescription: "Sample skill for testing host discovery links. Not for production."\n---\n# Sample\n\nSee [Sample](../../../workflows/sample.md).\n\n## Gotchas\n- None.\n`,
        'utf8'
      );

      const setupRes = runNode(path.join(TOOLS_DIR, 'setup-codex-skills.mjs'), [
        '--workspace', ws2, '--host', 'all', '--json'
      ]);
      assert.equal(setupRes.status, 0);
      const setupOut = JSON.parse(setupRes.stdout);
      assert.equal(setupOut.ok, true);
      assert.equal(setupOut.skillsChecked, 1);
      for (const link of ['.agents/skills', '.agents/workflows', '.claude/skills', '.claude/workflows']) {
        assert.ok(setupOut.created.includes(link), `expected created link ${link}`);
      }

      const checkRes = runNode(path.join(TOOLS_DIR, 'setup-codex-skills.mjs'), [
        '--workspace', ws2, '--host', 'all', '--check', '--json'
      ]);
      assert.equal(checkRes.status, 0);
      const checkOut = JSON.parse(checkRes.stdout);
      assert.equal(checkOut.ok, true);
      assert.equal(checkOut.skillsChecked, 1);
      assert.equal(checkOut.errors.length, 0);
    } finally {
      fs.rmSync(ws2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('clean-evidence: excludes sqlite by default, groups WAL atomically, walks nested projects, skips git-tracked', () => {
  const ws = makeTempDir('gs-clean-adv-');
  try {
    const scoutDir = path.join(ws, '.agent-runs', 'context-scout');
    const nestedHandoffs = path.join(ws, 'Projects', 'A', 'B', '.agent-runs', 'handoffs');
    fs.mkdirSync(scoutDir, { recursive: true });
    fs.mkdirSync(nestedHandoffs, { recursive: true });

    const past = new Date(Date.now() - 10 * 86400000);
    const mid = new Date(Date.now() - 5 * 86400000);

    // Newest sqlite group where .sqlite is older than .sqlite-wal.
    const curDb = path.join(scoutDir, 'context-index.sqlite');
    const curWal = path.join(scoutDir, 'context-index.sqlite-wal');
    const curShm = path.join(scoutDir, 'context-index.sqlite-shm');
    fs.writeFileSync(curDb, 'db', 'utf8');
    fs.writeFileSync(curWal, 'wal', 'utf8');
    fs.writeFileSync(curShm, 'shm', 'utf8');
    fs.utimesSync(curDb, mid, mid);

    // Older sqlite group that should be deleted atomically under --scope all.
    const oldDb = path.join(scoutDir, 'old-index.sqlite');
    const oldWal = path.join(scoutDir, 'old-index.sqlite-wal');
    const oldShm = path.join(scoutDir, 'old-index.sqlite-shm');
    for (const f of [oldDb, oldWal, oldShm]) {
      fs.writeFileSync(f, 'old', 'utf8');
      fs.utimesSync(f, past, past);
    }

    // Nested 2-level project .agent-runs files.
    const nestedOld = path.join(nestedHandoffs, '1-old.md');
    const nestedNew = path.join(nestedHandoffs, '2-new.md');
    fs.writeFileSync(nestedOld, 'old', 'utf8');
    fs.writeFileSync(nestedNew, 'new', 'utf8');
    fs.utimesSync(nestedOld, past, past);

    // Git-tracked file in .agent-runs/handoffs must be skipped.
    const mainHandoffs = path.join(ws, '.agent-runs', 'handoffs');
    fs.mkdirSync(mainHandoffs, { recursive: true });
    const trackedOld = path.join(mainHandoffs, 'tracked.md');
    const untrackedNew = path.join(mainHandoffs, 'latest.md');
    fs.writeFileSync(trackedOld, 'tracked', 'utf8');
    fs.utimesSync(trackedOld, past, past);
    spawnSync('git', ['init'], { cwd: ws });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: ws });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: ws });
    spawnSync('git', ['add', '.agent-runs/handoffs/tracked.md'], { cwd: ws });
    spawnSync('git', ['commit', '-m', 'track'], { cwd: ws });
    fs.writeFileSync(untrackedNew, 'latest', 'utf8');

    // (a) Default --dry-run excludes all .sqlite* files.
    let res = runNode(path.join(TOOLS_DIR, 'clean-evidence.mjs'), ['--workspace', ws, '--json']);
    assert.equal(res.status, 0);
    const dryOut = JSON.parse(res.stdout);
    assert.equal(dryOut.dryRun, true);
    assert.ok(!dryOut.candidates.some(c => c.includes('.sqlite')));

    // (b) & (c) Default scopes --apply cleans nested 2-level project and skips git-tracked.
    res = runNode(path.join(TOOLS_DIR, 'clean-evidence.mjs'), ['--workspace', ws, '--apply', '--json']);
    assert.equal(res.status, 0);
    const applyDefault = JSON.parse(res.stdout);
    assert.equal(fs.existsSync(nestedOld), false);
    assert.equal(fs.existsSync(nestedNew), true);
    assert.ok(applyDefault.skippedTrackedCount >= 1);
    assert.equal(fs.existsSync(trackedOld), true);
    assert.equal(fs.existsSync(oldDb), true);

    // (a) --scope all --apply handles .sqlite/.sqlite-wal/.sqlite-shm atomically.
    res = runNode(path.join(TOOLS_DIR, 'clean-evidence.mjs'), ['--workspace', ws, '--scope', 'all', '--apply', '--json']);
    assert.equal(res.status, 0);
    assert.equal(fs.existsSync(curDb), true);
    assert.equal(fs.existsSync(curWal), true);
    assert.equal(fs.existsSync(curShm), true);
    assert.equal(fs.existsSync(oldDb), false);
    assert.equal(fs.existsSync(oldWal), false);
    assert.equal(fs.existsSync(oldShm), false);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('check-sync: accepts *_gate string metadata in budgets while rejecting invalid numeric budgets', () => {
  const ws = makeTempDir('gs-sync-');
  const proj = path.join(ws, 'Projects', 'test-game');
  createMinimalProject(proj);

  try {
    const regPath = path.join(proj, 'departments', 'registry.yaml');
    fs.appendFileSync(regPath, '  paper_gdd_hold_gate: "ACTIVE_HOLD"\n', 'utf8');

    let res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 0);
    assert.equal(JSON.parse(res.stdout).ok, true);

    // Invalid negative numeric budget must fail.
    const badNeg = fs.readFileSync(regPath, 'utf8').replace('max_entities: 10', 'max_entities: -1');
    fs.writeFileSync(regPath, badNeg, 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).errors.some(e => e.includes('budgets.max_entities')));

    // Invalid string in numeric budget must fail.
    const badStr = badNeg.replace('max_entities: -1', 'max_entities: "ten"');
    fs.writeFileSync(regPath, badStr, 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).errors.some(e => e.includes('budgets.max_entities')));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});
