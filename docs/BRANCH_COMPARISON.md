# Đối chiếu nhánh RentFlow

Baseline `d85daa57faf4fbc0105b42eb4fadacb4b28da29f` từ feat/vu-vietqr-deploy.

| Nhánh | Commit riêng baseline | Commit riêng nhánh | Merge base |
| --- | ---: | ---: | --- |
| feat/hieu-backend | 33 | 4 | Không có tổ tiên chung |
| feat/phung-rentflow-25-11-all | 14 | 0 | 570f9855d838f56417f4dc1e3b39acbef21cf094 |
| feat/phung-rentflow-final-demo | 17 | 0 | 7939838c27a07b94f061c52dbfab246a93864d5b |
| feat/phung-rentflow-v10-26-11 | 7 | 0 | 8746e480b3796176114b93177c2eccfd418f9b55 |
| feat/vu-admin-ui | 18 | 0 | acee518a1a32cdc53f42c189218ebdb31186ac59 |
| feat/vu-billing-and-ui | 19 | 0 | f923be653f2f6cdee103d00d6189c4de22857cfc |
| feat/vu-foundation | 26 | 0 | 53a64f292145963615be38ef0f2843e9604e090b |
| feat/vu-vietqr-deploy | 0 | 0 | d85daa57faf4fbc0105b42eb4fadacb4b28da29f |
| feat/vu-vps-deploy | 11 | 0 | 71a73050f3d7233d05bb75ec311349c8a8eff0d4 |
| feature/p0-stability | 1 | 0 | 3175bf9fe5687ed64981f3cb3e5e193889aa5f1e |
| feature/revenue-admin-improvements | 2 | 0 | 4c0b390d24a80aefea7eb79d34e65286f3980b84 |
| main | 27 | 0 | 3b524a589571b3c2a0f7b0a1bc0e928def33260f |
| test-11-24 | 16 | 0 | 6b5fc76527021b287c446419e136f62b33bfd88f |
| testfix | 3 | 0 | cb604cba5e5cd9378da40b189cf21c4e41822101 |

V10, testfix, p0-stability và revenue-admin-improvements đã nằm trong baseline. Nhánh feat/hieu-backend có lịch sử độc lập và khác cấu trúc Prisma, xác thực và API. Giữ nhánh này để đối chiếu nghiệp vụ trước khi tích hợp từng thay đổi.

Lịch sử Git ghi nhận merge PR #2 tại 7939838. Trạng thái PR trên GitHub chưa được xác minh.

