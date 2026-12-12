# Prompt Thiết Kế Giao Diện Muse Studio Trên Google Stitch

> **Hướng dẫn sử dụng:** 
> Copy toàn bộ nội dung trong mục **"PROMPT COPY-PASTE CHO GOOGLE STITCH"** bên dưới và dán trực tiếp vào ô prompt của **Google Stitch** (stitch.withgoogle.com). Prompt đã được tối ưu hóa chuẩn Design System, bố cục UI/UX chi tiết, bảng mã màu và đầy đủ tất cả các tính năng tạo video hàng loạt.

---

```markdown
# Role & Goal
You are a Principal Product Designer & Lead Frontend Architect. Design a production-grade, state-of-the-art AI Video Production Studio desktop application named "Muse AI Studio Pro" (macOS / Web App style). The tool specializes in automated batch e-commerce video generation from product links (such as Shopee/TikTok Shop) and text prompts, featuring multi-account rotation and proxy management.

---

# Visual Design System & Aesthetics
- **Theme:** Ultra-modern Dark Cyber Studio & Futuristic Creative Suite (resembling DaVinci Resolve, Runway Gen-3, Midjourney Web, and Linear App).
- **Color Palette:**
  - Background Base: `#0a0618` (deep cosmic obsidian)
  - Surface Card / Panel: `#130e26` with 1px border `rgba(168, 85, 247, 0.2)`
  - Panel Hover / Elevate: `#1a1336` with glow `rgba(168, 85, 247, 0.35)`
  - Primary Accent & Gradients: `linear-gradient(135deg, #9333ea, #6366f1)` (Electric Purple to Indigo)
  - Secondary Accent: `#c084fc` (Soft Lavender), `#4ade80` (Neon Mint Green for active/success), `#f43f5e` (Crimson for errors/cancel)
  - Text Primary: `#ffffff` (High contrast pure white)
  - Text Muted: `#94a3b8` / `#a855f7` (Lavender tint)
- **Typography:** Inter, SF Pro Display, or Plus Jakarta Sans. Clean, high legibility, monospace for URLs, prompts, and proxies.
- **Elevation & Depth:** Subtle glassmorphism (`backdrop-filter: blur(16px)`), neon border glows, crisp rounded corners (`border-radius: 10px - 14px`).
- **Layout Structure:** 100% Full-width responsive workspace, zero wasted space. Left compact sidebar (64px icon-rail or 200px labeled sidebar), persistent top header bar, and main expansive view panels.

---

# Information Architecture & Navigation

The app is divided into 4 core functional views:
1. **Studio / Tạo Video (Tab 1):** Main batch production workstation (Link crawler, reference picker, model photo, prompt preset engine, format controls).
2. **Hàng Chờ / Queue (Tab 2):** Real-time multi-threaded rendering progress, timeline progress bars, queue management.
3. **Thư Viện Video / Gallery (Tab 3):** Completed video showcase with inline video players, quick download, copy prompt, and filter.
4. **Tài Khoản & Proxy (Tab 4):** Multi-session Chrome profile manager, quota monitor, and 1-click batch proxy importer.

---

# Detailed Screen Specifications

## Screen 1: Tab "Tạo video" (Batch Video Creation Studio)
Full-width dual-column / master-detail dashboard with two main sections:

### Section A: Cấu hình đầu vào & Thông số (Left / Top Panel)
1. **Shopee / E-Commerce Link Batch Box:**
   - Multi-line textarea for pasting 1-50 product links (1 link per line). Monospace font, link counter badge ("10 links detected").
   - Action Button: `[⚡ Quét ảnh & Dữ liệu sản phẩm]` with purple neon gradient.
   - Live Crawler Status: Spinner, progress count ("Đã quét 8/10 link...").
2. **Product Reference Media Gallery (Thư viện ảnh sản phẩm đã quét):**
   - Horizontal scrolling or responsive grid displaying scanned product thumbnails.
   - Each thumbnail has a multi-select checkbox, image zoom preview modal trigger, and badge showing origin link (`Link #1`, `Link #2`).
   - Quick action: `[Chọn tất cả]`, `[Chỉ chọn ảnh chính]`, `[Tải thêm ảnh/video thủ công]`.
3. **Ảnh Người Mẫu & Giữ Nguyên Nhân Vật (Model Character Upload):**
   - Drag & drop avatar upload zone for Model/Influencer image.
   - Toggle switch: `Giữ nguyên nhân vật` (Tự động đính kèm khuôn mặt và phong cách nhân vật vào toàn bộ prompt).
   - Preview thumbnail with "Thay ảnh" button.
4. **Phong Cách Review & Quản Lý Preset:**
   - Segmented buttons: `[Tự do]` | `[Người mẫu / KOL]` | `[Review Cận cảnh]`.
   - Dropdown selector: "Preset phong cách review" (e.g. *Cận cảnh chi tiết, Trải nghiệm KOL năng động, Sang trọng Minimalist, KOC biến hình*).
   - Action buttons: `[+ Lưu preset mới]`, `[✏️ Sửa prompt]`.
   - Dynamic Prompt Textarea: Displays full prompt template with variable chips (e.g., `{TEN_SAN_PHAM}`, `{ANH_THAM_CHIEU}`, `{NGUOI_MAU}`).
5. **Bộ Thông Số Kỹ Thuật Video (Video Settings Grid):**
   - **Tỷ lệ khung hình (Aspect Ratio):** Radio pills: `[9:16 (TikTok/Reels/Shorts)]`, `[16:9 (YouTube)]`, `[1:1 (Square)]`, `[4:3]`, `[3:4]`.
   - **Thời lượng Video (Duration):** Select dropdown: `5 giây`, `10 giây`, `20 giây (Tự động nối cảnh mượt mà)`.
   - **Độ phân giải (Resolution):** Select dropdown: `720p (HD)`, `1080p (Full HD)`, `4K (Ultra Studio)`.
   - **Số video tạo ra mỗi link:** Number stepper / pills: `1 video`, `2 video`, `3 video`, `5 video`.
   - **Số luồng xử lý (Concurrency):** `1 luồng`, `2 luồng`, `4 luồng`, `8 luồng`.
   - **Ních Muse xử lý:** Dropdown: `🔄 Xoay vòng ních LIVE`, hoặc chỉ định tài khoản cụ thể.

### Section B: Bảng Hàng Loạt & Nút Khởi Chạy (Right / Bottom Panel)
- Data table previewing all generated task rows before dispatching:
  - Columns: `#`, `Sản phẩm / Link`, `Ảnh tham chiếu`, `Người mẫu`, `Prompt tạo`, `Tỷ lệ`, `Thời lượng`, `Ních gán`, `Thao tác`.
- Sticky Footer Action Bar:
  - Total summary: `Tổng: 10 link × 2 video = 20 tác vụ · Ước tính: ~8 phút`.
  - Primary Hero Button: `[🚀 Tạo video hàng loạt (Chuyển sang hàng chờ)]` (Large, glowing animated gradient button).

---

## Screen 2: Tab "Hàng chờ" (Render Queue & Dispatcher)
- **Top Metrics Row:**
  - Stat cards: `Đang chạy (3)` | `Đang chờ (17)` | `Thành công (12)` | `Lỗi / Thử lại (0)`.
  - Batch action buttons: `[Tạm dừng tất cả]`, `[Tiếp tục]`, `[Hủy toàn bộ hàng chờ]`.
- **Active Task Cards / Table:**
  - Each item shows:
    - Thumbnail preview of the source product & model.
    - Title & prompt excerpt.
    - Progress Bar with animated neon fill (e.g. `68% - Đang render video khung hình 4K...`).
    - Assigned Account badge (`Ních Muse #2 - US East Proxy`).
    - Elapsed time & remaining estimate (`01:24 còn lại`).
    - Action buttons: `[Xem log Chrome]`, `[Thử lại]`, `[Hủy bỏ]`.

---

## Screen 3: Tab "Video hoàn thành" (Completed Video Library)
- **Filter & Search Bar:** Search by prompt, filter by Aspect Ratio (9:16, 16:9), filter by date, sort by duration.
- **Video Card Showcase Grid (4-column responsive grid):**
  - Video player preview card with custom playback controls (Play/Pause, Hover-to-preview, Fullscreen).
  - Metadata overlay chips: `9:16`, `4K`, `20 giây`, `Shopee #12`.
  - Prompt text preview with copy button.
  - Action Footer:
    - `[⬇ Tải video về máy]` (Primary icon button).
    - `[📂 Mở thư mục chứa]` (Local folder icon).
    - `[🔗 Sao chép đường dẫn]`.
    - `[🗑 Xóa]`.

---

## Screen 4: Tab "Tài khoản & Proxy" (Accounts & Proxy Manager)
- **KPI Metrics Bar:**
  - `Tài khoản hoạt động: 5 / 5`
  - `Phiên LIVE (Tốt): 5`
  - `Tác vụ đồng thời: 4 luồng`
  - `Hạn mức tuần trung bình: 65% đã dùng`
- **Action Toolbar:**
  - `[+ Đăng nhập qua Chrome]` (Opens independent Chrome profile for new account login).
  - `[Kiểm tra & Làm mới phiên]` (Auto renew session cookies).
  - `[Nhập cookie thủ công]`.
  - **Hero Button:** `[⚡ Dán danh sách Proxy]` (Gradient button with lightning icon).
- **Quick Proxy Importer Slide-down Panel:**
  - Large monospace textarea for pasting proxy list (1 per line):
    - Supports `IP:PORT`, `IP:PORT:USER:PASS`, `http://user:pass@IP:PORT`, `socks5://...`.
  - Live parser badge: `🟢 10 proxy hợp lệ`.
  - Checkboxes: `[x] Tự động gán lần lượt cho các tài khoản`, `[x] Ghi đè danh sách cũ`.
  - Action buttons: `[Kiểm tra kết nối IP]` (Displays detected IP, Country US, Ping ms), `[Lưu & Áp dụng ngay]`.
- **Accounts Data Table:**
  - Columns:
    - `Tài khoản`: Avatar, account name, email, switch toggle (Bật/Tắt).
    - `Proxy / Mạng`: Status dot (🟢 Green for active proxy, ⚪ Gray for direct), Dropdown selector of saved proxies (`45.14.224.12:8080 (US)`, `Direct`), and `[⚡ Check]` IP button.
    - `Phiên làm việc`: Badge `LIVE` / `Hết hạn` and countdown timer (`Còn 18 giờ`).
    - `Quota tuần`: Visual circular or horizontal gauge (`72% - 2,160 / 3,000 credit`).
    - `Hoạt động`: Tasks count (`14 tạo / 0 lỗi`), last used time ago.
    - `Thao tác`: `[Mở Chrome riêng]`, `[Chi tiết]`, `[Xóa]`.

---

# Key Micro-Interactions & UX Polish
- Smooth tab switching with zero flicker.
- Interactive hover glows on cards and buttons.
- Real-time link detection when pasting into the Shopee links textarea.
- Live proxy count calculation as user types in the proxy textarea.
- Toast notification system in the bottom-right corner for actions (e.g. `✔ Đã quét 12 ảnh Shopee thành công!`, `🟢 Proxy US kết nối thành công: IP 45.14.224.12`).
```

---

## Danh Sách Các Tính Năng Đã Bao Gồm Trong Prompt

| STT | Nhóm chức năng | Chi tiết có trong prompt |
|---|---|---|
| **1** | **Quét link Shopee** | Hộp dán nhiều link (1-50 link), đếm số link, nút quét tự động, gallery chọn ảnh |
| **2** | **Phong cách & Preset** | Chế độ Tự do / Người mẫu / Cận cảnh, Preset dropdown, thêm - sửa - lưu prompt |
| **3** | **Người mẫu** | Tải ảnh người mẫu lên, nút gạt "Giữ nguyên nhân vật" |
| **4** | **Cài đặt video** | Khung hình (9:16, 16:9, 1:1, 4:3, 3:4), Thời lượng (5s, 10s, 20s), Độ phân giải (720p, 1080p, 4K), Số video/link, Số luồng |
| **5** | **Tab 1: Tạo video** | Giao diện full-width trực quan, bảng xem trước danh sách tác vụ, nút tạo hàng loạt |
| **6** | **Tab 2: Hàng chờ** | Thanh tiến trình render %, thời gian còn lại, nút hủy/thử lại |
| **7** | **Tab 3: Video xong** | Trình phát video xem trực tiếp, tải về máy, mở thư mục, copy link |
| **8** | **Tab 4: Tài khoản & Proxy** | Quản lý ních Muse, đăng nhập Chrome, hạn mức tuần, **nút dán list proxy nhanh**, test IP 1-click |
| **9** | **Giao diện & Theme** | Dark Cyber Studio, màu tím neon `#9333ea`, glassmorphism, responsive |
