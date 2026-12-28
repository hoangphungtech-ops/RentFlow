# RentFlow

Nền tảng thuê và quản lý nhà trọ với sáu cổng dành cho người thuê, chủ trọ, quản lý, quản trị viên, nhân viên và kế toán. RentFlow hỗ trợ đăng tin, yêu cầu thuê, hợp đồng, điện nước, bảo trì, hóa đơn và VietQR đối soát thủ công.

## Khởi động trên Windows

Cài Docker Desktop (Linux containers, Compose v2) và Node.js 22 trở lên. Tại thư mục vừa clone, sao chép `.env.example` thành `.env`, đặt `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD` bằng các chuỗi riêng chỉ gồm chữ và số, và đặt `DEMO_PASSWORD` ít nhất 12 ký tự. Sau đó chạy:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\RUN-RENTFLOW.ps1
```

Web mở tại [127.0.0.1:32512](http://127.0.0.1:32512/login). Đăng nhập bằng một trong sáu bí danh demo `testnguoidung`, `testchutro`, `testquanly`, `testadmin`, `testnhanvien`, `testketoan` với mật khẩu đã đặt. Chọn **Mobile Demo** để dùng Web trong khung điện thoại tương tác. Dữ liệu thực tế của bản nghiệm thu được bàn giao qua bản sao lưu riêng.

## Mã nguồn và vận hành

| Đường dẫn | Nội dung |
|---|---|
| `backend/` | NestJS, Prisma, migrations MySQL, seed và kiểm thử API |
| `web/` | Next.js, sáu cổng Web, PWA và kiểm thử trình duyệt |
| `mobile/` | Expo cho iOS và Android |
| `scripts/auto-demo/` | Kịch bản QA đồng bộ yêu cầu thuê giữa Mobile Demo và Web Desktop |
| `deploy/` | Docker production, Caddy và quy trình sao lưu, phục hồi |

- [Demo tự động và kiểm thử QA](DEMO-START.md)
- [Hướng dẫn LAN](docs/MOBILE-LAN-DEMO.md)
- [Triển khai production](docs/production/DEPLOYMENT_GUIDE.md)
- [Sao lưu và phục hồi](docs/production/BACKUP_RESTORE.md)

## Đóng góp cá nhân & minh chứng

Thành viên phát triển chính, phối hợp nhóm tích hợp các chức năng quản lý phòng, phân quyền, yêu cầu thuê và quy trình duyệt; chuẩn bị bàn giao Docker và kịch bản QA. [PR #7 – Release RentFlow v1.0.0-final](https://github.com/hoangphungtech-ops/RentFlow/pull/7) đã merge, bảo toàn dữ liệu riêng và các chức năng nghiệm thu.

## Kiểm thử lại

- Chạy `TEST-RENTFLOW.ps1` với stack demo local đang hoạt động và biến `DEMO_PASSWORD` được cấu hình riêng.
- [Hướng dẫn demo tự động](DEMO-START.md): mô phỏng gửi yêu cầu thuê, duyệt bằng tài khoản chủ trọ và đối chiếu trạng thái; hỗ trợ lưu ảnh bằng `-Verify -EvidenceDirectory <folder>` trên QA.
- Backend có `npm test` / `npm run test:accounts`; Web có `npm test` (cần cấu hình môi trường và hệ thống local phù hợp).

Chỉ sử dụng dữ liệu demo trên môi trường QA được phép. Không công khai thông tin người thuê, địa chỉ riêng, mật khẩu hay bản sao lưu. Số liệu kiểm thử và ảnh mới sẽ được bổ sung sau khi chạy lại; không coi danh sách ca kiểm thử là bằng chứng tất cả đã đạt.
