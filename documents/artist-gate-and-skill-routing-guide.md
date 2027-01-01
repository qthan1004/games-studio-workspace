# Hướng Dẫn Director: Khóa Cứng Gate/Evidence, Định Tuyến Skill, Dual-Track Artist QA `>= 95%` (`W1..W6`)

> **Phiên bản:** `2.0.0` | **Cập nhật:** `2027-01-01`
> Tài liệu thực chiến dành cho **Studio Director** khi điều hành Producer, Subagent và luồng 2D/3D/Character/Anime Lab cùng cổng kiểm định độc lập `ROLE: art-qa`.
> Đọc cùng: [studio-usage-guide.md](studio-usage-guide.md) (`v2.1.0`) · [PREFLIGHT.md](../.agent/PREFLIGHT.md) · [overview-independent-artist-qa-and-95pct-gate.md](Games%20Studio%20Workspace/overview-independent-artist-qa-and-95pct-gate.md).

---

## 1. Triết Lý Cốt Lõi: `Khóa Cứng Gate & Evidence Bằng Tool/Hook — Tách Tác Giả & Người Chấm (Author != Judge) — Tự Do Giải Pháp`

Để chấm dứt ba căn bệnh kinh điển của pipeline đồ họa AI — **(1) skill quá dài làm loãng context**, **(2) nhảy cóc lắp ráp khi mảnh đơn chưa đạt**, và **(3) tác giả tự chấm `ĐÚNG` trên ảnh thu nhỏ để lọt răng cưa, gai gập, bít lỗ mở hay che lưới bằng normal** — Studio tổ chức hệ thống thành 4 lớp:

1. **Short Skill Dispatchers (`<= 85` dòng cho `art-audio`/`art-qa`, `<= 150` dòng cho skill khác):** Chỉ giữ ranh giới, luật bất biến và điều hướng sang workflow; mọi giới hạn được kiểm tự động bởi `validate-skills.mjs`.
2. **Modular Workflows (`W1..W5` dựng + `W6a`/`W6b` chấm độc lập `<= 90` dòng):** Tách **Hộp Đồ Nghề Thực Chiến** (tự do chọn kỹ thuật) khỏi **Hard Gate & Rubric Kép `Track A (H1)` / `Track B (H2)`**.
3. **Lớp Đo Độc Lập Zero-Dependency (`art-qa-measure.mjs` + `step-gate.mjs`):** Giải mã trực tiếp PNG (cả 5 filter `0..4`, CIEDE2000, Silhouette IoU, XOR Diff, Flat-ID Alpha ROI, kiểm nền checkerboard) và binary `.glb` (dihedral sawtooth, razor fold `> 125°/172°`, Anti-Normal-Masking, đối chiếu `topology_dump`, quét UV `256x256`).
4. **Chốt Cơ Khí `Author != Judge` (`write-guard.mjs`, `art-step-guard.mjs`, `subagent-dispatch-guard.mjs`, `sync-guard.mjs`):** Tách quyền ghi tuyệt đối giữa tác giả (`ROLE: art-audio`) và người chấm (`ROLE: art-qa` fresh session, sàn `Point >= 4`), khóa biên lai `conversationId` trong `.agent-runs/art-qa-provenance/`.

| Phần Khóa Cứng Bằng Tool / Hook (Không Đàm Phán) | Phần Tự Do Tuyệt Đối Cho Agent (`Free Solutions`) |
|---|---|
| Nhắc tra danh mục skill đầu lượt (`skill-map-reminder.mjs`) & in `Matched Skills & Workflows: [...]` | Tự chọn `1–4` skill/workflow đúng ngữ cảnh, không đọc tràn lan |
| Sàn `Model` tường minh theo `Point 1–5` (`subagent-dispatch-guard.mjs`), khóa `Point >= 4` cho mọi tác vụ `art-audio`, `art-qa`, 2D/3D/Character | Tự chọn kỹ thuật dựng: `Poly-by-Poly`, `Curves/Ribbons`, `Sculpt + Retopo`, `Geometry Nodes`, `family_*.py`, `Face_Lab`, `MPFB2`, `image-generator` |
| `Author != Judge`: `art-audio` CẤM ghi `qc_evidence/` & CẤM chạy `G1..G3`/`prune-qc`/`reset-andon`; `art-qa` chỉ được ghi `qc_evidence/*.{md,qa.json}` ở phiên mới (`FRESH_SESSION`) | `art-audio` tự do thử nghiệm trong `2d/`, `3d/`, `parts/`, `generators/`, `sculpt/`, `reference_fit/`, `proof/` và đổi hẳn giải pháp khi retry (`<= 3` vòng -> `🚨 Andon`) |
| Đo kép độc lập `min(Track_A, Track_B) >= 95.0%` (cấm bù trừ chéo), lệch rubric tối đa `+5.0%`, sàn thành phần `>= 90%`, `0` Hard Vetoes, `qc_evidence/` `5–12` dòng tiếng Việt | Đề xuất phương án cấu trúc gốc mới theo `4-Layer Fault Trace`, hoặc xin Director mở lại vòng qua `step-gate.mjs reset-andon --reason "..."` |

```mermaid
flowchart LR
    A["ROLE: art-audio (Point >= 4)\nDựng 1 mảnh + Xuất bộ ảnh & proof/<piece>_<gate>_submission.json\nCẤM ghi qc_evidence/ & CẤM chạy G1-G3"] --> M["art-qa-measure.mjs\nĐo toán học độc lập Track A (Visual) & Track B (3D/UV/Normal)\n+ Sinh qc_evidence/<stem>.png & proof/<stem>_xor_diff.png"]
    M --> Q["ROLE: art-qa (Fresh Session, Point >= 4)\nCấm đọc script dựng; soi ảnh >=960px, >=3 crop 1:1, Wireframe, Matcap, UV\nGhi qc_evidence/<stem>.{md,qa.json} (5-12 dòng + Provenance)"]
    Q --> G["step-gate.mjs check (Producer chạy)\nProvenance (qaConv != authorConv, Fresh Session)\nChặn lệch > +5% từng Track & min(Track_A, Track_B) >= 95.0%"]
    G -->|"< 95% / Lệch > +5% / Dính Veto"| F["ITERATING: Trả 4-Layer Fault Trace\n(<= 3 vòng -> 🚨 Andon -> Director duyệt reset-andon)"]
    G -->|"PASS"| P["Giữ bền Human Audit Pack trong proof/\nSẵn sàng H1 (Director) & H2 (Chuyên gia 3D) bốc mẫu ngẫu nhiên"]
    P -->|"Director Approve"| G4["G4: step-gate.mjs prune-qc --approved\nXóa sạch qc_evidence/, giữ nguyên proof/"]
```

---

## 2. Nhắc Tra Skill Mapping Đầu Lượt (`skill-map-reminder.mjs`) & Cách Director Kiểm Tra Ngay

- **Cơ chế tự động:** Ở đầu mỗi lượt hội thoại chính (`PreInvocation`, `invocationNum === 0`), hook [`skill-map-reminder.mjs`](../.agent/hooks/skill-map-reminder.mjs) quét nhanh `General`, `Roles`, `Workflows`, `Lab` (`Artist-lab/skills-lab/`) và `Projects` rồi tiêm 1 dòng bản đồ siêu gọn (`[Skill Map] ...`). Hook tự bỏ qua subagent mang thẻ `ROLE:`.
- **Cách Director kiểm tra trong 3 giây:** Mọi câu trả lời chính từ Producer/Agent phải mở đầu bằng đúng dòng:
  ```text
  Matched Skills & Workflows: [art-audio, art-qa, character-gen, art-qa-3d-specialist]
  ```
- **Checklist đọc nhanh:** (1) Chỉ nạp `1–4` mục trọng tâm; (2) Khớp đúng tầng dự án / lab; (3) Khi chấm hình hoặc 3D phải thấy điều phối tách riêng `ROLE: art-qa` (không để `art-audio` tự chấm).

---

## 3. Quy Chuẩn Gọi Subagent Theo `Point 1–5` (`subagent-dispatch-guard.mjs`)

Mọi lệnh `invoke_subagent` (trừ utility `browser` và `image-generator`) đều qua hook [`subagent-dispatch-guard.mjs`](../.agent/hooks/subagent-dispatch-guard.mjs). Prompt bắt buộc khai báo **`ROLE:`**, **`C: <n> | I: <n> | F: <n> | V: <n>`**, **`POINT: 2..5`**, **`SKILLS TO READ:`** (đường dẫn phải tồn tại thật), và sàn **`Model`** tường minh (cấm bỏ trống hoặc `"inherit"`):

| Point | Phạm vi & Bản chất | `research` Scout (`Tier 1`) | Worker / Authoring | `Devil's Advocate`, `qa` & `art-qa` | Luật Chặn Cứng (`PreToolUse`) |
|---:|---|---|---|---|---|
| **1** | Hỏi đáp thuần túy, sửa typo/config `1–2` dòng | `0` subagent | Xử lý trực tiếp | Không cần | Không gọi `invoke_subagent`. |
| **2** | 1 phòng ban, phạm vi hẹp (`1–2` file/slice rõ spec) | `flash`, `flash_lite`, `haiku`, `pro`, `sonnet` | `flash`, `pro`, `sonnet`, `terra (medium)`, `Gemini Neon (Medium/High/XHigh)` | `>=` model của Worker | Chặn thiếu `Model`, `"inherit"`, `flash_lite`/`haiku` ở Worker, `*Hydrogen*`, `*Helium*`, `*(Low)*`. |
| **3** | Đa phòng ban / code hệ thống / UI-data chuẩn | `flash` / `haiku` | `pro`, `Gemini Neon (High/XHigh)`, `Gemini Carbon (High)`, `sonnet`, `sol (high)` | `Tier 3` (`pro`, `Gemini Neon (High/XHigh)`, `opus`, `sol (xhigh)`) | Chặn `"inherit"`, `flash_lite`, `flash`, `haiku`, `*(Medium)*`, `*(Low)*`. |
| **4** | Kiến trúc khóa contract, tích hợp Scene-Locked, **HOẶC mọi tác vụ `art-audio` / `art-qa` / 2D-3D / Blender / Character / Hair / Visual-QA** | `flash` *(chỉ khi `ALLOWED WRITE PATHS: none` quét path/metadata; soi visual bắt buộc `Tier 3`)* | **`Tier 3-Top`:** `Gemini Neon (XHigh)`, `Gemini Neon (High)`, `Gemini Carbon (High)`, `pro`, `opus`, `astra (xhigh)` | **`ROLE: art-qa` (Fresh Session, `Tier 3-Top`)** | Tự nâng sàn lên `Point >= 4`; riêng **`ROLE: art-qa`** bắt buộc có `ASSET_DIR:` và `TARGET_SHA256:` (hoặc `SUBMISSION_SHA256:`). |
| **5** | Bài toán bất biến, toán học/topology khó, hoặc R&D khóa chuẩn mẫu đầu tiên | Scout nếu cần rà repo | **`Tier 3-Max` Solver** (`Gemini Neon (XHigh)` / `opus` / `astra (xhigh)`) | Bắt buộc **`qa` / `art-qa` `Tier 3-Max`** nghiệm thu trước khi tách Issue | Không hạ sàn model trước khi khóa xong mẫu đầu tiên. |

---

## 4. Đo Kiểm Kép `>= 95.0%` (`art-qa-measure.mjs`), `step-gate.mjs` (`G0 -> G4`) & `Human Audit Pack`

### 4.1. Công thức chốt chống bịa điểm & 2 Cổng Kiểm Toán Người Thật (`H1` & `H2`)
- **`Track A (Đối xứng Human Gate H1 — Mắt thường của Director):`** Aspect-locked Silhouette IoU + Boundary F1 + Red/Cyan XOR Diff (`proof/<stem>_xor_diff.png`, giữ `NOT_ASSESSED` với góc `unpaired_holdout`), `CIELAB DeltaE_00` (`> 10.0` là Hard Veto), kiểm nền checkerboard/fringe cho 2D, và `Flat-ID + Alpha` ROI (`open_alpha` vs `occluded_inner_wall`).
- **`Track B (Đối xứng Human Gate H2 — Chuyên gia 3D soi .blend/.glb):`** Hàn `0.0001 mm` kiểm `non-manifold`, `winding flips`, `degenerate`/`sliver`, **Razor Fold** (`> 125°` cho `organic_subd`, `> 172°` cho `hard_surface`), **Dihedral Sawtooth Oscillation**, **Anti-Normal-Masking Cheat** (so pháp tuyến hình học vs `NORMAL` xuất), đối chiếu `topology_dump` (`2*quad + tri === totalTris`, `quad_ratio >= 0.85` cho `subd_quad`, `0` n-gon), và quét **UV `256x256`** (`G2`/`G3`: collapsed UV, overlap `> 1.0%`, stretch).
- **Khóa tổng hợp tuyệt đối trong `step-gate.mjs`:**
  - `verified_track_a_pct = min(measured_a, rubric_a) >= 95.0`
  - `verified_track_b_pct = min(measured_b, rubric_b) >= 95.0`
  - **`verified_match_pct = min(verified_track_a_pct, verified_track_b_pct) >= 95.0`** *(cấm bù trừ chéo `99% + 91%`)*
  - Chặn **`QA_SCORE_INFLATION_DETECTED`** nếu `rubric > measured + 5.0%` ở bất kỳ Track nào; chặn mọi mục con `< 90%` (`< 31.5 / 35` hoặc `< 27.0 / 30`); chặn mọi `Hard Veto`.
- **`False-Pass Ratchet`:** Nếu `H1` hoặc `H2` bốc mẫu ngẫu nhiên từ `proof/` (`Human Audit Pack`, được giữ nguyên sau khi `G4` xóa `qc_evidence/`) mà phát hiện lọt lỗi, Producer thu hồi cổng về `ITERATING` và đóng đinh mẫu lỗi thành **Canary Regression Test** trong `.agent/tools/tests/`.

### 4.2. Chuỗi cổng `step-gate.mjs` & `reset-andon`

| Cổng / Lệnh | Vai trò được chạy | Điều kiện bắt buộc để `PASS` |
|---|---|---|
| **`G0` · Intake & Khóa `1` Mảnh** | `producer` / `art-audio` | Có `>= 1` ảnh `RGBA` tách sẵn trong `2d/parts/`, `parts/`, `plates/` (trừ `intake-split`) và khóa `--piece <id>`. Thiếu ảnh tách -> `BLOCKED_NEEDS_SPLITTING`. |
| **`G1` · Form `1` Mảnh Đơn** | Chỉ `producer` | `G0 == PASS`, `proof/<piece>_g1_submission.json` hợp lệ (`visual_sheets >= 960px`, `>= 3` `macro_crops >= 384x384`, `wireframe_sheet`, `matcap_orientation_sheet`, `flat_id_alpha` có `alpha=0 >= 5%`), bộ `qc_evidence/<stem>.{png,md,qa.json}` do `ROLE: art-qa` (fresh session, `qaConv != authorConv`) chấm đạt `min(Track_A, Track_B) >= 95.0%`. |
| **`G2` · Surface, UV & Shading** | Chỉ `producer` | `pieces[piece].G1 == PASS`, thêm `uv_checker_sheet >= 960px`, UV scan `256x256` sạch (`0` collapsed/overlap trái chuẩn), `>= 1` material, `art-qa` fresh session `>= 95.0%`. |
| **`G3` · Assembly, Fresh Reopen & Blind A/B** | Chỉ `producer` | `G2 == PASS` cho mọi mảnh (hoặc `--single-piece-delivery`), `check-modular-assembly.mjs`, `--reopen-report`, `submission.json` + `art-qa` fresh session `>= 95.0%`. |
| **`reset-andon`** | Chỉ `producer` *(sau khi Director duyệt)* | Ghi lịch sử vào `andonHistory[]` với `--reason "<lý do>"` và đặt lại `attempts: 0`, `andonRecommended: false` để mở đợt thử mới sạch sẽ. |
| **`G4` · `prune-qc --approved`** | Chỉ `producer` *(sau khi Director duyệt)* | Xóa sạch `qc_evidence/` tạm thời của asset, **giữ nguyên `proof/`** làm `Human Audit Pack`, ghi biên lai `G4: PASS`. |

### 4.3. Chuẩn bộ bằng chứng `qc_evidence/<stem>.{png,md,qa.json}` (`5–12` Dòng Tiếng Việt)

`art-qa-measure.mjs measure --out-stem <stem>` tự sinh `qc_evidence/<stem>.png` và `proof/<stem>_xor_diff.png`. Sau đó `ROLE: art-qa` ghi `qc_evidence/<stem>.md` (`5–12` dòng không rỗng tiếng Việt) và `qc_evidence/<stem>.qa.json`:

```markdown
# QC G1 — Mảnh vỏ mặt nạ (face_mask_shell)
- Kết luận: SAI
- Điểm khớp: Track A 86.4% (đo 88.0% / rubric 86.4%) | Track B 34.2% (đo 34.2% / rubric 38.0%) -> verified_match_pct: 34.2%
- Vì sao sai: Sống mũi lộ răng cưa (oscillationRatio 8.91%) và góc hàm có 82 cạnh gập > 125° (tối đa 177.8°).
- Giải trình góc nhìn: Góc 3/4 nhìn qua hốc mắt xa thấy màu inner_wall trên Flat-ID + Alpha, xác nhận mặt lõm sau không bị trám lưới.
- Trace gốc lỗi: [CAGE_TOPOLOGY] Ép tọa độ Y sau 1x Catmull-Clark và móc biên dưới gây xoắn lưới; cấm che bằng Custom Split Normals.
- Giải pháp Delta: Dựng lại control cage có rail sống mũi riêng, chia 2x Catmull-Clark thuần rồi gửi lại art-qa ở phiên mới.
```

---

## 5. Bản Đồ `6` Workflows Thực Chiến (`W1..W6`) & Mẫu Câu Ra Lệnh Cho Director

| Mã | Tên & Đường Dẫn Chuẩn | Phạm vi / Vai trò | Điểm Khóa Cứng Trọng Tâm |
|---|---|---|---|
| **W1** | [art-material-intake-and-split.md](../.agent/workflows/art-material-intake-and-split.md) | `intake-split` (`art-audio`) | `G0` chặn thiếu RGBA; `G1` kiểm alpha thật, `% 4`, chống nền checkerboard |
| **W2** | [modular-asset-assembly.md](../.agent/workflows/modular-asset-assembly.md) | `modular-3d` (`art-audio`) | `G1` `0` non-manifold; `G2` UV + material; `G3` socket `<= 2 mm`, fresh reopen |
| **W3** | [multi-view-character.md](../.agent/workflows/multi-view-character.md) | `character-fit` (`art-audio`) | Tự khóa `surface_class: organic_subd`, giữ góc `3/4` holdout, `0` razor fold `> 125°` |
| **W4** | [stylized-hair-and-npr-shading.md](../.agent/workflows/stylized-hair-and-npr-shading.md) | `hair-npr` (`art-audio`) | Khóa `thick_mesh\|hair_cards` ở `G0`, `Flat-ID` không hở da sọ, sweep đèn `360°` |
| **W5** | [anime-character-3d/SKILL.md](../Artist-lab/skills-lab/anime-character-3d/SKILL.md) *(Lab R&D)* | `character-fit` / `hair-npr` | Replay `Face_Lab` trùng SHA-256, `0` byte mesh bên thứ ba ra game |
| **W6** | `art-qa-visual-match.md` (`W6a`) & `art-qa-3d-specialist.md` (`W6b`) | `ROLE: art-qa` *(Fresh Session)* | Chấm độc lập `Track A (H1)` & `Track B (H2)` `>= 95.0%`, `4-Layer Fault Trace`, giải trình góc khuất |

### 4 Mẫu Câu Ra Lệnh Thực Tế Cho Director

**1. Giao dựng `1` mảnh 3D kèm chốt kiểm định độc lập `art-qa >= 95%`:**
> *"Gọi `ROLE: art-audio` (sàn `Point >= 4`) dựng đúng mảnh `<tên-mảnh>` tại `<thư-mục-asset>`, xuất đủ bộ ảnh `>= 960px`, `>= 3` crop `1:1`, `Wireframe-on-Shaded`, `Specular Matcap + Face Orientation`, `Flat-ID + Alpha` và `proof/<piece>_g1_submission.json` (tuyệt đối không tự ghi `qc_evidence/`). Sau đó chạy `art-qa-measure.mjs` và mở phiên mới `ROLE: art-qa` (sàn `Point >= 4`) chấm độc lập `Track A & Track B >= 95.0%` rồi chốt bằng `step-gate.mjs`."*

**2. Khi vòng thử chạm `🚨 Andon` (3 lần chưa đạt) và Director chốt hướng sửa mới:**
> *"Tôi duyệt phương án dựng lại bằng `<kỹ-thuật-mới>`. Chạy `step-gate.mjs reset-andon --asset-dir <thư-mục-asset> --piece <tên-mảnh> --gate G1 --reason "Đổi sang cage có rail sống mũi riêng theo chỉ đạo Director" --json` rồi mở đợt thử mới."*

**3. Khi Director đã kiểm `Human Audit Pack` (`H1`/`H2`) và approve dọn QC tạm (`G4`):**
> *"Tôi approve `<tên-mảnh/asset>` tại `<thư-mục-asset>`. Chạy `step-gate.mjs prune-qc --asset-dir <thư-mục-asset> --approved --json` để xóa sạch `qc_evidence/` nhưng giữ nguyên `proof/` làm Human Audit Pack."*

**4. Khi bốc mẫu ngẫu nhiên (`H1` hoặc `H2`) phát hiện lỗi lọt qua cổng:**
> *"Mẫu `<tên-mảnh>` có lỗi `<mô-tả-lỗi>` lọt qua cổng. Kích hoạt `False-Pass Ratchet`: thu hồi cổng về `ITERATING`, bổ sung Canary Regression Test vào `.agent/tools/tests/` để khóa vĩnh viễn lỗi này trước khi cho dựng lại."*
