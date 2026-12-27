/* CareBridge AI – Application controller & UI rendering */
(function () {
  "use strict";

  const Data = window.CareBridgeData;
  const Analyzer = window.CareBridgeAnalyzer;
  const Allocator = window.CareBridgeAllocator;
  const DB = window.CareBridgeDB;

  let state = Data.loadState();
  let currentTab = "submit";
  let boardSubtab = "active"; // "active" | "history"
  let boardView = "map"; // "map" | "list" (Mặc định Bản đồ vùng cho Người cứu trợ)
  let selectedZoneId = "ALL";
  let levelFilter = "ALL"; // "ALL" | "RED" | "YELLOW" | "GREEN"
  let searchQuery = "";
  let userGps = null; // { lat, lng, isSimulated }
  let currentProposal = null;
  let lastConfirmedExport = null;
  let activeReceiveCaseId = null;
  let activeClaimCaseId = null;
  let confirmCallback = null;
  let recognition = null;
  let isRecording = false;
  let activeUndoTimer = null;
  let leafletMap = null;
  let leafletLayerGroup = null;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function formatItemsInline(items) {
    const parts = [];
    Data.ITEM_KEYS.forEach((key) => {
      const val = Number(items && items[key]) || 0;
      if (val > 0) {
        parts.push("+" + val + " " + Data.ITEM_META[key].label.toLowerCase());
      }
    });
    return parts.join(", ");
  }

  function updateModeIndicator() {
    const key = Data.getApiKey();
    const indicator = $("#modeIndicator");
    const text = $("#modeIndicatorText");
    if (!indicator || !text) return;

    if (key) {
      indicator.classList.add("is-live");
      text.textContent = "Gemini 2.5 Flash";
    } else {
      indicator.classList.remove("is-live");
      text.textContent = "Mô phỏng AI";
    }
  }

  function updateDbIndicator(isCloud) {
    const indicator = $("#dbIndicator");
    const text = $("#dbIndicatorText");
    if (!indicator || !text) return;
    if (isCloud) {
      indicator.classList.add("is-live");
      text.textContent = "Cloud Realtime";
    } else {
      indicator.classList.remove("is-live");
      text.textContent = "Lưu cục bộ";
    }
  }

  function requestGps() {
    const dot = $("#victimGpsDot");
    const text = $("#victimGpsText");
    if (dot) {
      dot.className = "gps-dot";
    }
    if (text) {
      text.textContent = "Đang tự động xác định vị trí GPS của bạn...";
    }

    if (!navigator.geolocation) {
      userGps = { lat: 12.666, lng: 108.038, isSimulated: true };
      if (dot) dot.className = "gps-dot is-ready";
      if (text) text.textContent = "Vị trí mặc định: Buôn Ma Thuột, Đắk Lắk (12.666, 108.038)";
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        userGps = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          isSimulated: false
        };
        if (dot) dot.className = "gps-dot is-ready";
        if (text) text.textContent = "Đã định vị GPS: " + userGps.lat + ", " + userGps.lng;
        if (currentTab === "board" && boardView === "map") renderBoard();
      },
      () => {
        userGps = { lat: 12.666, lng: 108.038, isSimulated: true };
        if (dot) dot.className = "gps-dot is-error";
        if (text) text.textContent = "Chưa cấp quyền GPS · Tạm dùng tọa độ Đắk Lắk (12.666, 108.038)";
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 }
    );
  }

  function persistAndRender() {
    state.activeCases = Data.sortActiveCases(state.activeCases);
    Data.saveState(state);
    renderCountsAndStats();
    renderBoard();
    updateModeIndicator();
  }

  /* ---------- Toast & 5-second Undo ---------- */
  function showToast(message, options) {
    const opts = options || {};
    const container = $("#toastContainer");
    if (!container) return;

    if (opts.undo && activeUndoTimer) {
      clearTimeout(activeUndoTimer);
      activeUndoTimer = null;
    }

    const toast = document.createElement("div");
    toast.className = "toast" + (opts.variant ? " toast-" + opts.variant : "");

    const textEl = document.createElement("span");
    textEl.className = "toast-text";
    textEl.textContent = message;
    toast.appendChild(textEl);

    let removed = false;
    const removeToast = () => {
      if (removed) return;
      removed = true;
      toast.remove();
    };

    if (typeof opts.onUndo === "function") {
      let secondsLeft = opts.seconds || 5;
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast-undo";
      undoBtn.textContent = "Hoàn tác (" + secondsLeft + "s)";

      const interval = setInterval(() => {
        secondsLeft -= 1;
        if (secondsLeft <= 0) {
          clearInterval(interval);
        } else {
          undoBtn.textContent = "Hoàn tác (" + secondsLeft + "s)";
        }
      }, 1000);

      undoBtn.addEventListener("click", () => {
        clearInterval(interval);
        removeToast();
        opts.onUndo();
      });

      toast.appendChild(undoBtn);
      activeUndoTimer = setTimeout(() => {
        clearInterval(interval);
        removeToast();
      }, (opts.seconds || 5) * 1000);
    } else {
      setTimeout(removeToast, opts.duration || 3600);
    }

    // Keep container tidy
    while (container.children.length >= 2) {
      container.firstElementChild.remove();
    }
    container.appendChild(toast);
  }

  /* ---------- Navigation ---------- */
  function switchTab(tabName) {
    currentTab = tabName;
    $$(".nav-tab").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    $$(".tab-panel").forEach((panel) => {
      const isMatch = panel.id === "panel-" + tabName;
      panel.classList.toggle("is-active", isMatch);
      panel.hidden = !isMatch;
    });

    if (tabName === "board") {
      renderCountsAndStats();
      renderBoard();
    }
    refreshIcons();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- Tab 1: Voice Input ---------- */
  function initVoiceButton() {
    const btn = $("#voiceBtn");
    const status = $("#voiceStatus");
    const label = $("#voiceBtnLabel");
    const textarea = $("#sosInput");
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!btn) return;

    btn.addEventListener("click", () => {
      if (!SpeechRec) {
        status.hidden = false;
        status.className = "voice-status is-error";
        status.textContent = "Trình duyệt hiện tại chưa hỗ trợ nhập bằng giọng nói. Vui lòng dùng Chrome/Edge trên máy tính hoặc điện thoại, hoặc gõ trực tiếp.";
        return;
      }

      if (isRecording && recognition) {
        recognition.stop();
        return;
      }

      try {
        recognition = new SpeechRec();
        recognition.lang = "vi-VN";
        recognition.interimResults = true;
        recognition.continuous = false;

        const baseText = textarea.value.trim();

        recognition.onstart = () => {
          isRecording = true;
          btn.classList.add("is-recording");
          btn.setAttribute("aria-pressed", "true");
          label.textContent = "Đang nghe... bấm để dừng";
          status.hidden = false;
          status.className = "voice-status";
          status.textContent = "Hãy nói rõ tên, địa chỉ, số người và tình trạng ngập lũ...";
        };

        recognition.onresult = (event) => {
          let transcript = "";
          for (let i = 0; i < event.results.length; i += 1) {
            transcript += event.results[i][0].transcript;
          }
          textarea.value = (baseText ? baseText + " " : "") + transcript.trim();
        };

        recognition.onerror = (event) => {
          status.hidden = false;
          status.className = "voice-status is-error";
          if (event.error === "not-allowed") {
            status.textContent = "Chưa có quyền dùng micro. Vui lòng cấp quyền micro trong trình duyệt.";
          } else if (event.error === "no-speech") {
            status.textContent = "Chưa nghe thấy giọng nói. Vui lòng thử lại và nói gần micro hơn.";
          } else {
            status.textContent = "Không nhận diện được giọng nói lúc này. Bạn có thể gõ trực tiếp.";
          }
        };

        recognition.onend = () => {
          isRecording = false;
          btn.classList.remove("is-recording");
          btn.setAttribute("aria-pressed", "false");
          label.textContent = "BẤM ĐỂ NÓI CẦU CỨU (AI tự phân tích)";
          if (textarea.value.trim().length >= 10) {
            $("#sosForm").requestSubmit();
          }
        };

        recognition.start();
      } catch (_err) {
        isRecording = false;
        status.hidden = false;
        status.className = "voice-status is-error";
        status.textContent = "Không khởi động được micro. Vui lòng kiểm tra thiết bị.";
      }
    });
  }

  /* ---------- Tab 1: Submit & Analysis ---------- */
  function renderAnalysisResult(res) {
    const container = $("#analysisResult");
    if (!container) return;

    const a = res.analysis;
    const levelInfo = Data.LEVEL_META[a.level] || Data.LEVEL_META.YELLOW;
    const cardTone = a.level === "RED" ? "is-red" : a.level === "YELLOW" ? "is-amber" : "is-green";

    let bannerHtml = "";
    if (res.fallbackWarning) {
      bannerHtml += `
        <div class="alert-box alert-amber">
          <i data-lucide="info"></i>
          <span>${escapeHtml(res.fallbackWarning)}</span>
        </div>`;
    }

    let actionFooterHtml = "";
    let statusBannerHtml = "";

    if (res.outcome === "NEW") {
      statusBannerHtml = `
        <div class="alert-box alert-green">
          <i data-lucide="check-circle-2"></i>
          <div>
            <strong>Đã tiếp nhận & thêm vào danh sách chờ (${escapeHtml(res.addedCase.id)})</strong><br />
            Hệ thống đã tự động xếp theo thứ tự ưu tiên <strong>${escapeHtml(levelInfo.label)}</strong>.
          </div>
        </div>`;
      actionFooterHtml = `
        <div class="case-actions">
          <button type="button" class="btn btn-primary" data-jump-board="active">
            <i data-lucide="clipboard-list"></i>
            <span>Xem trên Bảng điều phối</span>
          </button>
        </div>`;
    } else if (res.outcome === "DUPLICATE") {
      const m = res.match;
      const qs = res.quotaStats;
      statusBannerHtml = `
        <div class="alert-box alert-amber">
          <i data-lucide="copy-x"></i>
          <div>
            <strong>Đã chặn tin trùng lặp – không tạo thẻ mới</strong><br />
            ${escapeHtml(res.matchReason)}. Hồ sơ gốc hiện có: <strong>${escapeHtml(m.name)}</strong> (${escapeHtml(m.id)}) – đang chờ hỗ trợ, đã nhận ${qs.totalReceived}/${qs.totalQuota} phần (còn thiếu ${qs.totalRemaining}).
          </div>
        </div>`;
      actionFooterHtml = `
        <div class="case-actions">
          <button type="button" class="btn btn-secondary" data-jump-search="${escapeHtml(m.phone || m.name)}" data-jump-board="active">
            <i data-lucide="search"></i>
            <span>Xem hồ sơ đã có</span>
          </button>
        </div>`;
    } else if (res.outcome === "OVER_QUOTA") {
      const m = res.match;
      const qs = res.quotaStats;
      statusBannerHtml = `
        <div class="alert-box alert-red">
          <i data-lucide="shield-ban"></i>
          <div>
            <strong>Đã đủ nhu yếu phẩm – vui lòng chuyển sang hộ khác còn thiếu</strong><br />
            ${escapeHtml(res.matchReason)}. Hộ <strong>${escapeHtml(m.name)}</strong> (${escapeHtml(m.id)}) đã nhận đủ <strong>${qs.totalReceived}/${qs.totalQuota} phần</strong> và ${res.bucket === "HISTORY" ? "đã được chuyển sang Lịch sử đã hỗ trợ" : "không nhận thêm hàng"}. Hệ thống đã chặn tin xin dư để ưu tiên hộ đang thiếu.
          </div>
        </div>`;
      actionFooterHtml = `
        <div class="case-actions">
          <button type="button" class="btn btn-secondary" data-jump-search="${escapeHtml(m.phone || m.name)}" data-jump-board="${res.bucket === "HISTORY" ? "history" : "active"}">
            <i data-lucide="history"></i>
            <span>${res.bucket === "HISTORY" ? "Xem trong Lịch sử đã hỗ trợ" : "Xem hồ sơ trên bảng"}</span>
          </button>
        </div>`;
    }

    const tagsText = a.vulnerableTags && a.vulnerableTags.length ? a.vulnerableTags.join(", ") : "Không ghi nhận";
    const quota = a.quota || { noodles: 1, water: 1, lifejackets: 0, medicine: 0 };
    const quotaParts = [];
    Data.ITEM_KEYS.forEach((k) => {
      if (quota[k] > 0) quotaParts.push(quota[k] + " " + Data.ITEM_META[k].unit + " " + Data.ITEM_META[k].label.toLowerCase());
    });

    container.innerHTML = `
      <div class="card result-card ${cardTone}">
        <div class="result-header">
          <div class="result-title-group">
            <span class="badge ${levelInfo.badgeClass}">${escapeHtml(levelInfo.shortLabel)}</span>
            <h3 class="result-title">Kết quả phân tích</h3>
          </div>
          <span class="source-tag">${escapeHtml(a.sourceLabel)}</span>
        </div>

        ${bannerHtml}
        ${statusBannerHtml}

        <div class="extracted-grid">
          <div class="extracted-item">
            <span>Hộ dân / Người liên hệ</span>
            <strong>${escapeHtml(a.name)}</strong>
          </div>
          <div class="extracted-item">
            <span>Số điện thoại</span>
            <strong>${escapeHtml(a.phone || "Chưa có SĐT")}</strong>
          </div>
          <div class="extracted-item">
            <span>Địa chỉ</span>
            <strong>${escapeHtml(a.address)}</strong>
          </div>
          <div class="extracted-item">
            <span>Số người & Đối tượng</span>
            <strong>${escapeHtml(a.peopleCount)} người · ${escapeHtml(tagsText)}</strong>
          </div>
          <div class="extracted-item">
            <span>Lý do đánh giá mức độ</span>
            <strong>${escapeHtml(a.levelReason)}</strong>
          </div>
          <div class="extracted-item">
            <span>Định mức nhu yếu phẩm dự tính</span>
            <strong>${escapeHtml(quotaParts.join(", ") || "Cơ bản")}</strong>
          </div>
        </div>

        ${actionFooterHtml}
      </div>`;

    container.hidden = false;
    refreshIcons();
    container.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function handleSosSubmit(event) {
    event.preventDefault();
    const textarea = $("#sosInput");
    const submitBtn = $("#analyzeSubmitBtn");
    const text = textarea.value.trim();

    if (text.length < 10) {
      showToast("Vui lòng nhập nội dung tin cầu cứu rõ ràng hơn (ít nhất 10 ký tự).", { variant: "warning" });
      textarea.focus();
      return;
    }

    submitBtn.disabled = true;
    const origHtml = submitBtn.innerHTML;
    submitBtn.innerHTML = '<span>Đang phân tích...</span>';

    try {
      const result = await Analyzer.analyzeAndCheck(text, state);

      if (result.outcome === "NEW") {
        const a = result.analysis;
        const newCase = {
          id: Data.generateId(state),
          name: a.name,
          phone: a.phone,
          address: a.address,
          area: a.area,
          peopleCount: a.peopleCount,
          level: a.level,
          levelReason: a.levelReason,
          vulnerableTags: a.vulnerableTags,
          rawMessage: text,
          quota: a.quota,
          received: { noodles: 0, water: 0, lifejackets: 0, medicine: 0 },
          claimedBy: null,
          status: "ACTIVE",
          createdAt: new Date().toISOString(),
          history: []
        };
        const coords = userGps && !userGps.isSimulated ? userGps : Data.resolveCoordinates(newCase);
        newCase.lat = coords.lat;
        newCase.lng = coords.lng;
        newCase.zoneId = Data.resolveZoneId(newCase);
        state.activeCases.push(newCase);
        result.addedCase = newCase;
        if (DB && DB.isCloud()) DB.upsertCase(newCase);
        persistAndRender();
        showToast("Đã thêm ca mới vào danh sách chờ hỗ trợ.", { variant: "success" });
      } else {
        state.stats.blockedDuplicates = (state.stats.blockedDuplicates || 0) + 1;
        persistAndRender();
        if (result.outcome === "OVER_QUOTA") {
          showToast("Đã đủ nhu yếu phẩm – đã chặn nhận thêm.", { variant: "warning" });
        } else {
          showToast("Đã phát hiện và chặn tin trùng lặp.", { variant: "warning" });
        }
      }

      renderAnalysisResult(result);
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = origHtml;
      refreshIcons();
    }
  }

  /* ---------- Tab 2: Dispatch Board ---------- */
  function renderCountsAndStats() {
    const pendingCount = state.activeCases.length;
    const redCount = state.activeCases.filter((c) => c.level === "RED").length;
    const completedCount = state.historyCases.length;
    const blockedCount = state.stats.blockedDuplicates || 0;

    $("#navActiveCount").textContent = String(pendingCount);
    $("#statPending").textContent = String(pendingCount);
    $("#statRed").textContent = String(redCount);
    $("#statCompleted").textContent = String(completedCount);
    $("#statBlocked").textContent = String(blockedCount);
    $("#subtabActiveCount").textContent = String(pendingCount);
    $("#subtabHistoryCount").textContent = String(completedCount);
  }

  function filterCasesList(cases) {
    const q = Data.stripVietnamese(searchQuery);
    return cases.filter((c) => {
      if (selectedZoneId !== "ALL" && Data.resolveZoneId(c) !== selectedZoneId) return false;
      if (levelFilter !== "ALL" && c.level !== levelFilter) return false;
      if (!q) return true;
      const haystack = Data.stripVietnamese(
        [c.id, c.name, c.address, c.area, c.phone, c.rawMessage, (c.vulnerableTags || []).join(" ")].join(" ")
      );
      const qDigits = Data.normalizePhone(searchQuery);
      const phoneDigits = Data.normalizePhone(c.phone);
      return haystack.includes(q) || (qDigits.length >= 4 && phoneDigits.includes(qDigits));
    });
  }

  function buildCaseCardHtml(record, isHistory) {
    const levelInfo = Data.LEVEL_META[record.level] || Data.LEVEL_META.YELLOW;
    const qs = Data.getQuotaStats(record);
    const fillClass = qs.isFull || record.level === "GREEN" ? "is-green" : record.level === "RED" ? "is-red" : "is-amber";

    const itemChipsHtml = Data.ITEM_KEYS.map((key) => {
      const q = qs.quota[key] || 0;
      if (q <= 0) return "";
      const r = Math.min(q, qs.received[key] || 0);
      const done = r >= q;
      return `<span class="item-chip ${done ? "is-done" : ""}">${escapeHtml(Data.ITEM_META[key].label)}: ${r}/${q}</span>`;
    }).join("");

    const vTagsHtml = (record.vulnerableTags || [])
      .map((tag) => `<span class="v-tag">${escapeHtml(tag)}</span>`)
      .join("");

    const phoneHref = Data.normalizePhone(record.phone);
    const phoneHtml = record.phone
      ? `<a class="meta-pill meta-phone" href="tel:${escapeHtml(phoneHref)}"><i data-lucide="phone"></i><span>${escapeHtml(record.phone)}</span></a>`
      : `<span class="meta-pill"><i data-lucide="phone-off"></i><span>Chưa có SĐT</span></span>`;

    const historyLogHtml =
      record.history && record.history.length
        ? `<div class="history-logs">
            <strong>Lịch sử trao hàng:</strong>
            <ul>
              ${record.history
                .map((h) => {
                  const summary = formatItemsInline(h.items) || h.note || "Đã hỗ trợ";
                  return `<li>${escapeHtml(Data.formatClockTime(h.at))} – <strong>${escapeHtml(h.team)}</strong>: ${escapeHtml(summary)}</li>`;
                })
                .join("")}
            </ul>
          </div>`
        : "";

    let actionsHtml = "";
    if (!isHistory) {
      const isClaimed = Boolean(record.claimedBy && record.claimedBy.team);
      const coords = Data.resolveCoordinates(record);
      const gmapsUrl = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(coords.lat + "," + coords.lng);
      actionsHtml = `
        <div class="case-actions">
          <a class="btn btn-secondary" href="${escapeHtml(gmapsUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
            <i data-lucide="map-pin"></i>
            <span>Chỉ đường Google Maps</span>
          </a>
          <button type="button" class="btn btn-secondary" data-action="receive" data-id="${escapeHtml(record.id)}" ${qs.isFull ? "disabled" : ""}>
            <i data-lucide="package-plus"></i>
            <span>${qs.isFull ? "Đã đủ định mức" : "Cập nhật đã nhận hàng"}</span>
          </button>
          <button type="button" class="btn ${isClaimed ? "btn-secondary" : "btn-navy-outline"}" data-action="${isClaimed ? "unclaim" : "claim"}" data-id="${escapeHtml(record.id)}" ${qs.isFull ? "disabled" : ""}>
            <i data-lucide="${isClaimed ? "flag-off" : "navigation"}"></i>
            <span>${isClaimed ? "Hủy nhận đi" : "Nhận đi cứu hộ"}</span>
          </button>
          <button type="button" class="btn btn-success" data-action="complete" data-id="${escapeHtml(record.id)}">
            <i data-lucide="check-circle-2"></i>
            <span>Đã giúp đỡ & Xóa khỏi danh sách chờ</span>
          </button>
          <span class="case-actions-spacer"></span>
          <button type="button" class="btn btn-ghost" data-action="delete" data-id="${escapeHtml(record.id)}" data-bucket="ACTIVE" title="Xóa vĩnh viễn tin rác hoặc tin sai">
            <i data-lucide="trash-2"></i>
            <span>Xóa vĩnh viễn</span>
          </button>
        </div>`;
    } else {
      actionsHtml = `
        <div class="case-actions">
          <button type="button" class="btn btn-secondary" data-action="restore" data-id="${escapeHtml(record.id)}">
            <i data-lucide="undo-2"></i>
            <span>Đưa lại danh sách chờ</span>
          </button>
          <span class="case-actions-spacer"></span>
          <button type="button" class="btn btn-ghost" data-action="delete" data-id="${escapeHtml(record.id)}" data-bucket="HISTORY">
            <i data-lucide="trash-2"></i>
            <span>Xóa vĩnh viễn</span>
          </button>
        </div>`;
    }

    const fullWarningHtml = qs.isFull
      ? `<div class="full-warning">
          <i data-lucide="shield-check"></i>
          <span>Đã đủ nhu yếu phẩm – vui lòng chuyển sang hộ khác còn thiếu</span>
        </div>`
      : "";

    const timeLabel = isHistory
      ? "Hoàn thành " + Data.formatClockTime(record.completedAt || record.createdAt)
      : Data.formatRelativeTime(record.createdAt) + " (" + Data.formatClockTime(record.createdAt) + ")";

    const claimBannerHtml =
      !isHistory && record.claimedBy && record.claimedBy.team
        ? `<div class="claim-banner">
            <div class="claim-banner-text">
              <i data-lucide="navigation"></i>
              <span>
                <strong>Đang tiếp cận:</strong> ${escapeHtml(record.claimedBy.team)}
                ${record.claimedBy.eta ? " · " + escapeHtml(record.claimedBy.eta) : ""}
                <small style="display:block;opacity:0.85;">Nhận lúc ${escapeHtml(Data.formatClockTime(record.claimedBy.at))} – đoàn khác vui lòng chọn điểm chưa có người tới để tránh đi trùng.</small>
              </span>
            </div>
          </div>`
        : "";

    const claimBadgeHtml =
      !isHistory && record.claimedBy && record.claimedBy.team
        ? `<span class="badge badge-navy">Đang có đoàn đến</span>`
        : "";

    return `
      <article class="case-card level-${escapeHtml(record.level)} ${isHistory ? "is-history" : ""}" data-case-id="${escapeHtml(record.id)}">
        <div class="case-top">
          <div class="case-badges">
            <span class="badge ${isHistory ? "badge-green" : levelInfo.badgeClass}">
              ${isHistory ? "Đã hỗ trợ" : escapeHtml(levelInfo.label)}
            </span>
            <span class="badge badge-navy">${escapeHtml(record.id)}</span>
            ${claimBadgeHtml}
          </div>
          <span class="case-time">
            <i data-lucide="clock"></i>
            <span>${escapeHtml(timeLabel)}</span>
          </span>
        </div>

        ${claimBannerHtml}

        <h3 class="case-name">${escapeHtml(record.name)}</h3>
        <p class="case-address">
          <i data-lucide="map-pin"></i>
          <span>${escapeHtml(record.address)}</span>
        </p>

        <p class="case-summary">${escapeHtml(record.levelReason)}</p>

        <div class="case-meta-row">
          <span class="meta-pill">
            <i data-lucide="users"></i>
            <span>${escapeHtml(record.peopleCount)} người</span>
          </span>
          ${phoneHtml}
          <span class="meta-pill">
            <i data-lucide="map"></i>
            <span>${escapeHtml(record.area)}</span>
          </span>
        </div>

        ${vTagsHtml ? `<div class="vulnerable-tags">${vTagsHtml}</div>` : ""}

        <div class="quota-box ${qs.isFull ? "is-full" : ""}">
          <div class="quota-head">
            <strong>Đã nhận ${qs.totalReceived}/${qs.totalQuota} phần</strong>
            <span class="quota-remaining">${qs.isFull ? "Đủ định mức (100%)" : "Còn thiếu " + qs.totalRemaining + " phần"}</span>
          </div>
          <div class="progress-track" aria-label="Tiến độ nhận nhu yếu phẩm ${qs.percent}%">
            <div class="progress-fill ${fillClass}" style="width: ${qs.percent}%"></div>
          </div>
          <div class="item-chips">${itemChipsHtml}</div>
          ${fullWarningHtml}
        </div>

        ${actionsHtml}
        ${historyLogHtml}
      </article>`;
  }

  function renderZoneSummaryAndNearest(sourceCases, isHistory) {
    const grid = $("#zoneSummaryGrid");
    const nearestEl = $("#nearestBanner");
    if (grid) {
      const allActive = Data.DAKLAK_ZONES.map((zone) => {
        const inZone = sourceCases.filter((c) => Data.resolveZoneId(c) === zone.id);
        const redCount = inZone.filter((c) => c.level === "RED").length;
        const selected = selectedZoneId === zone.id;
        return `
          <button type="button" class="zone-chip-card ${selected ? "is-selected" : ""}" data-zone-select="${escapeHtml(zone.id)}">
            <span class="zone-chip-name">${escapeHtml(zone.name)}</span>
            <span class="zone-chip-meta">${inZone.length} vụ${redCount ? " · " + redCount + " Đỏ" : ""}</span>
          </button>`;
      }).join("");

      const allSelected = selectedZoneId === "ALL";
      grid.innerHTML =
        `<button type="button" class="zone-chip-card ${allSelected ? "is-selected" : ""}" data-zone-select="ALL">
          <span class="zone-chip-name">Tất cả Miền Trung</span>
          <span class="zone-chip-meta">${sourceCases.length} vụ</span>
        </button>` + allActive;
    }

    if (nearestEl) {
      if (isHistory || !sourceCases.length) {
        nearestEl.hidden = true;
      } else {
        const ref = userGps || { lat: 12.666, lng: 108.038 };
        let best = null;
        let bestDist = Infinity;
        sourceCases.forEach((c) => {
          const coords = Data.resolveCoordinates(c);
          const d = Data.haversineKm(ref.lat, ref.lng, coords.lat, coords.lng);
          if (d < bestDist) {
            bestDist = d;
            best = c;
          }
        });
        if (best) {
          const bCoords = Data.resolveCoordinates(best);
          const bMapsUrl = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(bCoords.lat + "," + bCoords.lng);
          nearestEl.hidden = false;
          nearestEl.innerHTML = `
            <span><strong>Gần bạn nhất (~${bestDist.toFixed(1)} km):</strong> ${escapeHtml(best.name)} – ${escapeHtml(best.address)}</span>
            <span style="display:flex;gap:8px;flex-wrap:wrap;">
              <a class="btn btn-secondary btn-sm" href="${escapeHtml(bMapsUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Chỉ đường</a>
              <button type="button" class="btn btn-danger btn-sm" data-map-jump="${escapeHtml(best.id)}">Hỗ trợ ngay</button>
            </span>`;
        } else {
          nearestEl.hidden = true;
        }
      }
    }
  }

  function renderMapView(filtered, isHistory) {
    const mapEl = $("#reliefMap");
    const fallbackEl = $("#mapFallbackList");
    if (!mapEl || !fallbackEl) return;

    const allSource = isHistory ? state.historyCases : Data.sortActiveCases(state.activeCases);
    renderZoneSummaryAndNearest(allSource, isHistory);

    // Fallback gọn gàng theo vùng khi mất mạng / không tải được Leaflet CDN
    if (!window.L || typeof window.L.map !== "function") {
      mapEl.hidden = true;
      fallbackEl.hidden = false;

      if (!filtered.length) {
        fallbackEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><h3>Không có điểm phù hợp</h3><p>Hãy đổi bộ lọc hoặc chọn vùng khác.</p></div>`;
        return;
      }

      const groups = {};
      filtered.forEach((rec) => {
        const zId = Data.resolveZoneId(rec);
        const zObj = Data.DAKLAK_ZONES.find((z) => z.id === zId);
        const key = zObj ? zObj.name : rec.area || "Đắk Lắk";
        if (!groups[key]) groups[key] = [];
        groups[key].push(rec);
      });

      fallbackEl.innerHTML =
        `<div class="alert-box alert-amber" style="grid-column:1/-1;margin-bottom:4px;">
          <i data-lucide="wifi-off"></i>
          <span>Chưa tải được nền bản đồ trực tuyến. Đang hiển thị gom nhóm theo từng vùng Đắk Lắk:</span>
        </div>` +
        Object.keys(groups)
          .map((area) => {
            const rows = groups[area]
              .map((rec) => {
                const lv = Data.LEVEL_META[rec.level] || Data.LEVEL_META.YELLOW;
                return `<div class="fallback-item">
                  <span><span class="dot ${lv.dotClass}" style="display:inline-block;margin-right:6px;"></span><strong>${escapeHtml(rec.name)}</strong>${rec.claimedBy ? " (Đang tới)" : ""}</span>
                  <button type="button" class="btn-link" data-map-jump="${escapeHtml(rec.id)}">Xem</button>
                </div>`;
              })
              .join("");
            return `<div class="fallback-group"><h4>${escapeHtml(area)} (${groups[area].length} vụ)</h4>${rows}</div>`;
          })
          .join("");
      refreshIcons();
      return;
    }

    mapEl.hidden = false;
    fallbackEl.hidden = true;

    if (!leafletMap) {
      leafletMap = window.L.map("reliefMap", { scrollWheelZoom: true }).setView([15.8, 107.8], 6);
      window.L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 18,
        attribution: "Tiles &copy; Esri"
      }).addTo(leafletMap);
      leafletLayerGroup = window.L.layerGroup().addTo(leafletMap);
    }

    leafletLayerGroup.clearLayers();
    const bounds = [];

    // Vẽ các vùng cắt Đắk Lắk – Tây Nguyên
    Data.DAKLAK_ZONES.forEach((zone) => {
      const count = allSource.filter((c) => Data.resolveZoneId(c) === zone.id).length;
      const isSelected = selectedZoneId === zone.id;
      const poly = window.L.polygon(zone.bounds, {
        color: isSelected ? "#1E3A8A" : "#475569",
        weight: isSelected ? 2.5 : 1.2,
        dashArray: isSelected ? null : "5, 5",
        fillColor: isSelected ? "#1E3A8A" : "#64748B",
        fillOpacity: isSelected ? 0.12 : 0.05
      });
      poly.bindTooltip(zone.name + " (" + count + " vụ)", { sticky: true });
      poly.on("click", () => {
        selectedZoneId = selectedZoneId === zone.id ? "ALL" : zone.id;
        renderBoard();
      });
      poly.addTo(leafletLayerGroup);
    });

    // Ghim vị trí người cứu trợ nếu có
    if (userGps) {
      window.L.circleMarker([userGps.lat, userGps.lng], {
        radius: 7,
        fillColor: "#1E3A8A",
        color: "#FFFFFF",
        weight: 2.5,
        fillOpacity: 1
      })
        .bindTooltip("Vị trí của bạn", { permanent: false })
        .addTo(leafletLayerGroup);
    }

    filtered.forEach((rec) => {
      const coords = Data.resolveCoordinates(rec);
      const qs = Data.getQuotaStats(rec);
      const isClaimed = !isHistory && Boolean(rec.claimedBy && rec.claimedBy.team);
      const fillColor = isHistory
        ? "#059669"
        : rec.level === "RED"
          ? "#DC2626"
          : rec.level === "YELLOW"
            ? "#D97706"
            : "#059669";

      const marker = window.L.circleMarker([coords.lat, coords.lng], {
        radius: rec.level === "RED" && !isHistory ? 11 : 9,
        fillColor,
        color: isClaimed ? "#1E3A8A" : "#FFFFFF",
        weight: isClaimed ? 4 : 2.5,
        opacity: 1,
        fillOpacity: 0.92
      });

      const phoneLine = rec.phone
        ? `<p class="popup-meta">SĐT: <a href="tel:${escapeHtml(Data.normalizePhone(rec.phone))}">${escapeHtml(rec.phone)}</a></p>`
        : "";
      const claimLine = isClaimed
        ? `<div class="popup-claim">Đang tiếp cận: ${escapeHtml(rec.claimedBy.team)}</div>`
        : "";
      const lv = Data.LEVEL_META[rec.level] || Data.LEVEL_META.YELLOW;

      const gmapsUrl = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(coords.lat + "," + coords.lng);
      const popupHtml = `
        <div>
          <p class="popup-title">${escapeHtml(rec.name)}</p>
          <p class="popup-meta"><strong>${isHistory ? "Đã hỗ trợ" : escapeHtml(lv.shortLabel)}</strong> · ${escapeHtml(rec.id)}</p>
          <p class="popup-meta">${escapeHtml(rec.address)}</p>
          ${phoneLine}
          <p class="popup-meta">Nhu yếu phẩm: <strong>${qs.totalReceived}/${qs.totalQuota} phần</strong></p>
          ${claimLine}
          <a class="popup-jump-btn" href="${escapeHtml(gmapsUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;text-decoration:none;background:#059669;margin-bottom:6px;">Chỉ đường Google Maps</a>
          <button type="button" class="popup-jump-btn" data-map-jump="${escapeHtml(rec.id)}">Hỗ trợ / Xem chi tiết</button>
        </div>`;

      marker.bindPopup(popupHtml);
      marker.addTo(leafletLayerGroup);
      bounds.push([coords.lat, coords.lng]);
    });

    setTimeout(() => {
      if (!leafletMap) return;
      leafletMap.invalidateSize();
      if (selectedZoneId !== "ALL") {
        const z = Data.DAKLAK_ZONES.find((item) => item.id === selectedZoneId);
        if (z) {
          leafletMap.fitBounds(z.bounds, { padding: [24, 24], maxZoom: 12 });
          return;
        }
      }
      if (bounds.length === 1) {
        leafletMap.setView(bounds[0], 11);
      } else if (bounds.length > 1) {
        leafletMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 11 });
      }
    }, 60);
  }

  function renderBoard() {
    const container = $("#casesList");
    const mapWrap = $("#mapViewContainer");
    if (!container) return;

    const isHistory = boardSubtab === "history";
    const source = isHistory ? state.historyCases : Data.sortActiveCases(state.activeCases);
    const filtered = filterCasesList(source);

    if (boardView === "map") {
      container.hidden = true;
      if (mapWrap) mapWrap.hidden = false;
      renderMapView(filtered, isHistory);
      return;
    }

    container.hidden = false;
    if (mapWrap) mapWrap.hidden = true;

    if (!filtered.length) {
      const msg = isHistory
        ? "Chưa có ca nào trong lịch sử đã hỗ trợ phù hợp với bộ lọc hiện tại."
        : "Không còn ca nào đang chờ hỗ trợ phù hợp với bộ lọc hiện tại.";
      container.innerHTML = `
        <div class="card empty-state">
          <span class="empty-icon"><i data-lucide="${isHistory ? "archive" : "check-circle-2"}"></i></span>
          <h3>${isHistory ? "Danh sách lịch sử trống" : "Danh sách chờ đang gọn gàng"}</h3>
          <p>${escapeHtml(msg)}</p>
        </div>`;
      refreshIcons();
      return;
    }

    container.innerHTML = filtered.map((rec) => buildCaseCardHtml(rec, isHistory)).join("");
    refreshIcons();
  }

  function openClaimModal(caseId) {
    const record = state.activeCases.find((c) => c.id === caseId);
    if (!record) return;
    activeClaimCaseId = caseId;
    $("#claimTargetInfo").innerHTML = `<i data-lucide="navigation"></i><div><strong>${escapeHtml(record.name)}</strong><br />${escapeHtml(record.address)}</div>`;
    $("#claimTeamInput").value = $("#teamName") ? $("#teamName").value.trim() : "";
    $("#claimEtaInput").value = "";
    $("#claimModal").hidden = false;
    refreshIcons();
    setTimeout(() => $("#claimTeamInput").focus(), 40);
  }

  function closeClaimModal() {
    $("#claimModal").hidden = true;
    activeClaimCaseId = null;
  }

  function saveClaim() {
    const record = state.activeCases.find((c) => c.id === activeClaimCaseId);
    if (!record) {
      closeClaimModal();
      return;
    }
    const team = $("#claimTeamInput").value.trim();
    if (!team) {
      showToast("Vui lòng nhập tên đoàn hoặc đội xuồng tiếp cận.", { variant: "warning" });
      $("#claimTeamInput").focus();
      return;
    }
    const eta = $("#claimEtaInput").value.trim();
    record.claimedBy = {
      team,
      at: new Date().toISOString(),
      eta
    };
    currentProposal = null;
    closeClaimModal();
    persistAndRender();
    showToast('Đã đánh dấu "' + team + '" đang tiếp cận ' + record.name + ".", { variant: "success" });
  }

  function releaseClaim(caseId) {
    const record = state.activeCases.find((c) => c.id === caseId);
    if (!record || !record.claimedBy) return;
    record.claimedBy = null;
    currentProposal = null;
    persistAndRender();
    showToast("Đã hủy trạng thái đang tiếp cận cho " + record.name + ".");
  }

  function markCaseCompleted(caseId) {
    const idx = state.activeCases.findIndex((c) => c.id === caseId);
    if (idx === -1) return;

    const original = JSON.parse(JSON.stringify(state.activeCases[idx]));
    const completed = Object.assign({}, original, {
      status: "COMPLETED",
      claimedBy: null,
      completedAt: new Date().toISOString(),
      completedReason: "Đã xác nhận giúp đỡ & dọn khỏi danh sách chờ"
    });

    state.activeCases.splice(idx, 1);
    state.historyCases.unshift(completed);
    currentProposal = null;
    persistAndRender();

    showToast('Đã chuyển "' + original.name + '" sang Lịch sử đã hỗ trợ.', {
      seconds: 5,
      onUndo: () => {
        const hIdx = state.historyCases.findIndex((c) => c.id === original.id);
        if (hIdx !== -1) state.historyCases.splice(hIdx, 1);
        state.activeCases.push(original);
        persistAndRender();
        showToast("Đã khôi phục lại ca về danh sách chờ.", { variant: "success" });
      }
    });
  }

  function restoreCaseFromHistory(caseId) {
    const idx = state.historyCases.findIndex((c) => c.id === caseId);
    if (idx === -1) return;
    const item = state.historyCases.splice(idx, 1)[0];
    item.status = "ACTIVE";
    delete item.completedAt;
    delete item.completedReason;
    state.activeCases.push(item);
    currentProposal = null;
    persistAndRender();
    showToast('Đã đưa "' + item.name + '" trở lại danh sách chờ.', { variant: "success" });
  }

  function requestDeleteCase(caseId, bucket) {
    const list = bucket === "HISTORY" ? state.historyCases : state.activeCases;
    const record = list.find((c) => c.id === caseId);
    if (!record) return;

    openConfirmModal(
      "Xóa vĩnh viễn hồ sơ?",
      'Hồ sơ "' + record.name + '" (' + record.id + ") sẽ bị xóa hoàn toàn khỏi hệ thống (chỉ nên dùng cho tin rác hoặc tin sai).",
      "Xóa vĩnh viễn",
      () => {
        const targetList = bucket === "HISTORY" ? state.historyCases : state.activeCases;
        const i = targetList.findIndex((c) => c.id === caseId);
        if (i !== -1) {
          targetList.splice(i, 1);
          currentProposal = null;
          persistAndRender();
          showToast("Đã xóa vĩnh viễn hồ sơ " + record.id + ".");
        }
      }
    );
  }

  /* ---------- Receive Aid Modal ---------- */
  function openReceiveModal(caseId) {
    const record = state.activeCases.find((c) => c.id === caseId);
    if (!record) return;
    const qs = Data.getQuotaStats(record);

    if (qs.isFull) {
      showToast("Đã đủ nhu yếu phẩm – vui lòng chuyển sang hộ khác còn thiếu.", { variant: "warning" });
      return;
    }

    activeReceiveCaseId = caseId;
    const body = $("#receiveModalBody");
    const rowsHtml = Data.ITEM_KEYS.map((key) => {
      const q = qs.quota[key] || 0;
      if (q <= 0) return "";
      const rem = qs.remaining[key];
      const meta = Data.ITEM_META[key];
      return `
        <div class="receive-item-row">
          <div class="receive-item-info">
            <strong>${escapeHtml(meta.fullLabel)}</strong>
            <span>${rem > 0 ? "Còn thiếu tối đa: " + rem + " " + meta.unit : "Đã nhận đủ (" + q + "/" + q + ")"}</span>
          </div>
          <div class="stepper receive-stepper">
            <button type="button" class="stepper-btn" data-rx-delta="-1" data-rx-key="${key}" ${rem === 0 ? "disabled" : ""}>−</button>
            <input type="number" class="stepper-input" id="rx-${key}" min="0" max="${rem}" value="${rem > 0 ? 1 : 0}" ${rem === 0 ? "disabled" : ""} />
            <button type="button" class="stepper-btn" data-rx-delta="1" data-rx-key="${key}" ${rem === 0 ? "disabled" : ""}>+</button>
          </div>
        </div>`;
    }).join("");

    body.innerHTML = `
      <div class="alert-box alert-navy">
        <i data-lucide="info"></i>
        <div>
          <strong>${escapeHtml(record.name)}</strong><br />
          Hệ thống tự giới hạn số lượng để không nhận vượt định mức (${qs.totalReceived}/${qs.totalQuota} phần).
        </div>
      </div>

      <div class="form-group">
        <label for="rxTeamInput" class="field-label">Tên đoàn / Nguồn trao hàng (tùy chọn)</label>
        <input type="text" id="rxTeamInput" class="input-control" placeholder="VD: Nhóm tình nguyện địa phương" />
      </div>

      <div>${rowsHtml}</div>

      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary" id="rxCancelBtn">Hủy</button>
        <button type="button" class="btn btn-primary" id="rxSaveBtn">
          <i data-lucide="check"></i>
          <span>Lưu cập nhật</span>
        </button>
      </div>`;

    $("#receiveModal").hidden = false;
    refreshIcons();

    $("#rxCancelBtn").addEventListener("click", closeReceiveModal);
    $("#rxSaveBtn").addEventListener("click", saveReceiveUpdate);

    body.querySelectorAll("[data-rx-delta]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.rxKey;
        const delta = Number(btn.dataset.rxDelta);
        const input = $("#rx-" + key);
        if (!input || input.disabled) return;
        const max = Number(input.max) || 0;
        const next = Math.max(0, Math.min(max, (Number(input.value) || 0) + delta));
        input.value = String(next);
      });
    });
  }

  function closeReceiveModal() {
    $("#receiveModal").hidden = true;
    activeReceiveCaseId = null;
  }

  function saveReceiveUpdate() {
    const idx = state.activeCases.findIndex((c) => c.id === activeReceiveCaseId);
    if (idx === -1) {
      closeReceiveModal();
      return;
    }

    const record = state.activeCases[idx];
    const qsBefore = Data.getQuotaStats(record);
    const addItems = { noodles: 0, water: 0, lifejackets: 0, medicine: 0 };
    let totalAdded = 0;

    Data.ITEM_KEYS.forEach((key) => {
      const input = $("#rx-" + key);
      if (!input || input.disabled) return;
      const val = Math.max(0, Math.min(qsBefore.remaining[key], Math.floor(Number(input.value) || 0)));
      addItems[key] = val;
      totalAdded += val;
    });

    if (totalAdded <= 0) {
      showToast("Vui lòng nhập ít nhất 1 phần hàng đã nhận.", { variant: "warning" });
      return;
    }

    const team = ($("#rxTeamInput").value || "").trim() || "Đoàn thiện nguyện";
    const originalSnapshot = JSON.parse(JSON.stringify(record));

    Data.ITEM_KEYS.forEach((key) => {
      record.received[key] = Math.min(qsBefore.quota[key], (record.received[key] || 0) + addItems[key]);
    });
    record.history = (record.history || []).concat([
      {
        at: new Date().toISOString(),
        team,
        items: addItems,
        note: "Cập nhật trực tiếp trên Bảng điều phối"
      }
    ]);

    const qsAfter = Data.getQuotaStats(record);
    closeReceiveModal();
    currentProposal = null;

    if (qsAfter.isFull) {
      state.activeCases.splice(idx, 1);
      record.status = "COMPLETED";
      record.claimedBy = null;
      record.completedAt = new Date().toISOString();
      record.completedReason = "Đã nhận đủ 100% định mức (" + team + ")";
      state.historyCases.unshift(record);
      persistAndRender();

      showToast('Hộ "' + record.name + '" đã nhận đủ & tự chuyển sang Lịch sử đã hỗ trợ.', {
        seconds: 5,
        onUndo: () => {
          const hIdx = state.historyCases.findIndex((c) => c.id === originalSnapshot.id);
          if (hIdx !== -1) state.historyCases.splice(hIdx, 1);
          state.activeCases.push(originalSnapshot);
          persistAndRender();
          showToast("Đã hoàn tác cập nhật.", { variant: "success" });
        }
      });
    } else {
      persistAndRender();
      showToast("Đã cập nhật tiến độ nhận hàng cho " + record.name + ".", { variant: "success" });
    }
  }

  /* ---------- Tab 3: Aid Allocator ---------- */
  function readAllocatorStock() {
    return {
      noodles: Math.max(0, Math.floor(Number($("#stockNoodles").value) || 0)),
      water: Math.max(0, Math.floor(Number($("#stockWater").value) || 0)),
      lifejackets: Math.max(0, Math.floor(Number($("#stockLifejackets").value) || 0)),
      medicine: Math.max(0, Math.floor(Number($("#stockMedicine").value) || 0))
    };
  }

  /* ---------- Export: Zalo/SMS, CSV (Excel), Print ---------- */
  function buildExportPayload(proposal, teamName, teamOrigin, confirmed) {
    return {
      proposal,
      teamName: (teamName || "").trim() || "Đoàn thiện nguyện",
      teamOrigin: (teamOrigin || "").trim() || "Chưa ghi rõ",
      confirmed: Boolean(confirmed),
      createdAt: new Date().toISOString()
    };
  }

  function formatZaloSummary(exp) {
    const lines = [
      "[CAREBRIDGE AI] PHIẾU ĐIỀU PHỐI CỨU TRỢ",
      "Đoàn: " + exp.teamName + (exp.teamOrigin ? " (Xuất phát: " + exp.teamOrigin + ")" : ""),
      "Thời gian: " + Data.formatClockTime(exp.createdAt),
      "Trạng thái: " + (exp.confirmed ? "Đã xác nhận bàn giao" : "Kế hoạch dự kiến"),
      "Tổng: " + exp.proposal.householdsAssisted + " điểm · " + exp.proposal.totalUnitsAllocated + " phần hàng",
      "------------------------"
    ];

    exp.proposal.plan.forEach((p, idx) => {
      const itemsText = Data.ITEM_KEYS.map((k) => {
        const v = p.assigned[k];
        return v > 0 ? v + " " + Data.ITEM_META[k].unit + " " + Data.ITEM_META[k].label.toLowerCase() : "";
      })
        .filter(Boolean)
        .join(", ");
      const lv = (Data.LEVEL_META[p.level] || Data.LEVEL_META.YELLOW).shortLabel;
      lines.push(
        idx + 1 + ". [" + lv + "] " + p.name + " (" + p.caseId + ")" +
          "\n   Đ/c: " + p.address +
          (p.phone ? "\n   SĐT: " + p.phone : "") +
          "\n   Giao: " + itemsText +
          " (" + p.beforeReceived + "/" + p.totalQuota + " -> " + p.afterReceived + "/" + p.totalQuota + " phần)"
      );
    });

    const leftoverText = Data.ITEM_KEYS.map((k) => {
      const v = exp.proposal.leftover[k] || 0;
      return v > 0 ? v + " " + Data.ITEM_META[k].unit + " " + Data.ITEM_META[k].label.toLowerCase() : "";
    })
      .filter(Boolean)
      .join(", ");

    lines.push("------------------------");
    lines.push("Hàng còn lại trên xe: " + (leftoverText || "Đã chia hết"));
    return lines.join("\n");
  }

  function copyZaloText(exp) {
    const text = formatZaloSummary(exp);
    const fallbackCopy = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        showToast("Đã sao chép tóm tắt! Bạn có thể dán thẳng vào Zalo hoặc SMS.", { variant: "success" });
      } catch (_err) {
        showToast("Không sao chép tự động được. Vui lòng thử trình duyệt khác.", { variant: "warning" });
      }
      ta.remove();
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text).then(
        () => showToast("Đã sao chép tóm tắt gửi Zalo/SMS!", { variant: "success" }),
        fallbackCopy
      );
    } else {
      fallbackCopy();
    }
  }

  function csvCell(val) {
    return '"' + String(val == null ? "" : val).replace(/"/g, '""') + '"';
  }

  function exportCsvFile(exp) {
    const header = [
      "STT", "Ma ho", "Muc do", "Ten ho dan", "Dia chi", "SDT",
      "Mi tom (thung)", "Nuoc sach (thung)", "Ao phao (ao)", "Tui thuoc (tui)",
      "Truoc giao", "Sau giao", "Ghi chu"
    ];
    const rows = [header.map(csvCell).join(",")];

    exp.proposal.plan.forEach((p, idx) => {
      const lv = (Data.LEVEL_META[p.level] || Data.LEVEL_META.YELLOW).label;
      rows.push(
        [
          idx + 1,
          p.caseId,
          lv,
          p.name,
          p.address,
          p.phone || "",
          p.assigned.noodles || 0,
          p.assigned.water || 0,
          p.assigned.lifejackets || 0,
          p.assigned.medicine || 0,
          p.beforeReceived + "/" + p.totalQuota,
          p.afterReceived + "/" + p.totalQuota,
          p.willComplete ? "Đủ định mức" : "Chưa đủ"
        ]
          .map(csvCell)
          .join(",")
      );
    });

    const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "carebridge-phieu-dieu-phoi.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Đã tải file CSV (mở trực tiếp bằng Excel).", { variant: "success" });
  }

  function printManifest(exp) {
    const target = $("#printManifest");
    if (!target) return;

    const rowsHtml = exp.proposal.plan
      .map((p, idx) => {
        const itemsText = Data.ITEM_KEYS.map((k) => {
          const v = p.assigned[k];
          return v > 0 ? v + " " + Data.ITEM_META[k].unit + " " + Data.ITEM_META[k].label.toLowerCase() : "";
        })
          .filter(Boolean)
          .join(", ");
        const lv = (Data.LEVEL_META[p.level] || Data.LEVEL_META.YELLOW).label;
        return `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(p.caseId)}<br /><small>${escapeHtml(lv)}</small></td>
          <td><strong>${escapeHtml(p.name)}</strong><br />${escapeHtml(p.address)}${p.phone ? "<br />SĐT: " + escapeHtml(p.phone) : ""}</td>
          <td>${escapeHtml(itemsText)}</td>
          <td>${p.afterReceived}/${p.totalQuota} phần${p.willComplete ? " (Đủ)" : ""}</td>
          <td></td>
        </tr>`;
      })
      .join("");

    target.innerHTML = `
      <div class="print-header">
        <h1>PHIẾU ĐIỀU PHỐI CỨU TRỢ – CAREBRIDGE AI</h1>
        <p><strong>Đoàn thiện nguyện:</strong> ${escapeHtml(exp.teamName)} · <strong>Điểm xuất phát:</strong> ${escapeHtml(exp.teamOrigin)}</p>
        <p><strong>Thời gian lập phiếu:</strong> ${escapeHtml(Data.formatClockTime(exp.createdAt))} · <strong>Tổng:</strong> ${exp.proposal.householdsAssisted} điểm / ${exp.proposal.totalUnitsAllocated} phần hàng</p>
      </div>
      <table class="print-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Mã / Mức</th>
            <th>Hộ dân & Địa chỉ</th>
            <th>Số hàng bàn giao</th>
            <th>Tiến độ</th>
            <th>Ký nhận</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="print-footer">
        <span>Đại diện đoàn giao hàng (ký, ghi rõ họ tên)</span>
        <span>Đại diện địa phương / trưởng thôn xác nhận</span>
      </div>`;

    window.print();
  }

  function renderAllocationPlan(proposal) {
    const area = $("#allocationPlanArea");
    if (!area) return;

    if (!proposal.plan.length) {
      area.innerHTML = `
        <div class="card empty-plan-card">
          <span class="empty-icon"><i data-lucide="info"></i></span>
          <h3>Không có điểm nào cần nhận thêm số hàng này</h3>
          <p>Các hộ đang chờ có thể đã đủ định mức đối với loại hàng bạn nhập, đang có đoàn khác tiếp cận hoặc danh sách chờ đang trống. Hệ thống tuyệt đối không phân bổ dư.</p>
        </div>`;
      refreshIcons();
      return;
    }

    const rowsHtml = proposal.plan
      .map((p) => {
        const levelInfo = Data.LEVEL_META[p.level] || Data.LEVEL_META.YELLOW;
        const chips = Data.ITEM_KEYS.map((k) => {
          const v = p.assigned[k];
          if (!v) return "";
          return `<span class="alloc-chip">+${v} ${escapeHtml(Data.ITEM_META[k].unit)} ${escapeHtml(Data.ITEM_META[k].label.toLowerCase())}</span>`;
        }).join("");
        const claimedTag = p.claimedBy && p.claimedBy.team
          ? ` · <span class="badge badge-navy">Đang tiếp cận: ${escapeHtml(p.claimedBy.team)}</span>`
          : "";

        return `
          <div class="plan-row level-${escapeHtml(p.level)}">
            <div class="plan-row-head">
              <span class="plan-row-title">${escapeHtml(p.name)}</span>
              <span class="badge ${levelInfo.badgeClass}">${escapeHtml(levelInfo.label)}</span>
            </div>
            <div class="plan-row-address">${escapeHtml(p.address)} ${p.phone ? "· " + escapeHtml(p.phone) : ""}</div>
            <div class="alloc-badges">${chips}</div>
            <div class="plan-after-text">
              Tiến độ: ${p.beforeReceived}/${p.totalQuota} → <strong>${p.afterReceived}/${p.totalQuota} phần</strong>
              ${p.willComplete ? ' · <span class="badge badge-green">Sẽ đủ định mức & dọn khỏi danh sách chờ</span>' : ""}
              ${claimedTag}
            </div>
          </div>`;
      })
      .join("");

    const leftoverParts = [];
    Data.ITEM_KEYS.forEach((k) => {
      if (proposal.leftover[k] > 0) {
        leftoverParts.push(proposal.leftover[k] + " " + Data.ITEM_META[k].unit + " " + Data.ITEM_META[k].label.toLowerCase());
      }
    });

    const skippedText =
      "Đã bỏ qua " +
      proposal.completedHistoryCount +
      " hộ trong Lịch sử" +
      (proposal.skippedFullCount ? ", " + proposal.skippedFullCount + " hộ đủ định mức" : "") +
      (proposal.skippedClaimedCount ? " và " + proposal.skippedClaimedCount + " điểm đang có đoàn tiếp cận" : "") +
      ".";

    area.innerHTML = `
      <div class="card">
        <div class="card-title-row">
          <h2 class="card-title">
            <i data-lucide="clipboard-check"></i>
            <span>Đề xuất phân bổ tối ưu</span>
          </h2>
          <span class="badge badge-navy">${proposal.householdsAssisted} điểm ưu tiên</span>
        </div>

        <div class="plan-summary">
          <div class="plan-stat">
            <span>Số hộ được chia</span>
            <strong>${proposal.householdsAssisted} hộ</strong>
          </div>
          <div class="plan-stat">
            <span>Tổng phần hàng chia</span>
            <strong>${proposal.totalUnitsAllocated} phần</strong>
          </div>
          <div class="plan-stat">
            <span>Sẽ đủ định mức & dọn</span>
            <strong>${proposal.willCompleteCount} hộ</strong>
          </div>
        </div>

        <div class="alert-box alert-navy">
          <i data-lucide="shield-check"></i>
          <span>${escapeHtml(skippedText)} Không phân bổ vượt định mức cho bất kỳ hộ nào.</span>
        </div>

        <div class="plan-items-list">${rowsHtml}</div>

        <div class="plan-leftover">
          <strong>Hàng còn dư sau khi chia:</strong>
          ${escapeHtml(leftoverParts.length ? leftoverParts.join(", ") : "Đã phân bổ hết toàn bộ hàng có sẵn")}
        </div>

        <button type="button" class="btn btn-success btn-lg btn-block" id="confirmAllocationBtn">
          <i data-lucide="check-check"></i>
          <span>Xác nhận nhận hỗ trợ các điểm này</span>
        </button>

        <div class="export-actions-bar">
          <button type="button" class="btn btn-secondary" data-export="zalo">
            <i data-lucide="copy"></i>
            <span>Sao chép gửi Zalo</span>
          </button>
          <button type="button" class="btn btn-secondary" data-export="print">
            <i data-lucide="printer"></i>
            <span>In phiếu giao hàng</span>
          </button>
          <button type="button" class="btn btn-secondary" data-export="csv">
            <i data-lucide="download"></i>
            <span>Xuất CSV (Excel)</span>
          </button>
        </div>
      </div>`;

    refreshIcons();

    const getCurrentExport = () => buildExportPayload(proposal, $("#teamName").value, $("#teamOrigin").value, false);
    area.querySelectorAll("[data-export]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const exp = getCurrentExport();
        if (btn.dataset.export === "zalo") copyZaloText(exp);
        else if (btn.dataset.export === "print") printManifest(exp);
        else if (btn.dataset.export === "csv") exportCsvFile(exp);
      });
    });

    $("#confirmAllocationBtn").addEventListener("click", () => {
      if (!currentProposal || !currentProposal.plan.length) return;
      const teamName = $("#teamName").value.trim();
      const teamOrigin = $("#teamOrigin").value.trim();
      lastConfirmedExport = buildExportPayload(currentProposal, teamName, teamOrigin, true);
      const res = Allocator.applyAllocationPlan(state, currentProposal, teamName, teamOrigin);
      currentProposal = null;
      persistAndRender();

      area.innerHTML = `
        <div class="card empty-plan-card">
          <div class="alert-box alert-green" style="text-align:left; margin-bottom:14px;">
            <i data-lucide="check-circle-2"></i>
            <div>
              <strong>Đã xác nhận hỗ trợ ${res.updatedCount} điểm thành công!</strong><br />
              ${res.autoCompletedCount > 0 ? "Có " + res.autoCompletedCount + " hộ đã đủ định mức và tự động chuyển sang Lịch sử đã hỗ trợ để tránh tắc nghẽn danh sách." : "Tiến độ nhận hàng đã được cập nhật cho các hộ tương ứng."}
            </div>
          </div>
          <div class="export-actions-bar" style="margin-bottom:14px;">
            <button type="button" class="btn btn-secondary" data-confirmed-export="zalo">
              <i data-lucide="copy"></i>
              <span>Sao chép gửi Zalo</span>
            </button>
            <button type="button" class="btn btn-secondary" data-confirmed-export="print">
              <i data-lucide="printer"></i>
              <span>In phiếu giao hàng</span>
            </button>
            <button type="button" class="btn btn-secondary" data-confirmed-export="csv">
              <i data-lucide="download"></i>
              <span>Xuất CSV (Excel)</span>
            </button>
          </div>
          <button type="button" class="btn btn-primary" data-jump-board="active">
            <i data-lucide="clipboard-list"></i>
            <span>Xem Bảng điều phối</span>
          </button>
        </div>`;

      area.querySelectorAll("[data-confirmed-export]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!lastConfirmedExport) return;
          if (btn.dataset.confirmedExport === "zalo") copyZaloText(lastConfirmedExport);
          else if (btn.dataset.confirmedExport === "print") printManifest(lastConfirmedExport);
          else if (btn.dataset.confirmedExport === "csv") exportCsvFile(lastConfirmedExport);
        });
      });

      const jumpBtn = area.querySelector("[data-jump-board]");
      if (jumpBtn) {
        jumpBtn.addEventListener("click", () => {
          boardSubtab = "active";
          boardView = "list";
          updateViewSwitchUI();
          updateSubtabUI();
          switchTab("board");
        });
      }

      refreshIcons();
      showToast("Đã cập nhật tiến độ phân bổ cho " + res.updatedCount + " hộ.", { variant: "success" });
    });
  }

  function handleAllocateSubmit(event) {
    event.preventDefault();
    const stock = readAllocatorStock();
    if (Data.sumItems(stock) <= 0) {
      showToast("Vui lòng nhập ít nhất 1 loại hàng cứu trợ lớn hơn 0.", { variant: "warning" });
      return;
    }
    const skipClaimed = Boolean($("#skipClaimedToggle") && $("#skipClaimedToggle").checked);
    currentProposal = Allocator.computeAllocationPlan(state, stock, { skipClaimed });
    renderAllocationPlan(currentProposal);
  }

  /* ---------- Settings Modal ---------- */
  function openSettingsModal() {
    const key = Data.getApiKey();
    const input = $("#geminiApiKeyInput");
    const status = $("#apiKeyStatus");
    input.value = key;
    input.type = "password";
    status.textContent = key
      ? "Đang sử dụng Gemini API Key (mô hình gemini-2.5-flash)."
      : "Đang chạy Chế độ phân tích mô phỏng thông minh (không cần API key).";
    status.style.color = key ? "var(--green-text)" : "var(--text-secondary)";
    $("#settingsModal").hidden = false;
    refreshIcons();
  }

  function closeSettingsModal() {
    $("#settingsModal").hidden = true;
  }

  /* ---------- Confirm Modal ---------- */
  function openConfirmModal(title, message, proceedText, onConfirm) {
    $("#confirmModalTitle").textContent = title;
    $("#confirmModalMessage").textContent = message;
    $("#confirmProceedBtn").textContent = proceedText || "Xác nhận";
    confirmCallback = onConfirm;
    $("#confirmModal").hidden = false;
  }

  function closeConfirmModal() {
    $("#confirmModal").hidden = true;
    confirmCallback = null;
  }

  function updateSubtabUI() {
    $("#subtabActive").classList.toggle("is-active", boardSubtab === "active");
    $("#subtabActive").setAttribute("aria-selected", boardSubtab === "active" ? "true" : "false");
    $("#subtabHistory").classList.toggle("is-active", boardSubtab === "history");
    $("#subtabHistory").setAttribute("aria-selected", boardSubtab === "history" ? "true" : "false");
  }

  function updateViewSwitchUI() {
    $("#viewListBtn").classList.toggle("is-active", boardView === "list");
    $("#viewMapBtn").classList.toggle("is-active", boardView === "map");
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    // Brand home link
    $("#brandHome").addEventListener("click", (e) => {
      e.preventDefault();
      switchTab("submit");
    });

    // Main 3 tabs
    $$(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Quick scenarios
    $$(".scenario-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.scenario;
        const text = Data.QUICK_SCENARIOS[key];
        if (!text) return;
        $("#sosInput").value = text;
        $("#sosInput").focus();
        showToast("Đã điền tình huống mẫu. Bấm \"Phân tích & Gửi tin\" để kiểm tra.");
      });
    });

    // Submit form
    $("#sosForm").addEventListener("submit", handleSosSubmit);
    if ($("#clearInputBtn")) {
      $("#clearInputBtn").addEventListener("click", () => {
        $("#sosInput").value = "";
        $("#analysisResult").hidden = true;
        $("#analysisResult").innerHTML = "";
        $("#sosInput").focus();
      });
    }
    if ($("#retryGpsBtn")) {
      $("#retryGpsBtn").addEventListener("click", requestGps);
    }

    // Delegated clicks inside analysis result
    $("#analysisResult").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-jump-board]");
      if (!btn) return;
      boardSubtab = btn.dataset.jumpBoard === "history" ? "history" : "active";
      const q = btn.dataset.jumpSearch;
      if (q) {
        searchQuery = q;
        $("#searchInput").value = q;
      } else {
        searchQuery = "";
        $("#searchInput").value = "";
      }
      levelFilter = "ALL";
      $$(".filter-chip").forEach((c) => c.classList.toggle("is-active", c.dataset.level === "ALL"));
      boardView = "list";
      updateViewSwitchUI();
      updateSubtabUI();
      switchTab("board");
    });

    // Board subtabs & view switcher (List | Map)
    $("#subtabActive").addEventListener("click", () => {
      boardSubtab = "active";
      updateSubtabUI();
      renderBoard();
    });
    $("#subtabHistory").addEventListener("click", () => {
      boardSubtab = "history";
      updateSubtabUI();
      renderBoard();
    });
    $("#viewListBtn").addEventListener("click", () => {
      boardView = "list";
      updateViewSwitchUI();
      renderBoard();
    });
    $("#viewMapBtn").addEventListener("click", () => {
      boardView = "map";
      updateViewSwitchUI();
      renderBoard();
    });

    // Click nút "Xem thẻ chi tiết" hoặc chọn vùng trên Bản đồ
    $("#mapViewContainer").addEventListener("click", (e) => {
      const zoneBtn = e.target.closest("[data-zone-select]");
      if (zoneBtn) {
        selectedZoneId = zoneBtn.dataset.zoneSelect;
        renderBoard();
        return;
      }
      const btn = e.target.closest("[data-map-jump]");
      if (!btn) return;
      const id = btn.dataset.mapJump;
      searchQuery = id;
      $("#searchInput").value = id;
      selectedZoneId = "ALL";
      levelFilter = "ALL";
      $$(".filter-chip").forEach((c) => c.classList.toggle("is-active", c.dataset.level === "ALL"));
      boardView = "list";
      updateViewSwitchUI();
      renderBoard();
    });

    // Search & level filter
    $("#searchInput").addEventListener("input", (e) => {
      searchQuery = e.target.value;
      renderBoard();
    });
    $$(".filter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        levelFilter = chip.dataset.level;
        $$(".filter-chip").forEach((c) => c.classList.toggle("is-active", c === chip));
        renderBoard();
      });
    });

    // Delegated case card actions
    $("#casesList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      const id = btn.dataset.id;

      if (action === "receive") openReceiveModal(id);
      else if (action === "claim") openClaimModal(id);
      else if (action === "unclaim") releaseClaim(id);
      else if (action === "complete") markCaseCompleted(id);
      else if (action === "restore") restoreCaseFromHistory(id);
      else if (action === "delete") requestDeleteCase(id, btn.dataset.bucket);
    });

    // Allocator form & steppers
    $("#allocateForm").addEventListener("submit", handleAllocateSubmit);
    $("#fillTeamSampleBtn").addEventListener("click", () => {
      $("#teamName").value = "Đoàn Thiện nguyện Miền Trung Xanh";
      $("#teamOrigin").value = "TP. Đà Nẵng";
      $("#stockNoodles").value = "6";
      $("#stockWater").value = "6";
      $("#stockLifejackets").value = "5";
      $("#stockMedicine").value = "2";
      showToast("Đã điền số lượng hàng mẫu của đoàn cứu trợ.");
    });

    $$("[data-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $("#" + btn.dataset.target);
        if (!input) return;
        const delta = Number(btn.dataset.delta);
        const next = Math.max(0, Math.min(999, (Number(input.value) || 0) + delta));
        input.value = String(next);
      });
    });

    // Settings modal
    $("#openSettingsBtn").addEventListener("click", openSettingsModal);
    $("#closeSettingsBtn").addEventListener("click", closeSettingsModal);
    $("#settingsModal").addEventListener("click", (e) => {
      if (e.target === $("#settingsModal")) closeSettingsModal();
    });

    $("#toggleKeyVisibilityBtn").addEventListener("click", () => {
      const input = $("#geminiApiKeyInput");
      const icon = $("#toggleKeyIcon");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      if (icon) icon.setAttribute("data-lucide", show ? "eye-off" : "eye");
      refreshIcons();
    });

    $("#saveApiKeyBtn").addEventListener("click", () => {
      const val = $("#geminiApiKeyInput").value.trim();
      Data.setApiKey(val);
      updateModeIndicator();
      const status = $("#apiKeyStatus");
      status.textContent = val
        ? "Đã lưu API Key. Từ giờ sẽ phân tích trực tiếp bằng Gemini 2.5 Flash."
        : "Đã xóa key. Hệ thống dùng Chế độ mô phỏng thông minh.";
      status.style.color = val ? "var(--green-text)" : "var(--text-secondary)";
      showToast(val ? "Đã lưu Gemini API Key." : "Đã chuyển về chế độ mô phỏng.", { variant: "success" });
    });

    $("#clearApiKeyBtn").addEventListener("click", () => {
      $("#geminiApiKeyInput").value = "";
      Data.setApiKey("");
      updateModeIndicator();
      const status = $("#apiKeyStatus");
      status.textContent = "Đã xóa key. Hệ thống dùng Chế độ mô phỏng thông minh.";
      status.style.color = "var(--text-secondary)";
      showToast("Đã xóa Gemini API Key.");
    });

    $("#resetDemoBtn").addEventListener("click", () => {
      closeSettingsModal();
      openConfirmModal(
        "Reset dữ liệu mẫu?",
        "Toàn bộ thay đổi hiện tại sẽ được thay bằng 6 ca cầu cứu mẫu ở miền Trung và 1 ca lịch sử đã nhận đủ hàng.",
        "Reset ngay",
        () => {
          state = Data.buildSeedState();
          searchQuery = "";
          $("#searchInput").value = "";
          levelFilter = "ALL";
          $$(".filter-chip").forEach((c) => c.classList.toggle("is-active", c.dataset.level === "ALL"));
          boardSubtab = "active";
          boardView = "list";
          updateViewSwitchUI();
          updateSubtabUI();
          currentProposal = null;
          lastConfirmedExport = null;
          $("#analysisResult").hidden = true;
          $("#allocationPlanArea").innerHTML = `
            <div class="card empty-plan-card">
              <span class="empty-icon"><i data-lucide="clipboard-check"></i></span>
              <h3>Chưa có đề xuất phân bổ</h3>
              <p>Nhập số lượng hàng ở bên trái và bấm <strong>"Đề xuất phân bổ tối ưu"</strong> để hệ thống tự tính lượng hàng vừa đủ cho từng hộ đang thiếu.</p>
            </div>`;
          persistAndRender();
          refreshIcons();
          showToast("Đã khôi phục dữ liệu mẫu ban đầu.", { variant: "success" });
        }
      );
    });

    // Receive modal close
    $("#closeReceiveBtn").addEventListener("click", closeReceiveModal);
    $("#receiveModal").addEventListener("click", (e) => {
      if (e.target === $("#receiveModal")) closeReceiveModal();
    });

    // Confirm modal
    $("#closeConfirmBtn").addEventListener("click", closeConfirmModal);
    $("#confirmCancelBtn").addEventListener("click", closeConfirmModal);
    $("#confirmModal").addEventListener("click", (e) => {
      if (e.target === $("#confirmModal")) closeConfirmModal();
    });
    $("#confirmProceedBtn").addEventListener("click", () => {
      const fn = confirmCallback;
      closeConfirmModal();
      if (typeof fn === "function") fn();
    });

    // Claim modal
    $("#closeClaimBtn").addEventListener("click", closeClaimModal);
    $("#claimCancelBtn").addEventListener("click", closeClaimModal);
    $("#claimSaveBtn").addEventListener("click", saveClaim);
    $("#claimModal").addEventListener("click", (e) => {
      if (e.target === $("#claimModal")) closeClaimModal();
    });

    // Firebase Config handlers in Settings
    if ($("#saveFirebaseBtn")) {
      $("#saveFirebaseBtn").addEventListener("click", () => {
        const raw = ($("#firebaseConfigInput").value || "").trim();
        try {
          const parsed = JSON.parse(raw);
          if (!parsed.apiKey || !parsed.projectId) {
            throw new Error("Thiếu apiKey hoặc projectId");
          }
          DB.setFirebaseConfig(parsed);
          const ok = DB.initCloud(
            (active, hist) => {
              state.activeCases = Data.sortActiveCases(active);
              state.historyCases = hist;
              persistAndRender();
            },
            updateDbIndicator
          );
          $("#firebaseStatus").textContent = ok
            ? "Đã kết nối Firebase Firestore thời gian thực!"
            : "Đã lưu cấu hình nhưng chưa khởi tạo được Firebase SDK.";
          $("#firebaseStatus").style.color = ok ? "var(--green-text)" : "var(--amber-text)";
          showToast(ok ? "Đã kết nối Database thời gian thực." : "Đã lưu cấu hình Firebase.", { variant: "success" });
        } catch (_err) {
          showToast("JSON cấu hình Firebase không hợp lệ (cần có apiKey và projectId).", { variant: "warning" });
        }
      });
    }

    if ($("#syncSeedToCloudBtn")) {
      $("#syncSeedToCloudBtn").addEventListener("click", async () => {
        if (!DB || !DB.isCloud()) {
          showToast("Vui lòng kết nối Database trước khi đẩy dữ liệu.", { variant: "warning" });
          return;
        }
        const ok = await DB.syncAllCases(state.activeCases, state.historyCases);
        showToast(ok ? "Đã đồng bộ dữ liệu mẫu lên Cloud!" : "Không thể đồng bộ lên Cloud.", { variant: ok ? "success" : "warning" });
      });
    }

    if ($("#clearFirebaseBtn")) {
      $("#clearFirebaseBtn").addEventListener("click", () => {
        DB.setFirebaseConfig(null);
        $("#firebaseConfigInput").value = "";
        updateDbIndicator(false);
        $("#firebaseStatus").textContent = "Đã ngắt kết nối Cloud. Đang dùng bộ nhớ cục bộ.";
        showToast("Đã ngắt kết nối Firebase.");
      });
    }

    // Keyboard Escape closes open modals
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("#confirmModal").hidden) closeConfirmModal();
        else if (!$("#claimModal").hidden) closeClaimModal();
        else if (!$("#receiveModal").hidden) closeReceiveModal();
        else if (!$("#settingsModal").hidden) closeSettingsModal();
      }
    });
  }

  function init() {
    initVoiceButton();
    bindEvents();
    updateModeIndicator();
    updateViewSwitchUI();
    renderCountsAndStats();
    renderBoard();
    refreshIcons();
    requestGps();

    if (DB && DB.getFirebaseConfig()) {
      const cfg = DB.getFirebaseConfig();
      if ($("#firebaseConfigInput")) $("#firebaseConfigInput").value = JSON.stringify(cfg);
      let seededOnce = false;
      DB.initCloud(
        (active, hist) => {
          if (!seededOnce && active.length === 0 && hist.length === 0) {
            seededOnce = true;
            const seed = Data.buildSeedState();
            DB.syncAllCases(seed.activeCases, seed.historyCases);
            return;
          }
          seededOnce = true;
          state.activeCases = Data.sortActiveCases(active);
          state.historyCases = hist;
          persistAndRender();
        },
        updateDbIndicator
      );
    } else {
      updateDbIndicator(false);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
