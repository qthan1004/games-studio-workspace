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
    // Complete 4x4 RGB/RGBA PNGs and a transparent lossless WebP.
    fs.writeFileSync(pngNoAlpha, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADElEQVR4nGNgIB0AAAA0AAF2Xq7DAAAAAElFTkSuQmCC', 'base64'));
    fs.writeFileSync(pngAlpha, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAADElEQVR4nGNgoBwAAABEAAHX40j9AAAAAElFTkSuQmCC', 'base64'));
    fs.writeFileSync(webpAlpha, Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'));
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
      fs.writeFileSync(
        path.join(ws2Workflows, 'sample.md'),
        `---\nname: sample\nversion: "1.0.0"\nreleased: "2026-12-21"\ndescription: "Sample workflow fixture for host link verification."\n---\n# Sample Workflow\n`,
        'utf8'
      );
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

test('validate-skills --general-purity: widened rules, escapes, links, counts, and project exclusion', () => {
  const ws = makeTempDir('gs-purity-');
  try {
    const helpRes = runNode(path.join(TOOLS_DIR, 'validate-skills.mjs'), ['--help']);
    assert.equal(helpRes.status, 0);
    assert.ok(helpRes.stdout.includes('purity-allow:'));
    assert.ok(helpRes.stdout.includes('purity-example'));

    const skillsDir = path.join(ws, '.agent', 'skills');
    const genDir = path.join(skillsDir, 'general', 'sample');
    const wfDir = path.join(ws, '.agent', 'workflows');
    fs.mkdirSync(genDir, { recursive: true });
    fs.mkdirSync(wfDir, { recursive: true });
    fs.writeFileSync(path.join(skillsDir, 'README.md'), '# Skills\n', 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'general', 'README.md'), '# General\n', 'utf8');
    fs.writeFileSync(
      path.join(genDir, 'SKILL.md'),
      [
        '---',
        'name: sample',
        'version: "1.0.0"',
        'released: "2026-12-31"',
        'description: "Sample skill for purity checks. Not for production."',
        '---',
        '# Sample',
        'Paths: skills-lab/foo and bare skills-lab and darking-saga and osterra.',
        'Tiers: grade i-v, Grade III, channel r, anime-body, nano banana, vroid.',
        'Links: [p](../../Projects/game/doc.md) and [a](../../Artist-lab/ref.md).',
        'Bare escape without reason still flags vroid. purity-allow:',
        'Allowed line with darking-saga. <!-- purity-allow: darking-saga doc example -->',
        'Partial allow darking-saga and osterra. <!-- purity-allow: darking-saga doc note -->',
        'Safe prose: grade is fine and Projects/<slug>/ path mention.',
        '```markdown purity-example',
        '',
        'Inside example: Osterra and Nano Banana and skills-lab/bar',
        '```',
        '```markdown counter-example',
        'Not skipped: osterra leak inside counter-example',
        '```',
        '```bash',
        'echo darking-saga',
        '```',
        '## Gotchas',
        '- None.'
      ].join('\n'),
      'utf8'
    );

    const res = runNode(path.join(TOOLS_DIR, 'validate-skills.mjs'), [
      '--root', skillsDir, '--strict', '--general-purity', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const out = JSON.parse(res.stdout);
    const entry = out.purityFindings[0];
    assert.ok(entry && entry.count >= 14);
    const found = new Set(entry.terms.map(t => t.toLowerCase()));
    for (const expected of ['skills-lab', 'darking-saga', 'osterra', 'grade i-v', 'grade iii', 'channel r', 'anime-body', 'nano banana', 'vroid', '../../projects/game/doc.md', '../../artist-lab/ref.md']) {
      assert.ok(found.has(expected), `expected purity finding '${expected}' in ${JSON.stringify(entry.terms)}`);
    }
    assert.ok(!entry.findings.some(f => /grade is/i.test(f.value)));
    assert.ok(!entry.findings.some(f => f.value === 'Osterra' || f.value === 'Nano Banana'));
    assert.ok(entry.findings.some(f => f.line === 13 && f.value === 'osterra'));
    assert.ok(entry.findings.some(f => f.line === 20 && f.value === 'osterra'));
    assert.ok(entry.findings.some(f => f.line === 23 && f.value === 'darking-saga'));
    assert.equal(out.purityAllowed.filter(a => a.line === 12 && a.value === 'darking-saga').length, 1);
    assert.equal(out.purityAllowed.filter(a => a.line === 13 && a.value === 'darking-saga').length, 1);
    assert.ok(!out.purityAllowed.some(a => a.kind === 'fence' && !a.value));

    const projSkillsDir = path.join(ws, 'Projects', 'demo', '.agent', 'skills');
    const projGenDir = path.join(projSkillsDir, 'general', 'demo-skill');
    fs.mkdirSync(projGenDir, { recursive: true });
    fs.writeFileSync(path.join(projSkillsDir, 'README.md'), '# Project Skills\n', 'utf8');
    fs.writeFileSync(path.join(projSkillsDir, 'general', 'README.md'), '# General\n', 'utf8');
    fs.writeFileSync(
      path.join(projGenDir, 'SKILL.md'),
      `---\nname: demo-skill\nversion: "1.0.0"\nreleased: "2026-12-31"\ndescription: "Project skill example. Not for workspace."\n---\n# Demo\nMentions Darking Saga.\n## Gotchas\n- None.\n`,
      'utf8'
    );
    const projRes = runNode(path.join(TOOLS_DIR, 'validate-skills.mjs'), [
      '--root', projSkillsDir, '--strict', '--general-purity', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(projRes.status, 0);
    assert.equal(JSON.parse(projRes.stdout).purityFindings.length, 0);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('check-sync P3: data JSON parse, minimal schema subset, delta threshold, rationale, and --strict', () => {
  const helpRes = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--help']);
  assert.equal(helpRes.status, 0);
  for (const flag of ['--json-delta-max', '--json-delta-pct', '--json-delta-rationale', '--handoff', '--strict']) {
    assert.ok(helpRes.stdout.includes(flag), `missing help flag ${flag}`);
  }

  const ws = makeTempDir('gs-sync-p3-');
  const proj = path.join(ws, 'Projects', 'test-game');
  createMinimalProject(proj);

  try {
    const itemsPath = path.join(proj, 'data', 'items.json');
    const itemsSchemaPath = path.join(proj, 'data', 'items.schema.json');
    const manifestPath = path.join(proj, 'assets', 'asset-manifest.json');
    const manifestSchemaPath = path.join(proj, 'data', 'asset-manifest.schema.json');

    fs.writeFileSync(itemsSchemaPath, JSON.stringify({
      type: 'object',
      required: ['version', 'kind'],
      additionalProperties: false,
      properties: {
        version: { type: 'integer' },
        kind: { type: 'string', enum: ['weapon', 'armor'] },
        lines: { type: 'array' }
      }
    }, null, 2), 'utf8');
    fs.writeFileSync(itemsPath, JSON.stringify({ version: 1, kind: 'weapon', lines: Array.from({ length: 10 }, (_, i) => i) }, null, 2), 'utf8');

    fs.writeFileSync(manifestSchemaPath, JSON.stringify({
      type: 'object',
      required: ['manifest_version'],
      properties: { manifest_version: { type: 'string' } }
    }), 'utf8');
    fs.writeFileSync(manifestPath, JSON.stringify({ manifest_version: '1.0' }, null, 2), 'utf8');

    spawnSync('git', ['init'], { cwd: proj });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: proj });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: proj });
    spawnSync('git', ['add', '.'], { cwd: proj });
    spawnSync('git', ['commit', '-m', 'init'], { cwd: proj });

    // Invalid JSON fails.
    fs.writeFileSync(itemsPath, '{broken', 'utf8');
    let res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).errors.some(e => e.includes('invalid JSON')));

    // Schema violations (type, enum, required, additionalProperties:false).
    fs.writeFileSync(itemsPath, JSON.stringify({ version: 'one', kind: 'potion', extra: true }, null, 2), 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 1);
    const schemaErrs = JSON.parse(res.stdout).errors.join('\n');
    assert.match(schemaErrs, /expected type integer/);
    assert.match(schemaErrs, /not in enum/);
    assert.match(schemaErrs, /additional property 'extra'/);

    // Fallback data/<name>.schema.json catches *manifest*.json outside data/.
    fs.writeFileSync(itemsPath, JSON.stringify({ version: 1, kind: 'weapon', lines: Array.from({ length: 10 }, (_, i) => i) }, null, 2), 'utf8');
    fs.writeFileSync(manifestPath, JSON.stringify({ wrong: true }, null, 2), 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).errors.some(e => e.includes("missing required property 'manifest_version'")));

    // Large line delta triggers CONCERNS warning (exit 0) and fails with --strict.
    fs.writeFileSync(manifestPath, JSON.stringify({ manifest_version: '1.0' }, null, 2), 'utf8');
    fs.writeFileSync(itemsPath, JSON.stringify({ version: 1, kind: 'armor', lines: Array.from({ length: 240 }, (_, i) => i) }, null, 2), 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 0);
    const warnOut = JSON.parse(res.stdout);
    assert.equal(warnOut.concerns.length, 1);
    assert.ok(warnOut.warnings.some(w => w.includes('CONCERNS:')));

    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json']);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).errors.some(e => e.includes('CONCERNS:')));

    // Trivial rationale (< 10 non-space chars) is rejected and does not clear CONCERNS.
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json-delta-rationale', 'ok fix', '--json']);
    assert.equal(res.status, 1);
    const trivOut = JSON.parse(res.stdout);
    assert.ok(trivOut.errors.some(e => e.includes('at least 10 non-space characters')));
    assert.equal(trivOut.concerns.length, 1);

    // Rationale via flag clears CONCERNS even in --strict mode, logs JSON rationale, and emits audit warning.
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json-delta-rationale', 'Bulk weapon import', '--json']);
    assert.equal(res.status, 0);
    const ratOut = JSON.parse(res.stdout);
    assert.equal(ratOut.concerns.length, 0);
    assert.ok(ratOut.jsonDeltaRationales.some(r => r.file === 'data/items.json' && r.rationale === 'Bulk weapon import'));
    assert.ok(ratOut.warnings.some(w => w.includes('P3 override applied:') && w.includes('data/items.json') && w.includes('Bulk weapon import')));

    const ratTextRes = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json-delta-rationale', 'Bulk weapon import']);
    assert.equal(ratTextRes.status, 0);
    assert.match(ratTextRes.stdout, /WARN: P3 override applied: data\/items\.json.*Bulk weapon import/);

    // Rationale via handoff file clears CONCERNS.
    const handoff = path.join(ws, 'handoff.md');
    fs.writeFileSync(handoff, 'Status: VERIFIED\njson_delta_rationale: Approved data expansion\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--handoff', handoff, '--json']);
    assert.equal(res.status, 0);
    assert.equal(JSON.parse(res.stdout).concerns.length, 0);

    // Untracked data JSON reports NOT_ASSESSED warning and still validates JSON syntax.
    const untrackedPath = path.join(proj, 'data', 'untracked.json');
    fs.writeFileSync(untrackedPath, '{broken', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json-delta-rationale', 'Bulk weapon import', '--json']);
    assert.equal(res.status, 1);
    const untOut = JSON.parse(res.stdout);
    assert.ok(untOut.warnings.some(w => w.includes('NOT_ASSESSED') && w.includes('data/untracked.json')));
    assert.ok(untOut.errors.some(e => e.includes('data/untracked.json') && e.includes('invalid JSON')));
    fs.rmSync(untrackedPath);

    // Percentage threshold wins when prevLines * pct/100 > max (1000 prev lines, 30% = 300).
    const bigPath = path.join(proj, 'data', 'big.json');
    fs.writeFileSync(bigPath, JSON.stringify(Array.from({ length: 1000 }, (_, i) => i), null, 2) + '\n', 'utf8');
    fs.writeFileSync(itemsPath, JSON.stringify({ version: 1, kind: 'weapon', lines: Array.from({ length: 10 }, (_, i) => i) }, null, 2), 'utf8');
    spawnSync('git', ['add', '.'], { cwd: proj });
    spawnSync('git', ['commit', '-m', 'add big'], { cwd: proj });
    fs.writeFileSync(bigPath, JSON.stringify(Array.from({ length: 1250 }, (_, i) => i), null, 2) + '\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json']);
    assert.equal(res.status, 0);
    fs.writeFileSync(bigPath, JSON.stringify(Array.from({ length: 1320 }, (_, i) => i), null, 2) + '\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json']);
    assert.equal(res.status, 1);

    // Staged new data JSON exceeding threshold triggers CONCERNS.
    const newPath = path.join(proj, 'data', 'new.json');
    fs.writeFileSync(newPath, JSON.stringify(Array.from({ length: 220 }, (_, i) => i), null, 2) + '\n', 'utf8');
    spawnSync('git', ['add', 'data/new.json'], { cwd: proj });
    fs.writeFileSync(bigPath, JSON.stringify(Array.from({ length: 1000 }, (_, i) => i), null, 2) + '\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json']);
    assert.equal(res.status, 1);
    assert.ok(JSON.parse(res.stdout).concerns.some(c => c.includes('data/new.json')));

    // dept-gate architect forwards check-sync P3 CONCERNS warnings on exit 0.
    const archHandoff = path.join(ws, 'arch-handoff.md');
    fs.writeFileSync(archHandoff, 'Status: VERIFIED\nEvidence: [confirmed] data/new.json\nMeasurements: (none)\nNotes / Risks: ok.\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'architect', '--project', proj, '--handoff', archHandoff, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);
    assert.ok(JSON.parse(res.stdout).warnings.some(w => w.includes('CONCERNS:') && w.includes('data/new.json')));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }

  // Non-git project emits NOT_ASSESSED warning and still parse/schema-checks data/**/*.json.
  const noGitWs = makeTempDir('gs-sync-nogit-');
  const noGitProj = path.join(noGitWs, 'Projects', 'nogit');
  createMinimalProject(noGitProj);
  try {
    fs.writeFileSync(path.join(noGitProj, 'data', 'bad.json'), '{bad', 'utf8');
    const ngRes = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', noGitProj, '--json']);
    assert.equal(ngRes.status, 1);
    const ngOut = JSON.parse(ngRes.stdout);
    assert.ok(ngOut.warnings.some(w => w.includes('P3 data-JSON gate: NOT_ASSESSED (no git HEAD)')));
    assert.ok(ngOut.errors.some(e => e.includes('data/bad.json') && e.includes('invalid JSON')));
  } finally {
    fs.rmSync(noGitWs, { recursive: true, force: true });
  }
});

test('dept-gate architect: studio workspace runs validate-skills purity and marks check-sync NOT_ASSESSED', () => {
  const ws = makeTempDir('gs-arch-ws-');
  try {
    const skillsDir = path.join(ws, '.agent', 'skills');
    const genDir = path.join(skillsDir, 'general', 'clean');
    const rolesDir = path.join(skillsDir, 'roles');
    const handoffDir = path.join(ws, '.agent-runs', 'handoffs');
    fs.mkdirSync(genDir, { recursive: true });
    fs.mkdirSync(rolesDir, { recursive: true });
    fs.mkdirSync(handoffDir, { recursive: true });
    fs.writeFileSync(path.join(ws, '.agent', 'PREFLIGHT.md'), '# Preflight\n', 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'README.md'), '# Skills\n', 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'general', 'README.md'), '# General\n', 'utf8');
    fs.writeFileSync(path.join(rolesDir, 'README.md'), '# Roles\n', 'utf8');
    fs.writeFileSync(
      path.join(genDir, 'SKILL.md'),
      `---\nname: clean\nversion: "1.0.0"\nreleased: "2026-12-31"\ndescription: "Clean general skill. Not for projects."\n---\n# Clean\n\n## Gotchas\n- None.\n`,
      'utf8'
    );
    const handoff = path.join(handoffDir, '99-arch.md');
    fs.writeFileSync(
      handoff,
      `Status: VERIFIED\nEvidence: [confirmed] .agent/skills/general/clean/SKILL.md#L1\nMeasurements: (none)\nNotes / Risks: studio workspace check.\n`,
      'utf8'
    );

    let res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'architect', '--project', ws, '--handoff', handoff, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 0);
    const passOut = JSON.parse(res.stdout);
    assert.equal(passOut.status, 'VERIFIED');
    assert.ok(passOut.warnings.some(w => w.includes('check-sync: NOT_ASSESSED (studio workspace)')));

    // Directory under Projects/ with studio markers must NOT bypass check-sync.
    const fakeProj = path.join(ws, 'Projects', 'fake-ws');
    fs.mkdirSync(path.join(fakeProj, '.agent', 'skills', 'general'), { recursive: true });
    fs.mkdirSync(path.join(fakeProj, '.agent', 'skills', 'roles'), { recursive: true });
    fs.writeFileSync(path.join(fakeProj, '.agent', 'PREFLIGHT.md'), '# Fake\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'architect', '--project', fakeProj, '--handoff', handoff, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const fakeOut = JSON.parse(res.stdout);
    assert.ok(!fakeOut.warnings.some(w => w.includes('studio workspace')));
    assert.ok(fakeOut.errors.some(e => e.includes('Architect sync check failed')));

    fs.appendFileSync(path.join(genDir, 'SKILL.md'), '\nLeaks darking-saga.\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'dept-gate.mjs'), [
      '--role', 'architect', '--project', ws, '--handoff', handoff, '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const failOut = JSON.parse(res.stdout);
    assert.equal(failOut.status, 'BLOCKED');
    assert.ok(failOut.warnings.some(w => w.includes('check-sync: NOT_ASSESSED (studio workspace)')));
    assert.ok(failOut.errors.some(e => e.includes('validate-skills failed')));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('validate-skills --general-purity: catches FK-<n> producer packet labels case-insensitively', () => {
  const ws = makeTempDir('gs-purity-fk-');
  try {
    const skillsDir = path.join(ws, '.agent', 'skills');
    const genDir = path.join(skillsDir, 'general', 'sample');
    fs.mkdirSync(genDir, { recursive: true });
    fs.writeFileSync(path.join(skillsDir, 'README.md'), '# Skills\n', 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'general', 'README.md'), '# General\n', 'utf8');
    fs.writeFileSync(
      path.join(genDir, 'SKILL.md'),
      [
        '---',
        'name: sample',
        'version: "1.0.0"',
        'released: "2026-12-31"',
        'description: "Sample skill for FK label check. Not for production."',
        '---',
        '# Sample',
        'References FK-2 and fk-14 packet labels.',
        'Allowed FK-9 note. <!-- purity-allow: FK-9 example note -->',
        'Safe token: FK-abc and AFK-1 are ignored.',
        '## Gotchas',
        '- None.'
      ].join('\n'),
      'utf8'
    );
    const res = runNode(path.join(TOOLS_DIR, 'validate-skills.mjs'), [
      '--root', skillsDir, '--strict', '--general-purity', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const out = JSON.parse(res.stdout);
    const entry = out.purityFindings[0];
    assert.equal(entry.count, 2);
    assert.deepEqual(entry.terms, ['FK-2', 'fk-14']);
    assert.equal(out.purityAllowed.filter(a => a.value === 'FK-9').length, 1);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('R3-03: validate-skills counter-example fence is never skipped alongside example', () => {
  const ws = makeTempDir('gs-purity-ce-');
  try {
    const skillsDir = path.join(ws, '.agent', 'skills');
    const genDir = path.join(skillsDir, 'general', 'sample');
    fs.mkdirSync(genDir, { recursive: true });
    fs.writeFileSync(path.join(skillsDir, 'README.md'), '# Skills\n', 'utf8');
    fs.writeFileSync(path.join(skillsDir, 'general', 'README.md'), '# General\n', 'utf8');
    fs.writeFileSync(
      path.join(genDir, 'SKILL.md'),
      [
        '---',
        'name: sample',
        'version: "1.0.0"',
        'released: "2026-12-31"',
        'description: "Sample skill for counter-example fence check. Not for production."',
        '---',
        '# Sample',
        '```example counter-example',
        'VRoid',
        '```',
        '```counter-example example',
        'Nano Banana',
        '```',
        '```example',
        'VRoid',
        '```',
        '## Gotchas',
        '- None.'
      ].join('\n'),
      'utf8'
    );
    const res = runNode(path.join(TOOLS_DIR, 'validate-skills.mjs'), [
      '--root', skillsDir, '--strict', '--general-purity', '--json'
    ], { env: { STUDIO_WORKSPACE: ws } });
    assert.equal(res.status, 1);
    const out = JSON.parse(res.stdout);
    const entry = out.purityFindings[0];
    assert.equal(entry.count, 2);
    assert.deepEqual(entry.terms, ['VRoid', 'Nano Banana']);
    assert.ok(out.purityAllowed.some(a => a.kind === 'fence' && a.value === 'VRoid' && a.line === 15));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('R3-04: check-sync rejects explicit whitespace-only rationale distinct from omitted', () => {
  const ws = makeTempDir('gs-sync-ws-rat-');
  const proj = path.join(ws, 'Projects', 'test-game');
  createMinimalProject(proj);
  try {
    const itemsPath = path.join(proj, 'data', 'items.json');
    fs.writeFileSync(itemsPath, JSON.stringify({ lines: Array.from({ length: 10 }, (_, i) => i) }, null, 2), 'utf8');
    spawnSync('git', ['init'], { cwd: proj });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: proj });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: proj });
    spawnSync('git', ['add', '.'], { cwd: proj });
    spawnSync('git', ['commit', '-m', 'init'], { cwd: proj });

    fs.writeFileSync(itemsPath, JSON.stringify({ lines: Array.from({ length: 240 }, (_, i) => i) }, null, 2), 'utf8');

    // Omitted rationale warns CONCERNS with 0 errors in non-strict mode.
    let res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json']);
    assert.equal(res.status, 0);
    const omittedOut = JSON.parse(res.stdout);
    assert.equal(omittedOut.errors.length, 0);
    assert.equal(omittedOut.concerns.length, 1);

    // Explicit whitespace-only and empty flags are errors even in non-strict mode.
    for (const badVal of ['            ', '']) {
      res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--json-delta-rationale', badVal, '--json']);
      assert.equal(res.status, 1);
      const badOut = JSON.parse(res.stdout);
      assert.ok(badOut.errors.some(e => /invalid.*rationale.*empty/i.test(e)), JSON.stringify(badOut.errors));
      assert.equal(badOut.concerns.length, 1);
    }

    // Explicit whitespace-only handoff rationale is rejected without reading the next line.
    const handoff = path.join(ws, 'handoff.md');
    fs.writeFileSync(handoff, 'Status: VERIFIED\njson_delta_rationale:    \nNotes: next line text\n', 'utf8');
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--handoff', handoff, '--json']);
    assert.equal(res.status, 1);
    const hOut = JSON.parse(res.stdout);
    assert.ok(hOut.errors.some(e => /invalid.*rationale.*empty/i.test(e)), JSON.stringify(hOut.errors));

    // Valid rationale clears CONCERNS in strict mode.
    res = runNode(path.join(TOOLS_DIR, 'check-sync.mjs'), ['--project', proj, '--strict', '--json-delta-rationale', 'Bulk item import for release', '--json']);
    assert.equal(res.status, 0);
    assert.equal(JSON.parse(res.stdout).concerns.length, 0);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('R3-05: .gitignore drops obsolete /skills-lab rule and ignores /.worktrees/', () => {
  const lines = fs.readFileSync(path.join(WORKSPACE_ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
  assert.ok(!lines.includes('/skills-lab/**/outputs/'));
  assert.ok(lines.includes('/.worktrees/'));
  assert.ok(lines.includes('/Artist-lab/skills-lab/**/outputs/'));

  const wt = spawnSync('git', ['check-ignore', '--no-index', '.worktrees/probe'], { cwd: WORKSPACE_ROOT, encoding: 'utf8' });
  assert.equal(wt.status, 0);
  const newOut = spawnSync('git', ['check-ignore', '--no-index', 'Artist-lab/skills-lab/demo/outputs/a.png'], { cwd: WORKSPACE_ROOT, encoding: 'utf8' });
  assert.equal(newOut.status, 0);
  const oldOut = spawnSync('git', ['check-ignore', '--no-index', 'skills-lab/demo/outputs/a.png'], { cwd: WORKSPACE_ROOT, encoding: 'utf8' });
  assert.equal(oldOut.status, 1);
});
