# Chạy RentFlow Demo sau khi khởi động Windows

1. Đăng nhập cùng tài khoản Windows đã dùng để chuẩn bị demo và mở Docker Desktop.
2. Mở thư mục `RentFlow-Full` trong VS Code.
3. Chạy lệnh sau trong PowerShell tại thư mục project.

```powershell
.\RUN-AUTO-DEMO.ps1
```

Kịch bản mở Microsoft Edge, trình chiếu iPhone và Android mô phỏng rồi tự động đăng nhập RentFlow Web. Thời lượng khoảng năm phút. Phiên trình duyệt được đóng khi kết thúc.

Launcher dùng môi trường QA cục bộ tại cổng `32516`. Nếu web chưa sẵn sàng, launcher đợi Docker rồi khởi động các container QA hiện có. Khi còn các container và image, không cần chạy build hoặc nạp seed. Mật khẩu demo đã được lưu bằng Windows DPAPI ở hồ sơ Windows đã chuẩn bị. Nếu mở trên tài khoản Windows khác, launcher yêu cầu nhập mật khẩu demo bằng hộp nhập ẩn.

## Kiểm tra nhanh

```powershell
.\RUN-AUTO-DEMO.ps1 -Verify
```

Playwright được lấy từ dependencies của `web` hoặc bản Playwright Python đã cài trên máy trình chiếu. Launcher cần Node.js và Microsoft Edge.

## Khôi phục môi trường QA đã có volume

Chỉ dùng lệnh này nếu các container QA bị mất nhưng các volume đã được kiểm tra còn nguyên. Dùng đúng tên project và hai tệp cấu hình sau để khởi động lại với các image hiện có.

```powershell
docker compose -p rentflow-deepqa-1201 -f compose.demo-v10.yml -f scripts/auto-demo/compose.qa.yml up -d --no-build --wait mysql api web
```

Giữ bản sao lưu database và uploads ở vị trí nội bộ ngoài Git. Không chạy `down -v`, xóa volume hoặc nạp seed để tập demo.
