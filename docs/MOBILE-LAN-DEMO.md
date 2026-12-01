# RentFlow | Nền tảng thuê và quản lý nhà trọ

Chạy trên máy chủ Windows có Docker Desktop, Node.js và mkcert.

    powershell -NoProfile -ExecutionPolicy Bypass -File .\RUN-RENTFLOW-DEMO.ps1

- Trình chiếu trên máy tính tại http://127.0.0.1:32512/mobile-demo. Khung 390 × 844 mở trực tiếp ứng dụng RentFlow.
- Launcher tự tìm IPv4 Wi-Fi, theo dõi thay đổi địa chỉ, kiểm tra MySQL/API/Web và in đường dẫn cùng QR mở trang đăng nhập.
- Trên router, đặt bản ghi A nội bộ rentflow.home.arpa trỏ tới IP Wi-Fi mà launcher in. Khi DHCP đổi IP, cập nhật bản ghi hoặc đặt DHCP reservation. Khi kiểm tra DNS không đạt, launcher ưu tiên địa chỉ IP.
- Máy thứ hai và điện thoại truy cập bằng trình duyệt trên cùng Wi-Fi. Với HTTPS nội bộ, cài và tin cậy chứng chỉ công khai rentflow-root-ca.cer trên thiết bị. Trên iOS, bật tin cậy đầy đủ trong Certificate Trust Settings. Giữ khóa riêng của CA trên máy chủ.
- Nếu Windows Firewall chặn truy cập, chạy launcher với -OpenFirewall trong PowerShell mở bằng quyền quản trị trên Wi-Fi Private đáng tin cậy. Rule chỉ cho phép TCP 3443 từ subnet nội bộ qua Wi-Fi.
- Chrome/Edge có thể cài RentFlow từ menu trình duyệt. Safari iOS có mục Thêm vào màn hình chính. Service worker không chặn yêu cầu hoặc lưu dữ liệu ứng dụng.
- Chế độ mặc định theo dõi IP trong cửa sổ launcher. Cờ -Once dùng để khởi động relay rồi trả lại cửa sổ PowerShell.
