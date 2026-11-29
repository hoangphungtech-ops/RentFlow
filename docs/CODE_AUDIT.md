# Audit mã nguồn RentFlow V11

Baseline được kiểm tra tại d85daa57. Trạng thái trong bảng là quyết định đối với baseline, chưa phản ánh thay đổi đã triển khai.

| File hoặc module | Trạng thái | Lý do và ảnh hưởng |
| --- | --- | --- |
| backend/src/auth.ts, browser-session.ts, accounts.ts | KEEP | Các điểm vào xác thực hiện có. Giữ tương thích giữa web và mobile khi kiểm tra session, cookie và thu hồi. |
| backend/src/rules.ts | KEEP | Chứa bộ lọc property/lease dùng lại được và transaction Serializable có retry P2034. |
| backend/src/rental.ts | REFACTOR | Controller tập trung phòng, hợp đồng, công tơ, hóa đơn, thanh toán và cọc. Giữ route hiện tại và tách theo nghiệp vụ sau khi có baseline hồi quy. |
| backend/src/finance.ts | KEEP | Dùng Decimal và tính số đã thu từ các khoản CONFIRMED. Cần đo hành vi khi xác nhận đồng thời. |
| backend/src/v10.ts, operator.ts | REFACTOR | Chứa các luồng công bố phòng, đặt thuê, quản lý, bảo trì và minh chứng. Cần khóa phạm vi từng luồng bằng kiểm thử vai trò trước khi tách. |
| backend/src/room-images.ts, account-mail.ts, rate-limit.ts, main.ts | KEEP | Các điểm dùng chung cho upload, email, giới hạn yêu cầu và cấu hình API. Cần xác minh startup và cấu hình production thực tế. |
| backend/prisma/schema.prisma và migrations | KEEP | Giữ lịch sử migration. Schema có Lease, Payment, Settlement và Audit. Chưa có model dành cho public verification hay chi phí vận hành. |
| web/app và web/next.config.mjs | KEEP | Sáu cổng dùng chung cùng một Next.js build standalone. Giữ các đường dẫn đang được kiểm tra bởi browser suite. |
| web/app/vietqr.tsx | KEEP | Kế thừa QR và tài khoản ngân hàng theo khu trọ. Tách xác nhận tiền nhận được khỏi hành động mở QR. |
| web/public/demo và docs/final-demo | ARCHIVE | Tài liệu và ảnh lịch sử. Caddy đã cấu hình chặn /demo trên domain production. Chưa di chuyển hoặc xóa file. |
| mobile | KEEP | Cấu hình Expo và các bài test Android hiện có. |
| deploy và Dockerfile | KEEP | Có Caddy, HTTPS, MySQL nội bộ, container production đa giai đoạn và Next.js standalone. Cần kiểm chứng restore độc lập. |
| RUN-RENTFLOW.ps1, compose.demo-v10.yml | REFACTOR | RUN gọi up --build và compose gắn migrate, seed, xoay mật khẩu vào prepare. Tách các thao tác chuẩn bị khỏi lần chạy thường ngày. |
| TEST-RENTFLOW.ps1 và scripts/test-db-persistence.ps1 | REFACTOR | Launcher hiện giới hạn ở kiểm tra tài khoản tại URL cố định. Persistence script tham chiếu project V9 và cần cấu hình mục tiêu test riêng trước khi dùng. |
| origin/feat/hieu-backend | ARCHIVE | Lịch sử độc lập, schema và ORM generation khác. Giữ để đối chiếu từng nghiệp vụ. |

Chưa có đủ bằng chứng import, runtime và hồi quy để đề xuất REMOVE hoặc MERGE. Kiểm tra dependency trùng, query EXPLAIN, chỉ số hiệu năng và nghiệm thu P0 vẫn cần kết quả thực thi.
