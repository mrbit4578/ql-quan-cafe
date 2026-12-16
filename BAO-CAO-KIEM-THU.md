# Báo cáo kiểm thử Thu Xưa POS 1.0.0

**Ngày 16/12/2026 · Kết quả tại môi trường kiểm thử**

Đã chạy thành công 23/23 test Node, 19/19 test dùng PostgreSQL và một kịch bản trình duyệt nhiều bước. Không có test Node bị bỏ qua. Có 15 kịch bản chung chạy trên hai backend, nên số lượt chạy không đồng nghĩa với số tình huống độc lập.

**Giới hạn nghiệm thu.** Chưa triển khai Vercel, chưa đăng nhập dự án Supabase thật, chưa cài lịch sao lưu trên máy của quán và chưa thử máy in nhiệt vật lý. Các kết quả dưới đây chỉ phản ánh môi trường đã chạy.

## Môi trường và bằng chứng

| Lệnh | Kết quả | Tệp bên trong ZIP |
| --- | --- | --- |
| `npm test` | 23 đạt, 0 lỗi, 0 bỏ qua | `evidence/node.txt` |
| `CAFE_TEST_PG=1 npm run test:pg` | 19 đạt, 0 lỗi, 0 bỏ qua | `evidence/postgres.txt` |
| `RECEIPTS_DIR=evidence python tests/browser.py` với biến CHROME trỏ đến Chromium headless | Hoàn tất, mã thoát 0 | `evidence/chromium.txt` và 3 PDF |
| `node --check` trên các file JavaScript, `sh -n` trên hai script shell | Đạt | Kiểm tra cú pháp trực tiếp |
| Đối chiếu brief và seed gốc, tạo lại SQL bằng `npm run seed` rồi so byte | Trùng khớp | `PHAN-TICH-VA-BRIEF.md`, `data/seed.sample.json`, `sql/002_seed.sql` |

Đã dùng Linux, Node 24.24.0, npm 11.21.3, PostgreSQL 17.12, Chromium 156.0.8078.79, Python 3.12.16, Playwright 1.62.0 và Poppler 25.03.0. Không cài gói npm cho ứng dụng.

## Đối chiếu yêu cầu mục 6

| Nội dung | Cách kiểm và kết quả |
| --- | --- |
| Seed không nhân bản | Nạp hai lần ở cả hai backend. Đủ 51 mã, 5 nhóm, 28 bàn, 3 khu. Nước cam M019/M020 đúng 15.000/18.000 đ. Sinh tố bơ M039/M040 tách riêng. |
| Hai máy mở cùng bàn | Hai phiên HTTP cùng nhắm A1 nhận 200 và 409. Hai kết nối psql đua ghi cùng version chỉ một lần thành công. Lệnh mở với mã món sai rollback, số hợp lệ đầu tiên kết thúc bằng 0001. |
| Thêm món đua thanh toán | Một giao dịch thành công, giao dịch còn lại nhận 409. Kiểm tổng tiền và số đã thu theo bên thắng. Không phát sinh dòng mới trên phiếu đã chốt tiền. |
| Chống gửi lại | Test đồng thời cùng khóa, phát lại khi version đã đổi và từ chối cùng khóa khác nội dung. Chromium cắt phản hồi sau khi server đã nhận khoản thu, tải lại tab, xác minh gửi đúng khóa và báo cáo chỉ ghi một lần. |
| Giá, VAT, sửa và hủy | Đổi giá 15.000 lên 17.000 đ. Dòng cũ vẫn 15.000 đ, dòng mới VAT ngoài giá 10% thành 18.700 đ. Giá đã gồm VAT 10.000 đ tách 909 đ thuế. Phục vụ bị chặn hủy. Thiếu lý do bị chặn. Sửa giữ dòng gốc, người và giờ. |
| Giảm giá | Từ chối thu ngân 11%, admin 51% và thiếu lý do. Phiếu 68.700 đ giảm 10% còn 61.830 đ, trong đó thuế 1.530 đ. Kiểm trường hợp món 1 đ không bị kẹt ở tổng 0 đ. |
| Giờ cắt và số phiếu | Kiểm 01:59:59 và 02:00 Việt Nam trong JS và SQL. Với đồng hồ giả lập của file, hai lần trả 7.000 và 8.000 đ vào hai ngày, phiếu mới ngày sau bắt đầu 0001. |
| Chuyển và gộp | Chặn sai trạng thái đích, chuyển bàn trống, gộp giữ dòng hủy và liên kết MERGED. Ép tổng gộp vượt trần sau khi chuyển dòng, rollback về hai phiếu 600.000.000 đ, version không đổi. |
| Thu nhiều lần và báo cáo | Thu tiền mặt 30.000 đ, khách đưa 50.000 đ, thối 20.000 đ. Chuyển khoản 31.830 đ. Tổng ròng khớp 61.830 đ và 5 đơn vị bán. Kiểm doanh thu khi mới trả một phần và khi có khoản đảo. |
| Chốt ca | Đầu ca 100.000 đ, thu mặt 30.000 đ, thu ngoài 5.000 đ, chi 7.000 đ. Két dự kiến 128.000 đ, đếm 127.000 đ, chênh −1.000 đ. Cấm chốt khi bàn còn mở và ghi thu chi khi ca đã khóa. |
| VOID và REFUNDED | Bản PAID, giờ ra và các khoản thu gốc được giữ. Hoàn ở ca sau ghi âm đúng phương thức và ca mới. Không đảo lần hai. Test riêng VOID và REFUNDED. |
| Quyền và nhật ký | HTTP 401/403, RLS chỉ thấy dòng thành viên của mình, chặn anon, người chưa được cấp vai trò, sửa bảng trực tiếp và sửa/xóa dữ liệu khóa. Nhật ký có sự kiện in lại. |
| CSV | BOM EF BB BF, nháy kép, xuống dòng, tab, dấu công thức và số âm. Chromium đã tải CSV món. |
| Khôi phục file | Có bản sao tự động, restore trùng từng byte, từ chối file có checksum sai và từ chối ghi đè. |
| Khôi phục Postgres | Chạy `ops/dump.sh` bằng pg_dump, lưu ngoài DB vào thư mục tạm. Restore bằng pg_restore vào DB mới, áp lại API. So sánh nội dung sắp thứ tự của cả 18 bảng bằng hash, kết quả RPC và quyền từ chối sau restore. Chặn restore lần hai vào cùng đích. |
| In tiếng Việt | Chromium tạo `evidence/tam.pdf`, `evidence/bill.pdf` và `evidence/lai.pdf`. pdfinfo đo 80,09 mm mỗi trang. pdftotext đọc được tên quán, món, PHIẾU TẠM, HÓA ĐƠN và BẢN IN LẠI lần 2. |

## Các kiểm tra bổ sung

- Hai ngữ cảnh Chromium độc lập đăng nhập quản trị và phục vụ. Bàn A1 cập nhật qua polling. Phục vụ không có nút thu tiền. Kiểm tra tràn ngang ở chiều rộng 390 px, tạo ca, sửa giá, xem báo cáo, thao tác tồn và đổi chi nhánh.
- Kho theo đơn vị bán được kiểm tra trên file và Postgres. Có test từ chối âm, sửa số lượng, trả tồn khi hủy, khóa tắt theo dõi khi đang phục vụ và hoàn tiền không tự nhập kho.
- Hai chi nhánh mẫu chạy trên hai file khác nhau. Chặn dùng chéo phiên và mã chi nhánh lạ. Chưa thử hai dự án Supabase thật.
- Kiểm thử SQL chạy trên PostgreSQL thật. `tests/bootstrap.sql` mô phỏng role Supabase và `auth.uid()` bằng biến phiên. Test nối API Node với SQL dùng HTTP cục bộ, giả lập Auth và lớp vận chuyển PostgREST, gọi RPC thật bằng psql. Đã kiểm tra đổi token, cờ Secure trên cookie, từ chối quyền, thanh toán, phát lại và CSV.
- Chromium thay lệnh mở hộp thoại in bằng bộ đếm rồi xuất PDF từ CSS print. Bằng chứng này kiểm tra nội dung và khổ trang. Cần thử riêng máy in, driver, cắt giấy, lề và chất lượng dấu tiếng Việt.

## Quyết định cần xác nhận trước khi đưa vào quán

Mỗi chi nhánh dùng một dự án và một ca mở, version chung cho cả quầy. Trần giảm giá là 10% cho thu ngân và 50% cho admin. Thuế mặc định 0% đã gồm trong giá. Tồn theo mã món mặc định tắt. Phiếu đã thu một phần khóa sửa món. Đảo hoặc hoàn toàn bộ phiếu. Chuyển khoản và việc trả tiền cho khách cần người vận hành xác nhận. Không có định mức nguyên liệu, báo cáo hợp nhất nhiều chi nhánh, đồng bộ ngoại tuyến hoặc phát hành hóa đơn điện tử.

Quy trình deploy, lịch sao lưu ngoài hệ thống, phương án phiếu giấy khi mất mạng và cách chạy lại từng bộ kiểm thử nằm trong README. Trước khi bán thật cần xác nhận cấu hình thuế, quyền, gói hosting, khôi phục tài khoản Auth, kiểm thử hai thiết bị qua Internet và đối chiếu một ca với két thực tế.
