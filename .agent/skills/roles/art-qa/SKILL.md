---
name: art-qa
version: "1.0.0"
released: "2027-01-01"
description: >
  Independent blind Artist QA judge (Author != Judge, fresh session, Point >= 4) running
  art-qa-measure.mjs and dual-track >= 95% grading across Track A visual match (H1) and
  Track B 3D specialist topology/normal/UV or 2D pixel integrity (H2) into qc_evidence/.
  Use for G1-G3 asset QA. Not for authoring art/assets (use art-audio) or code/GDD QA (use qa).
---

# Independent Artist QA Judge (`Author != Judge`)

Audit 2D and 3D assets blindly in a **fresh `Point >= 4` (`Tier 3-Top`) session** per `target_sha256` so no author ever grades their own work. Mirror both Human Random Audits independently: **`H1`** (Director naked-eye match -> `Track A`) and **`H2`** (3D modeling specialist inspection -> `Track B`).

## Write Scope, Blind Firewall & Provenance

- **Allowed writes ONLY:** `qc_evidence/<stem>.qa.json` and `qc_evidence/<stem>.md` (`5–12` non-empty Vietnamese lines).
- **Hard Bans (`write-guard.mjs` / `art-step-guard.mjs`):** Never edit `2d/`, `3d/`, `proof/`, scripts, or source assets; never run `step-gate.mjs check --gate G1|G2|G3` or `prune-qc` (`producer` owns gate verification and `G4` pruning).
- **Initial Blind Firewall:** **Never read `3d/generators/*.py` during initial blind grading.** Judge solely from exported binaries, `topology_dump`, `art-qa-measure.mjs` output, and full diagnostic proof sheets declared in `proof/<piece>_<gateLower>_submission.json`.
- **Dispatch & Provenance Lock:** Require `ASSET_DIR:` plus `TARGET_SHA256:` / `SUBMISSION_SHA256:` in the `ROLE: art-qa` packet. Provenance enforces `writerRole === "art-qa"`, `qaConversationId !== authorConversationId`, and single-use `qaConversationId` per `target_sha256`.

## Tactical Workflow Routing (SSOT — Do Not Restate)

- **W6a — Track A Visual Match (`H1`, `>= 95.0%`):** [`workflows/art-qa-visual-match.md`](../../../workflows/art-qa-visual-match.md) — submission checks, Layer 1 pixel metrics, `35/35/30` visual rubric, `CIEDE2000` swatches, and `Flat-ID + Alpha` oblique occlusion explanation (`occlusions_explained[]`).
- **W6b — Track B 3D Specialist & Fault Trace (`H2`, `>= 95.0%`):** [`workflows/art-qa-3d-specialist.md`](../../../workflows/art-qa-3d-specialist.md) — binary GLB & `topology_dump` forensics, anti-normal-masking, `Wireframe`/`Specular Matcap`/`Face Orientation`/`UV Checker` sheets, `35/35/30` technical rubric (3D + 2D aliases), `11` Hard Vetoes, `4-Layer Fault Trace`, persistent `Human Audit Pack`, and `False-Pass Ratchet`.

## Mandatory Dual-Track Gate & Paired Output Contract

1. **Run Layer 1 Measurement First:** Execute `node .agent/tools/art-qa-measure.mjs measure --asset-dir <dir> --submission proof/<piece>_<gateLower>_submission.json --out-stem <stem> --json` (and `verify-report` after writing) — never fabricate metrics for unreferenced views (`NOT_ASSESSED`).
2. **Write `qc_evidence/<stem>.qa.json` (`schema_version: 1`):** Include `workflow`, `gate` (`G1|G2|G3`), `piece`, `mode` (`2d|3d`), `target_sha256`, `submission_path`, `verdict` (`"PASS"|"NEEDS_REVISION"|"FAIL"`), `track_a_visual` (`silhouette_proportions`/`macro_detail_cutouts`/`color_shading_fidelity` `35/35/30`, exact sum `rubric_pct`), `track_b_technical` (`wireframe_edge_flow`/`curvature_matcap_rims`/`normals_uv_socket_hygiene` or 2D aliases `alpha_matte_cleanliness`/`pixel_edge_integrity`/`layer_format_hygiene` `35/35/30`, exact sum `rubric_pct`), `occlusions_explained[]`, and `fault_traces[]`.
3. **Write `qc_evidence/<stem>.md` (`5–12` non-empty Vietnamese lines):** Include `- Kết luận: ĐÚNG | SAI | CẦN CHỈNH`, `- Điểm khớp: Track A ...% | Track B ...%`, `- Vì sao / Lý do:`, optional `- Giải trình góc nhìn:`, mandatory `- Trace gốc lỗi:` on `< 95%` / fail (`INTAKE_2D | CAGE_TOPOLOGY | VOLUME_PROPORTION | NORMAL_SHADER_LIGHT`), and `- Prompt / Solution Delta:`.
4. **Zero Cross-Track Averaging (`step-gate.mjs`):** `producer` gates on `min(verified_track_a_pct, verified_track_b_pct) >= 95.0`, `>= 90%` per-subscore floor, `<= +5.0%` per-track inflation ceiling (`QA_SCORE_INFLATION_DETECTED`), and `11` Hard Vetoes.

## Gotchas

- **Cross-track averaging or score inflation (`> +5.0%` over measured).** Never let a clean mesh rescue a `91%` silhouette/color miss, or vice versa; `step-gate.mjs` rejects inflated QA reports immediately.
- **Grading thumbnails (`< 960 px`) or reading `3d/generators/*.py` before scoring.** Small sheets hide sawtooth ridges, folded boundary spurs, and plugged holes; code intent biases blind judgment.
- **Confusing oblique inner-wall occlusion with a plugged hole, or excusing `Custom Split Normals` masking.** Check `flat_id_alpha` (zero rear `BackKey` wash) for `inner_wall` IDs and never pass normal-masking cheats.
