# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Host / Trọng tài giải đấu (`role=host`):** Người điều hành trận đấu trực tiếp của giải cộng đồng **Gió Cái Tôi Yêu** — khởi tạo phòng bằng mật khẩu, phân phối đường dẫn cho 2 đội, kiểm soát lượt Ban/Pick, chọn Boss thi đấu, quản lý đồng hồ đếm ngược, khóa bảng Draft và nhập kết quả Cycle / điểm phạt.
- **Tuyển thủ hai đội (`role=team1`, `role=team2`):** Hai đội đối đầu trực tiếp trong phòng Draft thời gian thực, thực hiện Ban/Pick nhân vật và gán Tinh Hồn (`E0`–`E6`) cùng Nón Ánh Sáng (`S1`–`S5`) trong giới hạn thời gian và ngân sách điểm cost của giải.
- **Caster & Khán giả livestream:** Theo dõi màn hình phòng Draft được chiếu trực tiếp trên sóng livestream của giải đấu, cần nắm bắt ngay lượt đang chọn, nhân vật bị cấm, tổng điểm cost và kết quả hai nửa trận đấu chỉ qua một ánh nhìn.
- **Thí sinh & Người chơi trong cộng đồng:** Truy cập tự do không cần mật khẩu để tra cứu bảng điểm cân bằng mới nhất (`/data`), tính toán thử tổng cost đội hình 4 nhân vật + Cycle (`/calculator`), hoặc tập dượt kịch bản cấm chọn giả lập (`/demo`).

## Product Purpose

Cung cấp hệ thống Ban/Pick thời gian thực và tính điểm cân bằng (cost/point system) chuyên biệt cho giải đấu PvP cộng đồng **Honkai: Star Rail — Gió Cái Tôi Yêu**. Sản phẩm thành công khi giúp trận đấu diễn ra mượt mà, minh bạch tuyệt đối về điểm cost và thời gian trên sóng livestream, đồng thời giúp người chơi chuẩn bị chiến thuật chính xác trước giờ thi đấu.

## Positioning

Công cụ Draft và tính cost được thiết kế riêng theo luật thi đấu, bảng cân bằng động (cập nhật trực tiếp từ Google Sheets của ban tổ chức) và hệ thống nhân vật mở rộng đặc trưng (bao gồm cả các phiên bản nhân vật custom/collab riêng) của giải đấu cộng đồng **Gió Cái Tôi Yêu**, thay vì một bộ khung giải đấu chung chung chỉ hỗ trợ dữ liệu gốc.

## Operating Context

- **Trong giờ thi đấu chính thức:** Host tạo phòng tại trang chủ (`/`), gửi 3 đường dẫn riêng biệt (`host`, `team1`, `team2`) cho trọng tài và 2 đội; màn hình phòng Draft (`/draft`) đồng thời được chiếu lên luồng phát sóng livestream của Caster. Áp lực thời gian cao với đồng hồ dự trữ (reserve timer) và tính điểm phạt quá giờ theo thời gian thực.
- **Ngoài giờ thi đấu (chuẩn bị & luyện tập):** Người chơi tự mở `/data`, `/calculator` và `/demo` trên trình duyệt máy tính hoặc điện thoại để kiểm tra bảng cost mới nhất và ráp thử đội hình trước khi đăng ký hoặc bước vào trận.

## Capabilities and Constraints

- **Kiến trúc kỹ thuật hiện có:** Ứng dụng SPA viết bằng React 19, Vite 7, React Router 7, đồng bộ trạng thái phòng thi đấu thời gian thực qua Firebase Realtime Database (`rooms/<roomID>`, mật khẩu quản trị tại `config/draftPassword`) và triển khai trên Vercel (`vercel.json`).
- **Luồng phòng Draft (`/draft`):** Kịch bản 20 lượt chọn đan xen giữa hai đội, hỗ trợ chế độ cấm chung (`global`) hoặc cấm theo đội (`team`), chọn Boss thi đấu, gán bậc `E0`–`E6` và Nón Ánh Sáng `S1`–`S5`, đồng hồ dự trữ kèm điểm phạt, khóa phòng và bảng tính tổng kết điểm hai nửa trận đấu (`First Half`, `Second Half`, số lần hạ gục / `Deaths`, điểm phạt / `Penalty`). Giới hạn nhập sai mật khẩu tạo phòng tối đa 5 lần/ngày trên trình duyệt.
- **Các công cụ mở không cần mật khẩu:** Phòng tập giả lập cục bộ (`/demo`), máy tính cost đội hình 4 vị trí kèm Cycle (`/calculator`), và bảng tra cứu – lọc – sắp xếp điểm nhân vật & Nón Ánh Sáng (`/data`).
- **Nguồn dữ liệu cân bằng bắt buộc bảo toàn:** Bảng điểm nhân vật (`E0`–`E6`) và Nón Ánh Sáng (`S1`–`S5`) được tải trực tiếp từ Google Sheets của ban tổ chức qua `opensheet.elk.sh` (kèm dữ liệu tĩnh tại `public/data/characters.json` và `public/data/lightcones.json`). Mọi thay đổi giao diện không được làm gãy cấu trúc trường dữ liệu từ Sheet này.
- **Bảo toàn hệ thống nhân vật custom/collab:** Phải giữ nguyên khả năng hiển thị và xử lý các nhân vật/biến thể đặc thù của giải đấu (ví dụ: `GilxSaber`, `RinxArcher`, `MortenaxBlade`, `RinTohsaka`, `Saber`, `Archer`, `SilverWolf999`, `SilverWolfDps`, `SilverWolfSp`, `WeltDps`, `WeltSus`, v.v.).

## Brand Commitments

- **Tên gọi & Bản sắc cộng đồng:** Gắn liền với cộng đồng giải đấu **Gió Cái Tôi Yêu** (`giocaitoiyeu`) trong cộng đồng Honkai: Star Rail Việt Nam.
- **Ngôn ngữ & Giọng điệu giao diện:** Sử dụng **Tiếng Việt tự nhiên, thân thiện và rõ ràng** cho toàn bộ nhãn điều hướng, hướng dẫn và thông báo hướng tới cộng đồng người chơi Việt Nam; đồng thời **giữ nguyên các thuật ngữ chuyên môn và ký hiệu chuẩn của Honkai: Star Rail** (`E0`–`E6`, `S1`–`S5`, `Cycle`, `Ban`, `Pick`, `Light Cone` khi cần viết tắt, cùng tên riêng nhân vật, Boss và Nón Ánh Sáng).

## Evidence on Hand

- Kho hình ảnh nhân vật (icon, ảnh toàn thân `*Full.png`), Nón Ánh Sáng (`*LC.png`), ảnh biến thể custom/collab và hình nền thương hiệu cộng đồng tại `public/images/` (bao gồm `public/images/BackgroundGioCai.jpg`).
- Nguồn dữ liệu cân bằng thực tế đang hoạt động qua API Google Sheets (`opensheet.elk.sh/1xxdHGKmcdNwWaVKMFCGRpKvFGnPqjVv8pQCvLofQGss/characters` và `.../lightcones`) cùng bản lưu tại `public/data/`.
- **Những gì chưa có (không được tự bịa đặt):** Không có số liệu thống kê người dùng thương mại, nhà tài trợ, giải thưởng tiền mặt, lời chứng thực (testimonials) hay lịch sử giải đấu ngoài những dữ liệu thực tế do ban tổ chức cung cấp.

## Product Principles

1. **Rõ ràng tức thì trên sóng Livestream và trong tích tắc thi đấu:** Trạng thái lượt chọn hiện tại, đồng hồ đếm ngược, danh sách cấm và tổng điểm cost của hai đội phải đọc được ngay lập tức mà không cần giải thích hay rê chuột kiểm tra.
2. **Chính xác tuyệt đối về luật và điểm Cost:** Mọi phép cộng điểm Nhân vật (`E0`–`E6`), Nón Ánh Sáng (`S1`–`S5`), Cycle và điểm phạt phải minh bạch, nhất quán giữa phòng thi đấu thật (`/draft`), phòng tập (`/demo`) và công cụ tính điểm (`/calculator`).
3. **Thân thiện với cộng đồng Việt, chuẩn xác thuật ngữ game:** Giao diện nói ngôn ngữ của cộng đồng người chơi HSR Việt Nam nhưng không dịch gượng ép các ký hiệu chuyên môn vốn đã quen thuộc trong thi đấu (`E0`–`E6`, `S1`–`S5`, `Cycle`, `Ban/Pick`).
4. **Tôn trọng đặc sản của giải đấu:** Hệ thống nhân vật custom/collab và cơ chế cập nhật điểm nóng từ Google Sheets là linh hồn vận hành của giải — mọi nâng cấp sản phẩm đều phải hỗ trợ mượt mà thay vì ép về khuôn mẫu dữ liệu tĩnh cứng nhắc.
