# Thu Xưa POS 2.0 · Báo cáo kiểm thử Cloudflare

**Ngày 16/12/2026 · môi trường local trên Linux**

## Nguồn và phạm vi

Bản gốc là `quan-cafe-web-hoan-chinh.zip`, SHA-256 `60bf7e1f00616033fd2533fb9a80481f7e8ca5d93ef33b56307dfd99704a97d9`. Danh mục SHA-256 của 43 tệp bên trong khớp với bản trên [mrbit4578/ql-quan-cafe tại 51e064e](https://github.com/mrbit4578/ql-quan-cafe/commit/51e064e34c5be07a4c989275c1d30cfd5418088e). Đã so sánh trực tiếp các tệp `public/index.html`, `public/style.css`, `public/logo.svg`, `public/receipt.js`, `data/seed.sample.json` và brief. Cả sáu giữ nguyên nội dung. JavaScript của giao diện đã đổi phần đồng bộ, đăng nhập và đọc báo cáo.

Trong mục 6 của brief gốc, các yêu cầu kỹ thuật riêng cho Postgres được chuyển sang Worker kiểm tra quyền và D1 batch. Các dòng món nằm trong JSON từng phiếu, có giá, thuế và trạng thái hủy tại lúc ghi. Phiếu, sổ thu, phiên, nhật ký và ca đã chốt có bảng riêng. Mỗi chi nhánh có D1 và version riêng. Thao tác đồng thời khác bàn vẫn có thể gặp 409 và cần xem lại trước khi gửi.

## Cách kiểm tra

Dùng bản sao mã nguồn sạch, cài bằng `npm ci --no-audit --no-fund`, kiểm tra cú pháp JavaScript, tái tạo rồi so sánh SQL seed, build và chạy kiểm thử. Môi trường dùng Node.js 24.24.0, npm 11.21.3, Wrangler 4.173.1, workerd 1.20261208.1, Miniflare 5.20261208.1, Python 3.12.16, Playwright 1.62.0, Chromium 156.0.8078.79 và Poppler 26.05.0. Mục 7 của README có lệnh chạy lại. Thư mục `evidence/` giữ log theo từng lệnh và ba PDF từ Chromium.

| Hạng mục | Kết quả lần chạy cuối | Bằng chứng trong ZIP |
| --- | --- | --- |
| Cài mới, kiểm tra JS, sinh lại SQL, build Pages Functions | Đạt, SQL sinh lại khớp từng byte | `evidence/npm-ci.txt`, `evidence/build.txt` |
| Wrangler dry-run cho Worker API và Worker sao lưu | Đạt, lần lượt 11,01 KiB và 2,05 KiB sau gzip | `evidence/build.txt` |
| `npm test` | **28/28 đạt**, 0 bỏ qua, 0 hủy, 6,336 giây | `evidence/worker-d1.txt` |
| `npm run test:backup` | **1/1 đạt**, 0 bỏ qua, 0 hủy, 27,373 giây | `evidence/backup.txt` |
| `python3 tests/stack.py` | Đạt với hai tiến trình Wrangler riêng cho Pages và API | `evidence/stack.txt` |
| `python3 tests/restart.py` | Đạt với hai lần khởi động liên tiếp, giữ nguyên ca mở | `evidence/restart.txt` |
| `python3 tests/browser.py` | Đạt với hai phiên Chromium, PDF 80 mm và màn hình 390 px | `evidence/chromium.txt`, `tam.pdf`, `bill.pdf`, `lai.pdf` |

Chỉ hai hàng npm test được cộng vào **29 bài Node**. Ba kịch bản Python và kiểm tra build được báo cáo riêng. Cảnh báo npm về thư viện chuyển tiếp, script cài đặt và proxy của môi trường còn trong log. Dòng `rollback-test: SQLITE_CONSTRAINT` do bài thử chủ động tạo lỗi SQL trước khi chèn thanh toán. Bài này kiểm tra Worker trả 503, không tăng version, không ghi audit, tiền hay trạng thái dở dang. Sau khi bỏ trigger thử, gửi lại thành công và phát lại cùng mã không ghi thêm dòng.

## Các tình huống đã kiểm tra

- **Dữ liệu và quyền.** Nạp seed hai lần vẫn có 51 mã món, 5 nhóm, 3 khu và 28 bàn. Nước cam và Sinh tố bơ cùng tên khác giá giữ mã riêng. Wrangler local tạo tài khoản mới bằng CLI, chạy migration và seed, gọi API từ Pages qua service binding, đăng nhập, mở ca, đăng xuất và nhận 401 khi dùng lại phiên. Đã kiểm tra sai mật khẩu, tài khoản bị khóa, cookie giữa hai chi nhánh, yêu cầu khác nguồn và quyền phục vụ, thu ngân, quản trị.
- **Chống trùng và ghi đè.** Hai lệnh đồng thời mở cùng bàn chỉ tạo một phiếu. Hai batch bị giữ ở cùng version trước lúc ghi chỉ có một batch thành công, bên còn lại nhận 409. Đã thử đua thêm món với thanh toán, hai lần gửi cùng khóa và đổi nội dung giữ nguyên khóa. Trình duyệt còn làm mất phản hồi sau khi server thu tiền, tải lại trang rồi dùng lại khóa ban đầu. Phiếu 30.000 đ vẫn chỉ có hai khoản thu, 10.000 đ tiền mặt và 20.000 đ chuyển khoản.
- **Vận hành.** Kiểm tra đổi giá và VAT không thay dòng cũ, giới hạn giảm giá theo vai trò, sửa hoặc hủy cần lý do, trừ và trả tồn, chuyển/gộp giữ liên kết, từ chối gộp quá trần. Ca dự kiến 128.000 đ, thực đếm 127.000 đ cho kết quả −1.000 đ. VOID và REFUNDED tạo dòng đảo. Trigger chặn sửa hoặc xóa nhật ký và bút toán, chặn sửa phiếu đã khóa.
- **Giờ cắt và báo cáo.** Với đồng hồ kiểm thử, 01:59:59 ngày 16/12 ở Việt Nam ghi 7.000 đ vào 15/12, đúng 02:00:00 ghi 8.000 đ vào 16/12. Số phiếu đổi từ `20261215-0001` sang `20261216-0001`. Lấy đủ 101 khoản duy nhất dù có khoản phát sinh giữa hai trang. Kiểm tra CSV BOM UTF-8, ký tự xuống dòng, dấu nháy và công thức.
- **Trình duyệt và in.** Máy phục vụ nhận bàn A1 từ máy quản trị qua polling. Tìm món không dấu, chọn số lượng, đặt tồn, chốt ca, xem báo cáo, nhật ký, đăng xuất, đổi chi nhánh. Kiểm tra không tràn ngang ở 390 px. Poppler đọc được tiếng Việt trong cả ba PDF, ngang 80,09 mm. Lần in hóa đơn thứ hai có “BẢN IN LẠI”.
- **Độ bền.** Đã sửa đường dẫn lưu D1 của Miniflare sau khi thử khởi động lại. Tiến trình thứ hai đọc đúng version 1, 51 món và 61.234 đ đầu ca. Đã chừa 64 byte cuối của phiếu để ghi thanh toán và giờ đóng. Một phiếu thử được bổ sung dữ liệu đệm tới 79.936 byte, bị chặn thêm món nhưng vẫn thu hai lần và chuyển PAID. Lần dựng đầu của bài thử này dùng sai mã bàn, đã sửa sang T208 có trong seed và chạy lại toàn bộ.

## Sao lưu và khôi phục

Bài tích hợp tạo hai D1 local độc lập, áp migration bằng Wrangler, nạp giao dịch từ Worker vào DB nguồn, xuất SQL và manifest ký HMAC-SHA256, ghi lên R2 local. Bản SQL trên đĩa bị cố ý sửa đã bị từ chối. Khôi phục từ bucket vào DB đích sạch thành công. Xuất lại DB đích có cùng SHA-256 với bản sao nguồn loại trừ phiên. Lần nhập đè vào đích đã có dữ liệu bị chặn.

| Version | Dòng audit | Món | Bàn | Phiếu | Đang mở | Thu ròng | Phiên đăng nhập | Lỗi khóa ngoại |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 4 | 51 | 28 | 1 | 1 | 15.000 đ | 0 | 0 |

Bài thử Worker sao lưu chạy workerd với luồng SQL tổng hợp, ghi và đọc lại đối tượng, kiểm tra chữ ký, SHA-256 và giới hạn kích thước trên R2 Miniflare. Riêng cuộc gọi HTTP tới D1 Export API dùng phản hồi mô phỏng để kiểm tra bookmark và việc tách token khỏi URL tải đã ký.

## Mức dùng đo tại local

Đọc `meta.rows_read` và `meta.rows_written` từ D1 Miniflare trong bài kiểm thử. Số liệu phụ thuộc dữ liệu, trạng thái kho và chỉ mục. Một lượt đồng bộ không thay đổi dùng **1 truy vấn, 3 dòng đọc, 0 dòng ghi**. Lượt lấy đủ trạng thái trong bộ dữ liệu thử đọc 58 dòng. Khi có sẵn danh mục, lượt lấy trạng thái cùng bộ dữ liệu đọc 5 dòng. Cả hai đều ghi 0 dòng.

| Nghiệp vụ | Dòng ghi quan sát được |
| --- | ---: |
| Mở ca / chốt ca | 3 / 4 |
| Mở bàn kèm món | 8–10 |
| Thêm món / đặt giảm giá | 4 / 4 |
| Hủy hoặc sửa dòng | 4–6 |
| Chuyển bàn / gộp bàn | 5 / 5 |
| Thu tiền / ghi lần in | 7 / 5 |
| Đảo phiếu | 8–11 |
| Điều chỉnh kho | 5 |

Ước tính 10 thiết bị luôn ở sơ đồ trong 12 giờ, mỗi 10 giây gọi một lần, sẽ gửi 43.200 lượt kiểm tra. Nếu trạng thái luôn giữ nguyên, tương ứng khoảng 129.600 dòng đọc. Ví dụ 1.000 phiếu có hai lần thêm món, một lần thu và một lần in tương ứng khoảng 30.000 dòng ghi theo kịch bản trong README. Cần cộng thêm các thao tác khác. Đây là phép tính từ mẫu nhỏ, chưa chạy tải 1.000 phiếu hoặc đo hóa đơn Cloudflare.

## Phạm vi còn cần nghiệm thu tại quán

Chưa push GitHub, chưa deploy lên tài khoản Cloudflare thật, chưa chuyển dữ liệu kinh doanh thật. Chưa kiểm tra quyền token thật, lịch Cron thật, API export trực tuyến, điều kiện đăng ký R2 của tài khoản mới, CPU và quota production, máy in nhiệt hay thanh toán ngân hàng. Mục 2 của README có đường triển khai POS và sao lưu về máy nếu tài khoản không kích hoạt R2. Trước khi bán, cần thử restore từ bản sao thật vào D1 riêng, đối soát tiền, kiểm tra in và theo dõi Workers Analytics cùng D1 Metrics.
