# Hướng Dẫn Vận Hành AI Game Studio Workspace

> **Phiên bản:** `2.1.0` | **Cập nhật:** `2027-01-01`
> Tài liệu thực chiến dành cho **Studio Director** (chủ dự án).
> Đọc thêm: [artist-gate-and-skill-routing-guide.md](artist-gate-and-skill-routing-guide.md) *(khóa cứng Gate/Evidence, Dual-Track Artist QA `>= 95%`, `Author != Judge`, sàn `Point 1–5` & workflows `W1..W6`)* · [game-studio-architecture-blueprint.md](game-studio-architecture-blueprint.md).

---

## 1. 4 Quy Chuẩn Vận Hành Bất Biến Của Studio ([PREFLIGHT.md](../.agent/PREFLIGHT.md))

1. **Tách Biệt Tuyệt Đối Kho Workspace & Các Sub-Repo Dự Án Qua Git Submodules (`Zero Project Data in Workspace Git`):**
   - Kho `games-studio-workspace` chỉ chứa hệ điều hành của Studio (`.agent/` skills, workflows, hooks, tools, khu thử nghiệm kỹ năng tách biệt `Artist-lab/skills-lab/` và `documents/`).
   - Mỗi dự án trong `Projects/<slug>/` là một Git Repository độc lập có remote riêng (`git@github.com:<owner>/<slug>.git`) và được đăng ký vào Workspace dưới dạng **Git Submodule** trong `.gitmodules` (chỉ lưu con trỏ gitlink `160000` — **không một dòng code, tài sản đồ hoạ hay dữ liệu game nào nằm trực tiếp trong kho Git của Workspace**, nhưng khi clone bằng `git clone --recurse-submodules` hoặc chạy `git submodule update --init --recursive` sẽ tự động kéo trọn bộ các sub-repo dự án về máy). Các thư mục nháp/cục bộ như `Requests/`, `documents/*/`, `References/`, `.agent-runs/` vẫn bị khoá cứng trong [.gitignore](../.gitignore).
2. **Luồng Duyệt 2 Bước (`Interview -> Overview Plan -> Producer Tự Bẻ Chi Tiết Lên GitHub`):**
   - **Bước 1:** Với dự án mới hoặc tính năng còn mở, Agent phỏng vấn ngắn gọn (`clarify` + `taste`) để hiểu đúng ý đồ & gu của ông. Nếu dự án đã có sẵn thông tin, Agent cử `research` đi đọc khảo sát trước (luôn ưu tiên `local-scout.mjs` ở `Tier 0` trước khi đọc rộng).
   - **Bước 2:** Agent xuất bản **Kế Hoạch Tổng Quan (`Overview Plan`)** ngắn gọn bằng tiếng Việt ra file Markdown tại `documents/<Tên dự án>/overview-plan.md` (theo [overview-plan.md](../.agent/workflows/overview-plan.md)) và **dừng lại gửi link chờ ông duyệt**. Sau khi ông gật đầu, tài liệu được khoá `status: locked` và **Producer** tự động tạo/cập nhật GitHub Repo, Milestones, bảng Project v2 cùng các **GitHub Issues** cho từng phòng ban mà không làm rối khung chat.
3. **Đội Hình Phòng Ban, `2-Ring Verification` & Chốt Cơ Khí (`Point >= 2`):**
   - Đầu mỗi lượt chính, hook `skill-map-reminder.mjs` tự nhắc bản đồ skill để Agent chỉ đọc `1–4` mục khớp ngữ cảnh và in **`Matched Skills & Workflows: [...]`** ngay dòng đầu.
   - Chỉ `Point 1` (hỏi đáp hoặc sửa 1–2 dòng chữ) mới làm trực tiếp. Từ `Point >= 2`, phiên chính bắt buộc giữ vai **`producer`**: gọi Sub-agent có gắn thẻ `ROLE:`, `C/I/F/V`, `POINT:` và `Model` tường minh qua chốt `subagent-dispatch-guard.mjs` (cấm `"inherit"`, khóa sàn **`Point >= 4`** cho mọi tác vụ Artist / 2D-3D / Blender / Character / Visual-QA).
   - **Kiểm chứng 2 vòng (`2-Ring`) + Dual-Track Artist QA `>= 95%` (`art-qa-measure.mjs` + `step-gate.mjs`):** Phòng ban tự lặp nội bộ qua `dept-gate.mjs` (`<= 3` vòng → handoff `<= 30` dòng hoặc báo `🚨 Andon`). Riêng tài sản 2D/3D/Character phải tách độc lập tác giả (`ROLE: art-audio`) và người chấm phiên mới (`ROLE: art-qa`, sàn `Point >= 4`, khóa `Author != Judge` bằng lifecycle hooks), đo kép `min(Track_A, Track_B) >= 95.0%` không bù trừ chéo, xuất `qc_evidence/<stem>.{png,md,qa.json}` (`5–12` dòng tiếng Việt), giữ bền `Human Audit Pack` trong `proof/` và xóa sạch `qc_evidence/` ở `G4` khi approve — xem chi tiết tại [artist-gate-and-skill-routing-guide.md](artist-gate-and-skill-routing-guide.md). Vòng ngoài `producer` chốt bằng `producer-reducer.mjs`, `3`-sample SSOT spot-check và `adversarial-review` phiên độc lập trước khi merge.
4. **Phân Tách Ngôn Ngữ Rõ Ràng & Điền Đủ Dữ Liệu Phòng Ban:**
   - **Tiếng Việt** *(giữ nguyên thuật ngữ chuyên môn, tên biến và mã ID tiếng Anh)*: Trò chuyện, bản `Overview Plan`, ghi chú `qc_evidence/<stem>.md`, và **toàn bộ tài liệu sống của dự án** (`PROJECT.md`, `STYLE_ANCHOR.md`, `departments/MOC.md`, và `departments/01..06`). Mọi phòng ban có liên quan tới dự án đều phải có tài liệu thực chất — cấm bỏ trống thư mục rỗng.
   - **Tiếng Anh**: Toàn bộ `SKILL.md`, `workflows/*.md`, mã nguồn, comment 1 dòng, khoá JSON/YAML, Conventional Commits và tiêu đề 3 mục trong MR (`Name`, `Agent`, `Description`).

```mermaid
flowchart LR
    G1["1. Skill Map, Hỏi Ý Đồ & Trinh Sát (clarify, taste, research)"] --> G2["2. Trình Overview Plan & Chờ Director Duyệt"]
    G2 --> G3["3. Producer Mở Issues, Khóa Contract & Phóng Subagent (Ring 1 + step-gate)"]
    G3 --> G4["4. Producer-Reducer, 3-Sample Spot-Check, QA & Fresh Adversarial MR"]
```

---

## 2. Cách Giao Việc Hàng Ngày (Ông Đóng Vai Game Director)

Ông luôn mở thư mục gốc `Games studio/` trên IDE và giao bài bằng tiếng Việt tự nhiên:

### 2.1. Mở một dự án mới trong `Projects/<slug>/`
> *"Tôi muốn làm một dự án mới tên `<Tên dự án>`, thể loại `<Thể loại>`, dùng `<Engine>`. Hãy phỏng vấn tôi các điểm cần chốt rồi lên Overview Plan cho tôi duyệt nhé."*

- Sau khi ông trả lời ngắn gọn và duyệt bản **Overview Plan**, `producer` sẽ tự động:
  1. Dựng sub-repo độc lập tại `Projects/<slug>/` (`bootstrap-game.mjs`).
  2. Chạy `gh-studio.mjs repo-init` tạo repo `private` riêng trên GitHub, tự động đăng ký `Projects/<slug>` làm **Git Submodule** trong `.gitmodules` của Workspace, gắn bộ nhãn 11 phòng ban (`Producer`, `Research`, `Narrative`, `Design`, `Balance`, `Level`, `Art-Audio`, `Architect`, `Engineer`, `QA`, `Art-QA`), tạo Milestone `M1-Foundation`, nối bảng GitHub Project v2 và bẻ các đầu việc thành **GitHub Issues**.
  3. Tách nhánh làm việc từ `main`, phóng dàn Sub-agent các phòng ban viết đầy đủ tài liệu tiếng Việt vào `departments/01..06` + `registry.yaml` + code nền tảng + test, đóng ngay các Issue đã hoàn tất (`gh-studio.mjs close`), mở MR chuẩn và chạy phiên `adversarial-review` độc lập (nếu `clean` tự động merge vào `main`; nếu trượt 3–4 phiên liên tiếp thì reject, báo ông và rà soát lại `overview-plan.md`).

### 2.2. Giao thêm tính năng / chỉnh sửa cho dự án đã có
> *"Vào dự án `<slug>`, phân tích hiện trạng rồi lên Overview Plan bổ sung hệ thống `<Tên tính năng>` cho tôi xem trước."*

- Producer sẽ cử `research` chạy `local-scout.mjs` đọc hồ sơ hiện tại của `Projects/<slug>/`, trình **Overview Plan** gọn gàng, đợi ông chốt rồi mới tạo GitHub Issues và gọi các phòng ban liên quan vào làm đồng thời.

### 2.3. Điều phối Artist 2D/3D, Dual-Track `art-qa >= 95%`, Step-Gate & Anime Lab (`W1..W6`)
- Toàn bộ quy trình kiểm kê/tách mảnh 2D (`W1`), dựng modular 3D (`W2`), nhân vật đa góc (`W3`), tóc & shader NPR (`W4`), phòng lab anime 3D (`W5`), thẩm định độc lập `ROLE: art-qa` `Track A (H1)` / `Track B (H2)` (`W6a`/`W6b`), cách đọc `qc_evidence/` `5–12` dòng và **4 mẫu câu ra lệnh thực tế** đều được gom gọn tại [artist-gate-and-skill-routing-guide.md](artist-gate-and-skill-routing-guide.md).

### 2.4. Khoá tài liệu chuẩn, Đồng bộ ngược & Dạy "Gu"
- **Khoá GDD đã duyệt:** *"Khoá `status: locked` cho bản GDD này nhé"* → Hook `write-guard.mjs` sẽ chặn và hỏi ý ông nếu về sau có Agent định sửa vào.
- **Sửa thông số lúc chơi thử:** *"Tăng tốc độ lướt thêm 20% rồi đồng bộ ngược lại tài liệu nhé"* → Tự động khớp lại cả `data/` ↔ `registry.yaml` ↔ GDD phòng ban ↔ `MOC.md`.
- **Sửa lưng / Dạy Gu:** Nhắn rõ lưu riêng cho dự án (`STYLE_ANCHOR.md`) hay lưu thành luật chung toàn Studio (`DIRECTOR_PROFILE.md`).

---

## 3. Phụ Lục: Bộ Lệnh CLI Node.js Thuần Của Studio (`.agent/tools/*.mjs`)

```bash
# 1. Khởi tạo dự án mới & quản lý GitHub Repo / Submodule / Issues / MR
node .agent/tools/bootstrap-game.mjs --slug <slug> --name "<Project Name>" --engine <Godot|Unity|Unreal|Web|Custom> --genre "<Genre>" --json
node .agent/tools/gh-studio.mjs repo-init --repo <owner>/<slug> --project-dir Projects/<slug> --json
node .agent/tools/gh-studio.mjs submodule-sync --repo <owner>/<slug> --project-dir Projects/<slug> --base main --json
node .agent/tools/gh-studio.mjs create --repo <owner>/<slug> --title "[Design] Core Loop GDD" --label "Design" --milestone "M1-Foundation" --body "..." --json
node .agent/tools/gh-studio.mjs close --repo <owner>/<slug> --issue 1 --body "Completed and verified" --json
node .agent/tools/gh-studio.mjs mr-create --repo <owner>/<slug> --base main --head feat/1-foundation --title "feat(core): build studio foundation" --body-file mr.md --json
node .agent/tools/gh-studio.mjs mr-merge --repo <owner>/<slug> --pr 1 --delete-branch --json

# 2. Local Context Scout (Tier 0 — tra cứu surgical trước khi đọc file lớn)
node --no-warnings .agent/tools/local-scout.mjs --intent overview --project Projects/<slug> --json
node --no-warnings .agent/tools/local-scout.mjs --intent contract --project Projects/<slug> --query "<symbol-or-id>" --json

# 3. Dual-Track Artist QA (>= 95%), Step-Gate (G0 -> G4, reset-andon) & kiểm lắp ráp Modular
node .agent/tools/art-qa-measure.mjs lint-submission --asset-dir <dir> --submission <dir>/proof/<piece>_g1_submission.json --json
node .agent/tools/art-qa-measure.mjs measure --asset-dir <dir> --submission <dir>/proof/<piece>_g1_submission.json --out-stem <piece>_g1 --json
node .agent/tools/art-qa-measure.mjs verify-report --asset-dir <dir> --submission <dir>/proof/<piece>_g1_submission.json --qa-report <dir>/qc_evidence/<piece>_g1.qa.json --json
node .agent/tools/step-gate.mjs check --workflow <intake-split|modular-3d|character-fit|hair-npr> --gate G0 --asset-dir <dir> --piece <piece> --json
node .agent/tools/step-gate.mjs status --asset-dir <dir> --json
node .agent/tools/step-gate.mjs reset-andon --asset-dir <dir> --piece <piece> --gate G1 --reason "<Director decision>" --json
node .agent/tools/step-gate.mjs prune-qc --asset-dir <dir> --approved --dry-run --json
node .agent/tools/step-gate.mjs prune-qc --asset-dir <dir> --approved --json
node .agent/tools/check-modular-assembly.mjs --graph <dir>/assembly_graph.json --runtime <asset.glb> --json

# 4. 2-Ring Verification: Ring 1 (dept-gate.mjs) & Ring 2 (producer-reducer.mjs)
node .agent/tools/dept-gate.mjs --role <role> --project Projects/<slug> --handoff .agent-runs/handoffs/<issue>-<role>.md --touched "<r1,r2>" --json
node .agent/tools/producer-reducer.mjs preflight --project Projects/<slug> --json
node .agent/tools/producer-reducer.mjs audit --project Projects/<slug> --brief <brief.json> --digest <digest.md> --json

# 5. Kiểm tra đồng bộ chuỗi tài liệu, chuẩn SKILL.md, an toàn staging & rút gọn log
node .agent/tools/check-sync.mjs --project Projects/<slug> --json
node .agent/tools/validate-skills.mjs --strict --general-purity --json
node .agent/tools/validate-skills.mjs --root Artist-lab/skills-lab --strict --json
node .agent/tools/inspect-staging.mjs --repo Projects/<slug> --message "feat(core): add state machine" --json
node .agent/tools/log-digest.mjs <path-to-log> --json

# 6. Dọn rác bằng chứng .agent-runs/ (CHỈ chạy khi Director yêu cầu thủ công)
node .agent/tools/clean-evidence.mjs --dry-run --json
node .agent/tools/clean-evidence.mjs --apply --keep-latest 1 --json
```
