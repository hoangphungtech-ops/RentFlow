# RentFlow – kết quả chạy branch `feat/phung-rentflow-25-11-all`

Ngày thực hiện: 2026-11-26 (Asia/Saigon)
Repository: https://github.com/hoangphungtech-ops/RentFlow.git
Workspace: `E:\dev\RentFlow-2511`

## Branch và commit

- Đã fetch `origin`; branch hiện tại là `feat/phung-rentflow-25-11-all`.
- `HEAD` và `origin/feat/phung-rentflow-25-11-all` cùng commit `570f9855d838f56417f4dc1e3b39acbef21cf094` (`feat: package RentFlow 25 November demo with one-command startup`).
- Workspace đã có thay đổi chưa commit trước khi chạy: `backend/prisma/schema.prisma`, `backend/src/accounts.ts`, và migration `backend/prisma/migrations/20261126180000_operations_revenue_meter/`. Các thay đổi này được giữ nguyên và có mặt trong build/test/migration; vì vậy runtime phản ánh commit trên cộng với các thay đổi cục bộ đó.
- Không checkout nhánh khác, reset, stash, commit, push hoặc sửa `rentflow-upstream`. Báo cáo này là file mới chưa commit.

## Cài đặt, Prisma và build

- Node.js `v26.13.1`, npm `11.20.0`, Docker Desktop `29.9.3`, Docker Compose `5.7.0`.
- `npm ci` backend và web hoàn tất theo lockfile. Backend cài 165 packages; web cài 28 packages. npm 11 có cảnh báo install scripts chưa được duyệt; Prisma generate vẫn chạy thành công.
- `prisma validate`: PASS. `prisma generate`: PASS.
- Backend `npm run build` (TypeScript): PASS.
- Web `npm run build` (Next.js 16.4.6): PASS.
- Docker build hai image có tag riêng cho project Codex: PASS.
- Migration status trên database mới: 7 migration pending trước khi triển khai; đã backup database rỗng, áp dụng đủ 7 migration bằng `prisma migrate deploy`; kiểm tra lại báo schema up to date.

## Database và ứng dụng đang chạy

- Tạo project Compose riêng `rentflow-2511-codex`, MySQL 8 và volume riêng; trước migration xác nhận database có 0 bảng và tạo dump dự phòng trong thư mục Temp của Windows.
- Seed được gọi riêng một lần trên database mới để chuẩn bị fixture kiểm thử; Compose startup không tự seed. Không reset hoặc xóa volume; không đọc/copy mật khẩu từ `.env` cũ; không dùng database production hoặc demo đang chạy.
- API, web và MySQL hiện đều healthy. Các lần kiểm tra HTTP cuối: API health `200`, trang quản lý `200`. Log 200 dòng gần nhất của API/web/MySQL không có dòng `ERROR`, `FATAL`, `Unhandled` hoặc `EADDRINUSE`.
- URL truy cập:
  - Web: http://127.0.0.1:3002/
  - Quản lý: http://127.0.0.1:3002/quan-ly
  - API health: http://127.0.0.1:3003/api/health
  - Demo minh họa: http://127.0.0.1:3002/demo/index.html
- Cổng `3000` và `3001` đã có tiến trình Node RentFlow từ trước. Không tắt chúng; instance mới dùng web `3002`, API `3003`, MySQL loopback `33308`.
- Một project database thứ hai, tách riêng để chạy browser suite trên dữ liệu mới, đã được dừng sau test. Volume được giữ nguyên.

## Kiểm thử

- Backend integration: **16/16 PASS** khi chạy trong container, chia sẻ volume upload riêng với API. Bao gồm đăng nhập, phân quyền owner/staff/accountant/renter, phạm vi dữ liệu, phòng và trạng thái phòng, hợp đồng, điện nước, hóa đơn, thanh toán/cọc, giới hạn người ở, ảnh phòng, trial và proxy.
- Browser suite trên Microsoft Edge: **8/8 PASS** trên database mới riêng. Bao gồm renter ở 360/768/1366 px, owner, quản lý tài khoản và kích hoạt nhân viên, phòng/chỉ số điện nước, hủy/phát hành lại hóa đơn, thanh toán, PDF, checkout và xử lý kết nối gián đoạn.
- Một lần chạy integration từ host ban đầu vướng đường dẫn ảnh vì API lưu trong Docker volume; chạy lại đúng trong container với volume dùng chung đạt 16/16.
- Browser suite cuối chạy trên DB mới để tránh dữ liệu do chính suite tạo ra ở lần thử trước; kết quả 8/8 như trên.

## Hạng mục chưa có hoặc chưa được xác nhận

- **Doanh thu theo tháng/năm:** không thấy màn hình hoặc endpoint báo cáo doanh thu trong source backend/web của branch này; chưa thể kiểm thử tính năng này.
- **QR thanh toán:** trang demo ghi rõ QR chỉ minh họa. Chưa có tích hợp VietQR/ngân hàng thật; không coi giao dịch demo là tiền đã nhận.
- **Thông báo:** có dữ liệu/API qua `overview` và tab Thông báo trong giao diện; chưa có assertion độc lập cho luồng thông báo trong hai suite trên.
- **Mobile:** đã đọc manifest và README, chưa cài dependencies, build hoặc chạy mobile.

## Kết luận

Web và backend của branch đã build, database demo riêng đã migrate, ứng dụng đang chạy và có thể truy cập ở các URL trên. Các suite integration và browser đều PASS ở lần chạy cuối. Báo cáo doanh thu tháng/năm và thanh toán QR thật là các giới hạn hiện tại của branch; chưa thể báo PASS cho những mục đó.
