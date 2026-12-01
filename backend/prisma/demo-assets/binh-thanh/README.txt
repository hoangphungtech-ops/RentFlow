RENTFLOW - BỘ DỮ LIỆU 3 PHÒNG BÌNH THẠNH

29 ảnh WebP được chuyển đổi từ 3 ZIP người dùng gửi, tối đa 1600px, giữ nguyên nội dung hình. Không xóa watermark.
rooms.json là dữ liệu trung gian, chưa phải schema Prisma.
Đọc schema hiện tại, ánh xạ trường và dùng API hoặc script nhập idempotent theo địa chỉ + mã phòng. Kiểm tra phân quyền tenant/owner/manager trước khi gán. Không tự gán chủ trọ khi chưa xác nhận. Không xóa dữ liệu demo, không reset DB, không xóa volumes.
Mã 202 giữ nguyên cho hai địa chỉ khác nhau. DBP001 là mã đề xuất, chưa xác nhận mã phòng thực. Null là chưa xác nhận. Không coi null là 0 hoặc còn trống. Chu kỳ thu nước và dịch vụ cần xác nhận.
Xác nhận quyền sử dụng hình trước khi đăng công khai. Kiểm tra ảnh đại diện, gallery và trạng thái phòng sau khi nhập.
