# Ghi Chú Dữ Liệu Build Skill — *Osterra Chronicles: Darking Saga*

> Tài liệu data gốc tổng hợp trực tiếp từ các phiên trao đổi giữa Studio Director & AI để chuẩn hóa vào bộ skill trong [`srpg-concept-previs`](srpg-concept-previs/SKILL.md) và [`blender-3d-modeler`](blender-3d-modeler/SKILL.md).

---

## Phần A — Tổng Hợp Quy Tắc Vận Hành Build Skill (`1/` – `8/`)

- **`1/` Chỉnh Sửa Đúng Trọng Tâm (`Surgical Edit Lock`):**
  - Chỉ thay đổi đúng những gì được yêu cầu; tuyệt đối không tự ý đổi, làm biến dạng hoặc vẽ lại các chi tiết đã duyệt và không nằm trong yêu cầu sửa (ví dụ: đã chốt dáng huy hiệu, khuôn mặt, trâm cài hay bảng màu thì phải khóa giữ nguyên qua mọi lượt sau).
- **`2/` Phân Bổ Số Lượng Góc Nhìn Theo Từng Nhân Vật & Độ Tuổi (`Character & Age-Driven View Count`):**
  - Không áp cứng một con số góc xoay cố định cho toàn game — số lượng góc nhìn phải linh hoạt theo từng nhân vật, độ tuổi (nhân vật trung niên/lão tướng nhiều nếp hằn, râu tóc, sẹo chiến trường cần thêm góc cận mặt/sau gáy hơn lính trẻ hoặc giáp kín đầu) và mức độ bất đối xứng *(chi tiết chia mức tại mục `5/` và bảng 5 trục Phần B)*.

- **`3/` Ảnh Concept Gốc Sạch 100% VFX (Tách Biệt Model Sheet & Hiệu Ứng Chiến Đấu):**
  - Không nung khói ở bịt mắt, tia băng/sét ở mắt hay khói dày ở lưỡi kiếm lên ảnh Hero Anchor hoặc Turnaround gốc.
  - Mọi VFX chiêu thức, bá khí, sương hàn băng để riêng cho `Lane 4` / Cut-in / Ultimate trong engine (`Dùng làm mẫu cho nghệ sỹ VFX chứ không dính chết lên mô hình 3D`).
- **`4/` Tỷ Lệ Chiều Cao & Giải Phẫu Thật + Quy Tắc Chống Ăn Nét (`Anti-Trace`) & Neo Chi Tiết (`Part Anchor`):**
  - Tránh tuyệt đối lỗi đầu to – thân ngắn/nhỏ (`1:6.0–1:7.0`). Ví dụ nhân vật nam cao `1m85–1m90` phải đạt tỷ lệ **`~1:8.2–8.5`** (đầu gọn `~1/8.3` chiều cao tổng, vai mở rộng lực **`2.7–3.0×`** bề ngang đầu, chân dài **`>= 52%`** chiều cao), kiếm cầm xuôi thoáng bên hông không vắt ngang cắt đôi chân.
  - Khi cần sửa tỷ lệ thân/vai cho bớt nhỏ, **không đè lại ảnh Full-Body cũ bị hẹp** (sẽ bị AI ăn nét cũ); hãy dựng lại từ `Face Anchor` cận mặt trên khung `9:16`.
  - Bù lại, mọi chi tiết nhỏ đã được duyệt (như **huy hiệu ve áo** bản `v4`) phải được lưu crop riêng làm `Part Anchor` để khi dựng lại body mới **không tự ý đổi hình dáng/vị trí chi tiết đã duyệt** (tuân thủ cứng quy tắc **`1/`**).
- **`5/` Phân Tầng Số Lượng Góc Xoay + Bảng Callout Cận Cảnh Siêu Nét (`Part Callout Sheets`):**
  - Chỉ chạy hàng loạt góc xoay **sau khi Director Confirm** xong `0°` Face + Full-Body.
  - **Mức 1 — Lính thường / Giáp đối xứng (`14` bộ giáp dùng chung):** `3–4` góc (`0°, 45°, 90°, 180°`) + `1` bảng vũ khí (có thể mirror 2 bên).
  - **Mức 2 — Hero bất đối xứng (như `#13 Richard` — cấm mirror):** **`6` góc Full-Body** (`0°` + `5` góc sau confirm: `45°, 90°, 180°, 225°, 270°`) + **`3` góc cận đầu** (`45°, 90°, 180°` sau gáy khóa dây bịt mắt & tóc cột) + **`2` Bảng Callout phóng đại cận cảnh** (`Vũ khí + Bao kiếm` trực giao và `Huy hiệu / Giáp vai / Bịt mắt / Găng / Ủng` phóng to) để khi lên 3D không bị mờ/mất chi tiết lúc zoom.
  - **Mức 3 — Boss đa tầng / nhiều cánh (như `Abaddon` 6 cánh):** `10–12` góc (có thêm góc nhìn cao `38°`) + `2–3` bảng Callout cánh/giáp/quyền trượng.
  - **Riêng nhánh `2.5D / HD-2D` (Cutout / Spine 2D trên bàn cờ 3D):** Chỉ cần **`4` góc chéo** (`Trước 3/4 Trái/Phải`, `Sau 3/4 Trái/Phải`) + `6` biểu cảm chân dung.
- **`6/` Kiến Trúc Modular `Base Body + Material Swap + Weapon Socket`:**
  - Hình concept có thể cầm vũ khí mẫu để lấy thần thái, nhưng khi vào sản xuất `3D / 2.5D` phải dựng **`Base Body` tay không** theo các khung chuẩn + bộ **Material / Texture lớn (`Material Atlas`)** để lắp ráp và đổi qua lại cho nhiều nhân vật/phe khác nhau.
  - **Vũ khí tách rời 100% (`Grip Pivot 0,0,0`):** Luôn lắp động vào **`Hand_R_Socket`** tùy cây kiếm/trượng nhân vật đang trang bị trong trận, không hàn chết vào mesh cơ thể.
  - Phụ kiện/huy hiệu cài áo phải đúng tỷ lệ thực tế gọn gàng (ví dụ huy hiệu gia tộc trên ve áo chỉ bằng **`~1/2`** cỡ bảng lớn, ngang trâm cài áo choàng).
- **`7/` Định Hướng Style & Kỹ Thuật `Blender 5.3` (`2.5D / HD-2D`):**
  - Loại bỏ hoàn toàn `VRoid` / phong cách VTuber / mặt cằm V-chin trẻ con. Neo cứng phong cách **Western Seinen Dark-Fantasy** (nét mực gắt, tô khối mảng `2-Step Cel-Shade 60-30-10`, độ nặng ngang chất khí chất của `Abaddon`).
  - Kỹ thuật `Blender 5.3` đã test thực tế: tách nền bằng `numpy` BFS nối viền (+ dọn thêm vùng xám khép kín nửa dưới `r < 0.62 H` có gradient phẳng cho Boss nhiều cánh/áo rộng), auto-crop sát đế giày, `img.pack()` trong RAM, shader `Principled BSDF` (`DITHERED` đổ bóng thật xuống nền gạch), nghiêng card `-13°` hướng camera `38°`, đặt cổng vòm Gothic **phía sau** bục Boss để tránh che tầm nhìn, vật liệu đá dùng `Noise` đa tầng (tránh đốm tròn `Voronoi`).
- **`8/` Nguyên Tắc Build Skill: Pause & Check Từng Bước (`Step-by-Step Lab Gate`):**
  - Mục tiêu hiện tại trong `skills-lab` là **thử nghiệm & hiệu chỉnh chuẩn skill** (không phải sản xuất hàng loạt), nên sau **MỖI BƯỚC** bắt buộc **dừng lại (`Pause`) báo kết quả cho Director check & confirm** rồi mới được chạy bước tiếp theo — tuyệt đối không tự động chạy dây chuyền từ `Face` -> `Full-Body` -> `Turnaround` -> `Blender`.
  - **Bài học thực chiến đã kiểm chứng tại Bước 2:**
    1. **Khóa form khi đã đạt tổng thể (`Lock-When-Balanced`):** Khi bản Hero Anchor đã đạt chuẩn **cân đối + cao ráo** (`#13 Richard` bản `v4`), khóa chốt ngay — tuyệt đối không đập đi dựng lại từ đầu kẻo AI làm lùn hoặc vỡ dáng.
    2. **Quy luật `Full-Body Pixel-Lock` vs `Part Anchor Crop`:** Truyền ảnh Full-Body cũ làm `Image 1` sẽ khiến AI bị khóa cứng khung pixel dáng & góc kiếm cũ; ngược lại truyền **mảnh crop nhỏ `Part Anchor`** (ví dụ mảnh huy hiệu `v4` `123×165px`) giúp AI chép chính xác `1:1` chi tiết nhỏ mà không phá form.
    3. **Dừng sạch khi nghẽn tải (`HTTP 503 No-Loop Guard`):** Gặp `HTTP 503` trên model sinh ảnh thì dừng ngay, đóng subagent (`0` chạy ngầm), không spam retry vô ích.
    4. **One-Call-Per-Sheet Gate:** `1` tấm = đúng `1` lần gọi sinh ảnh rồi trả về check ngay; cấm subagent tự ý đốt thêm lượt tinh chỉnh khi chưa hỏi Director (tránh dính `HTTP 503` làm tắc tấm sau như ở `3A` -> `3B`).
    5. **Khớp Niên Đại Trung Cổ & Cấm Da Xác Sống (`Medieval Era-Match & Living Skin Guard`):** Nhân vật Trung Cổ cấm tóc vuốt salon hiện đại khiến đầu bị "trỗi" khỏi bộ giáp cổ (dùng tóc tự nhiên rối gió buộc dây da thô, râu sẹo phong kiến), nhưng **tuyệt đối không hạ bão hòa quá tay thành da xanh xám như xác sống** — người sống phải giữ sắc da ngăm ấm khỏe tự nhiên.
    6. **Kỹ Thuật Ghép Đầu Không Vỡ Dáng (`Surgical Head-Graft`):** Tận dụng ngược `Full-Body Pixel-Lock`: khi thân đã chốt chuẩn (`Image 1`), chỉnh xong `Face Anchor` rồi đưa `Image 1 = Body chuẩn` + `Image 2 = Face mới` để thay sạch đầu mà giữ nguyên `100%` chiều cao, huy hiệu, giáp và kiếm.
    7. **Phân Tầng Độ Tuổi Khuôn Mặt & Khóa Gia Huy Chung (`Age-Tier Face Separation` & `Shared House Crest Part Anchor Lock`):**
       - `youth_clean` (`16–24t`) phải dùng **nước da sáng sạch** (tuyệt đối không bôi bụi/ám khói sẫm kiểu lão tướng `40–55t+`) và **đường cằm thanh thoát hơi nhọn kiểu thiếu niên anime** (cấm hàm vuông gạch hay nếp nhăn trung niên; giữ hàm vuông & bụi phong trần riêng cho nhóm `middle_aged_weathered` như `#13 Richard`).
       - Các nhân vật cùng một **Đại Gia Tộc (`Great House`)** (ví dụ `#07 Edward` & `#08 Keria` thuộc `01. House Valoris`) **bắt buộc dùng chung 1 mảnh crop `Part Anchor`** cho huy hiệu/trâm cài gia tộc để dáng khiên, hướng mũi thương/kiếm và tỷ lệ khớp `1:1` với nhau.
  - **Bài học thực chiến Stage-2 Blender `5.3` (`Bước 5 -> Bước 7` trên `#13 Richard Reinhart`):**
    1. **Master Base bất biến + Clone-and-Fit theo nhân vật (`Immutable Base Library`):** Dựng sẵn khuôn cơ thể chuẩn (`library/bases/BASE_<Frame>.blend`, `scale 1,1,1`) kèm rig `20` xương + `5` Socket gắn thẳng vào xương (`parent_type='BONE'`), test chuyển động Base đạt chuẩn 1 lần; khi làm nhân vật cụ thể **bắt buộc CLONE ra bản riêng** và co giãn/bake đúng chiều cao & tỷ lệ bề ngang từ Turnaround `4A` vào cả mesh lẫn xương trước khi may đồ (cấm sửa đè file Base gốc hoặc ép mọi nhân vật cùng 1 cỡ).
    2. **Quy trình May Đồ -> Tỉa Da Chìm -> Single `ORM` Atlas -> Transfer Top-4 Weights -> Combine `1` SMR:** Dùng clone Rest Pose làm khung đo (`closest_point_on_mesh`, chồng mí giáp vai `Overlapping Lames`, áo choàng rủ về sau `+Y`), **cắt bỏ mặt da bên dưới quần áo** để chống lòi da lúc chạy animation, gộp Albedo + `ORM` (`R=AO, G=Roughness, B=Metallic`) thành **đúng `1` Material**, chuyển trọng số `Top <= 4` xương/vertex (`Dual-Quaternion Preserve Volume`), combine thành `1` `SkinnedMesh` duy nhất và để vũ khí tách rời 100% ở `(0,0,0)` gắn qua `Socket_Hand_R`.
    3. **Kiểm tra Headless Gate & Cô Lập Đèn Đồ Tối:** Chạy `qa_unity_export.py v0.2.0` (`--budget-tris`, `--max-materials 1`, check `unparented_sockets == []`) trực tiếp trên file export; khi render showcase thép đen/gỗ mun/obsidian phải tắt đèn rig ngoài để không cháy sáng thành màu xám.
    4. **Sai lầm Full-Body Hunyuan & Luật 4 Bước Tách Món Rời + QC Từng Món (`Part-by-Part + Per-Part QC Gate`):**
       - **Cấm tuyệt đối** đưa nguyên tấm Full-Body mặc đồ vào `Hunyuan3D-2mv` làm 1 khối liền — mặt sẽ bị chảy biến dạng, còn tay/áo choàng/kiếm dính chùm thành tượng đá không rig được. Hình đưa vào 3D AI **càng đơn giản, tách rời và sắc nét thì ra 3D càng chuẩn**.
       - **4 bước chuẩn đã khóa giữa Director & Studio:**
         - **Bước 1 — Vẽ detail từng phần (`srpg-concept-previs`):** Full-Body `0°/4A` chỉ để chốt dáng/tỷ lệ lắp ráp; muốn lên 3D đẹp phải vẽ đủ góc sạch cho từng món riêng (**Cụm Đầu: Chỉ Mặt + Tóc** tách áo choàng, **Áo khoác**, **Áo choàng**, `3A/3B` từng món giáp/vũ khí).
         - **Bước 2 — Base Shape (`MPFB2` + `mixamo_unity`):** Giữ Base người thật có khuôn mặt/tay chân chuẩn + xương sẵn, khi làm nhân vật nào thì **Clone & Fit** theo kích cỡ nhân vật đó.
         - **Bước 3 — Dựng 3D & QC Xong Từng Món Một (`Per-Part QC Gate`):** Đẩy từng món đơn giản, sắc nét qua `Hunyuan3D-2mv` (`--octree 256 --chunks 8000` để nhẹ RAM, ghim `transformers==4.48.3`) hoặc `bmesh` (vũ khí/huy hiệu) -> dọn lưới/texture hoàn chỉnh -> **bắt buộc QC riêng món đó đạt chuẩn 100% rồi mới qua món tiếp theo**!
         - **Bước 4 — Lắp ráp lên Base & Gắn Rig (`blender-3d-modeler`):** Lắp từng món hoàn chỉnh vào đúng xương/socket trên Base Shape đã fit -> cắt da chìm -> transfer Top-4 weight -> kiểm tra Combat Pose -> xuất qua `qa_unity_export.py v0.2.0`.
    5. **Mục tiêu khóa cứng vẫn là 3D chuẩn `Fire Emblem / Honkai: Star Rail` (tạm dừng pass tóc `bmesh`, mai chốt tiếp):**
       - **Luật Tách Nhỏ Hơn Nữa (`Sub-Split Rule`):** Chi tiết nào quá phức tạp phải tách nhỏ tiếp (VD: `Đầu` -> `Mặt Base` + `Tóc` + `Bịt mắt`), QC đạt từng món trước khi lắp.
       - **Nguyên nhân pilot `MPFB2 + bmesh + Hunyuan3D local` chưa đạt:** `MPFB2` tả thực + PBR rơi vào Uncanny Valley ("nhựa"); code `bmesh` không điêu khắc được lọn tóc mềm; `Hunyuan3D-2mv` local (`octree 256`) bị rỗ/đục lỗ khi gặp vỏ tóc mỏng.
       - **5 trụ cột chuẩn 3D `Fire Emblem / HSR`:** (1) Lưới Stylized cách điệu (tóc Curve Ribbon UV thẳng, mắt/mi nhiều lớp); (2) **NPR / Toon Cel-Shader** thay PBR thuần; (3) **Face SDF Shadow Map** cho bóng mặt 2D sắc nét; (4) **Custom Smoothed Vertex Normals**; (5) **Texture UV sơn tay/AI + Viền nét mực (`Inverted-Hull Outline`)**.
       - **Kết quả kiểm chứng Tripo `v3.1 HD` (`Direct` vs `Modular`):**
         - Đã kết nối **Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`)**; `tripo_image_to_model` (`hd v3.1-20260211`, `detailed`, texture `4K`) + `CorrectiveSmooth` + **Stylized Seinen Shader & viền mực `Backfacing`** tái tạo chuẩn `~95%` thần thái mặt trước `0°`.
         - Tuy nhiên gói tài khoản cá nhân khóa `multiview_modeling` (chỉ nhận `1` ảnh đơn `0°`), nên đúc liền nguyên đầu khiến mặt sau `180°` bị AI tự bịa lệch khỏi `Turnaround 4A`, và tự động re-topology trên khối đúc dính chùm sẽ làm lem vết cắt. Cần chuyển sang kiến trúc tách mảnh ở mục `6.` bên dưới.
         - **Không** chạy tiếp pass polish tóc ống `bmesh` cũ (`PartQC_Richard_Hair`).
    6. **Kiến Trúc Lắp Ráp LEGO & Quy Trình Lưới Dày Trước (`Universal LEGO Heavy-First + Clean-Slate 3D + Layout/Material Manifest`):**
       - **Xác Nhận Nguồn Concept 2D Hợp Lệ (`2D Concept Source Clarification`):**
         - Các bản vẽ Stage-1 gồm `richard_turnaround_4a_empty_body_ortho_1796233658916.jpg` (`4A`), `richard_hair_wig_4view_ortho_1796238655015.jpg` (`Hair 4-View`), `richard_callout_3b_layer_c_props_1796230512546.jpg` (`3B`), `richard_callout_3a_weapon_scabbard_v2_1796233632590.jpg` (`3A`), và `richard_face_anchor_medieval_v5_1796231138575.jpg` (`Medieval v5`) **ĐỀU LÀ Concept 2D Stage-1 hợp lệ** (tuyệt đối **không** vứt bỏ concept 2D).
         - Chỉ loại bỏ hoàn toàn các **sản phẩm thử nghiệm 3D lỗi** (`MPFB2` mặt nhựa, tóc ống `bmesh`, khối 3D đúc liền/chắp vá hỏng) để dựng mới sạch từ đầu.
         - **Quy tắc Đối chiếu Xuyên Bảng (`Cross-Sheet Reconciliation`):** Lấy chất liệu sợi tóc & dòng chảy lọn mái/đỉnh từ `Hair 4-View` + `Medieval v5`, đồng thời khóa cứng **chùm đuôi tóc chiến binh gọn sau gáy (`~6–8 cm`, nằm chính giữa gáy và khuất sau cổ ở góc `0°`)** cùng **đường dây bịt mắt vòng dưới lớp tóc** theo đúng `4A` Full-Body (`0°, 90°, 180°, 270°`) và `3B`.
       - **Quy Trình Chuẩn 7 Bước LEGO Lưới Dày Trước (`Universal 7-Step LEGO Heavy-First Workflow` — Áp dụng cho MỌI asset 3D: Nhân vật, Vũ khí/Đạo cụ, Môi trường, Cây cối/Thảm thực vật):**
         - **B1 — Soi kỹ Concept 2D & Bóc tách mảnh LEGO (`Decompose & Feasibility Audit`):** Xác định tổng số mảnh rời, kiểm tra **đủ tách để gán Material riêng không** (`Material Sufficiency`) và **hình khối từng mảnh có lên lưới sạch không** (`Mesh Feasibility` — mảnh nào tự che khuất hoặc dễ dính bệt thì tách nhỏ tiếp).
         - **B2 — Ghi nhận vào Hồ sơ Lắp ráp (`Part + Layout + Material Manifest`):** Lưu danh sách mảnh (`manifests/<asset_id>_lego.json`), nguồn mẫu 2D, `material_id`, phương pháp dựng lưới, `layout_schema` (socket/offset), và trạng thái từng mảnh (`pending -> generated -> matched -> assembled`) trước khi chạy 3D.
         - **B3 — Dựng từng mảnh ở chất lượng Lưới Dày Mượt (`Heavy High-Poly First`):** Luôn tạo lưới ban đầu dày, nét và smooth tối đa (`High-Poly Master`) để giữ trọn chi tiết khối; tuyệt đối **không** hạ lưới sớm lúc đang dựng mảnh.
         - **B4 — Đối chiếu `1:1` với mẫu đã tách & Vòng lặp Làm lại (`1:1 Match Check & Redo Loop`):** Render mảnh 3D cùng góc với mẫu 2D đã tách để so khớp; **chưa match thì sửa/dựng lại ngay mảnh đó và đối chiếu lại** đến khi đạt `matched` mới qua mảnh khác.
         - **B5 — Ghép hoàn chỉnh kiểu LEGO (`Full Assembly After All Pieces Match`):** Chỉ khi đủ `100%` mảnh đạt `matched` mới lắp ghép tự động theo `Layout Schema` thành bản `High-Poly Complete Master`.
         - **B6 — Tối ưu giảm lưới về sau cho Performance (`Deferred Optimization / LOD`):** Khi cần đưa vào runtime chiến trận đông quân mới chạy bước Retopo Quad / Decimate / Bake Normal+Albedo Atlas từ bản `High-Poly Master` xuống ngân sách game.
         - **B7 — Tư duy LEGO xuyên suốt toàn dự án:** Áp dụng đồng nhất cho **Nhân vật/Quái**, **Vũ khí/Đạo cụ**, **Kiến trúc/Môi trường**, và **Cây cối/Thảm thực vật** (gốc, thân, cành lớn, nhánh con, tán lá, rêu/đá).
       - **Tách Rời Cụm Đầu `#13 Richard` Thành `3` Nhóm / `11` Mảnh Nguyên Tử (`manifests/char_13_richard_head_lego.json`):**
         - **`1/` Hộp sọ, Mặt & Ngũ quan (`01_Skull_And_Face`):** `part_01_cranium_face_neck` (sọ trọc + mặt Seinen + cổ sạch `100%` tóc/bịt mắt, chi tiết sẹo/nếp nhăn/râu lún phún tách lớp trong `MAT_Skin_WeatheredTan`), `part_02_eye_right` (nhãn cầu + giác mạc thép bạc), `part_03_eyebrows_lr` (`+0.6 mm`).
         - **`2/` Tóc Đa Lớp chuẩn `4A` (`02_Hair_MultiLayer_4A`):** `part_07_hair_l1_base_cap` (mũ tóc nền vuốt về gáy + khe hở tai, không có mặt/mái/đuôi giả), `part_08_hair_l2_outer_locks` (`+2.0–4.0 mm`), `part_09_hair_l3_front_bangs` (`3` lọn mái tách rời cách trán & dây đeo `6–10 mm`), `part_10_hair_l4_nape_tail` (đuôi gọn `~7 cm` giữa gáy chuẩn `4A`), `part_11_hair_l5_tie_cord` (dây da thô quấn gốc đuôi).
         - **`3/` Bịt mắt chuẩn xác (`03_Eyepatch_Precision`):** `part_04_eyepatch_cup` (`3B`), `part_05_eyepatch_buckle` (khóa sắt + chốt), `part_06_eyepatch_strap` (dây da shrinkwrap `+0.8 mm` ôm sọ **dưới** lớp `Hair_L1` theo `4A`).
         - **Schema Lắp ráp & Chất liệu (`Layout Schema + Material Detail Schema`):** Chuẩn hóa trục (`-Y` Front, `+Z` Up, `scale 1,1,1`, nhập `.glb` Tripo xoay `-90°` trục `+Z`), thứ tự xếp chồng `surface_offset_mm`, và `7` Material độc lập + `MAT_Seinen_InkOutline` (`Backfacing`, bypass `Shadow Ray`) trước khi bước sang tối ưu LOD/Atlas ở giai đoạn cuối.
    7. **Quyết Định `HOLD` Skill 3D (`blender-3d-modeler` -> `ON HOLD`) & Chốt Giữ Skill Concept 2D (`srpg-concept-previs` -> `Ready`):**
       - **Ngày chốt:** `2026-12-03` (theo chỉ đạo trực tiếp của Studio Director).
       - **Đánh giá thực chiến:** Qua các vòng thử nghiệm (`MPFB2`, `Hunyuan3D-2mv`, `Tripo v3.1 HD` Direct & LEGO `11` mảnh), chỉ nhánh **`srpg-concept-previs` (Stage-1 2D Concept Generation / Turnaround / Callouts)** đạt chất lượng dùng ổn định; còn nhánh dựng & lắp ghép 3D tự động (`blender-3d-modeler`) tạm **`ON HOLD`** do khâu ghép tự động tóc, hốc mắt và khớp sọ nhiều mảnh vẫn còn độ thô, chưa đạt chuẩn mỹ thuật mục tiêu mà lại tốn nhiều thời gian/credit.
       - **Dọn dẹp sạch:** Đã xoá toàn bộ file `.blend`, `.glb`, thư mục test `exports/`, `manifests/`, `library/` và `28` ảnh render test 3D dư thừa; chỉ giữ nguyên bộ **Stage-1 Concept 2D** + khung script/tài liệu `SKILL.md` (`blender-3d-modeler` ở trạng thái `ON HOLD` cho tới khi Director mở lại).

---

## Phần B — Hệ Thống Định Nghĩa Nhân Vật (`Character Visual Definition Taxonomy`)

> Dùng làm **schema gắn thẻ (`Tag Schema`)** cho toàn bộ dàn nhân vật (`#01–#36` + `32 Boss` + `NPC`). Khi thêm concept mới chỉ cần chọn bộ thẻ bên dưới để skill tự suy ra tỷ lệ cơ thể, nét mặt, trang phục, số góc xoay và bảng Material phù hợp.

### 1. Bảng Phân Loại 5 Trục Chuẩn

| Trục Định Nghĩa | Mã Phân Loại (`Tag ID`) | Mô Tả Hình Thể / Nét Mặt / Yêu Cầu Kỹ Thuật |
|---|---|---|
| **1. Giới Tính, Chiều Cao & Tỷ Lệ (`Body Frame`)** | `male_tall_titan` | **Nam cao lớn (`1m85–1m95+`):** Tỷ lệ **`1:8.2–8.5` đầu**, vai mở rộng `2.8–3.0×` đầu, lồng ngực dày lực, chân dài `>= 52%` chiều cao (`#13 Richard`, Vanguard). |
| | `male_athletic_mid` | **Nam cân đối linh hoạt (`1m75–1m82`):** Tỷ lệ **`1:7.5–7.8` đầu**, vai vừa chắc `2.4–2.6×` đầu, thân gọn cơ động (Kiếm sỹ/Kỵ sỹ trẻ). |
| | `female_tall_valkyrie` | **Nữ chiến binh cao ráo (`1m68–1m76`):** Tỷ lệ **`1:7.5–7.8` đầu**, khung vai đứng dứt khoát, giáp vai/áo choàng cân đối (`0%` hở hang phi thực tế). |
| | `female_slender_caster` | **Nữ mảnh mai / Pháp sư (`1m58–1m66`):** Tỷ lệ **`1:7.0–7.3` đầu**, dáng thanh thoát, tà áo choàng dài có độ rủ tầng. |
| | `boss_colossal_seraph` | **Boss / Thực thể khổng lồ (`2m50–4m00+`):** Tỷ lệ **`1:8.5–9.5+`**, sải cánh/giáp rộng bất cân xứng, ô `2×2` hoặc cao vọt trên bục. |
| **2. Độ Tuổi & Dấu Thời Gian (`Age & Weathering`)** | `youth_clean` | **Thiếu niên / Trẻ (`16–24t`):** Da căng mịn hơn nhưng vẫn giữ nét Seinen góc cạnh, mắt sáng quyết đoán, không V-chin moe. |
| | `prime_seasoned` | **Trưởng thành dạn dày (`25–39t`):** Gò má rõ khối, ánh nhìn sắc lạnh kinh nghiệm chiến trường, vài vết xước giáp/sẹo nhẹ. |
| | `middle_aged_weathered` | **Trung niên sương gió (`40–55t`):** Da ngâm nắng gió, **quai hàm vuông góc cạnh (cấm V-chin)**, nếp hằn trán/khóe mắt, râu lún phún hoặc hoa râm, tóc muối tiêu, sẹo sâu. |
| | `elder_grizzled` | **Lão tướng kỳ cựu (`56–70t+`):** Tóc bạc rậm/dài phong trần, nhiều nếp nhăn khắc khổ, thần thái trầm tĩnh áp bức. |
| | `timeless_immortal` | **Bất tử / Ngưng đọng / Phi nhân:** Khuôn mặt sắc lạnh không dấu lão hóa hoặc tái nhợt siêu nhiên (`Richard 49t ngưng đọng`, `Abaddon`). |
| **3. Khí Chất & Thần Thái (`Vibe / Archetype`)** | `weathered_wanderer` | **Sương gió / Phong trần / Lữ khách:** Áo khoác/choàng rách gấu vì gió bụi, da sạm, vật dụng sờn cũ (`bao kiếm gỗ mun`, khóa đồng xỉn). |
| | `overwhelming_sovereign` | **Bá khí / Uy nghi / Trùm cuối:** Giáp vai lớn nhiều tầng, tư thế ngẩng cao hoặc lơ lửng áp đảo, bố cục đối xứng quyền lực (`Abaddon`). |
| | `chivalric_noble` | **Kỵ sỹ chính thống / Quý tộc:** Giáp tấm sạch form hơn, gia huy rõ ràng, áo choàng cắt cúp gọn kiểu Tây Âu cổ điển. |
| | `gritty_mercenary` | **Lính đánh thuê / Sát thủ bụi bặm:** Nhiều dây đai da chéo, túi đồ nghề thực dụng, giáp bất đối xứng nhẹ ưu tiên cử động. |
| | `occult_cleric_scholar` | **Thánh chức / Học giả Hắc ám:** Áo chùng nhiều lớp, trâm cổ ngữ, kính/mũ trùm/ấn ký ma thuật kín đáo. |
| **4. Mức Bất Đối Xứng (`Asymmetry Tier`)** | `tier_1_symmetric` | Đối xứng 2 bên -> **`3–4` góc** (`0°, 45°, 90°, 180°`). |
| | `tier_2_asymmetric` | Lệch 1 bên (bịt mắt/giáp vai/huy hiệu/choàng lệch) -> **`6` Full-Body + `3` Đầu + `2` Bảng Callout cận cảnh**. |
| | `tier_3_multi_layer` | Đa cánh/phục sức cực phức tạp -> **`10–12` góc (có góc `38°`) + `2–3` Bảng Callout**. |
| **5. Chuẩn Tách Modular (`Modular Setup`)** | `body_base_swappable` | Gán vào khung `Base Body` chung + bộ **Material Atlas** thay màu/chất liệu giáp theo phe/class. |
| | `weapon_hand_r_socket` | Vũ khí tách rời gắn `Hand_R_Socket (Grip Pivot 0,0,0)` — đổi tự do theo trang bị. |
| | `prop_layer_c_detached` | Phụ kiện độc quyền (huy hiệu `1/2`, bịt mắt, trâm, giáp vai, bao kiếm) tách socket riêng. |

---

### 2. Hồ Sơ Data Mẫu Đã Chốt Từ Phiên Test

#### Pilot #01 — `#13 Richard Reinhart` (`char_13_richard_reinhart`)
- **Định nghĩa tóm tắt:** **Nam cao (`1m85–1m90`) · Trung niên (`49t` ngưng đọng) · Sương gió, phong trần, độc nhãn đại kiếm sư**
- **Bộ thẻ (`Tags`):** `male_tall_titan` (`1:8.2–8.5`, vai `2.8×` đầu, chân `>= 52%`) | `middle_aged_weathered` + `timeless_immortal` | `weathered_wanderer` + `chivalric_noble` | `tier_2_asymmetric` (`6` Body + `3` Đầu + `2` Callout cận cảnh)
- **Điểm neo bắt buộc giữ nguyên (`Part Anchors`):**
  - Da ngâm sạm, mặt vuông cằm ngang có râu muối tiêu lún phún, tóc bạc–xám cột gọn sau gáy + lọn rủ tự nhiên.
  - **Mắt trái (bên phải hình):** Bịt mắt da đen lỳ buộc dây chéo khóa sắt — **sạch 100% khói**.
  - **Mắt phải (bên trái hình):** Sắc lạnh thép bạc — **sạch 100% tia băng/glow**.
  - **Ve áo ngực trái (dưới dây đai chéo):** Ghim **huy hiệu khiên nhọn khắc thanh kiếm dọc `House Reinhart`** cỡ nhỏ tinh tế (`~1/2` cỡ lớn, form như bản `v4`).
  - **Giáp & Áo:** Áo choàng xám rách gió cài trâm sao 8 cánh + giáp vai trái thép xỉn khắc sao 8 cánh + áo choàng kiếm sĩ than chì rách gấu + ủng giáp gối sắt + bao kiếm gỗ mun bên hông trái.
  - **Vũ khí mẫu (tách `Hand_R_Socket` khi lên 3D/2.5D):** Trường kiếm một tay thép đen `Severance of Ash` **mẻ 3 vết** rõ trên lưỡi, cầm xuôi thoáng tách khỏi chân.

#### Pilot #02 (Tham Chiếu Chuẩn Khí Chất) — `Fallen Seraphim Abaddon` (`B32B`)
- **Định nghĩa tóm tắt:** **Boss khổng lồ đa tầng · Phi nhân bất tử · Bá khí đế vương sa ngã**
- **Bộ thẻ (`Tags`):** `boss_colossal_seraph` | `timeless_immortal` | `overwhelming_sovereign` | `tier_3_multi_layer` (`10–12` góc + `2–3` Callout cánh/trượng/giáp)

---

### 3. Template Điền Concept Mới (`[CONCEPT_PROFILE_TEMPLATE]`)

*(Copy mẫu này để khai báo thêm 1 loạt nhân vật/concept mới làm data đầu vào cho skill)*:

```yaml
- id: char_xx_ten_nhan_vat
  mo_ta_nhanh: "<Giới tính & Chiều cao> · <Độ tuổi> · <Khí chất: VD nam cao, trung niên, sương gió>"
  body_frame: male_tall_titan | male_athletic_mid | female_tall_valkyrie | female_slender_caster | boss_colossal_seraph
  age_weathering: youth_clean | prime_seasoned | middle_aged_weathered | elder_grizzled | timeless_immortal
  vibe: [weathered_wanderer, overwhelming_sovereign, chivalric_noble, gritty_mercenary, occult_cleric_scholar]
  asymmetry_tier: tier_1_symmetric | tier_2_asymmetric | tier_3_multi_layer
  base_body_and_material: "<Khung Base Body + tông Material 60-30-10 dùng chung>"
  layer_c_part_anchors: ["<Huy hiệu / Bịt mắt / Giáp vai / Sẹo bắt buộc không tự ý đổi>"]
  default_socket_weapon: "<Vũ khí mẫu gắn Hand_R_Socket>"
```
