# RentFlow V12

Nhánh tích hợp `feat/phung-rentflow-v12` kế thừa V11 tại `5ba1e34`. Các thay đổi sử dụng cùng Prisma schema, database MySQL, phiên đăng nhập và giới hạn Docker Lite của V11.

| Cổng | Phần đã triển khai |
| --- | --- |
| RENTER | Điều hướng ngang và mobile, lọc danh sách, chi tiết có URL riêng, ảnh phòng, ước tính theo đơn giá hiện hành, yêu thích và so sánh tối đa ba phòng. Yêu thích lưu theo tài khoản trên trình duyệt hiện tại. |
| OWNER | Tổng hợp tiền thực nhận, công nợ, tiền cọc và thống kê vận hành theo khu trọ, có sơ đồ và bảng phòng. Doanh thu thực nhận loại khoản chờ xác nhận và bù cọc. |
| MANAGER | Danh sách phòng theo khu trọ, lịch xem hôm nay, dự báo mốc hết hạn trong 30 ngày, bàn giao và sự cố. Phạm vi cơ sở được kiểm tra ở backend. MANAGER chỉ giữ nguyên giá khi cập nhật phòng hiện hữu. |
| STAFF | Dashboard phòng được phân công, chỉ số chưa ghi, bảo trì đã giao và bàn giao. Dùng biểu mẫu cập nhật, ảnh công tơ và quyền của V11. |
| ACCOUNTANT | Tổng phải thu, thực nhận, công nợ, quá hạn, chờ xác nhận và cọc đang giữ theo khu trọ được cấp. Dùng nghiệp vụ xác nhận và đảo giao dịch hiện có. |
| ADMIN | Tổng số dữ liệu từ database, tìm và phân trang tài khoản, xác nhận khóa hoặc đổi quyền, lý do từ chối tin ghi audit, kiểm tra health API và MySQL. |

## Phạm vi chưa hoàn tất

- Order và cọc vẫn là hai phần của luồng V11. Chưa có khoản đặt cọc riêng trước hợp đồng, hết hạn giữ chỗ, chuyển cọc tự động sang hợp đồng hay khoản phải thu thêm khi quyết toán vượt cọc.
- Chưa có sổ chi phí và lợi nhuận, đối soát sao kê CSV, lịch vận hành đa chế độ, nhập chỉ số và phát hành hóa đơn hàng loạt, báo cáo vi phạm, đồng bộ yêu thích giữa thiết bị hoặc bộ lọc đầy đủ theo loại phòng.
- Chưa nghiệm thu V12 trên điện thoại thật và chưa có số đo so sánh toàn stack cùng tải. Bản phát hành V11 giữ nguyên.

## Kết quả chạy thực tế

| Nhóm kiểm thử | Kết quả |
| --- | --- |
| Build API và Web | PASS, Docker build tuần tự và Next.js typecheck. |
| Smoke Chrome | 6/6 cổng PASS ở 360, 390, 768, 1366 và 1920 px. Gồm phân phạm vi OWNER/MANAGER, chặn sửa giá của MANAGER, tìm và lưu phòng, so sánh, chi tiết, tài chính ACCOUNTANT, danh sách công việc STAFF, bộ lọc và health ADMIN. |
| Tài khoản | 57/57 kiểm tra trên 18 tài khoản, sáu vai trò. |
| Regression API/MySQL | 18/18 PASS khi chạy riêng. Lượt gộp ngay sau bộ tài khoản nhận 429 từ rate limit đăng nhập. Giới hạn ứng dụng được giữ lại. |
| Unit | 6/6 PASS, gồm VietQR, tìm kiếm tiếng Việt và cấu hình Android. |
| RAM và CPU | 76,64 MiB và 0,10% cho API, 49,93 MiB và 0,00% cho Web, 424,4 MiB và 1,53% cho MySQL dùng chung. Docker báo OOM=false cho cả ba ở thời điểm lấy mẫu. |
| Clone sạch chạy toàn stack, restart và HTTPS V12 | NOT TESTED. Chạy thử API/Web trên loopback với schema bản sao và thư mục ảnh tạm. |

Ảnh chụp Chrome desktop và mobile của sáu cổng được xuất ra thư mục bằng chứng bên ngoài source. Các tỷ lệ PASS trên đây tính riêng từng bộ test đã chạy.

Lệnh khởi động V12 trên clone sạch dùng image tag riêng:

```powershell
.\RUN-RENTFLOW.ps1 -Mode Lite -Lan
```
