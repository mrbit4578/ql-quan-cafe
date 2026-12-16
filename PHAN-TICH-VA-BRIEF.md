# PHÂN TÍCH FILE Quan_ly_quan_Cafe.xlsm → WEB ONLINE

## 1. Tổng quan
- File Excel macro (VBA + Ribbon tùy biến "QUẢN LÝ QUÁN ĂN"), 9 sheet, chỉ **Main** hiện, 8 sheet còn lại veryHidden.
- Hầu như **không có công thức** (duy nhất `Total!E33=SUM(E5:E32)`); toàn bộ logic nằm trong VBA (~2.700 dòng, 25 module/form/class).
- Quán mẫu: CÀ PHÊ THU XƯA, Cần Thơ (sheet Setting).

## 2. Phân loại dữ liệu

### Dữ liệu gốc (master data)
| Sheet | Nội dung |
|---|---|
| Price | Bảng giá 51 món, 5 nhóm (Cafe 11, Nước có ga 5, Nước ép 15, Nước ngọt 6, Sinh tố 14); cột Nhóm/Tên món/ĐVT/Đơn giá. Có món trùng tên khác giá (Nước cam 15k/18k, Sinh tố bơ 18k/15k...) — cần làm sạch khi seed |
| Setting | Tên quán, địa chỉ, điện thoại, email |
| Main | Sơ đồ bàn dạng Shape: 3 khu vực (Defined Name Vung1/2/3, hỗ trợ tối đa 10): Phòng thường A1–A12, Phòng VIP B1–B8, Phòng Salon 1–8; trang trí cửa vào/thu ngân |

### Dữ liệu nhập (transactional, đang phục vụ)
| Sheet | Nội dung |
|---|---|
| Input | Món đang phục vụ chưa thanh toán: Số phiếu, Ngày bán (giờ vào), Bàn (mã Shape), Nhóm, Món, SL, ĐVT, Đơn giá. Hiện trống (chỉ header) |

### Dữ liệu hệ thống xử lý
- Trạng thái bàn lưu ngay trên Shape: màu (trống/đang phục vụ/đã tính tiền — `SetState`), số phiếu ở `Shape.Title`, giờ vào–ra ở `Shape.AlternativeText`.
- Ribbon callbacks (`sCallbacks`), menu chuột phải trên bàn (`sCreate_Menu`: gọi món, sửa món, chuyển bàn `Move_Tables`, thanh toán), form gọi món theo nhóm (`FrmMoreDishes`, nút món tự sinh từ Price), form thanh toán (`FrmPay`: tiền khách đưa/thối lại `KhachTinh_Bill`), form thêm khu vực (`FrmAddarea`), chế độ sửa sơ đồ bàn (Design toggle).
- `Add_Bill`: dựng phiếu từ Input theo bàn → sheet Bill. `ThanhToan` + `Add_History`: chuyển dòng của bàn từ Input sang History_Input, tính thành tiền, xóa khỏi Input, reset bàn.

### Dữ liệu báo cáo
| Sheet | Nội dung |
|---|---|
| History_Input | Lịch sử đã bán: Số phiếu, Giờ vào, Giờ ra, Bàn, Nhóm, Món, SL, ĐVT, Đơn giá, Thành tiền. **Hiện trống** (chỉ header, 258 dòng định dạng) |
| Bill | Mẫu phiếu thanh toán in (dữ liệu mẫu 28/03/2020, tổng 227.000) |
| Total | Tổng hợp doanh thu theo món trong kỳ (`Total_DoanhThu`: hôm nay/tuần/tháng/kỳ chọn) — dữ liệu mẫu 03/2020 |
| DataChart + ShowChart | Dữ liệu biểu đồ (`Get_Data` trong sChart: theo tháng/tuần/ngày, theo thứ, theo món) + 3 chart |

## 3. Luồng nghiệp vụ
1. Chọn khu vực trên Ribbon → sơ đồ bàn. Click bàn trống → gọi món (chọn nhóm → món → SL), ghi vào Input, bàn đổi màu + gắn số phiếu/giờ vào.
2. Click bàn đang phục vụ → thêm/sửa món, chuyển bàn, xem phiếu tạm (Bill), thanh toán (FrmPay: nhập tiền khách đưa, tính thối).
3. Thanh toán xong → dòng chuyển sang History_Input, bàn trống lại.
4. Báo cáo: doanh thu ngày/tuần/tháng/kỳ; biểu đồ theo thời gian/thứ/món; sửa bảng giá, thông tin quán, sơ đồ bàn.

## 4. Điểm yếu của file gốc (web phải sửa)
- Không người dùng/phân quyền, không khóa dữ liệu, sửa trực tiếp sheet ẩn là hỏng.
- Trạng thái bàn gắn vào Shape — dễ mất khi sửa sơ đồ; số phiếu không có bộ đếm an toàn.
- Món trùng tên khác giá; giá sửa hồi tố không lưu lịch sử (History có lưu đơn giá tại thời điểm bán — giữ nguyên nguyên tắc này).
- Không tồn kho, không giảm giá/VAT, không nhiều chi nhánh, không đồng bộ nhiều máy.

## 5. Đề xuất kiến trúc web (0 đô, bền)
- Theo mẫu TAP-WEB đã chạy thật: Node thuần zero-dependency + Postgres Supabase Singapore + Vercel; đăng nhập, phân quyền admin/thu ngân/phục vụ.
- Bảng: settings, areas, tables, menu_groups, menu_items, orders (số phiếu, bàn, giờ vào/ra, trạng thái, tổng, tiền khách đưa/thối), order_items (snapshot tên món/ĐVT/đơn giá), payments.
- Màn hình: sơ đồ bàn theo khu vực (màu trạng thái, realtime polling), gọi món theo nhóm, phiếu tạm/in bill (khổ 80mm), thanh toán, chuyển/gộp bàn, quản trị menu/giá/khu vực/bàn/thông tin quán, báo cáo doanh thu ngày/tuần/tháng/kỳ + biểu đồ theo món/thứ.
- Seed từ `data/seed.sample.json` (51 món + 3 khu vực/28 bàn + thông tin quán mẫu).
- Sao lưu tự động, nhật ký thao tác, chống ghi đè bằng version như TAP-WEB.

## 6. Bổ sung sau phản biện ml.ai (Opus 5.5R, 16/12/2026) — BẮT BUỘC
- Vòng đời phiếu: OPEN → PAID → VOID/REFUNDED bằng bản ghi đảo, không xóa/sửa phiếu đã trả; hủy món giữ dòng gốc + lý do/người/giờ; phiếu tạm ≠ hóa đơn ≠ in lại (ghi "BẢN IN LẠI", đếm lần in).
- Ca làm việc: mở ca tiền đầu, thu/chi tiền mặt, chốt ca đếm tiền + chênh lệch, khóa ca; phiếu/thanh toán gắn shift_id.
- Thanh toán nhiều lần/nhiều phương thức (tiền mặt + chuyển khoản), tiền khách đưa/thối do server tính, bản ghi bất biến, chống trùng bằng idempotency key.
- Giảm giá cấp phiếu có lý do + trần theo vai trò; giá đã gồm VAT hay chưa + snapshot thuế từng dòng.
- Ngày kinh doanh có giờ cắt (mặc định 02:00, Asia/Ho_Chi_Minh); doanh thu ghi nhận khi thanh toán, nhóm theo business_date.
- Trạng thái bàn suy ra từ phiếu đang mở, không lưu trường trạng thái; unique index 1 phiếu mở/bàn; chuyển/gộp bàn trong transaction khóa cả hai bàn, phiếu nguồn MERGED trỏ phiếu chính.
- Số phiếu: bộ đếm nguyên tử theo ngày trong cùng transaction, cấm MAX+1 từ client.
- Mọi mutation qua hàm Postgres RPC transaction (khóa dòng, kiểm trạng thái, server tính tổng) + version chống ghi đè + idempotency chống gửi lại; client không gửi giá/tổng/giờ.
- Phân quyền ép ở DB (RLS), không dùng service-role cho request thường; audit_log append-only: hủy, giảm giá, chuyển/gộp, sửa giá/menu, hoàn tiền, mở/chốt ca, in lại.
- Tiền nguyên VND; snapshot món (mã, tên, nhóm, ĐVT, giá, thuế) trong order_items.
- Seed: giữ đủ 51 món/5 nhóm, món trùng tên khác giá giữ riêng mã ổn định + nhãn phân biệt, không tự gộp, seed chạy lại không trùng.
- Xuất CSV UTF-8 BOM chống formula injection; sao lưu dump DB ngoài Supabase + thử khôi phục; lưu ý Vercel Hobby hạn chế thương mại, Supabase free có thể pause, mất mạng là không bán được (phiếu giấy dự phòng).
- Test chấp nhận: 2 máy mở cùng bàn chỉ 1 phiếu; thêm món đua thanh toán; gửi lại cùng idempotency không trùng; đổi giá không đổi phiếu cũ; hủy món cần quyền+lý do; số phiếu duy nhất + giờ cắt ngày; chuyển/gộp nguyên tử; chốt ca đúng tiền; phân quyền 401/403; báo cáo khớp thanh toán; seed đúng 51/28; khôi phục sao lưu; in bill 80mm tiếng Việt.
