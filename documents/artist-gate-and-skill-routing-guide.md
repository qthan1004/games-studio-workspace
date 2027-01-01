# Hướng Dẫn Director: Khóa Cứng Gate/Evidence, Định Tuyến Skill & Điều Phối Artist (`W1..W5`)

> **Phiên bản:** `1.0.0` | **Cập nhật:** `2027-01-01`
> Tài liệu thực chiến dành cho **Studio Director** khi điều hành Producer, Subagent và luồng 2D/3D/Character/Anime Lab.
> Đọc cùng: [studio-usage-guide.md](studio-usage-guide.md) (`v2.0.0`) · [PREFLIGHT.md](../.agent/PREFLIGHT.md) · [overview-skill-mapping-and-point-dispatch.md](Games%20Studio%20Workspace/overview-skill-mapping-and-point-dispatch.md).

---

## 1. Triết Lý Cốt Lõi: `Khóa Cứng Gate & Evidence Bằng Tool/Hook — Tự Do Tuyệt Đối Giải Pháp`

Để chấm dứt hai căn bệnh kinh điển của agent đa bước — **(1) đọc skill quá dài nên loãng context hoặc quên quy trình** và **(2) nhảy cóc lắp ráp, tự khen đẹp bằng lời mà thiếu bằng chứng thật** — Studio tách kiến trúc thành 3 lớp gọn nhẹ:

1. **Short Skill Dispatchers (`<= 85–100` dòng/skill):** Các file `SKILL.md` chỉ giữ ranh giới, luật bất biến và đường dẫn điều hướng sang đúng workflow — không nhồi văn mẫu dài dòng.
2. **`5` Modular Workflows (`W1..W5`):** Tách rõ **Hộp Đồ Nghề Thực Chiến & Bẫy Cần Tránh** (mang tính gợi ý kinh nghiệm) khỏi **Hard Gate & Evidence** (bắt buộc qua kiểm chứng).
3. **`5` Chốt Cơ Khí `.mjs` Zero-Dependency (Tools + Lifecycle Hooks):** Khóa cứng từng cửa bằng mã chạy thật trên binary/JSON/ảnh đã giải mã và lưu biên lai SHA-256 tại `.agent-runs/step-gates/`.

| Phần Khóa Cứng Bằng Tool / Hook (Không Đàm Phán) | Phần Tự Do Tuyệt Đối Cho Agent (`Free Solutions`) |
|---|---|
| Nhắc tra danh mục skill đầu lượt (`skill-map-reminder.mjs`) & in `Matched Skills & Workflows: [...]` | Tự chọn `1–4` skill/workflow đúng ngữ cảnh, không bị ép đọc tràn lan |
| Sàn `Model` tường minh theo `Point 1–5` (`subagent-dispatch-guard.mjs`), khóa `Point >= 4` cho Artist/3D/Visual-QA | Tự chọn kỹ thuật dựng: `Poly-by-Poly`, `Curves/Ribbons`, `Sculpt + Retopo`, `Geometry Nodes`, `family_*.py`, `Face_Lab`, `MPFB2`, `ComfyUI`, `image-generator` |
| Thứ tự `G0 -> G1 -> G2 -> G3 -> G4` qua `step-gate.mjs` + chặn nhảy cóc sang `assembled/` / `showcase/` (`art-step-guard.mjs`) | Toàn quyền viết script thử nghiệm trong `parts/`, `generators/`, `sculpt/`, `reference_fit/` và **đổi giải pháp thoải mái** khi retry `G1/G2` (`<= 3` vòng) |
| Cặp bằng chứng `qc_evidence/<stem>.{png,md}` (`5–10` dòng tiếng Việt) & tự xóa sạch ở `G4` khi approve | Tự đề xuất phương án sáng tạo mới hoặc dừng báo `🚨 Andon` khi quá `3` vòng thử |

```mermaid
flowchart LR
    T0["Đầu lượt (invocationNum == 0)"] --> H1["skill-map-reminder.mjs + In Matched Skills"]
    H1 --> H2["subagent-dispatch-guard.mjs (Point 1-5 & Model Floor)"]
    H2 --> G0["G0: step-gate.mjs Intake & Khóa 1 Mảnh"]
    G0 -->|"BLOCKED_NEEDS_SPLITTING"| SP["Dừng & Đề xuất tách RGBA (ComfyUI / image-generator)"]
    G0 -->|"PASS"| G1["G1: Form 1 Mảnh + qc_evidence (5-10 dòng)"]
    G1 -->|"FAIL (<= 3 vòng, tự do đổi giải pháp)"| G1
    G1 -->|"Quá 3 vòng"| AN["Báo 🚨 Andon hỏi Director"]
    G1 -->|"PASS (mở khóa assembled/showcase)"| G2["G2: Surface, UV & Shading + qc_evidence"]
    G2 -->|"PASS"| G3["G3: Assembly <=2mm, Fresh GLB Reopen & Blind A/B"]
    G3 -->|"Director Approve"| G4["G4: step-gate.mjs prune-qc --approved (0 QC sót)"]
```

---

## 2. Nhắc Tra Skill Mapping Đầu Lượt (`skill-map-reminder.mjs`) & Cách Director Kiểm Tra Ngay

- **Cơ chế tự động:** Ở đầu mỗi lượt hội thoại chính (`PreInvocation`, `invocationNum === 0`), hook [`skill-map-reminder.mjs`](../.agent/hooks/skill-map-reminder.mjs) quét nhanh `General`, `Roles`, `Workflows`, `Lab` (`Artist-lab/skills-lab/`) và `Projects` rồi tiêm 1 dòng bản đồ siêu gọn (`[Skill Map] ...`). Hook tự bỏ qua subagent mang thẻ `ROLE:` để tránh lặp lại không cần thiết.
- **Cách Director kiểm tra trong 3 giây:** Mọi câu trả lời chính từ Producer/Agent phải mở đầu bằng đúng dòng:
  ```text
  Matched Skills & Workflows: [art-audio, character-gen, multi-view-character, anime-character-3d]
  ```
- **Checklist đọc nhanh cho Director:**
  1. **Có đúng `1–4` mục trọng tâm không?** Nếu liệt kê `8–10` mục là dấu hiệu đọc tràn lan gây loãng context; nếu trống hoặc thiếu dòng này là agent đang bỏ qua nhắc việc đầu lượt.
  2. **Có trúng đúng tầng không?** Ví dụ: làm đầu anime trong lab phải thấy `anime-character-3d`; làm tóc/shader phải thấy `stylized-hair-and-npr-shading`; tách mảnh 2D phải thấy `art-material-intake-and-split`.
  3. **Cách chỉnh ngay nếu sai:** Chỉ cần nhắn ngắn *"Chưa nạp đúng skill — đọc lại `Artist-lab/skills-lab/anime-character-3d/SKILL.md` và cập nhật dòng `Matched Skills & Workflows` rồi mới làm tiếp."*

---

## 3. Quy Chuẩn Gọi Subagent Theo `Point 1–5` (`subagent-dispatch-guard.mjs`)

Mọi lệnh `invoke_subagent` (trừ utility subagent `browser` và `image-generator`) đều đi qua hook `PreToolUse` [`subagent-dispatch-guard.mjs`](../.agent/hooks/subagent-dispatch-guard.mjs). Hook bắt buộc prompt phải khai báo đầy đủ **`ROLE:`**, **`C: <n> | I: <n> | F: <n> | V: <n>`**, **`POINT: 2..5`**, **`SKILLS TO READ:`** (kiểm tra đường dẫn tồn tại thật trên ổ đĩa), và kiểm tra sàn **`Model`** theo bảng sau:

| Point | Phạm vi & Bản chất | `research` Scout (`Tier 1`) | Worker / Authoring | `Devil's Advocate` & `qa` | Luật Chặn Cứng (`PreToolUse`) |
|---:|---|---|---|---|---|
| **1** | Hỏi đáp thuần túy, sửa typo/config `1–2` dòng | `0` subagent | Xử lý trực tiếp | Không cần | Không gọi `invoke_subagent`. |
| **2** | 1 phòng ban, phạm vi hẹp (`1–2` file/slice rõ spec, logic/data/text đơn giản) | `flash`, `flash_lite`, `haiku`, `pro`, `sonnet` | `flash`, `pro`, `sonnet`, `terra (medium)`, `Gemini Neon (Medium/High/XHigh)`, `Gemini Carbon (Medium/High)` | `>=` model của Worker | Chặn thiếu `Model`, `"inherit"`, `flash_lite`/`haiku` ở Worker, `*Hydrogen*`, `*Helium*`, `*(Low)*`. |
| **3** | Đa phòng ban / code hệ thống / UI-data chuẩn | `flash` / `haiku` | `pro`, `Gemini Neon (High/XHigh)`, `Gemini Carbon (High)`, `sonnet`, `sol (high)` | `Tier 3` (`pro`, `Gemini Neon (High/XHigh)`, `opus`, `sol (xhigh)`) | Chặn `"inherit"`, `flash_lite`, `flash`, `haiku`, `*(Medium)*`, `*(Low)*`. |
| **4** | Kiến trúc khóa contract, tích hợp Scene-Locked, **HOẶC mọi tác vụ Artist / 2D-3D / Blender / Character / Hair / Visual-QA** *(kể cả chỉ test `1` mảnh nhỏ)* | `flash` *(chỉ khi `ALLOWED WRITE PATHS: none` quét path/metadata; soi visual bắt buộc `Tier 3`)* | **`Tier 3-Top`:** `Gemini Neon (XHigh)`, `Gemini Neon (High)`, `Gemini Carbon (High)`, `pro`, `opus`, `astra (xhigh)` | **`Tier 3-Top` (Fresh Session):** cùng sàn `Point 4+` | Tự nâng sàn lên `Point >= 4` nếu `ROLE: art-audio` hoặc prompt đụng từ khóa Artist/3D/Blender/Hair/`.glb`; chặn mọi model dưới `Tier 3-Top`. |
| **5** | Bài toán bất biến, toán học/topology khó, hoặc R&D khóa chuẩn mẫu đầu tiên | Scout nếu cần rà repo | **`Tier 3-Max` Solver** (`Gemini Neon (XHigh)` / `opus` / `astra (xhigh)`) chạy PoC + vòng lặp `1-Piece` | Bắt buộc **`qa` `Tier 3-Max`** nghiệm thu trước khi tách Issue nhỏ | Không tách nhánh model thấp hơn trước khi Solver khóa xong chuẩn mẫu đầu. |

**Hai chốt bảo vệ quan trọng Director cần nắm:**
- **Vì sao cấm tuyệt đối `"inherit"` hoặc bỏ trống `Model`?** Khi để `"inherit"`, subagent có thể trôi ngầm sang cấu hình mặc định yếu hơn giữa các host hoặc không để lại vết đối soát. Bắt khai báo tường minh giúp `subagent-dispatch-guard.mjs` kiểm đúng sàn theo `Point` và ghi đúng provenance lên MR.
- **Vì sao mọi việc Artist / 3D / Character / Visual-QA bị khóa cứng sàn `Point >= 4`?** Dù chỉ dựng hoặc soi `1` mảnh tóc hay `1` góc nghiêng khuôn mặt, lỗi hình khối 3D, lệch tỷ lệ mặt và viết sai `Prompt/Giải pháp Delta` xảy ra liên tục trên model nhẹ. Khóa sàn `Point >= 4` đảm bảo mọi công đoạn visual đều chạy trên năng lực suy luận mạnh nhất. Ngoài ra, nếu prompt có `ASSET_DIR:` + `STEP_GATE:`, hook sẽ khóa cứng tiến trình cổng: **`G1`** yêu cầu `G0 === PASS`, **`G2`** yêu cầu `G0 && G1 === PASS`, và **`G3`** yêu cầu `G0 && G1 && G2 === PASS` (tự động chặn điều phối nếu thiếu bất kỳ cổng tiền đề nào).

---

## 4. Cơ Chế `step-gate.mjs` (`G0 -> G1 -> G2 -> G3 -> G4`), Cặp `qc_evidence/` & Xóa Sạch Khi Approve

Công cụ [`step-gate.mjs`](../.agent/tools/step-gate.mjs) là cổng đo độc lập với công cụ dựng — chỉ đọc file ảnh/GLB/JSON thật và ghi biên lai vào `.agent-runs/step-gates/<slug>.json`. Hai hook bảo vệ vòng ngoài đi kèm là [`art-step-guard.mjs`](../.agent/hooks/art-step-guard.mjs) (chặn ghi/xuất sang `assembled/` hoặc `showcase/` khi `G0` và `G1` chưa `PASS`, nhưng mở tự do cho vùng làm mảnh đơn `parts/`, `generators/`, `sculpt/`, `reference_fit/`, `proof/`, `qc_evidence/`) và [`sync-guard.mjs`](../.agent/hooks/sync-guard.mjs) (chặn kết thúc lượt nếu còn biên lai `ITERATING` chưa chốt, tự mở khóa khi agent kết thúc bằng `?` hoặc `🚨 Andon` để hỏi Director).

| Cổng | Điều kiện bắt buộc để `PASS` | Lệnh CLI tiêu chuẩn |
|---|---|---|
| **`G0` · Intake & Khóa `1` Mảnh** | Có ít nhất `1` file sub-material `RGBA` hợp lệ trong `2d/parts/`, `parts/`, `plates/` (trừ workflow `intake-split`) và khóa `--piece <id>` (thêm `--hair-method thick_mesh\|hair_cards` nếu là `hair-npr`). Thiếu ảnh tách sẵn → trả **`BLOCKED_NEEDS_SPLITTING`** buộc dừng đề xuất tách. | `node .agent/tools/step-gate.mjs check --workflow <w> --gate G0 --asset-dir <dir> --piece <piece> --json` |
| **`G1` · Form `1` Mảnh Đơn** | `G0 == PASS`. Ảnh `2D`: PNG/WebP có alpha thật, kích thước bội số `4`, `>= 1` proof. Mesh `3D` `.glb`: `> 0` tris, bbox 3D thật, `0` degenerate tris, `0` non-manifold edges sau hàn `0.0001 mm` (vỏ mở dùng `--allow-open-boundary` hoặc `hair_cards`), `>= 2` ảnh proof, kiểm SHA-256 nếu truyền `--replay-a/--replay-b`, và cặp `qc_evidence/` kết luận `ĐÚNG`. | `node .agent/tools/step-gate.mjs check --workflow <w> --gate G1 --asset-dir <dir> --piece <piece> --target <file> --proof <p1,p2> --qc-pair qc_evidence/<stem>.md --json` |
| **`G2` · Surface, UV & Shading** | `pieces[piece].G1 == PASS`. GLB có `TEXCOORD_0` hợp lệ cho mọi primitive tam giác và `>= 1` material (2D có alpha thật), `>= 2` ảnh proof sweep sáng/biểu cảm, và cặp `qc_evidence/` kết luận `ĐÚNG`. | `node .agent/tools/step-gate.mjs check --workflow <w> --gate G2 --asset-dir <dir> --piece <piece> --target <file> --proof <p1,p2> --qc-pair qc_evidence/<stem>.md --json` |
| **`G3` · Assembly, Fresh Reopen & Blind A/B** | `G2 == PASS` (và mọi mảnh trong `assembly_graph.json` đã `PASS` `G2`, hoặc truyền `--single-piece-delivery`). Chạy `check-modular-assembly.mjs` (`<= 2 mm`), kiểm `--reopen-report` (`ok: true`, `tris > 0`, `materials_ok !== false`), tùy chọn `--nonregress-report` & `--blind-report`, và cặp `qc_evidence/` kết luận `ĐÚNG`. | `node .agent/tools/step-gate.mjs check --workflow <w> --gate G3 --asset-dir <dir> --reopen-report <json> --qc-pair qc_evidence/<stem>.md --json` |
| **`G4` · Director Approve & Dọn QC** | Chỉ chạy sau khi Director phê duyệt. Xóa toàn bộ thư mục `qc_evidence/` tạm thời của asset và ghi biên lai `G4: PASS`. `dept-gate.mjs --role art-audio` sẽ báo lỗi nếu còn sót bất kỳ file `qc_evidence/` nào trong `<asset_root>/`. | `node .agent/tools/step-gate.mjs prune-qc --asset-dir <dir> --approved --json` *(xem trước bằng `--dry-run`)* |

### Chuẩn Cặp Evidence `qc_evidence/<stem>.png` + `qc_evidence/<stem>.md` (`5–10` Dòng Tiếng Việt)

Mọi vòng QC ở `G1`, `G2`, `G3` (kể cả **ĐÚNG**, **SAI** hay **CẦN CHỈNH**) phải đặt 2 file cùng tên gốc `<stem>` trong `qc_evidence/` (ảnh `.png`/`.webp`/`.jpg` `>= 32×32` kèm file `.md` đúng **`5–10` dòng không rỗng** tiếng Việt có đủ 3 ý: **Kết luận**, **Vì sao đúng/sai**, **Prompt / Giải pháp Delta**):

```markdown
# QC G1 — Mảnh tóc mái trước (L2_front_bangs)
- Kết luận: SAI
- Vì sao sai: Cụm mái giữa bị chia thành 5 ống trụ rời giống gai cứng, hở sọc da trán ở góc nghiêng 45 độ.
- Đối chiếu tham chiếu: Ảnh gốc có mảng mái trên liền khối rồi mới tách ngọn chữ S ở 1/3 dưới.
- Giải pháp Delta (vòng 2): Đổi từ ống bmesh sang dải hai đường biên (two-border ribbon) dùng ngã ba yên ngựa (quad saddle).
- Bước tiếp: Chụp lại Clay 0°/45°/90° và chạy lại step-gate.mjs G1.
```

- **Quyền tự do đổi giải pháp khi retry (`<= 3` vòng → `🚨 Andon`):** Nếu `G1`, `G2` hoặc `G3` chưa đạt (`status: ITERATING`), agent được phép đổi hẳn giải pháp dựng giữa các vòng thử (ví dụ đổi từ `bmesh` sang `Curves/Ribbons` hoặc `Sculpt + Retopo`) mà không bị hook cản trở. Từ vòng thử thứ **`3`** không đạt (`andonRecommended: true`), agent phải dừng dây chuyền báo **`🚨 Andon`** kèm cặp `qc_evidence/` để Director ra quyết định.
- **Xóa sạch ngay khi Director approve (`G4`):** Khi ông gật đầu đưa mẫu vào dùng, agent chạy `step-gate.mjs prune-qc --asset-dir <dir> --approved --json` để quét sạch `qc_evidence/` — tuyệt đối không để file QC tạm trôi vào runtime `<asset_root>/`.

---

## 5. Bản Đồ `5` Hộp Đồ Nghề Thực Chiến (`W1..W5`) & Mẫu Câu Ra Lệnh Cho Director

| Mã | Tên & Đường Dẫn Chuẩn | `--workflow` của `step-gate.mjs` | Hộp Đồ Nghề Thực Chiến (Tự Do Chọn) | Cổng Khóa Cứng Trọng Tâm |
|---|---|---|---|---|
| **W1** | [art-material-intake-and-split.md](../.agent/workflows/art-material-intake-and-split.md) | `intake-split` | Tách lớp `2d/parts/*.png` RGBA, bảng `5` dấu hiệu `REF-3`, `ComfyUI` / `image-generator` (`1-Call-Per-Sheet`), chừa `bleed_px` | `G0` chặn nếu thiếu RGBA tách sẵn (`BLOCKED_NEEDS_SPLITTING`); `G1` kiểm alpha thật, bội số `4`, 2D replay |
| **W2** | [modular-asset-assembly.md](../.agent/workflows/modular-asset-assembly.md) | `modular-3d` | `family_*.py` (`C0/C1`), SubD/Quad (`C2`), `Curves`, `Geometry Nodes`, `7` custom props, `Master -> Optimize` | `G1` `0` non-manifold; `G2` UV + material; `G3` socket `<= 2 mm` (`check-modular-assembly.mjs`), reopen `.glb`, blind A/B |
| **W3** | [multi-view-character.md](../.agent/workflows/multi-view-character.md) | `character-fit` | Reference-Fit thô → chia `1x` → refit, `Poly-by-Poly` `4` vòng loop, `3` cụm mắt rời, `mouth bag`, `Plain-Shell` trang phục, nhánh thú 4 chân | `G0` giữ riêng góc `3/4`; `G1` replay trùng byte + `0` quad lật; `G2` `Face_Proxy_Mask` + quét hở da; `G3` `foot-drift` + reopen `.glb` |
| **W4** | [stylized-hair-and-npr-shading.md](../.agent/workflows/stylized-hair-and-npr-shading.md) | `hair-npr` | Dải hai đường biên (`parallel transport`), `quad saddle`, `Hair_Proxy_Dome` normals, `2-Step Cel`, `Face SDF`, `HAIR-4`, `Inverted-Hull` tránh tự đổ bóng | `G0` khóa `thick_mesh` hay `hair_cards` + `1` lớp tóc; `G1` `Flat-ID` `0` hở da sọ/sau tai; `G2` sweep đèn `360°` + test nhắm mắt |
| **W5** | [anime-character-3d/SKILL.md](../Artist-lab/skills-lab/anime-character-3d/SKILL.md) *(Lab R&D)* | `character-fit` / `hair-npr` | Tra mục chọn lọc `Sections.json` (`toyxyz` `22ed72c`), `Face_Lab` replay (`L0`), Blender `5.3` `bench_01..05` (`compare_lookdev.py`, `audit_game_mesh.py`) | `L0` SHA-256 `Fit.{json,obj,glb}` trùng byte; rào bản quyền `0` byte mesh/preset bên thứ ba ra game; cấm vĩnh viễn `mazat` |

### 4 Mẫu Câu Ra Lệnh Thực Tế Cho Director

**1. Khi giao mẫu concept mới chưa tách sub-material (`W1` + `G0`):**
> *"Kiểm kê mẫu mới tại `<thư-mục-asset>` theo `W1` và chạy `step-gate.mjs` `G0` cho mảnh đầu tiên `<tên-mảnh>`. Nếu chưa có ảnh sub-material RGBA tách sẵn thì dừng ở `BLOCKED_NEEDS_SPLITTING`, liệt kê danh sách lớp cần tách theo `REF-3` và đề xuất phương án tách bằng `ComfyUI` hoặc `image-generator` trước khi dựng 3D."*

**2. Khi yêu cầu QC hoặc sửa đúng `1` mảnh nhỏ (`G1/G2` + tự do đổi giải pháp):**
> *"Chỉ xử lý đúng 1 mảnh `<tên-mảnh>` tại `<thư-mục-asset>` (gọi subagent `art-audio` sàn `Point >= 4`, không nhảy sang `assembled/`). Xuất ảnh Clay/Shaded cùng cặp `qc_evidence/<stem>.{png,md}` dài 5–10 dòng tiếng Việt giải thích rõ Kết luận, Vì sao đúng/sai và Giải pháp Delta, rồi kiểm qua `step-gate.mjs`. Nếu vòng đầu sai thì tự do đổi giải pháp dựng; quá 3 vòng chưa đạt thì dừng báo `🚨 Andon` cho tôi."*

**3. Khi Director đã duyệt mẫu và cần dọn sạch bằng chứng QC (`G4`):**
> *"Tôi approve mẫu `<tên-mảnh/asset>` tại `<thư-mục-asset>` (gọi `step-gate.mjs prune-qc --asset-dir <thư-mục-asset> --approved --json` để xóa sạch `qc_evidence/`). Xác nhận lại `0` file QC tạm sót trong runtime `<asset_root>/` và chạy `dept-gate.mjs --role art-audio` chốt biên lai."*

**4. Khi gọi dựng đầu / mặt / tóc anime trong phòng lab (`W5`):**
> *"Dùng skill lab `Artist-lab/skills-lab/anime-character-3d/SKILL.md` để dựng đầu và tóc nhân vật `<tên>` tại `<thư-mục-lab>` theo đúng trình tự `L0 -> L4`. Nhớ chạy smoke replay `Face_Lab` vào thư mục tạm ngoài repo, chỉ tra các mục cần thiết trong `Sections.json`, giữ riêng góc `3/4` để đối chứng độc lập, duyệt xong mặt trần (`G1`) mới đụng tóc, và đảm bảo `0` byte mesh/preset bên thứ ba lọt vào file bàn giao."*
