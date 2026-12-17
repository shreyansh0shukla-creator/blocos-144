(() => {
  const STORAGE_DAYS = "blocos_days_v1";
  const STORAGE_TAGS = "blocos_tags_v1";
  const STORAGE_SETTINGS = "blocos_settings_v1";
  const STORAGE_THEME = "blocos_device_only_theme";

  const THEMES = [
    { id: "dark", color: "#0b0f19", isLight: false },
    { id: "oled", color: "#000000", isLight: false },
    { id: "light", color: "#ffffff", isLight: true },
    { id: "forest", color: "#071a14", isLight: false },
    { id: "cyber", color: "#0f0720", isLight: false }
  ];

  const DEFAULT_TAGS = [
    { id: "study", name: "Study", icon: "📚", color: "#10b981", productive: true },
    { id: "code", name: "Coding", icon: "💻", color: "#6366f1", productive: true },
    { id: "workout", name: "Workout", icon: "💪", color: "#f59e0b", productive: true },
    { id: "rest", name: "Rest/Meal", icon: "☕", color: "#06b6d4", productive: false },
    { id: "sleep", name: "Sleep", icon: "😴", color: "#475569", productive: false }
  ];

  const DEFAULT_SETTINGS = {
    dob: "2000-01-01",
    lifespan: 80,
    notifEnabled: false,
    notifAssignedOnly: false,
    soundChime: true,
    wakeLock: false,
    customNotifs: []
  };

  let tags = JSON.parse(localStorage.getItem(STORAGE_TAGS) || "null") || DEFAULT_TAGS;
  let days = JSON.parse(localStorage.getItem(STORAGE_DAYS) || "{}");
  let settings = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || "{}"));
  let currentTheme = localStorage.getItem(STORAGE_THEME) || "dark";

  let currentDate = toDateStr(new Date());
  let currentMode = "select";
  let activeTagId = tags[0]?.id || "study";
  let selectedBlocks = new Set();
  let undoStack = [];
  let lastNotifiedKey = "";
  let wakeLockSentinel = null;

  // Apply theme & sync Android status/navigation bars
  function applyTheme(themeId) {
    const meta = THEMES.find((t) => t.id === themeId) || THEMES[0];
    currentTheme = meta.id;
    document.documentElement.setAttribute("data-theme", meta.id);
    localStorage.setItem(STORAGE_THEME, meta.id);
    const metaEl = document.getElementById("meta-theme-color");
    if (metaEl) metaEl.setAttribute("content", meta.color);
    if (window.AndroidTheme && typeof window.AndroidTheme.setSystemBars === "function") {
      window.AndroidTheme.setSystemBars(meta.color, meta.isLight);
    }
    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setTheme === meta.id);
    });
  }

  function toDateStr(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function getDayData(dateStr) {
    if (!days[dateStr]) days[dateStr] = {};
    return days[dateStr];
  }
  function saveAll() {
    localStorage.setItem(STORAGE_TAGS, JSON.stringify(tags));
    localStorage.setItem(STORAGE_DAYS, JSON.stringify(days));
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
    scheduleNativeNotifications();
  }
  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("show"), 2400);
  }
  function blockTimeLabel(idx) {
    const h = Math.floor(idx / 6);
    const m = (idx % 6) * 10;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  function getCurrentBlockIdx(now = new Date()) {
    return now.getHours() * 6 + Math.floor(now.getMinutes() / 10);
  }

  // ===== Native Capacitor LocalNotifications (Offline + Background Alarms) =====
  function getNativeLocalNotif() {
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
      return window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
    }
    return null;
  }

  async function scheduleNativeNotifications() {
    const LN = getNativeLocalNotif();
    if (!LN) return;
    try {
      const perm = await LN.requestPermissions();
      if (perm.display !== "granted") return;

      const pending = await LN.getPending();
      if (pending.notifications && pending.notifications.length) {
        await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
      }
      if (!settings.notifEnabled) return;

      const toSchedule = [];
      let idCounter = 1000;

      // Daily repeating custom reminders
      (settings.customNotifs || []).forEach((n) => {
        if (!n.time) return;
        const [hh, mm] = n.time.split(":").map(Number);
        toSchedule.push({
          id: idCounter++,
          title: "BlocOS 144 — Reminder",
          body: n.title || "Custom alert",
          schedule: { on: { hour: hh, minute: mm }, repeats: true, allowWhileIdle: true },
          smallIcon: "ic_stat_icon_config_sample",
          iconColor: "#10b981"
        });
      });

      // Next 12 ten-minute blocks (2 hours ahead)
      const now = new Date();
      const todayData = getDayData(toDateStr(now));
      for (let step = 1; step <= 12; step++) {
        const target = new Date(now.getTime());
        const nextMin = Math.ceil((now.getMinutes() + 1) / 10) * 10 + (step - 1) * 10;
        target.setMinutes(nextMin, 0, 0);

        const bIdx = target.getHours() * 6 + Math.floor(target.getMinutes() / 10);
        const entry = todayData[bIdx];
        if (settings.notifAssignedOnly && !entry) continue;

        const tag = entry ? tags.find((t) => t.id === entry.tagId) : null;
        const hm = `${String(target.getHours()).padStart(2, "0")}:${String(target.getMinutes()).padStart(2, "0")}`;

        toSchedule.push({
          id: idCounter++,
          title: `Block ${hm}`,
          body: tag ? `Starting: ${tag.icon} ${tag.name}` : "New 10-minute block started",
          schedule: { at: target, allowWhileIdle: true },
          smallIcon: "ic_stat_icon_config_sample",
          iconColor: "#10b981"
        });
      }

      if (toSchedule.length) {
        await LN.schedule({ notifications: toSchedule });
      }
    } catch (e) {
      console.warn("Native notification error:", e);
    }
  }

  // ===== Navigation =====
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  function switchTab(tab) {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${tab}`));
    if (tab === "stats") renderStats();
    if (tab === "lifeos") renderLifeOS();
    if (tab === "settings") renderSettings();
  }
  document.getElementById("btnAlertsShortcut").addEventListener("click", () => switchTab("settings"));
  document.getElementById("btnQuickTheme").addEventListener("click", () => {
    const idx = THEMES.findIndex((t) => t.id === currentTheme);
    const next = THEMES[(idx + 1) % THEMES.length];
    applyTheme(next.id);
    showToast(`Theme: ${next.id}`);
  });

  // ===== Date Controls =====
  const datePicker = document.getElementById("datePicker");
  datePicker.value = currentDate;
  datePicker.addEventListener("change", () => {
    if (!datePicker.value) return;
    currentDate = datePicker.value;
    selectedBlocks.clear();
    renderGrid();
    updateSelectionBar();
  });
  document.getElementById("btnPrevDay").addEventListener("click", () => shiftDay(-1));
  document.getElementById("btnNextDay").addEventListener("click", () => shiftDay(1));
  document.getElementById("btnToday").addEventListener("click", () => {
    currentDate = toDateStr(new Date());
    datePicker.value = currentDate;
    selectedBlocks.clear();
    renderGrid();
    updateSelectionBar();
  });
  function shiftDay(delta) {
    const d = new Date(currentDate + "T00:00:00");
    d.setDate(d.getDate() + delta);
    currentDate = toDateStr(d);
    datePicker.value = currentDate;
    selectedBlocks.clear();
    renderGrid();
    updateSelectionBar();
  }

  // ===== Modes & Undo =====
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentMode = btn.dataset.mode;
      document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });
  function pushUndo() {
    undoStack.push(JSON.stringify(getDayData(currentDate)));
    if (undoStack.length > 25) undoStack.shift();
  }
  document.getElementById("btnUndo").addEventListener("click", () => {
    if (!undoStack.length) return showToast("Nothing to undo");
    days[currentDate] = JSON.parse(undoStack.pop());
    saveAll();
    renderGrid();
    showToast("Undone");
  });
  document.getElementById("btnClearSel").addEventListener("click", () => {
    selectedBlocks.clear();
    renderGrid();
    updateSelectionBar();
  });

  // ===== Tag Strip =====
  function renderTagStrip() {
    const strip = document.getElementById("tagStrip");
    strip.innerHTML = "";
    tags.forEach((tag) => {
      const el = document.createElement("button");
      el.className = "tag-chip" + (tag.id === activeTagId ? " active" : "");
      el.innerHTML = `<span class="tag-dot" style="background:${tag.color}"></span><span>${tag.icon} ${tag.name}</span>`;
      el.addEventListener("click", () => {
        activeTagId = tag.id;
        renderTagStrip();
      });
      strip.appendChild(el);
    });
  }

  // ===== Mini Hero Banner =====
  function updateMiniHero() {
    const now = new Date();
    const todayStr = toDateStr(now);
    const todayData = getDayData(todayStr);
    const nowIdx = getCurrentBlockIdx(now);
    const entry = todayData[nowIdx];
    const tag = entry ? tags.find((t) => t.id === entry.tagId) : null;

    document.getElementById("currentBlockBanner").textContent =
      `${blockTimeLabel(nowIdx)} • ${tag ? `${tag.icon} ${tag.name}` : "Unassigned"}`;

    const trackedCount = Object.keys(todayData).length;
    document.getElementById("todayProgressBadge").textContent = `${trackedCount} / 144`;
    document.getElementById("todayProgressBar").style.width = `${Math.round((trackedCount / 144) * 100)}%`;
  }

  // ===== 144-Block Grid =====
  function renderGrid() {
    const grid = document.getElementById("blocksGrid");
    grid.innerHTML = "";
    const dayData = getDayData(currentDate);
    const nowIdx = currentDate === toDateStr(new Date()) ? getCurrentBlockIdx() : -1;

    for (let h = 0; h < 24; h++) {
      const row = document.createElement("div");
      row.className = "hour-row";

      const lbl = document.createElement("div");
      lbl.className = "hour-label";
      lbl.textContent = `${String(h).padStart(2, "0")}:00`;
      lbl.addEventListener("click", () => {
        for (let m = 0; m < 6; m++) selectedBlocks.add(h * 6 + m);
        renderGrid();
        updateSelectionBar();
      });
      row.appendChild(lbl);

      for (let m = 0; m < 6; m++) {
        const idx = h * 6 + m;
        const entry = dayData[idx];
        const tag = entry ? tags.find((t) => t.id === entry.tagId) : null;

        const cell = document.createElement("div");
        cell.className = "block";
        cell.dataset.idx = idx;
        if (selectedBlocks.has(idx)) cell.classList.add("selected");
        if (idx === nowIdx) cell.classList.add("current-block");
        if (tag) {
          cell.style.background = tag.color;
          cell.style.borderColor = "transparent";
          cell.textContent = tag.icon;
        }
        if (entry && entry.note) {
          const dot = document.createElement("span");
          dot.className = "block-note-dot";
          cell.appendChild(dot);
        }

        attachBlockTouchHandlers(cell, idx);
        row.appendChild(cell);
      }
      grid.appendChild(row);
    }
    updateMiniHero();
  }

  let holdTimer = null, isDragSelecting = false, startX = 0, startY = 0;
  function attachBlockTouchHandlers(cell, idx) {
    cell.addEventListener("pointerdown", (e) => {
      startX = e.clientX;
      startY = e.clientY;
      isDragSelecting = false;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        isDragSelecting = true;
        applyBlockAction(idx, true);
      }, 220);
    });
    cell.addEventListener("pointermove", (e) => {
      if (!isDragSelecting) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) clearTimeout(holdTimer);
        return;
      }
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const blockEl = target && target.closest(".block");
      if (blockEl && blockEl.dataset.idx !== undefined) {
        applyBlockAction(Number(blockEl.dataset.idx), true);
      }
    });
    cell.addEventListener("pointerup", (e) => {
      clearTimeout(holdTimer);
      if (!isDragSelecting && Math.hypot(e.clientX - startX, e.clientY - startY) <= 8) {
        applyBlockAction(idx, false);
      }
      isDragSelecting = false;
    });
    cell.addEventListener("pointercancel", () => {
      clearTimeout(holdTimer);
      isDragSelecting = false;
    });
  }

  function applyBlockAction(idx, fromDrag) {
    const dayData = getDayData(currentDate);
    if (currentMode === "select") {
      if (fromDrag) selectedBlocks.add(idx);
      else if (selectedBlocks.has(idx)) selectedBlocks.delete(idx);
      else selectedBlocks.add(idx);
      renderGrid();
      updateSelectionBar();
    } else if (currentMode === "paint") {
      if (!fromDrag) pushUndo();
      dayData[idx] = { tagId: activeTagId, note: dayData[idx]?.note || "" };
      saveAll();
      renderGrid();
    } else if (currentMode === "erase") {
      if (!fromDrag) pushUndo();
      delete dayData[idx];
      saveAll();
      renderGrid();
    }
  }

  function updateSelectionBar() {
    const bar = document.getElementById("selectionBar");
    const count = selectedBlocks.size;
    bar.classList.toggle("show", count > 0);
    document.getElementById("selectionCount").textContent = `${count} block${count === 1 ? "" : "s"} (${count * 10}m)`;
  }

  document.getElementById("btnApplyTag").addEventListener("click", () => {
    if (!selectedBlocks.size) return;
    pushUndo();
    const dayData = getDayData(currentDate);
    selectedBlocks.forEach((idx) => {
      dayData[idx] = { tagId: activeTagId, note: dayData[idx]?.note || "" };
    });
    selectedBlocks.clear();
    saveAll();
    renderGrid();
    updateSelectionBar();
    showToast("Assigned blocks");
  });

  document.getElementById("btnEraseSel").addEventListener("click", () => {
    if (!selectedBlocks.size) return;
    pushUndo();
    const dayData = getDayData(currentDate);
    selectedBlocks.forEach((idx) => delete dayData[idx]);
    selectedBlocks.clear();
    saveAll();
    renderGrid();
    updateSelectionBar();
    showToast("Erased blocks");
  });

  document.getElementById("btnAddNote").addEventListener("click", () => {
    if (!selectedBlocks.size) return;
    openModal(`
      <h3 class="card-title">Add Note to ${selectedBlocks.size} Block(s)</h3>
      <textarea id="noteInput" rows="3" placeholder="What did you work on?"></textarea>
      <div class="row-flex mt-8">
        <button class="btn btn-primary" id="saveNoteBtn">Save Note</button>
        <button class="btn" onclick="closeModal()">Cancel</button>
      </div>
    `);
    document.getElementById("saveNoteBtn").addEventListener("click", () => {
      const note = document.getElementById("noteInput").value.trim();
      const dayData = getDayData(currentDate);
      selectedBlocks.forEach((idx) => {
        if (!dayData[idx]) dayData[idx] = { tagId: activeTagId, note };
        else dayData[idx].note = note;
      });
      selectedBlocks.clear();
      saveAll();
      closeModal();
      renderGrid();
      updateSelectionBar();
      showToast("Note saved");
    });
  });

  // Range Quick Fill Modal
  document.getElementById("btnRangeModal").addEventListener("click", () => {
    const opts = tags.map((t) => `<option value="${t.id}">${t.icon} ${t.name}</option>`).join("");
    openModal(`
      <h3 class="card-title">Quick Fill Time Range</h3>
      <div class="row-flex">
        <input type="time" id="rangeStart" value="09:00">
        <span>to</span>
        <input type="time" id="rangeEnd" value="11:00">
      </div>
      <div class="mt-8">
        <select id="rangeTag">${opts}</select>
      </div>
      <div class="row-flex mt-8">
        <button class="btn btn-primary" id="applyRangeBtn">Fill Blocks</button>
        <button class="btn" onclick="closeModal()">Cancel</button>
      </div>
    `);
    document.getElementById("applyRangeBtn").addEventListener("click", () => {
      const [sh, sm] = document.getElementById("rangeStart").value.split(":").map(Number);
      const [eh, em] = document.getElementById("rangeEnd").value.split(":").map(Number);
      const tagId = document.getElementById("rangeTag").value;
      const startIdx = Math.floor((sh * 60 + sm) / 10);
      const endIdx = Math.floor((eh * 60 + em) / 10);
      if (endIdx <= startIdx) return showToast("End time must be after start");
      pushUndo();
      const dayData = getDayData(currentDate);
      for (let i = startIdx; i < Math.min(144, endIdx); i++) {
        dayData[i] = { tagId, note: dayData[i]?.note || "" };
      }
      saveAll();
      closeModal();
      renderGrid();
      showToast("Range filled");
    });
  });

  // Templates Modal
  document.getElementById("btnTemplatesModal").addEventListener("click", () => {
    openModal(`
      <h3 class="card-title">Daily Templates</h3>
      <div class="toolbar">
        <button class="btn btn-primary" id="tplStudent">Deep Study Day</button>
        <button class="btn" id="tplSleep">Add 7h Sleep (00:00–07:00)</button>
        <button class="btn" onclick="closeModal()">Close</button>
      </div>
    `);
    document.getElementById("tplSleep").addEventListener("click", () => {
      pushUndo();
      const d = getDayData(currentDate);
      for (let i = 0; i < 42; i++) d[i] = { tagId: "sleep", note: "" };
      saveAll(); closeModal(); renderGrid(); showToast("Sleep template applied");
    });
    document.getElementById("tplStudent").addEventListener("click", () => {
      pushUndo();
      const d = getDayData(currentDate);
      for (let i = 0; i < 42; i++) d[i] = { tagId: "sleep", note: "" };
      for (let i = 45; i < 51; i++) d[i] = { tagId: "workout", note: "Morning" };
      for (let i = 54; i < 72; i++) d[i] = { tagId: "study", note: "Deep Focus" };
      for (let i = 84; i < 102; i++) d[i] = { tagId: "code", note: "Build" };
      saveAll(); closeModal(); renderGrid(); showToast("Study template applied");
    });
  });

  // Modal helpers
  const modalBackdrop = document.getElementById("modalBackdrop");
  function openModal(html) {
    document.getElementById("modalSheet").innerHTML = html;
    modalBackdrop.classList.add("open");
  }
  window.closeModal = () => modalBackdrop.classList.remove("open");
  modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  // ===== Statistics =====
  function fmtHours(blocks) {
    const mins = blocks * 10;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function renderStats() {
    document.getElementById("statsDateLabel").textContent = currentDate;
    const dayData = getDayData(currentDate);
    const counts = {};
    let tracked = 0, productive = 0;

    for (let i = 0; i < 144; i++) {
      const entry = dayData[i];
      if (!entry) continue;
      const tag = tags.find((t) => t.id === entry.tagId);
      if (!tag) continue;
      tracked++;
      if (tag.productive) productive++;
      counts[tag.id] = (counts[tag.id] || 0) + 1;
    }

    document.getElementById("kpiTracked").textContent = fmtHours(tracked);
    document.getElementById("kpiProductive").textContent = fmtHours(productive);
    document.getElementById("kpiOpen").textContent = fmtHours(144 - tracked);

    const canvas = document.getElementById("statsChart");
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const cx = canvas.width / 2, cy = canvas.height / 2, r = 78;
    let startAngle = -Math.PI / 2;

    if (tracked === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--surface-2");
      ctx.lineWidth = 28;
      ctx.stroke();
    } else {
      Object.entries(counts).forEach(([tid, cnt]) => {
        const tag = tags.find((t) => t.id === tid);
        const slice = (cnt / tracked) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, startAngle, startAngle + slice);
        ctx.strokeStyle = tag.color;
        ctx.lineWidth = 28;
        ctx.stroke();
        startAngle += slice;
      });
    }
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text");
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fmtHours(tracked), cx, cy);

    const bd = document.getElementById("statsBreakdown");
    bd.innerHTML = Object.entries(counts).length
      ? Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .map(([tid, cnt]) => {
            const t = tags.find((x) => x.id === tid);
            const pct = Math.round((cnt / tracked) * 100);
            return `<div class="stat-item">
              <div class="stat-item-top">
                <span><span class="tag-dot" style="display:inline-block;background:${t.color};margin-right:6px;"></span>${t.icon} ${t.name}</span>
                <strong>${fmtHours(cnt)} (${pct}%)</strong>
              </div>
              <div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${pct}%;background:${t.color};"></div></div>
            </div>`;
          }).join("")
      : `<div class="muted">No blocks tracked for ${currentDate} yet.</div>`;

    const tl = document.getElementById("statsTimeline");
    const segments = [];
    for (let i = 0; i < 144; i++) {
      const entry = dayData[i];
      if (!entry) continue;
      const prev = segments[segments.length - 1];
      if (prev && prev.tagId === entry.tagId && prev.endIdx === i && prev.note === (entry.note || "")) {
        prev.endIdx = i + 1;
      } else {
        segments.push({ tagId: entry.tagId, startIdx: i, endIdx: i + 1, note: entry.note || "" });
      }
    }
    tl.innerHTML = segments.length
      ? segments.map((seg) => {
          const t = tags.find((x) => x.id === seg.tagId);
          return `<div class="timeline-row">
            <div class="timeline-time">${blockTimeLabel(seg.startIdx)}–${blockTimeLabel(seg.endIdx)}</div>
            <div>
              <div style="font-weight:700;">${t ? `${t.icon} ${t.name}` : seg.tagId}</div>
              ${seg.note ? `<div class="muted">${seg.note}</div>` : ""}
            </div>
          </div>`;
        }).join("")
      : `<div class="muted">Timeline will appear as you assign blocks.</div>`;
  }

  // ===== LifeOS =====
  document.getElementById("dobInput").value = settings.dob || "2000-01-01";
  document.getElementById("lifespanInput").value = settings.lifespan || 80;
  document.getElementById("btnSaveDob").addEventListener("click", () => {
    settings.dob = document.getElementById("dobInput").value;
    settings.lifespan = Math.max(40, Math.min(120, Number(document.getElementById("lifespanInput").value) || 80));
    saveAll();
    renderLifeOS();
    showToast("LifeOS profile saved");
  });

  function renderLifeOS() {
    const now = new Date();
    const dob = new Date((settings.dob || "2000-01-01") + "T00:00:00");
    const targetYears = Number(settings.lifespan) || 80;

    let y = now.getFullYear() - dob.getFullYear();
    let m = now.getMonth() - dob.getMonth();
    let d = now.getDate() - dob.getDate();
    if (d < 0) { m--; d += new Date(now.getFullYear(), now.getMonth(), 0).getDate(); }
    if (m < 0) { y--; m += 12; }

    const totalDays = Math.max(0, Math.floor((now - dob) / 86400000));
    const pct = Math.min(100, (totalDays / (targetYears * 365.25)) * 100);
    document.getElementById("lifeAgeBig").textContent = `${Math.max(0, y)}y ${Math.max(0, m)}m ${Math.max(0, d)}d`;
    document.getElementById("lifeTotalsSub").textContent = `${totalDays.toLocaleString()} days lived • ${(totalDays * 24).toLocaleString()} hours`;
    document.getElementById("lifeProgressBar").style.width = `${pct.toFixed(1)}%`;
    document.getElementById("lifePctLabel").textContent = `${pct.toFixed(2)}% of ${targetYears}-year target lifespan`;

    const endOfYear = new Date(now.getFullYear(), 11, 31);
    const daysLeftYear = Math.max(0, Math.ceil((endOfYear - now) / 86400000));
    const lastDayMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysLeftMonth = lastDayMonth - now.getDate();
    const minsLeftToday = 1440 - (now.getHours() * 60 + now.getMinutes());
    const hrsLeft = Math.floor(minsLeftToday / 60);
    const minsLeft = minsLeftToday % 60;

    document.getElementById("cdYearDays").textContent = `${daysLeftYear} d`;
    document.getElementById("cdMonthDays").textContent = `${daysLeftMonth} d`;
    document.getElementById("cdTodayTime").textContent = `${hrsLeft}h ${minsLeft}m`;
    document.getElementById("cdBlocksLeft").textContent = Math.ceil(minsLeftToday / 10);

    document.getElementById("yearsMatrixSub").textContent = `${targetYears} Years`;
    const yg = document.getElementById("yearsGrid");
    yg.innerHTML = "";
    for (let i = 0; i < targetYears; i++) {
      const dot = document.createElement("div");
      dot.className = "yr-dot" + (i < y ? " lived" : i === y ? " now" : "");
      yg.appendChild(dot);
    }
  }

  // ===== Alerts, Chime & Settings =====
  function playChime() {
    if (!settings.soundChime) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch (_) {}
  }

  function fireAlert(title, body) {
    playChime();
    showToast(`${title}: ${body}`);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, { body, tag: "blocos-alert" }))
        .catch(() => {});
    } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(title, { body });
    }
  }

  async function syncWakeLock() {
    try {
      if (settings.wakeLock && "wakeLock" in navigator) {
        wakeLockSentinel = await navigator.wakeLock.request("screen");
      } else if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
      }
    } catch (_) {}
  }

  function renderSettings() {
    document.getElementById("togNotifEnabled").classList.toggle("on", !!settings.notifEnabled);
    document.getElementById("togNotifAssignedOnly").classList.toggle("on", !!settings.notifAssignedOnly);
    document.getElementById("togSoundChime").classList.toggle("on", !!settings.soundChime);
    document.getElementById("togWakeLock").classList.toggle("on", !!settings.wakeLock);
    document.getElementById("notifDot").classList.toggle("on", !!settings.notifEnabled);
    applyTheme(currentTheme);

    document.getElementById("tagsManagerList").innerHTML = tags
      .map((t, i) => `<div class="setting-row">
        <span><span class="tag-dot" style="display:inline-block;background:${t.color};margin-right:6px;"></span>${t.icon} ${t.name}</span>
        <button class="btn btn-danger btn-sm" onclick="removeTag(${i})">Delete</button>
      </div>`).join("");

    document.getElementById("customNotifList").innerHTML = (settings.customNotifs || [])
      .map((n, i) => `<div class="setting-row">
        <span><strong>${n.time}</strong> — ${n.title}</span>
        <button class="btn btn-danger btn-sm" onclick="removeCustomNotif(${i})">Delete</button>
      </div>`).join("");
  }

  document.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyTheme(btn.dataset.setTheme);
      showToast(`Theme switched to ${btn.dataset.setTheme}`);
    });
  });

  window.removeTag = (i) => {
    if (tags.length <= 1) return showToast("Keep at least 1 tag");
    tags.splice(i, 1);
    activeTagId = tags[0].id;
    saveAll(); renderTagStrip(); renderSettings();
  };
  window.removeCustomNotif = (i) => {
    settings.customNotifs.splice(i, 1);
    saveAll(); renderSettings();
  };

  document.getElementById("btnAddTag").addEventListener("click", () => {
    const icon = document.getElementById("newTagIcon").value.trim() || "🏷️";
    const name = document.getElementById("newTagName").value.trim();
    const color = document.getElementById("newTagColor").value;
    if (!name) return showToast("Enter tag name");
    tags.push({ id: "t_" + Date.now(), name, icon, color, productive: true });
    document.getElementById("newTagName").value = "";
    saveAll(); renderTagStrip(); renderSettings();
  });

  document.getElementById("togNotifEnabled").addEventListener("click", async () => {
    if (!settings.notifEnabled && typeof Notification !== "undefined" && Notification.permission === "default") {
      await Notification.requestPermission().catch(() => {});
    }
    settings.notifEnabled = !settings.notifEnabled;
    saveAll(); renderSettings();
    showToast(settings.notifEnabled ? "Offline & Block Alerts ON" : "Alerts OFF");
  });
  document.getElementById("togNotifAssignedOnly").addEventListener("click", () => {
    settings.notifAssignedOnly = !settings.notifAssignedOnly;
    saveAll(); renderSettings();
  });
  document.getElementById("togSoundChime").addEventListener("click", () => {
    settings.soundChime = !settings.soundChime;
    saveAll(); renderSettings();
  });
  document.getElementById("togWakeLock").addEventListener("click", () => {
    settings.wakeLock = !settings.wakeLock;
    saveAll(); syncWakeLock(); renderSettings();
  });

  document.getElementById("btnTestNotif").addEventListener("click", async () => {
    fireAlert("BlocOS 144", "In-app alert & chime working!");
    const LN = getNativeLocalNotif();
    if (LN) {
      try {
        await LN.requestPermissions();
        await LN.schedule({
          notifications: [{
            id: 9999,
            title: "BlocOS 144 (Offline Alarm)",
            body: "Background native notification is working!",
            schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true },
            smallIcon: "ic_stat_icon_config_sample",
            iconColor: "#10b981"
          }]
        });
        showToast("Native alarm scheduled (2s) — minimize app to test");
      } catch (_) {}
    }
  });

  document.getElementById("btnAddCustomNotif").addEventListener("click", () => {
    const time = document.getElementById("customNotifTime").value;
    const title = document.getElementById("customNotifTitle").value.trim();
    if (!time || !title) return showToast("Enter time & title");
    if (!settings.customNotifs) settings.customNotifs = [];
    settings.customNotifs.push({ time, title });
    document.getElementById("customNotifTitle").value = "";
    saveAll(); renderSettings();
    showToast("Custom alarm scheduled");
  });

  // Backup & Restore
  document.getElementById("btnExportJson").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ tags, days, settings }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `blocos144-backup-${toDateStr(new Date())}.json`;
    a.click();
  });
  document.getElementById("btnImportJson").addEventListener("click", () => {
    document.getElementById("importFileInput").click();
  });
  document.getElementById("importFileInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed.tags) tags = parsed.tags;
        if (parsed.days) days = parsed.days;
        if (parsed.settings) settings = Object.assign({}, DEFAULT_SETTINGS, parsed.settings);
        saveAll(); renderTagStrip(); renderGrid(); renderSettings();
        showToast("Backup imported");
      } catch (_) {
        showToast("Invalid JSON file");
      }
    };
    reader.readAsText(file);
  });
  document.getElementById("btnResetDay").addEventListener("click", () => {
    pushUndo();
    days[currentDate] = {};
    saveAll(); renderGrid();
    showToast("Day cleared");
  });

  // Live Clock & Foreground Alert Loop
  setInterval(() => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    document.getElementById("liveClockSub").textContent = `${hh}:${mm}:${ss}`;

    if (document.getElementById("page-lifeos").classList.contains("active")) renderLifeOS();
    if (now.getSeconds() === 0) updateMiniHero();

    if (settings.notifEnabled && now.getSeconds() === 0) {
      const hm = `${hh}:${mm}`;
      const key = `${toDateStr(now)}_${hm}`;
      if (key !== lastNotifiedKey) {
        lastNotifiedKey = key;
        (settings.customNotifs || []).forEach((n) => {
          if (n.time === hm) fireAlert("Custom Reminder", n.title);
        });
        if (now.getMinutes() % 10 === 0) {
          const entry = getDayData(toDateStr(now))[getCurrentBlockIdx(now)];
          if (!settings.notifAssignedOnly || entry) {
            const tag = entry ? tags.find((t) => t.id === entry.tagId) : null;
            fireAlert(`Block ${hm}`, tag ? `Starting: ${tag.icon} ${tag.name}` : "New 10-minute block started");
          }
        }
      }
    }
  }, 1000);

  // Sync hook for Firebase remote updates
  window.addEventListener("blocos:remote-synced", () => {
    tags = JSON.parse(localStorage.getItem(STORAGE_TAGS) || "null") || DEFAULT_TAGS;
    days = JSON.parse(localStorage.getItem(STORAGE_DAYS) || "{}");
    settings = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || "{}"));
    renderTagStrip(); renderGrid(); renderSettings();
  });

  // Init
  applyTheme(currentTheme);
  renderTagStrip();
  renderGrid();
  document.getElementById("notifDot").classList.toggle("on", !!settings.notifEnabled);
  syncWakeLock();
  setTimeout(scheduleNativeNotifications, 1500);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
})();
