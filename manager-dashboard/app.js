(function () {
  const {
    load,
    updateTicket,
    statusBadgeClass,
    priorityBadgeClass,
    isSlaBreached,
    escapeHtml
  } = window.HelpdeskStore;

  const categoryFilter = document.getElementById("categoryFilter");
  const timeWindowFilter = document.getElementById("timeWindowFilter");

  function renderCategoryDropdown(data) {
    const prev = categoryFilter.value || "ALL";
    categoryFilter.innerHTML = `<option value="ALL">All Categories</option>` +
      data.categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    categoryFilter.value = data.categories.includes(prev) ? prev : "ALL";
  }

  function matchesTimeWindow(ticket, windowValue, now) {
    if (!windowValue || windowValue === "ALL") return true;
    const createdMs = ticket && ticket.createdAt ? Date.parse(ticket.createdAt) : NaN;
    if (Number.isNaN(createdMs)) return false;

    if (windowValue === "TODAY") {
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      return createdMs >= startOfToday;
    }
    if (windowValue === "7D") {
      return createdMs >= now.getTime() - 7 * 24 * 60 * 60 * 1000;
    }
    if (windowValue === "30D") {
      return createdMs >= now.getTime() - 30 * 24 * 60 * 60 * 1000;
    }
    return true;
  }

  function getFilteredTickets(data) {
    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    const cat = categoryFilter.value;
    const windowVal = timeWindowFilter.value;
    const now = new Date();
    return tickets.filter(t => {
      const catMatch = cat === "ALL" || t.category === cat;
      return catMatch && matchesTimeWindow(t, windowVal, now);
    });
  }

  function toLocalDateKey(dateInput) {
    if (!dateInput) return null;
    const ms = Date.parse(dateInput);
    if (Number.isNaN(ms)) return null;
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatShortDate(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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

    if (windowValue === "TODAY") {
      startDate = todayStart;
    } else if (windowValue === "7D") {
      startDate = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000);
    } else if (windowValue === "30D") {
      startDate = new Date(todayStart.getTime() - 29 * 24 * 60 * 60 * 1000);
    } else {
      const allKeys = [...incomingMap.keys(), ...resolvedMap.keys()].sort();
      if (!allKeys.length) {
        el.innerHTML = `<div class="empty-state">No valid dates available for the selected filters.</div>`;
        return;
      }
      const [sy, sm, sd] = allKeys[0].split("-").map(Number);
      const [ey, em, ed] = allKeys[allKeys.length - 1].split("-").map(Number);
      startDate = new Date(sy, sm - 1, sd);
      const maxDataDate = new Date(ey, em - 1, ed);
      endDate = maxDataDate > todayStart ? maxDataDate : todayStart;
    }

    const dateKeys = [];
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      dateKeys.push(toLocalDateKey(d));
    }

    const series = dateKeys.map(k => ({
      date: k,
      incoming: incomingMap.get(k) || 0,
      resolved: resolvedMap.get(k) || 0
    }));

    const maxVal = Math.max(1, ...series.map(s => Math.max(s.incoming, s.resolved)));
    const width = 720;
    const height = 250;
    const pad = { top: 20, right: 24, bottom: 36, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const xFor = i => series.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (series.length - 1)) * plotW;
    const yFor = v => pad.top + plotH - (v / maxVal) * plotH;

    const yTicks = [0, Math.ceil(maxVal / 2), maxVal].filter((v, i, arr) => arr.indexOf(v) === i);
    const gridHtml = yTicks.map(v => {
      const y = yFor(v).toFixed(1);
      return `
        <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3" />
        <text x="${pad.left - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#64748b">${v}</text>
      `;
    }).join("");

    const labelStep = Math.max(1, Math.ceil(series.length / 7));
    const xLabelsHtml = series.map((s, i) => {
      if (i % labelStep !== 0 && i !== series.length - 1) return "";
      const x = xFor(i).toFixed(1);
      return `<text x="${x}" y="${height - 10}" text-anchor="middle" font-size="11" fill="#64748b">${escapeHtml(formatShortDate(s.date))}</text>`;
    }).join("");

    const incomingPts = series.map((s, i) => `${xFor(i).toFixed(1)},${yFor(s.incoming).toFixed(1)}`).join(" ");
    const resolvedPts = series.map((s, i) => `${xFor(i).toFixed(1)},${yFor(s.resolved).toFixed(1)}`).join(" ");

    const pointsHtml = series.map((s, i) => {
      const x = xFor(i).toFixed(1);
      const yIn = yFor(s.incoming).toFixed(1);
      const yRes = yFor(s.resolved).toFixed(1);
      const tip = `${s.date}: ${s.incoming} incoming, ${s.resolved} resolved`;
      return `
        <circle class="trend-point" cx="${x}" cy="${yIn}" r="4" fill="#2563eb" aria-label="${escapeHtml(tip)}">
          <title>${escapeHtml(tip)}</title>
        </circle>
        <circle class="trend-point" cx="${x}" cy="${yRes}" r="4" fill="#16a34a" aria-label="${escapeHtml(tip)}">
          <title>${escapeHtml(tip)}</title>
        </circle>
      `;
    }).join("");

    el.innerHTML = `
      <div class="trend-legend" aria-label="Chart legend">
        <span class="trend-legend-item"><span class="trend-swatch" style="background:#2563eb;"></span>Incoming (Created)</span>
        <span class="trend-legend-item"><span class="trend-swatch" style="background:#16a34a;"></span>Resolved</span>
      </div>
      <div class="trend-chart-wrap">
        <svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily ticket volume versus resolution trend chart">
          ${gridHtml}
          <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${width - pad.right}" y2="${pad.top + plotH}" stroke="#cbd5e1" />
          <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#cbd5e1" />
          ${xLabelsHtml}
          ${series.length > 1 ? `<polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${incomingPts}" />` : ""}
          ${series.length > 1 ? `<polyline fill="none" stroke="#16a34a" stroke-width="2.5" stroke-dasharray="6,3" points="${resolvedPts}" />` : ""}
          ${pointsHtml}
        </svg>
      </div>
    `;
  }

  function renderStatusDistribution(tickets) {
    const el = document.getElementById("statusDistribution");
    if (!el) return;

    const total = tickets.length;
    if (!total) {
      el.innerHTML = `<div class="empty-state">No tickets available for the selected filters.</div>`;
      return;
    }

    const statuses = [
      { label: "Open", color: "#2563eb" },
      { label: "In Progress", color: "#d97706" },
      { label: "Waiting on User", color: "#7c3aed" },
      { label: "Resolved", color: "#16a34a" }
    ];

    const counts = statuses.map(s => tickets.filter(t => t.status === s.label).length);
    const rawPcts = counts.map(c => (c / total) * 100);
    const floorPcts = rawPcts.map(p => Math.floor(p));
    let remainder = 100 - floorPcts.reduce((a, b) => a + b, 0);
    const order = rawPcts
      .map((p, idx) => ({ idx, frac: p - floorPcts[idx] }))
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < remainder; i++) {
      floorPcts[order[i % order.length].idx] += 1;
    }

    const segmentsHtml = statuses.map((s, idx) => {
      const pct = floorPcts[idx];
      const count = counts[idx];
      if (!count) return "";
      return `<div class="status-segment" style="width:${pct}%; background-color:${s.color};" title="${escapeHtml(s.label)}: ${count} (${pct}%)" aria-label="${escapeHtml(s.label)}: ${count} tickets, ${pct}%"></div>`;
    }).join("");

    const legendHtml = statuses.map((s, idx) => {
      const pct = floorPcts[idx];
      const count = counts[idx];
      return `
        <div class="status-legend-item">
          <span class="status-legend-label">
            <span class="status-swatch" style="background-color:${s.color};" aria-hidden="true"></span>
            <span>${escapeHtml(s.label)}</span>
          </span>
          <span class="status-legend-value">${count} (${pct}%)</span>
        </div>
      `;
    }).join("");

    el.innerHTML = `
      <div class="status-dist-summary">
        <span>Distribution across ${total} ${total === 1 ? "ticket" : "tickets"}</span>
      </div>
      <div class="status-stacked-bar" role="group" aria-label="Ticket status distribution across ${total} tickets">
        ${segmentsHtml}
      </div>
      <div class="status-legend">
        ${legendHtml}
      </div>
    `;
  }

  function formatDuration(ms) {
    const absMins = Math.max(1, Math.round(Math.abs(ms) / 60000));
    const hrs = Math.floor(absMins / 60);
    const mins = absMins % 60;
    if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
    if (hrs > 0) return `${hrs}h`;
    return `${mins}m`;
  }

  function renderSlaAlerts(tickets, policies) {
    const el = document.getElementById("slaAlertBanner");
    if (!el) return;

    const nowMs = Date.now();
    const twoHoursMs = 2 * 3600000;
    const breached = [];
    const atRisk = [];

    tickets.forEach(t => {
      if (t.status === "Resolved" || t.status === "Closed") return;
      const policy = policies && policies[t.priority];
      if (!policy || typeof policy.resolutionHours !== "number") return;
      const createdMs = t.createdAt ? Date.parse(t.createdAt) : NaN;
      if (Number.isNaN(createdMs)) return;

      const deadlineMs = createdMs + policy.resolutionHours * 3600000;
      const remainingMs = deadlineMs - nowMs;

      if (remainingMs < 0) {
        breached.push({ ticket: t, remainingMs });
      } else if (remainingMs <= twoHoursMs) {
        atRisk.push({ ticket: t, remainingMs });
      }
    });

    if (!breached.length && !atRisk.length) {
      el.innerHTML = `<div class="sla-alert-empty">No SLA alerts: all filtered active tickets are within SLA targets.</div>`;
      return;
    }

    const renderGroup = (title, items, cls, isBreached) => {
      if (!items.length) return "";
      const rows = items.map(({ ticket, remainingMs }) => {
        const timeText = isBreached
          ? `${formatDuration(remainingMs)} overdue`
          : `${formatDuration(remainingMs)} remaining`;
        return `
          <div class="sla-alert-item">
            <div class="sla-alert-meta">
              <span class="sla-alert-title">${escapeHtml(ticket.id)} — ${escapeHtml(ticket.title)}</span>
              <span class="sla-alert-sub">Priority: ${escapeHtml(ticket.priority)} • ${escapeHtml(timeText)}</span>
            </div>
            <button type="button" class="sla-locate-btn" data-locate-ticket="${escapeHtml(ticket.id)}" aria-label="Locate ticket ${escapeHtml(ticket.id)} in table">Locate</button>
          </div>
        `;
      }).join("");

      return `
        <div class="sla-alert-group ${cls}" role="region" aria-label="${escapeHtml(title)}">
          <div class="sla-alert-header">
            <span>${escapeHtml(title)}</span>
            <span>${items.length}</span>
          </div>
          <div class="sla-alert-list">${rows}</div>
        </div>
      `;
    };

    el.innerHTML = `
      <div class="sla-alert-grid">
        ${renderGroup("SLA Breached", breached, "breached", true)}
        ${renderGroup("SLA At Risk (≤ 2h)", atRisk, "at-risk", false)}
      </div>
    `;

    el.querySelectorAll("[data-locate-ticket]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.locateTicket;
        const row = document.querySelector(`#managerTicketsBody tr[data-ticket-id="${id}"]`);
        if (row) {
          row.scrollIntoView({ behavior: "smooth", block: "center" });
          row.classList.add("ticket-row-highlight");
          setTimeout(() => row.classList.remove("ticket-row-highlight"), 2000);
        }
      });
    });
  }

  function renderKpis(tickets, policies) {
    const total = tickets.length;
    const breached = tickets.filter(t => isSlaBreached(t, policies)).length;
    const slaCompliance = total ? Math.round(((total - breached) / total) * 100) : 100;

    const resolvedTickets = tickets.filter(t => t.resolvedAt);
    const avgResolutionHrs = resolvedTickets.length
      ? (resolvedTickets.reduce((acc, t) => acc + (new Date(t.resolvedAt) - new Date(t.createdAt)) / 3600000, 0) / resolvedTickets.length).toFixed(1)
      : "0.0";

    const rated = tickets.filter(t => typeof t.rating === "number");
    const avgRating = rated.length
      ? (rated.reduce((acc, t) => acc + t.rating, 0) / rated.length).toFixed(1) + " ★"
      : "N/A";

    document.getElementById("managerKpis").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Filtered Tickets</div><div class="kpi-value">${total}</div><div class="kpi-sub">Total tracked requests</div></div>
      <div class="kpi-card"><div class="kpi-label">SLA Compliance</div><div class="kpi-value">${slaCompliance}%</div><div class="kpi-sub">${breached} currently breached</div></div>
      <div class="kpi-card"><div class="kpi-label">Avg Resolution</div><div class="kpi-value">${avgResolutionHrs}h</div><div class="kpi-sub">${resolvedTickets.length} resolved</div></div>
      <div class="kpi-card"><div class="kpi-label">CSAT Rating</div><div class="kpi-value">${avgRating}</div><div class="kpi-sub">${rated.length} rated responses</div></div>
    `;
  }

  function renderBarChart(targetId, items, total, color) {
    const el = document.getElementById(targetId);
    if (!items.length) {
      el.innerHTML = `<div class="empty-state">No data available.</div>`;
      return;
    }
    el.innerHTML = items.map(([label, count]) => {
      const pct = total ? Math.round((count / total) * 100) : 0;
      return `
        <div class="bar-row">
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
  }

  function renderDepartmentChart(data, tickets) {
    const users = Array.isArray(data && data.users) ? data.users : [];
    const userDeptMap = new Map(users.map(u => [u.id, u.department]));
    const deptCounts = new Map();

    tickets.forEach(t => {
      const dept = (t.createdById && userDeptMap.get(t.createdById)) || "Unknown Department";
      deptCounts.set(dept, (deptCounts.get(dept) || 0) + 1);
    });

    const sorted = [...deptCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    renderBarChart("departmentChart", sorted, tickets.length, "#0d9488");
  }

  function renderWorkload(data, tickets) {
    const users = Array.isArray(data && data.users) ? data.users : [];
    const agents = users.filter(u => u.role === "Support Agent");
    const tbody = document.getElementById("workloadBody");
    if (!agents.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No agents found.</td></tr>`;
      return;
    }
    tbody.innerHTML = agents.map(a => {
      const active = tickets.filter(t => t.assignedToId === a.id && t.status !== "Resolved").length;
      const resolved = tickets.filter(t => t.assignedToId === a.id && t.status === "Resolved").length;
      const statusTag = active >= 4
        ? `<span class="badge prio-critical">High Load</span>`
        : `<span class="badge badge-resolved">Available</span>`;
      return `
        <tr>
          <td><strong>${escapeHtml(a.name)}</strong></td>
          <td>${escapeHtml(a.department)}</td>
          <td>${active}</td>
          <td>${resolved}</td>
          <td>${statusTag}</td>
        </tr>
      `;
    }).join("");
  }

  function renderTicketsTable(data, tickets) {
    const agents = data.users.filter(u => u.role === "Support Agent" && u.active);
    const tbody = document.getElementById("managerTicketsBody");
    if (!tickets.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No tickets found.</td></tr>`;
      return;
    }

    tbody.innerHTML = tickets.map(t => {
      const breached = isSlaBreached(t, data.slaPolicies);
      return `
        <tr data-ticket-id="${escapeHtml(t.id)}">
          <td>
            <strong>${escapeHtml(t.id)}</strong><br />
            <span class="muted">${escapeHtml(t.title)}</span>
          </td>
          <td><span class="badge ${priorityBadgeClass(t.priority)}">${escapeHtml(t.priority)}</span></td>
          <td><span class="badge ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
          <td>${breached ? `<span class="badge prio-critical">Breached</span>` : `<span class="badge badge-resolved">On Track</span>`}</td>
          <td>
            <select data-assign-id="${t.id}">
              <option value="">Unassigned</option>
              ${agents.map(a => `<option value="${a.id}" ${t.assignedToId === a.id ? "selected" : ""}>${escapeHtml(a.name)}</option>`).join("")}
            </select>
          </td>
          <td>
            <button class="btn btn-danger btn-sm" data-escalate="${t.id}" ${t.priority === "Critical" ? "disabled" : ""}>
              ${t.priority === "Critical" ? "Max Priority" : "Escalate → Critical"}
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-assign-id]").forEach(sel => {
      sel.addEventListener("change", () => {
        updateTicket(sel.dataset.assignId, { assignedToId: sel.value || null }, "IT Manager");
        render();
      });
    });

    tbody.querySelectorAll("[data-escalate]").forEach(btn => {
      btn.addEventListener("click", () => {
        updateTicket(btn.dataset.escalate, { priority: "Critical" }, "IT Manager");
        render();
      });
    });
  }

  function exportCsv() {
    const data = load();
    const tickets = getFilteredTickets(data);
    const headers = ["ID", "Title", "Category", "Priority", "Status", "Requester", "Assignee", "CreatedAt"];
    const rows = tickets.map(t => [
      t.id,
      `"${t.title.replace(/"/g, '""')}"`,
      `"${t.category}"`,
      t.priority,
      t.status,
      `"${t.createdByName}"`,
      `"${t.assignedToName}"`,
      t.createdAt
    ].join(","));

    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "it-helpdesk-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function render() {
    const data = load();
    renderCategoryDropdown(data);
    const tickets = getFilteredTickets(data);

    renderSlaAlerts(tickets, data.slaPolicies);
    renderKpis(tickets, data.slaPolicies);
    renderStatusDistribution(tickets);
    renderVolumeResolutionChart(tickets, timeWindowFilter.value);

    const catCounts = data.categories.map(c => [c, tickets.filter(t => t.category === c).length]);
    renderBarChart("categoryChart", catCounts, tickets.length, "#2563eb");

    const prioCounts = ["Critical", "High", "Medium", "Low"].map(p => [p, tickets.filter(t => t.priority === p).length]);
    renderBarChart("priorityChart", prioCounts, tickets.length, "#d97706");

    renderDepartmentChart(data, tickets);
    renderWorkload(data, tickets);
    renderTicketsTable(data, tickets);
  }

  categoryFilter.addEventListener("change", render);
  timeWindowFilter.addEventListener("change", render);
  document.getElementById("exportCsvBtn").addEventListener("click", exportCsv);
  window.addEventListener("storage", render);

  render();
})();
