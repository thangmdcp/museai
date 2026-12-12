"use strict";

(() => {
  const state = {
    license: null,
    status: null,
    accounts: [],
    proxies: [],
    batchRows: [],
    media: [],
    tasks: [],
    logs: [],
    zoom: Number(localStorage.getItem("embong_zoom") || 100),
    theme: localStorage.getItem("embong_theme") || "light",
    pendingImageRowId: null,
    pendingCharacterTarget: null, // "bulk" | "script" | rowId
    pendingProductTarget: null, // "bulk" | "script" | rowId
    bulkCharacterImage: null,
    bulkProductImage: null,
    bulkProductImages: [],
    scriptCharacterImage: null,
    scriptProductImage: null,
    scriptProductImages: [],
    batchRunning: false,
    reviewPresets: [],
    selectedPresetId: "unboxing_ugc",
  };

  const DEFAULT_REVIEW_PRESETS = [
    {
      id: "unboxing_ugc",
      name: "📦 KOC Đập hộp & Trải nghiệm thực tế (UGC)",
      template:
        "Video phong cách UGC TikTok chân thực, cận cảnh trên tay đập hộp và trải nghiệm sản phẩm {ten_sp}, ánh sáng phòng tự nhiên, biểu cảm thích thú, làm nổi bật chất lượng sản phẩm, 4K.",
    },
    {
      id: "cinematic_commercial",
      name: "💎 Quảng cáo Điện ảnh & Sang trọng",
      template:
        "Video quảng cáo thương mại cao cấp cho {ten_sp}, góc quay slow-motion mượt mà 60fps, ánh sáng studio nghệ thuật phản chiếu tinh tế, làm nổi bật chất liệu cao cấp và chi tiết gia công sắc nét, chuẩn 4K UHD.",
    },
    {
      id: "feature_showcase",
      name: "🔍 Review Cận cảnh & Chi tiết tính năng",
      template:
        "Camera lia góc mượt mà quay cận cảnh toàn diện các góc cạnh và chi tiết tính năng của {ten_sp}, góc nhìn thực tế sắc nét, ánh sáng rõ ràng, nhấn mạnh độ bền và tính tiện dụng.",
    },
    {
      id: "fashion_lookbook",
      name: "👗 Thời trang Lookbook & Mặc thử",
      template:
        "Người mẫu mặc và trình diễn {ten_sp}, dáng đi tự tin, chuyển động mượt mà theo nhịp điệu hiện đại, ánh sáng tự nhiên ngoài trời sang trọng, 4K.",
    },
    {
      id: "tiktok_viral_trend",
      name: "⚡ Biến hình & Bắt trend TikTok",
      template:
        "Video ngắn bắt trend TikTok, hiệu ứng chuyển cảnh mượt mà làm nổi bật sự thay đổi ấn tượng khi sử dụng {ten_sp}, màu sắc rực rỡ, năng động, thu hút người xem.",
    },
  ];

  const DURATION_OPTIONS = ["5s", "6s", "8s", "10s", "15s", "20s", "30s", "40s", "50s", "60s"];
  const QUALITY_OPTIONS = ["1K", "2K", "4K"];

  const DEFAULT_FIXED_VIDEO_PROMPT =
    "Khung hình dọc 9:16. Nhà xưởng công nghiệp rộng, trần cao, mái và tường tôn xám, dầm thép tối màu, sàn bê tông. Chuyển động camera mượt mà quay cận cảnh và xoay quanh sản phẩm trong không gian nhà xưởng công nghiệp sáng rõ, giữ nguyên thiết kế và chi tiết sản phẩm mẫu đính kèm, chất lượng 4K sắc nét.";

  function loadReviewPresets() {
    try {
      const saved = localStorage.getItem("muse_review_presets");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.reviewPresets = parsed;
          return;
        }
      }
    } catch (_) {}
    state.reviewPresets = [...DEFAULT_REVIEW_PRESETS];
    saveReviewPresets();
  }

  function saveReviewPresets() {
    try {
      localStorage.setItem("muse_review_presets", JSON.stringify(state.reviewPresets));
    } catch (_) {}
  }

  function renderReviewPresetOptions() {
    const sel = $("#selectReviewPreset");
    if (!sel) return;
    sel.innerHTML = state.reviewPresets
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}"${p.id === state.selectedPresetId ? " selected" : ""}>${escapeHtml(p.name)}</option>`
      )
      .join("");
    updatePresetPreviewHint();
  }

  function updatePresetPreviewHint() {
    const hint = $("#presetPromptPreview");
    if (!hint) return;
    const current = state.reviewPresets.find((p) => p.id === state.selectedPresetId) || state.reviewPresets[0];
    if (current) {
      hint.textContent = current.template;
    }
  }

  function initReviewPresets() {
    loadReviewPresets();
    const savedSelected = localStorage.getItem("muse_selected_preset_id");
    if (savedSelected && state.reviewPresets.some((p) => p.id === savedSelected)) {
      state.selectedPresetId = savedSelected;
    } else {
      state.selectedPresetId = state.reviewPresets[0]?.id || "unboxing_ugc";
    }
    renderReviewPresetOptions();
  }

  function $(sel) {
    return document.querySelector(sel);
  }

  function $all(sel) {
    return Array.from(document.querySelectorAll(sel));
  }

  function showToast(msg, isError = false) {
    const container = $("#toastContainer");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast${isError ? " error" : ""}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3800);
  }

  async function api(url, options = {}) {
    const opts = {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    };
    if (options.body !== undefined) {
      opts.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function uid() {
    return "row_" + Math.random().toString(36).slice(2, 10);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTimeAgo(tsSec) {
    if (!tsSec) return "Chưa từng";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(tsSec));
    if (diff < 60) return `${diff}s trước`;
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    return `${Math.floor(diff / 86400)} ngày trước`;
  }

  function getFixedVideoPrompt() {
    const el = $("#bulkVideoPromptsInput");
    return String(el ? el.value : localStorage.getItem("embong_fixed_video_prompt") || "").trim();
  }

  function initFixedPrompts() {
    const savedVid = localStorage.getItem("embong_fixed_video_prompt");
    const vidPrompt = savedVid && savedVid.trim() ? savedVid : DEFAULT_FIXED_VIDEO_PROMPT;

    if ($("#bulkVideoPromptsInput")) {
      $("#bulkVideoPromptsInput").value = vidPrompt;
    }
    if (!savedVid) {
      localStorage.setItem("embong_fixed_video_prompt", vidPrompt);
    }
  }

  const activeClientRowIds = new Set();

  function syncProductChipsFromRows() {
    const prodList = [];
    state.batchRows.forEach((r, idx) => {
      r.streamIndex = idx + 1;
      if (!r.streamId) r.streamId = `stream_${r.id}`;
      const shortName = r.productImage?.name
        ? r.productImage.name.replace(/\.[^.]+$/, "").slice(0, 14)
        : "";
      r.streamLabel = r.productImage
        ? `Luồng SP #${idx + 1}${shortName ? ` (${shortName})` : ""}`
        : `Luồng Video #${idx + 1}`;
      if (r.productImage && (r.productImage.b64 || r.productImage.dataUrl)) {
        prodList.push({
          ...r.productImage,
          id: r.streamId,
          rowId: r.id,
          streamIndex: idx + 1,
        });
      }
    });
    state.bulkProductImages = prodList;
    state.bulkProductImage = prodList[0] || null;
  }

  function renderProductChips() {
    syncProductChipsFromRows();
    const bulkBox = $("#bulkProductListBox");
    const bulkClearBtn = $("#btnClearBulkProduct");
    const badge = $("#bulkProductCountBadge");
    const containerBox = $("#boxUploadedPhotosGrid");
    const bulkList = state.bulkProductImages || [];
    const totalRows = state.batchRows.length;

    if (badge) {
      const spCount = bulkList.length;
      badge.textContent = `${spCount} ảnh · ${totalRows || spCount} luồng`;
    }
    if (containerBox) {
      containerBox.style.display = bulkList.length > 0 ? "flex" : "none";
    }
    if (bulkClearBtn) {
      bulkClearBtn.style.display = bulkList.length > 0 || totalRows > 0 ? "inline-flex" : "none";
    }
    if (bulkBox) {
      bulkBox.innerHTML = bulkList
        .map(
          (p, i) => `
          <div class="product-chip" title="Ảnh SP #${p.streamIndex || i + 1}: ${escapeHtml(p.name)}" data-preview-img="${escapeHtml(p.dataUrl)}">
            <img src="${p.dataUrl}" alt="" />
            <span class="product-chip-badge">#${p.streamIndex || i + 1}</span>
            <button type="button" class="product-chip-remove" data-remove-bulk-row="${escapeHtml(p.rowId || "")}" data-remove-bulk-prod="${i}" title="Xóa ảnh SP #${p.streamIndex || i + 1}">×</button>
          </div>`
        )
        .join("");
    }

    const scriptBox = $("#scriptProductListBox");
    const scriptClearBtn = $("#btnClearScriptProduct");
    const scriptList = state.scriptProductImages || [];
    state.scriptProductImage = scriptList[0] || null;

    if (scriptClearBtn) {
      scriptClearBtn.style.display = scriptList.length > 0 ? "inline-flex" : "none";
    }
    if (scriptBox) {
      scriptBox.innerHTML = scriptList
        .map(
          (p, i) => `
          <div class="product-chip" title="Ảnh SP #${i + 1}: ${escapeHtml(p.name)}" data-preview-img="${escapeHtml(p.dataUrl)}">
            <img src="${p.dataUrl}" alt="" />
            <span class="product-chip-badge">#${i + 1}</span>
            <button type="button" class="product-chip-remove" data-remove-script-prod="${i}" title="Bỏ SP #${i + 1}">×</button>
          </div>`
        )
        .join("");
    }
  }

  /**
   * Updates non-running rows in place when bulk settings (Prompt, Aspect Ratio, Duration, Quality, Account, Character) change,
   * WITHOUT ever deleting or overwriting existing streams in `state.batchRows`.
   */
  function syncStreamsFromProducts({ preserveFinished = true, clearIfEmpty = false } = {}) {
    const fixedVidPrompt = getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT;
    const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
    const duration = $("#bulkDurationSelect")?.value || "20s";
    const quality = $("#bulkQualitySelect")?.value || "4K";
    const accountId = $("#bulkAccountSelect")?.value || "";
    const accObj = state.accounts.find((a) => a.id === accountId);
    const accountName = accObj ? accObj.name : "";
    const charImg = state.bulkCharacterImage;

    if (clearIfEmpty && state.batchRows.length === 0) {
      scheduleSaveBatchRows();
      renderBatchTable();
      return;
    }

    for (const r of state.batchRows) {
      const isBusyOrDone =
        r.status === "running" ||
        activeClientRowIds.has(r.id) ||
        (preserveFinished && r.status === "done");
      if (!isBusyOrDone && !r.fromScript) {
        r.prompt = fixedVidPrompt;
        r.aspectRatio = aspectRatio;
        r.duration = duration;
        r.quality = quality;
        if (accountId !== undefined) {
          r.accountId = accountId;
          if (accountName) r.accountName = accountName;
        }
        if (charImg) {
          r.characterImage = { ...charImg };
        }
      }
    }

    const totalStreams = state.batchRows.length;
    if (totalStreams > 0) {
      const concSel = $("#bulkConcurrencySelect");
      if (concSel) {
        const targetConc = String(state.status?.max_concurrency || 2);
        if (Array.from(concSel.options).some((o) => o.value === targetConc)) {
          concSel.value = targetConc;
        }
      }
      if ($("#promptStreamCountInput")) {
        $("#promptStreamCountInput").value = String(totalStreams);
      }
    }

    renderProductChips();
    scheduleSaveBatchRows();
    renderBatchTable();
  }

  function createStreamsFromPrompt(requestedCount) {
    const fixedVidPrompt = getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT;
    if (!fixedVidPrompt.trim()) {
      showToast("Vui lòng nhập nội dung Prompt Tạo Video trước khi tạo luồng!", true);
      $("#bulkVideoPromptsInput")?.focus();
      return;
    }

    const countInputVal = Number($("#promptStreamCountInput")?.value || 3);
    const targetCount = Math.max(
      1,
      Math.min(20, Number(requestedCount || countInputVal || 3))
    );
    const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
    const duration = $("#bulkDurationSelect")?.value || "20s";
    const quality = $("#bulkQualitySelect")?.value || "4K";
    const accountId = $("#bulkAccountSelect")?.value || "";
    const charImg = state.bulkCharacterImage;

    // Keep all existing rows intact; if fewer than targetCount, append additional rows to reach targetCount
    // (or if existing rows exist and user explicitly clicks "+ Tạo Luồng từ Prompt", update idle rows' prompt and add up to targetCount)
    for (const r of state.batchRows) {
      if (r.status !== "running" && !activeClientRowIds.has(r.id) && r.status !== "done") {
        r.prompt = fixedVidPrompt;
        r.aspectRatio = aspectRatio;
        r.duration = duration;
        r.quality = quality;
        if (charImg) r.characterImage = { ...charImg };
        if (accountId) r.accountId = accountId;
      }
    }

    const needed =
      state.batchRows.length === 0
        ? targetCount
        : Math.max(0, targetCount - state.batchRows.length);
    const toAdd = needed > 0 ? needed : requestedCount ? Number(requestedCount) : 0;

    for (let i = 0; i < toAdd; i += 1) {
      const streamIndex = state.batchRows.length + 1;
      const rowId = uid();
      const streamId = `stream_vid_${streamIndex}_${rowId}`;
      state.batchRows.push({
        id: rowId,
        selected: true,
        mode: "video",
        stepOrder: 1,
        streamIndex,
        streamId,
        streamLabel: `Luồng Video #${streamIndex}`,
        prompt: fixedVidPrompt,
        aspectRatio,
        duration,
        quality,
        characterImage: charImg ? { ...charImg } : null,
        productImage: null,
        referenceImage: null,
        accountId,
        accountName: "",
        status: "idle",
        error: "",
        mediaUrl: "",
        filename: "",
      });
    }

    const totalStreams = state.batchRows.length;
    const concSel = $("#bulkConcurrencySelect");
    if (concSel) {
      const targetConc = String(state.status?.max_concurrency || 2);
      if (Array.from(concSel.options).some((o) => o.value === targetConc)) {
        concSel.value = targetConc;
      }
    }
    if ($("#promptStreamCountInput")) {
      $("#promptStreamCountInput").value = String(totalStreams);
    }

    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    showToast(
      `🎬 Đã sẵn sàng ${totalStreams} Luồng Video từ Prompt cố định!`
    );
  }

  function addOneStreamFromPrompt() {
    const fixedVidPrompt = getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT;
    const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
    const duration = $("#bulkDurationSelect")?.value || "20s";
    const quality = $("#bulkQualitySelect")?.value || "4K";
    const accountId = $("#bulkAccountSelect")?.value || "";
    const charImg = state.bulkCharacterImage;
    const streamIndex = state.batchRows.length + 1;
    const rowId = uid();
    const streamId = `stream_vid_${streamIndex}_${rowId}`;

    state.batchRows.push({
      id: rowId,
      selected: true,
      mode: "video",
      stepOrder: 1,
      streamIndex,
      streamId,
      streamLabel: `Luồng Video #${streamIndex}`,
      prompt: fixedVidPrompt,
      aspectRatio,
      duration,
      quality,
      characterImage: charImg ? { ...charImg } : null,
      productImage: null,
      referenceImage: null,
      accountId,
      accountName: "",
      status: "idle",
      error: "",
      mediaUrl: "",
      filename: "",
    });

    const concSel = $("#bulkConcurrencySelect");
    if (concSel) {
      const targetConc = String(state.status?.max_concurrency || 2);
      if (Array.from(concSel.options).some((o) => o.value === targetConc)) {
        concSel.value = targetConc;
      }
    }
    if ($("#promptStreamCountInput")) {
      $("#promptStreamCountInput").value = String(state.batchRows.length);
    }

    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    showToast(`➕ Đã thêm Luồng Video #${streamIndex} vào bảng!`);
  }

  function sortBatchRowsByStream() {
    state.batchRows.forEach((r, idx) => {
      r.mode = r.mode || "video";
      r.stepOrder = 1;
      r.streamIndex = idx + 1;
      if (!r.streamId) r.streamId = `stream_${r.id}`;
      const shortName = r.productImage?.name
        ? r.productImage.name.replace(/\.[^.]+$/, "").slice(0, 14)
        : "";
      r.streamLabel = r.productImage
        ? `Luồng SP #${idx + 1}${shortName ? ` (${shortName})` : ""}`
        : `Luồng Video #${idx + 1}`;
    });
  }

  // ==================== THEME & ZOOM ====================
  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem("embong_theme", state.theme);
    const icon = $("#themeIcon");
    const label = $("#themeLabel");
    if (state.theme === "dark") {
      if (icon) icon.textContent = "☀️";
      if (label) label.textContent = "Chuyển giao diện Sáng";
    } else {
      if (icon) icon.textContent = "🌙";
      if (label) label.textContent = "Chuyển giao diện Tối";
    }
  }

  function applyZoom(zoomVal) {
    state.zoom = Math.min(140, Math.max(65, Math.round(Number(zoomVal) || 100)));
    localStorage.setItem("embong_zoom", String(state.zoom));
    const factor = state.zoom / 100;

    if (window.embongDesktop && typeof window.embongDesktop.setZoomFactor === "function") {
      // Native Electron full-window zoom: scales 100vw & 100vh edge-to-edge without gaps or clipping
      document.body.style.zoom = "";
      document.documentElement.style.setProperty("--app-zoom", "1");
      window.embongDesktop.setZoomFactor(factor);
    } else {
      // Browser fallback: scale both body zoom and inverse viewport calc(--app-zoom)
      document.documentElement.style.setProperty("--app-zoom", String(factor));
      document.body.style.zoom = `${state.zoom}%`;
    }

    const txt = $("#zoomValueText");
    if (txt) txt.textContent = `${state.zoom}%`;
  }

  function updateChromeVisibilityButtons(isVisible) {
    const hidden = isVisible === false;
    for (const btn of [$("#btnShowChromeWindow"), $("#btnSideShowChrome")]) {
      if (btn) btn.setAttribute("aria-pressed", String(!hidden));
    }
    for (const btn of [$("#btnHideChromeWindow"), $("#btnSideHideChrome")]) {
      if (btn) btn.setAttribute("aria-pressed", String(hidden));
    }
  }

  function buildCompactRunningBadgeParts(row) {
    const pct = Math.min(99, Math.max(5, Number(row.progressPct) || 15));
    const rawTxt = String(row.progressText || "Đang xử lý trên Chrome...");
    const secMatch = rawTxt.match(/\((\d+s)\)/);
    const elapsedPart = secMatch ? ` (${secMatch[1]})` : "";

    let shortLabel = "Đang tạo";
    if (/mở cửa sổ|nạp cookie|kết nối/i.test(rawTxt)) shortLabel = "Mở Chrome";
    else if (/tải.*ảnh|tham chiếu|upload/i.test(rawTxt)) shortLabel = "Nạp ảnh";
    else if (/gửi lệnh|nhập prompt/i.test(rawTxt)) shortLabel = "Gửi lệnh";
    else if (/ghép|stitch|ffmpeg|nối/i.test(rawTxt)) shortLabel = "Ghép video";
    else if (/tải file|lưu|hoàn chỉnh về máy/i.test(rawTxt)) shortLabel = "Tải MP4";
    else if (/phân cảnh|render|tạo video/i.test(rawTxt)) shortLabel = "Tạo cảnh";

    return {
      pct,
      shortText: `⏳ ${pct}% · ${shortLabel}${elapsedPart}`,
      fullTitle: `${pct}% — ${rawTxt}`,
    };
  }

  // ==================== NAVIGATION ====================
  function switchView(viewName) {
    $all(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    $all(".view-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `view-${viewName}`);
    });

    const titleMap = {
      batch: "Tạo video",
      queue: "Hàng chờ video",
      completed: "Video hoàn thành",
      accounts: "Tài khoản",
      chat: "Tạo ảnh / Chat",
      media: "Thư viện",
      tasks: "Nhật ký",
    };
    if ($("#topbarCurrentView") && titleMap[viewName]) {
      $("#topbarCurrentView").textContent = titleMap[viewName];
    }

    if (viewName === "queue") {
      renderBatchTable();
      updateBatchStats();
    }
    if (viewName === "completed" || viewName === "media") {
      loadCompletedVideos();
    }
    if (viewName === "media") loadMedia();
    if (viewName === "tasks") loadTasksAndLogs();
    if (viewName === "accounts") {
      loadAccounts();
      loadProxies();
    }
  }
  window.switchView = switchView;

  // ==================== STATUS & ACCOUNTS ====================
  
  async function loadLicenseStatus() {
    try {
      const data = await api("/admin/license/status");
      state.license = data;
      renderLicenseState(data);
      return data;
    } catch (_err) {
      const data = { valid: false, message: "Không đọc được trạng thái bản quyền. Vui lòng thử Đồng bộ lại." };
      state.license = data;
      renderLicenseState(data);
      return data;
    }
  }

  function renderLicenseState(data) {
    if (data?.standard) {
      $("#sidebarLicenseCard")?.classList.add("hidden");
      $("#welcomeLicenseSection")?.classList.add("hidden");
      $("#btnWelcomeStartTool").disabled = false;
      return;
    }
    const sideStatus = $("#sideLicenseStatus");
    const sideExpiry = $("#sideLicenseExpiryText");
    const alertBox = $("#licenseStatusAlert");
    if (!data) return;
    const valid = Boolean(data.valid);
    for (const selector of ["#welcomeLicenseBadge", "#welcomeHeaderLicenseBadge"]) {
      const badge = $(selector);
      if (badge) { badge.textContent = valid ? "Đã kích hoạt" : "Chưa kích hoạt"; badge.dataset.state = valid ? "valid" : "invalid"; }
    }
    const section = $("#welcomeLicenseSection");
    if (section) { section.dataset.licenseState = valid ? "valid" : "pending"; section.classList.remove("hidden"); }
    $("#welcomeLicenseActivation")?.classList.toggle("hidden", valid);
    $("#welcomeLicenseDetails")?.classList.toggle("hidden", !valid);
    if (valid) {
      const expiry = data.expiresAt ? new Date(data.expiresAt).toLocaleDateString("vi-VN") : (data.expiresAt === null ? "Vĩnh viễn" : "Không có thông tin");
      const offline = data.offlineUntil ? new Date(data.offlineUntil).toLocaleString("vi-VN") : "Không có thông tin";
      const fields = { "#welcomeLicenseExpiry": expiry, "#welcomeLicenseOfflineUntil": offline };
      for (const [selector, value] of Object.entries(fields)) { const field = $(selector); if (field) field.textContent = value; }
    }
    $("#btnWelcomeStartTool").disabled = !valid;

    if (data.development) {
      if (sideStatus) sideStatus.innerHTML = '<span class="status-dot warn"></span>Chưa bật license';
      if (sideExpiry) sideExpiry.textContent = 'Bản phát triển (Chưa kích hoạt)';
      if (alertBox) alertBox.innerHTML = '⚠️ <strong>Bản phát triển:</strong> Chưa cấu hình server license Muse. Nhấn nút Kích hoạt để xem bảng nhập key.';
      return;
    }

    if (data.valid) {
      if (sideStatus) {
        sideStatus.innerHTML = '<span class="status-dot"></span>Hợp lệ';
      }
      if (sideExpiry) {
        if (data.expiresAt) {
          const dateStr = new Date(data.expiresAt).toLocaleDateString("vi-VN");
          sideExpiry.textContent = 'Hạn: ' + dateStr;
        } else {
          sideExpiry.textContent = 'Hạn: Vĩnh viễn';
        }
      }
      if (alertBox) {
        alertBox.style.background = "transparent";
        alertBox.style.color = "#168456";
        alertBox.style.border = "0";
        alertBox.textContent = "Bản quyền hợp lệ. Muse Studio đã sẵn sàng!";
      }
    } else {
      if (sideStatus) {
        sideStatus.innerHTML = '<span class="status-dot danger"></span>Chưa kích hoạt';
      }
      if (sideExpiry) {
        sideExpiry.textContent = 'Cần kích hoạt bản quyền';
      }
      if (alertBox) {
        const failed = Boolean(state.licenseActivationAttempted);
        alertBox.style.background = failed ? "var(--danger-soft)" : "transparent";
        alertBox.style.color = failed ? "var(--danger)" : "var(--muted)";
        alertBox.style.border = failed ? "1px solid var(--danger)" : "0";
        if (failed) {
          alertBox.textContent = data.message || "Key không hợp lệ. Vui lòng kiểm tra lại.";
        } else {
          alertBox.innerHTML = 'Chưa có <strong>key</strong>? Tham gia <strong>nhóm Zalo</strong> bên dưới để nhận key. Cần hỗ trợ hoặc mua <strong>tài khoản AI</strong>, hãy liên hệ Zalo.';
        }
      }
    }
  }

  function openLicenseModal() {
    const modal = $("#welcomeCoffeeModal");
    if (!modal) return;
    state.licensePanelRequested = true;
    $("#welcomeLicenseSection")?.classList.remove("hidden");
    loadLicenseStatus();
    modal.classList.remove("hidden");
    $("#licenseKeyInput")?.focus();
  }

  function closeLicenseModal() {
    if (!state.license?.valid) return;
    const modal = $("#welcomeCoffeeModal");
    if (modal) modal.classList.add("hidden");
  }

  async function loadStatus() {
    try {
      const data = await api("/admin/status");
      state.status = data;
      const apiBase = $("#localApiBase");
      const apiKey = $("#localApiKey");
      if (apiBase) apiBase.value = data.base_url ? `${data.base_url}/v1` : "";
      if (apiKey) apiKey.value = data.api_key || "";

      const cdpEl = $("#sideCdpStatus");
      if (cdpEl) {
        const isHidden = data.settings && data.settings.showChromeWindow === false;
        cdpEl.title = data.chrome_visibility_error || "";
        if (data.chrome_alive && data.chrome_visibility_error) {
          cdpEl.innerHTML = `<span class="status-dot warn"></span>Lỗi ẩn/hiện Chrome`;
        } else if (data.chrome_alive) {
          cdpEl.innerHTML = `<span class="status-dot"></span>${isHidden ? "Chạy ngầm" : "CDP kết nối"} (:${data.cdp_port})`;
        } else if (data.chrome_installed) {
          cdpEl.innerHTML = `<span class="status-dot"></span>Tự bật khi chạy`;
        } else {
          cdpEl.innerHTML = `<span class="status-dot warn"></span>Chưa thấy Chrome`;
        }
      }

      if (data.settings) {
        updateChromeVisibilityButtons(data.settings.showChromeWindow !== false);
      }

      if ($("#sideActiveAccounts")) {
        $("#sideActiveAccounts").textContent = `${data.stats.accounts.live ?? data.stats.accounts.active} / ${data.stats.accounts.total} ních`;
      }
      if ($("#sideRunningTasks")) {
        $("#sideRunningTasks").textContent = `${data.active_tasks || 0} luồng`;
      }
      if ($("#accRunningTaskCount")) {
        $("#accRunningTaskCount").textContent = String(data.active_tasks || 0);
      }
      if (data.active_tasks && data.active_tasks > 0) {
        if ($("#headerStatusDot")) $("#headerStatusDot").classList.add("busy");
        if ($("#headerStatusText")) $("#headerStatusText").textContent = `Đang chạy (${data.active_tasks} luồng)`;
        if (data.running_tasks && data.running_tasks[0] && $("#bottomLogText")) {
          const t = data.running_tasks[0];
          $("#bottomLogText").textContent = `[${t.account_name || 'Đang tạo'}] ${t.progress_text || 'Đang xử lý...'} (${t.progress || 0}%)`;
        }
      } else {
        if ($("#headerStatusDot")) $("#headerStatusDot").classList.remove("busy");
        if ($("#headerStatusText")) $("#headerStatusText").textContent = "Đang nghỉ";
      }
      if ($("#navBadgeAccounts")) {
        $("#navBadgeAccounts").textContent = String(
          data.stats.accounts.live ?? data.stats.accounts.active
        );
      }
      if ($("#navBadgeMedia")) {
        $("#navBadgeMedia").textContent = String(data.stats.media_count || 0);
      }
      if ($("#navBadgeTasks")) {
        $("#navBadgeTasks").textContent = String(data.stats.tasks.total || 0);
      }

      if (data.stats && data.stats.accounts) {
        const localLive = state.accounts.filter(
          (a) => a.status === "live" || a.status === "active"
        ).length;
        if (
          data.stats.accounts.total !== state.accounts.length ||
          data.stats.accounts.active !== localLive
        ) {
          loadAccounts();
        }
      }

      if (state.batchRows.some(r=>r.taskId&&!activeClientRowIds.has(r.id))) {
        const saved = await api("/admin/tasks?limit=500"); let changed=false;
        for (const row of state.batchRows) {
          if (!row.taskId || activeClientRowIds.has(row.id)) continue;
          const task=(saved.tasks||[]).find(t=>t.id===row.taskId); if(!task)continue;
          const status=["running","queued","recovering"].includes(task.status)?"running":task.status==="succeeded"?"done":"error";
          if(row.status!==status){row.status=status;changed=true;}
          if(task.status==="succeeded") {
            const media=task.result?.video||task.result?.images?.[0];
            if(media){row.mediaUrl=media.url;row.filename=media.filename;row.progressPct=100;}
          }
          row.error=task.error||"";row.progressPct=task.progress||row.progressPct;row.progressText=task.progress_text||"";
        }
        if(changed){saveBatchRows();renderBatchTable();}
      }
      // Update live progress for each running batch row (matched accurately by row_id!)
      if (Array.isArray(data.running_tasks) && data.running_tasks.length > 0) {
        let changed = false;
        const usedRowIds = new Set();
        for (const rt of data.running_tasks) {
          let matchingRow = null;
          if (rt.row_id) {
            matchingRow = state.batchRows.find((r) => r.id === rt.row_id);
          }
          if (!matchingRow) {
            matchingRow = state.batchRows.find(
              (r) =>
                r.status === "running" &&
                !usedRowIds.has(r.id) &&
                r.prompt &&
                rt.prompt &&
                rt.prompt.includes(r.prompt.trim().slice(0, 25))
            );
          }
          if (matchingRow) {
            usedRowIds.add(matchingRow.id);
            matchingRow.progressPct = rt.progress || 15;
            matchingRow.progressText = rt.progress_text || "Đang xử lý trên Chrome...";
            changed = true;
          }
        }
        if (changed) {
          updateRunningRowBadgesInDom();
        }
      } else if (Number(data.active_tasks || 0) === 0) {
        // Recover any stale "running" row that is no longer active on client or server
        let recovered = false;
        for (const r of state.batchRows) {
          if (r.status === "running" && !activeClientRowIds.has(r.id)) {
            r.status = r.mediaUrl ? "done" : "idle";
            recovered = true;
          }
        }
        if (recovered) {
          saveBatchRows();
          renderBatchTable();
        }
      }

      if (data.settings) {
        if (
          data.settings.geminiApiKey &&
          $("#scriptGeminiKeyInput") &&
          !$("#scriptGeminiKeyInput").value &&
          document.activeElement !== $("#scriptGeminiKeyInput")
        ) {
          $("#scriptGeminiKeyInput").value = data.settings.geminiApiKey;
        }
        if (
          data.settings.geminiModel &&
          $("#scriptGeminiModelSelect") &&
          document.activeElement !== $("#scriptGeminiModelSelect")
        ) {
          $("#scriptGeminiModelSelect").value = data.settings.geminiModel;
        }
      }
    } catch (_err) {
      // ignore
    }
  }

  function updateRunningRowBadgesInDom() {
    for (const row of state.batchRows) {
      if (row.status === "running") {
        const wrapEl = document.querySelector(`[data-row-status-id="${row.id}"]`);
        if (wrapEl) {
          const { pct, shortText, fullTitle } = buildCompactRunningBadgeParts(row);
          wrapEl.title = fullTitle;
          const badgeSpan = wrapEl.querySelector(".badge-running");
          if (badgeSpan) badgeSpan.textContent = shortText;
          const barFill = wrapEl.querySelector(".mini-progress-fill");
          if (barFill) barFill.style.width = `${pct}%`;
        }
      }
    }
  }

  async function loadProxies() {
    try {
      const data = await api("/admin/proxies");
      state.proxies = data.proxies || [];
      if ($("#proxySummaryBadge")) {
        $("#proxySummaryBadge").textContent = `Proxy: ${state.proxies.length} đã lưu`;
      }
      renderAccountsTable();
    } catch (err) {
      console.error("Lỗi tải proxies:", err);
    }
  }

  async function loadAccounts() {
    try {
      const data = await api("/admin/accounts");
      state.accounts = data.accounts || [];
      renderAccountsTable();
      populateAccountSelects();
    } catch (err) {
      showToast(`Lỗi tải danh sách ních: ${err.message}`, true);
    }
  }

  function populateAccountSelects() {
    const sel = $("#bulkAccountSelect");
    if (!sel) return;
    const cur = sel.value;
    const opts = [`<option value="">🔄 Xoay vòng ních LIVE</option>`];
    for (const acc of state.accounts) {
      if (acc.status === "live" || acc.status === "active") {
        const tag = acc.status === "live" ? "🟢" : "🟡";
        opts.push(
          `<option value="${escapeHtml(acc.id)}">${tag} ${escapeHtml(acc.name)} (${acc.use_count || 0})</option>`
        );
      }
    }
    sel.innerHTML = opts.join("");
    sel.value = cur;
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
  }

  function formatSessionExpiry(epochSeconds) {
    const remaining = Number(epochSeconds) - Date.now() / 1000;
    if (!(Number(epochSeconds) > 0)) return "Không rõ hạn";
    if (remaining <= 0) return "Đã hết hạn";
    if (remaining < 3600) return `Còn ${Math.min(59, Math.ceil(remaining / 60))} phút`;
    return `Còn ${Math.floor(remaining / 3600)} giờ`;
  }

  function accountSessionBadge(status) {
    if (status === "live" || status === "active") return '<span class="badge badge-ok">Đang hoạt động</span>';
    if (status === "disabled") return '<span class="badge badge-idle">Tạm dừng</span>';
    if (status === "die" || status === "invalid") return '<span class="badge badge-fail">Lỗi phiên</span>';
    return '<span class="badge badge-warn">Chưa kiểm tra</span>';
  }

  function renderAccountDetail(acc) {
    const body = $("#accountDetailBody");
    const focusedAction = body.contains(document.activeElement) ? document.activeElement.dataset.accAction : "";
    const accountId = escapeHtml(acc.id);
    const expiry = Number(acc.cookie_expires);
    const expiryDate = expiry > 0 ? new Date(expiry * 1000).toLocaleString("vi-VN") : "";
    const missing = (acc.missing_essential || []).join(", ");
    body.innerHTML = `
      <p class="account-detail-name"><strong>${escapeHtml(acc.name)}</strong>
        ${acc.email ? `<span class="account-secondary">${escapeHtml(acc.email)}</span>` : ""}</p>
      <dl class="account-detail-fields">
        <dt>Phiên</dt><dd>${accountSessionBadge(acc.status)} ${escapeHtml(formatSessionExpiry(expiry))}${expiryDate ? `<span class="account-secondary">${escapeHtml(expiryDate)}</span>` : ""}</dd>
        <dt>ID</dt><dd><code>${accountId}</code></dd>
        <dt>Cổng Chrome</dt><dd>${escapeHtml(acc.cdp_port || "Chưa mở")}</dd>
        <dt>Cookie</dt><dd>${escapeHtml(String(acc.cookie_count ?? 0))} cookie
          ${missing ? `<span class="account-secondary">Thiếu ${escapeHtml(missing)}</span>` : ""}</dd>
        <dt>Máy ảo Muse</dt><dd>${escapeHtml(acc.vm_state || "Chưa kiểm tra")}</dd>
        <dt>Kiểm tra phiên</dt><dd>${formatTimeAgo(acc.last_keepalive)}</dd>
        <dt>Quota đã dùng</dt><dd>${escapeHtml(String(acc.quota?.used_percent ?? "Chưa đo"))}
          ${acc.quota?.checked_at ? `<span class="account-secondary">Đo ${formatTimeAgo(acc.quota.checked_at)}</span>` : ""}</dd>
        <dt>Lỗi gần nhất</dt><dd>${escapeHtml(acc.last_error || "Không có")}</dd>
      </dl>
      <div class="account-row-actions">
        <button class="btn btn-soft btn-sm" data-acc-action="renew" data-id="${accountId}">Kiểm tra phiên</button>
        <button class="btn btn-soft btn-sm" data-acc-action="quota" data-id="${accountId}">Kiểm tra quota</button>
        <button class="btn btn-sm" data-acc-action="toggle" data-id="${accountId}">${acc.status === "disabled" ? "Bật lại" : "Tạm dừng"}</button>
        <button class="btn btn-danger btn-sm" data-acc-action="delete" data-id="${accountId}">Xóa tài khoản</button>
      </div>`;
    if (focusedAction) body.querySelector(`[data-acc-action="${CSS.escape(focusedAction)}"]`)?.focus();
  }

  function renderAccountsTable() {
    const tbody = $("#accountsTableBody");
    if (!tbody) return;

    const liveCount = state.accounts.filter((a) => a.status === "live" || a.status === "active").length;
    const dieCount = state.accounts.filter((a) => a.status === "die" || a.status === "invalid").length;
    if ($("#accStatActive")) $("#accStatActive").textContent = String(liveCount);
    if ($("#accStatTotal")) $("#accStatTotal").textContent = String(state.accounts.length);
    if ($("#accStatInvalid")) $("#accStatInvalid").textContent = String(dieCount);
    if ($("#accLiveSessionCount")) $("#accLiveSessionCount").textContent = String(liveCount);
    if ($("#accTotalCountClone")) $("#accTotalCountClone").textContent = String(state.accounts.length);
    if ($("#navBadgeAccounts")) $("#navBadgeAccounts").textContent = String(liveCount);

    const focused = tbody.contains(document.activeElement) ? document.activeElement.dataset : {};
    tbody.innerHTML = state.accounts.map((acc) => {
      const accountId = escapeHtml(acc.id);
      const name = escapeHtml(acc.name || "Tài khoản Muse.ai");
      const email = escapeHtml(acc.email);
      return `
        <tr class="account-card-row">
          <td class="account-identity">
            <div style="display:flex; align-items:center; gap:8px;">
              <div class="custom-switch" data-acc-action="toggle" data-id="${accountId}"></div>
              <div>
                <strong style="color:#fff;" title="${name}">${name}</strong>
                ${email ? `<div style="font-size:10.5px; color:var(--text-dim);" title="${email}">${email}</div>` : ""}
              </div>
            </div>
          </td>
          <td>
            <div style="display:flex; align-items:center; gap:5px;">
              <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:${acc.proxy && acc.proxy !== 'direct' ? '#4ade80' : '#6b7280'}; flex-shrink:0;" title="${acc.proxy && acc.proxy !== 'direct' ? 'Proxy: ' + escapeHtml(acc.proxy) : 'Trực tiếp'}"></span>
              <select class="select acc-proxy-select" data-acc-id="${accountId}" style="flex:1; max-width:130px; font-size:11px; padding:2px 4px;" title="Chọn Proxy cho tài khoản này">
                <option value="direct" ${!acc.proxy || acc.proxy === 'direct' ? 'selected' : ''}>Trực tiếp (Không proxy)</option>
                ${(state.proxies || []).map(p => `<option value="${escapeHtml(p.id)}" ${acc.proxy_id === p.id || acc.proxy === p.raw ? 'selected' : ''}>${escapeHtml(p.label || p.host + ':' + p.port)}</option>`).join("")}
                ${acc.proxy && acc.proxy !== 'direct' && !(state.proxies || []).some(p => p.id === acc.proxy_id || p.raw === acc.proxy) ? `<option value="${escapeHtml(acc.proxy)}" selected>Tùy chỉnh: ${escapeHtml(acc.proxy)}</option>` : ''}
              </select>
              ${acc.proxy && acc.proxy !== 'direct' ? `<button class="btn-icon-xs" data-acc-action="check-proxy" data-id="${accountId}" title="Kiểm tra IP proxy này" style="cursor:pointer; background:none; border:none; color:#c084fc; font-size:12px; padding:2px;">⚡</button>` : ''}
            </div>
          </td>
          <td>
            <div style="display:flex; flex-direction:column; gap:2px;">
              <div>${accountSessionBadge(acc.status)}</div>
              <span style="font-size:10px; color:var(--text-dim);">${formatSessionExpiry(acc.cookie_expires)}</span>
            </div>
          </td>
          <td>
            <div style="display:flex; flex-direction:column; gap:2px;">
              <span class="badge badge-idle">${escapeHtml(String(acc.quota?.used_percent ?? "Chưa đo"))}</span>
              <span style="font-size:9.5px; color:var(--text-dim);">Hạn mức tuần</span>
            </div>
          </td>
          <td>
            <div style="font-size:11px;">${acc.use_count || 0} lượt / ${acc.fail_count || 0} lỗi</div>
            <div style="font-size:10px; color:var(--text-dim);">${acc.last_used ? formatTimeAgo(acc.last_used) : "Chưa chạy tác vụ"}</div>
          </td>
          <td>
            <div class="account-row-actions" style="display:flex; gap:6px;">
              <button class="btn btn-primary btn-sm" data-acc-action="open-chrome" data-id="${accountId}" title="Mở profile Chrome riêng của ních này">Đăng nhập</button>
              <button class="btn btn-soft btn-sm" data-acc-action="details" data-id="${accountId}" aria-haspopup="dialog" title="Xem chi tiết & quản lý">Chi tiết</button>
            </div>
          </td>
        </tr>`;
    }).join("") || '<tr><td colspan="6" class="account-empty" style="text-align:center; padding:24px; color:var(--muted);">Chưa có tài khoản. Đăng nhập qua Chrome hoặc nhập cookie để bắt đầu.</td></tr>';

    if (focused.id && focused.accAction) {
      tbody.querySelector(`[data-acc-action="${CSS.escape(focused.accAction)}"][data-id="${CSS.escape(focused.id)}"]`)?.focus();
    }
    const detail = $("#accountDetailDialog");
    if (detail.open) {
      const acc = state.accounts.find((account) => account.id === detail.dataset.id);
      if (acc) renderAccountDetail(acc);
      else detail.close();
    }
  }

  // ==================== BATCH PRODUCTION TABLE ====================
  async function loadBatchRows() {
    try {
      const data = await api("/admin/batch-rows");
      const savedRows = Array.isArray(data.rows) ? data.rows : [];
      // Keep all video rows (including prompt-created streams and product-attached streams)
      const videoRows = savedRows;

      if (videoRows.length > 0) {
        let hadInvalidStatus = false;
        state.batchRows = videoRows.map((r) => {
          const isStaleStillSending =
            r.status === "error" && /still sending/i.test(String(r.error || ""));
          const isFakeDone = r.status === "done" && !r.mediaUrl;
          if (isFakeDone || isStaleStillSending) {
            hadInvalidStatus = true;
          }
          const recoveredStatus =
            (r.status === "running" && !activeClientRowIds.has(r.id)) ||
            isStaleStillSending ||
            isFakeDone
              ? r.mediaUrl
                ? "done"
                : "idle"
              : r.status || "idle";
          return {
            quality: "4K",
            duration: "20s",
            characterImage: null,
            productImage: null,
            referenceImage: null,
            ...r,
            status: recoveredStatus,
            error: isStaleStillSending ? "" : r.error || "",
            mode: r.mode || "video",
            stepOrder: 1,
          };
        });
        if (hadInvalidStatus) {
          saveBatchRows();
        }

        for (const r of state.batchRows) {
          if (!state.bulkCharacterImage && r.characterImage && r.characterImage.dataUrl) {
            state.bulkCharacterImage = { ...r.characterImage };
            if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = r.characterImage.dataUrl;
            if ($("#bulkCharacterName"))
              $("#bulkCharacterName").textContent = r.characterImage.name || "NV";
            if ($("#bulkCharacterPreviewBox"))
              $("#bulkCharacterPreviewBox").style.display = "inline-flex";
            break;
          }
        }
        syncModelUI();

        sortBatchRowsByStream();
        renderProductChips();
      } else {
        state.batchRows = [];
        renderProductChips();
        await saveBatchRows();
      }
      renderBatchTable();
    } catch (_err) {
      renderBatchTable();
    }
  }

  let saveTimer = null;
  function scheduleSaveBatchRows() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveBatchRows();
    }, 450);
  }

  async function saveBatchRows() {
    try {
      const slimRows = state.batchRows.map((r) => ({
        ...r,
        status: r.status === "running" ? "idle" : r.status,
      }));
      await api("/admin/batch-rows", {
        method: "POST",
        body: { rows: slimRows },
      });
    } catch (_err) {
      // ignore
    }
  }

  function updateBatchStats() {
    const total = state.batchRows.length;
    const selected = state.batchRows.filter((r) => r.selected).length;
    const running = state.batchRows.filter((r) => r.status === "running").length;
    const done = state.batchRows.filter((r) => r.status === "done").length;
    const queued = total - done;

    if ($("#batchStatTotal")) $("#batchStatTotal").textContent = String(total);
    if ($("#batchStatSelected")) $("#batchStatSelected").textContent = String(selected);
    if ($("#batchStatRunning")) $("#batchStatRunning").textContent = String(running);
    if ($("#batchStatDone")) $("#batchStatDone").textContent = String(done);
    if ($("#navBadgeBatch")) $("#navBadgeBatch").textContent = String(total);

    // 3-Tab badges & counters
    if ($("#navBadgeQueue")) $("#navBadgeQueue").textContent = String(queued);
    if ($("#queueTitleBadge")) $("#queueTitleBadge").textContent = `${total} luồng (${queued} chờ tạo)`;
    if ($("#navBadgeCompleted")) $("#navBadgeCompleted").textContent = String(done);
    if ($("#completedVideoCountText")) $("#completedVideoCountText").textContent = `${done} video`;
  }

  let selectedStudioRowId = null;

  function updateStudioPreview(row) {
    if (!row) {
      if ($("#studioPreviewPlaceholder")) $("#studioPreviewPlaceholder").style.display = "flex";
      if ($("#studioPreviewVideo")) $("#studioPreviewVideo").style.display = "none";
      if ($("#studioPreviewImg")) $("#studioPreviewImg").style.display = "none";
      if ($("#studioPreviewTitle")) $("#studioPreviewTitle").textContent = "Chưa chọn tác vụ";
      if ($("#studioPreviewMeta")) $("#studioPreviewMeta").textContent = "—";
      return;
    }
    selectedStudioRowId = row.id;
    $all("#batchTableBody tr").forEach((tr) => {
      tr.classList.toggle("row-selected", tr.dataset.rowId === row.id);
    });

    const isVid =
      row.mode === "video" ||
      (row.mediaUrl &&
        (row.mediaUrl.toLowerCase().endsWith(".mp4") ||
          row.mediaUrl.toLowerCase().endsWith(".webm")));
    const title =
      row.productTitle ||
      row.streamLabel ||
      row.prompt ||
      "Luồng Video";
    if ($("#studioPreviewTitle")) $("#studioPreviewTitle").textContent = title;

    const statusText =
      row.status === "done"
        ? "✓ Hoàn tất"
        : row.status === "running"
        ? `⏳ Đang tạo (${row.progressPct || 0}%)`
        : "Chờ chạy";
    if ($("#studioPreviewMeta")) {
      $("#studioPreviewMeta").innerHTML = `#${
        row.streamIndex || 1
      } · ${row.duration || "20s"} · ${row.aspectRatio || "9:16"} · <span style="color:${
        row.status === "done"
          ? "var(--badge-success)"
          : row.status === "running"
          ? "#a855f7"
          : "var(--muted)"
      }">${statusText}</span>`;
    }

    if (row.mediaUrl) {
      if ($("#studioPreviewPlaceholder")) $("#studioPreviewPlaceholder").style.display = "none";
      if (isVid) {
        const v = $("#studioPreviewVideo");
        if (v) {
          v.style.display = "block";
          if (v.src !== row.mediaUrl) v.src = row.mediaUrl;
        }
        if ($("#studioPreviewImg")) $("#studioPreviewImg").style.display = "none";
      } else {
        const img = $("#studioPreviewImg");
        if (img) {
          img.style.display = "block";
          img.src = row.mediaUrl;
        }
        if ($("#studioPreviewVideo")) $("#studioPreviewVideo").style.display = "none";
      }
      if ($("#btnStudioDownload")) {
        $("#btnStudioDownload").onclick = () => {
          const a = document.createElement("a");
          a.href = row.mediaUrl;
          a.download = row.filename || "muse-video.mp4";
          a.click();
        };
      }
    } else {
      if ($("#studioPreviewPlaceholder")) {
        $("#studioPreviewPlaceholder").style.display = "flex";
        $("#studioPreviewPlaceholder").innerHTML = `
          <div style="font-size: 38px;">${
            row.productImage?.dataUrl
              ? `<img src="${row.productImage.dataUrl}" style="width:72px; height:72px; border-radius:10px; object-fit:cover;" />`
              : "🪴"
          }</div>
          <div style="font-size: 12px; font-weight: 600; color: #d8b4fe; margin-top: 6px;">${escapeHtml(
            row.streamLabel || "Luồng video #" + (row.streamIndex || 1)
          )}</div>
          <div style="font-size: 10.5px; color: var(--text-dim); padding: 0 10px; line-height:1.4;">${escapeHtml(
            row.prompt ? row.prompt.slice(0, 80) + "..." : "Chưa có prompt"
          )}</div>
        `;
      }
      if ($("#studioPreviewVideo")) $("#studioPreviewVideo").style.display = "none";
      if ($("#studioPreviewImg")) $("#studioPreviewImg").style.display = "none";
    }

    if ($("#btnStudioRerun")) {
      $("#btnStudioRerun").onclick = () => runSingleRow(row);
    }
  }

  function renderBatchTable() {
    updateBatchStats();
    const tbody = $("#batchTableBody");
    if (!tbody) return;

    if (!state.batchRows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="10" style="text-align:center; padding: 34px; color: var(--muted)">
            <div style="display:flex; flex-direction:column; align-items:center; gap:10px">
              <div>🎬 <strong>Chưa có Luồng Video nào trong bảng.</strong> Bạn có thể bấm Tạo Luồng ngay từ Prompt cố định hoặc Ném ảnh sản phẩm vào!</div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center">
                <button type="button" class="btn btn-primary" data-empty-create-from-prompt="1">
                  ➕ Tạo Luồng từ Prompt cố định
                </button>
                <button type="button" class="btn btn-soft" data-empty-upload-products="1">
                  📦 +Ném / Chọn nhiều Ảnh Sản phẩm (Mỗi SP = 1 Luồng)
                </button>
              </div>
              <span style="font-size:11.5px">Hoặc kéo thả trực tiếp các file ảnh sản phẩm từ máy tính vào bảng này</span>
            </div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = state.batchRows
      .map((row, idx) => {
        const rowDuration = row.duration || "20s";
        const rowQuality = row.quality || "4K";
        const streamText =
          row.streamLabel ||
          (row.productImage?.name
            ? `SP (${row.productImage.name.slice(0, 9)})`
            : `Luồng #${row.streamIndex || idx + 1}`);

        let statusBadge = `<span class="badge badge-idle">Chờ chạy</span>`;
        if (row.status === "running") {
          const { pct, shortText, fullTitle } = buildCompactRunningBadgeParts(row);
          statusBadge = `
            <div class="compact-status-wrap" data-row-status-id="${row.id}" title="${escapeHtml(fullTitle)}">
              <span class="badge badge-running">${escapeHtml(shortText)}</span>
              <div class="mini-progress-track">
                <div class="mini-progress-fill" style="width:${pct}%"></div>
              </div>
            </div>`;
        } else if (row.status === "done") {
          statusBadge = `<span class="badge badge-ok">✓ Hoàn tất</span>`;
        } else if (row.status === "error") {
          statusBadge = `<span class="badge badge-fail" title="${escapeHtml(row.error)}">✕ Lỗi</span>`;
        }

        // Character Reference Image Slot (Compact)
        let charSlotHtml = `
          <button class="btn btn-soft btn-sm" style="padding:2px 5px; font-size:10px" data-row-action="upload-character" data-id="${row.id}" title="Thêm ảnh tham chiếu Nhân vật">
            👤+NV
          </button>`;
        if (row.characterImage && row.characterImage.dataUrl) {
          charSlotHtml = `
            <div style="display:inline-flex; align-items:center; gap:2px; background:var(--accent-soft); padding:1px 3px; border-radius:6px; border:1px solid var(--line-strong)">
              <img src="${row.characterImage.dataUrl}" class="ref-thumb" data-row-action="preview-character" data-id="${row.id}" title="Ảnh Nhân vật: ${escapeHtml(row.characterImage.name || "NV")}" />
              <button class="btn btn-danger btn-sm" style="padding:1px 3px;font-size:9.5px" data-row-action="clear-character" data-id="${row.id}" title="Xóa ảnh nhân vật">×</button>
            </div>`;
        }

        // Product Reference Image Slot (Compact)
        let prodSlotHtml = `
          <button class="btn btn-soft btn-sm" style="padding:2px 5px; font-size:10px" data-row-action="upload-product" data-id="${row.id}" title="Thêm ảnh tham chiếu Sản phẩm">
            📦+SP
          </button>`;
        if (row.productImage && row.productImage.dataUrl) {
          prodSlotHtml = `
            <div style="display:inline-flex; align-items:center; gap:2px; background:var(--accent-soft); padding:1px 3px; border-radius:6px; border:1px solid var(--line-strong)">
              <img src="${row.productImage.dataUrl}" class="ref-thumb" data-row-action="preview-product" data-id="${row.id}" title="Ảnh Sản phẩm: ${escapeHtml(row.productImage.name || "SP")}" />
              <button class="btn btn-danger btn-sm" style="padding:1px 3px;font-size:9.5px" data-row-action="clear-product" data-id="${row.id}" title="Xóa ảnh sản phẩm">×</button>
            </div>`;
        }

        // First-Frame / Scene Reference Image Slot (Compact)
        let refSlotHtml = `
          <button class="btn btn-sm" style="padding:2px 4px; font-size:10px" data-row-action="upload-ref" data-id="${row.id}" title="Thêm ảnh khung hình đầu / bối cảnh">
            🖼
          </button>`;
        if (row.referenceImage && row.referenceImage.dataUrl) {
          refSlotHtml = `
            <div style="display:inline-flex; align-items:center; gap:2px; background:var(--bg-soft); padding:1px 3px; border-radius:6px; border:1px solid var(--line)">
              <img src="${row.referenceImage.dataUrl}" class="ref-thumb" data-row-action="preview-ref" data-id="${row.id}" title="Ảnh khung đầu: ${escapeHtml(row.referenceImage.name || "Ref")}" />
              <button class="btn btn-danger btn-sm" style="padding:1px 3px;font-size:9.5px" data-row-action="clear-ref" data-id="${row.id}">×</button>
            </div>`;
        }

        const refHtml = `
          <div class="ref-box">
            ${charSlotHtml}
            ${prodSlotHtml}
            ${refSlotHtml}
          </div>`;

        let resultHtml = `<span style="color:var(--muted); font-size:11px">—</span>`;
        if (row.mediaUrl) {
          const isVid =
            row.mode === "video" ||
            row.mediaUrl.toLowerCase().endsWith(".mp4") ||
            row.mediaUrl.toLowerCase().endsWith(".webm");
          const fileTitle = row.filename || row.productTitle || "Video";
          resultHtml = `
            <div class="result-thumb-wrap" title="Tên file: ${escapeHtml(fileTitle)}">
              ${
                isVid
                  ? `<video src="${escapeHtml(row.mediaUrl)}" class="result-thumb" muted loop preload="metadata" data-row-action="preview-media" data-id="${row.id}"></video>`
                  : `<img src="${escapeHtml(row.mediaUrl)}" class="result-thumb" data-row-action="preview-media" data-id="${row.id}" />`
              }
              <div style="display:flex; gap:2px">
                <button class="btn btn-soft btn-sm" style="padding:2px 5px; font-size:10px" data-row-action="preview-media" data-id="${row.id}" title="Xem trước: ${escapeHtml(fileTitle)}">🔍</button>
                <a class="btn btn-sm" style="padding:2px 5px; font-size:10px" href="${escapeHtml(row.mediaUrl)}" download="${escapeHtml(row.filename || "")}" title="Tải về: ${escapeHtml(fileTitle)}">⬇</a>
              </div>
            </div>`;
        } else if (row.status === "error" && row.error) {
          resultHtml = `<span style="color:var(--danger); font-size:10.5px; display:block; max-width:98px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap" title="${escapeHtml(row.error)}">${escapeHtml(row.error)}</span>`;
        }

        const durationOptsHtml = DURATION_OPTIONS.map((d) => {
          const sec = parseInt(d, 10) || 5;
          const label = sec > 10 ? `🔗${d}` : d;
          return `<option value="${d}" ${rowDuration === d ? "selected" : ""}>${label}</option>`;
        }).join("");
        const qualityOptsHtml = QUALITY_OPTIONS.map(
          (q) => `<option value="${q}" ${rowQuality === q ? "selected" : ""}>${q}</option>`
        ).join("");

        return `
          <tr class="${row.selected ? "row-selected" : ""}" data-row-id="${row.id}">
            <td>
              <input type="checkbox" class="row-check" data-id="${row.id}" ${row.selected ? "checked" : ""} />
            </td>
            <td><strong>${idx + 1}</strong></td>
            <td>
              <span class="stream-badge" title="${escapeHtml(row.productTitle || row.filename || streamText)}">🎬 ${escapeHtml(streamText)}</span>
            </td>
            <td>
              <textarea class="cell-prompt-textarea row-prompt-input" spellcheck="false" data-id="${row.id}" title="${escapeHtml(row.prompt)}" placeholder="Prompt Tạo Video...">${escapeHtml(row.prompt)}</textarea>
            </td>
            <td><select class="select row-mode-select" data-id="${row.id}" aria-label="Loại media"><option value="video" ${row.mode!=="image"?"selected":""}>Video</option><option value="image" ${row.mode==="image"?"selected":""}>Ảnh</option></select>${refHtml}</td>
            <td>
              <div style="display:flex; gap:2px; flex-wrap:nowrap; align-items:center">
                <select class="select row-aspect-select" data-id="${row.id}" title="Tỉ lệ khung hình">
                  <option value="9:16" ${row.aspectRatio === "9:16" ? "selected" : ""}>9:16</option>
                  <option value="16:9" ${row.aspectRatio === "16:9" ? "selected" : ""}>16:9</option>
                  <option value="1:1" ${row.aspectRatio === "1:1" ? "selected" : ""}>1:1</option>
                  <option value="4:3" ${row.aspectRatio === "4:3" ? "selected" : ""}>4:3</option>
                  <option value="3:4" ${row.aspectRatio === "3:4" ? "selected" : ""}>3:4</option>
                </select>
                <select class="select row-duration-select" data-id="${row.id}" title="Thời lượng Video (>10s tự ghép)">
                  ${durationOptsHtml}
                </select>
                <select class="select row-quality-select" data-id="${row.id}" title="Chất lượng 1K / 2K / 4K">
                  ${qualityOptsHtml}
                </select>
              </div>
            </td>
            <td>
              <span class="badge badge-idle" title="${escapeHtml(row.accountName || "Tự động LRU")}">${escapeHtml((row.accountName || "Tự động").slice(0, 10))}</span>
            </td>
            <td>${statusBadge}</td>
            <td>${resultHtml}</td>
            <td class="sticky-action-col">
              <div style="display:flex; gap:3px; justify-content:center">
                <button class="btn btn-primary btn-sm" style="padding:3px 7px" data-row-action="run" data-id="${row.id}" title="Chạy tạo Video cho luồng này">▶</button>
                <button class="btn btn-danger btn-sm" style="padding:3px 6px" data-row-action="delete" data-id="${row.id}" title="Xóa luồng">🗑</button>
                ${row.taskId && row.status === "running" ? `<button class="btn btn-danger btn-sm" data-cancel-task="${escapeHtml(row.taskId)}">■</button>` : ""}
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    if (state.batchRows.length > 0) {
      const activeRow = state.batchRows.find((r) => r.id === selectedStudioRowId) || state.batchRows[0];
      updateStudioPreview(activeRow);
    } else {
      updateStudioPreview(null);
    }
  }

  async function runSingleRow(row, options = {}) {
    if (!row || !row.prompt.trim()) {
      showToast("Prompt không được để trống!", true);
      return;
    }
    if (activeClientRowIds.has(row.id)) {
      return;
    }
    if (row.taskId && row.status === "error" && /có thể vẫn|Gián đoạn|không tự gửi lại/i.test(row.error||"")) {
      if (!confirm("Yêu cầu trước có thể vẫn đang chạy trên Muse.ai. Bạn đã kiểm tra thread và muốn tạo một yêu cầu mới?")) return;
    }
    activeClientRowIds.add(row.id);
    row.mode = row.mode || "video";
    row.status = "running";
    row.error = "";
    row.mediaUrl = "";
    row.filename = "";
    row.progressPct = 5;
    row.progressText = "Đang khởi tạo trên Chrome...";
    renderBatchTable();

    try {
      const refImgs = [];
      let charImgPayload = null;
      let prodImgPayload = null;
      if (row.characterImage && row.characterImage.b64) {
        charImgPayload = {
          b64: row.characterImage.b64,
          mime: row.characterImage.mime || "image/png",
          name: row.characterImage.name || "character.png",
          role: "character",
        };
      }
      if (row.productImage && row.productImage.b64) {
        prodImgPayload = {
          b64: row.productImage.b64,
          mime: row.productImage.mime || "image/png",
          name: row.productImage.name || "product.png",
          role: "product",
        };
      }
      if (row.referenceImage && row.referenceImage.b64) {
        refImgs.push({
          b64: row.referenceImage.b64,
          mime: row.referenceImage.mime || "image/png",
          name: row.referenceImage.name || "ref.png",
          role: "reference",
        });
      }

      const startRes = await api("/admin/generate", {
        method: "POST",
        body: {
          async: true,
          rowId: row.id,
          mode: row.mode,
          prompt: row.prompt,
          aspectRatio: row.aspectRatio || "9:16",
          duration: row.duration || "20s",
          quality: row.quality || "4K",
          characterImage: charImgPayload,
          productImage: prodImgPayload,
          referenceImages: refImgs,
          linkedImageFilename: row.referenceImage?.linkedFilename || "",
          accountId: row.accountId || "",
        },
      });

      row.taskId = startRes.taskId || startRes.jobId;
      saveBatchRows();
      let res = null;
      if (startRes.async && startRes.jobId) {
        const pollStartedAt = Date.now();
        const maxPollMs = 120 * 60 * 1000; // Wait up to 120 minutes for multi-stream / long video stitching
        while (Date.now() - pollStartedAt < maxPollMs) {
          await new Promise((r) => setTimeout(r, 1500));
          let jobRes = null;
          try {
            jobRes = await api(`/admin/generate/job/${encodeURIComponent(startRes.jobId)}`);
          } catch (pollErr) {
            if (/Job not found|404/i.test(String(pollErr.message || ""))) {
              throw new Error("Tiến trình tạo video trên máy chủ đã bị ngắt hoặc hết hạn");
            }
            continue;
          }
          if (typeof jobRes.progress === "number" && jobRes.progress > 0) {
            row.progressPct = jobRes.progress;
          }
          if (jobRes.progress_text) {
            row.progressText = jobRes.progress_text;
          }
          if (jobRes.status === "done" && jobRes.result) {
            res = jobRes.result;
            break;
          }
          if (jobRes.status === "error") {
            throw new Error(jobRes.error || "Lỗi tạo video trên Chrome");
          }
        }
        if (!res) {
          throw new Error("Quá thời gian chờ Chrome tạo & ghép video hoàn tất");
        }
      } else {
        res = startRes;
      }

      if (!res || !res.mediaUrl) {
        throw new Error("Chrome chưa xuất xong file Video hoàn chỉnh");
      }

      row.status = "done";
      row.completedAt = Date.now();
      row.progressPct = 100;
      row.progressText = "Hoàn tất 100%";
      row.mediaUrl = res.mediaUrl || "";
      row.filename = res.filename || "";
      if (res.productTitle) {
        row.productTitle = res.productTitle;
      }
      row.accountName = res.accountName || row.accountName || "Muse OK";
      saveBatchRows();
      renderBatchTable();
      updateBatchStats();
      loadStatus();
    } catch (err) {
      row.status = "error";
      row.error = err.message;
      saveBatchRows();
      renderBatchTable();
      showToast(`Lỗi dòng [${row.prompt.slice(0, 28)}...]: ${err.message}`, true);
    } finally {
      activeClientRowIds.delete(row.id);
      if (!options.fromBatch && activeClientRowIds.size === 0 && !state.batchRunning) {
// Rust closes unpinned Chrome after 60 seconds idle.
        loadStatus();
      }
    }
  }

  async function runSelectedBatch() {
    if (state.license && !state.license.valid) {
      showToast("⚠️ Cần kích hoạt bản quyền Muse Studio để chạy sản xuất hàng loạt!", true);
      openLicenseModal();
      return;
    }

    sortBatchRowsByStream();
    renderProductChips();

    // Recover any stale "running" status or empty "done" status on rows that aren't actively managed by this client
    for (const r of state.batchRows) {
      if (
        (r.status === "running" && !activeClientRowIds.has(r.id)) ||
        (r.status === "done" && !r.mediaUrl)
      ) {
        r.status = r.mediaUrl ? "done" : "idle";
      }
    }

    const runnableRows = state.batchRows.filter(
      (r) => !activeClientRowIds.has(r.id) && r.prompt && r.prompt.trim()
    );

    // 1. Check explicitly selected rows
    const selectedRows = runnableRows.filter((r) => r.selected);
    const selectedPending = selectedRows.filter((r) => r.status !== "done");

    let targets = [];
    if (selectedPending.length > 0) {
      targets = selectedPending;
    } else if (selectedRows.length > 0) {
      // Only "done" rows were selected -> user wants to re-run them
      targets = selectedRows;
    } else {
      // Nothing was checked -> auto-select all pending (non-done) rows and run them!
      const allPending = runnableRows.filter((r) => r.status !== "done");
      if (allPending.length > 0) {
        allPending.forEach((r) => {
          r.selected = true;
        });
        targets = allPending;
      }
    }

    saveBatchRows();
    renderBatchTable();

    if (!targets.length) {
      if (activeClientRowIds.size > 0) {
        showToast(`⏳ Đang có ${activeClientRowIds.size} luồng đang chạy trên Chrome!`, false);
      } else {
        showToast("Vui lòng tích chọn ít nhất 1 luồng (hoặc thêm sản phẩm mới) để chạy!", true);
      }
      return;
    }

    state.batchRunning = true;
    const configuredConcurrency = Math.max(1, Number($("#bulkConcurrencySelect")?.value || 2));
    const streamConcurrency = Math.min(8, configuredConcurrency);
    try {
      await api("/admin/settings", {method:"POST",body:{maxConcurrency:streamConcurrency}});
    } catch(error) {
      // Other API jobs may already be running. The shared backend limit remains authoritative.
      showToast(error.message);
    }
    showToast(`Đã xếp ${targets.length} tác vụ; tối đa ${streamConcurrency} tác vụ đồng thời, mỗi tài khoản một tác vụ.`);

    // Submit every selected row to the durable Rust queue. The backend owns
    // concurrency; closing/reloading the WebView must not lose waiting rows.
    await Promise.all(targets.map(row=>runSingleRow(row,{fromBatch:true})));

    if (activeClientRowIds.size === 0) {
      state.batchRunning = false;
// Idle cleanup is coordinated by the Rust backend.
      loadStatus();
      const doneCount = targets.filter((r) => r.status === "done" && r.mediaUrl).length;
      const errCount = targets.filter((r) => r.status === "error").length;
      if (errCount === 0) {
        showToast(
          `✅ Đã hoàn tất toàn bộ ${doneCount}/${targets.length} Luồng sản xuất Video!`
        );
      } else {
        showToast(
          `⚠️ Đã xử lý xong: Hoàn tất ${doneCount}/${targets.length} luồng, lỗi ${errCount} luồng.`,
          errCount === targets.length
        );
      }
    }
  }

  async function downloadSelectedBatch() {
    const readyRows = state.batchRows.filter((r) => r.selected && r.mediaUrl && r.filename);
    if (!readyRows.length) {
      showToast("Chưa có dòng nào được chọn có sẵn file Video/Ảnh hoàn tất!", true);
      return;
    }

    if (window.embongDesktop && window.embongDesktop.chooseDownloadFolder) {
      const folderRes = await window.embongDesktop.chooseDownloadFolder();
      if (folderRes.canceled || !folderRes.folderPath) return;
      const filenames = readyRows.map((r) => r.filename);
      const out = await window.embongDesktop.exportMediaFiles({
        filenames,
        targetDir: folderRes.folderPath,
      });
      if (out.ok) {
        showToast(`Đã xuất ${out.copied} file vào thư mục: ${folderRes.folderPath}`);
      }
      return;
    }

    for (const r of readyRows) {
      const a = document.createElement("a");
      a.href = r.mediaUrl;
      a.download = r.filename || "muse_media";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    showToast(`Đang tải xuống ${readyRows.length} file...`);
  }

  // ==================== MEDIA GALLERY ====================
  async function loadMedia() {
    try {
      const data = await api("/admin/media");
      state.media = data.media || [];
      renderMediaGallery();
    } catch (_err) {
      // ignore
    }
  }

  function renderMediaGallery() {
    const grid = $("#mediaGalleryGrid");
    if (!grid) return;
    const filter = $("#mediaFilterSelect")?.value || "all";
    const items = state.media.filter((m) => filter === "all" || m.type === filter);

    if ($("#mediaStatTotal")) $("#mediaStatTotal").textContent = String(items.length);

    if (!items.length) {
      grid.innerHTML = `<div class="card" style="grid-column: 1 / -1; text-align:center; padding: 36px; color: var(--muted)">Chưa có Video hoặc Ảnh nào trong thư viện.</div>`;
      return;
    }

    grid.innerHTML = items
      .map((item) => {
        const kb = Math.round((item.size || 0) / 1024);
        const isVideo = item.type === "video";
        return `
          <div class="media-item">
            <div class="media-preview-wrap" data-media-preview="${escapeHtml(item.url)}" data-media-type="${item.type}" data-media-name="${escapeHtml(item.name)}">
              ${
                isVideo
                  ? `<video src="${escapeHtml(item.url)}" class="media-preview" muted loop preload="metadata"></video>
                     <div class="media-play-overlay">
                       <div class="media-play-icon">▶</div>
                     </div>`
                  : `<img src="${escapeHtml(item.url)}" class="media-preview" alt="${escapeHtml(item.name)}" />`
              }
              <div class="media-type-pill">${isVideo ? "🎬 Video" : "🖼 Ảnh"}</div>
            </div>
            <div class="media-meta">
              <div class="media-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
              <div class="media-subtext">
                <span>${kb} KB</span>
                <span>${formatTimeAgo(item.created_at)}</span>
              </div>
              <div class="media-actions">
                <button class="btn btn-soft btn-sm" style="flex:1" data-media-preview="${escapeHtml(item.url)}" data-media-type="${item.type}" data-media-name="${escapeHtml(item.name)}">🔍 Xem</button>
                <a class="btn btn-sm btn-soft" href="${escapeHtml(item.url)}" download="${escapeHtml(item.name)}" title="Tải xuống">⬇</a>
                <button class="btn btn-danger btn-sm" data-media-delete="${escapeHtml(item.name)}" title="Xóa">🗑</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    if (state.batchRows.length > 0) {
      const activeRow = state.batchRows.find((r) => r.id === selectedStudioRowId) || state.batchRows[0];
      updateStudioPreview(activeRow);
    } else {
      updateStudioPreview(null);
    }
  }

  // ==================== COMPLETED VIDEOS GALLERY (TAB 3) ====================
  async function loadCompletedVideos() {
    try {
      const data = await api("/admin/media");
      state.media = data.media || [];
    } catch (_err) {
      // ignore
    }
    renderCompletedVideosGrid();
  }

  function renderCompletedVideosGrid() {
    const grid = $("#completedVideosGrid");
    if (!grid) return;

    const searchTerm = ($("#completedSearchInput")?.value || "").toLowerCase().trim();

    // 1. Collect completed items from batchRows
    const completedItems = [];
    const seenUrls = new Set();

    for (const r of state.batchRows) {
      const vidUrl = r.mediaUrl || r.videoUrl;
      if (r.status === "done" && vidUrl) {
        seenUrls.add(vidUrl);
        completedItems.push({
          id: r.id,
          source: "batch",
          title: r.productTitle || r.productName || r.prompt || `Video Shopee #${r.streamIndex || 1}`,
          prompt: r.prompt || "",
          url: vidUrl,
          aspectRatio: r.aspectRatio || "9:16",
          duration: r.duration || "20s",
          quality: r.quality || "4K",
          accountName: r.accountName || "Tự động",
          productThumb: r.productImage?.dataUrl || "",
          modelThumb: r.characterImage?.dataUrl || "",
          filename: r.filename || `Shopee_Video_${r.streamIndex || 1}.mp4`,
          timestamp: r.completedAt || r.updatedAt || Date.now(),
          museUrl: r.threadUrl || r.museTaskUrl || "",
        });
      }
    }

    // 2. Also incorporate completed videos from server media folder
    if (Array.isArray(state.media)) {
      for (const m of state.media) {
        if (m.type === "video" || (m.name && m.name.endsWith(".mp4"))) {
          if (!seenUrls.has(m.url)) {
            seenUrls.add(m.url);
            completedItems.push({
              id: `media_${m.name}`,
              source: "media",
              title: m.name,
              prompt: "",
              url: m.url,
              aspectRatio: "9:16",
              duration: "20s",
              quality: "HD",
              accountName: "Muse.ai",
              productThumb: "",
              modelThumb: "",
              filename: m.name,
              timestamp: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
              museUrl: "",
            });
          }
        }
      }
    }

    // Sort newest first
    completedItems.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    // Update count in UI
    const count = completedItems.length;
    if ($("#navBadgeCompleted")) $("#navBadgeCompleted").textContent = String(count);
    if ($("#completedVideoCountText")) $("#completedVideoCountText").textContent = `${count} video`;

    // Filter by search
    const filtered = completedItems.filter((item) => {
      if (!searchTerm) return true;
      return (
        item.title.toLowerCase().includes(searchTerm) ||
        item.prompt.toLowerCase().includes(searchTerm) ||
        item.filename.toLowerCase().includes(searchTerm)
      );
    });

    if (filtered.length === 0) {
      if (count === 0) {
        grid.innerHTML = `
          <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px; background: rgba(18, 14, 34, 0.6); border: 1px dashed rgba(168, 85, 247, 0.3); border-radius: 12px;">
            <div style="font-size: 42px; margin-bottom: 12px;">🎬</div>
            <div style="font-size: 16px; font-weight: 700; color: #fff;">Chưa có video nào hoàn thành</div>
            <div style="font-size: 12px; color: var(--text-dim); margin-top: 6px; max-width: 480px; margin-left: auto; margin-right: auto; line-height: 1.5;">
              Các video sau khi hoàn tất tạo từ link Shopee sẽ xuất hiện tại đây. Bạn có thể xem trực tiếp hoặc mở thư mục lưu trên máy Mac.
            </div>
            <button class="btn btn-primary" style="margin-top: 16px; padding: 9px 18px; font-size: 13px;" id="btnGoToBatchFromCompleted">
              ⚡ Đến trang Tạo video ngay
            </button>
          </div>
        `;
        $("#btnGoToBatchFromCompleted")?.addEventListener("click", () => switchView("batch"));
      } else {
        grid.innerHTML = `
          <div style="grid-column: 1 / -1; text-align: center; padding: 40px 20px; color: var(--text-dim);">
            🔍 Không tìm thấy video nào phù hợp với từ khóa "${escapeHtml(searchTerm)}".
          </div>
        `;
      }
      return;
    }

    grid.innerHTML = filtered
      .map((item) => {
        const timeAgo = formatTimeAgo(item.timestamp);
        return `
          <div class="completed-video-card" data-video-id="${escapeHtml(item.id)}">
            <video
              src="${escapeHtml(item.url)}"
              class="completed-video-player"
              controls
              playsinline
              preload="metadata"
            ></video>
            <div class="completed-video-info">
              <div class="completed-video-title" title="${escapeHtml(item.title)}">
                ${escapeHtml(item.title)}
              </div>
              <div class="completed-video-meta">
                <span style="display: flex; gap: 4px; align-items: center;">
                  <span class="badge" style="background: rgba(168,85,247,0.2); color: #c084fc; font-size: 10px;">${escapeHtml(item.aspectRatio)}</span>
                  <span class="badge" style="background: rgba(59,130,246,0.2); color: #60a5fa; font-size: 10px;">${escapeHtml(item.duration)}</span>
                  <span class="badge" style="background: rgba(34,197,94,0.2); color: #4ade80; font-size: 10px;">${escapeHtml(item.quality)}</span>
                </span>
                <span>${timeAgo}</span>
              </div>
              ${
                item.prompt
                  ? `<div style="font-size: 10.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(item.prompt)}">
                      💬 ${escapeHtml(item.prompt)}
                    </div>`
                  : ""
              }
              <div class="completed-video-actions">
                <a
                  class="btn btn-soft btn-xs"
                  href="${escapeHtml(item.url)}"
                  download="${escapeHtml(item.filename)}"
                  title="Tải video về máy Mac"
                  style="flex: 1; text-align: center; text-decoration: none;"
                >
                  ⬇ Tải về
                </a>
                <button
                  class="btn btn-soft btn-xs btn-open-video-folder"
                  title="Mở thư mục lưu trữ video trên Mac"
                  type="button"
                >
                  📂 Finder
                </button>
                ${
                  item.museUrl
                    ? `<button class="btn btn-soft btn-xs btn-open-thread-link" data-url="${escapeHtml(item.museUrl)}" title="Xem thread trên Muse.ai" type="button">🔗 Muse</button>`
                    : ""
                }
                <button
                  class="btn btn-danger btn-xs btn-del-completed"
                  data-id="${escapeHtml(item.id)}"
                  data-source="${escapeHtml(item.source)}"
                  data-url="${escapeHtml(item.url)}"
                  title="Xóa video khỏi danh sách"
                  type="button"
                >
                  🗑
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // ==================== TASKS & LOGS ====================
  async function loadTasksAndLogs() {
    try {
      const [tData, lData] = await Promise.all([api("/admin/tasks"), api("/admin/logs")]);
      state.tasks = tData.tasks || [];
      state.logs = lData.logs || [];

      const tbody = $("#tasksTableBody");
      if (tbody) {
        if (!state.tasks.length) {
          tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--muted)">Chưa có tiến trình nào.</td></tr>`;
        } else {
          tbody.innerHTML = state.tasks
            .map((t) => {
              let badge = `<span class="badge badge-running">Đang chạy</span>`;
              if (t.status === "succeeded") badge = `<span class="badge badge-ok">Thành công</span>`;
              if (["failed","interrupted","cancelled"].includes(t.status))
                badge = `<span class="badge badge-fail" title="${escapeHtml(t.error)}">Lỗi</span>`;
              if (t.status === "queued") badge = `<span class="badge badge-idle">Chờ lượt</span>`;
              if (t.status === "recovering") badge = `<span class="badge badge-running">Khôi phục</span>`;
              const action = ["queued","running","recovering"].includes(t.status) ? `<button class="btn btn-danger btn-sm" data-cancel-task="${escapeHtml(t.id)}">Dừng</button>` : t.thread_url ? `<button class="btn btn-soft btn-sm" data-open-thread="${escapeHtml(t.thread_url)}">Xem thread</button>` : "";
              const sec = t.duration_ms ? `${(t.duration_ms / 1000).toFixed(1)}s` : "—";
              return `
                <tr>
                  <td><code>${escapeHtml(t.id)}</code></td>
                  <td><strong>${escapeHtml(t.type)}</strong> · ${escapeHtml(t.model)}</td>
                  <td title="${escapeHtml(t.prompt)}">${escapeHtml(String(t.prompt || "").slice(0, 70))}</td>
                  <td>${badge}</td>
                  <td>${sec} ${action}</td>
                </tr>`;
            })
            .join("");
        }
      }

      const logBox = $("#engineLogsBox");
      if (logBox) {
        logBox.textContent = state.logs.length
          ? state.logs.map((l) => `[${l.time}] [${l.level.toUpperCase()}] ${l.message}`).join("\n")
          : "Chưa có nhật ký hoạt động.";
      }
    } catch (_err) {
      // ignore
    }
  }

  // ==================== MODAL PREVIEW ====================
  function openMediaPreview(url, type, title) {
    const modal = $("#mediaPreviewModal");
    const body = $("#modalMediaBody");
    const titleEl = $("#modalMediaTitle");
    const dlBtn = $("#modalDownloadBtn");
    if (!modal || !body) return;

    titleEl.textContent = title || "Xem trước Media";
    dlBtn.href = url;
    dlBtn.download = title || "muse_media";

    if (type === "video" || url.endsWith(".mp4") || url.endsWith(".webm")) {
      body.innerHTML = `<video src="${escapeHtml(url)}" controls autoplay style="max-width:100%; max-height:72vh; border-radius:10px; background:#000"></video>`;
    } else {
      body.innerHTML = `<img src="${escapeHtml(url)}" style="max-width:100%; max-height:72vh; border-radius:10px" />`;
    }
    modal.classList.remove("hidden");
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Delegated click listener on document for tab navigation (100% reliable)
    document.addEventListener("click", (e) => {
      const btn = e.target.closest(".nav-item");
      if (btn && btn.dataset.view) {
        switchView(btn.dataset.view);
      }
    });

    $all(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    $("#themeToggleBtn")?.addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    $("#zoomOutBtn")?.addEventListener("click", () => applyZoom(state.zoom - 5));
    $("#zoomInBtn")?.addEventListener("click", () => applyZoom(state.zoom + 5));
    $("#zoomValueText")?.addEventListener("click", () => {
      applyZoom(100);
      showToast("Đã đặt lại tỉ lệ thu phóng 100%");
    });

    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          applyZoom(state.zoom + 5);
        } else if (e.key === "-") {
          e.preventDefault();
          applyZoom(state.zoom - 5);
        } else if (e.key === "0") {
          e.preventDefault();
          applyZoom(100);
        }
      }
    });

    window.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          applyZoom(state.zoom + (e.deltaY < 0 ? 5 : -5));
        }
      },
      { passive: false }
    );

    $("#btnToggleBulkDrawer")?.addEventListener("click", () => {
    const drawer = $("#bulkSetupDrawer");
    const toggle = $("#btnToggleBulkDrawer");
    if (!drawer || !toggle) return;
    const collapsed = drawer.classList.toggle("hidden");
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.textContent = collapsed ? "Mở thiết lập" : "Thu gọn thiết lập";
    });

    $("#btnQuickAiPrompts")?.addEventListener("click", () => {
      switchView("chat");
      $("#scriptTopicInput")?.focus();
    });

    // Studio Mode Switcher
    $("#btnModeFree")?.addEventListener("click", () => {
      $("#btnModeFree")?.classList.add("active");
      $("#btnModeModel")?.classList.remove("active");
      if ($("#formModeFree")) $("#formModeFree").style.display = "flex";
      if ($("#formModeModel")) $("#formModeModel").style.display = "none";
    });
    $("#btnModeModel")?.addEventListener("click", () => {
      $("#btnModeModel")?.classList.add("active");
      $("#btnModeFree")?.classList.remove("active");
      if ($("#formModeFree")) $("#formModeFree").style.display = "none";
      if ($("#formModeModel")) $("#formModeModel").style.display = "flex";
    });

    // Studio Aspect Ratio Grid
    $all("#aspectPillGrid .aspect-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        $all("#aspectPillGrid .aspect-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        const val = pill.dataset.val;
        if ($("#bulkAspectSelect")) {
          $("#bulkAspectSelect").value = val;
          $("#bulkAspectSelect").dispatchEvent(new Event("change"));
        }
      });
    });

    // Character Lock Switch
    $("#toggleLockCharacter")?.addEventListener("click", (e) => {
      e.currentTarget.classList.toggle("off");
    });

    // Studio Advanced Settings Accordion
    $("#btnToggleAdvanced")?.addEventListener("click", () => {
      const box = $("#studioAdvancedBox");
      const arrow = $("#accordionArrowIcon");
      if (!box) return;
      if (box.style.display === "none") {
        box.style.display = "flex";
        if (arrow) arrow.textContent = "▾";
      } else {
        box.style.display = "none";
        if (arrow) arrow.textContent = "▸";
      }
    });

    // Studio Dropzone Click Triggers
    $("#productDropZone")?.addEventListener("click", (e) => {
      if (e.target.closest("button") || e.target.closest("input")) return;
      triggerBulkProductUpload();
    });
    $("#bulkModelDropZone")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "bulk";
      $("#hiddenCharacterImageInput")?.click();
    });
    $("#bulkOutfitDropZone")?.addEventListener("click", () => {
      triggerBulkProductUpload();
    });

    // ============================================================
    // SHOPEE BATCH VIDEO STUDIO & REVIEW PRESET MANAGER
    // ============================================================

    // Preset Selection Change
    $("#selectReviewPreset")?.addEventListener("change", (e) => {
      state.selectedPresetId = e.target.value;
      localStorage.setItem("muse_selected_preset_id", state.selectedPresetId);
      updatePresetPreviewHint();
    });

    // Preset Manager Modal
    const syncPresetModalFields = () => {
      const sel = $("#presetModalSelect");
      const nameInput = $("#presetModalNameInput");
      const tplInput = $("#presetModalTemplateInput");
      if (!sel || !nameInput || !tplInput) return;
      const targetId = sel.value;
      const current = state.reviewPresets.find((p) => p.id === targetId);
      if (current) {
        nameInput.value = current.name;
        tplInput.value = current.template;
      }
    };

    const openPresetModal = () => {
      const modal = $("#presetManagerModal");
      const sel = $("#presetModalSelect");
      if (!modal || !sel) return;
      sel.innerHTML = state.reviewPresets
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}"${p.id === state.selectedPresetId ? " selected" : ""}>${escapeHtml(p.name)}</option>`
        )
        .join("");
      syncPresetModalFields();
      modal.classList.remove("hidden");
    };

    $("#btnManagePresets")?.addEventListener("click", openPresetModal);
    $("#presetModalSelect")?.addEventListener("change", syncPresetModalFields);

    $("#btnClosePresetModal")?.addEventListener("click", () => {
      $("#presetManagerModal")?.classList.add("hidden");
    });
    $("#btnPresetModalCancel")?.addEventListener("click", () => {
      $("#presetManagerModal")?.classList.add("hidden");
    });

    // Tag variable buttons in Modal
    $all(".tag-var-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tag = btn.dataset.var;
        const textarea = $("#presetModalTemplateInput");
        if (!textarea || !tag) return;
        const start = textarea.selectionStart || textarea.value.length;
        const end = textarea.selectionEnd || textarea.value.length;
        const oldVal = textarea.value;
        textarea.value = oldVal.substring(0, start) + tag + oldVal.substring(end);
        textarea.selectionStart = textarea.selectionEnd = start + tag.length;
        textarea.focus();
      });
    });

    $("#btnPresetModalNew")?.addEventListener("click", () => {
      const nameInput = $("#presetModalNameInput");
      const tplInput = $("#presetModalTemplateInput");
      const sel = $("#presetModalSelect");
      if (sel) sel.value = "";
      if (nameInput) {
        nameInput.value = "Phong cách mới " + (state.reviewPresets.length + 1);
        nameInput.focus();
      }
      if (tplInput) {
        tplInput.value = "Video quảng cáo cho sản phẩm {ten_sp}, góc quay cận cảnh mượt mà, ánh sáng studio sang trọng, 4K.";
      }
    });

    $("#btnPresetModalSave")?.addEventListener("click", () => {
      const sel = $("#presetModalSelect");
      const nameInput = $("#presetModalNameInput");
      const tplInput = $("#presetModalTemplateInput");
      if (!nameInput || !tplInput) return;
      const name = nameInput.value.trim();
      const template = tplInput.value.trim();
      if (!name) {
        showToast("Vui lòng nhập tên phong cách!", true);
        nameInput.focus();
        return;
      }
      if (!template) {
        showToast("Vui lòng nhập nội dung mẫu prompt!", true);
        tplInput.focus();
        return;
      }

      const targetId = sel ? sel.value : "";
      if (targetId && state.reviewPresets.some((p) => p.id === targetId)) {
        // Update existing preset
        const cur = state.reviewPresets.find((p) => p.id === targetId);
        if (cur) {
          cur.name = name;
          cur.template = template;
        }
      } else {
        // Add new preset
        const newId = "preset_" + Date.now();
        state.reviewPresets.push({ id: newId, name, template });
        state.selectedPresetId = newId;
      }
      saveReviewPresets();
      renderReviewPresetOptions();
      $("#presetManagerModal")?.classList.add("hidden");
      showToast("💾 Đã lưu preset phong cách thành công!");
    });

    $("#btnPresetModalDelete")?.addEventListener("click", () => {
      const sel = $("#presetModalSelect");
      if (!sel || !sel.value) return;
      if (state.reviewPresets.length <= 1) {
        showToast("Cần giữ lại ít nhất 1 phong cách!", true);
        return;
      }
      const targetId = sel.value;
      state.reviewPresets = state.reviewPresets.filter((p) => p.id !== targetId);
      state.selectedPresetId = state.reviewPresets[0]?.id || "unboxing_ugc";
      saveReviewPresets();
      renderReviewPresetOptions();
      openPresetModal();
      showToast("Đã xóa preset phong cách.");
    });

    $("#btnPresetModalResetDefault")?.addEventListener("click", () => {
      state.reviewPresets = [...DEFAULT_REVIEW_PRESETS];
      state.selectedPresetId = state.reviewPresets[0].id;
      saveReviewPresets();
      renderReviewPresetOptions();
      openPresetModal();
      showToast("Đã khôi phục 5 phong cách mặc định!");
    });

    // Shopee Batch URLs textarea & actions
    const updateShopeeLinkCount = () => {
      const textarea = $("#inputShopeeBatchUrls");
      const badge = $("#shopeeLinkCountBadge");
      if (!textarea) return;
      const text = textarea.value || "";
      const lines = text
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 5 && (l.includes("shopee") || l.includes("shp.ee") || l.startsWith("http")));
      if (badge) badge.textContent = `${lines.length} link`;
      const videosPerLink = $("#selectVideosPerLink")?.value || "1";
      const totalEstimated = lines.length * (videosPerLink === "all" ? 5 : parseInt(videosPerLink, 10) || 1);
      const detail = $("#batchSummaryDetail");
      if (detail) {
        detail.textContent = `${lines.length} link Shopee · Dự kiến: ${totalEstimated} video`;
      }
    };

    $("#inputShopeeBatchUrls")?.addEventListener("input", updateShopeeLinkCount);
    $("#selectVideosPerLink")?.addEventListener("change", updateShopeeLinkCount);

    $("#btnPasteShopeeBatch")?.addEventListener("click", async () => {
      const textarea = $("#inputShopeeBatchUrls");
      if (!textarea) return;
      try {
        if (navigator.clipboard && navigator.clipboard.readText) {
          const text = await navigator.clipboard.readText();
          if (text) {
            textarea.value = (textarea.value ? textarea.value.trim() + "\n" : "") + text.trim();
            updateShopeeLinkCount();
            showToast("📋 Đã dán link từ Clipboard!");
            return;
          }
        }
      } catch (_err) {}
      textarea.focus();
      showToast("Vui lòng nhấn ⌘+V để dán link vào ô.");
    });

    document.addEventListener("keydown", async (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "v" || e.key === "V")) {
        const active = document.activeElement;
        if (!active || (active.tagName !== "INPUT" && active.tagName !== "TEXTAREA")) {
          const textarea = $("#inputShopeeBatchUrls");
          if (textarea && $("#view-batch")?.classList.contains("active")) {
            try {
              if (navigator.clipboard && navigator.clipboard.readText) {
                const text = await navigator.clipboard.readText();
                if (text && (text.includes("shopee") || text.includes("shp.ee") || text.startsWith("http"))) {
                  e.preventDefault();
                  textarea.value = (textarea.value ? textarea.value.trim() + "\n" : "") + text.trim();
                  updateShopeeLinkCount();
                  showToast("📋 Đã dán link Shopee từ Clipboard!");
                }
              }
            } catch (_) {}
          }
        }
      }
    });

    $("#btnClearShopeeBatch")?.addEventListener("click", () => {
      const textarea = $("#inputShopeeBatchUrls");
      if (textarea) {
        textarea.value = "";
        updateShopeeLinkCount();
      }
    });

    $("#btnSampleShopeeBatch")?.addEventListener("click", () => {
      const textarea = $("#inputShopeeBatchUrls");
      if (textarea) {
        textarea.value =
          "https://shopee.vn/product/88201679/17855010642\nhttps://s.shopee.vn/sample1\nhttps://s.shopee.vn/sample2";
        updateShopeeLinkCount();
        showToast("Đã dán 3 link mẫu thử nghiệm.");
      }
    });

    $("#btnUploadCustomMedia")?.addEventListener("click", () => {
      triggerBulkProductUpload();
    });

    function syncModelUI() {
      const charImg = state.bulkCharacterImage;
      const emptyBox = $("#modelEmptyState");
      const activeBox = $("#modelActiveState");
      const thumb = $("#modelLargeThumb");
      const nameLabel = $("#modelLargeName");

      if (charImg && (charImg.dataUrl || charImg.b64)) {
        if (thumb) thumb.src = charImg.dataUrl || `data:${charImg.mime || "image/jpeg"};base64,${charImg.b64}`;
        if (nameLabel) nameLabel.textContent = charImg.name || "Ảnh người mẫu AI";
        if (emptyBox) emptyBox.style.display = "none";
        if (activeBox) activeBox.style.display = "flex";
      } else {
        if (emptyBox) emptyBox.style.display = "flex";
        if (activeBox) activeBox.style.display = "none";
      }
    }

    function clearModelImage() {
      state.bulkCharacterImage = null;
      syncModelUI();
      if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "none";
      if ($("#modelPreviewContainer")) $("#modelPreviewContainer").style.display = "none";
      if ($("#selectModelOption")) $("#selectModelOption").value = "none";
      for (const r of state.batchRows) {
        if (r.status !== "running" && r.status !== "done") {
          r.characterImage = null;
        }
      }
      saveBatchRows();
      renderBatchTable();
    }

    // Direct Model Upload & Control Events
    $("#btnUploadModelDirect")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "bulk";
      $("#hiddenCharacterImageInput")?.click();
    });

    $("#btnChangeModelDirect")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "bulk";
      $("#hiddenCharacterImageInput")?.click();
    });

    $("#btnNoModelOption")?.addEventListener("click", () => {
      clearModelImage();
      showToast("Đã chọn: Không dùng người mẫu (Chỉ quay cận cảnh sản phẩm).");
    });

    $("#btnClearModelDirect")?.addEventListener("click", () => {
      clearModelImage();
      showToast("Đã bỏ người mẫu (Chỉ quay cận cảnh sản phẩm).");
    });

    // Model empty dropzone drag and drop & click
    const modelDropZone = $("#modelEmptyState");
    if (modelDropZone) {
      modelDropZone.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        state.pendingCharacterTarget = "bulk";
        $("#hiddenCharacterImageInput")?.click();
      });
      modelDropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        modelDropZone.classList.add("dragover");
      });
      modelDropZone.addEventListener("dragleave", () => {
        modelDropZone.classList.remove("dragover");
      });
      modelDropZone.addEventListener("drop", async (e) => {
        e.preventDefault();
        modelDropZone.classList.remove("dragover");
        const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
        if (!files.length) return;
        const file = files[0];
        const reader = new FileReader();
        reader.onload = (ev) => {
          const dataUrl = ev.target.result;
          const comma = dataUrl.indexOf(",");
          const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
          state.bulkCharacterImage = {
            name: file.name,
            mime: file.type || "image/png",
            dataUrl,
            b64,
            role: "character",
          };
          syncModelUI();
          for (const r of state.batchRows) {
            if (r.status !== "running" && r.status !== "done") {
              r.characterImage = { ...state.bulkCharacterImage };
            }
          }
          saveBatchRows();
          renderBatchTable();
          showToast(`👤 Đã chọn ảnh Người mẫu [${file.name}]!`);
        };
        reader.readAsDataURL(file);
      });
    }

    // Legacy Model selector compatibility
    $("#selectModelOption")?.addEventListener("change", (e) => {
      const val = e.target.value;
      const previewBox = $("#modelPreviewContainer");
      if (val === "none") {
        clearModelImage();
      } else if (val === "custom") {
        if (state.bulkCharacterImage) {
          if (previewBox) previewBox.style.display = "inline-flex";
          syncModelUI();
        } else {
          state.pendingCharacterTarget = "bulk";
          $("#hiddenCharacterImageInput")?.click();
        }
      }
    });

    $("#btnChangeModelImage")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "bulk";
      $("#hiddenCharacterImageInput")?.click();
    });

    $("#btnClearModelImage")?.addEventListener("click", () => {
      clearModelImage();
    });

    // ============================================================
    // BATCH SHOPEE MEDIA EXTRACTOR & QUEUE GENERATION
    // ============================================================
    const processShopeeBatch = async () => {
      const textarea = $("#inputShopeeBatchUrls");
      const btn = $("#btnStartShopeeBatch");
      const progBox = $("#shopeeBatchProgressContainer");
      const progBar = $("#shopeeBatchProgressBar");
      const progText = $("#shopeeBatchProgressText");
      if (!textarea || !btn) return;

      const rawText = textarea.value.trim();
      if (!rawText) {
        showToast("Vui lòng dán ít nhất 1 link Shopee!", true);
        textarea.focus();
        return;
      }

      const rawLines = rawText
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 5);

      const validUrls = rawLines.filter((l) => l.includes("shopee") || l.includes("shp.ee") || l.startsWith("http"));

      if (validUrls.length === 0) {
        showToast("Không tìm thấy link Shopee hợp lệ! Vui lòng kiểm tra lại link.", true);
        return;
      }

      const currentPreset = state.reviewPresets.find((p) => p.id === state.selectedPresetId) || state.reviewPresets[0];
      const template = currentPreset ? currentPreset.template : DEFAULT_REVIEW_PRESETS[0].template;

      const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
      const duration = $("#bulkDurationSelect")?.value || "20s";
      const quality = $("#bulkQualitySelect")?.value || "4K";
      const accountId = $("#bulkAccountSelect")?.value || "";
      const accObj = state.accounts.find((a) => a.id === accountId);
      const accountName = accObj ? accObj.name : "Tự động LRU";
      const videosPerLink = $("#selectVideosPerLink")?.value || "1";

      const origBtnHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span style="display:inline-block;animation:spin 1s linear infinite;margin-right:6px;">⚡</span><span>Đang xử lý ${validUrls.length} link...</span>`;
      if (progBox) progBox.style.display = "flex";
      if (progBar) progBar.style.width = "5%";
      if (progText) progText.textContent = `Chuẩn bị quét ${validUrls.length} sản phẩm Shopee...`;

      // Uncheck done rows so new streams are active
      for (const r of state.batchRows) {
        if (r.status === "done") {
          r.selected = false;
        }
      }

      let totalNewStreams = 0;
      let failedCount = 0;

      for (let i = 0; i < validUrls.length; i++) {
        const link = validUrls[i];
        const percent = Math.round(((i + 1) / validUrls.length) * 100);
        if (progBar) progBar.style.width = `${Math.min(95, percent)}%`;
        if (progText) progText.textContent = `⏳ Đang quét link ${i + 1}/${validUrls.length}...`;

        try {
          const res = await api("/admin/shopee/extract", {
            method: "POST",
            body: { url: link },
          });

          if (!res || !res.ok) {
            failedCount++;
            console.warn(`Lỗi quét link [${link}]:`, res?.error);
            continue;
          }

          const images = res.images || [];
          if (!images.length) {
            failedCount++;
            continue;
          }

          // Filter images according to videosPerLink
          let chosenImages = [];
          if (videosPerLink === "1") {
            chosenImages = images.slice(0, 1);
          } else if (videosPerLink === "2") {
            chosenImages = images.slice(0, 2);
          } else if (videosPerLink === "3") {
            chosenImages = images.slice(0, 3);
          } else {
            chosenImages = images;
          }

          const prodTitle = res.title || res.clean_title || "Sản phẩm Shopee";
          const shortProdTitle = prodTitle.slice(0, 22);

          // Resolve template with variables
          let promptText = template
            .replace(/\{ten_sp\}/g, prodTitle)
            .replace(/\{mo_ta\}/g, res.description ? res.description.slice(0, 120) : "")
            .replace(
              /\{thong_so\}/g,
              Array.isArray(res.attributes)
                ? res.attributes.map((a) => `${a.name}: ${a.value}`).slice(0, 3).join(", ")
                : ""
            )
            .replace(/\{nguoi_mau\}/g, state.bulkCharacterImage ? (state.bulkCharacterImage.name || "người mẫu") : "");

          for (let j = 0; j < chosenImages.length; j++) {
            const img = chosenImages[j];
            const nextIdx = state.batchRows.length + 1;
            const streamId = `stream_shopee_${Date.now()}_${nextIdx}`;
            const streamLabel =
              chosenImages.length > 1
                ? `Luồng SP #${nextIdx} (${shortProdTitle} #${j + 1})`
                : `Luồng SP #${nextIdx} (${shortProdTitle})`;

            state.batchRows.push({
              id: uid(),
              selected: true,
              streamId,
              streamIndex: nextIdx,
              streamLabel,
              productName: prodTitle,
              createdAt: Date.now(),
              stepOrder: 1,
              mode: "video",
              prompt: promptText,
              aspectRatio,
              duration,
              quality,
              characterImage: state.bulkCharacterImage ? { ...state.bulkCharacterImage } : null,
              productImage: { ...img, id: streamId },
              referenceImage: null,
              linkedImageRowId: "",
              accountId,
              accountName,
              status: "idle",
              mediaUrl: "",
              filename: "",
              error: "",
            });
            totalNewStreams++;
          }

          sortBatchRowsByStream();
          renderProductChips();
          saveBatchRows();
          renderBatchTable();

          if (progText) {
            progText.textContent = `✅ Xong ${i + 1}/${validUrls.length}: ${shortProdTitle} (+${chosenImages.length} video)`;
          }
        } catch (err) {
          failedCount++;
          console.error(`Lỗi quét Shopee [${link}]:`, err);
        }
      }

      if (progBar) progBar.style.width = "100%";
      if (progText) {
        progText.textContent = `🎉 Hoàn tất! Đã tạo ${totalNewStreams} luồng video từ ${validUrls.length - failedCount} sản phẩm.`;
      }

      btn.disabled = false;
      btn.innerHTML = origBtnHtml;

      if (totalNewStreams > 0) {
        showToast(`🎉 Đã đưa ${totalNewStreams} video vào Hàng chờ! Đang chuyển sang Hàng chờ...`);
        setTimeout(() => {
          switchView("queue");
        }, 500);
      } else {
        showToast("Không tạo được luồng nào. Vui lòng kiểm tra lại danh sách link Shopee!", true);
      }
    };

    $("#btnStartShopeeBatch")?.addEventListener("click", processShopeeBatch);

    $("#btnRunAllQueue")?.addEventListener("click", async () => {
      if (state.batchRows.length === 0) {
        showToast("Hàng đợi đang trống! Vui lòng dán link Shopee và bấm Quét Media trước.", true);
        return;
      }
      await runSelectedBatch();
    });

    // Fallback single extractor
    const handleExtractShopee = async () => {
      const input = $("#inputShopeeUrl");
      if (!input) return;
      const url = (input.value || "").trim();
      if (!url) return;
      const batchArea = $("#inputShopeeBatchUrls");
      if (batchArea) {
        batchArea.value = url;
        updateShopeeLinkCount();
        await processShopeeBatch();
      }
    };
    $("#btnExtractShopee")?.addEventListener("click", handleExtractShopee);

    // Queue Search Filter
    $("#queueSearchInput")?.addEventListener("input", (e) => {
      const term = (e.target.value || "").toLowerCase().trim();
      $all("#batchTableBody tr").forEach((tr) => {
        if (!term) {
          tr.style.display = "";
          return;
        }
        const text = tr.textContent.toLowerCase();
        tr.style.display = text.includes(term) ? "" : "none";
      });
    });

    // Queue Sort Selector
    $("#queueSortSelect")?.addEventListener("change", (e) => {
      const sortVal = e.target.value;
      if (sortVal === "oldest") {
        state.batchRows.sort((a, b) => (a.id || "").localeCompare(b.id || ""));
      } else if (sortVal === "status") {
        state.batchRows.sort((a, b) => (a.status || "").localeCompare(b.status || ""));
      } else {
        state.batchRows.sort((a, b) => (b.id || "").localeCompare(a.id || ""));
      }
      renderBatchTable();
    });

    // Queue Filter Pills
    $("#pillFilterAll")?.addEventListener("click", () => {
      $all(".filter-pills-wrap .f-pill").forEach((p) => p.classList.remove("active"));
      $("#pillFilterAll")?.classList.add("active");
      $all("#batchTableBody tr").forEach((tr) => (tr.style.display = ""));
    });
    $("#pillFilterDone")?.addEventListener("click", () => {
      $all(".filter-pills-wrap .f-pill").forEach((p) => p.classList.remove("active"));
      $("#pillFilterDone")?.classList.add("active");
      $all("#batchTableBody tr").forEach((tr) => {
        const isDone = tr.querySelector(".badge-ok");
        tr.style.display = isDone ? "" : "none";
      });
    });
    $("#pillFilterRunning")?.addEventListener("click", () => {
      $all(".filter-pills-wrap .f-pill").forEach((p) => p.classList.remove("active"));
      $("#pillFilterRunning")?.classList.add("active");
      $all("#batchTableBody tr").forEach((tr) => {
        const isRunning = tr.querySelector(".badge-running");
        tr.style.display = isRunning ? "" : "none";
      });
    });

    // Studio Preview Action Buttons
    $("#btnStudioFullscreen")?.addEventListener("click", () => {
      const v = $("#studioPreviewVideo");
      if (v && v.src) {
        if (v.requestFullscreen) v.requestFullscreen();
        else openMediaPreview(v.src, "video", $("#studioPreviewTitle")?.textContent);
      }
    });
    $("#btnStudioMuseLink")?.addEventListener("click", () => {
      window.open("https://muse.ai", "_blank");
    });
    $("#btnStudioEdit")?.addEventListener("click", () => {
      switchView("chat");
    });



    // Bottom Log Snippet Actions
    $("#btnCopyBottomLog")?.addEventListener("click", () => {
      const txt = $("#bottomLogText")?.textContent || "";
      navigator.clipboard?.writeText(txt);
      showToast("Đã sao chép nhật ký!");
    });
    $("#btnClearBottomLog")?.addEventListener("click", () => {
      if ($("#bottomLogText")) $("#bottomLogText").textContent = "—";
    });

    // Fixed Video Prompt: Auto-save to localStorage & live-sync to Product Video Streams
    $("#bulkVideoPromptsInput")?.addEventListener("input", (e) => {
      const val = String(e.target.value || "");
      const lines = val.split("\n").filter((l) => l.trim().length > 0);
      if ($("#promptCharCounter")) {
        $("#promptCharCounter").textContent = `${lines.length} prompt · ${val.length.toLocaleString()} ký tự`;
      }
      localStorage.setItem("embong_fixed_video_prompt", val);
      const cleanVal = val.trim();
      if (!cleanVal) return;
      for (const r of state.batchRows) {
        if (r.status !== "running" && r.status !== "done") {
          r.prompt = cleanVal;
          const cellEl = document.querySelector(`.row-prompt-input[data-id="${r.id}"]`);
          if (cellEl && document.activeElement !== cellEl) {
            cellEl.value = cleanVal;
          }
        }
      }
      scheduleSaveBatchRows();
    });

    $("#btnResetDefaultPrompts")?.addEventListener("click", () => {
      if ($("#bulkVideoPromptsInput")) {
        $("#bulkVideoPromptsInput").value = DEFAULT_FIXED_VIDEO_PROMPT;
      }
      localStorage.setItem("embong_fixed_video_prompt", DEFAULT_FIXED_VIDEO_PROMPT);
      syncStreamsFromProducts({ preserveFinished: false });
      showToast("↺ Đã khôi phục Prompt Tạo Video cố định mặc định!");
    });

    // Prompt Stream Creation Controls inside the Fixed Video Prompt panel
    $("#btnCreateStreamsFromPrompt")?.addEventListener("click", () => {
      createStreamsFromPrompt();
    });

    $("#btnAddOneStream")?.addEventListener("click", () => {
      addOneStreamFromPrompt();
    });

    // Auto-sync Product Streams when Aspect Ratio, Duration, Quality, or Account changes
    const onBulkConfigChange = () => {
      if (state.batchRows.length > 0) {
        syncStreamsFromProducts({ preserveFinished: true });
      }
    };
    $("#bulkAspectSelect")?.addEventListener("change", onBulkConfigChange);
    $("#bulkDurationSelect")?.addEventListener("change", onBulkConfigChange);
    $("#bulkQualitySelect")?.addEventListener("change", onBulkConfigChange);
    $("#bulkAccountSelect")?.addEventListener("change", onBulkConfigChange);

    const triggerBulkProductUpload = () => {
      state.pendingProductTarget = "bulk";
      const input = $("#hiddenProductImageInput");
      if (input) {
        input.multiple = true;
        input.click();
      }
    };

    $("#btnUploadBulkProduct")?.addEventListener("click", triggerBulkProductUpload);
    $("#btnUploadBulkProductTop")?.addEventListener("click", triggerBulkProductUpload);
    $("#btnPromptUploadProducts")?.addEventListener("click", triggerBulkProductUpload);

    $("#btnLoadAndRunBulk")?.addEventListener("click", async () => {
      if (state.batchRows.length === 0) {
        createStreamsFromPrompt();
      } else {
        syncStreamsFromProducts({ preserveFinished: true });
      }
      await runSelectedBatch();
    });

    // Bulk & Script Character Image Uploaders
    $("#btnUploadBulkCharacter")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "bulk";
      $("#hiddenCharacterImageInput")?.click();
    });
    $("#btnClearBulkCharacter")?.addEventListener("click", () => {
      state.bulkCharacterImage = null;
      if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "none";
      for (const r of state.batchRows) {
        if (r.status !== "running") r.characterImage = null;
      }
      saveBatchRows();
      renderBatchTable();
      showToast("Đã bỏ ảnh nhân vật cố định.");
    });

    $("#btnUploadScriptCharacter")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "script";
      $("#hiddenCharacterImageInput")?.click();
    });
    $("#btnClearScriptCharacter")?.addEventListener("click", () => {
      state.scriptCharacterImage = null;
      if ($("#scriptCharacterPreviewBox")) $("#scriptCharacterPreviewBox").style.display = "none";
      showToast("Đã bỏ ảnh nhân vật trong mục tạo kịch bản.");
    });

    $("#hiddenCharacterImageInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file || !state.pendingCharacterTarget) return;
      const target = state.pendingCharacterTarget;

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const comma = dataUrl.indexOf(",");
        const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        const imgObj = {
          name: file.name,
          mime: file.type || "image/png",
          dataUrl,
          b64,
          role: "character",
        };

        if (target === "bulk") {
          state.bulkCharacterImage = imgObj;
          syncModelUI();
          if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = dataUrl;
          if ($("#bulkCharacterName")) $("#bulkCharacterName").textContent = file.name;
          if ($("#bulkCharacterPreviewBox"))
            $("#bulkCharacterPreviewBox").style.display = "inline-flex";
          if ($("#modelThumbPreview")) $("#modelThumbPreview").src = dataUrl;
          if ($("#modelPreviewContainer")) $("#modelPreviewContainer").style.display = "inline-flex";
          if ($("#selectModelOption")) $("#selectModelOption").value = "custom";
          for (const r of state.batchRows) {
            if (r.status !== "running" && r.status !== "done") {
              r.characterImage = { ...imgObj };
            }
          }
          saveBatchRows();
          renderBatchTable();
          showToast(`👤 Đã chọn ảnh Người mẫu [${file.name}] cho mọi video!`);
        } else if (target === "script") {
          state.scriptCharacterImage = imgObj;
          if ($("#scriptCharacterThumb")) $("#scriptCharacterThumb").src = dataUrl;
          if ($("#scriptCharacterName")) $("#scriptCharacterName").textContent = file.name;
          if ($("#scriptCharacterPreviewBox"))
            $("#scriptCharacterPreviewBox").style.display = "inline-flex";
          showToast(
            `Đã đính kèm ảnh Nhân vật [${file.name}] cho AI viết kịch bản & gắn vào bảng!`
          );
        } else {
          const row = state.batchRows.find((r) => r.id === target);
          if (row) {
            row.characterImage = imgObj;
            saveBatchRows();
            renderBatchTable();
            showToast(`Đã gắn ảnh Nhân vật [${file.name}] vào dòng!`);
          }
        }
      };
      reader.readAsDataURL(file);
    });

    const readFilesAsProductObjs = (files) =>
      Promise.all(
        files
          .filter((f) => f && (!f.type || f.type.startsWith("image/")))
          .map(
            (file) =>
              new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = () => {
                  const dataUrl = String(reader.result || "");
                  const comma = dataUrl.indexOf(",");
                  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
                  resolve({
                    id: "prod_" + Math.random().toString(36).slice(2, 9),
                    name: file.name,
                    mime: file.type || "image/png",
                    dataUrl,
                    b64,
                    role: "product",
                  });
                };
                reader.readAsDataURL(file);
              })
          )
      );

    const addBulkProductsAndCreateStreams = async (files) => {
      const loadedObjs = await readFilesAsProductObjs(files);
      if (!loadedObjs.length) return;

      const fixedPrompt =
        ($("#bulkVideoPromptsInput")?.value || "").trim() || DEFAULT_FIXED_VIDEO_PROMPT;
      const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
      const duration = $("#bulkDurationSelect")?.value || "20s";
      const quality = $("#bulkQualitySelect")?.value || "4K";
      const accountId = $("#bulkAccountSelect")?.value || "";
      const accObj = state.accounts.find((a) => a.id === accountId);
      const accountName = accObj ? accObj.name : "Tự động LRU";

      // Uncheck already-completed rows so newly added product streams are the active target
      for (const r of state.batchRows) {
        if (r.status === "done") {
          r.selected = false;
        }
      }

      // Append a new stream row for each uploaded product image (never overwrite/delete existing rows)
      for (const prodImg of loadedObjs) {
        const nextIdx = state.batchRows.length + 1;
        const streamId = prodImg.id || `stream_sp_${Date.now()}_${nextIdx}`;
        const shortName = (prodImg.name || `SP ${nextIdx}`).replace(/\.[^.]+$/, "").slice(0, 18);
        state.batchRows.push({
          id: uid(),
          selected: true,
          streamId,
          streamIndex: nextIdx,
          streamLabel: `Luồng SP #${nextIdx} (${shortName})`,
          stepOrder: 1,
          mode: "video",
          prompt: fixedPrompt,
          aspectRatio,
          duration,
          quality,
          characterImage: state.bulkCharacterImage ? { ...state.bulkCharacterImage } : null,
          productImage: { ...prodImg, id: streamId },
          referenceImage: null,
          linkedImageRowId: "",
          accountId,
          accountName,
          status: "idle",
          mediaUrl: "",
          filename: "",
          error: "",
        });
      }

      sortBatchRowsByStream();
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
      showToast(
        `📦 Đã thêm ${loadedObjs.length} sản phẩm mới (Giữ nguyên toàn bộ luồng cũ · Tổng: ${state.batchRows.length} Luồng)!`
      );
    };

    // Drag & Drop Product Images anywhere onto the Batch View / Product Dropzone
    const batchViewEl = $("#view-batch");
    if (batchViewEl) {
      batchViewEl.addEventListener("dragover", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      });
      batchViewEl.addEventListener("drop", async (e) => {
        const files = Array.from(e.dataTransfer?.files || []).filter(
          (f) => f.type && f.type.startsWith("image/")
        );
        if (!files.length) return;
        e.preventDefault();
        await addBulkProductsAndCreateStreams(files);
      });
    }

    $("#btnClearBulkProduct")?.addEventListener("click", () => {
      state.bulkProductImages = [];
      state.bulkProductImage = null;
      state.batchRows = [];
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
      showToast("Đã xóa toàn bộ danh sách sản phẩm & luồng.");
    });

    $("#bulkProductListBox")?.addEventListener("click", (e) => {
      const rmBtn = e.target.closest("[data-remove-bulk-prod]");
      if (rmBtn) {
        const rowId = rmBtn.dataset.removeBulkRow;
        if (rowId) {
          state.batchRows = state.batchRows.filter((r) => r.id !== rowId);
        } else {
          const idx = Number(rmBtn.dataset.removeBulkProd);
          if (!Number.isNaN(idx) && state.bulkProductImages[idx]) {
            const targetProdId = state.bulkProductImages[idx].id;
            state.batchRows = state.batchRows.filter(
              (r) => r.streamId !== targetProdId && r.productImage?.id !== targetProdId
            );
          }
        }
        sortBatchRowsByStream();
        renderProductChips();
        saveBatchRows();
        renderBatchTable();
        return;
      }
      const chip = e.target.closest(".product-chip");
      if (chip && chip.dataset.previewImg) {
        openMediaPreview(chip.dataset.previewImg, "image", chip.getAttribute("title") || "Ảnh sản phẩm");
      }
    });

    $("#btnUploadScriptProduct")?.addEventListener("click", () => {
      state.pendingProductTarget = "script";
      const input = $("#hiddenProductImageInput");
      if (input) {
        input.multiple = true;
        input.click();
      }
    });
    $("#btnClearScriptProduct")?.addEventListener("click", () => {
      state.scriptProductImages = [];
      state.scriptProductImage = null;
      renderProductChips();
      showToast("Đã xóa toàn bộ sản phẩm trong mục tạo kịch bản.");
    });

    $("#scriptProductListBox")?.addEventListener("click", (e) => {
      const rmBtn = e.target.closest("[data-remove-script-prod]");
      if (rmBtn) {
        const idx = Number(rmBtn.dataset.removeScriptProd);
        if (!Number.isNaN(idx)) {
          state.scriptProductImages.splice(idx, 1);
          renderProductChips();
        }
        return;
      }
      const chip = e.target.closest(".product-chip");
      if (chip && chip.dataset.previewImg) {
        openMediaPreview(chip.dataset.previewImg, "image", chip.getAttribute("title") || "Ảnh sản phẩm");
      }
    });

    $("#hiddenProductImageInput")?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (!files.length || !state.pendingProductTarget) return;
      const target = state.pendingProductTarget;

      if (target === "bulk") {
        await addBulkProductsAndCreateStreams(files);
      } else if (target === "script") {
        const loadedObjs = await readFilesAsProductObjs(files);
        state.scriptProductImages.push(...loadedObjs);
        renderProductChips();
        const totalSp = state.scriptProductImages.length;
        showToast(
          `📦 Đã đính kèm ${loadedObjs.length} sản phẩm (Tổng: ${totalSp} Luồng SP) cho AI viết kịch bản!`
        );
      } else {
        const loadedObjs = await readFilesAsProductObjs(files);
        const row = state.batchRows.find((r) => r.id === target);
        if (row && loadedObjs[0]) {
          row.productImage = loadedObjs[0];
          sortBatchRowsByStream();
          renderProductChips();
          saveBatchRows();
          renderBatchTable();
          showToast(`Đã gắn ảnh Sản phẩm [${loadedObjs[0].name}] vào dòng!`);
        }
      }
    });

    $("#selectAllBatch")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      state.batchRows.forEach((r) => {
        r.selected = checked;
      });
      renderBatchTable();
    });

    $("#btnDeleteSelectedBatch")?.addEventListener("click", () => {
      const before = state.batchRows.length;
      state.batchRows = state.batchRows.filter((r) => !r.selected);
      sortBatchRowsByStream();
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
      showToast(`Đã xóa ${before - state.batchRows.length} mục đã chọn.`);
    });

    $("#btnRunSelectedBatch")?.addEventListener("click", async () => {
      if (state.batchRows.length === 0) {
        createStreamsFromPrompt();
      }
      await runSelectedBatch();
    });
    $("#btnDownloadSelectedBatch")?.addEventListener("click", () => downloadSelectedBatch());

    const openFolderHandler = async () => {
      if (window.embongDesktop && window.embongDesktop.openMediaFolder) {
        await window.embongDesktop.openMediaFolder();
      } else {
        switchView("media");
      }
    };
    $("#btnOpenMediaFolder")?.addEventListener("click", openFolderHandler);
    $("#btnOpenMediaFolderGallery")?.addEventListener("click", openFolderHandler);
    $("#btnOpenCompletedFolder")?.addEventListener("click", openFolderHandler);
    $("#btnRefreshCompleted")?.addEventListener("click", loadCompletedVideos);
    $("#completedSearchInput")?.addEventListener("input", renderCompletedVideosGrid);

    // Queue Toolbar Buttons
    $("#btnQueueRunAll")?.addEventListener("click", async () => {
      if (state.batchRows.length === 0) {
        showToast("Hàng chờ đang trống! Vui lòng thêm link Shopee trước.", true);
        return;
      }
      await runSelectedBatch();
    });

    $("#btnQueueAddNew")?.addEventListener("click", () => {
      switchView("batch");
    });

    // Completed Videos Grid Event Delegation
    $("#completedVideosGrid")?.addEventListener("click", async (e) => {
      const t = e.target;
      if (t.classList.contains("btn-open-video-folder") || t.closest(".btn-open-video-folder")) {
        openFolderHandler();
        return;
      }
      const threadBtn = t.closest(".btn-open-thread-link");
      if (threadBtn) {
        const url = threadBtn.dataset.url;
        if (url) {
          if (window.embongDesktop && window.embongDesktop.openExternal) {
            await window.embongDesktop.openExternal(url);
          } else {
            window.open(url, "_blank");
          }
        }
        return;
      }
      const delBtn = t.closest(".btn-del-completed");
      if (delBtn) {
        const id = delBtn.dataset.id;
        const source = delBtn.dataset.source;
        if (confirm("Bạn có chắc muốn xóa video này khỏi danh sách hoàn thành?")) {
          if (source === "batch") {
            const row = state.batchRows.find((r) => r.id === id);
            if (row) {
              row.mediaUrl = "";
              row.videoUrl = "";
              row.status = "idle";
              saveBatchRows();
            }
          } else if (source === "media") {
            try {
              await api("/admin/media/delete", { method: "POST", body: { name: id.replace("media_", "") } });
            } catch (_err) {}
          }
          await loadCompletedVideos();
          updateBatchStats();
          showToast("Đã xóa video.");
        }
      }
    });

    // Table delegations
    $("#batchTableBody")?.addEventListener("input", (e) => {
      const t = e.target;
      const id = t.dataset.id;
      const row = state.batchRows.find((r) => r.id === id);
      if (!row) return;
      if (t.classList.contains("row-prompt-input")) {
        row.prompt = t.value;
        scheduleSaveBatchRows();
      }
    });

    $("#batchTableBody")?.addEventListener("change", (e) => {
      const t = e.target;
      const id = t.dataset.id;
      const row = state.batchRows.find((r) => r.id === id);
      if (!row) return;

      if (t.classList.contains("row-check")) {
        row.selected = t.checked;
        renderBatchTable();
      } else if (t.classList.contains("row-mode-select")) {
        row.mode = t.value;
        row.stepOrder = row.mode === "image" ? 1 : 2;
        saveBatchRows();
        renderBatchTable();
      } else if (t.classList.contains("row-aspect-select")) {
        row.aspectRatio = t.value;
        saveBatchRows();
      } else if (t.classList.contains("row-duration-select")) {
        row.duration = t.value;
        saveBatchRows();
      } else if (t.classList.contains("row-quality-select")) {
        row.quality = t.value;
        saveBatchRows();
      }
    });

    $("#batchTableBody")?.addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-row-id]");
      if (tr) {
        const id = tr.dataset.rowId;
        const row = state.batchRows.find((r) => r.id === id);
        if (row) updateStudioPreview(row);
      }

      if (e.target.closest("[data-empty-create-from-prompt]")) {
        createStreamsFromPrompt();
        return;
      }
      if (e.target.closest("[data-empty-upload-products]")) {
        triggerBulkProductUpload();
        return;
      }
      const btn = e.target.closest("[data-row-action]");
      if (!btn) return;
      const action = btn.dataset.rowAction;
      const id = btn.dataset.id;
      const row = state.batchRows.find((r) => r.id === id);
      if (!row) return;

      if (action === "run") {
        runSingleRow(row);
      } else if (action === "delete") {
        state.batchRows = state.batchRows.filter((r) => r.id !== id);
        sortBatchRowsByStream();
        renderProductChips();
        saveBatchRows();
        renderBatchTable();
      } else if (action === "upload-character") {
        state.pendingCharacterTarget = id;
        $("#hiddenCharacterImageInput")?.click();
      } else if (action === "clear-character") {
        row.characterImage = null;
        saveBatchRows();
        renderBatchTable();
      } else if (action === "preview-character" && row.characterImage?.dataUrl) {
        openMediaPreview(
          row.characterImage.dataUrl,
          "image",
          `Ảnh Nhân vật: ${row.characterImage.name || "Character"}`
        );
      } else if (action === "upload-product") {
        state.pendingProductTarget = id;
        const input = $("#hiddenProductImageInput");
        if (input) {
          input.multiple = false;
          input.click();
        }
      } else if (action === "clear-product") {
        row.productImage = null;
        sortBatchRowsByStream();
        renderProductChips();
        saveBatchRows();
        renderBatchTable();
      } else if (action === "preview-product" && row.productImage?.dataUrl) {
        openMediaPreview(
          row.productImage.dataUrl,
          "image",
          `Ảnh Sản phẩm: ${row.productImage.name || "Product"}`
        );
      } else if (action === "upload-ref") {
        state.pendingImageRowId = id;
        $("#hiddenRowImageInput")?.click();
      } else if (action === "clear-ref") {
        row.referenceImage = null;
        row.linkedImageRowId = "";
        saveBatchRows();
        renderBatchTable();
      } else if (action === "preview-ref" && row.referenceImage?.dataUrl) {
        openMediaPreview(row.referenceImage.dataUrl, "image", row.referenceImage.name || "Ảnh mẫu");
      } else if (action === "preview-media" && row.mediaUrl) {
        openMediaPreview(row.mediaUrl, row.mode, row.filename || "Kết quả Media");
      }
    });

    $("#hiddenRowImageInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file || !state.pendingImageRowId) return;
      const row = state.batchRows.find((r) => r.id === state.pendingImageRowId);
      if (!row) return;

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const comma = dataUrl.indexOf(",");
        const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        row.referenceImage = {
          name: file.name,
          mime: file.type || "image/png",
          dataUrl,
          b64,
        };
        saveBatchRows();
        renderBatchTable();
        showToast(`Đã gắn ảnh khung đầu [${file.name}] vào dòng!`);
      };
      reader.readAsDataURL(file);
    });

    // Show & Hide Chrome Window buttons
    const showChromeHandler = async () => {
      try {
        showToast("👁 Đang sắp xếp gọn & hiển thị các cửa sổ Chrome trên màn hình...");
        const result = await api("/admin/chrome/show", { method: "POST" });
        if (result.exists === false) {
          updateChromeVisibilityButtons(result.visible !== false);
          showToast(result.visible === false
            ? "Đã chọn Ẩn: các luồng sắp chạy sẽ chạy ngầm."
            : "Đã chọn Hiện: các luồng sắp chạy sẽ hiển thị Chrome.");
          await loadStatus();
          return;
        }
        updateChromeVisibilityButtons(true);
        await loadStatus();
        showToast("👁 Đã xếp gọn và hiển thị các cửa sổ Chrome dạng lưới nhỏ!");
      } catch (err) {
        await loadStatus();
        showToast(`Lỗi hiện Chrome: ${err.message}`, true);
      }
    };
    const hideChromeHandler = async () => {
      try {
        const result = await api("/admin/chrome/hide", { method: "POST" });
        if (result.exists === false) {
          updateChromeVisibilityButtons(result.visible !== false);
          showToast(result.visible === false
            ? "Đã chọn Ẩn: các luồng sắp chạy sẽ chạy ngầm."
            : "Đã chọn Hiện: các luồng sắp chạy sẽ hiển thị Chrome.");
          await loadStatus();
          return;
        }
        updateChromeVisibilityButtons(false);
        await loadStatus();
        showToast("🙈 Đã thu nhỏ cửa sổ Chrome; tác vụ tiếp tục chạy.");
      } catch (err) {
        await loadStatus();
        showToast(`Lỗi ẩn Chrome: ${err.message}`, true);
      }
    };
    const closeChromeHandler = async () => {
      const button = $("#btnCloseLoginChrome");
      button.disabled = true;
      try {
        browserLoginEpoch += 1;
        const out = await api("/admin/chrome/close", { method: "POST", body: { cancelPending: true, loginOnly: true } });
        if (!out.ok) throw new Error(out.error || "Unable to close Chrome");
        showToast("Đã đóng Chrome đăng nhập / hủy chờ. Cookie đã lưu được giữ nguyên.");
      } catch (err) {
        showToast(err.message, true);
      } finally {
        button.disabled = false;
        await loadStatus();
      }
    };
    $("#btnShowChromeWindow")?.addEventListener("click", showChromeHandler);
    $("#btnSideShowChrome")?.addEventListener("click", showChromeHandler);
    $("#btnHideChromeWindow")?.addEventListener("click", hideChromeHandler);
    $("#btnSideHideChrome")?.addEventListener("click", hideChromeHandler);
    $("#btnCloseLoginChrome")?.addEventListener("click", closeChromeHandler);

    
    // License Modal Events
    $("#btnOpenLicenseModal")?.addEventListener("click", openLicenseModal);
    $("#btnRefreshLicense")?.addEventListener("click", async () => {
      const btn = $("#btnRefreshLicense");
      btn.disabled = true;
      try {
        const res = await api("/admin/license/refresh", { method: "POST" });
        state.license = res;
        renderLicenseState(res);
        showToast(res.valid ? "✅ Đồng bộ bản quyền thành công!" : ("⚠️ " + res.message), !res.valid);
      } catch (err) {
        showToast("Lỗi đồng bộ: " + err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
    $("#btnSubmitLicense")?.addEventListener("click", async () => {
      const keyInput = $("#licenseKeyInput");
      const key = keyInput?.value?.trim() || "";
      if (!key) {
        showToast("Vui lòng dán Key kích hoạt!", true);
        return;
      }
      const btn = $("#btnSubmitLicense");
      btn.disabled = true;
      try {
        const res = await api("/admin/license/activate", { method: "POST", body: { key } });
        state.license = res;
        state.licenseActivationAttempted = !res.valid;
        if (res.valid) state.licensePanelRequested = false;
        renderLicenseState(res);
        if (res.valid) {
          showToast("🎉 Kích hoạt Muse Studio thành công!");
          keyInput.value = "";
          $("#btnWelcomeStartTool")?.focus();
        } else {
          showToast("❌ Kích hoạt thất bại: " + res.message, true);
        }
      } catch (err) {
        showToast("Lỗi kích hoạt: " + err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    // Accounts Actions
    const accountPanelButtons = ["#btnAccountCookie", "#btnAccountLocalApi"].map($);
    for (const button of accountPanelButtons) {
      button.addEventListener("click", () => {
        const shouldExpand = button.getAttribute("aria-expanded") === "false";
        for (const other of accountPanelButtons) {
          const expanded = shouldExpand && other === button;
          other.setAttribute("aria-expanded", String(expanded));
          document.getElementById(other.getAttribute("aria-controls")).hidden = !expanded;
        }
      });
    }
    $("#btnAddAccountManual")?.addEventListener("click", async () => {
      const name = $("#accNameInput")?.value.trim() || "";
      const cookies = $("#accCookieInput")?.value.trim() || "";
      if (!cookies) {
        showToast("Vui lòng dán dữ liệu Cookie Muse.ai!", true);
        return;
      }
      const btn = $("#btnAddAccountManual");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Đang lưu và kiểm tra…";
      }
      try {
        const res = await api("/admin/accounts", {
          method: "POST",
          body: { name, cookies, autoCheck: true },
        });
        $("#accNameInput").value = "";
        $("#accCookieInput").value = "";
        if (res.check && !res.check.ok) {
          showToast(
            `🔴 Ních [${res.account.name}] báo DIE (Không dùng được): ${res.check.error}`,
            true
          );
        } else {
          showToast(
            `🟢 Ních [${res.account.name}] đang LIVE (Dùng được)! (${res.account.cookie_count} cookies)`
          );
        }
        await loadAccounts();
        await loadStatus();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Lưu và kiểm tra";
        }
      }
    });

    let pendingBrowserLogins = 0;
    let browserLoginEpoch = 0;
    const updateBrowserLoginButtonLabel = () => {
      const btn = $("#btnBrowserLoginCookie");
      $("#btnCloseLoginChrome").hidden = pendingBrowserLogins === 0;
      if (!btn) return;
      if (pendingBrowserLogins > 0) {
        btn.textContent = `Mở thêm Chrome (chờ ${pendingBrowserLogins})`;
      } else {
        btn.textContent = "Đăng nhập qua Chrome";
      }
    };

    $("#btnBrowserLoginCookie")?.addEventListener("click", async () => {
      const loginEpoch = browserLoginEpoch;
      const baseName = $("#accNameInput")?.value.trim() || "";
      const count = Math.max(1, Math.min(8, Number($("#multiLoginCountSelect")?.value || 1)));

      showToast(
        count > 1
          ? `🌐 Đang mở ${count} cửa sổ Chrome độc lập (Profile riêng) để bạn đăng nhập ${count} ních Muse.ai cùng lúc!`
          : "🌐 Đang mở cửa sổ Chrome độc lập! Hãy đăng nhập tài khoản Muse.ai, tool sẽ tự bắt Cookie & thêm ních mới..."
      );

      for (let i = 0; i < count; i += 1) {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 700));
        }
        const winName = baseName && count > 1 ? `${baseName} #${i + 1}` : baseName;
        if (loginEpoch !== browserLoginEpoch) break;
        pendingBrowserLogins += 1;
        updateBrowserLoginButtonLabel();

        api("/admin/accounts/browser-login", {
          method: "POST",
          body: {
            name: winName,
            forceNewProfile: true,
            slotOffset: i,
            timeoutSec: 240,
          },
        })
          .then(async (res) => {
            showToast(
              `🟢 Đã lưu [${res.account.name}] LIVE (Profile :${res.cdp_port || res.account.cdp_port || 9225}) — ${res.cookie_count} cookies!`
            );
            await loadAccounts();
            await loadStatus();
          })
          .catch((err) => {
            if (loginEpoch === browserLoginEpoch) {
              showToast(`Lỗi lấy Cookie từ Chrome: ${err.message}`, true);
            }
          })
          .finally(() => {
            pendingBrowserLogins = Math.max(0, pendingBrowserLogins - 1);
            updateBrowserLoginButtonLabel();
          });
      }
    });

    $("#btnRenewAllAccounts")?.addEventListener("click", async () => {
      const btn = $("#btnRenewAllAccounts");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Đang kiểm tra…";
      }
      try {
        const res = await api("/admin/accounts/renew-all", { method: "POST" });
        const results = res.results || [];
        const liveCount = results.filter((r) => r.ok).length;
        const dieCount = results.length - liveCount;
        showToast(
          `Kiểm tra hoàn tất: 🟢 ${liveCount} ních LIVE · 🔴 ${dieCount} ních DIE!`,
          dieCount > 0 && liveCount === 0
        );
        await loadAccounts();
        await loadStatus();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Kiểm tra tất cả";
        }
      }
    });

    const accountDetail = $("#accountDetailDialog");
    const accountDetailBody = $("#accountDetailBody");
    const deleteConfirmation = $("#accountDeleteConfirmation");
    const showDeleteConfirmation = (show) => {
      accountDetailBody.hidden = show;
      deleteConfirmation.hidden = !show;
      if (accountDetail.open) {
        const focus = show ? $("#btnCancelAccountDelete") : accountDetailBody.querySelector('[data-acc-action="delete"]');
        focus?.focus();
      }
    };
    $("#btnCloseAccountDetail").addEventListener("click", () => accountDetail.close());
    $("#btnCancelAccountDelete").addEventListener("click", () => showDeleteConfirmation(false));
    accountDetail.addEventListener("cancel", (event) => {
      if (!deleteConfirmation.hidden) {
        event.preventDefault();
        showDeleteConfirmation(false);
      }
    });
    accountDetail.addEventListener("close", () => {
      showDeleteConfirmation(false);
      const id = CSS.escape(accountDetail.dataset.id || "");
      const opener = id && $("#accountsTableBody").querySelector(`[data-acc-action="details"][data-id="${id}"]`);
      (opener || $("#btnBrowserLoginCookie"))?.focus();
    });

    const handleAccountAction = async (event) => {
      const button = event.target.closest("[data-acc-action]");
      if (!button) return;
      const action = button.dataset.accAction;
      const id = button.dataset.id || accountDetail.dataset.id;
      if (action === "details") {
        const acc = state.accounts.find((account) => account.id === id);
        if (acc) {
          accountDetail.dataset.id = id;
          renderAccountDetail(acc);
          accountDetail.showModal();
        }
        return;
      }
      if (action === "delete") {
        showDeleteConfirmation(true);
        return;
      }
      if (action === "check-proxy") {
        const acc = state.accounts.find((account) => account.id === id);
        if (!acc || !acc.proxy || acc.proxy === "direct") {
          showToast("Tài khoản này chưa cài proxy (đang chạy trực tiếp).");
          return;
        }
        showToast("⏳ Đang kiểm tra kết nối proxy...", false);
        try {
          const res = await api("/admin/proxies/check", {
            method: "POST",
            body: { proxy: acc.proxy }
          });
          if (res.ok) {
            showToast(`🟢 Proxy hoạt động tốt! IP: ${res.ip} (${res.country} - ${res.city}) · ${res.latency_ms}ms`);
          } else {
            showToast(`❌ Proxy lỗi: ${res.error || "Không kết nối được"}`, true);
          }
        } catch (err) {
          showToast(`❌ Lỗi kiểm tra proxy: ${err.message}`, true);
        }
        return;
      }

      const path = `/admin/accounts/${encodeURIComponent(id)}`;
      const label = button.textContent;
      button.disabled = true;
      button.textContent = "Đang xử lý…";
      try {
        if (action === "confirm-delete") {
          await api(path, { method: "DELETE" });
          showToast("Đã xóa tài khoản.");
        } else {
          const result = await api(`${path}/${action}`, { method: "POST" });
          if (!result.ok) throw new Error(result.error || "Không thực hiện được thao tác");
          if (action === "open-chrome") showToast("Đã mở Chrome của tài khoản.");
          if (action === "renew") showToast(`Đã kiểm tra phiên. ${formatSessionExpiry(result.account?.cookie_expires)}.`);
          if (action === "quota") {
            const percent = result.quota?.used_percent;
            showToast(percent == null ? "Muse chưa hiển thị quota." : `Đã dùng ${percent} quota.`);
          }
        }
      } catch (err) {
        if (action === "confirm-delete") showDeleteConfirmation(false);
        showToast(err.message, true);
      } finally {
        button.disabled = false;
        button.textContent = label;
        if (accountDetail.open && accountDetail.contains(button)) button.focus();
        await loadAccounts();
        await loadStatus();
      }
    };
    $("#accountsTableBody").addEventListener("click", handleAccountAction);
    accountDetail.addEventListener("click", handleAccountAction);

    // Proxy Selection & Quick Import Panel
    $("#accountsTableBody").addEventListener("change", async (event) => {
      const select = event.target.closest(".acc-proxy-select");
      if (!select) return;
      const accId = select.dataset.accId;
      const val = select.value;
      try {
        await api(`/admin/accounts/${encodeURIComponent(accId)}/proxy`, {
          method: "POST",
          body: { proxy: val },
        });
        showToast("Đã cập nhật proxy cho tài khoản thành công!");
        await loadAccounts();
      } catch (err) {
        showToast(`Lỗi gán proxy: ${err.message}`, true);
      }
    });

    const proxyPanel = $("#proxyImportPanel");
    const proxyListInput = $("#proxyListInput");
    const proxyDetectLabel = $("#proxyDetectedLabel");

    $("#btnOpenProxyModal")?.addEventListener("click", () => {
      if (proxyPanel) {
        proxyPanel.hidden = !proxyPanel.hidden;
        if (!proxyPanel.hidden && proxyListInput) {
          proxyListInput.focus();
        }
      }
    });

    $("#btnCloseProxyPanel")?.addEventListener("click", () => {
      if (proxyPanel) proxyPanel.hidden = true;
    });

    function updateDetectedProxyCount() {
      if (!proxyListInput || !proxyDetectLabel) return;
      const lines = proxyListInput.value
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#") && !l.startsWith("//"));
      proxyDetectLabel.textContent = `${lines.length} proxy hợp lệ`;
    }

    proxyListInput?.addEventListener("input", updateDetectedProxyCount);

    $("#btnFillSampleProxy")?.addEventListener("click", () => {
      if (!proxyListInput) return;
      proxyListInput.value = [
        "198.51.100.10:8080:username:password",
        "198.51.100.11:8080:username:password",
        "198.51.100.12:8080:username:password",
        "45.14.224.15:3128",
      ].join("\n");
      updateDetectedProxyCount();
    });

    $("#btnSaveProxyList")?.addEventListener("click", async () => {
      const text = proxyListInput?.value.trim() || "";
      if (!text) {
        showToast("Vui lòng dán danh sách proxy trước khi lưu.", true);
        return;
      }
      const autoAssign = $("#checkAutoAssignProxy")?.checked ?? true;
      const replace = $("#checkReplaceProxies")?.checked ?? true;

      const btn = $("#btnSaveProxyList");
      if (btn) btn.disabled = true;
      try {
        const res = await api("/admin/proxies", {
          method: "POST",
          body: {
            text,
            auto_assign: autoAssign,
            replace,
          },
        });
        showToast(`Đã lưu ${res.count} proxy và gán thành công cho các tài khoản!`);
        if (proxyPanel) proxyPanel.hidden = true;
        await loadProxies();
        await loadAccounts();
      } catch (err) {
        showToast(`Lỗi lưu proxy: ${err.message}`, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#btnCheckFirstProxy")?.addEventListener("click", async () => {
      const text = proxyListInput?.value.trim() || "";
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#") && !l.startsWith("//"));
      if (lines.length === 0) {
        showToast("Vui lòng dán ít nhất 1 proxy để kiểm tra.", true);
        return;
      }
      const target = lines[0];
      const box = $("#proxyCheckStatusBox");
      if (box) {
        box.style.display = "block";
        box.innerHTML = `<span style="color: #c084fc;">⏳ Đang kiểm tra kết nối tới proxy: <code>${escapeHtml(target)}</code>...</span>`;
      }
      try {
        const res = await api("/admin/proxies/check", {
          method: "POST",
          body: { proxy: target },
        });
        if (box) {
          if (res.ok) {
            box.innerHTML = `<span style="color: #4ade80;">✔ Kết nối thành công! IP: <strong>${escapeHtml(res.ip)}</strong> (${escapeHtml(res.country)} - ${escapeHtml(res.city)}) · Ping: ${res.latency_ms}ms</span>`;
          } else {
            box.innerHTML = `<span style="color: #f87171;">✖ Kiểm tra thất bại: ${escapeHtml(res.error || "Không kết nối được")}</span>`;
          }
        }
      } catch (err) {
        if (box) {
          box.innerHTML = `<span style="color: #f87171;">✖ Lỗi: ${escapeHtml(err.message)}</span>`;
        }
      }
    });

    // Chat & Script Generator
    const sendChatHandler = async () => {
      const input = $("#chatPromptInput");
      const box = $("#chatMessagesBox");
      const prompt = input?.value.trim() || "";
      if (!prompt || !box) return;
      input.value = "";

      const userDiv = document.createElement("div");
      userDiv.className = "chat-msg user";
      userDiv.textContent = prompt;
      box.appendChild(userDiv);

      const botDiv = document.createElement("div");
      botDiv.className = "chat-msg assistant";
      botDiv.textContent = "⏳ Muse-Spark đang suy nghĩ...";
      box.appendChild(botDiv);
      box.scrollTop = box.scrollHeight;

      const model = $("#chatModelSelect")?.value || "muse-spark";
      try {
        const res = await fetch("/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: prompt }],
            stream: true,
          }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error?.message || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let fullText = "";
        botDiv.textContent = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunkStr = decoder.decode(value, { stream: true });
          for (const line of chunkStr.split("\n")) {
            if (line.startsWith("data: ") && line !== "data: [DONE]") {
              try {
                const payload = JSON.parse(line.slice(6));
                const delta = payload.choices?.[0]?.delta?.content || "";
                if (delta) {
                  fullText += delta;
                  botDiv.textContent = fullText;
                  box.scrollTop = box.scrollHeight;
                }
              } catch (_err) {
                // ignore
              }
            }
          }
        }
        if (!fullText) botDiv.textContent = "(Không có nội dung trả về)";
      } catch (err) {
        botDiv.textContent = `❌ Lỗi: ${err.message}`;
      }
    };

    $("#btnSendChat")?.addEventListener("click", sendChatHandler);
    $("#chatPromptInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") sendChatHandler();
    });
    document.addEventListener("click", async e => {
      const cancel = e.target.closest("[data-cancel-task]");
      const thread = e.target.closest("[data-open-thread]");
      try {
        if (cancel) { await api(`/admin/tasks/${encodeURIComponent(cancel.dataset.cancelTask)}/cancel`, {method:"POST"}); showToast("Đã yêu cầu dừng; yêu cầu gửi lên Muse.ai có thể vẫn chạy."); await loadTasksAndLogs(); }
        if (thread) await window.embongDesktop?.openExternal(thread.dataset.openThread);
      } catch(error) { showToast(error.message,true); }
    });
    $("#btnClearChat")?.addEventListener("click", () => {
      const box = $("#chatMessagesBox");
      if (box) box.innerHTML = "";
    });

    $("#scriptProviderSelect")?.addEventListener("change", (e) => {
      const isGemini = e.target.value === "gemini";
      if ($("#geminiKeyConfigBox")) {
        $("#geminiKeyConfigBox").style.display = isGemini ? "block" : "none";
      }
      if ($("#scriptGeminiModelSelect")) {
        $("#scriptGeminiModelSelect").disabled = !isGemini;
      }
    });

    $("#btnTestGeminiKey")?.addEventListener("click", async () => {
      const apiKey = $("#scriptGeminiKeyInput")?.value.trim() || "";
      const model = $("#scriptGeminiModelSelect")?.value || "gemini-2.5-flash";
      if (!apiKey) {
        showToast("Vui lòng nhập Google Gemini API Key (AIzaSy...)!", true);
        return;
      }
      const btn = $("#btnTestGeminiKey");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "⏳ Đang kiểm tra...";
      }
      try {
        const res = await api("/admin/ai/test-gemini", {
          method: "POST",
          body: { apiKey, model },
        });
        showToast(`🟢 Gemini API Key hoạt động tốt (${res.model})! Đã lưu tự động.`);
      } catch (err) {
        showToast(`🔴 Lỗi Gemini API Key: ${err.message}`, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "🧪 Lưu & Test Key";
        }
      }
    });

    $("#btnGenerateScriptPrompts")?.addEventListener("click", async () => {
      const topic = $("#scriptTopicInput")?.value.trim() || "";
      if (!topic) {
        showToast("Vui lòng nhập chủ đề kịch bản!", true);
        return;
      }
      const provider = $("#scriptProviderSelect")?.value || "muse-spark";
      const apiKey =
        $("#scriptGeminiKeyInput")?.value.trim() ||
        "";
      const model = $("#scriptGeminiModelSelect")?.value || "gemini-2.5-flash";
      const count = Number($("#scriptCountSelect")?.value || 3);
      const mode = $("#scriptTargetMode")?.value || "video";
      const duration = $("#scriptDurationSelect")?.value || "20s";
      const quality = $("#scriptQualitySelect")?.value || "4K";

      if (provider === "gemini" && !apiKey) {
        showToast(
          "Vui lòng dán Google Gemini API Key vào ô phía trên (hoặc đổi sang nguồn Muse-Spark)!",
          true
        );
        $("#scriptGeminiKeyInput")?.focus();
        return;
      }

      const btn = $("#btnGenerateScriptPrompts");
      const outBox = $("#scriptResultOutput");
      if (btn) {
        btn.disabled = true;
        btn.textContent =
          provider === "gemini"
            ? `⏳ Gemini (${model}) đang phân tích & viết kịch bản Video...`
            : `⏳ Muse-Spark đang viết kịch bản Video...`;
      }

      try {
        const prodList =
          state.scriptProductImages.length > 0
            ? state.scriptProductImages
            : state.bulkProductImages;
        const res = await api("/admin/ai/generate-script", {
          method: "POST",
          body: {
            provider,
            apiKey,
            model,
            topic,
            count,
            mode,
            duration,
            quality,
            characterImage: state.scriptCharacterImage
              ? {
                  b64: state.scriptCharacterImage.b64,
                  mime: state.scriptCharacterImage.mime,
                  name: state.scriptCharacterImage.name,
                }
              : null,
            productImages: prodList.map((p) => ({
              b64: p.b64,
              mime: p.mime,
              name: p.name,
            })),
          },
        });
        if (outBox) {
          outBox.value = Array.isArray(res.prompts)
            ? res.prompts.join("\n")
            : res.text || "";
        }
        const vidLines =
          Array.isArray(res.videoPrompts) && res.videoPrompts.length
            ? res.videoPrompts
            : Array.isArray(res.prompts)
            ? res.prompts
            : [];
        if (vidLines.length && $("#bulkVideoPromptsInput")) {
          const joinedVid = vidLines.join(" ");
          $("#bulkVideoPromptsInput").value = joinedVid;
          localStorage.setItem("embong_fixed_video_prompt", joinedVid);
        }
        showToast(
          `✨ Đã tạo xong kịch bản Video bằng ${
            res.provider === "gemini" ? `Google Gemini (${res.model})` : "Muse-Spark"
          } và tự nạp vào Prompt Video Cố Định!`
        );
      } catch (err) {
        showToast(`Lỗi tạo kịch bản AI: ${err.message}`, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "✨ Tạo kịch bản Video bằng AI (Gemini / Muse-Spark)";
        }
      }
    });

    const pushScriptToBatchTable = () => {
      const rawLines = String($("#scriptResultOutput")?.value || "").split("\n").map(s=>s.trim()).filter(Boolean);
      const lines = rawLines.map(l=>l.replace(/^\[(IMAGE|ANH|ẢNH|VIDEO|VID)\]\s*:?\s*/i, "").trim());
      if (!lines.length) { showToast("Chưa có prompt để đẩy sang bảng", true); return false; }
      const mode = $("#scriptTargetMode")?.value || "video";
      if (mode !== "video") {
        for (let i=0;i<lines.length;i++) {
          state.batchRows.push({id:uid(),fromScript:true,selected:true,mode:/^\[(IMAGE|ANH|ẢNH)\]/i.test(rawLines[i])||mode==="image"?"image":"video",prompt:lines[i],aspectRatio:$("#bulkAspectSelect")?.value||"9:16",duration:$("#scriptDurationSelect")?.value||"20s",quality:$("#scriptQualitySelect")?.value||"4K",characterImage:state.scriptCharacterImage,productImage:state.scriptProductImages[i%Math.max(1,state.scriptProductImages.length)]||null,status:"idle",mediaUrl:"",filename:"",error:""});
        }
        sortBatchRowsByStream(); saveBatchRows(); renderBatchTable(); switchView("batch"); return true;
      }
      const duration = $("#scriptDurationSelect")?.value || "20s";
      const quality = $("#scriptQualitySelect")?.value || "4K";

      if ($("#bulkVideoPromptsInput")) {
        const fixedVid = lines.join(" ");
        $("#bulkVideoPromptsInput").value = fixedVid;
        localStorage.setItem("embong_fixed_video_prompt", fixedVid);
      }

      if ($("#bulkDurationSelect")) $("#bulkDurationSelect").value = duration;
      if ($("#bulkQualitySelect")) $("#bulkQualitySelect").value = quality;

      if (state.scriptCharacterImage) {
        state.bulkCharacterImage = { ...state.scriptCharacterImage };
        if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = state.bulkCharacterImage.dataUrl;
        if ($("#bulkCharacterName")) $("#bulkCharacterName").textContent = state.bulkCharacterImage.name;
        if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "inline-flex";
      }

      if (state.scriptProductImages.length > 0) {
        const fixedVidPrompt =
          ($("#bulkVideoPromptsInput")?.value || "").trim() || DEFAULT_FIXED_VIDEO_PROMPT;
        const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
        const accountId = $("#bulkAccountSelect")?.value || "";
        const accObj = state.accounts.find((a) => a.id === accountId);
        const accountName = accObj ? accObj.name : "Tự động LRU";

        for (const r of state.batchRows) {
          if (r.status === "done") r.selected = false;
        }

        for (const prodImg of state.scriptProductImages) {
          const nextIdx = state.batchRows.length + 1;
          const streamId = prodImg.id || `stream_sp_${Date.now()}_${nextIdx}`;
          const shortName = (prodImg.name || `SP ${nextIdx}`).replace(/\.[^.]+$/, "").slice(0, 18);
          state.batchRows.push({
            id: uid(),
            selected: true,
            streamId,
            streamIndex: nextIdx,
            streamLabel: `Luồng SP #${nextIdx} (${shortName})`,
            stepOrder: 1,
            mode: "video",
            prompt: fixedVidPrompt,
            aspectRatio,
            duration,
            quality,
            characterImage: state.bulkCharacterImage ? { ...state.bulkCharacterImage } : null,
            productImage: { ...prodImg, id: streamId },
            referenceImage: null,
            linkedImageRowId: "",
            accountId,
            accountName,
            status: "idle",
            mediaUrl: "",
            filename: "",
            error: "",
          });
        }
      }

      syncStreamsFromProducts({ preserveFinished: true });
      switchView("batch");
      const spCount = state.batchRows.length;
      if (spCount > 0) {
        showToast(
          `📥 Đã cập nhật Prompt Video Cố Định & sẵn sàng ${spCount} Luồng tạo Video!`
        );
      } else {
        showToast(
          `📥 Đã lưu vào Prompt Video Cố Định! Hãy ném Ảnh Sản phẩm vào để tạo Luồng Video chạy ngay.`
        );
      }
      return spCount > 0;
    };

    $("#btnPushScriptToBatch")?.addEventListener("click", () => {
      pushScriptToBatchTable();
    });

    $("#btnPushAndRunScriptBatch")?.addEventListener("click", async () => {
      const ok = pushScriptToBatchTable();
      if (ok) {
        await runSelectedBatch();
      }
    });

    // Media Gallery
    $("#mediaFilterSelect")?.addEventListener("change", () => renderMediaGallery());
    $("#btnRefreshMedia")?.addEventListener("click", () => loadMedia());
    $("#mediaGalleryGrid")?.addEventListener("click", async (e) => {
      const prev = e.target.closest("[data-media-preview]");
      if (prev) {
        openMediaPreview(
          prev.dataset.mediaPreview,
          prev.dataset.mediaType,
          prev.dataset.mediaName
        );
        return;
      }
      const del = e.target.closest("[data-media-delete]");
      if (del) {
        const name = del.dataset.mediaDelete;
        await api(`/admin/media/${encodeURIComponent(name)}`, { method: "DELETE" });
        showToast(`Đã xóa ${name}`);
        loadMedia();
        loadStatus();
      }
    });

    // Tasks & Logs
    $("#btnRefreshTasks")?.addEventListener("click", () => loadTasksAndLogs());
    $("#btnClearTasks")?.addEventListener("click", async () => {
      await api("/admin/tasks", { method: "DELETE" });
      showToast("Đã xóa lịch sử tiến trình.");
      loadTasksAndLogs();
      loadStatus();
    });

    // Modal close
    $("#modalCloseBtn")?.addEventListener("click", () => {
      $("#mediaPreviewModal")?.classList.add("hidden");
      if ($("#modalMediaBody")) $("#modalMediaBody").innerHTML = "";
    });
    $("#mediaPreviewModal")?.addEventListener("click", (e) => {
      if (e.target.id === "mediaPreviewModal") {
        $("#mediaPreviewModal")?.classList.add("hidden");
        if ($("#modalMediaBody")) $("#modalMediaBody").innerHTML = "";
      }
    });

  }

  function initOwnerWelcome() {
    if (state.ownerWelcomeShown) return;
    const modal = $("#welcomeCoffeeModal");
    if (!modal) return;
    state.ownerWelcomeShown = true;
    const previousFocus = document.activeElement;
    const close = () => {
      if (!state.license?.valid) return;
      modal.classList.add("hidden");
      previousFocus?.focus();
    };
    $("#btnWelcomeStartTool")?.addEventListener("click", close);
    $("#btnWelcomeClose")?.addEventListener("click", close);
    modal.addEventListener("click", async (event) => {
      if (event.target === modal) return close();
      const link = event.target.closest("[data-external-url]");
      const copy = event.target.closest("[data-copy-text]");
      try {
        if (link) {
          const url = new URL(link.dataset.externalUrl);
          if (url.protocol !== "https:" || url.username || url.password) return;
          if (window.embongDesktop?.openExternal) {
            await window.embongDesktop.openExternal(url.href);
          } else {
            window.open(url.href, "_blank", "noopener,noreferrer");
          }
        } else if (copy) {
          await navigator.clipboard.writeText(copy.dataset.copyText);
          showToast("Đã sao chép số tài khoản.");
        }
      } catch (error) {
        showToast(error.message || "Không thể thực hiện thao tác.", true);
      }
    });
    modal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "Tab") {
        const buttons = [...modal.querySelectorAll("button:not(:disabled), input:not(:disabled), textarea:not(:disabled)")]
          .filter((element) => element.getClientRects().length > 0);
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    });
    modal.classList.remove("hidden");
    if (state.license?.standard) {
      $("#welcomeLicenseSection")?.classList.add("hidden");
      $("#btnWelcomeStartTool")?.focus();
    } else if (!state.license?.valid) {
      $("#welcomeLicenseSection")?.classList.remove("hidden");
      $("#licenseKeyInput")?.focus();
    } else {
      $("#welcomeLicenseSection")?.classList.remove("hidden");
      $("#btnWelcomeStartTool")?.focus();
    }
  }

  window.addEventListener("muse:update", event => {
    const update=event.detail;
    if(update?.type!=="task")return;
    const task=update.task;
    const row=state.batchRows.find(r=>r.taskId===task.id || (task.row_id && r.id===task.row_id));
    if(row){row.taskId=task.id;row.progressPct=task.progress||0;row.progressText=task.progress_text||"";updateRunningRowBadgesInDom();}
    if(!["queued","running","recovering"].includes(task.status)){loadStatus();loadTasksAndLogs();}
  });

  // ==================== INIT ====================
  async function init() {
    try {
      $all("textarea, input[type='text']").forEach((el) => {
        el.setAttribute("spellcheck", "false");
      });
      initFixedPrompts();
      initReviewPresets();
      applyTheme(state.theme);
      applyZoom(state.zoom);
    } catch (err) {
      console.warn("Init non-critical step warning:", err);
    }

    try {
      bindEvents();
    } catch (err) {
      console.error("Lỗi bindEvents:", err);
    }

    try {
      await loadLicenseStatus();
      await Promise.all([loadStatus(), loadAccounts(), loadProxies(), loadBatchRows()]);
    } catch (err) {
      console.warn("Init data fetch warning:", err);
    }

    if (window.location.hash) {
      const v = window.location.hash.replace("#", "");
      if (["batch", "queue", "completed", "accounts", "chat", "media", "tasks"].includes(v)) {
        switchView(v);
      }
    }
    setInterval(() => {
      loadStatus();
    }, 2000);
  }

  document.addEventListener("DOMContentLoaded", init);
  document.addEventListener("DOMContentLoaded", () => {
    $("#btnToggleLocalApiKey")?.addEventListener("click", event => {
      const input = $("#localApiKey");
      if (!input) return;
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      event.currentTarget.textContent = reveal ? "Ẩn API key" : "Hiện API key";
      event.currentTarget.setAttribute("aria-pressed", String(reveal));
    });
  });
})();





