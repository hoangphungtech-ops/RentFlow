# RentFlow Lite trên Windows

Lite chạy MySQL, API và Web trong project Compose `rentflow-lite`. HTTPS nội bộ thêm Caddy khi dùng `-Lan`. Mặc định, RAM tối đa là 512 MiB cho MySQL, 384 MiB cho API, 384 MiB cho Web và 64 MiB cho Caddy. Tổng giới hạn là 1,3125 GiB khi bật LAN. Tổng này tính riêng container, trong khi Docker Desktop và WSL2 cũng cần RAM.

## Thiết lập lần đầu

Mở Docker Desktop ở chế độ Linux containers. Từ clone mới, chạy:

```powershell
.\RUN-RENTFLOW.ps1 -Mode Lite -Lan
```

Launcher tạo `.env.lite` với mật khẩu ngẫu nhiên, một project Compose demo riêng và database `rentflow_v10_demo`. Launcher tải image nền còn thiếu, build API/Web tuần tự, migrate và seed database demo trống. Mật khẩu đăng nhập nằm ở `DEMO_PASSWORD` trong `.env.lite`. Giữ file cấu hình để truy cập lại đúng volume và tài khoản.

Với môi trường đã cấp cấu hình, tiếp tục dùng `.env.lite` hiện có. Áp dụng migration có kiểm soát sau khi sao lưu. Đặt máy chủ MySQL là `mysql:3306`. API dùng pool 5 kết nối nếu URL chưa chỉ định `connection_limit`. Dùng `-Rebuild` khi cập nhật mã nguồn.

## Chạy và dừng

```powershell
.\RUN-RENTFLOW.ps1 -Mode Lite -Lan
docker compose --env-file .env.lite -f compose.lite.yml --profile lan stop
```

Launcher kiểm tra health và tái sử dụng image đã có. Dùng Lite không có `-Lan` để truy cập `http://127.0.0.1:32513/login` trên máy chủ. Khi bật LAN, dùng URL HTTPS hiển thị để đăng nhập. Cấu hình thật giữ chế độ API production, từ chối các tài khoản đánh dấu demo.

Cổng LAN dùng HTTPS 3444 trên IPv4 Wi-Fi hoặc Ethernet có gateway. Nếu máy có nhiều card mạng, truyền `-LanIp <IPv4>` để chọn card. Điện thoại cần ở cùng Wi-Fi, cho phép kết nối đến cổng 3444 và tin cậy CA nội bộ của đúng máy chủ. Xuất chứng chỉ công khai của CA sau khi Caddy khởi động.

```powershell
docker compose --env-file .env.lite -f compose.lite.yml --profile lan cp edge:/data/caddy/pki/authorities/local/root.crt ./rentflow-lan-root.crt
```

Kiểm tra dấu vân tay của chứng chỉ trước khi cài trên thiết bị. Cấu hình firewall và chính sách tin cậy chứng chỉ của thiết bị cần được thực hiện theo môi trường LAN.

## Kiểm thử

Trong clone demo dành riêng cho kiểm thử, chạy:

```powershell
.\TEST-RENTFLOW.ps1 -All
```

Bộ regression ghi dữ liệu kiểm thử vào database demo ở stack đang chạy. Bộ test bao phủ yêu cầu thuê, hóa đơn, chỉ số, thanh toán, hoàn cọc và phân quyền. Dùng clone và database demo riêng cho buổi trình diễn nếu cần dữ liệu mẫu nguyên bản.
