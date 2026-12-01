# Chạy RentFlow Auto Demo

Mở PowerShell trong RentFlow-Full và chạy:

```powershell
.\RUN-AUTO-DEMO.ps1
```

Kịch bản khoảng 5 phút, chạy im lặng trên Edge. Khung iPhone mở Web RentFlow ở kích thước điện thoại. Người thuê phía Hiếu dùng `testnguoidung`. Chủ trọ Phùng dùng `testchutro` trong một phiên Web Desktop riêng.

1. Mở RentFlow, đăng nhập và tìm một phòng của Phùng đang nhận yêu cầu.
2. Gửi yêu cầu **Thuê phòng** và xem đúng mã yêu cầu ở trạng thái chờ.
3. Chuyển sang Web Desktop của Phùng. Mở cùng mã yêu cầu và bấm **Duyệt**.
4. Về khung điện thoại, bấm **Tải lại yêu cầu** và kiểm tra cùng mã đã chuyển thành **Đã duyệt**.

Các nút gửi, duyệt và tải lại dùng dịch vụ thực. Launcher xác minh container Web thuộc project `rentflow-deepqa-1201`, cổng loopback `32516`, trước khi chạy ca có ghi dữ liệu.

- `-Android` chia thời gian cho hai lượt iPhone và Android. Lượt Android dùng phòng khả dụng khác. Nếu QA không còn phòng của Phùng, launcher báo chưa chạy lượt Android.
- `-Verify -Android -EvidenceDirectory <thư_mục>` chạy nhanh và lưu ảnh từng phía. Sau khi kiểm tra **Đã duyệt**, launcher dùng thao tác từ chối của QA để giải phóng chính các phòng đã tạo yêu cầu trong lượt kiểm thử. Lịch sử yêu cầu vẫn được lưu. Khi chiếu bình thường, trạng thái **Đã duyệt** được giữ lại.
- `-Tour` chạy kịch bản tham quan giao diện cũ.

## App cài trên iOS hoặc Android

`-Native` dành cho buổi chiếu có thiết bị thật. App Expo dùng `EXPO_PUBLIC_API_ORIGIN` trỏ vào HTTPS tin cậy của **cùng QA**. Trước khi gửi yêu cầu, kiểm tra endpoint trên thiết bị nối tới QA 32516. Relay HTTPS của stack chính dùng cho dữ liệu chính và không phù hợp ca này.

1. Chạy `.\RUN-AUTO-DEMO.ps1 -Native` và mở App trên thiết bị.
2. Đăng nhập `testnguoidung`, tìm mã phòng launcher in và gửi đúng lời nhắn được cấp.
3. Launcher đợi bản ghi có lời nhắn đó xuất hiện trong API của Người thuê Hiếu trên QA, rồi mở Web Desktop của Phùng và duyệt.
4. Trên thiết bị chọn **Yêu cầu của tôi** và **Tải lại yêu cầu**. Đối chiếu cùng mã và trạng thái **Đã duyệt** trên màn hình. Có thể chia sẻ màn hình thiết bị không bật tiếng để trình chiếu bước này.

Mật khẩu được lấy từ DPAPI của tài khoản Windows đã chuẩn bị, hoặc nhập bằng lời nhắc ẩn. Launcher chỉ khởi động các container QA hiện có khi cần. Giữ các volume và dữ liệu QA khi tập demo.
