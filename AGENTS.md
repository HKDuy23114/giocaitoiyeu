# AGENTS.md — Quy chuẩn Agent & Phối hợp Thiết kế (`giocaitoiyeu`)

Tài liệu này định nghĩa nguyên tắc vận hành cho mọi AI Coding Agent làm việc trên dự án **HSR Draft Tool — Gió Cái Tôi Yêu**, đặc biệt là quy trình kết hợp hai bộ skill thiết kế đã cài đặt: **`impeccable`** và **`ui-ux-pro-max`**.

---

## 1. Hồ sơ Dự án & Các Ràng buộc Bất biến

Trước khi thực hiện bất kỳ thay đổi sản phẩm hoặc giao diện nào, luôn tôn trọng hồ sơ gốc tại `PRODUCT.md`:

- **Nền tảng & Công nghệ:** Web SPA (`React 19`, `Vite 7`, `React Router 7`, `Firebase Realtime Database`, triển khai trên `Vercel`). Không tự ý cài thêm UI framework nặng làm thay đổi kiến trúc CSS hiện hữu trừ khi có yêu cầu rõ ràng từ người dùng.
- **Ngôn ngữ hiển thị:** Giao diện dùng **Tiếng Việt tự nhiên, thân thiện với cộng đồng**, nhưng **giữ nguyên các thuật ngữ và ký hiệu chuyên môn chuẩn của Honkai: Star Rail**: `E0`–`E6`, `S1`–`S5`, `Cycle`, `Ban`, `Pick`, `Light Cone` (khi cần viết gọn), cùng tên riêng Nhân vật, Boss và Nón Ánh Sáng.
- **Bối cảnh vận hành kép:**
  1. **Trận đấu trực tiếp & Livestream (`/draft`):** Phục vụ `host`, `team1`, `team2` và được Caster chiếu trực tiếp lên sóng livestream. Mọi thông tin cốt lõi (lượt chọn hiện tại, đồng hồ đếm ngược + phạt giờ, danh sách cấm, bậc `E`/`S`, tổng điểm cost 2 đội) phải đọc được ngay lập tức ở kích thước thu nhỏ trên luồng stream, không phụ thuộc vào thao tác hover mới thấy dữ liệu.
  2. **Công cụ mở cho cộng đồng (`/`, `/demo`, `/calculator`, `/data`):** Thao tác nhanh, tra cứu rõ ràng trên cả máy tính và điện thoại.
- **Bảo toàn dữ liệu & đặc sản giải đấu:**
  - Tuyệt đối không làm gãy cấu trúc đồng bộ bảng điểm cân bằng từ Google Sheets (`opensheet.elk.sh/.../characters` và `.../lightcones`) hay cấu trúc phòng Firebase (`rooms/<roomID>`, `config/draftPassword`).
  - Bảo toàn đầy đủ khả năng hiển thị các nhân vật gốc lẫn nhân vật custom/collab đặc trưng của giải trong `public/images/` (như `GilxSaber`, `RinxArcher`, `MortenaxBlade`, `RinTohsaka`, `Saber`, `Archer`, `SilverWolf999`, `WeltDps`, `WeltSus`, `BackgroundGioCai.jpg`...).

---

## 2. Phân vai Rõ ràng giữa `impeccable` và `ui-ux-pro-max`

Hai skill bổ trợ cho nhau theo mô hình **Giám đốc Thiết kế & Kiểm định (`impeccable`) + Thư viện Nghiên cứu & Triển khai (`ui-ux-pro-max`)**:

| Khía cạnh | `impeccable` (`.agent/skills/impeccable/SKILL.md`) | `ui-ux-pro-max` (`.agents/skills/ui-ux-pro-max/SKILL.md`) |
| :--- | :--- | :--- |
| **Vai trò chính** | **Chủ trì quy trình thiết kế, định hướng thẩm mỹ, điều khiển tinh chỉnh và gác cổng chất lượng (Anti-Slop).** | **Kho tra cứu dữ liệu mẫu (styles, bảng màu, font, UX patterns) và tối ưu triển khai theo stack React.** |
| **Nguồn sự thật (Authority)** | Quản lý `PRODUCT.md`, `DESIGN.md`, `.impeccable/config.json`, `.impeccable/surfaces/*.md`. | Chỉ dùng để **tra cứu tham khảo**; **KHÔNG** tạo nguồn sự thật cạnh tranh. |
| **Thế mạnh cốt lõi** | Phân loại chế độ màn hình (`Operate`, `Read`, `Persuade`), 24 lệnh chuyên biệt (`critique`, `audit`, `polish`, `bolder`, `quieter`, `clarify`, `live`...), `craft-floor.md` và bộ dò 62 lỗi thiết kế tự động qua hook. | 79 phong cách UI, 192 bảng màu, 74 cặp font, 119 quy tắc UX vi mô, preset chuyển động GSAP và checklist hiệu năng `react`. |

### Nguyên tắc Chống Xung đột (Bắt buộc tuân thủ)

1. **Một nguồn sự thật duy nhất (Single Source of Truth):**
   - Chỉ sử dụng `PRODUCT.md`, `DESIGN.md` và `.impeccable/surfaces/*.md` (của `impeccable`) làm tài liệu định nghĩa sản phẩm và hệ thống thiết kế cho dự án.
   - **KHÔNG chạy cờ `--persist` của `ui-ux-pro-max`** (không tạo thư mục `design-system/<slug>/MASTER.md`) để tránh phân mảnh quy chuẩn thiết kế thành hai nơi mâu thuẫn nhau. Nếu tìm được bảng màu, cặp font hoặc token tốt từ `ui-ux-pro-max`, hãy đưa chúng vào quy trình của `impeccable` và ghi nhận tại `DESIGN.md`.
2. **Thứ tự ưu tiên khi có mâu thuẫn:**
   - `PRODUCT.md` / `DESIGN.md` > `impeccable` (`reference/craft-floor.md` & detector rules) > Gợi ý mẫu từ CSV của `ui-ux-pro-max`.
   - Nếu một gợi ý từ `ui-ux-pro-max` vi phạm luật chống "AI slop" của `impeccable` (ví dụ: lạm dụng font `Inter` mặc định, dải gradient tím-xanh SaaS đại trà, bọc thẻ lồng thẻ rườm rà, độ tương phản chữ xám trên nền màu thấp), **bắt buộc loại bỏ và tuân theo `impeccable`**.
3. **Kiểm tra tiếng Việt cho Typography:**
   - Khi lấy gợi ý cặp font từ `ui-ux-pro-max` (`typography.csv` / `google-fonts.csv`), luôn kiểm tra font đó hỗ trợ đầy đủ dấu tiếng Việt (`subset vietnamese`) trước khi áp dụng cho giao diện của dự án.
4. **Cơ chế chạy `ui-ux-pro-max` trên Windows:**
   - Chạy bằng `python .agents/skills/ui-ux-pro-max/scripts/search.py ...` nếu máy có sẵn Python 3.
   - **Nếu máy chưa cài Python 3:** Không tự ý cài Python bằng trình quản lý gói hệ thống; hãy đọc trực tiếp phần Quick Reference trong `.agents/skills/ui-ux-pro-max/SKILL.md` và tra cứu có chọn lọc các file CSV liên quan trong `.agents/skills/ui-ux-pro-max/data/` (`styles.csv`, `colors.csv`, `typography.csv`, `ux-guidelines.csv`, `react-performance.csv`, `stacks/react.csv`).

---

## 3. Quy trình Phối hợp 4 Bước khi Làm Giao diện (Chuẩn thực thi)

Khi nhận yêu cầu thiết kế mới, làm lại giao diện (redesign) hoặc nâng cấp lớn một màn hình:

### Bước 1 — Mở ngữ cảnh & Định vị bề mặt (`impeccable` chủ trì)
1. Chạy `.agent\skills\impeccable\scripts\impeccable.cmd context` một lần mỗi phiên làm việc (giữ thư mục làm việc tại gốc dự án).
2. Xác định đúng **Mode** của trang đang làm theo chuẩn `impeccable`:
   - `/draft`, `/demo`, `/calculator` → **`Operate`** (ưu tiên tốc độ quét thông tin, độ rõ trên livestream, chống bấm nhầm khi đang đếm ngược).
   - `/data` → **`Read` / `Operate`** (ưu tiên cấu trúc bảng tra cứu mật độ cao, lọc/sắp xếp mượt, cố định tiêu đề cột rõ ràng).
   - `/` (`HomePage`) → **`Operate` kết hợp `Persuade`** (cổng vào mang đậm bản sắc giải đấu Gió Cái Tôi Yêu nhưng thao tác mở phòng / chuyển trang phải gọn lẹ).
3. Đọc playbook tương ứng trong `.agent/skills/impeccable/reference/` (ví dụ `new-work.md`, `shape.md`, `polish.md`, `critique.md`...).

### Bước 2 — Khai phá chất liệu & Giải pháp kỹ thuật (`ui-ux-pro-max` hỗ trợ)
- Dùng `ui-ux-pro-max` để tìm phương án cụ thể phục vụ cho định hướng ở Bước 1:
  - **Tìm bảng màu / phong cách / font:** Tham khảo domain `color`, `style`, `typography` (ưu tiên dark UI có độ tương phản cao, tách biệt rõ trạng thái 2 đội `Team 1` vs `Team 2`, bậc hiếm 4★/5★ và cảnh báo lố cost/phạt giờ).
  - **Giải quyết bài toán UX cục bộ:** Tham khảo domain `ux` cho modal chọn Light Cone/Boss, trạng thái khóa nút, thông báo lỗi mật khẩu hoặc responsive bảng dữ liệu.
  - **Tối ưu code React:** Tham khảo domain `react` và stack `react` (`react-performance.csv`, `stacks/react.csv`) để tránh re-render toàn bộ lưới nhân vật khi đồng hồ đếm ngược chạy từng giây hoặc khi gõ ô tìm kiếm.
- *(Tùy chọn)* Có thể dùng thêm các skill phụ trợ trong `.agents/skills/` khi đúng ngữ cảnh chuyên biệt: `banner-design` (khi làm ảnh bìa/banner giải đấu), `brand` / `design-system` (chỉ để tham khảo cấu trúc CSS variables, vẫn lưu kết quả vào `DESIGN.md` của `impeccable`).

### Bước 3 — Đối chiếu sàn chất lượng & Viết code (`impeccable` kiểm soát)
1. **Bắt buộc** đọc `.agent/skills/impeccable/reference/craft-floor.md` ngay trước khi sửa bất kỳ file JSX/CSS nào (trừ các tác vụ chỉ lập kế hoạch).
2. Triển khai code theo hướng `code-first` (đã cấu hình trong `.impeccable/config.json`), giữ sạch cấu trúc state và luồng dữ liệu Firebase / Google Sheets.

### Bước 4 — Quét lỗi tự động & Tinh chỉnh cuối (`impeccable` nghiệm thu)
1. Hook tại `.agents/hooks.json` sẽ tự động chạy `impeccable hook` sau khi sửa file giao diện. Nếu có cảnh báo từ detector, phải xử lý triệt để trước khi kết thúc lượt làm việc.
2. Khi cần kiểm tra tổng thể thư mục hoặc trang đang chạy dev server (`npm run dev`), dùng:
   - `.agent\skills\impeccable\scripts\impeccable.cmd detect src/`
   - `.agent\skills\impeccable\scripts\impeccable.cmd detect http://localhost:5173` (kiểm tra độ tương phản thực tế và kích thước chữ trên trình duyệt).

---

## 4. Bảng Phản xạ Nhanh theo Yêu cầu của Người dùng

| Yêu cầu của người dùng | Skill kích hoạt & Cách xử lý |
| :--- | :--- |
| **"Thiết kế lại / làm mới trang X"** | `impeccable` (`new-work.md`) dẫn dắt định hướng → tra cứu bảng màu/font/density từ `ui-ux-pro-max` → kiểm tra `craft-floor.md` → viết code & chạy detector. |
| **"Đánh giá giao diện / tìm điểm xấu trang X"** | `impeccable` (`critique` cho UX/bố cục hoặc `audit` cho a11y/responsive/perf) + chạy `impeccable detect`. |
| **"Làm trang X nổi bật hơn / gọn hơn / chỉn chu hơn"** | Dùng trực tiếp lệnh điều hướng của `impeccable`: `bolder`, `quieter`, `distill`, `layout`, `typeset`, `colorize`, hoặc `polish`. |
| **"Việt hóa / sửa câu chữ giao diện"** | `impeccable` (`clarify.md`) bám sát quy tắc Tiếng Việt + thuật ngữ HSR trong `PRODUCT.md`. |
| **"Tối ưu giật lag khi gõ tìm kiếm / đếm giờ, sửa lỗi modal/bảng"** | Tra cứu `ui-ux-pro-max` (domain `react` + `ux`) để áp dụng pattern chuẩn → kiểm tra lại bằng `impeccable` (`optimize.md` / `harden.md` + `craft-floor.md`). |
| **"Ghi lại hệ thống thiết kế hiện tại"** | `impeccable` (`document.md`) xuất ra `DESIGN.md` tại gốc dự án. |
| **"Chỉnh trực tiếp từng phần tử trên trình duyệt"** | `impeccable` (`live.md`) kết hợp Vite dev server và `.impeccable/live/config.json`. |
