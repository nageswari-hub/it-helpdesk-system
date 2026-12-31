(function (global) {
  const THEME_KEY = "helpdesk_theme_v1";
  const SEEN_AUDIT_KEY = "helpdesk_seen_audit_ts_v1";
  const MODES = ["light", "dark", "system"];
  function getStoredTheme() {
    try {
      const val = localStorage.getItem(THEME_KEY);
      return MODES.includes(val) ? val : "light";
    } catch {
      return "light";
    }
  }
  function resolveTheme(mode) {
    if (mode === "system") {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return mode === "dark" ? "dark" : "light";
  }
  function applyTheme(mode) {
    const valid = MODES.includes(mode) ? mode : "light";
    const resolved = resolveTheme(valid);
    document.documentElement.setAttribute("data-theme", resolved);
    document.documentElement.setAttribute("data-theme-mode", valid);
    try {
      localStorage.setItem(THEME_KEY, valid);
    } catch {
      return resolved;
    }
    const btn = document.getElementById("portalThemeToggleBtn");
    if (btn) {
      const icon = valid === "dark" ? "🌙" : valid === "system" ? "💻" : "☀️";
      const label = valid === "dark" ? "Dark" : valid === "system" ? "Auto" : "Light";
      btn.textContent = `${icon} ${label}`;
      btn.setAttribute("aria-label", `Theme: ${label}. Click to cycle theme.`);
    }
    return resolved;
  }
  function cycleTheme() {
    const cur = getStoredTheme();
    const next = MODES[(MODES.indexOf(cur) + 1) % MODES.length];
    return applyTheme(next);
  }
  function getSeenAuditTs() {
    try {
      return Number(localStorage.getItem(SEEN_AUDIT_KEY)) || 0;
    } catch {
      return 0;
    }
  }
  function markAuditSeen(logs) {
    const newest = (logs || []).reduce((max, item) => {
      const ts = Date.parse(item && item.timestamp);
      return Number.isFinite(ts) && ts > max ? ts : max;
    }, Date.now());
    try {
      localStorage.setItem(SEEN_AUDIT_KEY, String(newest));
    } catch {
      return newest;
    }
    return newest;
  }
  function countUnreadLogs() {
    if (!global.HelpdeskStore) return 0;
    const data = global.HelpdeskStore.load();
    const seenTs = getSeenAuditTs();
    return (data.auditLogs || []).filter(entry => Date.parse(entry.timestamp) > seenTs).length;
  }
  function updateUnreadBadge() {
    const dot = document.getElementById("activityUnreadDot");
    if (!dot) return;
    const count = countUnreadLogs();
    dot.textContent = count > 99 ? "99+" : String(count);
    dot.style.display = count > 0 ? "inline-block" : "none";
  }
  function renderActivityDrawer(filterActor, query) {
    const body = document.getElementById("activityDrawerBody");
    const actorSelect = document.getElementById("activityActorFilter");
    if (!body || !global.HelpdeskStore) return;
    const store = global.HelpdeskStore;
    const logs = store.load().auditLogs || [];
    if (actorSelect && actorSelect.options.length <= 1) {
      const actors = Array.from(new Set(logs.map(l => l.actor).filter(Boolean))).sort();
      actorSelect.innerHTML = `<option value="ALL">All Actors</option>` +
        actors.map(a => `<option value="${store.escapeHtml(a)}">${store.escapeHtml(a)}</option>`).join("");
    }
    const q = String(query || "").trim().toLowerCase();
    const filtered = logs.filter(entry => {
      if (filterActor && filterActor !== "ALL" && entry.actor !== filterActor) return false;
      if (q && !`${entry.actor} ${entry.action}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!filtered.length) {
      body.innerHTML = `<p class="muted" style="font-size:0.84rem;">No activity events match this filter.</p>`;
      return;
    }
    body.innerHTML = filtered.slice(0, 60).map(entry => {
      const timeLabel = store.formatTimeAgo ? store.formatTimeAgo(entry.timestamp) : entry.timestamp;
      return `
        <div class="activity-entry">
          <strong>${store.escapeHtml(entry.actor || "System")}</strong>
          <div>${store.escapeHtml(entry.action || "")}</div>
          <div class="activity-entry-time">${store.escapeHtml(timeLabel)}</div>
        </div>
      `;
    }).join("");
  }
  function buildUtilityUi() {
    if (document.getElementById("portalUtilityDock")) return;
    const dock = document.createElement("div");
    dock.id = "portalUtilityDock";
    dock.className = "portal-utility-dock";
    dock.innerHTML = `
      <button type="button" class="utility-dock-btn" id="openCmdPaletteBtn" title="Open Command Palette (Ctrl+K)">⌘K Search</button>
      <button type="button" class="utility-dock-btn" id="openActivityDrawerBtn" aria-label="Open activity feed">🕒 Activity <span id="activityUnreadDot" class="utility-unread-dot" style="display:none;">0</span></button>
      <button type="button" class="utility-dock-btn" id="openExecReportBtn" title="Generate Executive Summary Report">📄 Report</button>
      <button type="button" class="utility-dock-btn" id="portalThemeToggleBtn">☀️ Light</button>
    `;
    const backdrop = document.createElement("div");
    backdrop.id = "activityDrawerBackdrop";
    backdrop.className = "activity-drawer-backdrop";
    const drawer = document.createElement("aside");
    drawer.id = "activityDrawer";
    drawer.className = "activity-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-label", "Live System Activity Feed");
    drawer.innerHTML = `
      <div class="activity-drawer-header">
        <strong>Live System Activity</strong>
        <button type="button" class="btn btn-secondary btn-sm" id="closeActivityDrawerBtn">Close</button>
      </div>
      <div class="activity-drawer-filters">
        <select id="activityActorFilter" aria-label="Filter by actor" style="flex:1;"><option value="ALL">All Actors</option></select>
        <input type="text" id="activitySearchInput" placeholder="Filter events..." aria-label="Filter events" style="flex:1;" />
      </div>
      <div class="activity-drawer-body" id="activityDrawerBody"></div>
    `;
    document.body.appendChild(dock);
    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);
    const closeDrawer = () => {
      drawer.classList.remove("open");
      backdrop.classList.remove("open");
    };
    const openDrawer = () => {
      renderActivityDrawer(
        document.getElementById("activityActorFilter").value,
        document.getElementById("activitySearchInput").value
      );
      if (global.HelpdeskStore) markAuditSeen(global.HelpdeskStore.load().auditLogs || []);
      updateUnreadBadge();
      drawer.classList.add("open");
      backdrop.classList.add("open");
    };
    document.getElementById("portalThemeToggleBtn").addEventListener("click", cycleTheme);
    document.getElementById("openActivityDrawerBtn").addEventListener("click", openDrawer);
    document.getElementById("closeActivityDrawerBtn").addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", closeDrawer);
    document.getElementById("activityActorFilter").addEventListener("change", e => {
      renderActivityDrawer(e.target.value, document.getElementById("activitySearchInput").value);
    });
    document.getElementById("activitySearchInput").addEventListener("input", e => {
      renderActivityDrawer(document.getElementById("activityActorFilter").value, e.target.value);
    });
    document.getElementById("openCmdPaletteBtn").addEventListener("click", () => {
      if (global.HelpdeskCommandPalette) global.HelpdeskCommandPalette.open();
    });
    document.getElementById("openExecReportBtn").addEventListener("click", () => {
      if (global.HelpdeskReports) global.HelpdeskReports.openExecutiveSummary();
    });
    applyTheme(getStoredTheme());
    updateUnreadBadge();
    window.addEventListener("storage", updateUnreadBadge);
    if (window.matchMedia) {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        if (getStoredTheme() === "system") applyTheme("system");
      });
    }
  }
  applyTheme(getStoredTheme());
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildUtilityUi);
  else buildUtilityUi();
  global.HelpdeskTheme = { applyTheme, cycleTheme, getStoredTheme, updateUnreadBadge };
})(window);
