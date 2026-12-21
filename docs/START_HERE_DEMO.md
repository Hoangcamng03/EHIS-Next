# EHIS — thành viên mới bắt đầu từ đây

Cập nhật nội dung 21/12/2026: bản bàn giao Android 0.4.28 / code 26 đã có APK và QR; nghiệm thu máy thật gần nhất là 0.4.27 trên S22+ ngày 09/12. Dành cho cả thành viên chưa rành lập trình. [Trang link chung của nhóm](demo/TEAM_LINKS.md) · [Danh mục đầy đủ theo tám nhóm](README.md) · [Tra phiên bản](STATUS.md).

**Thứ tự đọc trang này:** [1. Mục tiêu](#muc-tieu) → [2. Hiểu hệ thống](#he-thong) → [3. Chuẩn bị](#chuan-bi) → [4. Chạy demo](#chay-demo) → [5. Kiểm tra](#kiem-tra) → [6. Làm tiếp](#lam-tiep).

<a id="muc-tieu"></a>

## 1. Mục tiêu và phiên bản

Trang này giúp bạn biết hệ thống gồm gì, lấy đúng tài khoản, chuẩn bị thiết bị và phối hợp demo. Đây là diễn tập phần mềm với dữ liệu giả để trình thầy/lớp; chưa tiếp nhận cấp cứu thật.

Tra [STATUS](STATUS.md) trước khi bắt đầu: ghi riêng source, web/backend đã deploy, APK đã build và phần nhóm cần thử máy. Có tài liệu hoặc ảnh phiên bản mới không có nghĩa app đang cài đã có các nút mới. Đăng xuất nằm trong Tài khoản và cài đặt; kết thúc ca dùng nút Hoàn tất ca hỗ trợ.

<a id="he-thong"></a>

## 2. Hiểu hệ thống trước khi bấm

### 2.1. Các phần và nơi mở

| Phần | Ai dùng | Mở ở đâu |
| --- | --- | --- |
| Một app, hai khu vực | Bệnh nhân và TNV | [App web](https://ehis-next-20261021-hc03-app.web.app) hoặc [trang cài APK Android](https://ehis-next-20261021-hc03.web.app/install) |
| Web báo hỗ trợ | Người qua đường | Quét QR của Patient hoặc mở link QR trong bảng riêng tư; không đăng nhập |
| Web quản trị | Người phụ trách duyệt TNV | [Trang quản trị](https://ehis-next-20261021-hc03.web.app/admin) |
| Bảng đăng nhập | Chủ dự án và người được cấp quyền | [Repo riêng tư](https://github.com/Hoangcamng03/EHIS-Next-Team-Access/blob/main/README.md), bảng tài khoản và kiểm thử duy nhất |

### 2.2. Luồng hoạt động

```mermaid
flowchart LR
  P[Bệnh nhân lưu hồ sơ và có QR] --> R[Người báo mở QR và xác nhận vị trí]
  V[TNV đã duyệt bật sẵn sàng trước] --> S[Backend chọn TNV phù hợp]
  R -->|Bấm gửi| S
  S --> A[Web xác nhận đã gửi rồi mở bảng hỏi]
  S --> N[TNV nhận cảnh báo]
  A --> B[Bổ sung quan sát và phone tùy chọn]
  B --> N
  N --> C[Một TNV nhận ca và xem thông tin được phép]
  C --> E[TNV xác nhận lên đường và giờ dự kiến]
  E --> M[Bản đồ rồi xác nhận đến và kết thúc]
```

- **Đã gửi** nghĩa là máy chủ đã nhận, chưa có nghĩa TNV đã nhận hoặc đã đến.
- **Đang lên đường** do TNV xác nhận, không bảo đảm giờ đến. Khi người báo gửi bổ sung, app TNV hiện số bản mới; xác nhận app tải không đồng nghĩa con người đã đọc. [Giải thích tiến độ/câu trả lời](operations/REPORT_UPDATES_AND_ARRIVAL.md).
- QR không chứa bệnh án hay vị trí trực tiếp. Điểm hỗ trợ lấy từ thiết bị người báo khi họ xác nhận đang cạnh bệnh nhân.
- Người báo không xem hồ sơ y tế. Tình nguyện viên được mời thấy bệnh nền và dị ứng tự khai; chỉ người nhận ca mới xem họ tên và liên hệ khẩn cấp. Trên điện thoại khóa, thông báo chỉ hiện nội dung chung.
- Hai TNV tranh một ca: chỉ một người được nhận. Không dùng chung một tài khoản cho hai người để thử tranh ca.

### 2.3. Nền tảng dùng để làm gì?

| Tên | Ý nghĩa trong dự án |
| --- | --- |
| GitHub | Lưu source, hướng dẫn, Issue và lab note; không phải nơi app lưu bệnh án |
| Expo/EAS | Công cụ phát triển/đóng gói APK; người chạy APK độc lập không cần Expo Go |
| Vercel | Chạy backend xử lý yêu cầu và kiểm tra quyền |
| Firebase | Xác thực đăng nhập, Firestore lưu dữ liệu và Hosting phục vụ web |

Người demo chỉ cần app/web và tài khoản được cấp, không cần quyền Vercel/Firebase/Expo.

<a id="chuan-bi"></a>

## 3. Chuẩn bị tài khoản và thiết bị

### 3.1. Lấy đúng tài khoản

**[Mở bảng tài khoản, quy trình và trường hợp kiểm thử duy nhất](https://github.com/Hoangcamng03/EHIS-Next-Team-Access/blob/main/README.md)**. Chọn đúng nhóm bệnh nhân, tình nguyện viên đã duyệt hoặc chờ duyệt, và quản trị. Quản trị duyệt trực tiếp; không có bước người giới thiệu.

Trạng thái được đối chiếu trong bảng riêng; sau khi nhóm duyệt tài khoản hoặc thay dữ liệu, cập nhật ngay tại đó. Email/mật khẩu nằm trong repo riêng tư, không có ở trang public này. Tài khoản GitHub để đọc tài liệu khác tài khoản EHIS để đăng nhập app.

**Nếu thành viên gặp 404 ở repo mật khẩu:** hiện repo chỉ chủ dự án có quyền. Chủ dự án có thể trực tiếp phân/điền tài khoản trong buổi thử; nếu muốn thành viên tự xem, chủ repo tự mời đúng GitHub username qua Settings → Collaborators → Add people, rồi thành viên chấp nhận lời mời. Repo cá nhân cấp quyền collaborator có cả quyền sửa nội dung; chủ dự án cần chọn người phù hợp. Không bật public hoặc dùng chung tài khoản GitHub của chủ repo. Đây là hướng dẫn, chưa tự mời ai. [Nguồn GitHub về lời mời](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/inviting-collaborators-to-a-personal-repository), [phạm vi quyền collaborator](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository).

Email `.test` là giả, không nhận thư Quên mật khẩu/xác minh. Tài khoản local/Emulator không dùng được trên cloud/APK. [Chi tiết bộ tài khoản](https://github.com/Hoangcamng03/EHIS-Next-Team-Access/blob/main/README.md).

### 3.2. Kiểm tra thiết bị trước buổi thử

- Internet, một laptop và từ hai Android. Dùng bản HTTPS cloud; không nhập localhost trên điện thoại, không cần chạy PowerShell/Expo Go hoặc cài Firebase để tham gia demo.
- Nếu cài APK: tải ở trang cài trên, kiểm tra số phiên bản trong app. Bản 0.4.27 đã được thử trên một Samsung S22+; mỗi thiết bị khác vẫn cần kiểm tra cài đặt, GPS và thông báo riêng. Nếu bị chặn, ghi cảnh báo; không tắt Play Protect để bỏ qua cảnh báo.
- Bật dịch vụ vị trí và cho phép vị trí cho app/trình duyệt khi được hỏi. Tình nguyện viên thử chuông trước. Bản 0.4.27 đã nhận thông báo khi mở, bấm Home và vuốt đóng trên S22+; không suy kết quả này cho mọi máy Android.
- Các bên đứng gần nhau trong khu thử, ngồi đủ xa để nghe thiết bị nào reo. Người báo phải đứng cạnh bệnh nhân giả; không lái xe khi thao tác.
- Chỉ dữ liệu giả, không đưa mật khẩu, số liên lạc thật hay vị trí chính xác vào ảnh/slide public. Một người quan sát và ghi kết quả, không phải cả bốn người cùng bấm.

**Checkpoint:** mọi người mở đúng địa chỉ, được phân đúng tài khoản, biết ai ra hiệu gửi/nhận/kết thúc và mở được [runbook](https://github.com/Hoangcamng03/EHIS-Next-Team-Access/blob/main/README.md).

<a id="chay-demo"></a>

## 4. Phân vai và chạy một vòng hoàn chỉnh

1. Mở [quy trình và trường hợp kiểm thử](https://github.com/Hoangcamng03/EHIS-Next-Team-Access/blob/main/README.md), phân rõ người đóng Patient, người báo, TNV và người quan sát. Nếu chỉ hai Android, dùng cách bố trí laptop đã ghi trong runbook.
2. Kiểm tra bệnh nhân có QR; tình nguyện viên đúng tài khoản, được duyệt, thử chuông và bật sẵn sàng **trước khi người báo gửi**.
3. Người báo quét QR, xác nhận đang cạnh bệnh nhân giả và gửi. Chỉ chuyển sang bảng hỏi sau khi backend xác nhận; phone là tùy chọn.
4. Tình nguyện viên nhận cảnh báo, xem bệnh nền/dị ứng tự khai, bấm nhận ca, xem bản đồ và hồ sơ chi tiết, xác nhận lên đường, đến nơi rồi kết thúc. Nếu đã báo đến nơi mà quên kết thúc, hệ thống tự hoàn tất sau 30 phút; kiểm tra trạng thái thực tế trước khi mở ca khác.
5. Người quan sát đối chiếu trạng thái giữa các màn; kết thúc ca rồi tắt sẵn sàng. Không xóa dữ liệu dùng chung để tự đặt lại buổi demo.

**Checkpoint:** ca đi từ gửi → nhận → đến → kết thúc; các bên thấy cùng kết quả, không còn ca thử đang hoạt động. Runbook có từng thao tác và kết quả cần thấy.

<a id="kiem-tra"></a>

## 5. Khi có lỗi và cách ghi kết quả

- Gặp lỗi: tra [DEMO_TROUBLESHOOTING](demo/DEMO_TROUBLESHOOTING.md) theo triệu chứng. Ghi bước, bản app, thiết bị/mạng, kết quả mong đợi và thực tế; tránh mật khẩu, QR hoặc dữ liệu riêng trong ảnh public.
- Chạy nhiều tình huống: dùng [ACCEPTANCE_FLOW](testing/ACCEPTANCE_FLOW.md) và [TEST_SCENARIOS](testing/TEST_SCENARIOS.md). Chưa thực hiện thì ghi **Chưa thử**, không tự đánh dấu Đạt.
- Thành viên sửa code theo [BUG_FIX_WORKFLOW](testing/BUG_FIX_WORKFLOW.md); mọi phiên thay đổi ghi [LAB_NOTES](LAB_NOTES.md). Kết quả phần mềm và nghiệm thu điện thoại được ghi riêng.

<a id="lam-tiep"></a>

## 6. Sau buổi demo, đọc phần nào tiếp?

| Mục tiêu | Tài liệu tiếp theo |
| --- | --- |
| Tiếp quản code | [REPO_MAP](architecture/REPO_MAP.md) → [LOCAL_DEVELOPMENT](development/LOCAL_DEVELOPMENT.md) → [TEAM](development/TEAM.md) → [CONTRIBUTING](../CONTRIBUTING.md) |
| Cài và thử Android | [PHONE_INSTALL_AND_LAUNCH](operations/PHONE_INSTALL_AND_LAUNCH.md) → [ANDROID_TRIAL](operations/ANDROID_TRIAL.md) |
| Chuẩn bị trình thầy/báo cáo | [MIDTERM_DEMO](planning/MIDTERM_DEMO.md) |
| Tra tài liệu theo công việc | [Danh mục tám nhóm](README.md) |
