# EHIS — bản đang dùng và việc tiếp theo

Cập nhật 21/12/2026, chốt mốc bàn giao Android **0.4.28 / code 26** (backend và luồng điều phối giữ nguyên 0.4.27). Đây là trang tra **hiện hành**. [Bắt đầu cho nhóm](START_HERE_DEMO.md) · [Tất cả tài liệu](README.md) · [Lab note](LAB_NOTES.md).

**Mốc bàn giao phần mềm:** source đã đồng bộ GitHub; APK, link tải và QR 0.4.28 đã phát hành. Ngày 21/12 đã tải lại APK để kiểm tra dung lượng/SHA-256, đối chiếu 37 tệp web và 4 QR trên cloud, kiểm tra backend đúng project và từ chối truy cập không đăng nhập. Có thể bàn giao cho nhóm chạy nghiệm thu có kiểm soát; các việc ở mục 4 vẫn cần hoàn tất trước pilot ca thật.

## 1. Phân biệt các bản

| Lớp | Trạng thái xác minh | Cần biết |
| --- | --- | --- |
| Source | `main`: bản Android **0.4.28 / code 26** (`198ec0d`, sửa phần giải thích quyền xem hồ sơ trước khi tạo QR và đồng bộ hướng dẫn nhóm). Luồng điều phối và backend giữ nguyên như 0.4.27 | Push source không tự cập nhật máy đã cài |
| Backend cloud | **0.4.27** (`dpl_7nWRm3yDFC2XZYAVW6VSzenRPkC7`), `cloud:probe` PASS (khớp `apiRevision`/capabilities và từ chối 401) | Vercel Node 22 (`jose@5.9.6`, `api-contract.json`); không có thay đổi backend ở 0.4.28 |
| Web đang bàn giao | **0.4.28** (20/12), đã đối chiếu 37 tệp HTML/JS/CSS + 4 lượt QR khớp byte trên cả 2 tên miền Hosting | Kiểm chứng cloud web/app khớp build |
| Android tải hiện hành | **0.4.28 / code 26**, APK/QR đã xác minh (`103,031,737` byte, SHA-256 `f12da2ea...19b6`) | Đã xác minh cấu trúc APK và đồng bộ QR; chưa cài đè bản 0.4.28 lên điện thoại thật |
| iPhone | Dùng app web qua trình duyệt | Chưa IPA/TestFlight; iOS native hoãn |
| Thiết bị | Đã nghiệm thu trực tiếp **APK 0.4.27 / code 25** trên Samsung S22+ ngày 09/12 (pop-up tiền sử bệnh, FCM mở/Home/đóng app, khoảng cách 40 m / 180 m, cảnh báo người báo rời đi, 0 crash) | Không suy trực tiếp kết quả 0.4.27 sang lượt cài mới APK 0.4.28 |

**Tải:** [Trang APK và QR cố định](https://ehis-next-20261021-hc03.web.app/install) · [APK 0.4.28 đang phục vụ](https://expo.dev/artifacts/eas/hIiBkY8Ws1YJMCEUwyhWH3pFW9x4Ur658HGsvM0HXXA.apk) · [Bằng chứng nghiệm thu S22+ 0.4.27](LAB_NOTES.md#2026-12-09--hoàn-tất-apk-0427--code-25-cài-trực-tiếp-lên-s22-và-nghiệm-thu-thực-tế).

**Mở hệ thống:** [App Patient/TNV](https://ehis-next-20261021-hc03-app.web.app) · [Website/người báo](https://ehis-next-20261021-hc03.web.app) · [Quản trị](https://ehis-next-20261021-hc03.web.app/admin).

**Tài khoản, nhóm duyệt/chưa duyệt, quy trình và bài manual:** chỉ tại [README riêng của nhóm](https://github.com/Hoangcamng03/EHIS-Next-Team-Access/blob/main/README.md). Không tạo bảng tra tài khoản thứ hai.

## 2. Luồng hiện hành

- Patient/TNV chọn vai trò khi đăng ký; đăng nhập mở đúng khu vực đã lưu.
- Bệnh nhân lưu hồ sơ, liên hệ và tạo QR. QR chỉ chứa liên kết thẻ; người báo không đọc được bệnh án. Bệnh nền/dị ứng đã khai báo hiện trên lời mời tới tình nguyện viên, còn họ tên/liên hệ chỉ hiện sau khi nhận ca.
- TNV gửi năng lực → **admin duyệt trực tiếp**. Không cần người giới thiệu. Vùng phục vụ quản lý; GPS và kỹ năng đã xác minh phục vụ điều phối.
- Người báo xác nhận ở cạnh bệnh nhân hoặc ghim/địa chỉ được xác nhận từ xa → gửi → backend xác nhận → bảng hỏi → cùng ca cập nhật.
- Một tình nguyện viên phụ trách một ca. Không thể tiếp tục → mời người thay → người thay xác nhận mới chuyển quyền. Sau khi báo **Đã đến nơi**, ca tự hoàn tất nếu còn mở sau 30 phút; không tự chuyển người phụ trách chỉ vì trễ.
- Tóm tắt lịch sử chỉ chủ hồ sơ/người thực sự từng phụ trách được đọc, tối đa 30 ngày sau đóng; không đưa số người báo hoặc tọa độ vào lịch sử.

## 3. Đã kiểm ở đâu?

- [Lab note 21/12](LAB_NOTES.md): kiểm tra lại bản phát hành 0.4.28 đang phục vụ; chỉ cập nhật tài liệu bàn giao, không tạo APK/OTA mới và không thay logic app/backend. Chưa kiểm tra cài APK 0.4.28 trên điện thoại trong lượt này.
- [Lab note 09/12](LAB_NOTES.md): source 0.4.27 qua `npm run check`, `npm run test:product` (16/16 bài giao diện) và `npm run test:integration`; backend, Hosting, APK và QR được đối chiếu sau triển khai.
- APK 0.4.27 cài trực tiếp trên một Samsung S22+: ca khi mở app, bấm Home và vuốt đóng đều nhận thông báo; đã kiểm cảnh báo bệnh nền/dị ứng, khoảng cách tới điểm đặt và hoàn tất ca. Ghi nhận 0 crash trong phiên đó. Đây là dữ liệu hư cấu, một thiết bị và thời gian thử hữu hạn.
- [Bằng chứng cloud 11/11](testing/verification/CLOUD_UAT_2026_11_11.md) và [rà soát phần mềm 24/11](testing/verification/SYSTEM_REVIEW_2026_11_24.md) là các mốc lịch sử; không dùng chúng để suy kết quả cho bản APK 0.4.27.

## 4. Việc còn mở trước pilot

1. Lặp lại luồng trên ít nhất hai Android độc lập, Wi-Fi và mạng di động: GPS khi di chuyển, chuông khi khóa màn hình, vuốt đóng, nhiều ca cùng lúc, chuyển ca và mất mạng. Bản 0.4.27 mới có bằng chứng trực tiếp trên một S22+.
2. Chờ đủ 30 phút sau mốc **Đã đến nơi** để xác nhận tự hoàn tất trên cloud; hiện chỉ có unit/integration test và triển khai backend, chưa có lượt chờ thực tế đủ 30 phút.
3. Trước ca thật cần tổ chức y tế xác minh năng lực tình nguyện viên, đầu mối trực và quy trình cho ca không ai nhận hoặc bàn giao thất bại.
4. Theo dõi lịch bảo trì, tồn đọng thông báo, quota miễn phí và App Check trong thời gian dài; chưa có bằng chứng SLA liên tục trên hạ tầng hiện tại.

**Phạm vi hiện tại:** nghiệm thu/diễn tập có kiểm soát. Chưa đủ bằng chứng tiếp nhận cấp cứu thật. Vị trí điều phối chỉ được coi là mới tối đa 5 phút; bản đồ/ETA tham khảo, không có traffic/voice. Hạ tầng miễn phí chưa có cam kết thời gian hoạt động cho dịch vụ khẩn cấp.

Lịch sử chi tiết giữ tại [lab note](LAB_NOTES.md) và [STATUS của snapshot trước](https://github.com/Hoangcamng03/EHIS-Next/blob/7b3acfa4284b0b165031828b17533b63fe0d8d44/docs/STATUS.md). Không dùng hướng dẫn người giới thiệu hoặc APK cũ làm quy trình hiện hành.
