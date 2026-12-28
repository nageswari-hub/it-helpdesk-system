(function () {
  const {
    load,
    patch,
    addAudit,
    statusBadgeClass,
    priorityBadgeClass,
    escapeHtml
  } = window.HelpdeskStore;

  const svc = window.ManagerService;

  const categoryFilter = document.getElementById("categoryFilter");
  const timeWindowFilter = document.getElementById("timeWindowFilter");
  const autoRefreshSelect = document.getElementById("autoRefreshSelect");
  const highLoadThresholdSelect = document.getElementById("highLoadThresholdSelect");
  const lastUpdatedLabel = document.getElementById("lastUpdatedLabel");

  let refreshTimer = null;

  // --- Pure Analytics Helpers (exposed on window.ManagerHelpers for unit tests) ---
  function sanitizeCsvCell(value) {
    let s = String(value ?? "");
    // PR #20: Neutralize spreadsheet formula-injection prefixes
    if (/^[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    return `"${s.replace(/"/g, '""')}"`;
  }

  function isBreachedAt(ticket, policies, nowMs) {
    if (!ticket || ticket.status === "Resolved" || ticket.status === "Closed") return false;
    const rule = policies && policies[ticket.priority];
    if (!rule || typeof rule.resolutionHours !== "number") return false;
    const createdMs = Date.parse(ticket.createdAt);
    if (Number.isNaN(createdMs)) return false;
    return (nowMs - createdMs) / 3600000 > rule.resolutionHours;
  }

  function getFirstPublicReplyMs(ticket) {
    const comments = Array.isArray(ticket && ticket.comments) ? ticket.comments : [];
    const reply = comments.find(c => !c.internal && c.role && c.role !== "Employee");
    if (!reply || !reply.createdAt) return null;
    const createdMs = Date.parse(ticket.createdAt);
    const replyMs = Date.parse(reply.createdAt);
    if (Number.isNaN(createdMs) || Number.isNaN(replyMs)) return null;
    return Math.max(0, replyMs - createdMs);
  }

  function getWindowBounds(windowValue, now) {
    const nowMs = now.getTime();
    if (windowValue === "TODAY") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      return { start, end: nowMs, prevStart: start - 86400000, prevEnd: start };
    }
    if (windowValue === "7D") {
      const span = 7 * 86400000;
      return { start: nowMs - span, end: nowMs, prevStart: nowMs - span * 2, prevEnd: nowMs - span };
    }
    if (windowValue === "30D") {
      const span = 30 * 86400000;
      return { start: nowMs - span, end: nowMs, prevStart: nowMs - span * 2, prevEnd: nowMs - span };
    }
    return null;
  }

  // PR #27: Single-pass O(N) aggregation across filtered tickets
  function aggregateTickets(tickets, data, nowMs) {
    const policies = (data && data.slaPolicies) || {};
    const users = Array.isArray(data && data.users) ? data.users : [];
    const userDeptMap = new Map(users.map(u => [u.id, u.department]));

    const statusCounts = { Open: 0, "In Progress": 0, "Waiting on User": 0, Resolved: 0, Closed: 0 };
    const categoryCounts = new Map();
    const priorityCounts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    const deptCounts = new Map();
    const agentStats = new Map(); // Supports disabled/reassigned agents (PR #23)

    const breached = [];
    const atRisk = [];
    const agingUnassigned = [];
    const twoHoursMs = 2 * 3600000;

    let resolvedCount = 0;
    let resolutionSumHrs = 0;
    let ratedCount = 0;
    let ratingSum = 0;
    let frtCount = 0;
    let frtSumHrs = 0;

    const getAgentBucket = (id, fallbackName) => {
      if (!agentStats.has(id)) {
        agentStats.set(id, {
          id,
          name: fallbackName || id,
          active: 0,
          resolved: 0,
          resolutionSumHrs: 0,
          resolvedWithTime: 0,
          ratingSum: 0,
          ratedCount: 0,
          slaBreaches: 0
        });
      }
      return agentStats.get(id);
    };

    for (let i = 0; i < tickets.length; i += 1) {
      const t = tickets[i];
      if (Object.prototype.hasOwnProperty.call(statusCounts, t.status)) {
        statusCounts[t.status] += 1;
      }
      categoryCounts.set(t.category, (categoryCounts.get(t.category) || 0) + 1);
      if (Object.prototype.hasOwnProperty.call(priorityCounts, t.priority)) {
        priorityCounts[t.priority] += 1;
      }
      const dept = (t.createdById && userDeptMap.get(t.createdById)) || "Unknown Department";
      deptCounts.set(dept, (deptCounts.get(dept) || 0) + 1);

      const createdMs = t.createdAt ? Date.parse(t.createdAt) : NaN;
      const isClosed = t.status === "Resolved" || t.status === "Closed";
      const policy = policies[t.priority];

      let ticketBreached = false;
      if (!isClosed && policy && typeof policy.resolutionHours === "number" && !Number.isNaN(createdMs)) {
        const remainingMs = createdMs + policy.resolutionHours * 3600000 - nowMs;
        if (remainingMs < 0) {
          ticketBreached = true;
          breached.push({ ticket: t, remainingMs });
        } else if (remainingMs <= twoHoursMs) {
          atRisk.push({ ticket: t, remainingMs });
        }

        // PR #12: Aging unassigned spotlight (exceeds policy responseHours)
        if (!t.assignedToId && typeof policy.responseHours === "number") {
          const ageHrs = (nowMs - createdMs) / 3600000;
          if (ageHrs > policy.responseHours) {
            agingUnassigned.push({ ticket: t, ageHrs, targetHrs: policy.responseHours });
          }
        }
      }

      // PR #04: FRT calculation
      const frtMs = getFirstPublicReplyMs(t);
      if (frtMs !== null) {
        frtCount += 1;
        frtSumHrs += frtMs / 3600000;
      }

      let resHrs = null;
      if (t.resolvedAt && !Number.isNaN(createdMs)) {
        const resMs = Date.parse(t.resolvedAt);
        if (!Number.isNaN(resMs)) {
          resHrs = Math.max(0, (resMs - createdMs) / 3600000);
          resolvedCount += 1;
          resolutionSumHrs += resHrs;
        }
      }

      if (typeof t.rating === "number") {
        ratedCount += 1;
        ratingSum += t.rating;
      }

      if (t.assignedToId) {
        const bucket = getAgentBucket(t.assignedToId, t.assignedToName);
        if (isClosed) bucket.resolved += 1;
        else bucket.active += 1;
        if (resHrs !== null) {
          bucket.resolvedWithTime += 1;
          bucket.resolutionSumHrs += resHrs;
        }
        if (typeof t.rating === "number") {
          bucket.ratedCount += 1;
          bucket.ratingSum += t.rating;
        }
        if (ticketBreached) bucket.slaBreaches += 1;
      }
    }

    // PR #19: Safe division-by-zero guards
    const total = tickets.length;
    const slaCompliance = total ? Math.round(((total - breached.length) / total) * 100) : 0;
    const avgResolutionHrs = resolvedCount ? resolutionSumHrs / resolvedCount : null;
    const avgFrtHrs = frtCount ? frtSumHrs / frtCount : null;
    const avgCsat = ratedCount ? ratingSum / ratedCount : null;

    return {
      total,
      statusCounts,
      categoryCounts,
      priorityCounts,
      deptCounts,
      agentStats,
      breached,
      atRisk,
      agingUnassigned,
      resolvedCount,
      ratedCount,
      frtCount,
      slaCompliance,
      avgResolutionHrs,
      avgFrtHrs,
      avgCsat
    };
  }

  function buildCsvString(tickets, policies, nowMs = Date.now()) {
    const headers = [
      "ID", "Title", "Category", "Priority", "Status",
      "SLA Status", "Resolution Hours", "CSAT Rating",
      "Requester", "Assignee", "CreatedAt", "Escalation Reason"
    ];
    const rows = tickets.map(t => {
      const breached = isBreachedAt(t, policies, nowMs);
      const slaStatus = t.status === "Resolved" || t.status === "Closed"
        ? "Completed"
        : breached ? "Breached" : "On Track";
      const resHrs = t.resolvedAt
        ? ((Date.parse(t.resolvedAt) - Date.parse(t.createdAt)) / 3600000).toFixed(1)
        : "";
      const rating = typeof t.rating === "number" ? String(t.rating) : "";
      return [
        sanitizeCsvCell(t.id),
        sanitizeCsvCell(t.title),
        sanitizeCsvCell(t.category),
        sanitizeCsvCell(t.priority),
        sanitizeCsvCell(t.status),
        sanitizeCsvCell(slaStatus),
        sanitizeCsvCell(resHrs),
        sanitizeCsvCell(rating),
        sanitizeCsvCell(t.createdByName),
        sanitizeCsvCell(t.assignedToName),
        sanitizeCsvCell(t.createdAt),
        sanitizeCsvCell(t.escalationReason || "")
      ].join(",");
    });
    return [headers.join(","), ...rows].join("\n");
  }

  // --- PR #22: URL query persistence ---
  function loadFiltersFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const w = params.get("window");
    if (w && ["ALL", "TODAY", "7D", "30D"].includes(w)) {
      timeWindowFilter.value = w;
    }
    const c = params.get("category");
    if (c) categoryFilter.dataset.pendingCategory = c;
  }

  function syncFiltersToUrl() {
    const params = new URLSearchParams(window.location.search);
    if (timeWindowFilter.value && timeWindowFilter.value !== "ALL") params.set("window", timeWindowFilter.value);
    else params.delete("window");
    if (categoryFilter.value && categoryFilter.value !== "ALL") params.set("category", categoryFilter.value);
    else params.delete("category");
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    window.history.replaceState(null, "", nextUrl);
  }

  function renderCategoryDropdown(data) {
    const prev = categoryFilter.dataset.pendingCategory || categoryFilter.value || "ALL";
    delete categoryFilter.dataset.pendingCategory;
    categoryFilter.innerHTML = `<option value="ALL">All Categories</option>` +
      (data.categories || []).map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    categoryFilter.value = (data.categories || []).includes(prev) ? prev : "ALL";
  }

  function filterTickets(data, bounds) {
    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    const cat = categoryFilter.value;
    const current = [];
    const previous = [];

    tickets.forEach(t => {
      if (cat !== "ALL" && t.category !== cat) return;
      if (!bounds) {
        current.push(t);
        return;
      }
      const createdMs = t.createdAt ? Date.parse(t.createdAt) : NaN;
      if (Number.isNaN(createdMs)) return;
      if (createdMs >= bounds.start && createdMs <= bounds.end) current.push(t);
      else if (createdMs >= bounds.prevStart && createdMs < bounds.prevEnd) previous.push(t);
    });
    return { current, previous };
  }

  function formatDuration(ms) {
    const absMins = Math.max(1, Math.round(Math.abs(ms) / 60000));
    const hrs = Math.floor(absMins / 60);
    const mins = absMins % 60;
    if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
    if (hrs > 0) return `${hrs}h`;
    return `${mins}m`;
  }

  function renderDeltaBadge(curr, prev, higherIsBetter, suffix = "%") {
    if (prev === null || prev === undefined || curr === null || curr === undefined) return "";
    if (prev === 0 && curr === 0) return `<span class="kpi-delta flat">→ 0${suffix} vs prior</span>`;
    const diff = prev === 0 ? curr : Math.round(((curr - prev) / Math.abs(prev)) * 100);
    if (diff === 0) return `<span class="kpi-delta flat">→ 0% vs prior</span>`;
    const arrow = diff > 0 ? "↑ +" : "↓ ";
    const isGood = higherIsBetter ? diff > 0 : diff < 0;
    return `<span class="kpi-delta ${isGood ? "good" : "bad"}">${arrow}${diff}% vs prior</span>`;
  }

  function renderKpis(agg, prevAgg, hasWindow) {
    const slaText = agg.total ? `${agg.slaCompliance}%` : "0%";
    const mttrText = agg.avgResolutionHrs !== null ? `${agg.avgResolutionHrs.toFixed(1)}h` : "N/A";
    const frtText = agg.avgFrtHrs !== null ? `${agg.avgFrtHrs.toFixed(1)}h` : "N/A";
    const csatText = agg.avgCsat !== null ? `${agg.avgCsat.toFixed(1)} ★` : "N/A";

    const totalDelta = hasWindow && prevAgg ? renderDeltaBadge(agg.total, prevAgg.total, true, "") : "";
    const slaDelta = hasWindow && prevAgg && prevAgg.total ? renderDeltaBadge(agg.slaCompliance, prevAgg.slaCompliance, true) : "";
    const mttrDelta = hasWindow && prevAgg && prevAgg.avgResolutionHrs !== null ? renderDeltaBadge(agg.avgResolutionHrs, prevAgg.avgResolutionHrs, false) : "";
    const frtDelta = hasWindow && prevAgg && prevAgg.avgFrtHrs !== null ? renderDeltaBadge(agg.avgFrtHrs, prevAgg.avgFrtHrs, false) : "";

    document.getElementById("managerKpis").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Filtered Tickets</div>
        <div class="kpi-value">${agg.total}</div>
        <div class="kpi-sub">Total tracked requests</div>
        ${totalDelta}
      </div>
      <div class="kpi-card">
        <div class="kpi-label">SLA Compliance</div>
        <div class="kpi-value">${slaText}</div>
        <div class="kpi-sub">${agg.breached.length} currently breached</div>
        ${slaDelta}
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg First Response (FRT)</div>
        <div class="kpi-value">${frtText}</div>
        <div class="kpi-sub">${agg.frtCount} replied tickets</div>
        ${frtDelta}
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg Resolution (MTTR)</div>
        <div class="kpi-value">${mttrText}</div>
        <div class="kpi-sub">${agg.resolvedCount} resolved</div>
        ${mttrDelta}
      </div>
      <div class="kpi-card">
        <div class="kpi-label">CSAT Rating</div>
        <div class="kpi-value">${csatText}</div>
        <div class="kpi-sub">${agg.ratedCount} rated responses</div>
      </div>
    `;
  }

  function renderAgingSpotlight(items) {
    const el = document.getElementById("agingSpotlightBody");
    if (!el) return;
    if (!items.length) {
      el.innerHTML = `<div class="aging-empty">No aging unassigned tickets: every unassigned request is within first-response policy.</div>`;
      return;
    }
    el.innerHTML = `<div class="aging-list">${items.map(({ ticket, ageHrs, targetHrs }) => `
      <div class="aging-item">
        <div>
          <div class="aging-title">${escapeHtml(ticket.id)} — ${escapeHtml(ticket.title)}</div>
          <div class="aging-meta">${escapeHtml(ticket.priority)} • Waiting ${ageHrs.toFixed(1)}h (policy ${targetHrs}h)</div>
        </div>
        <button type="button" class="sla-locate-btn" data-locate-ticket="${escapeHtml(ticket.id)}">Locate</button>
      </div>
    `).join("")}</div>`;

    el.querySelectorAll("[data-locate-ticket]").forEach(btn => {
      btn.addEventListener("click", () => locateTicketRow(btn.dataset.locateTicket));
    });
  }

  function locateTicketRow(id) {
    const row = document.querySelector(`#managerTicketsBody tr[data-ticket-id="${id}"]`);
    if (row) {
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.classList.add("ticket-row-highlight");
      setTimeout(() => row.classList.remove("ticket-row-highlight"), 2000);
    }
  }

  function renderSlaAlerts(agg) {
    const el = document.getElementById("slaAlertBanner");
    if (!el) return;
    if (!agg.breached.length && !agg.atRisk.length) {
      el.innerHTML = `<div class="sla-alert-empty">No SLA alerts: all filtered active tickets are within SLA targets.</div>`;
      return;
    }
    const renderGroup = (title, items, cls, isBreached) => {
      if (!items.length) return "";
      const rows = items.map(({ ticket, remainingMs }) => {
        const timeText = isBreached ? `${formatDuration(remainingMs)} overdue` : `${formatDuration(remainingMs)} remaining`;
        return `
          <div class="sla-alert-item">
            <div class="sla-alert-meta">
              <span class="sla-alert-title">${escapeHtml(ticket.id)} — ${escapeHtml(ticket.title)}</span>
              <span class="sla-alert-sub">Priority: ${escapeHtml(ticket.priority)} • ${escapeHtml(timeText)}</span>
            </div>
            <button type="button" class="sla-locate-btn" data-locate-ticket="${escapeHtml(ticket.id)}">Locate</button>
          </div>
        `;
      }).join("");
      return `
        <div class="sla-alert-group ${cls}" role="region" aria-label="${escapeHtml(title)}">
          <div class="sla-alert-header"><span>${escapeHtml(title)}</span><span>${items.length}</span></div>
          <div class="sla-alert-list">${rows}</div>
        </div>
      `;
    };
    el.innerHTML = `<div class="sla-alert-grid">${renderGroup("SLA Breached", agg.breached, "breached", true)}${renderGroup("SLA At Risk (≤ 2h)", agg.atRisk, "at-risk", false)}</div>`;
    el.querySelectorAll("[data-locate-ticket]").forEach(btn => {
      btn.addEventListener("click", () => locateTicketRow(btn.dataset.locateTicket));
    });
  }

  function renderStatusDistribution(agg) {
    const el = document.getElementById("statusDistribution");
    if (!el) return;
    const total = agg.total;
    if (!total) {
      el.innerHTML = `<div class="empty-state">No tickets available for the selected filters.</div>`;
      return;
    }
    const statuses = [
      { label: "Open", icon: "●", color: "#2563eb", cls: "pattern-open" },
      { label: "In Progress", icon: "◐", color: "#d97706", cls: "pattern-progress" },
      { label: "Waiting on User", icon: "◷", color: "#7c3aed", cls: "pattern-waiting" },
      { label: "Resolved", icon: "✓", color: "#16a34a", cls: "" }
    ];
    const counts = statuses.map(s => agg.statusCounts[s.label] || 0);
    const rawPcts = counts.map(c => (c / total) * 100);
    const floorPcts = rawPcts.map(p => Math.floor(p));
    const rem = 100 - floorPcts.reduce((a, b) => a + b, 0);
    const order = rawPcts.map((p, idx) => ({ idx, frac: p - floorPcts[idx] })).sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < rem; i += 1) floorPcts[order[i % order.length].idx] += 1;

    el.innerHTML = `
      <div class="status-dist-summary"><span>Distribution across ${total} ${total === 1 ? "ticket" : "tickets"}</span></div>
      <div class="status-stacked-bar" role="group" aria-label="Ticket status distribution across ${total} tickets">
        ${statuses.map((s, idx) => counts[idx]
          ? `<div class="status-segment ${s.cls}" style="width:${floorPcts[idx]}%; background-color:${s.color};" title="${escapeHtml(s.label)}: ${counts[idx]} (${floorPcts[idx]}%)" aria-label="${escapeHtml(s.label)}: ${counts[idx]} tickets, ${floorPcts[idx]}%"></div>`
          : "").join("")}
      </div>
      <div class="status-legend">
        ${statuses.map((s, idx) => `
          <div class="status-legend-item">
            <span class="status-legend-label">
              <span class="status-swatch ${s.cls}" style="background-color:${s.color};" aria-hidden="true"></span>
              <span>${s.icon} ${escapeHtml(s.label)}</span>
            </span>
            <span class="status-legend-value">${counts[idx]} (${floorPcts[idx]}%)</span>
          </div>
        `).join("")}
      </div>
    `;
  }

  function toLocalDateKey(dateInput) {
    if (!dateInput) return null;
    const ms = Date.parse(dateInput);
    if (Number.isNaN(ms)) return null;
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function formatShortDate(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function renderVolumeResolutionChart(tickets, windowValue) {
    const el = document.getElementById("volumeResolutionChart");
    if (!el) return;
    if (!tickets.length) {
      el.innerHTML = `<div class="empty-state">No ticket trend data available for the selected filters.</div>`;
      return;
    }
    const incomingMap = new Map();
    const resolvedMap = new Map();
    tickets.forEach(t => {
      const cKey = toLocalDateKey(t.createdAt);
      if (cKey) incomingMap.set(cKey, (incomingMap.get(cKey) || 0) + 1);
      if (t.resolvedAt) {
        const rKey = toLocalDateKey(t.resolvedAt);
        if (rKey) resolvedMap.set(rKey, (resolvedMap.get(rKey) || 0) + 1);
      }
    });

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let startDate;
    let endDate = todayStart;
    if (windowValue === "TODAY") startDate = todayStart;
    else if (windowValue === "7D") startDate = new Date(todayStart.getTime() - 6 * 86400000);
    else if (windowValue === "30D") startDate = new Date(todayStart.getTime() - 29 * 86400000);
    else {
      const keys = [...incomingMap.keys(), ...resolvedMap.keys()].sort();
      const [sy, sm, sd] = keys[0].split("-").map(Number);
      const [ey, em, ed] = keys[keys.length - 1].split("-").map(Number);
      startDate = new Date(sy, sm - 1, sd);
      const maxD = new Date(ey, em - 1, ed);
      endDate = maxD > todayStart ? maxD : todayStart;
    }

    const series = [];
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const k = toLocalDateKey(d);
      series.push({ date: k, incoming: incomingMap.get(k) || 0, resolved: resolvedMap.get(k) || 0 });
    }

    const maxVal = Math.max(1, ...series.map(s => Math.max(s.incoming, s.resolved)));
    const width = 720;
    const height = 250;
    const pad = { top: 20, right: 24, bottom: 36, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const xFor = i => (series.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (series.length - 1)) * plotW);
    const yFor = v => pad.top + plotH - (v / maxVal) * plotH;

    const yTicks = [0, Math.ceil(maxVal / 2), maxVal].filter((v, i, a) => a.indexOf(v) === i);
    const gridHtml = yTicks.map(v => {
      const y = yFor(v).toFixed(1);
      return `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3" /><text x="${pad.left - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#64748b">${v}</text>`;
    }).join("");

    const step = Math.max(1, Math.ceil(series.length / 7));
    const xLabels = series.map((s, i) => (i % step === 0 || i === series.length - 1)
      ? `<text x="${xFor(i).toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="11" fill="#64748b">${escapeHtml(formatShortDate(s.date))}</text>`
      : "").join("");

    const inPts = series.map((s, i) => `${xFor(i).toFixed(1)},${yFor(s.incoming).toFixed(1)}`).join(" ");
    const resPts = series.map((s, i) => `${xFor(i).toFixed(1)},${yFor(s.resolved).toFixed(1)}`).join(" ");
    const ptsHtml = series.map((s, i) => {
      const x = xFor(i).toFixed(1);
      const tip = `${s.date}: ${s.incoming} incoming, ${s.resolved} resolved`;
      return `
        <circle class="trend-point" cx="${x}" cy="${yFor(s.incoming).toFixed(1)}" r="4" fill="#2563eb"><title>${escapeHtml(tip)}</title></circle>
        <circle class="trend-point" cx="${x}" cy="${yFor(s.resolved).toFixed(1)}" r="4" fill="#16a34a"><title>${escapeHtml(tip)}</title></circle>
      `;
    }).join("");

    el.innerHTML = `
      <div class="trend-legend" aria-label="Chart legend">
        <span class="trend-legend-item"><span class="trend-swatch" style="background:#2563eb;"></span>Incoming (Solid)</span>
        <span class="trend-legend-item"><span class="trend-swatch" style="background:#16a34a; border-top:2px dashed #16a34a;"></span>Resolved (Dashed)</span>
      </div>
      <div class="trend-chart-wrap">
        <svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily ticket volume versus resolution trend chart">
          ${gridHtml}
          <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${width - pad.right}" y2="${pad.top + plotH}" stroke="#cbd5e1" />
          <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#cbd5e1" />
          ${xLabels}
          ${series.length > 1 ? `<polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${inPts}" />` : ""}
          ${series.length > 1 ? `<polyline fill="none" stroke="#16a34a" stroke-width="2.5" stroke-dasharray="6,3" points="${resPts}" />` : ""}
          ${ptsHtml}
        </svg>
      </div>
    `;
  }

  // PR #11 & PR #21: Interactive drill-down bars with color-blind-safe ARIA labels
  function renderBarChart(targetId, items, total, color, onDrillDown) {
    const el = document.getElementById(targetId);
    if (!el) return;
    if (!items.length) {
      el.innerHTML = `<div class="empty-state">No data available.</div>`;
      return;
    }
    el.innerHTML = items.map(([label, count]) => {
      const pct = total ? Math.round((count / total) * 100) : 0;
      return `
        <div class="bar-row interactive" role="button" tabindex="0" data-bar-label="${escapeHtml(label)}" aria-label="${escapeHtml(label)}: ${count} tickets (${pct}%). Click to view details.">
          <div class="bar-label">
            <span>${escapeHtml(label)}</span>
            <strong>${count} (${pct}%)</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%; background:${color};"></div>
          </div>
        </div>
      `;
    }).join("");

    if (onDrillDown) {
      el.querySelectorAll("[data-bar-label]").forEach(row => {
        const trigger = () => onDrillDown(row.dataset.barLabel);
        row.addEventListener("click", trigger);
        row.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            trigger();
          }
        });
      });
    }
  }

  function openDrilldownModal(title, matchingTickets) {
    const modal = document.getElementById("drilldownModal");
    document.getElementById("drilldownModalTitle").textContent = `${title} (${matchingTickets.length})`;
    const body = document.getElementById("drilldownModalBody");
    if (!matchingTickets.length) {
      body.innerHTML = `<div class="empty-state">No matching tickets in the current view.</div>`;
    } else {
      body.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Title</th><th>Priority</th><th>Status</th><th>Assignee</th></tr></thead>
            <tbody>
              ${matchingTickets.map(t => `
                <tr>
                  <td><strong>${escapeHtml(t.id)}</strong></td>
                  <td>${escapeHtml(t.title)}</td>
                  <td><span class="badge ${priorityBadgeClass(t.priority)}">${escapeHtml(t.priority)}</span></td>
                  <td><span class="badge ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
                  <td>${escapeHtml(t.assignedToName)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    }
    modal.classList.add("open");
  }

  // PR #07, #08, #23: Expanded Agent Performance Scorecard including inactive historical agents
  function renderWorkload(data, agg) {
    const tbody = document.getElementById("workloadBody");
    if (!tbody) return;
    const threshold = Number(highLoadThresholdSelect.value) || 4;
    const users = Array.isArray(data && data.users) ? data.users : [];
    const userMap = new Map(users.map(u => [u.id, u]));

    const ids = new Set(users.filter(u => u.role === "Support Agent").map(u => u.id));
    agg.agentStats.forEach((stat, id) => {
      if (stat.resolved > 0 || stat.active > 0) ids.add(id);
    });

    if (!ids.size) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No agents found.</td></tr>`;
      return;
    }

    tbody.innerHTML = [...ids].map(id => {
      const user = userMap.get(id);
      const stat = agg.agentStats.get(id) || { active: 0, resolved: 0, resolvedWithTime: 0, resolutionSumHrs: 0, ratedCount: 0, ratingSum: 0, slaBreaches: 0, name: id };
      const name = user ? user.name : stat.name;
      const dept = user ? user.department : "Former / External";
      const isInactive = user && !user.active;
      const avgRes = stat.resolvedWithTime ? `${(stat.resolutionSumHrs / stat.resolvedWithTime).toFixed(1)}h` : "N/A";
      const csat = stat.ratedCount ? `${(stat.ratingSum / stat.ratedCount).toFixed(1)} ★` : "N/A";
      const statusBadge = isInactive
        ? `<span class="badge badge-closed">Inactive</span>`
        : stat.active >= threshold
          ? `<span class="badge prio-critical">High Load</span>`
          : `<span class="badge badge-resolved">Available</span>`;

      return `
        <tr>
          <td><strong>${escapeHtml(name)}</strong></td>
          <td>${escapeHtml(dept)}</td>
          <td>${stat.active}</td>
          <td>${stat.resolved}</td>
          <td>${avgRes}</td>
          <td>${csat}</td>
          <td>${stat.slaBreaches > 0 ? `<span class="badge prio-critical">${stat.slaBreaches}</span>` : "0"}</td>
          <td>${statusBadge}</td>
        </tr>
      `;
    }).join("");
  }

  function renderTicketsTable(data, tickets, nowMs) {
    const agents = (data.users || []).filter(u => u.role === "Support Agent" && u.active);
    const tbody = document.getElementById("managerTicketsBody");
    if (!tickets.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No tickets found.</td></tr>`;
      return;
    }
    tbody.innerHTML = tickets.map(t => {
      const breached = isBreachedAt(t, data.slaPolicies, nowMs);
      return `
        <tr data-ticket-id="${escapeHtml(t.id)}">
          <td>
            <strong>${escapeHtml(t.id)}</strong><br />
            <span class="muted">${escapeHtml(t.title)}</span>
            ${t.escalationReason ? `<div class="muted" style="font-size:0.75rem; color:#b91c1c;">Escalation: ${escapeHtml(t.escalationReason)}</div>` : ""}
          </td>
          <td><span class="badge ${priorityBadgeClass(t.priority)}">${escapeHtml(t.priority)}</span></td>
          <td><span class="badge ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
          <td>${breached ? `<span class="badge prio-critical">Breached</span>` : `<span class="badge badge-resolved">On Track</span>`}</td>
          <td>
            <select data-assign-id="${escapeHtml(t.id)}" aria-label="Assign agent for ${escapeHtml(t.id)}">
              <option value="">Unassigned</option>
              ${agents.map(a => `<option value="${escapeHtml(a.id)}" ${t.assignedToId === a.id ? "selected" : ""}>${escapeHtml(a.name)}</option>`).join("")}
            </select>
          </td>
          <td>
            <button type="button" class="btn btn-danger btn-sm" data-escalate="${escapeHtml(t.id)}" ${t.priority === "Critical" ? "disabled" : ""}>
              ${t.priority === "Critical" ? "Max Priority" : "Escalate → Critical"}
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-assign-id]").forEach(sel => {
      sel.addEventListener("change", () => {
        svc.reassignTicket(sel.dataset.assignId, sel.value || null, "IT Manager").then(render);
      });
    });

    tbody.querySelectorAll("[data-escalate]").forEach(btn => {
      btn.addEventListener("click", () => {
        const fresh = load();
        const t = fresh.tickets.find(x => x.id === btn.dataset.escalate);
        if (!t) return;
        document.getElementById("escalateTicketId").value = t.id;
        document.getElementById("escalateTicketSummary").textContent = `${t.id}: ${t.title} (current priority: ${t.priority})`;
        document.getElementById("escalationReasonInput").value = "";
        document.getElementById("escalationModal").classList.add("open");
        document.getElementById("escalationReasonInput").focus();
      });
    });
  }

  function exportCsv() {
    const data = load();
    const bounds = getWindowBounds(timeWindowFilter.value, new Date());
    const { current } = filterTickets(data, bounds);
    const csv = buildCsvString(current, data.slaPolicies);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `it-helpdesk-manager-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function exportJsonSnapshot() {
    const data = load();
    const nowMs = Date.now();
    const bounds = getWindowBounds(timeWindowFilter.value, new Date(nowMs));
    const { current } = filterTickets(data, bounds);
    const agg = aggregateTickets(current, data, nowMs);
    const payload = {
      generatedAt: new Date(nowMs).toISOString(),
      filters: { timeWindow: timeWindowFilter.value, category: categoryFilter.value },
      kpis: {
        totalTickets: agg.total,
        slaCompliancePct: agg.total ? agg.slaCompliance : 0,
        breachedCount: agg.breached.length,
        avgFirstResponseHours: agg.avgFrtHrs !== null ? Number(agg.avgFrtHrs.toFixed(2)) : null,
        avgResolutionHours: agg.avgResolutionHrs !== null ? Number(agg.avgResolutionHrs.toFixed(2)) : null,
        avgCsat: agg.avgCsat !== null ? Number(agg.avgCsat.toFixed(2)) : null
      },
      statusDistribution: agg.statusCounts,
      categoryBreakdown: Object.fromEntries(agg.categoryCounts),
      priorityBreakdown: agg.priorityCounts,
      departmentBreakdown: Object.fromEntries(agg.deptCounts),
      tickets: current
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `it-helpdesk-analytics-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function render() {
    const data = load();
    const savedThreshold = (data.settings && data.settings.highLoadThreshold) || 4;
    if (!highLoadThresholdSelect.dataset.initialized) {
      highLoadThresholdSelect.value = String(savedThreshold);
      highLoadThresholdSelect.dataset.initialized = "true";
    }

    renderCategoryDropdown(data);
    syncFiltersToUrl();

    const now = new Date();
    const nowMs = now.getTime();
    const bounds = getWindowBounds(timeWindowFilter.value, now);
    const { current, previous } = filterTickets(data, bounds);
    const agg = aggregateTickets(current, data, nowMs);
    const prevAgg = bounds ? aggregateTickets(previous, data, bounds.prevEnd) : null;

    if (lastUpdatedLabel) {
      lastUpdatedLabel.textContent = `Last updated: ${now.toLocaleTimeString()}`;
    }
    const printAt = document.getElementById("printGeneratedAt");
    if (printAt) printAt.textContent = `Generated: ${now.toLocaleString()}`;

    renderSlaAlerts(agg);
    renderKpis(agg, prevAgg, Boolean(bounds));
    renderAgingSpotlight(agg.agingUnassigned);
    renderStatusDistribution(agg);
    renderVolumeResolutionChart(current, timeWindowFilter.value);

    const catItems = (data.categories || []).map(c => [c, agg.categoryCounts.get(c) || 0]);
    renderBarChart("categoryChart", catItems, agg.total, "#2563eb", label =>
      openDrilldownModal(`Category: ${label}`, current.filter(t => t.category === label))
    );

    const prioItems = ["Critical", "High", "Medium", "Low"].map(p => [p, agg.priorityCounts[p] || 0]);
    renderBarChart("priorityChart", prioItems, agg.total, "#d97706", label =>
      openDrilldownModal(`Priority: ${label}`, current.filter(t => t.priority === label))
    );

    const userDeptMap = new Map((data.users || []).map(u => [u.id, u.department]));
    const deptItems = [...agg.deptCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    renderBarChart("departmentChart", deptItems, agg.total, "#0d9488", label =>
      openDrilldownModal(
        `Department: ${label}`,
        current.filter(t => ((t.createdById && userDeptMap.get(t.createdById)) || "Unknown Department") === label)
      )
    );

    renderWorkload(data, agg);
    renderTicketsTable(data, current, nowMs);
  }

  // Event bindings
  categoryFilter.addEventListener("change", render);
  timeWindowFilter.addEventListener("change", render);
  highLoadThresholdSelect.addEventListener("change", () => {
    const val = Number(highLoadThresholdSelect.value) || 4;
    patch(d => {
      d.settings = { ...(d.settings || {}), highLoadThreshold: val };
      addAudit(d, "IT Manager", `Set High Load threshold to ${val} active tickets`);
    });
    render();
  });

  document.getElementById("autoBalanceBtn").addEventListener("click", () => {
    svc.autoBalanceUnassigned("IT Manager").then(render);
  });

  document.getElementById("escalationForm").addEventListener("submit", e => {
    e.preventDefault();
    const id = document.getElementById("escalateTicketId").value;
    const reason = document.getElementById("escalationReasonInput").value.trim();
    if (!id || !reason) return;
    document.getElementById("escalationModal").classList.remove("open");
    svc.escalateTicket(id, reason, "IT Manager").then(render);
  });

  document.getElementById("closeEscalationModal").addEventListener("click", () => {
    document.getElementById("escalationModal").classList.remove("open");
  });
  document.getElementById("closeDrilldownModal").addEventListener("click", () => {
    document.getElementById("drilldownModal").classList.remove("open");
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach(m => m.classList.remove("open"));
    }
  });

  document.getElementById("exportCsvBtn").addEventListener("click", exportCsv);
  document.getElementById("exportJsonBtn").addEventListener("click", exportJsonSnapshot);
  document.getElementById("printSummaryBtn").addEventListener("click", () => window.print());

  document.getElementById("wallboardToggleBtn").addEventListener("click", () => {
    const active = document.body.classList.toggle("wallboard-mode");
    document.getElementById("wallboardToggleBtn").textContent = active ? "Exit Wallboard" : "Wallboard Mode";
    if (active && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (!active && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  });

  autoRefreshSelect.addEventListener("change", () => {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    const ms = Number(autoRefreshSelect.value);
    if (ms > 0) {
      refreshTimer = setInterval(render, ms);
    }
  });

  window.ManagerHelpers = {
    sanitizeCsvCell,
    isBreachedAt,
    getFirstPublicReplyMs,
    aggregateTickets,
    buildCsvString
  };

  window.addEventListener("storage", render);
  loadFiltersFromUrl();
  render();
})();
