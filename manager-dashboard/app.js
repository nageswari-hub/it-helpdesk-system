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
        <tr>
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

    renderKpis(tickets, data.slaPolicies);
    renderStatusDistribution(tickets);

    const catCounts = data.categories.map(c => [c, tickets.filter(t => t.category === c).length]);
    renderBarChart("categoryChart", catCounts, tickets.length, "#2563eb");

    const prioCounts = ["Critical", "High", "Medium", "Low"].map(p => [p, tickets.filter(t => t.priority === p).length]);
    renderBarChart("priorityChart", prioCounts, tickets.length, "#d97706");

    renderWorkload(data, tickets);
    renderTicketsTable(data, tickets);
  }

  categoryFilter.addEventListener("change", render);
  timeWindowFilter.addEventListener("change", render);
  document.getElementById("exportCsvBtn").addEventListener("click", exportCsv);
  window.addEventListener("storage", render);

  render();
})();
