# Phát hành EHIS — dành cho người phụ trách

## 1. Xác định phiên bản và phạm vi

Xem [STATUS](../STATUS.md) và [LAB_NOTES](../LAB_NOTES.md) để lấy mốc đang bàn giao; không suy ra phiên bản từ lịch sử build. Android 0.4.28 / code 26 đã phát hành ngày 20/12/2026, APK và web/QR được đối chiếu lại ngày 21/12. Nghiệm thu máy thật gần nhất là 0.4.27 / code 25 trên một Samsung S22+; cần cài và thử riêng bản 0.4.28.

Phát hành Android diễn tập theo thứ tự kiểm tra source → tăng phiên bản và `versionCode` → commit → build APK → xác minh APK → tạo QR từ đúng link APK → deploy trang cài → kiểm tra cloud → cài và thử trên từng máy. Không suy việc cập nhật source là điện thoại đã cập nhật. Không dùng `release:preview` như bước mặc định vì helper có thể phát hành OTA ngoài phạm vi APK/QR.

Nếu chỉ sửa nội dung tài liệu, không cần build lại. Nếu sửa câu hiển thị trong app, phải có bản cài mới hoặc ghi rõ thay đổi chưa phát hành. Android APK không cài được trên iPhone; iPhone hiện dùng bản web.

## 2. Trước khi gửi bản build

- Đúng project trial ehis-next-20261021-hc03, cấu hình cloud và môi trường preview; không dùng Emulator hoặc project cũ.
- Source được review/commit sạch, version và Android versionCode phù hợp. Đọc [quy trình sửa lỗi](../testing/BUG_FIX_WORKFLOW.md), [local](../development/LOCAL_DEVELOPMENT.md), [cloud](CLOUD_TRIAL.md) và README module.
- Chạy kiểm tra phù hợp, build frontend/web/Android JS, UI và cloud bằng dữ liệu giả; ghi riêng kết quả. Secrets/keystore không vào GitHub public.

## 3. Tạo APK diễn tập

Người triển khai đã có CLI/quyền vận hành mới dùng các lệnh từ thư mục gốc repo:

```powershell
npm run check
npm run test:integration
node scripts/build-trial-android.cjs start
node scripts/build-trial-android.cjs status
```

Script kiểm tra source/version và gửi build preview; không tự cài lên máy. Chỉ sau trạng thái FINISHED khớp source/version mới chạy:

```powershell
node scripts/verify-trial-apk.cjs
```

Verifier kiểm tra cấu trúc, package/version, cấu hình cloud, WAV/quyền và SHA-256; sau khi đạt, tự cập nhật link tải và QR qua `publish-android-download.cjs`. Một nguồn QR duy nhất ở `frontend/web/public` (PNG/SVG), mã trỏ thẳng đến APK vừa xác minh. Không phải nghiệm thu chữ ký/Play Protect/phần cứng hoặc quét QR trên máy. Chưa FINISHED thì chỉ cung cấp link tiến độ, không gắn APK cũ dưới tên mới.

## 4. Phát hành web và trang tải

Link trong `frontend/web/src/config/releases.json` và QR phải cùng được verifier cập nhật từ artifact đã xác minh; không sửa URL bằng tay rồi quên QR. Build lại đúng artifact cloud, deploy theo [CLOUD_TRIAL](CLOUD_TRIAL.md) và đối chiếu bằng scripts/verify-cloud-artifacts.cjs. Kiểm tra ảnh QR remote khớp SHA-256 trong cấu hình. Mỗi lần gửi bản mới cho nhóm phải kèm link tải và QR. Backend/index/Rules chỉ triển khai khi có thay đổi tương ứng đã kiểm tra, không thay quyền/billing như bước mặc định.

Ghi commit, link build/APK, versionCode, hash, frontend/web/backend, kiểm tra và phần chưa đạt vào lab note. Cập nhật STATUS một lần theo bằng chứng, các trang khác dẫn về đó. Thao tác sửa tài liệu đơn thuần không cần build APK/deploy lại.

## 5. Người dùng cài và nghiệm thu

Nhóm thực hiện [ANDROID_TRIAL](ANDROID_TRIAL.md) và [ACCEPTANCE_FLOW](../testing/ACCEPTANCE_FLOW.md). Chỉ đánh dấu máy đã cập nhật sau khi người thử xác nhận phiên bản. Không reload/đổi bản giữa ca. Cài/apply thành công, loa/rung/GPS và nhận nền là các mốc khác nhau.

## 6. Khi lỗi hoặc cần quay lui

Giữ bản đã biết tốt và bằng chứng. Chưa phát hành xong thì ghi incomplete; ghi rõ phần nào đã lên cloud. Đánh giá tương thích API/schema trước khi quay lui; không xóa dữ liệu hay tắt Rules. OTA cần phê duyệt riêng và phải đúng runtime; không dùng để thay native binary hoặc né bước thử thiết bị.

Các mốc APK/OTA và lệnh cũ được giữ nguyên trong [MOBILE_RELEASES_HISTORY](https://github.com/Hoangcamng03/EHIS-Next/blob/f921d33/docs/MOBILE_RELEASES_HISTORY.md); không dùng lịch sử như chỉ thị phát hành hiện tại.
