# Thu Xưa POS 2.0 · Cloudflare

Bản chuyển từ `quan-cafe-web-hoan-chinh.zip` và [mrbit4578/ql-quan-cafe tại 51e064e](https://github.com/mrbit4578/ql-quan-cafe/commit/51e064e34c5be07a4c989275c1d30cfd5418088e). Mã nguồn bàn giao chạy độc lập trên Cloudflare. Giao diện, mẫu in và nghiệp vụ tiếp tục từ phiên bản 1.0. Không cần tài khoản ở nhà cung cấp cũ.

**Tài khoản mới không gắn thẻ** có thể triển khai phần bán hàng theo mục 2, dừng ở bước sao lưu ra máy nếu Cloudflare yêu cầu thanh toán để kích hoạt R2. API không phụ thuộc bucket. Cloudflare yêu cầu hoàn tất checkout để có đăng ký R2, kể cả khi dự kiến chỉ dùng hạn mức miễn phí. Không có cam kết tài khoản mới kích hoạt được R2 mà không khai báo phương thức thanh toán. Không xác nhận nâng gói hay nhập thẻ nếu không muốn thực hiện việc đó. Xem [điều kiện R2](https://developers.cloudflare.com/r2/get-started/) và [hồ sơ thanh toán](https://developers.cloudflare.com/billing/get-started/create-billing-profile/).

| Thành phần | Đường dẫn | Cách hoạt động |
| --- | --- | --- |
| Pages | `public/` và `pages/wrangler.toml` | Phục vụ giao diện tĩnh, ảnh và CSS. Chỉ `/api/pos` chạy Pages Function |
| Cổng API | `pages/functions/api/pos.js` | Cùng tên miền với trình duyệt. Chuyển POST cho Worker riêng qua service binding POS |
| Worker bán hàng | `worker/`, `src/domain.js` và `wrangler.toml` | Xác thực, kiểm tra quyền, tính tiền, ghi D1 theo giao dịch. Tắt workers.dev và URL preview trực tiếp |
| D1 | `migrations/0001_pos.sql`, `data/seed.d1.sql` | Mỗi chi nhánh một database SQLite. 51 món, 5 nhóm, 3 khu, 28 bàn |
| Sao lưu | `ops/` | CLI xuất ra máy hoặc R2. Worker theo lịch dùng R2 riêng, không chia sẻ token quản trị với API bán hàng |

## 1. Mở thử trên máy

Cài Node.js 24, hoặc tối thiểu 22.19. Giải nén vào thư mục riêng. Dùng PowerShell hoặc terminal tại thư mục chứa `package.json`. Cần mạng lần đầu để npm tải các công cụ phát triển đã khóa phiên bản. Mã chạy trên Worker không phụ thuộc thư viện npm.

```sh
npm ci
npm start
```

Mở [http://127.0.0.1:3000](http://127.0.0.1:3000). Chọn chi nhánh, bấm **Quản trị** rồi **Vào quầy**. Có thể dùng cửa sổ riêng tư để thử máy thứ hai. Môi trường này dùng workerd và D1 Miniflare, lưu trong `.wrangler/pos-simulator`. Có thể đổi cổng qua `PORT` hoặc vị trí dữ liệu qua `POS_LOCAL_DIR`. Đặt `POS_EPHEMERAL=1` để chạy tạm. Đây là DB demo riêng, không dùng chung với `wrangler d1 ... --local`. Không đưa dữ liệu demo lên production.

| Tài khoản demo | Mật khẩu demo | Quyền |
| --- | --- | --- |
| `waiter` | `PhucVu!2026` | Xem sơ đồ, mở bàn kèm món, thêm món, xem và in tạm |
| `cashier` | `ThuNgan!2026` | Quyền phục vụ, điều chỉnh hoặc hủy món, chuyển/gộp, giảm đến 10%, thu tiền, quản lý ca, xem báo cáo, in hóa đơn và in lại |
| `admin` | `QuanLy!2026` | Quyền thu ngân, giảm đến 50%, hủy/hoàn toàn phiếu đã trả, quản trị menu, bàn, kho, cấu hình và nhật ký |

Thử mở ca với 100.000 đ, gọi 2 Cà Phê Cốt Dừa tại A1. Thu lần đầu 10.000 đ tiền mặt, khách đưa 20.000 đ. Thu nốt 20.000 đ chuyển khoản. Két dự kiến 110.000 đ. Kiểm tra lịch sử và chốt ca sau khi xác nhận.

## 2. Triển khai cho tài khoản Cloudflare mới

### Bước 1 · Tài khoản và công cụ

Tạo tài khoản ở [Cloudflare Dashboard](https://dash.cloudflare.com/), xác minh email và chọn Workers Free. Dùng địa chỉ miễn phí `pages.dev`, không cần mua tên miền. Nếu giao diện yêu cầu tạo subdomain Workers, chọn một tên khả dụng. Dùng terminal trên máy cá nhân.

```sh
npm ci
npx wrangler login
npx wrangler whoami
```

Kiểm tra đúng tài khoản trước mọi lệnh có `--remote`. Bản ZIP không chứa ID thật, khóa bí mật hoặc phiên đã đăng nhập. Khi thay thế bản cũ trong Git, dùng một nhánh mới. Đưa vào đúng bộ tệp của ZIP, bỏ cấu hình và API cũ khỏi nhánh triển khai. Giữ nguyên nhánh cũ đến khi nghiệm thu. Dữ liệu bán hàng thật của hệ thống cũ không nằm trong seed. Nếu có DB đang hoạt động, cần xuất và đối soát dữ liệu riêng trước khi chuyển lưu lượng.

### Bước 2 · Tạo D1 và nạp dữ liệu

```sh
npx wrangler d1 create thu-xua --location apac
```

Mở `wrangler.toml` ở gốc. Thay UUID mẫu trong `database_id` bằng ID được trả về. Dùng duy nhất một khối `[[d1_databases]]` cho chi nhánh đầu, giữ `binding = "DB"`, `database_name = "thu-xua"`. Nếu Wrangler đã thêm cấu hình tự động, hợp nhất vào khối trên. APAC là gợi ý vị trí.

```sh
npx wrangler d1 migrations apply DB --remote
npx wrangler d1 execute DB --remote --file data/seed.d1.sql
npx wrangler d1 execute DB --remote --command "SELECT (SELECT count(*) FROM menu_items) AS mon,json_array_length(body,'$.groups') AS nhom,json_array_length(body,'$.areas') AS khu,json_array_length(body,'$.tables') AS ban FROM catalog"
```

Kết quả mong đợi là 51, 5, 3, 28. Seed dùng `INSERT OR IGNORE`, chạy lại không nhân đôi hay cập nhật hồi tố. Mã M001–M051 cố định theo thứ tự gốc. Nước cam M019 và M020, Sinh tố bơ M039 và M040 có nhãn riêng. Dùng `npm run seed` để tái tạo SQL từ `data/seed.sample.json`, không đổi thứ tự seed để sửa giá. Dùng màn hình quản lý.

### Bước 3 · Cấp nhân viên thật

```sh
npm run staff -- quanly@example.com admin "Quản lý"
```

Thay email mẫu trước khi chạy. Công cụ sinh mật khẩu ngẫu nhiên 192 bit, hiển thị một lần và ghi tệp SQL có salt cùng giá trị kiểm tra SHA-256 vào `.private/`. Lưu mật khẩu vào trình quản lý mật khẩu. Thay đường dẫn mẫu dưới đây bằng tên tệp lệnh vừa in.

```sh
npx wrangler d1 execute DB --remote --file .private/staff-THAY_SO.sql
```

Lặp lại với vai trò `cashier` và `waiter`. Chạy lại cùng email sẽ đặt lại mật khẩu, vai trò và thu hồi các phiên. Chỉ dùng mật khẩu ngẫu nhiên của công cụ, không tự băm mật khẩu dễ đoán. Không commit thư mục `.private`. Tài khoản mẫu ở mục 1 không được seed vào D1 thật. Không đặt `LOCAL_DEMO` hoặc `LOCAL_STATS` trên Cloudflare.

Để khóa nhân viên, thay email rồi chạy hai lệnh sau.

```sh
npx wrangler d1 execute DB --remote --command "UPDATE staff SET active=0 WHERE email='nghi@example.com'"
npx wrangler d1 execute DB --remote --command "DELETE FROM sessions WHERE staff_id=(SELECT id FROM staff WHERE email='nghi@example.com')"
```

### Bước 4 · Deploy API riêng và Pages

```sh
npx wrangler deploy --dry-run
npx wrangler deploy
npm run build:pages
cd pages
npx wrangler pages project create thu-xua-pos --production-branch main
npx wrangler pages deploy ../public --project-name thu-xua-pos --branch main
cd ..
```

Tên dự án Pages cần duy nhất. Nếu đổi, sửa `pages/wrangler.toml` và hai lệnh Pages. Những lần sau bỏ lệnh create. Nếu đổi tên Worker, sửa cả `service = "thu-xua-api"` trong cấu hình Pages. Chạy lệnh deploy Pages từ bên trong `pages/` để Wrangler tìm thấy `functions/api/pos.js`. Chỉ thư mục public được tải làm tài nguyên tĩnh. Không kéo thả cả repo lên dashboard.

Mở URL Pages mà Wrangler trả về. Nếu trang có giao diện nhưng API lỗi, kiểm tra Pages → Settings → Bindings → Service binding, tên `POS` phải trỏ tới Worker bán hàng. Deploy lại sau khi đổi binding. Không nối dự án preview không tin cậy vào D1 sản xuất. Xem [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) và [service bindings](https://developers.cloudflare.com/pages/functions/bindings/#service-bindings).

### Bước 5 · Sao lưu không cần kích hoạt R2

Tạo khóa ký bằng lệnh sau. Cất kết quả ở nơi riêng, cần đúng khóa khi restore. Không đưa khóa vào Git hoặc log.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Trong PowerShell 7 có thể nhập kín bằng `$env:BACKUP_SIGNING_KEY = Read-Host -MaskInput`. Với Bash dùng `read -rs BACKUP_SIGNING_KEY && export BACKUP_SIGNING_KEY`. Đặt biến cho từng terminal thực hiện sao lưu hoặc khôi phục.

```sh
npm run backup -- --remote --database DB
```

Lưu cả tệp SQL và manifest `.sql.json` trong `.backups/pos-v2/DB/`. Tham số `--dir` cho phép chọn ổ lưu khác. Chép cả cặp sang thiết bị lưu an toàn. Đây là SQL đọc được, HMAC bảo vệ tính toàn vẹn, không mã hóa nội dung. Giữ trong ổ mã hóa. Lưu riêng phiên bản mã nguồn tương ứng, đặc biệt là migration và cấu hình.

Đặt lịch ngoài giờ bán bằng Windows Task Scheduler, chương trình `node`, tham số `ops/backup.js --remote --database DB --dir D:\SaoLuuCafe` và thư mục bắt đầu là thư mục dự án. Linux có mẫu `ops/backup.cron.example`. Máy chạy lịch cần online, đã cài `npm ci` và có biến `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` cho tài khoản với quyền D1 Edit, cùng khóa ký. Không chạy đồng thời với cron R2. D1 Free có [Time Travel 7 ngày](https://developers.cloudflare.com/d1/platform/limits/) để hỗ trợ phục hồi, vẫn nên giữ bản sao ngoài DB.

### Bước 6 · Kiểm tra trước khi bán

Dùng tài khoản và DB thử, chạy kịch bản ở mục 1 trên hai thiết bị. Kiểm tra phân quyền, cạnh tranh cùng bàn, chốt ca, in lại, điều chỉnh tồn, CSV và restore sang DB mới. Xác nhận tên quán, VAT, giá và giờ cắt. Thử giấy 80 mm và đường truyền thực tế. Nếu không kích hoạt được R2, dùng bước 5 rồi chuyển đến mục 5 để thử khôi phục.

### Nhiều chi nhánh

Tạo D1 riêng từng chi nhánh. Thêm khối `[[d1_databases]]` với binding mới như `DB_SG` và ID riêng. Thay biến `SITES` trong khối `[vars]` ở đầu file.

```toml
SITES = '[{"id":"ct","name":"Cần Thơ","binding":"DB"},{"id":"sg","name":"Sài Gòn","binding":"DB_SG"}]'
```

Chạy migration, seed, cấp tài khoản và sao lưu riêng từng DB, thay `DB` bằng binding tương ứng. Deploy lại Worker. Mỗi chi nhánh có phiên, ca, báo cáo và kho riêng. Tên binding và mã chi nhánh phải khác nhau. Không có báo cáo hợp nhất liên chi nhánh.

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

## 4. R2 và Worker sao lưu tự động

Chỉ làm phần này khi tài khoản đã có đăng ký R2. Nếu dashboard yêu cầu phương thức thanh toán và bạn muốn giữ tài khoản không gắn thẻ, dừng ở bước 5 mục 2. Cấu hình API mặc định không khai báo R2.

1. Tạo bucket Standard riêng tư. Tắt truy cập công khai và không gắn custom domain cho bucket. Đặt lifecycle xóa bộ đối tượng có tiền tố `pos-v2/` sau 14 ngày hoặc ngắn hơn tùy dung lượng. Theo dõi dung lượng tổng kể cả các ứng dụng khác.
2. Thử tải bản sao bằng CLI. Kết quả in ra trường `key` dùng cho restore. Lệnh vẫn để bản gốc ngoài Cloudflare ở `.backups`.

```sh
npx wrangler r2 bucket create thu-xua-backup
npm run backup -- --remote --database DB --bucket thu-xua-backup
```

3. Mở `ops/wrangler.toml`, đặt `ACCOUNT_ID`, `SOURCE_D1_ID`, `BRANCH` và `bucket_name`. BRANCH là nhãn trong đường dẫn R2. Mỗi DB dùng một Worker sao lưu có tên riêng. Cron mặc định 20:20 UTC, tức 03:20 Việt Nam hôm sau. Không lên lịch khi đang đông khách vì quá trình export có thể khóa tạm D1.
4. Tạo API token giới hạn ở tài khoản cần sao lưu, quyền Account → D1 → Edit theo [API xuất D1](https://developers.cloudflare.com/d1/best-practices/import-export-data/). Đặt hai secret sau qua lời nhắc Wrangler. Khóa ký phải khớp với khóa ở mục 2. Chỉ Worker sao lưu được giữ hai secret này. Nếu Wrangler hỏi tạo Worker khi chưa tồn tại, chọn đúng tên cấu hình.

```sh
npx wrangler secret put D1_EXPORT_TOKEN --config ops/wrangler.toml
npx wrangler secret put BACKUP_SIGNING_KEY --config ops/wrangler.toml
npx wrangler deploy --config ops/wrangler.toml
```

5. Kiểm tra lần chạy đầu trong Workers Logs, xác nhận đủ cặp SQL và manifest trong R2 rồi khôi phục thử. Worker gọi API export theo bookmark, truyền stream sang R2, tính SHA-256 và ký manifest bằng HMAC-SHA256. Không sao lưu phiên đăng nhập. Đối tượng thiếu manifest không đủ điều kiện restore. Mặc định từ chối stream không xác định kích thước, nén ở lớp HTTP hoặc lớn hơn 350.000.000 byte. Khi có lỗi, kiểm tra hạn mức và tải về bằng CLI. Không coi việc cấu hình cron là bằng chứng đã có bản sao.

[Hạn mức R2 Standard](https://developers.cloudflare.com/r2/pricing/) gồm 10 GB-tháng, 1 triệu thao tác A và 10 triệu thao tác B mỗi tháng. 14 bản 350 MB chiếm xấp xỉ 4,9 GB mỗi chi nhánh, chưa tính bản thủ công hoặc tệp khác. Ngưỡng từng tệp không phải giới hạn chi tiêu toàn tài khoản. R2 có thể tính phí khi vượt mức.

## 5. Khôi phục từ máy hoặc R2

Không restore đè quán đang chạy. Dùng một D1 mới, chưa cấp nhân viên, chưa seed. Chỉ chạy migration. Ghi lại tên và ID DB nguồn. Tránh để bản phục hồi nối vào quầy đang hoạt động.

```sh
npx wrangler d1 create thu-xua-recovery --location apac
```

Thêm khối sau vào cuối `wrangler.toml`, thay bằng UUID mới. Không thêm RECOVERY vào SITES. Có thể dùng bản sao cấu hình riêng và truyền `--config`.

```toml
[[d1_databases]]
binding = "RECOVERY"
database_name = "thu-xua-recovery"
database_id = "THAY_UUID_DB_MOI"
migrations_dir = "migrations"
```

```sh
npx wrangler d1 migrations apply RECOVERY --remote
```

Đặt `BACKUP_SIGNING_KEY` như khi backup. Chọn **một** trong hai lệnh dưới đây và thay chuỗi `pos-v2/...sql` bằng key thật. Giữ nguyên cả thư mục và đuôi `.sql`. Bản cron thường có tiền tố `pos-v2/main/`.

```sh
npm run restore -- --remote --target RECOVERY --key "pos-v2/DB/TEN-THAT.sql"
npm run restore -- --remote --target RECOVERY --bucket thu-xua-backup --key "pos-v2/main/TEN-THAT.sql"
```

Lệnh đầu đọc từ `.backups` hoặc `--dir`. Lệnh sau tải cặp tệp từ bucket. Script xác minh kích thước, SHA-256, chữ ký, từ chối đích đã có dữ liệu rồi nhập bằng Wrangler. Kiểm tra `version = audit`, số món, số bàn, số phiếu mở, tổng tiền ròng, 0 phiên và 0 lỗi khóa ngoại. Đối chiếu thêm tồn kho, ca và phiếu cuối với sổ của quán. Nếu có lỗi, giữ DB nguồn và thử lại trên đích mới. D1 Free giới hạn số dòng ghi, bản lớn có thể vượt hạn mức khi nhập. Kiểm tra quota trước khi restore.

Sau khi xác minh, rà soát lại nhân viên trong bản sao và thu hồi thông tin đăng nhập cũ nếu cần. Chỉ khi quyết định chuyển quầy mới trỏ binding DB đến D1 đích, bỏ binding RECOVERY dư, cập nhật SOURCE_D1_ID của cron và deploy lại. Yêu cầu nhân viên đăng nhập lại. Lưu DB nguồn riêng cho đến khi hoàn tất đối soát.

## 6. Giao dịch và hạn mức

- Cổng Pages cùng nguồn kiểm tra POST, Worker kiểm tra lại nguồn, loại dữ liệu, phiên HttpOnly/SameSite Strict, cờ Secure qua HTTPS, tài khoản đang hoạt động và vai trò trong D1. Phiên ngẫu nhiên sống 12 giờ, DB lưu hash. Có binding giới hạn đăng nhập 12 lần/phút theo chi nhánh và IP tại điểm hiện diện. Không ghi heartbeat. Các lệnh quản trị hạ tầng của chủ tài khoản Cloudflare nằm ngoài phân quyền ứng dụng.
- Worker đọc đúng phần dữ liệu cần dùng, tính theo giá trên D1, lấy giờ máy chủ và ghi một [D1.batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch). Câu INSERT audit đầu tiên buộc version và phiên còn hợp lệ, nếu không vi phạm CHECK để cả batch rollback. Cùng actor và khóa được phát lại đúng kết quả đã lưu, nội dung khác trả 409. Một dòng audit đồng thời là biên nhận idempotency. Trigger chặn UPDATE/DELETE của nhật ký, phiếu đã đóng, thu chi, thanh toán, đảo, in, lịch sử kho và ca đóng.
- Một row JSON lưu từng phiếu với dòng gọi món, snapshot và chi tiết hủy. Chỉ mục unique có điều kiện giới hạn một phiếu mở mỗi bàn. Bút toán, bộ đếm, menu và nhật ký nằm riêng. Chỉ ghi phần đã đổi. Ca mở cùng tổng lũy kế nằm trên dòng control, chốt ca ghi một bản bất biến. Một version chung cho mỗi chi nhánh giúp chống ghi đè, nên thao tác khác bàn vẫn có thể nhận 409. Xem trạng thái mới trước khi thao tác lại.
- Polling gộp ở sơ đồ khi mở ca mỗi 10 giây, màn hình ca/quản lý mỗi 30 giây, không có ca hoặc nghỉ 2 phút mỗi 60 giây. Lỗi mạng giãn từ 15 tới 120 giây. Tạm dừng khi ẩn tab, đang nhập, có hộp thoại hay giao dịch chưa rõ kết quả. Báo cáo và nhật ký tải theo yêu cầu. Trạng thái không đổi chỉ cần truy vấn xác thực kèm version. Sau ghi, trả trạng thái mới cùng phản hồi nếu có thể. Máy nhận một món đổi gần nhất hoặc tải lại danh mục nếu bỏ lỡ nhiều thay đổi. CSV tạo từ dữ liệu đã tải, bấm Áp dụng trước khi xuất nếu cần số mới.
- Khi mạng chập chờn, dùng **Xác minh với cùng mã gửi** trong cùng tab. Không thu lần hai chỉ vì thiếu phản hồi. Mất mạng hoàn toàn thì ghi phiếu giấy có số, giờ, bàn, món, phương thức và người thu. Khi nối lại, tra lịch sử và nhập phần còn thiếu. Không có hàng đợi bán offline hay nhập lùi ngày.
- Giới hạn vận hành của bản này là 16 KiB mỗi lệnh, 80.000 byte cho phiếu lưu dạng JSON (dành 64 byte cuối cho thanh toán) và 750.000 byte cho danh mục khu/bàn/nhóm/cấu hình. Báo cáo tải tối đa 100 khoản mỗi trang với mốc giao dịch cố định. Chọn kỳ nhỏ để giảm bộ nhớ trình duyệt và lượng đọc D1.

| Ngân sách Free cho toàn tài khoản | Cách ước tính |
| --- | --- |
| [Workers và Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/) dùng chung 100.000 request/ngày | 10 máy hoạt động 12 giờ, mỗi 10 giây một lần, tương đương 43.200 poll. Cộng thao tác, lượt đăng nhập và tải báo cáo. File tĩnh không gọi Function. [Service binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) dùng cho kết nối nội bộ |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) có 5 triệu dòng đọc và 100.000 dòng ghi/ngày | 43.200 poll không đổi × 3 dòng đọc local tương đương 129.600 dòng đọc và 0 ghi. Đo thêm lượt có thay đổi, thu ngân, backup và ứng dụng khác. Chỉ mục có thể tăng số dòng ghi |
| [Giới hạn D1](https://developers.cloudflare.com/d1/platform/limits/) | Free tối đa 500 MB một DB, 5 GB và 10 DB mỗi tài khoản. Theo dõi kích thước tăng do nhật ký và lịch sử |
| [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) | CPU 10 ms cho request HTTP. Thời gian chạy local không chứng minh đáp ứng CPU trên cloud |

Ví dụ giả định 1.000 phiếu/ngày, mỗi phiếu mở 1 lần, thêm món 2 lần, trả đủ 1 lần và in 1 lần. Theo số đo local lấy mức cao của từng bước, tổng là 10 + 2 × 4 + 7 + 5 = 30 dòng ghi mỗi phiếu, khoảng 30.000 dòng ghi/ngày. Chưa bao gồm nghiệp vụ khác và chi phí bổ sung khi theo dõi tồn. Không dùng ước tính làm cam kết miễn phí. Kiểm tra Workers Analytics và D1 Row Metrics hàng ngày. Hạn mức ngày reset lúc 00:00 UTC tức 07:00 Việt Nam, khác giờ cắt bán hàng 02:00. Khi vượt giới hạn, dịch vụ Free có thể từ chối yêu cầu.

## 7. Chạy lại kiểm thử

```sh
npm ci
npm test
npm run test:backup
npm run build:pages
npx wrangler deploy --dry-run
npx wrangler deploy --config ops/wrangler.toml --dry-run
```

Bộ Node chạy bằng workerd, Miniflare, D1 và R2 local. Lệnh backup test tạo thư mục tạm với hai D1 trong cùng cấu hình Wrangler, không dùng remote. Các kịch bản Python bổ sung đã chạy trên Linux. Hai bài khởi động tiến trình dùng POSIX. Bài Chromium cần Playwright Python, Chromium và Poppler. Có thể đặt biến `CHROME` đến executable nếu không dùng Chromium do Playwright cài.

```sh
python3 tests/stack.py
python3 tests/restart.py
python3 tests/browser.py
```

Đọc `BAO-CAO-KIEM-THU-CLOUDFLARE.md` và thư mục `evidence/`. Các tệp PDF trong đó là phiếu thử với dữ liệu mẫu. Chưa có triển khai thật, thanh toán ngân hàng thật hoặc in nhiệt vật lý.
