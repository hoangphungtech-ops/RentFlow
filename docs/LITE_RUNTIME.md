# RentFlow Lite trên Windows

Lite chạy MySQL, API và Web trong project Compose `rentflow-lite`. HTTPS nội bộ thêm Caddy khi dùng `-Lan`. Mặc định, RAM tối đa là 512 MiB cho MySQL, 384 MiB cho API, 384 MiB cho Web và 64 MiB cho Caddy. Tổng giới hạn là 1,3125 GiB khi bật LAN. Tổng này tính riêng container, trong khi Docker Desktop và WSL2 cũng cần RAM.

## Thiết lập lần đầu

1. Mở Docker Desktop ở chế độ Linux containers. Đảm bảo máy có image `mysql:8.0` và có `caddy:2` nếu dùng LAN.
2. Sao chép `.env.lite.example` thành `.env.lite`. Cấu hình thông tin MySQL được cấp cho môi trường Lite. URL dùng máy chủ `mysql:3306` và database `rentflow`. Nếu không chỉ định `connection_limit`, API dùng pool 5 kết nối.
3. Với database mới, chạy migration riêng. Sao lưu trước khi áp dụng migration vào database có dữ liệu. Dùng tài khoản đã được cấp trong môi trường này để đăng nhập.

```powershell
docker compose --parallel 1 --env-file .env.lite -f compose.lite.yml --profile tools run --build --rm migrate
.\RUN-RENTFLOW.ps1 -Mode Lite -Lan -Rebuild
```

`-Rebuild` tạo image API và Web theo Dockerfile với cache sẵn có. Chỉ cần dùng lần đầu hoặc khi mã nguồn thay đổi. Có thể cấu hình tên image API và Web đã build từ cùng bản phát hành trong `.env.lite`.

## Chạy và dừng

```powershell
.\RUN-RENTFLOW.ps1 -Mode Lite -Lan
docker compose --env-file .env.lite -f compose.lite.yml --profile lan stop
```

Launcher kiểm tra health và tái sử dụng image đã có. Các bước migrate, cấp tài khoản và restore dữ liệu được thực hiện riêng. Dùng Lite không có `-Lan` để truy cập `http://127.0.0.1:32513/login` trên máy chủ. Lite sử dụng API production, vì vậy các tài khoản đánh dấu demo bị từ chối.

Cổng LAN dùng HTTPS 3444 trên IPv4 Wi-Fi hoặc Ethernet có gateway. Nếu máy có nhiều card mạng, truyền `-LanIp <IPv4>` để chọn card. Điện thoại cần ở cùng Wi-Fi, cho phép kết nối đến cổng 3444 và tin cậy CA nội bộ của đúng máy chủ. Xuất chứng chỉ công khai của CA sau khi Caddy khởi động.

```powershell
docker compose --env-file .env.lite -f compose.lite.yml --profile lan cp edge:/data/caddy/pki/authorities/local/root.crt ./rentflow-lan-root.crt
```

Kiểm tra dấu vân tay của chứng chỉ trước khi cài trên thiết bị. Cấu hình firewall và chính sách tin cậy chứng chỉ của thiết bị cần được thực hiện theo môi trường LAN.
