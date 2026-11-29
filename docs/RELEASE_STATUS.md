# RentFlow V11 Lite

Nhánh bàn giao `feat/phung-rentflow-production-v11` chứa baseline VietQR `d85daa5`, Docker Lite `72de5a4` và ba commit kiểm thử từ `feature/p0-stability`. Tài liệu dưới đây ghi kết quả trên clone Windows độc lập chạy một project Docker Compose demo.

| Nghiệm thu | Trạng thái | Bằng chứng |
| --- | --- | --- |
| Clone một nhánh và chạy PowerShell | PASS | Clone cục bộ độc lập, không có file môi trường. Launcher tạo cấu hình ngẫu nhiên, chạy 11 migration và seed mới. MySQL, API, Web và Caddy đều healthy. |
| Sáu vai trò | PASS | Cả sáu tài khoản của cơ sở dữ liệu mới đăng nhập được qua LAN HTTPS. Cookie có Secure và HttpOnly. Bộ 57 kiểm tra cũ được giữ làm bằng chứng baseline. |
| Order | PASS | Tạo và duyệt yêu cầu thuê, chặn trùng, chặn người thuê ngoài phạm vi, xác nhận phòng giữ chỗ và đối chiếu bản ghi MySQL/Audit. |
| Hợp đồng, điện nước, hóa đơn | PASS | Regression chặn hợp đồng trùng, chỉ số không hợp lệ, hóa đơn trùng và ghi nhận đơn giá theo thời điểm phát hành. Kiểm thử hủy và phát hành lại. |
| Payment và hoàn cọc | PASS | Thanh toán chờ xác nhận, xác nhận đồng thời, cập nhật công nợ, hoàn cọc 1.200.000 đ và chặn quyết toán lặp. 18/18 kiểm tra API và MySQL trong bộ regression tổng hợp. |
| VietQR | PASS | So khớp payload có mã ngân hàng, số tài khoản, số tiền, nội dung và CRC. Chrome hiển thị QR trên hóa đơn R101 với tài khoản giả. Số dư và trạng thái giữ nguyên khi mở QR. Không giao dịch tiền thật. |
| LAN HTTPS 3444 | PASS trên máy chủ | Đã truy cập IPv4 LAN qua TLS với CA đúng, nhận 200 từ API và Web. |
| Điện thoại vật lý | NOT TESTED | Cần thiết bị trên cùng Wi-Fi, cổng 3444 thông qua firewall và CA nội bộ được tin cậy. |
| Restart | PASS | Giữ nguyên số lượng tài khoản, đơn thuê, hợp đồng, hóa đơn, thanh toán, quyết toán và audit. Tổng thu xác nhận, tổng hoàn cọc và hash tệp cấu hình vẫn khớp. Không seed lại. |
| Đặt cọc gắn trực tiếp vào đơn thuê trước hợp đồng | CHƯA TRIỂN KHAI | Luồng đang kiểm thử ghi cọc trên hợp đồng đã kích hoạt. |
| Khi khoản khấu trừ vượt cọc đã nhận | CHƯA TRIỂN KHAI | Hệ thống từ chối quyết toán vượt cọc. Còn thiếu chứng từ ghi nhận khoản phải thu thêm. |
| Public Verify, SMTP thật, restore và triển khai public | NOT TESTED | Chưa đủ hồ sơ nghiệm thu phát hành production. |

## Tài nguyên và thời gian

- Windows nhận diện 11,78 GiB RAM và 4 luồng CPU. Ổ C còn khoảng 5,6 GiB khi thử nghiệm. Docker Engine 28.5.1 chạy qua WSL2.
- Lượt khởi tạo thành công mất 135,3 giây với image API và Web đã có, gồm build tools, MySQL mới, migrate và seed. Bước từ khởi động các dịch vụ cuối tới healthy mất 22,1 giây. Lượt chạy lại sau khi dừng toàn stack mất 41,5 giây và dùng lại image.
- Mẫu sau regression ghi nhận MySQL 422,6 MiB, API 104,1 MiB, Web 43,4 MiB và Caddy 21,99 MiB. CPU lần lượt là 10,02%, 0,00%, 17,05% và 5,39% ở cùng lượt đo. Các số này là mẫu tức thời.
- Giới hạn thực tế xác minh từ Docker là 512/384/384/64 MiB. Cả bốn container báo `OOMKilled=false` và không tự restart trong lượt kiểm thử. Cổng MySQL chỉ có trong mạng Docker.

Lệnh chạy và quy trình xác minh nằm trong [hướng dẫn Lite](LITE_RUNTIME.md). Quyền truy cập demo dùng [tài khoản demo](DEMO_ACCOUNTS.md).
