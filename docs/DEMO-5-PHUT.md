# Kịch bản trình chiếu 5 phút

Mở Desktop Mobile Demo từ launcher bằng lệnh PowerShell dưới đây. Khung 390 × 844 dùng chính ứng dụng RentFlow và phiên đăng nhập chung với Web Desktop. Nút **Desktop** giữ trang và vai trò hiện tại. Dùng **Đổi vai trò** để kết thúc phiên cũ và đăng nhập tài khoản tiếp theo.

    powershell -NoProfile -ExecutionPolicy Bypass -File .\RUN-RENTFLOW-DEMO.ps1 -LocalOnly

| Thời gian | Vai trò | Thao tác |
|---|---|---|
| 0:00–1:00 | testnguoidung | Tìm PDL083, mở chi tiết phòng 8,3 triệu, vuốt ảnh và phát video gốc. Mở biểu mẫu yêu cầu thuê để trình bày dữ liệu sẽ gửi. |
| 1:00–2:00 | testchutro hoặc testchutro2 | Xem nút Thêm phòng mới, chọn khu trọ và mở xem trước tin. Chọn ảnh hoặc MP4 để trình bày hàng đợi tải. |
| 2:00–3:00 | testadmin, testquanly, testnhanvien | Dùng Đổi vai trò để vào từng cổng. Mở Duyệt tin phòng, Yêu cầu thuê, Điện nước hoặc Bảo trì. |
| 3:00–4:15 | testnguoidung, testketoan | Xem hợp đồng và hóa đơn phòng 101. Mở VietQR, chỉ ra số dư hóa đơn và tải PDF. Trình bày bước kế toán kiểm tra giao dịch trước khi xác nhận. |
| 4:15–5:00 | Người thuê hoặc kế toán | Trình bày kết quả đối soát và biên lai trên dữ liệu thử trong báo cáo. Mở Desktop từ khung Mobile để đối chiếu cùng phiên và mã hóa đơn. |

Dùng mật khẩu hiện có của các tài khoản demo. Phòng PDL083, album và hóa đơn trong bản chính là dữ liệu dùng để trình chiếu. Các thao tác gửi yêu cầu, tạo bản nháp, tải tệp và xác nhận tiền trong bài thử được thực hiện trên bản phục hồi cách ly. Với bản chính, dừng ở bước xem trước biểu mẫu nếu chỉ trình bày.

Máy thứ hai và thiết bị Android/iPhone thật được ghi NOT TESTED cho đợt nghiệm thu này.
