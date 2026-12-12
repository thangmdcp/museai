# Muse Studio Mac

Bản macOS Apple Silicon chuyển từ gói Muse Studio 1.2.0 do người dùng cung cấp. Giao diện HTML/CSS/JavaScript chạy trong WKWebView của Tauri 2; server, hàng đợi, CDP, lưu dữ liệu và tải file chạy bằng Rust. **App phát hành không cần Node.js hoặc Electron.** Gói Windows gốc không bị thay đổi.

## Chạy app

Mở `dist/Muse Studio Mac.app`. Có thể chép `.app` vào Applications. Cần macOS 13 trở lên, Mac Apple Silicon và Google Chrome trong Applications. Bản hiện tại ký ad hoc để dùng cục bộ; chưa ký Developer ID/notarize để phân phối.

1. Vào **Ních Muse.ai → Mở Chrome đăng nhập**, đăng nhập trong profile riêng. Hoặc nhập cookie Muse.ai có sẵn.
2. Thêm prompt/ảnh tham chiếu trong **Sản xuất hàng loạt**; từng dòng chọn **Ảnh** hoặc **Video**. Mặc định hai tác vụ đồng thời, mỗi tài khoản một tác vụ.
3. Chọn file trong **Thư viện Media** để xem/tải/xuất. Video dài yêu cầu Muse tạo các clip rồi ghép bằng công cụ trong workspace của Muse; app chỉ báo thành công khi tìm được video đạt ít nhất 90% thời lượng yêu cầu.
4. **Nhật ký & Tiến trình** có nút dừng tác vụ. Dừng theo dõi không hủy được một yêu cầu đã được server Muse chấp nhận; kiểm tra thread trước khi tạo lại.

Khi chờ Muse, app hiển thị trạng thái và thời gian đã chờ, không tự tăng phần trăm lên 97%. Tích chọn sản phẩm để hiện **Kiểm tra lại (n)** cạnh **Chọn tất cả**. Nút này chỉ lấy kết quả từ thread đã gửi của các tác vụ lỗi đủ điều kiện; không gửi prompt hoặc lời nhắc mới. Với lịch sử đã bị bản cũ xóa, cần bổ sung URL thread tương ứng trong hộp tổng hợp; có thể bỏ chọn dòng thiếu thông tin. Lịch sử tác vụ được giữ đến khi xóa thủ công.

Studio giữ danh sách, lựa chọn, bộ lọc và nội dung đang nhập khi chuyển sang tab khác. Danh sách chỉ tải một lần trong phiên app; lần tải đầu có trạng thái riêng, lỗi tải có nút thử lại và không tự tạo sản phẩm mẫu. Thư viện KOL/cấu hình liên quan được cập nhật khi quay lại Studio.

KOL và Kho video giữ lưới sau lần mở đầu tiên, cùng nội dung tìm kiếm, mật độ và vị trí cuộn riêng. Dữ liệu dùng chung trong phiên; cập nhật nền giữ danh sách hiện tại, không hiện trạng thái rỗng tạm thời. Thumbnail giữ URL còn hạn qua các lần kiểm tra; URL gần hết hạn hoặc lỗi được làm mới. Rời Kho video sẽ đóng trình xem và dừng phát.

### Kịch bản AI và nhóm diễn viên

Bấm **Tạo video** trong Studio: app tự chuẩn bị kịch bản bằng AI Muse nếu chưa có bản phù hợp, kiểm tra rồi mới render. AI đọc tên, mô tả đã lọc, thuộc tính và tối đa 3 ảnh sản phẩm; ảnh KOL dành cho bước tạo video. Ngách Shopee có thể sai, AI xác định lại cách dùng/bối cảnh. 11 phong cách là định hướng, không còn chỉ điền câu template.

Icon **✨ Kịch bản AI** cạnh **Gán KOL** cho xem loại sản phẩm, lợi ích, 3 hook, demo, thoại và nhịp cảnh. Sửa lời hoặc chọn hook rồi bấm **Cập nhật xem trước** chỉ biên dịch tại máy; **Áp dụng** lưu cho các dòng đạt. **Viết lại bằng AI** gọi lượt viết mới. **Dùng mẫu có sẵn** là chế độ thủ công, luôn ghi rõ nguồn; AI lỗi không tự chuyển về mẫu. Nội dung tự viết được giữ. Đổi ảnh/cấu hình liên quan cần chuẩn bị lại; các bản AI hợp lệ và bản đã sửa được dùng lại khi đầu vào không đổi.

Các yêu cầu cùng sản phẩm được gom tối đa 5 biến thể/lượt viết và lưu phân tích/kịch bản vào `creative-cache/`. Công việc điều phối không giữ khóa tài khoản khi đợi bước chat hoặc video. Với một tài khoản Muse, bước viết dùng chung hàng đợi với render nên lần đầu có thêm thời gian chờ; dùng lại kết quả và sửa tại máy không cần viết lại. Các bước và thời gian thực được lưu cùng liên kết công việc con. Yêu cầu đã gửi nhưng gián đoạn giữ thread; app không tự gửi lại. AI trả sai cấu trúc được yêu cầu sửa tối đa một lần, dòng vẫn lỗi dừng trước render, các dòng đạt tiếp tục.

Giữ mọi KOL tham chiếu; bổ sung bạn diễn để phối hợp thao tác, người nền không nói. Kho/xưởng tự động có nhóm làm việc, khoảng 3 người nền và 10 món cùng mẫu; có mật độ tùy chỉnh. Một SKU với nhiều món/carton cùng mẫu, không trộn các biến thể sản phẩm. POV không lộ mặt, ASMR không thoại. Bối cảnh người dùng nhập được giữ. Muse gốc giữ hội thoại gốc; TTS đọc cùng nội dung đã duyệt.

Thời lượng là mục tiêu gần đúng: giữ toàn bộ video dài hơn, nhận từ 90% mục tiêu (30s: từ 27s; 40s: từ 36s). Không cắt phần dư hoặc tăng tốc. Mặc định giữ thời lượng đã chọn, ~15s là tùy chọn riêng. Luồng AI hiện hỗ trợ tiếng Việt; ngôn ngữ khác dùng luồng hiện có. Bản kịch bản/task cũ vẫn đọc được, tác vụ đã gửi giữ request cũ.

API cục bộ: `/admin/creative/prepare` chuẩn bị lô, `/admin/creative/generate` chuẩn bị rồi tạo, trả kết quả nhận việc theo từng dòng; theo dõi/hủy qua API tasks. `/admin/generate` nhận `autoCreative: true` cho video. `/admin/creative/compile` kiểm tra/biên dịch chỉnh sửa tại máy; `/admin/creative/plan` giữ chức năng mẫu thủ công.

Máy cần `ffprobe` (đi kèm FFmpeg) để xác minh file tải về có luồng video và đạt ít nhất 90% thời lượng yêu cầu. App không báo hoàn tất nếu chỉ nhận ảnh poster hoặc clip quá ngắn. Chrome của tool dùng bảo vệ web và cô lập trang mặc định.

Đóng cửa sổ chỉ ẩn app. **Cmd+Q** thoát app và đóng các Chrome của tool; có xác nhận nếu còn tác vụ. **Chrome: BẬT** hiện cửa sổ; **Chrome: TẮT · Chạy ẩn** ẩn cửa sổ nhưng tiếp tục chạy tác vụ/tiện ích. Tạo video, mở thêm tab tự động, kiểm tra IP và nhận lại phiên sau khi khởi động không tự bật cửa sổ. **Đăng nhập Chrome**, **Mở Chrome** và **Cài Urban** là thao tác hiện cửa sổ chủ động và chuyển công tắc sang BẬT. Khi chưa mở Chrome, bấm công tắc để mở tài khoản duy nhất hoặc chọn tài khoản. Chrome mở thủ công được giữ đến khi đóng bằng nút **Đóng Chrome** hoặc thoát app; Chrome chỉ phục vụ tác vụ tự động vẫn được dọn khi nhàn rỗi theo cấu hình.

### Urban VPN theo tài khoản

Vào **Tài khoản**, chọn **Urban VPN**, bấm **Cài Urban** để mở Chrome Web Store trong profile riêng của tài khoản. Tự cài và ghim Urban VPN Proxy, chọn **United States** rồi kết nối. **Kiểm tra IP Chrome** đọc IP/quốc gia từ một tab tạm của chính Chrome, kèm giờ kiểm tra; kết quả không phải cam kết IP sẽ giữ nguyên. Tool không tự kết nối Urban hoặc chặn render theo quốc gia.

Profile Urban nằm ở `chrome-urban-profiles/<account-id>`, tách với profile cũ trong `chrome-profiles/`. Chế độ Urban không áp dụng proxy dòng lệnh; chuyển về **Proxy / Trực tiếp** sẽ dùng lại cấu hình cũ. Không thay đổi chế độ khi tài khoản đang bận. Extension chỉ định tuyến Chrome, không định tuyến các kết nối riêng của backend Rust. Cài Urban từ Chrome Web Store chính thức; người dùng tự xét quyền và điều khoản của tiện ích.

## Dữ liệu tài khoản

`~/Library/Application Support/Muse Studio Mac/`

App không đọc/ghi Keychain. Cookie/API key lưu dạng rõ trong file cục bộ, quyền `0600`; thư mục dữ liệu quyền `0700`. Chrome tự quản lý cơ chế lưu trữ trong profile của nó. Không tự nhập file mã hóa từ Windows.

Xóa tài khoản sẽ xóa cookie và profile của tài khoản đó, giữ media đã tạo. Phải dừng tác vụ của tài khoản trước. Không dùng chung thư mục dữ liệu cho nhiều tiến trình app; có khóa độc quyền để tránh ghi đè.

Request có ảnh tham chiếu lưu riêng một lần trong `requests/`; nhật ký tác vụ không ghi lại base64 ở mỗi lần cập nhật. Ghi dữ liệu bằng file tạm, `fsync` và rename. Khi file JSON hỏng, app báo lỗi và giữ nguyên file.

## API cục bộ

Mở **Ních Muse.ai → API cục bộ** để xem Base URL và hiện API key. Địa chỉ mặc định là `http://127.0.0.1:18638/v1`. Nếu cổng bận, app hiển thị cổng trống đã chọn. Gửi header `Authorization: Bearer <API_KEY>`.

- `GET /v1/models`
- `POST /v1/chat/completions` (JSON hoặc SSE khi `stream: true`)
- `POST /v1/responses`
- `POST /v1/images/generations`, `/v1/images/edits` (ảnh tham chiếu multipart)
- `POST /v1/images/tasks`, `GET /v1/images/tasks/:id`
- `POST /v1/videos` (JSON/multipart; `async: true` để nhận task ID), `GET /v1/videos/:id`
- `GET /v1/media/:filename` (API key hoặc URL có chữ ký; hỗ trợ Range)

API quản trị: `POST /admin/tasks/:id/recover` theo dõi lại tác vụ đã gửi. Tùy chọn `thread_url` chỉ dùng để phục hồi lịch sử cũ từ request/sản phẩm còn lưu. Yêu cầu lặp khi tác vụ đang chạy không tạo thêm worker.

Các tên GPT/Claude/Sora/Veo là **alias chọn chế độ của Muse.ai**, không phải bằng chứng app gọi trực tiếp các model đó. API key chỉ dùng API; quyền quản trị dùng token riêng. Extension cookie chỉ nhập cookie Muse.ai về localhost.

## Build và kiểm thử

Cần Rust/Cargo và Xcode Command Line Tools. Không cần npm. Dependency Rust đã khóa trong `Cargo.lock`.

```sh
./tools/build-macos.sh
cargo test --locked --lib
cargo clippy --locked --all-targets -- -D warnings
python3 tools/smoke_api.py
target/release/muse-studio-mac --browser-smoke --data-dir /tmp/muse-browser-smoke
```

Build script tạo `.app` và ký ad hoc bằng `codesign`. `--debug` tạo bản debug. Có thể chạy server Rust không giao diện để phát triển:

```sh
target/release/muse-studio-mac --headless --data-dir /tmp/muse-development --port 0
```

Lệnh này in admin token/API key ra terminal của chính phiên đó. Không chia sẻ output chứa token. `tools/reference/` giữ mã JavaScript gốc làm tài liệu đối chiếu; không đóng gói hay chạy trong `.app`. Các script DOM trong `resources/scripts/` chạy trong tab Muse qua CDP.

## Phạm vi đã xác minh

Xem `VALIDATION.md` để biết kết quả test của bản bàn giao. Tạo ảnh/video, chat/kịch bản qua tài khoản Muse và Gemini cần được xác nhận với tài khoản/API key thực tế. Người dùng chọn hoàn tất build trước, chưa cung cấp tài khoản. Khi Muse.ai thay đổi giao diện, các selector DOM có thể cần cập nhật; không thể cam kết automation luôn ổn định chỉ từ việc chuyển ngôn ngữ.
