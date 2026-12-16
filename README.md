# Thu Xưa · Quầy bán hàng

Ứng dụng tiếng Việt cho quán cà phê. Mỗi chi nhánh có một ca tiền mặt đang mở, dùng chung giữa nhiều thiết bị. Node.js thuần phục vụ API, trình duyệt dùng HTML/CSS/JavaScript. Chế độ online dùng Supabase Auth, Postgres RPC và Vercel. Không có gói npm phụ thuộc, không cần bước build giao diện.

## 1. Chạy thử trong 2 phút

Cần Node.js 22 trở lên, khuyến nghị Node 24. Giải nén, mở terminal trong thư mục chứa `package.json` rồi chạy.

```sh
npm start
```

Mở [http://127.0.0.1:3000](http://127.0.0.1:3000). Bấm **Quản trị** trong khung dùng thử rồi **Vào quầy**. Chọn **Mở ca**, nhập 100000, chọn A1, đặt số lượng 2 và chọn Cà Phê Cốt Dừa. In tạm nếu cần. Thu 10000 tiền mặt với 20000 khách đưa. Thu nốt 20000 bằng chuyển khoản. Két dự kiến là 110000. Vào **Doanh thu** để tra số phiếu, in lại và xuất CSV. Vào **Ca làm việc** để chốt ca.

| Tài khoản demo | Mật khẩu demo | Quyền |
| --- | --- | --- |
| `waiter` | `PhucVu!2026` | Xem sơ đồ, mở bàn kèm món đầu, thêm món, xem và in phiếu tạm |
| `cashier` | `ThuNgan!2026` | Quyền phục vụ, điều chỉnh món, chuyển/gộp, giảm tối đa 10%, thu tiền, quản lý ca, xem báo cáo, in hóa đơn và in lại |
| `admin` | `QuanLy!2026` | Quyền thu ngân, giảm tối đa 50%, đảo hoặc hoàn toàn bộ, sửa danh mục, kho, thông tin quán, thuế và xem nhật ký |

Các mật khẩu này chỉ dùng trên máy thử. Server cục bộ chỉ nghe trên 127.0.0.1. Không mở đường hầm ra Internet, không dùng dữ liệu demo để bán thật. Dùng cửa sổ riêng tư để thử đồng thời hai người dùng. Không đặt `NODE_ENV=production` khi thử file.

- Dữ liệu mẫu khởi tạo khi đọc trạng thái lần đầu, mặc định ghi `var/pos.json`. Có thể đổi bằng `POS_FILE`. Đổi cổng bằng `PORT`. Khởi động lại làm hết phiên local, dữ liệu vẫn còn.
- Một tiến trình Node xử lý từng giao dịch file, ghi tệp tạm, fsync và đổi tên. Có tệp khóa độc quyền. Nếu máy sập, chỉ dọn `.lock` sau khi chắc chắn không còn tiến trình ghi và đã sao lưu. File phù hợp kiểm thử, dữ liệu lớn nên dùng Postgres.
- Không có bước tự động đưa doanh số local lên cloud. Chạy cùng cấu hình Supabase với Vercel ở máy phát triển bằng `node --env-file=.env server.js` sau bước 2.

## 2. Thiết lập online

### Postgres và tài khoản

1. Tạo dự án Supabase riêng cho chi nhánh. Ưu tiên vùng Singapore. Dùng SQL Editor của **dự án trống**, chạy bằng chủ sở hữu migration lần lượt `sql/001_migration.sql`, `sql/002_seed.sql`, `sql/003_api.sql`. File 001 dùng một lần. File 002 chạy lại giữ các mã và giá đã chỉnh. File 003 tạo lại cổng RPC được.
2. Bật đăng nhập email/mật khẩu. Tạo tài khoản nhân viên đã xác nhận trong Authentication. Tắt đăng ký công khai nếu chỉ cấp tài khoản nội bộ. Thay địa chỉ email và tên người dùng trong `sql/004_staff.example.sql` rồi chạy. Kiểm tra từng UUID, vai trò và cột `active`. Đăng nhập Auth thành công nhưng chưa được cấp dòng trong `cafe.members` sẽ nhận HTTP 403.
3. Trong Data API giữ schema `public`, không đưa `cafe` vào Exposed schemas. Các bảng nằm trong schema riêng. Chỉ hàm `public.cafe_rpc(action text, p jsonb)` là cổng dữ liệu cho nhân viên. Không chạy `tests/bootstrap.sql` trên Supabase.
4. Lấy Project URL và **publishable key** dạng `sb_publishable_…`. Không sử dụng service-role, secret key hoặc mật khẩu DB cho web. `.env.example` là mẫu ba biến cho một quán.

```dotenv
POS_MODE=supabase
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

### Vercel

Đặt Project Root tại thư mục chứa `vercel.json`. Dùng preset Other, Node 24, no build, output `public`. Thư mục `api` ngang cấp với `public`. Đặt ba biến trên trong môi trường triển khai. Dùng dự án Supabase thử riêng cho preview. Deploy từ mã nguồn hoặc CLI Vercel của tài khoản quản lý. Vercel và Node production bắt buộc dùng cấu hình Supabase. Thiếu cấu hình trả lỗi. Không đặt file dữ liệu hoặc bản dump vào `public`.

Xác minh sau triển khai bằng hai tài khoản và hai trình duyệt. Đăng nhập, thử quyền từ chối, mở ca, tranh cùng bàn, ghi hai lần thu, xem CSV, thử in thật, chốt và khôi phục bản sao sang dự án thử. Kiểm tra nhật ký quán và log function sau từng bước. Xác minh cấu hình chống lạm dụng đăng nhập của Supabase và Vercel trước khi mở cho nhân viên.

### Nhiều chi nhánh

Dùng biến tùy chọn `POS_BRANCHES` thay cặp URL/key đơn. Mỗi chi nhánh online cần một dự án độc lập và chạy đủ bước SQL phía trên. Từng dự án có nhân viên, ca, số phiếu, menu, kho, báo cáo và bản sao riêng. Dùng mã chi nhánh ổn định, không tái sử dụng mã cho dự án khác. Phần chọn chi nhánh hiện ở trang đăng nhập. Đăng xuất để chuyển quán. Không có báo cáo hợp nhất liên chi nhánh.

```json
[{"id":"ct","name":"Cần Thơ","url":"https://PROJECT1.supabase.co","key":"sb_publishable_REPLACE1"},{"id":"sg","name":"Sài Gòn","url":"https://PROJECT2.supabase.co","key":"sb_publishable_REPLACE2"}]
```

Thử local với file `.env.local` chứa hai dòng sau rồi chạy `node --env-file=.env.local server.js`.

```dotenv
POS_MODE=file
POS_BRANCHES='[{"id":"ct","name":"Cần Thơ"},{"id":"sg","name":"Sài Gòn"}]'
```

Mỗi tệp nhận hậu tố riêng như `var/pos.json.ct`. Các tab giữ lựa chọn trong sessionStorage và dùng cookie riêng cho từng chi nhánh. Đừng cấu hình hai tên cho cùng cơ sở dữ liệu.

## 3. Quy tắc tại quầy

**Bàn và món.** Chọn khu vực, bàn, nhóm, số lượng rồi bấm món. Lần bấm đầu tạo phiếu cùng dòng món trong một giao dịch. Trạng thái suy ra từ phiếu OPEN, không lưu màu trên bàn. Khi sửa số lượng, hệ thống hủy dòng cũ có lý do, người, giờ và tạo dòng thay thế theo giá gốc. Nhập 0 để hủy. Hủy hết trước khi thu sẽ đóng phiếu CANCELLED và trả bàn. Chuyển đến bàn trống hoặc gộp vào bàn có khách. Gỡ giảm giá trước khi gộp. Phiếu nguồn MERGED giữ liên kết `merged_into`, toàn bộ dòng chuyển tới phiếu đích.

**Thanh toán.** Nhập số cần thu lần này và tiền khách đưa với phương thức tiền mặt. Máy chủ tính tiền thối và số còn lại. Chuyển khoản phải kiểm tra tiền thực nhận rồi xác nhận thủ công. Sau khoản thu đầu, phiếu chỉ nhận thanh toán tiếp và in tạm cho tới khi đủ tiền. Không tự xác minh ngân hàng. Hoàn tiền hoặc hủy phiếu sai chỉ áp dụng cho toàn phiếu đã trả, cần admin, lý do và ca mở. Hệ thống tạo bút toán âm theo từng phương thức, giữ bản gốc PAID và suy ra VOID hoặc REFUNDED từ bản ghi đảo. Nhân viên thực hiện việc trả tiền bên ngoài phần mềm.

**Giá và thuế.** Mặc định VAT 0% đã gồm trong giá vì seed không cho biết thuế suất. Quản trị viên cần xác nhận và đặt lại ở **Quản lý → Quán & thuế**. Giảm giá theo phần trăm nguyên ở cấp phiếu, bắt buộc lý do kể cả khi gỡ giảm. Tính theo từng dòng, làm tròn đến đồng, giữ tối thiểu 1 đồng mỗi dòng sống. Mỗi dòng lưu mã, tên, nhóm, đơn vị, giá, VAT và cờ đã gồm. Dòng mới dùng cấu hình tại lúc gọi. Thông tin quán chụp lúc mở phiếu.

- Gọi B là đơn giá nhân số lượng. Giảm G bằng `min(B − 1, round(B × %giảm / 100))`. N bằng B − G.
- Giá đã gồm VAT r% cho thuế `round(N × r / (100 + r))`, thành tiền N.
- Giá chưa gồm VAT cho thuế `round(N × r / 100)`, thành tiền N cộng thuế.
- Giới hạn giá món 1–9.999.999 đ, số lượng 1–999 mỗi dòng và tổng một phiếu tối đa 999.999.999 đ.

**Kho.** Trong **Quản lý → Tồn kho**, chọn **Điều chỉnh** rồi đặt tồn đầu cho từng mã cần quản lý. Tồn mặc định chưa theo dõi. Đơn vị là LY, LON, CHAI hoặc đơn vị bán khác. Không có định mức nguyên liệu trong seed. Hệ thống trừ tồn khả dụng khi gọi, điều chỉnh phần chênh khi sửa, trả tồn khi hủy món, chặn âm trong cùng giao dịch. Chuyển/gộp không trừ lần hai. Hoàn tiền sau bán không tự cộng lại đồ uống. Nếu thu hồi được hàng, admin nhập lại có lý do. Không bật/tắt theo dõi khi còn dòng đang phục vụ của mã đó.

**Ca.** Thu chi ngoài bán hàng cần lý do. Tiền két dự kiến bằng tiền đầu ca cộng thu tiền mặt ròng, cộng tiền nhập két và trừ tiền xuất két. Chênh lệch bằng thực đếm trừ dự kiến. Không chốt khi còn bàn mở. Sau chốt, chỉ xem, không sửa ca. Hoàn ở ca mới ghi âm trong ca mới.

**In.** Chọn Phiếu tạm, In hóa đơn hoặc In lại. Mỗi yêu cầu in qua ứng dụng được ghi trước khi mở hộp thoại in. Số lần là số yêu cầu, kể cả lần người dùng bấm hủy tại trình duyệt. Lần thứ hai của hóa đơn trở đi có chữ **BẢN IN LẠI**. In tạm có bộ đếm riêng. CSS chọn trang 80 × 280 mm, lề 4 mm, tự chia trang nếu dài. Chọn giấy 80 mm, tỷ lệ 100%, tắt header/footer của trình duyệt và thử với driver thực tế. Đây là phiếu bán hàng của quán. Phần mềm chưa tích hợp phát hành hóa đơn điện tử.

**Ngày và doanh thu.** Múi giờ Asia/Ho_Chi_Minh, cắt ngày lúc 02:00 theo mặc định. Ví dụ 01:59 ngày 16/12 thuộc ngày kinh doanh 15/12. Số phiếu theo ngày mở. Mỗi khoản thu và khoản đảo dùng ngày tại thời điểm ghi tiền. Kỳ báo cáo gồm cả hai đầu, tối đa 366 ngày. Tuần bắt đầu thứ Hai. Không cộng thu chi két vào doanh thu. Các khoản thanh toán được phân bổ lần lượt theo dòng món. Số lượng chỉ ghi khi đã thu đủ dòng, khoản đảo trừ chính phần đã phân bổ. Thay đổi giờ cắt không sửa ngày đã ghi. CSV có BOM UTF-8, bọc và thoát dấu nháy, vô hiệu hóa chuỗi có thể mở đầu công thức.

## 4. Kiến trúc và đồng bộ

| Thành phần | Vai trò |
| --- | --- |
| `public/` | SPA tiếng Việt, sơ đồ, quầy, ca, báo cáo, biểu đồ, quản trị, kho và in |
| `server.js`, `api/pos.js` | HTTP local và handler dùng chung cho Vercel, cookie HttpOnly/SameSite, Secure khi hosted, chỉ nhận POST JSON kèm X-POS |
| `src/supabase.js`, `src/branches.js` | Auth password, refresh, logout, JWT của nhân viên và project theo chi nhánh |
| `sql/001_migration.sql` | 18 bảng, ràng buộc, RLS, khóa giao dịch, view tính tiền, RPC nội bộ, chống sửa dữ liệu đã chốt |
| `src/local.js`, `src/file.js` | Mô hình chạy thử trên file, cùng hợp đồng thao tác với Postgres |
| `src/shared.js` | Đối soát theo ngày, thứ và món, xuất CSV |
| `data/seed.sample.json`, `src/seed.js`, `scripts/seed.js` | Mẫu gốc và công cụ tạo lại SQL bằng `npm run seed` |
| `tests/`, `evidence/` | Kiểm thử, log và phiếu PDF mẫu |

POST `/api/pos` nhận `{action,p}` với các action `mode, login, logout, state, bill, write, report, csv, audit`. Ví dụ bên dưới cần phiên hợp lệ, header `Content-Type: application/json`, `X-POS: 1`, mã chi nhánh nếu có qua `X-POS-Branch` và thay `v` bằng version hiện tại.

```json
{"action":"write","p":{"op":"open","key":"05d63867-fd45-41ef-aeb5-5fb9b00011c0","v":1,"table_id":"T001","item_id":"M001","qty":2}}
```

- Online, RPC public chạy với quyền người gọi, kiểm tra RLS dòng thành viên. Hàm nội bộ SECURITY DEFINER ở schema riêng, search_path cố định, kiểm tra lại `auth.uid()`, vai trò, trạng thái, version và xác thực đầu vào. RLS mặc định chặn truy cập trực tiếp dữ liệu nghiệp vụ. Nhân viên không có quyền ghi bảng. Dùng tài khoản chủ DB chỉ cho migration, cấp quyền và tác vụ vận hành.
- Khóa hàng điều khiển chung của chi nhánh trước khi ghi. Thao tác chuyển/gộp khóa cả hai bàn theo thứ tự ID và khóa phiếu liên quan. Unique index chặn hai phiếu OPEN trên một bàn. Bộ đếm theo ngày tăng bằng upsert cùng giao dịch. Máy chủ tra giá/thuế và lấy giờ máy chủ. Version chung đơn giản cho một quầy nhỏ, do đó sửa khác bàn cũng có thể nhận 409. Xem lại trạng thái rồi thao tác lại.
- Mỗi người có không gian khóa idempotency riêng. Cùng khóa và cùng nội dung trả kết quả cũ trước khi so version. Đổi nội dung bị từ chối. Nhật ký ghi diễn biến, người, giờ, vai trò, yêu cầu và kết quả. Các bảng lịch sử có trigger chống sửa/xóa.
- Giao diện hỏi trạng thái mỗi 5 giây khi tab hiện, không bận nhập liệu hoặc mở hộp thoại. Nếu một yêu cầu ghi mất phản hồi, giữ tab và chọn **Xác minh với cùng mã gửi**. Có thể reload cùng tab. Không tạo khoản thu mới khi chưa đối soát. Nếu mất phiên hoặc đóng hẳn tab, đăng nhập lại và kiểm tra phiếu, báo cáo và nhật ký trước khi thu tiếp.
- Seed nguồn có 51 món, 5 nhóm, 28 bàn thuộc 3 khu. Mã M001–M051 lấy theo thứ tự gốc cố định. Tên dễ nhầm được gắn mã, ví dụ Nước cam M019 và M020. Giữ nguyên các cách viết nguồn. Không đảo thứ tự danh sách mẫu để cập nhật thực đơn. Dùng màn hình quản lý. Seed chỉ thêm ID còn thiếu.

## 5. Sao lưu và khôi phục

**File local.** Trước lần ghi thay đổi đầu ngày UTC, ứng dụng lưu trạng thái trước ghi vào `<POS_FILE>.YYYY-MM-DD.bak` nếu đã có tệp. Để sao lưu ngay, chạy lệnh dưới trong thư mục dự án. Với nhiều chi nhánh đặt `POS_FILE` đúng tệp có hậu tố cho lệnh backup. Restore kiểm tra SHA-256 và từ chối ghi đè.

```sh
npm run backup -- thu-xua.bak
npm run restore -- thu-xua.bak var/phuc-hoi.json
```

**Online.** Đặt thư mục dự án trên máy sao lưu **ngoài Supabase**, ổ lưu được mã hóa và hạn chế quyền. Cài PostgreSQL client phù hợp với phiên bản server và `sha256sum`. Dùng kết nối DB trực tiếp hoặc session pooler. Thiết lập libpq service với TLS và chứng chỉ CA của dự án, lưu mật khẩu riêng trong `.pgpass` quyền 0600. Tài khoản dump cần đọc đủ schema bất kể RLS. Không đưa thông tin này vào Vercel hoặc repo.

```sh
export PGSERVICE=cafe-backup
export BACKUP_DIR=/srv/backup/thu-xua
sh ops/dump.sh
```

Chỉnh và cài `ops/backup.cron.example` vào crontab của tài khoản sao lưu. Ví dụ chạy 03:15 theo đồng hồ máy sao lưu mỗi ngày. Tạo lịch và thư mục riêng từng chi nhánh. Theo dõi mã thoát, dung lượng và tuổi tệp, sao chép sang nơi lưu thứ hai, đặt thời hạn giữ bản theo nhu cầu. Lịch chưa được cài trên máy bên ngoài của quán.

Restore chỉ vào **DB trống khác**, có auth.uid(), role anon và authenticated, đủ quyền tạo schema. Chọn đúng dịch vụ đích rồi đặt PGDATABASE theo tên DB của dịch vụ đó.

```sh
export PGSERVICE=cafe-recovery
export PGDATABASE=postgres
sh ops/restore.sh /srv/backup/thu-xua/cafe-YYYYMMDDTHHMMSSZ.dump
```

Script xác minh SHA-256, chặn schema hoặc RPC đích đã tồn tại, restore một transaction và nạp lại cổng public 003. Không chạy 001 hoặc seed trước restore. Dump bao phủ schema `cafe`, gồm dữ liệu quán, phân quyền theo UUID và lịch sử. Supabase Auth, mật khẩu, cấu hình nền tảng và biến môi trường phải được phục hồi riêng. Nếu đổi dự án, đối chiếu UUID với tài khoản Auth mới, tắt các dòng cũ không còn hợp lệ và cấp lại từng người. Thử đăng nhập, kiểm tổng tiền, phiếu mở, ca, tồn, nhật ký và quyền trước khi chuyển lưu lượng.

## 6. Chạy kiểm thử

```sh
npm test
```

Bộ Node dùng `node:test`, tạo dữ liệu và cổng tạm. Không cần Internet hoặc cài gói. Kiểm thử Postgres cần cụm **dành riêng cho thử nghiệm**, công cụ `createdb/dropdb/psql/pg_dump/pg_restore`, shell POSIX và quyền tạo role/database. Không chạy vào production. Bộ này tạo hai database tên ngẫu nhiên theo thời điểm, thêm hai role mô phỏng Supabase nếu thiếu và xóa hai DB khi kết thúc. Role cấp cluster có thể còn lại. Khai báo PGHOST, PGPORT, PGUSER theo cụm thử.

```sh
CAFE_TEST_PG=1 npm run test:pg
```

Kiểm thử trình duyệt bổ sung dùng Python, Playwright Chromium và Poppler (pdfinfo, pdftotext). Đây là công cụ kiểm thử độc lập. Không cần các công cụ này để chạy website. Nếu dùng Chromium do Playwright cài, bỏ biến CHROME.

```sh
CHROME=/path/to/chromium RECEIPTS_DIR=/tmp/thu-xua-check python3 tests/browser.py
```

Xem `BAO-CAO-KIEM-THU.md` và thư mục `evidence` để đối chiếu lần chạy bàn giao.

## 7. Trước khi bán thật

- [Điều khoản Vercel](https://vercel.com/legal/terms) giới hạn Hobby cho nhu cầu cá nhân hoặc phi thương mại. Chọn gói cho phép vận hành quán. [Supabase Free](https://supabase.com/docs/guides/deployment/going-into-prod) có thể tạm dừng dự án ít hoạt động. Không giả định chi phí sản xuất bằng 0.
- Mất mạng khiến quầy online không thể xác nhận đơn. Dùng phiếu giấy đánh số, ghi bàn, món, tiền, phương thức và người thu. Khi nối lại, đối chiếu để tránh trùng rồi nhập phiếu còn thiếu. Nếu đã qua giờ cắt, ghi nhận chênh ngày để quản lý đối soát vì ứng dụng không cho nhập lùi giờ.
- Báo cáo đọc chi tiết toàn kỳ và trả về trong một phản hồi. Với kỳ lớn vượt giới hạn hạ tầng, chia theo ngày hoặc tuần. Chưa đo tải cao và chưa chạy trên hạ tầng thật của quán.
- Kiểm tra thêm [khóa API Supabase](https://supabase.com/docs/guides/getting-started/api-keys), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) và [Vercel Node.js](https://vercel.com/docs/functions/runtimes/node-js) khi thay đổi cấu hình.
