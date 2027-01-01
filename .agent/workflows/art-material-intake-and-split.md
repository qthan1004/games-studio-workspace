---
name: art-material-intake-and-split
version: "1.1.0"
released: "2027-01-01"
description: Hands-on G0-G1 tactical workflow to inventory separated RGBA sub-materials, classify reference marks via the 5-row component table, halt for Director-approved splitting when parts are missing, and submit single-sheet RGBA cutouts (proof/*_g1_submission.json) to independent ROLE: art-qa (W6a/W6b >= 95% dual-track).
---

# Workflow W1: Art Sub-Material Intake & Single-Sheet Split (`G0 -> G1`)

Used by [modular-asset-gen](../skills/general/modular-asset-gen/SKILL.md), [character-gen](../skills/general/character-gen/SKILL.md), and [art-audio](../skills/roles/art-audio/SKILL.md) before any 3D modeling or assembly begins, and graded independently by [art-qa](../skills/roles/art-qa/SKILL.md) ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)). **Lock Step-Gates & `Author != Judge` Evidence via `step-gate.mjs`; keep splitting and cutout solutions free.**

## Free Tactical Toolbox vs Hard `step-gate.mjs` Goals

| Stage | Free Tactical Solutions & Anti-Traps | Hard Goal Verified by `step-gate.mjs` |
|---|---|---|
| **G0 · Intake & 1-Piece Lock** | Scan existing `2d/parts/`, `parts/`, `plates/` for RGBA plates; classify every visual mark via the 5-row table below; define `bleed_px` and non-interleaving `z_index`. **Anti-Trap:** Retroactively slicing a flat composite painting by color (`Whole -> Split`). | `step-gate.mjs check --gate G0`: Finds valid RGBA sub-materials and locks `active_piece` (`1` part). If `0` RGBA parts exist for 3D/character/hair workflows -> returns **`BLOCKED_NEEDS_SPLITTING`** and halts `G1+`. |
| **G1 · Single-Sheet RGBA Cutout & Replay** | Freely pick any local segmentation/diffusion workflow, vector/raster painting tool, or `image-generator` (provider-neutral examples) using **`1-Call-Per-Sheet`** on a flat keyable backdrop with hidden `bleed_px` tabs. Author submits `proof/<part_id>_g1_submission.json` (`>= 2` unique `>= 256x256` `macro_crops`, dark/light `visual_sheets`, `color_swatches`, `aperture_rois`); banned from `qc_evidence/` & `G1`/`prune-qc`. **Anti-Trap:** Baked checkerboards, VFX glow halos, drop shadows, or UI text baked into art. | Fresh `Point >= 4` `ROLE: art-qa` runs `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) -> writes `qc_evidence/<stem>.qa.json` + `5–12`-line Vietnamese `qc_evidence/<stem>.md`. `producer` runs `step-gate.mjs check --workflow intake-split --gate G1 --mode 2d`: true alpha (`hasAlpha === true`), mult-of-4, 2D `--verify` replay (when modular), `min(Track A, Track B) >= 95.0%`, `0` Hard Vetoes. |

---

## Step 1 (`G0`) — Sub-Material Inventory & 5-Row Mark Classification

Before generating or modeling geometry, inspect `assets_source/<category>/<asset_id>/{2d/parts,parts,plates}/` and classify every ambiguous contour or dark mark on the reference using this **5-row component/mark table**:

| # | Mark / Feature Class | Diagnostic Evidence | Required Build Treatment |
|---|---|---|---|
| **1** | **Separate Volume / Layer Overlap** | Silhouette changes across views, T-junction cuts another contour, or part has its own thickness/attachment | Author as an **independent part** with hidden contact `bleed_px` and explicit `z_index` / socket depth order |
| **2** | **Continuous Mass Splitting into Branches** | One upstream volume widens and divides partway along its length (e.g., hair mantle -> locks, pelvis -> legs) | Build **one continuous upstream parent** + branching junction; never slice into disconnected vertical stripes |
| **3** | **Opening / Alpha Cutout / Separation** | Supporting surface behind continues through the region | Cut a true **alpha opening** or physical cavity — never fake holes with dark opaque paint |
| **4** | **Pigment / Stencil / Graphic Pattern** | Mark follows the surface with zero depth step or silhouette change | Author as UV texture or `1:1` **`Mix Color Fac` stencil mask** — zero extra geometry |
| **5** | **Lighting / Drawn Shade / Shader Effect** | Mark moves with light direction, camera angle, or hair-over-brow translucency | Implement in **shader** (cel ramp, Face SDF, or `HAIR-4` opacity gradient) — never cut geometry for shade |

Record each planned part's hidden overlap margin **`bleed_px`** (sockets, collar tuck, under-hem tabs, moving joint coverage) and non-interleaving `z_index` so parts never expose seams during motion or assembly.

## Step 2 (`G0` Gate) — Lock `1` Active Piece or STOP on `BLOCKED_NEEDS_SPLITTING`

Run the mechanical G0 check before creating 3D meshes or assemblies:

```bash
# For modular-3d / character-fit / hair-npr intake verification:
node .agent/tools/step-gate.mjs check --workflow <modular-3d|character-fit|hair-npr> --gate G0 --asset-dir <asset-dir> --piece <part_id> --json

# When intentionally starting a 2D splitting job from a whole reference image:
node .agent/tools/step-gate.mjs check --workflow intake-split --gate G0 --asset-dir <asset-dir> --piece <part_id> --sample <ref.png> --json
```

- **Hard Stop Rule:** When a 3D/character/hair `G0` check returns **`BLOCKED_NEEDS_SPLITTING`**, **STOP immediately**. [`hooks/subagent-dispatch-guard.mjs`](../hooks/subagent-dispatch-guard.mjs) blocks `STEP_GATE: G1|G2` dispatches and [`hooks/art-step-guard.mjs`](../hooks/art-step-guard.mjs) blocks `assembled/`/`showcase/` writes until `G0` passes.
- Present a concise Vietnamese splitting proposal to the Director (local segmentation/diffusion pipeline, manual layered cutout, or `image-generator` single-part plates) listing the exact parts + `bleed_px` and wait for approval.

## Step 3 (`G1`) — Single-Sheet RGBA Cutout, Dark/Light Check & 2D Replay

1. **Single-Sheet Isolation (`1-Call-Per-Sheet`):** Author or extract **one component per sheet** (`2d/parts/<part_id>.png` or `.webp`) on a flat, high-contrast keyable backdrop anchored to `data/design-tokens.json`. Extend concealed socket/tuck regions by `bleed_px` and strip all background pixels to clean `0%` alpha.
2. **Dark & Light Backdrop Verification:** Composite the isolated RGBA cutout over both a **dark** (`#14161A`) and a **light** (`#E8ECEF`) neutral backdrop at native resolution (save as `proof/<part_id>_dark_light.png`). Reject halo fringes, semi-transparent holes, clipped tips, baked checkerboards, or baked UI text.
3. **2D Assembly Replay (`--verify`):** When building modular 2D assets, assemble via the project's deterministic compositor and run `--verify` (exit `0`, `verified: true`, `provenance.json`) per [2D assembly replay](modular-asset-assembly.md#2d-assembly-replay).

## Step 4 (`G1` Author Submission, Independent `art-qa` & `G4` Prune)

1. **`ROLE: art-audio` Author Submission (`Author != Judge`):** Save `proof/<part_id>_dark_light.png`, `>= 2` unique `>= 256x256` `macro_crops`, and `proof/<part_id>_g1_submission.json` (`schema_version: 1`, `workflow: "intake-split"`, `gate: "G1"`, `piece`, `mode: "2d"`, `target_path`, `target_sha256`, `visual_sheets`, `macro_crops`, `paired_views`, `color_swatches`, `aperture_rois`). Author is **banned** (`write-guard.mjs` / `art-step-guard.mjs`) from writing `qc_evidence/` or running `step-gate.mjs check --gate G1` / `prune-qc`.
2. **Fresh-Session `ROLE: art-qa` (`Point >= 4`):** `producer` dispatches `art-qa` (`ASSET_DIR:`, `TARGET_SHA256:`) to run `art-qa-measure.mjs` ([W6a](art-qa-visual-match.md) + [W6b](art-qa-3d-specialist.md)) and write `qc_evidence/<stem>.qa.json` + `5–12` non-empty Vietnamese lines in `qc_evidence/<stem>.md` (`- Kết luận: ĐÚNG | SAI | CẦN CHỈNH`, `- Điểm khớp: Track A ...% | Track B ...%`, optional `- Giải trình góc nhìn:`, mandatory `- Trace gốc lỗi:` on `< 95%`/fail, `- Prompt / Solution Delta:`).
3. **`producer` Mechanical Gate (`G1`) & Retry (`<= 3x`):**

```bash
node .agent/tools/step-gate.mjs check --workflow intake-split --gate G1 --asset-dir <asset-dir> --piece <part_id> --mode 2d \
  --target 2d/parts/<part_id>.png --proof proof/<part_id>_dark_light.png --qc-pair qc_evidence/<stem>.md --json
```

   Verifies provenance (`qaConversationId !== authorConversationId`), `min(Track A, Track B) >= 95.0%`, `>= 90%` per-subscore floor, `<= +5.0%` inflation cap, and `11` Hard Vetoes (`BAKED_CHECKERBOARD_DETECTED`, `COLOR_DELTA_E_BREACH`, etc.). If `ITERATING`, author fixes the `4-Layer Fault Trace` root layer freely across `<= 3` loops (`andonRecommended: true` -> `🚨 Andon`).
4. **`G4` Cleanup on Approval (Persistent `Human Audit Pack`):** Upon Director approval, `producer` deletes temporary `qc_evidence/` while preserving `proof/` for `H1`/`H2` random spot-checks (`False-Pass Ratchet` on any escaped defect):

```bash
node .agent/tools/step-gate.mjs prune-qc --asset-dir <asset-dir> --approved --json
```
