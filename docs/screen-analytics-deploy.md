# Thống kê truy cập từng mục — 27/10/2026

## Phạm vi

Đếm lượt mở mục, thời gian ở mục khi App foreground. Tách Shorts, Video, Đã lưu.
API tổng hợp số nhóm đăng nhập/hồ sơ duy nhất, tỷ lệ truy cập, bảng xếp hạng và biểu đồ trên Admin `/thong_ke_app`.
Mỗi lần quay lại mục hoặc mở lại App từ nền tính một lượt mới; render lại hoặc đổi màn hình chi tiết trong cùng mục không tạo lượt mới.
Thời gian ở màn hình không phải thời gian thực sự xem video. Các màn hình đăng nhập/OTP không được ghi nhận.

Gửi mỗi 30 giây và khi xuống nền, tối đa 50 sự kiện/120 giây thời gian trong một batch; timeout 5 giây.
Không lưu offline, không retry batch thất bại, không gửi nội dung hồ sơ, route params, tiêu đề video hoặc số điện thoại trong body.
Logout/chuyển hồ sơ xóa buffer và hủy request cũ ở client trước khi đổi danh tính. Server dùng hồ sơ hiện tại tại lúc nhận request.
Dữ liệu là ước tính: mất mạng, kill App, buffer đầy hoặc hệ điều hành ngưng JS có thể làm thiếu lượt/thời gian; không dùng làm sổ kiểm toán.
Khoảng JS bị treo quá 60 giây bị loại, không cộng nhầm toàn bộ thời gian khóa máy.
Nhóm đăng nhập không đồng nghĩa người thật: nhiều người chung số điện thoại vẫn là một nhóm. Không có số liệu trước ngày triển khai.

## File App cần đồng bộ nếu phát hành từ máy khác

Source trong `D:\aliepenter_git\nhakhoathuyanhapp`:

- `lib/screenAnalytics.ts` (mới)
- `hooks/useScreenAnalytics.ts` (mới)
- `app/_layout.tsx`
- `screens/video/videos.screen.tsx`
- `screens/home/profile/profile.screen.tsx`

Test/tài liệu: `tests/screen-analytics.test.cjs`, `tests/account-switch.test.cjs`, `tests/video-feed.test.cjs`, `docs/screen-analytics-deploy.md`.
Không tải source App lên server PM2. Không đổi package, native, runtime; phát hành OTA được cho bản cài cùng runtime/channel.

## Triển khai theo thứ tự

1. API và Admin được thực hiện trong chat **Admin + Api Mybrace**. Dùng manifest và lệnh trong
   `D:\aliepenter_git\nhakhoathuyanhapi\docs\app-screen-analytics-deploy.md` sau khi chat đó hoàn tất kiểm tra.
   Migration mới: `database/app-screen-analytics.sql`, chạy sau migration thống kê cũ `database/app-activity.sql` nếu chưa có.
   Upload đủ source theo manifest; build API rồi `pm2 restart adminApi`, build Admin rồi `pm2 restart admin`.
2. Kiểm tra App trên máy dev:

```powershell
cd D:\aliepenter_git\nhakhoathuyanhapp
npx tsc --noEmit --pretty false
node --test tests/*.test.cjs
npx expo start --dev-client
```

Nếu Metro đang chạy chỉ cần reload. Dùng dữ liệu **development** trên Admin khi test Metro/preview:
đăng nhập, mở Trang chủ → Lịch hẹn → Shorts → Video → Đã lưu, mỗi mục khoảng 10 giây, chờ tối thiểu 30 giây để gửi.
Kiểm tra số lượt tăng, render/refresh cùng mục không tăng lượt, các tab video tách đúng mục.
Khóa máy một phút rồi mở lại: không cộng thời gian khóa; logout/chuyển hồ sơ và mất mạng không gây lỗi giao diện.
Tài khoản nhân viên không tính vào thống kê bệnh nhân. Thử thêm một nhóm số điện thoại khác để kiểm tra unique và tỷ lệ.

3. Preview nếu có bản cài channel preview tương thích:

```powershell
npx eas-cli update --channel preview --environment preview --platform all --message "Add screen usage analytics"
```

4. Sau khi API/Admin đã deploy và test tích hợp đạt, phát hành production:

```powershell
cd D:\aliepenter_git\nhakhoathuyanhapp
npx eas-cli update --channel production --environment production --platform all --message "Add screen usage analytics"
```

OTA chứa toàn bộ checkout hiện tại, không chỉ các file thống kê. Người dùng mở App có mạng để tải rồi mở lại để áp dụng.
Xem số liệu thật ở chế độ production. Chưa tự deploy, publish OTA hay gửi dữ liệu thử lên API thật.

Kiểm tra local: TypeScript đạt; 42 bài test đạt; bundle Android/iOS xuất thành công. Cần test thiết bị thật với API sau triển khai.
