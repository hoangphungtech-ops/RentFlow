# Bàn giao và phục hồi RentFlow

- Giải nén ZIP bàn giao vào thư mục riêng. Source nằm trong thư mục source. Tệp private-data.aesgcm chứa MySQL, ảnh, video và lịch sử migration cục bộ. Tệp khóa AES-256 được giữ riêng trong hồ sơ người tạo bản bàn giao. Chuyển khóa qua kênh riêng khi bàn giao. Không đưa ZIP, khóa hoặc dữ liệu phục hồi lên GitHub.
- Cần Docker Compose hỗ trợ !reset, Python và thư viện cryptography. Trên máy chưa có image, chạy docker compose -f compose.demo-v10.yml build api web ở thư mục source trước khi phục hồi. Không chạy dịch vụ prepare hoặc seed với cơ sở dữ liệu vừa nhập.
- Từ thư mục source chạy lệnh sau với tên dự án mới. Công cụ từ chối dự án đã có container hoặc volume. Stack phục hồi không công bố port Web/MySQL lên mạng.

    python scripts/final-release.py restore . ../RentFlow-Final-20261130.zip <DUONG_DAN_KHOA> --project rentflow-restore-kiemtra

- Kiểm tra Web nội bộ qua docker compose -p rentflow-restore-kiemtra -f compose.demo-v10.yml -f restore-isolated.yml exec -T api node -e "fetch('http://web:3000/api/health').then(r=>r.text()).then(console.log)"
- Dừng môi trường kiểm thử bằng docker compose -p rentflow-restore-kiemtra -f compose.demo-v10.yml -f restore-isolated.yml stop. Lệnh này giữ các volume.
- Khởi chạy bản đang triển khai từ PowerShell với powershell -NoProfile -ExecutionPolicy Bypass -File .\RUN-RENTFLOW-DEMO.ps1 -OpenFirewall. Chỉ chấp thuận UAC trên mạng Wi-Fi Private đáng tin cậy. Nếu DNS nội bộ chưa có bản ghi, sử dụng HTTPS qua IP và QR hiển thị. Sao chép chứng chỉ CA công khai qua kênh tin cậy tới thiết bị. Đối chiếu vân tay chứng chỉ với máy chủ trước khi cài. iOS cần bật tin cậy đầy đủ cho CA. Giữ khóa CA trên máy chủ.
