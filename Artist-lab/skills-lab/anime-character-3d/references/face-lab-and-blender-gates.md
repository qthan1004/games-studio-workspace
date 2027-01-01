# Anime Character 3D Lab Runbook (`L0 -> L4`, `Face_Lab` Replay & Blender `5.3` QA)

Companion runbook for [`SKILL.md`](../SKILL.md). Every command uses workspace-relative paths or OS temp variables (`$env:TEMP` / `$TMPDIR`) and keeps `0` third-party mesh bytes in game deliverables.

---

## 1. Selective `Sections.json` Lookup (`toyxyz` Pin `22ed72c`)

Read only the sections needed for the active gate from `Artist-lab/Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Guide.md` using the 1-based inclusive line ranges in [`Sections.json`](../../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Sections.json):

| Section Key | Line Range in `Guide.md` | Use At Stage |
|---|---|---|
| `REF-1` .. `REF-4` | `11–131` | `L1` (`G0`): view registration, 5-row surface/split cues, observed vs estimated |
| `MESH-1` | `132–198` | `L1–L2` (`G0–G1`): base density, subdivision, topology hygiene |
| `HEAD-0` .. `HEAD-2` | `255–312` | `L2` (`G1`): face planes, jaw corner under ear (`35°–45°`), 4-loop edge flow |
| `EYE-0`, `KEY-0` .. `KEY-1` | `313–361` | `L2` (`G1`): 3-part eyes (`Sclera`, concave `Iris`, 3D lashes), blink/mouth keys |
| `HAIR-0` .. `HAIR-4` | `362–548` | `L3` (`G2`): hair mass vs cards, ear-root contact, saddle splits, brow-through-bangs |
| `SHD-0` | `607–659` | `L3` (`G2`): smooth transferred normals, Face SDF, cel ramp, shadow-safe outline |
| `QA-6` | `660–738` | `L2–L4` (`G1–G3`): multi-angle check, blink/open-mouth tests, export verification |

Skip `MESH-2` and `OUT-0..2` on head-only tasks and note the exclusion in your lab handoff.

---

## 2. `L0` — `Face_Lab` Byte-Identical Replay Smoke Check

Before measuring a new character, prove the local `Face_Lab` engine replays deterministically into an **isolated temp/untracked directory** (never pollute `Face_Lab/Engine/` with output folders):

```powershell
# Run from workspace root (Windows PowerShell 5.1)
$engineDir = "Artist-lab/Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/Face_Lab/Engine"
$tmpRoot = Join-Path $env:TEMP ("facelab-replay-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$run1 = Join-Path $tmpRoot "run1"
$run2 = Join-Path $tmpRoot "run2"
New-Item -ItemType Directory -Path $tmpRoot -Force | Out-Null

try {
  Push-Location $engineDir
  node agent.cjs GuidedExample.json $run1
  node agent.cjs (Join-Path $run1 "Edit.json") $run2
  foreach ($f in @("Fit.json", "Fit.obj", "Fit.glb")) {
    $h1 = (Get-FileHash -Algorithm SHA256 (Join-Path $run1 $f)).Hash
    $h2 = (Get-FileHash -Algorithm SHA256 (Join-Path $run2 $f)).Hash
    if ($h1 -ne $h2) { throw "Byte mismatch on $f ($h1 != $h2)" }
    Write-Output "PASS $f SHA256=$h1"
  }
} finally {
  Pop-Location
  if (Test-Path $tmpRoot) { Remove-Item -Recurse -Force $tmpRoot }
}
```

**Expected `L0` verification items:**
- `agent.cjs` exits `0` with `{"ok":true,...}` on both `GuidedExample.json` (`run1`) and `run1/Edit.json` (`run2`).
- `Fit.json`, `Fit.obj`, and `Fit.glb` match **byte-for-byte** (identical SHA-256 hashes).
- Inspect `Lines.svg`, `Profile.svg`, `Report.json`, and `Preview.png` in `run1` when calibrating a new job.
- Keep `editDefaults` untouched when editing `Edit.json`; leave `profileMode` at `"features"` unless the Director explicitly requests `"exact"`.
- Query full input contract anytime with `node agent.cjs --schema`.

---

## 3. `L1` — Reference Registration & Intake Gate (`G0`)

1. **Separate Views & Anatomy:**
   - Align front (`0°`) and side (`90°`) sheets to a shared scale (`W` = half face width at eye level; `H` = eye level to chin tip).
   - **Withhold the `3/4` view** during initial fitting so it serves as an independent validation angle at `L2`.
   - Never mistake the concave rear shell of a face-mask reference for the occipital back of the skull; source skull, ear, and jaw-return landmarks from a full bald head sheet when available.
2. **Strict File Separation:** Store raw pixel observations (`observations.json`), editable handle deltas (`Edit.json`), and solved diagnostics (`solved-fit/`) separately — never overwrite raw observations. Keep personal names, local absolute paths, and raw source filenames out of JSON jobs and rendered annotations.
3. **Run `G0` Intake Lock:**

```powershell
node .agent/tools/step-gate.mjs check --workflow character-fit --gate G0 --asset-dir <lab_asset_dir> --piece head_bare --json
```

If `step-gate.mjs` returns `BLOCKED_NEEDS_SPLITTING`, stop immediately and propose separating clean RGBA sub-material plates (`2d/parts/*.png`) via `ComfyUI` or `image-generator` before entering `L2`.

---

## 4. `L2` — Bare-Face Mesh Construction & Form Gate (`G1`)

**Free Solution Choice:** Choose whichever modeling track best hits the character's likeness (`Face_Lab` diagnostic measurements -> clean-room studio Blender mesh, direct `Poly-by-Poly` 4-loop cage, `Sculpt + Retopo`, `Geometry Nodes`, or `MPFB2` base). You may freely switch methods across retry loops (`<= 3` loops before `🚨 Andon`).

**Form & Topology Targets (`phase: master` — Measure-Only, Zero Poly Caps):**
- Trace each eye opening and mouth opening in `6` segments (`3` upper + `3` lower).
- Verify coarse connected cage first, then apply `1x` subdivision and refit; capture renders of **both** stages.
- Maintain clean jaw-corner plane change below the ear (`35°–45°`), narrow nasal bridge with soft philtrum/chin return (avoiding harsh under-nose shadow triangles), separate `3`-part eyes (`Sclera`, concave `Iris`, 3D lashes), and a sealed `mouth bag` with teeth/tongue.
- Do **not** use `Face_Lab/Wrap/fit.cjs` on head-only experiments (it generates full-body geometry).

**Headless Blender `5.3` & Lookdev Checks (`bench_01..03`):**

```powershell
# 1. Mesh topology audit (Master phase: report counts only, gate non-manifold/UV/crossing)
"<BLENDER_EXE>" --background --factory-startup --python Artist-lab/Osterra-Artist-Workflow-Lab/bench_03_quad_audit_and_hard_blockout/audit_game_mesh.py -- --input <lab_asset_dir>/parts/head_bare.glb --out-json <lab_asset_dir>/proof/head_bare_audit.json --budget-mode report --skip-reopen

# 2. Silhouette overlay (0 deg & 90 deg) + full diagnostic Human Audit Pack sheets in proof/ (>= 960 px, >= 3 384x384 macro crops, flat_id_alpha RGBA alpha=0 >= 0.05 zero BackKey wash, wireframe_sheet, matcap_orientation_sheet, topology_dump)
python Artist-lab/Osterra-Artist-Workflow-Lab/bench_01_lookdev_loop/compare_lookdev.py overlay --ref <ref_front_png> --render <lab_asset_dir>/proof/front_0.png --target-length-m 0.24 --out-png <lab_asset_dir>/proof/overlay_front.png --out-json <lab_asset_dir>/proof/overlay_front.json
python Artist-lab/Osterra-Artist-Workflow-Lab/bench_01_lookdev_loop/compare_lookdev.py sheet --angles-dir <lab_asset_dir>/proof/angles --out <lab_asset_dir>/proof/head_bare_g1_sheet.png
```

**`Author != Judge` Submission, Independent `ROLE: art-qa` & `producer` `G1` Lock:**
1. **`ROLE: art-audio` (Author)** writes `proof/head_bare_g1_submission.json` (`schema_version: 1`, `workflow: "character-fit"`, `gate: "G1"`, `piece: "head_bare"`, `mode: "3d"`, `surface_class: "organic_subd"`, `topology_contract: "subd_quad"`, `target_path`, `target_sha256`, `visual_sheets`, `macro_crops`, `flat_id_alpha`, `wireframe_sheet`, `matcap_orientation_sheet`, `topology_dump`, `paired_views`, `color_swatches`, `aperture_rois`) — author is **banned** from writing `qc_evidence/` or running `G1` / `prune-qc`.
2. **Fresh `Point >= 4` `ROLE: art-qa`** (blind to `3d/generators/*.py`) runs `node .agent/tools/art-qa-measure.mjs measure --asset-dir <lab_asset_dir> --submission proof/head_bare_g1_submission.json --out-stem head_bare_g1 --json`, grades `W6a` (`Track A H1`) + `W6b` (`Track B H2`), and writes `qc_evidence/head_bare_g1.qa.json` + **`5–12` non-empty Vietnamese lines** in `qc_evidence/head_bare_g1.md` (`- Kết luận: ĐÚNG | SAI | CẦN CHỈNH`, `- Điểm khớp: Track A ...% | Track B ...%`, optional `- Giải trình góc nhìn:`, mandatory `- Trace gốc lỗi:` on `< 95%`/fail, `- Prompt / Solution Delta:`).
3. **`producer`** verifies `G1` (`min(Track A, Track B) >= 95.0%`, `>= 90%` subscores, `<= +5.0%` inflation cap, `11` Hard Vetoes):

```powershell
node .agent/tools/step-gate.mjs check --workflow character-fit --gate G1 --asset-dir <lab_asset_dir> --piece head_bare --target parts/head_bare.glb --proof proof/front_0.png,proof/side_90.png --qc-pair qc_evidence/head_bare_g1.md --json
```

*(Add `--replay-a <run1/Fit.glb> --replay-b <run2/Fit.glb>` when verifying deterministic replay; add `--allow-open-boundary` only for intentionally open neck/mask base shells.)*

---

## 5. `L3` — Hair Layers & Anime NPR Shading Gate (`G2`)

Only start hair after bare-face `G1` passes (hair hides skull, jaw, and socket errors).

1. **Lock Hair Method & One Layer at a Time:** Confirm `thick_mesh` vs `hair_cards` with the Director, then pass `G0` for `1` isolated layer (`L1_base_cap`, `L2_front_bangs`, `L3_side_locks`, `L4_back_hair`):
   ```powershell
   node .agent/tools/step-gate.mjs check --workflow hair-npr --gate G0 --asset-dir <lab_asset_dir> --piece L2_front_bangs --hair-method thick_mesh --json
   ```
2. **Hair Volume & Root Seating:** Avoid chopping a unified hair sweep into spiky cylinders; use smooth two-border ribbons or clean SubD/sculpt masses with saddle splits where locks separate. Seat hairline roots and inner back-hair liners tightly behind the ear-root notch (`dot(p-q, n)` check) and run a `Flat-ID` sweep from below/behind to verify `0` scalp or nape gaps.
3. **Anime NPR Shading & Expression Checks (`bench_02_npr_shaders_and_sdf/`):**
   - Transfer smooth face/hair normals from hidden proxy cages (`Face_Proxy_Mask`, `Hair_Proxy_Dome`) via `Data Transfer`.
   - Apply `2-Step Toon Cel-Shade` + `Face SDF` (`pack_soft_field_sdf.py` / `bake_contact_shade.py` pattern), `HAIR-4` brow visibility through bangs, and `Inverted-Hull` ink outline with `Light Path -> Is Shadow Ray -> Transparent` plus vertex-weight tip tapering.
   - Verify `360°` directional light sweep and eye-blink closure (`0`, `0.48`, `0.98`) with zero iris or lash poke-through.
4. **Submit `G2`, Grade via Fresh `ROLE: art-qa` & Verify (`producer`):** Author exports `uv_checker_sheet >= 960` px, `color_swatches` (`CIEDE2000`), light-sweep/blink proofs, and `proof/L2_front_bangs_g2_submission.json`; fresh `Point >= 4` `ROLE: art-qa` runs `art-qa-measure.mjs` (`W6a`/`W6b`) into `qc_evidence/L2_front_bangs_g2.{qa.json,md}`; `producer` runs:

```powershell
node .agent/tools/step-gate.mjs check --workflow hair-npr --gate G2 --asset-dir <lab_asset_dir> --piece L2_front_bangs --target parts/L2_front_bangs.glb --proof proof/light_sweep_a.png,proof/light_sweep_b.png --qc-pair qc_evidence/L2_front_bangs_g2.md --json
```

---

## 6. `L4` — Fresh GLB Reopen, Blind A/B, Non-Regression & Approval (`G3 -> G4`)

1. **Fresh Headless Blender `.glb` Reopen (`bench_03` + `bench_05`):** Never trust exporter logs alone. Reopen the exported `.glb` in a fresh factory-startup Blender process to write full mesh/topology metrics (`proof/reopen_audit.json`), verify material colors, reported `tris`, custom normals, and semantic custom properties (`verify_glb_props.py`), then emit schema-valid `proof/reopen_report.json`:
   ```powershell
   # 1a. Reopen exported GLB in fresh factory-startup Blender and write full audit JSON
   "<BLENDER_EXE>" --background --factory-startup --python Artist-lab/Osterra-Artist-Workflow-Lab/bench_03_quad_audit_and_hard_blockout/audit_game_mesh.py -- --input <lab_asset_dir>/assembled/head_full.glb --out-json <lab_asset_dir>/proof/reopen_audit.json --budget-mode report

   # 1b. Emit schema-valid proof/reopen_report.json (checks tris > 0, non_manifold_edges === 0, material_count >= 1 & valid GLB material colors)
   node -e "const fs=require('fs'),a=JSON.parse(fs.readFileSync('<lab_asset_dir>/proof/reopen_audit.json','utf8')),b=fs.readFileSync('<lab_asset_dir>/assembled/head_full.glb'),g=(b.length>=20&&b.toString('ascii',0,4)==='glTF'&&b.readUInt32LE(16)===0x4E4F534A)?JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString('utf8')):{},mats=g.materials||[],colorsOk=mats.length>=1&&mats.every(m=>{const p=m.pbrMetallicRoughness,c=p?.baseColorFactor;return Boolean((p&&(c===undefined||(Array.isArray(c)&&c.length===4&&c.every(n=>Number.isFinite(n)&&n>=0&&n<=1))))||m.emissiveFactor||m.emissiveTexture);}),materials_ok=a.material_count>=1&&colorsOk,ok=a.tris>0&&a.non_manifold_edges===0&&materials_ok;fs.writeFileSync('<lab_asset_dir>/proof/reopen_report.json',JSON.stringify({ok,tris:a.tris,materials_ok},null,2)+'\n');process.exitCode=ok?0:1;"
   ```
   Confirm visually in the reopened Blender render that material colors match the approved lookdev before advancing; `proof/reopen_report.json` must emit `{ "ok": true, "tris": <audit.tris>, "materials_ok": <audit.material_count >= 1> }` with `non_manifold_edges === 0` and material color checks passing.
2. **Non-Regression & Blind Order-Swapped A/B (`bench_01`):**
   ```powershell
   python Artist-lab/Osterra-Artist-Workflow-Lab/bench_01_lookdev_loop/compare_lookdev.py nonregress --parent <prev_audit.json> --candidate <lab_asset_dir>/proof/reopen_audit.json --out-json <lab_asset_dir>/proof/nonregress.json
   python Artist-lab/Osterra-Artist-Workflow-Lab/bench_01_lookdev_loop/compare_lookdev.py blindpairs --a <prev_angles_dir> --b <lab_asset_dir>/proof/angles --out <lab_asset_dir>/proof/blind_ab
   ```
   Always judge with the character reference sheet side by side: beating a weak previous build while missing character likeness is still a **FAIL**.
3. **Submit `G3`, Grade via Fresh `ROLE: art-qa` & Verify (`producer`):** Author emits `proof/head_bare_g3_submission.json` (full diagnostic sheets + `flat_id_alpha` + `uv_checker_sheet` + reopen/blind/nonregress reports); fresh `Point >= 4` `ROLE: art-qa` runs `art-qa-measure.mjs` (`W6a`/`W6b`) writing `qc_evidence/head_g3.{qa.json,md}`; `producer` runs:
   ```powershell
   node .agent/tools/step-gate.mjs check --workflow character-fit --gate G3 --asset-dir <lab_asset_dir> --piece head_bare --single-piece-delivery --reopen-report proof/reopen_report.json --nonregress-report proof/nonregress.json --blind-report proof/blind_result.json --qc-pair qc_evidence/head_g3.md --json
   ```
   *(Passes canonical `--reopen-report proof/reopen_report.json`; `step-gate.mjs` also accepts the standard `audit_game_mesh.py` audit schema (`tris > 0`, `non_manifold_edges === 0`, `material_count > 0`) directly. For multi-part assemblies, pass `--graph assembly_graph.json --runtime assembled/<asset>.glb` instead of `--single-piece-delivery`.)*
4. **Director Approval, `G4` QC Prune & Persistent `Human Audit Pack`:** Immediately after the Director approves the asset, `producer` removes temporary `qc_evidence/` while preserving `proof/` permanently (`.blend`, `.glb`, all diagnostic sheets, `submission.json`, `art-qa-measure.mjs` JSON) for random `H1`/`H2` spot-checks (`False-Pass Ratchet` revokes any caught defect to `ITERATING` + permanent Canary Regression Test):
   ```powershell
   node .agent/tools/step-gate.mjs prune-qc --asset-dir <lab_asset_dir> --approved --dry-run --json
   node .agent/tools/step-gate.mjs prune-qc --asset-dir <lab_asset_dir> --approved --json
   ```

---

## 7. R&D License & Clean-Room Firewall

| Source | License / Status | Allowed Lab Usage | Hard Boundary |
|---|---|---|---|
| `toyxyz/Anime-Character-AI-Guide` (`22ed72c`) | Engine/tools `MIT`; guide/presets/meshes `CC BY 4.0` ([`LICENSING.md`](../../../Osterra-Artist-Workflow-Lab/bench_04_external_rnd_refs/external_refs/Anime-Character-AI-Guide/LICENSING.md)) | Selective method lookup (`Sections.json`), local `Face_Lab` diagnostic fitting & replay checks | **`0` third-party mesh or preset bytes** shipped into game or final deliverables; studio production geometry must be clean-room authored |
| `aigamedev916/anime-body` (`v0.2.0`) | Code `Apache-2.0`; data `Model Data Terms 1.1` | Proportion/rig study only (`reference-only`) | Do not bundle base mesh or included VRoid beta hair |
| `NVIDIA SceneAnything` | Paper concepts (`arXiv:2611.25340v1`); `.blend` unlicensed | Local R&D pattern study (prototype -> instance, non-regression, blind A/B) | Never redistribute `.blend` or derive meshes |
| `maravillalabs/mazat` | **PERMANENTLY BANNED** | **NONE** | Excluded studio-wide (`2026-12-29`: renamed `.vroidcustomitem` -> `.mazatitem` keeping content hashes) |
