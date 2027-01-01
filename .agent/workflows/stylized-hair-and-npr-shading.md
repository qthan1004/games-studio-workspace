---
name: stylized-hair-and-npr-shading
version: "1.0.0"
released: "2027-01-01"
description: Hands-on G0-G4 tactical workflow for stylized 3D hair construction (continuous upper mantle, quad saddle forks, behind-ear skull groove anchoring, Two-Border Ribbon P(s,u) with parallel transport) and anime NPR shading (flow UVs, proxy dome/mask Data Transfer normals, 2-Step Cel-Shade, Head-Bone Face SDF, HAIR-4 brow/eye opacity gradient, and Inverted-Hull variable outlines with Shadow-Ray Bypass).
---

# Workflow W4: Stylized Hair Construction & Anime NPR Shading (`G0 -> G4`)

Used by [character-gen](../skills/general/character-gen/SKILL.md) and [art-audio](../skills/roles/art-audio/SKILL.md) after the base head/body passes [W3](multi-view-character.md) `G1`. **Lock Step-Gates & Evidence via `step-gate.mjs`; keep geometry and shader authoring solutions free.**

## Free Tactical Toolbox vs Hard `step-gate.mjs` Goals (`G0 -> G4`)

Workers freely choose or switch between **Two-Border Ribbons**, **Curves**, **SubD Poly-by-Poly**, **Sculpt + Retopo**, or **Geometry Nodes** inside single-piece directories (`parts/`, `sculpt/`, `proof/`, `qc_evidence/`). [`hooks/art-step-guard.mjs`](../hooks/art-step-guard.mjs) blocks `assembled/` and `showcase/` writes until `G0` and `G1` both `PASS`.

| Gate | Free Tactical Toolbox & Anti-Traps | Hard Goal Verified by `step-gate.mjs` |
|---|---|---|
| **G0 · Hair Layer-Pack & Method Lock** | Verify separated layer sub-materials (`L1` BaseCap, `L2` FrontBangs, `L3` SideLocks, `L4` BackHair via [W1](art-material-intake-and-split.md)), ask the Director to pick **`thick_mesh`** vs **`hair_cards`**, and lock **`1` active piece/layer**. | `step-gate.mjs check --workflow hair-npr --gate G0 --hair-method <thick_mesh|hair_cards> --piece <layer>`: Valid RGBA sub-materials exist (`0` -> `BLOCKED_NEEDS_SPLITTING`), method recorded, `active_piece` locked. |
| **G1 · Soft Mantle, Ear-Groove Roots & Ribbons (Clay)** | Build continuous upper mantle -> lower `quad saddle` forks; anchor behind-ear hairline to skull groove (`dot(p - q, n)`); sculpt/generate soft `Two-Border Ribbon` `P(s,u)` locks with asymmetric bevel and one-border-early S-tips. **Anti-Trap:** Spiky bundles of uniform cylinder tubes or anchoring hair to the outer ear rim. | `step-gate.mjs check --workflow hair-npr --gate G1`: `0` non-manifold edges after `0.0001 mm` weld (`overSharedEdges === 0` for `hair_cards`), `0` degenerate tris, `Flat-ID` scalp scan `0` leaks, `>= 2` gray-clay `0°/45°/90°/180°` renders + passing `5–10`-line Vietnamese `qc_evidence/`. |
| **G2 · Flow UVs, Proxy Normals, Cel-Shade, SDF, `HAIR-4` & Outline** | Flow-aligned UVs (`U` width, `V` root->tip), `Hair_Proxy_Dome` / `Face_Proxy_Mask` `Data Transfer` custom normals, `2-Step Toon Cel-Shade` + RGBA mask, `Head-Bone Face SDF`, `HAIR-4` brow/eye opacity gradient, `Inverted-Hull` variable vertex-weighted outline with `Is Shadow Ray -> Transparent`. | `step-gate.mjs check --workflow hair-npr --gate G2`: Valid `TEXCOORD_0` + `materials >= 1`, `360°` light-sweep + blink test (`0` iris bleed through closed lid, `0` outline self-shadow) + `CIELAB DeltaE` token check (`>= 2` proofs) + passing `qc_evidence/` (`<= 3x` retry/solution-switch cap). |
| **G3 · Fresh GLB Reopen, Blind A/B & Layer Progression** | Reopen exported `.glb` fresh checking colors, custom normals, outline shell/fallback, UVs, and `tris`; pass blind `A/B + B/A + A/A` + non-regression before starting the next layer (`L1 -> L2 -> L3 -> L4`). | `step-gate.mjs check --workflow hair-npr --gate G3`: `--reopen-report`, `--blind-report`, `--nonregress-report`, and passing `qc_evidence/` (`--single-piece-delivery` or `--graph`). |
| **G4 · Approved Cleanup** | Immediately after Director approval, delete temporary QC pairs (`dept-gate.mjs` rejects leaked `qc_evidence/` in `<asset_root>/`). | `step-gate.mjs prune-qc --asset-dir <dir> --approved`: Deletes `qc_evidence/` cleanly (`0` temporary QC files left). |

---

## Step 1 (`G0`) — Layer-Pack Intake, `thick_mesh` vs `hair_cards` & 1-Piece Lock

1. Inventory separated hair sub-materials via [W1](art-material-intake-and-split.md): typically **`L1` BaseCap / Scalp Backing**, **`L2` FrontBangs**, **`L3` SideLocks**, and **`L4` BackHair** (adapt to the design).
2. **Confirm Hair Method Upfront:** Check whether the Director selected **`thick_mesh`** (closed volume with physical thickness) or **`hair_cards`** (open alpha-masked sheets). Never infer silently from a concept image or triangle budget; ask before generating geometry.
3. **Lock `1` Piece at a Time:** Complete `G1 -> G3` on one sub-layer/piece before opening the next:

```bash
node .agent/tools/step-gate.mjs check --workflow hair-npr --gate G0 --asset-dir <dir> --piece L1_basecap --hair-method <thick_mesh|hair_cards> --json
```

## Step 2 (`G1`) — Soft Hair Massing, Ear-Groove Anchoring & Two-Border Ribbons (`Clay`)

**Explicit Anti-Traps:** Reject shredding a cohesive upper hair sheet into a spiky bundle of uniform procedural cylinders, and reject offsetting the hairline from the projecting outer ear rim (which leaves an exposed bald stripe behind the ear).

Apply any combination of **Two-Border Ribbons**, **Curves**, **SubD Poly-by-Poly**, **Sculpt + Retopo**, or **Geometry Nodes** that meets these structural standards:

1. **Continuous Upper Mantle vs Lower `quad saddle` Fork:** Keep joined upper hair as one continuous smooth volume down to the observed split; open each true downstream branch via a shared **`quad saddle`** junction (outer borders continue uninterrupted, new inner borders share the split vertex and diverge cleanly with zero pasted tubes or internal caps).
2. **Behind-Ear Skull Groove Root Anchoring (`dot(p - q, n)`):** With hair hidden, separate the ear's skull attachment curve from its projecting outer rim. Seat hidden hairline margins tight against the **skull groove behind the ear root**, projecting only onto the target skull patch (never snapping onto the ear). Verify coverage by checking signed local offset `dot(p - q, n)` along the attachment curve (`n` = outward skull normal at projection `q`).
3. **`Flat-ID` Scalp, Ear & Nape Coverage Scan:** Assign contrasting flat ID colors to protected scalp skin, ears, backing, and active locks with outlines, lighting, and transparency OFF. Sweep `0°`, `45°`, `90°`, `180°`, crown, behind-ear elevations, and low upward nape views -> **`0` unintended skin leaks** before adding fine strands.
4. **Two-Border Ribbon Surface `P(s, u)` (Free Option for Crisp Stylized Locks):**
   - Pair left and right 3D borders `L(s)` and `R(s)` by normalized arc length at matching turn landmarks.
   - Transport the transverse axis `W` along tangent `T` via **parallel transport** (smallest rotation from station to station — avoiding fixed world-up flips at vertical bends) with consistent outward normal `N(s)`.
   - Sample across lateral coordinate `u in [0, 1]` using `P(s, u) = (1 - u)L(s) + uR(s) + H(s, u)N(s)` (`H = 0` at borders).
   - **Asymmetric Bevel & One-Border-Early S-Tip:** Place the interior ridge off-center (one gently rounded side, one sharper beveled edge — never uniform cylinders). Shape sweeping S-tips by letting **one border arrive early** while the continuing border curves into a finite micro-quad tip (never collapsing all end vertices onto one pinched point).
5. **Run `step-gate.mjs` G1:** Render `>= 2` neutral gray-clay views (`0°/45°/90°/180°`) + `Flat-ID` check, write paired `5–10`-line Vietnamese `qc_evidence/<stem>.{png,md}`, and run:

```bash
node .agent/tools/step-gate.mjs check --workflow hair-npr --gate G1 --asset-dir <dir> --piece <piece> --mode 3d \
  --target 3d/parts/<piece>.glb --proof proof/<piece>_clay_front_3q.png,proof/<piece>_flatid_rear.png --qc-pair qc_evidence/<stem>.md --json
```

## Step 3 (`G2`) — Flow UVs, Proxy Normals, NPR Cel-Shade, Face SDF, `HAIR-4` & Variable Outlines

1. **Flow-Aligned UVs:** Align `U` across lock width and `V` from root to tip continuously through bends and `quad saddle` forks with clean seam padding so anisotropic highlight bands follow every strand naturally.
2. **Custom Proxy Normals (`Data Transfer`):** Create hidden smooth proxy cages — **`Hair_Proxy_Dome`** over the hair crown/mantle (yielding a continuous angel-ring highlight band across separate locks) and **`Face_Proxy_Mask`** over the front face (eliminating harsh eye-socket/nose shadow breaks). Transfer face-corner custom normals (`Data Transfer`: `Nearest Face Interpolated` or `Projected Face Interpolated`) onto the visible meshes, or author an equivalent smooth directional normal field.
3. **`2-Step Toon Cel-Shade` & RGBA Surface Masks:** Shade via crisp **`2-Step Toon Cel-Shade`** driven by `data/design-tokens.json` (reject default glossy plastic PBR). Pack surface controls cleanly in linear RGBA masks (`R`: specular intensity, `G`: fixed crease/shadow AO, `B`: anisotropic hair highlight / metallic band, `A`: shadow ramp ID).
4. **`Head-Bone Face SDF`:** Transform the key-light vector into the head bone's local forward/right frame and compare the horizontal light angle against a linear face SDF threshold map so nose and cheek shadows turn smoothly across `360°` without jagged polygon artifacts.
5. **`HAIR-4` Brow & Eye Opacity Gradient:** Wherever front bangs or side locks overlap readable brows or eyes, drive a UV-anchored linear transmission mask (`T = clamp(mask * strength, 0, 1)`, `opacity = 1 - T`) returning to `100%` solid hair at roots, silhouette borders, and tips. Respect eyelid and head depth so a **closed eyelid always hides the iris** and profile views never leak the far eye.
6. **`Inverted-Hull` Variable Outline (`Shadow-Ray Bypass`):** Generate flipped-normal outline shells with backface culling driven by **`Vertex Weight` / vertex color thickness** (`0.0x` at fine lock tips, inner eyelid seams, lips, and internal crevices; `1.0x` mid contours; `1.5x` outer silhouette), baked smoothed normals to prevent split-edge gaps, and **`Is Shadow Ray -> Transparent` bypass** so the outline shell never casts dark self-shadows.
7. **Run `step-gate.mjs` G2 & `<= 3` Retry / Solution-Switch Loop:** Render `360°` light-sweep + eye-blink verification + `CIELAB DeltaE` token check (`>= 2` proofs), write paired `qc_evidence/<stem>.{png,md}`, and run:

```bash
node .agent/tools/step-gate.mjs check --workflow hair-npr --gate G2 --asset-dir <dir> --piece <piece> --mode 3d \
  --target 3d/parts/<piece>.glb --proof proof/<piece>_lightsweep.png,proof/<piece>_blink_hair4.png --qc-pair qc_evidence/<stem>.md --json
```

If `G2` fails (`ITERATING`), freely switch geometry/normal/shader tactics across up to **`3` attempts** (logging exact `Prompt / Solution Delta` in `qc_evidence/`). If attempt `3` fails (`andonRecommended: true`), trigger **`🚨 Andon`** to `producer`/Director.

## Step 4 (`G3` -> `G4`) — Fresh GLB Reopen, Blind A/B, Next-Layer Unlock & `prune-qc`

1. **Fresh GLB Reopen (`--reopen-report`):** Reopen the exported `.glb` in a clean session and confirm material colors (`materials_ok: true`), custom normals, outline shell/fallback, UVs, and `tris > 0`.
2. **Blind A/B & Non-Regression (`G3`):** Run locked-camera `A/B + B/A + A/A` blind review (`--blind-report`) and audit non-regression (`--nonregress-report`), then pass `step-gate.mjs check --workflow hair-npr --gate G3 --asset-dir <dir> --single-piece-delivery --reopen-report <reopen.json> --blind-report <blind.json> --nonregress-report <nonregress.json> --qc-pair qc_evidence/<stem>.md --json` (or `--graph assembly_graph.json` once all hair layers `L1..L4` are combined).
3. **Unlock Next Layer:** Record `1` row in `.agent-runs/decisions.tsv` and advance to the next layer (`L1 -> L2 -> L3 -> L4`).
4. **G4 Approved Cleanup:** Immediately after Director approves the final hair asset, run `node .agent/tools/step-gate.mjs prune-qc --asset-dir <dir> --approved --json` so `0` temporary `qc_evidence/` files remain.
