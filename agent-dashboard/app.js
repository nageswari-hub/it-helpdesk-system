
(function () {
  const {
    load,
    updateTicket,
    addComment,
    statusBadgeClass,
    priorityBadgeClass,
    formatTimeAgo,
    isSlaBreached,
    escapeHtml
  } = window.HelpdeskStore;

  const CANNED_RESPONSES = [
    "We have reviewed your issue and are investigating it now.",
    "Could you please restart your system and confirm if the issue persists?",
    "This has been resolved. Please verify and rate your support experience."
  ];

  const PRIORITY_RANK = {
    Critical: 0,
    Urgent: 0,
    High: 1,
    Medium: 2,
    Low: 3
  };
  const UNKNOWN_PRIORITY_RANK = Number.MAX_SAFE_INTEGER;

  function getPriorityRank(priority) {
    return Object.prototype.hasOwnProperty.call(PRIORITY_RANK, priority)
      ? PRIORITY_RANK[priority]
      : UNKNOWN_PRIORITY_RANK;
  }

  function getDescriptionStats(text) {
    const raw = typeof text === "string" ? text : "";
    const trimmed = raw.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = Array.from(raw).length;
    return { words, chars };
  }

  function renderRelativeTimestamp(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "";
    const exact = date.toLocaleString();
    const rel = formatTimeAgo(iso);
    return `<span class="muted" style="font-size:0.78rem; margin-left:4px;" title="${escapeHtml(exact)}" aria-label="Created ${escapeHtml(exact)}">• ${escapeHtml(rel)}</span>`;
  }

  function getSlaState(ticket, policies) {
    if (!ticket || ticket.status === "Resolved" || ticket.status === "Closed") {
      return { text: "SLA Met", cls: "badge-resolved" };
    }
    const rule = policies && policies[ticket.priority];
    const createdMs = new Date(ticket.createdAt).getTime();
    if (!rule || !Number.isFinite(createdMs) || !Number.isFinite(rule.resolutionHours)) {
      return { text: "SLA N/A", cls: "prio-low" };
    }

    const deadlineMs = createdMs + rule.resolutionHours * 3600000;
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      return { text: "SLA Breached", cls: "prio-critical" };
    }

    const totalMins = Math.ceil(remainingMs / 60000);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    const label = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

    if (totalMins <= 60) {
      return { text: `SLA ${label}`, cls: "prio-high" };
    }
    return { text: `SLA ${label}`, cls: "badge-resolved" };
  }

  function updateSlaCountdowns() {
    const data = load();
    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    const byId = new Map(tickets.map(t => [t.id, t]));
    document.querySelectorAll("[data-sla-ticket]").forEach(el => {
      const ticket = byId.get(el.dataset.slaTicket);
      if (!ticket) return;
      const sla = getSlaState(ticket, data.slaPolicies);
      el.textContent = sla.text;
      el.className = `badge ${sla.cls}`;
    });
  }

  let activeAgentId = "u3";
  let activeTicketId = null;
  let lastFocusedBeforeWorkModal = null;
  let currentTab = "ALL";
  let currentView = "table";
  let currentDensity = "comfortable";
  let detailTextScale = 100;
  const detailSectionsOpen = { activity: true, reply: true };
  const visibleColumns = {
    requester: true,
    category: true,
    priority: true,
    status: true,
    assignee: true
  };
  let isDragUpdating = false;
  let isBulkUpdating = false;
  const selectedTicketIds = new Set();
  const pendingActions = new Set();
  const SUPPORTED_STATUSES = ["Open", "In Progress", "Waiting on User", "Resolved"];

  async function runAsyncAction(key, actionFn, { onSuccess, onError } = {}) {
    if (pendingActions.has(key)) return;
    pendingActions.add(key);
    try {
      const result = await Promise.resolve().then(actionFn);
      if (!result) {
        const err = new Error("Operation returned no result.");
        if (onError) onError(err);
        else showActionFeedback(err.message, true);
        return;
      }
      if (onSuccess) onSuccess(result);
    } catch (err) {
      if (onError) onError(err);
      else showActionFeedback(err && err.message ? err.message : "Operation failed.", true);
    } finally {
      pendingActions.delete(key);
    }
  }

  const agentSelect = document.getElementById("agentSelect");
  const agentSearch = document.getElementById("agentSearch");
  const statusFilter = document.getElementById("statusFilter");
  const priorityFilter = document.getElementById("priorityFilter");
  const categoryFilter = document.getElementById("categoryFilter");
  const assigneeFilter = document.getElementById("assigneeFilter");
  const sortOrderFilter = document.getElementById("sortOrderFilter");
  const resetFiltersBtn = document.getElementById("resetFiltersBtn");
  const queueActionFeedback = document.getElementById("queueActionFeedback");
  const bulkActionBar = document.getElementById("bulkActionBar");
  const bulkSelectedCount = document.getElementById("bulkSelectedCount");
  const bulkStatusSelect = document.getElementById("bulkStatusSelect");
  const bulkAssigneeSelect = document.getElementById("bulkAssigneeSelect");
  const applyBulkActionBtn = document.getElementById("applyBulkActionBtn");
  const clearBulkSelectionBtn = document.getElementById("clearBulkSelectionBtn");
  const selectAllTickets = document.getElementById("selectAllTickets");
  const tableWrap = document.querySelector(".table-wrap");
  const queueCard = tableWrap ? tableWrap.closest(".card") : null;
  const kanbanBoard = document.getElementById("agentKanbanBoard");
  const workModal = document.getElementById("workModal");

  function renderAssigneeCell(ticket) {
    if (!ticket || !ticket.assignedToId) {
      return `<span class="muted" title="Unassigned ticket" aria-label="Unassigned ticket">Unassigned</span>`;
    }
    const name = ticket.assignedToName || "Unknown Agent";
    if (ticket.assignedToId === activeAgentId) {
      return `<span class="badge badge-resolved" title="Assigned to you (${escapeHtml(name)})" aria-label="Assigned to you: ${escapeHtml(name)}">You (${escapeHtml(name)})</span>`;
    }
    return `<span class="badge prio-high" title="Assigned to another agent: ${escapeHtml(name)}" aria-label="Assigned to another agent: ${escapeHtml(name)}">🔒 ${escapeHtml(name)}</span>`;
  }

  let feedbackTimer = null;

  function showActionFeedback(message, isError = false) {
    if (!queueActionFeedback) return;
    queueActionFeedback.textContent = message;
    queueActionFeedback.style.display = "block";
    queueActionFeedback.style.color = isError ? "var(--danger, #dc2626)" : "var(--success, #16a34a)";
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      queueActionFeedback.style.display = "none";
    }, 3500);
  }

  function renderAgentSelect(data) {
    const agents = data.users.filter(u => u.role === "Support Agent" && u.active);
    if (!agents.find(a => a.id === activeAgentId) && agents.length) {
      activeAgentId = agents[0].id;
    }
    agentSelect.innerHTML = agents
      .map(a => `<option value="${a.id}" ${a.id === activeAgentId ? "selected" : ""}>${escapeHtml(a.name)} (${escapeHtml(a.department)})</option>`)
      .join("");
  }

  function renderKpis(data) {
    const mine = data.tickets.filter(t => t.assignedToId === activeAgentId && t.status !== "Resolved").length;
    const unassigned = data.tickets.filter(t => !t.assignedToId && t.status !== "Resolved").length;
    const urgent = data.tickets.filter(t => (t.priority === "Critical" || t.priority === "High") && t.status !== "Resolved").length;
    const resolved = data.tickets.filter(t => t.status === "Resolved").length;

    document.getElementById("agentKpis").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Assigned to Me</div><div class="kpi-value">${mine}</div><div class="kpi-sub">Active in your queue</div></div>
      <div class="kpi-card"><div class="kpi-label">Unassigned Queue</div><div class="kpi-value">${unassigned}</div><div class="kpi-sub">Needs pickup</div></div>
      <div class="kpi-card"><div class="kpi-label">High / Critical</div><div class="kpi-value">${urgent}</div><div class="kpi-sub">Priority SLA tickets</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Resolved</div><div class="kpi-value">${resolved}</div><div class="kpi-sub">Team completions</div></div>
    `;
  }

  function renderFilterOptions(data) {
    const categories = Array.isArray(data && data.categories) ? data.categories : [];
    const currentCategory = categoryFilter.value || "ALL";
    categoryFilter.innerHTML = [
      `<option value="ALL">All Categories</option>`,
      ...categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    ].join("");
    categoryFilter.value = categories.includes(currentCategory) ? currentCategory : "ALL";

    const agents = (Array.isArray(data && data.users) ? data.users : [])
      .filter(u => u.role === "Support Agent" && u.active);
    const currentAssignee = assigneeFilter.value || "ALL";
    assigneeFilter.innerHTML = [
      `<option value="ALL">All Assignees</option>`,
      `<option value="UNASSIGNED">Unassigned</option>`,
      ...agents.map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`)
    ].join("");
    const validAssignees = new Set(["ALL", "UNASSIGNED", ...agents.map(a => a.id)]);
    assigneeFilter.value = validAssignees.has(currentAssignee) ? currentAssignee : "ALL";

    if (bulkAssigneeSelect) {
      const currentBulkAssignee = bulkAssigneeSelect.value || "";
      bulkAssigneeSelect.innerHTML = [
        `<option value="">-- Assign To --</option>`,
        `<option value="UNASSIGNED">Unassigned</option>`,
        ...agents.map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`)
      ].join("");
      bulkAssigneeSelect.value = currentBulkAssignee;
    }
  }

  function updateBulkBar(visibleTickets) {
    if (!bulkActionBar || !bulkSelectedCount) return;
    const count = selectedTicketIds.size;
    bulkSelectedCount.textContent = `${count} selected`;
    bulkActionBar.style.display = count > 0 ? "flex" : "none";

    if (selectAllTickets) {
      const visibleIds = (visibleTickets || []).map(t => t.id);
      const selectedVisible = visibleIds.filter(id => selectedTicketIds.has(id)).length;
      selectAllTickets.checked = visibleIds.length > 0 && selectedVisible === visibleIds.length;
      selectAllTickets.indeterminate = selectedVisible > 0 && selectedVisible < visibleIds.length;
    }
  }

  function bindSelectionHandlers(container, visibleTickets) {
    container.querySelectorAll(".ticket-select-cb").forEach(cb => {
      cb.addEventListener("change", () => {
        const id = cb.dataset.selectTicket;
        if (cb.checked) selectedTicketIds.add(id);
        else selectedTicketIds.delete(id);
        updateBulkBar(visibleTickets);
      });
    });
    updateBulkBar(visibleTickets);
  }

  function getTabTickets(data) {
    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    return tickets.filter(t => {
      if (currentTab === "ALL" && t.status === "Resolved") return false;
      if (currentTab === "MINE" && (t.assignedToId !== activeAgentId || t.status === "Resolved")) return false;
      if (currentTab === "UNASSIGNED" && (t.assignedToId !== null || t.status === "Resolved")) return false;
      if (currentTab === "RESOLVED" && t.status !== "Resolved") return false;
      return true;
    });
  }

  function renderQueueResultSummary(data) {
    const summaryEl = document.getElementById("queueResultSummary");
    if (!summaryEl) return;
    const tabTotal = getTabTickets(data).length;
    const visibleCount = getFilteredSortedTickets(data).length;
    summaryEl.textContent = `Showing ${visibleCount} of ${tabTotal} ticket${tabTotal === 1 ? "" : "s"}`;
  }

  function getFilteredSortedTickets(data) {
    const q = agentSearch.value.trim().toLowerCase();
    const status = statusFilter.value;
    const prio = priorityFilter.value;
    const category = categoryFilter.value;
    const assignee = assigneeFilter.value;

    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    const filtered = tickets.filter(t => {
      if (currentTab === "ALL" && t.status === "Resolved") return false;
      if (currentTab === "MINE" && (t.assignedToId !== activeAgentId || t.status === "Resolved")) return false;
      if (currentTab === "UNASSIGNED" && (t.assignedToId !== null || t.status === "Resolved")) return false;
      if (currentTab === "RESOLVED" && t.status !== "Resolved") return false;
      if (status !== "ALL" && t.status !== status) return false;
      if (prio !== "ALL" && t.priority !== prio) return false;
      if (category !== "ALL" && t.category !== category) return false;
      if (assignee === "UNASSIGNED" && t.assignedToId) return false;
      if (assignee !== "ALL" && assignee !== "UNASSIGNED" && t.assignedToId !== assignee) return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.id.toLowerCase().includes(q) && !t.createdByName.toLowerCase().includes(q)) return false;
      return true;
    });

    const sortBy = sortOrderFilter ? sortOrderFilter.value : "priority";
    return [...filtered].sort((a, b) => {
      if (sortBy === "newest" || sortBy === "oldest") {
        const aTime = new Date(a && a.createdAt).getTime();
        const bTime = new Date(b && b.createdAt).getTime();
        const aValid = Number.isFinite(aTime);
        const bValid = Number.isFinite(bTime);
        if (!aValid && !bValid) return 0;
        if (!aValid) return 1;
        if (!bValid) return -1;
        return sortBy === "newest" ? bTime - aTime : aTime - bTime;
      }
      if (sortBy === "title") {
        return String((a && a.title) || "").localeCompare(String((b && b.title) || ""), undefined, { sensitivity: "base" });
      }
      return getPriorityRank(a && a.priority) - getPriorityRank(b && b.priority);
    });
  }

  function bindRowActionHandlers(container, data) {
    container.querySelectorAll("[data-claim]").forEach(btn => {
      btn.addEventListener("click", () => {
        const ticketId = btn.dataset.claim;
        const host = btn.closest("tr, .kanban-card");
        const controls = host ? host.querySelectorAll("button, select") : [btn];
        controls.forEach(el => { el.disabled = true; });
        runAsyncAction(
          `claim:${ticketId}`,
          () => {
            const latestData = load();
            const latestTicket = latestData && Array.isArray(latestData.tickets)
              ? latestData.tickets.find(t => t.id === ticketId)
              : null;
            if (!latestTicket) {
              throw new Error(`Ticket ${ticketId} is no longer available.`);
            }
            if (latestTicket.assignedToId) {
              throw new Error(`${ticketId} is already assigned to ${latestTicket.assignedToName || "another agent"}.`);
            }
            const currentAgent = latestData.users.find(u => u.id === activeAgentId);
            if (!currentAgent) throw new Error("No active agent selected.");
            return updateTicket(ticketId, { assignedToId: activeAgentId, status: "In Progress" }, currentAgent.name);
          },
          {
            onSuccess: () => {
              showActionFeedback(`Claimed ${ticketId} and set to In Progress.`);
              render();
            },
            onError: err => {
              showActionFeedback(err && err.message ? err.message : `Failed to claim ${ticketId}.`, true);
              render();
            }
          }
        );
      });
    });

    container.querySelectorAll("[data-row-status]").forEach(select => {
      select.addEventListener("change", () => {
        const ticketId = select.dataset.rowStatus;
        const newStatus = select.value;
        const host = select.closest("tr, .kanban-card");
        const controls = host ? host.querySelectorAll("button, select") : [select];
        controls.forEach(el => { el.disabled = true; });
        runAsyncAction(
          `status:${ticketId}`,
          () => {
            const currentAgent = data.users.find(u => u.id === activeAgentId);
            return updateTicket(ticketId, { status: newStatus }, currentAgent ? currentAgent.name : "Support Agent");
          },
          {
            onSuccess: () => {
              showActionFeedback(`Updated ${ticketId} status to ${newStatus}.`);
              render();
            },
            onError: () => {
              showActionFeedback(`Failed to update status for ${ticketId}.`, true);
              controls.forEach(el => { el.disabled = false; });
            }
          }
        );
      });
    });

    container.querySelectorAll("[data-work]").forEach(btn => {
      btn.addEventListener("click", () => openWorkModal(btn.dataset.work));
    });
  }

  function hasActiveFilters() {
    return (
      agentSearch.value.trim() !== "" ||
      statusFilter.value !== "ALL" ||
      priorityFilter.value !== "ALL" ||
      categoryFilter.value !== "ALL" ||
      assigneeFilter.value !== "ALL"
    );
  }

  function renderTable(data) {
    const sorted = getFilteredSortedTickets(data);

    const tbody = document.getElementById("agentTableBody");
    if (!sorted.length) {
      const colCount = 3 + Object.values(visibleColumns).filter(Boolean).length;
      const filteredEmpty = hasActiveFilters();
      tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state">${
        filteredEmpty
          ? `No tickets match your current search or filters. <button type="button" class="btn btn-secondary btn-sm" data-empty-reset style="margin-left:0.5rem;">Reset Filters</button>`
          : "No tickets in this queue view."
      }</td></tr>`;
      const resetBtn = tbody.querySelector("[data-empty-reset]");
      if (resetBtn && resetFiltersBtn) {
        resetBtn.addEventListener("click", () => resetFiltersBtn.click());
      }
      updateBulkBar([]);
      return;
    }

    tbody.innerHTML = sorted.map(t => {
      const sla = getSlaState(t, data.slaPolicies);
      return `
        <tr tabindex="0" data-ticket-id="${escapeHtml(t.id)}">
          <td><input type="checkbox" class="ticket-select-cb" data-select-ticket="${escapeHtml(t.id)}" ${selectedTicketIds.has(t.id) ? "checked" : ""} aria-label="Select ${escapeHtml(t.id)}" /></td>
          <td>
            <strong>${escapeHtml(t.id)}</strong>
            <span class="badge ${sla.cls}" data-sla-ticket="${escapeHtml(t.id)}" style="margin-left:4px;">${escapeHtml(sla.text)}</span>
            ${renderRelativeTimestamp(t.createdAt)}
            <br /><span class="muted">${escapeHtml(t.title)}</span>
          </td>
          <td data-col="requester">${escapeHtml(t.createdByName)}</td>
          <td data-col="category">${escapeHtml(t.category)}</td>
          <td data-col="priority"><span class="badge ${priorityBadgeClass(t.priority)}">${escapeHtml(t.priority)}</span></td>
          <td data-col="status"><span class="badge ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
          <td data-col="assignee">${renderAssigneeCell(t)}</td>
          <td>
            <div class="toolbar" style="flex-wrap:wrap; gap:0.35rem;">
              ${!t.assignedToId ? `<button class="btn btn-primary btn-sm" data-claim="${escapeHtml(t.id)}">Claim</button>` : ""}
              <select class="row-status-select" data-row-status="${escapeHtml(t.id)}" aria-label="Status for ${escapeHtml(t.id)}" style="padding:0.25rem 0.4rem; font-size:0.8rem;">
                ${["Open", "In Progress", "Waiting on User", "Resolved"].map(s => `<option value="${s}" ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
              <button class="btn btn-secondary btn-sm" data-work="${escapeHtml(t.id)}">Manage</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    bindRowActionHandlers(tbody, data);
    bindSelectionHandlers(tbody, sorted);
    applyColumnVisibility();
    updateActiveTicketHighlight();
  }

  function applyColumnVisibility() {
    if (!tableWrap) return;
    Object.entries(visibleColumns).forEach(([col, isVisible]) => {
      tableWrap.querySelectorAll(`[data-col="${col}"]`).forEach(cell => {
        cell.style.display = isVisible ? "" : "none";
      });
    });
  }

  function renderKanban(data) {
    if (!kanbanBoard) return;
    const sorted = getFilteredSortedTickets(data);
    const statuses = ["Open", "In Progress", "Waiting on User", "Resolved"];

    kanbanBoard.innerHTML = statuses.map(status => {
      const colTickets = sorted.filter(t => t.status === status);
      return `
        <div class="kanban-column" data-status-col="${escapeHtml(status)}">
          <div class="kanban-column-header">
            <span>${escapeHtml(status)}</span>
            <span class="badge">${colTickets.length}</span>
          </div>
          ${colTickets.length ? colTickets.map(t => {
            const sla = getSlaState(t, data.slaPolicies);
            return `
              <div class="kanban-card" draggable="true" data-ticket-id="${escapeHtml(t.id)}" data-ticket-status="${escapeHtml(t.status)}">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:0.35rem; flex-wrap:wrap;">
                  <label style="display:flex; align-items:center; gap:0.35rem; cursor:pointer;">
                    <input type="checkbox" class="ticket-select-cb" data-select-ticket="${escapeHtml(t.id)}" ${selectedTicketIds.has(t.id) ? "checked" : ""} aria-label="Select ${escapeHtml(t.id)}" />
                    <strong>${escapeHtml(t.id)}</strong>
                  </label>
                  <span class="badge ${sla.cls}" data-sla-ticket="${escapeHtml(t.id)}">${escapeHtml(sla.text)}</span>
                </div>
                <div style="font-size:0.9rem; font-weight:500;">${escapeHtml(t.title)}</div>
                <div class="muted" style="font-size:0.8rem;">${escapeHtml(t.createdByName)} • ${escapeHtml(t.category)}${renderRelativeTimestamp(t.createdAt)}</div>
                <div style="display:flex; gap:0.35rem; flex-wrap:wrap; align-items:center;">
                  <span class="badge ${priorityBadgeClass(t.priority)}">${escapeHtml(t.priority)}</span>
                  ${renderAssigneeCell(t)}
                </div>
                <div class="toolbar" style="flex-wrap:wrap; gap:0.35rem; margin-top:0.2rem;">
                  ${!t.assignedToId ? `<button class="btn btn-primary btn-sm" data-claim="${escapeHtml(t.id)}">Claim</button>` : ""}
                  <select class="row-status-select" data-row-status="${escapeHtml(t.id)}" aria-label="Status for ${escapeHtml(t.id)}" style="padding:0.25rem 0.4rem; font-size:0.8rem;">
                    ${statuses.map(s => `<option value="${s}" ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}
                  </select>
                  <button class="btn btn-secondary btn-sm" data-work="${escapeHtml(t.id)}">Manage</button>
                </div>
              </div>
            `;
          }).join("") : `<div class="kanban-empty">No tickets</div>`}
        </div>
      `;
    }).join("");

    bindRowActionHandlers(kanbanBoard, data);
    bindKanbanDragAndDrop(kanbanBoard, data);
    bindSelectionHandlers(kanbanBoard, sorted);
    updateActiveTicketHighlight();
  }

  function bindKanbanDragAndDrop(board, data) {
    board.querySelectorAll(".kanban-card[draggable='true']").forEach(card => {
      card.addEventListener("dragstart", e => {
        if (isDragUpdating) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData("text/plain", card.dataset.ticketId || "");
        e.dataTransfer.effectAllowed = "move";
        card.classList.add("dragging");
      });

      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
        board.querySelectorAll(".kanban-column.drag-over").forEach(col => col.classList.remove("drag-over"));
      });
    });

    board.querySelectorAll(".kanban-column").forEach(col => {
      col.addEventListener("dragover", e => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        col.classList.add("drag-over");
      });

      col.addEventListener("dragleave", e => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove("drag-over");
        }
      });

      col.addEventListener("drop", e => {
        e.preventDefault();
        col.classList.remove("drag-over");
        if (isDragUpdating) return;

        const ticketId = e.dataTransfer.getData("text/plain");
        const targetStatus = col.dataset.statusCol;
        if (!ticketId || !SUPPORTED_STATUSES.includes(targetStatus)) {
          showActionFeedback("Invalid drop target status.", true);
          return;
        }

        const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
        const ticket = tickets.find(t => t.id === ticketId);
        if (!ticket || ticket.status === targetStatus) return;

        isDragUpdating = true;
        try {
          const currentAgent = data.users.find(u => u.id === activeAgentId);
          const updated = updateTicket(ticketId, { status: targetStatus }, currentAgent ? currentAgent.name : "Support Agent");
          if (!updated) {
            showActionFeedback(`Failed to move ${ticketId} to ${targetStatus}.`, true);
            return;
          }
          showActionFeedback(`Moved ${ticketId} to ${targetStatus}.`);
          render();
        } catch (err) {
          showActionFeedback(`Error moving ${ticketId} to ${targetStatus}.`, true);
        } finally {
          isDragUpdating = false;
        }
      });
    });
  }

  function updateActiveTicketHighlight() {
    document.querySelectorAll("[data-ticket-id]").forEach(el => {
      const isMatch = activeTicketId && el.dataset.ticketId === activeTicketId;
      el.classList.toggle("is-active-ticket", Boolean(isMatch));
      if (isMatch) {
        el.setAttribute("aria-current", "true");
      } else {
        el.removeAttribute("aria-current");
      }
    });
  }

  function getFocusableElements(container) {
    if (!container) return [];
    return Array.from(
      container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter(el => !el.disabled && el.offsetParent !== null);
  }

  function openWorkModal(ticketId) {
    if (workModal && !workModal.classList.contains("open")) {
      lastFocusedBeforeWorkModal = document.activeElement;
    }
    activeTicketId = ticketId;
    updateActiveTicketHighlight();
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    const currentAgent = data.users.find(u => u.id === activeAgentId);
    const agents = data.users.filter(u => u.role === "Support Agent" && u.active);
    if (!ticket) return;

    document.getElementById("workModalTitle").textContent = `${ticket.id} — ${ticket.title}`;
    document.getElementById("workModalBody").innerHTML = `
      <nav class="toolbar" aria-label="Ticket detail sections" style="margin-bottom:0.85rem; flex-wrap:wrap; gap:0.4rem;">
        <button type="button" class="btn btn-secondary btn-sm" data-scroll-section="detailSectionSummary">Summary</button>
        <button type="button" class="btn btn-secondary btn-sm" data-scroll-section="detailSectionActivity">Activity &amp; Notes</button>
        <button type="button" class="btn btn-secondary btn-sm" data-scroll-section="agentCommentForm">Reply</button>
      </nav>
      <div id="detailSectionSummary"></div>
      <p class="muted" style="margin-bottom:0.6rem;">Reported by <strong>${escapeHtml(ticket.createdByName)}</strong> • ${formatTimeAgo(ticket.createdAt)}</p>
      <p style="margin-bottom:1rem;">${escapeHtml(ticket.description)}</p>
      <div class="muted" style="font-size:0.78rem; margin:-0.6rem 0 0.85rem;" aria-label="Description length">${(() => { const s = getDescriptionStats(ticket.description); return `${s.words} word(s) • ${s.chars} character(s)`; })()}</div>

      <div class="form-row">
        <div class="form-group">
          <label for="editStatus">Status</label>
          <select id="editStatus">
            ${["Open", "In Progress", "Waiting on User", "Resolved"].map(s => `<option value="${s}" ${ticket.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="editPriority">Priority</label>
          <select id="editPriority">
            ${["Critical", "High", "Medium", "Low"].map(p => `<option value="${p}" ${ticket.priority === p ? "selected" : ""}>${p}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="form-group">
        <label for="editAssignee">Assign To</label>
        <select id="editAssignee">
          <option value="">Unassigned</option>
          ${agents.map(a => `<option value="${a.id}" ${ticket.assignedToId === a.id ? "selected" : ""}>${escapeHtml(a.name)}</option>`).join("")}
        </select>
      </div>

      <div class="toolbar" style="margin-bottom:1.1rem;">
        <button id="saveTicketChanges" class="btn btn-primary btn-sm">Save Ticket Updates</button>
        <button id="quickResolve" class="btn btn-success btn-sm">Mark Resolved</button>
        <button type="button" id="copyTicketDetails" class="btn btn-secondary btn-sm">Copy Details</button>
        <button type="button" id="detailTextSmaller" class="btn btn-secondary btn-sm" aria-label="Decrease ticket detail text size">A−</button>
        <button type="button" id="detailTextLarger" class="btn btn-secondary btn-sm" aria-label="Increase ticket detail text size">A+</button>
      </div>

      <hr style="border:none; border-top:1px solid var(--border); margin:1rem 0;" />

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
        <h4 style="font-size:0.9rem; margin:0;">Activity &amp; Notes (${ticket.comments.length})</h4>
        <button type="button" class="btn btn-secondary btn-sm" data-toggle-section="activity" aria-expanded="${detailSectionsOpen.activity}" aria-controls="detailSectionActivity">${detailSectionsOpen.activity ? "Collapse" : "Expand"}</button>
      </div>
      <div id="detailSectionActivity" style="margin-bottom:0.85rem; ${detailSectionsOpen.activity ? "" : "display:none;"}">
        ${ticket.comments.length ? ticket.comments.map(c => `
          <div class="comment-item ${c.internal ? "internal" : ""}">
            <div class="comment-meta">
              <strong>${escapeHtml(c.author)} ${c.internal ? "(Internal Note)" : `(${escapeHtml(c.role)})`}</strong>
              <span>${formatTimeAgo(c.createdAt)}</span>
            </div>
            <div>${escapeHtml(c.text)}</div>
          </div>
        `).join("") : `<p class="muted">No comments or notes yet.</p>`}
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
        <h4 style="font-size:0.9rem; margin:0;">Add Reply or Internal Note</h4>
        <button type="button" class="btn btn-secondary btn-sm" data-toggle-section="reply" aria-expanded="${detailSectionsOpen.reply}" aria-controls="agentCommentForm">${detailSectionsOpen.reply ? "Collapse" : "Expand"}</button>
      </div>
      <form id="agentCommentForm" style="${detailSectionsOpen.reply ? "" : "display:none;"}">
        <div class="form-group">
          <label for="cannedSelect">Quick Canned Response</label>
          <select id="cannedSelect">
            <option value="">-- Insert a template --</option>
            ${CANNED_RESPONSES.map((r, i) => `<option value="${i}">${escapeHtml(r)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="kbSearch">Insert Knowledge Base Article</label>
          <input type="text" id="kbSearch" placeholder="Search KB articles by title or category..." style="margin-bottom:0.4rem;" />
          <select id="kbSelect">
            <option value="">-- Select a KB article --</option>
            ${(Array.isArray(data.kbArticles) ? data.kbArticles : []).map(kb => `<option value="${escapeHtml(kb.id)}">${escapeHtml(kb.title)} (${escapeHtml(kb.category)})</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="agentNoteText">Reply or Internal Note</label>
          <textarea id="agentNoteText" rows="3" required placeholder="Type response to employee or internal troubleshooting note..."></textarea>
        </div>
        <div class="toolbar" style="justify-content:space-between;">
          <label style="font-size:0.84rem; display:flex; align-items:center; gap:0.4rem;">
            <input type="checkbox" id="isInternalNote" /> Internal note (hidden from employee)
          </label>
          <button type="submit" class="btn btn-primary btn-sm">Post Update</button>
        </div>
      </form>
    `;

    document.getElementById("saveTicketChanges").addEventListener("click", () => {
      updateTicket(ticket.id, {
        status: document.getElementById("editStatus").value,
        priority: document.getElementById("editPriority").value,
        assignedToId: document.getElementById("editAssignee").value || null
      }, currentAgent.name);
      openWorkModal(ticket.id);
      render();
    });

    document.getElementById("quickResolve").addEventListener("click", () => {
      updateTicket(ticket.id, {
        status: "Resolved",
        assignedToId: ticket.assignedToId || activeAgentId
      }, currentAgent.name);
      openWorkModal(ticket.id);
      render();
    });

    const modalBody = document.getElementById("workModalBody");
    modalBody.style.fontSize = `${detailTextScale}%`;

    modalBody.querySelectorAll("[data-toggle-section]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.toggleSection;
        detailSectionsOpen[key] = !detailSectionsOpen[key];
        const isOpen = detailSectionsOpen[key];
        btn.setAttribute("aria-expanded", String(isOpen));
        btn.textContent = isOpen ? "Collapse" : "Expand";
        const target = key === "activity"
          ? document.getElementById("detailSectionActivity")
          : document.getElementById("agentCommentForm");
        if (target) {
          target.style.display = isOpen ? "" : "none";
        }
      });
    });

    modalBody.querySelectorAll("[data-scroll-section]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.scrollSection);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });

    document.getElementById("detailTextSmaller").addEventListener("click", () => {
      detailTextScale = Math.max(85, detailTextScale - 10);
      modalBody.style.fontSize = `${detailTextScale}%`;
    });

    document.getElementById("detailTextLarger").addEventListener("click", () => {
      detailTextScale = Math.min(130, detailTextScale + 10);
      modalBody.style.fontSize = `${detailTextScale}%`;
    });

    document.getElementById("copyTicketDetails").addEventListener("click", async () => {
      const summary = [
        `ID: ${ticket.id}`,
        `Title: ${ticket.title}`,
        `Requester: ${ticket.createdByName}`,
        `Category: ${ticket.category}`,
        `Priority: ${ticket.priority}`,
        `Status: ${ticket.status}`,
        `Assignee: ${ticket.assignedToName || "Unassigned"}`,
        `Created: ${ticket.createdAt}`,
        `Description: ${ticket.description}`
      ].join("\n");

      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(summary);
        } else {
          const ta = document.createElement("textarea");
          ta.value = summary;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          document.body.removeChild(ta);
          if (!ok) throw new Error("Copy failed");
        }
        showActionFeedback(`Copied details for ${ticket.id} to clipboard.`);
      } catch (err) {
        showActionFeedback(`Failed to copy details for ${ticket.id}.`, true);
      }
    });

    document.getElementById("cannedSelect").addEventListener("change", e => {
      if (e.target.value === "") return;
      const template = CANNED_RESPONSES[Number(e.target.value)];
      if (!template) return;
      const noteEl = document.getElementById("agentNoteText");
      if (noteEl.value.trim()) {
        if (window.confirm("Replace existing reply text with the selected template? Click Cancel to append instead.")) {
          noteEl.value = template;
        } else {
          noteEl.value = `${noteEl.value.trimEnd()}\n\n${template}`;
        }
      } else {
        noteEl.value = template;
      }
      noteEl.focus();
    });

    const kbArticles = Array.isArray(data.kbArticles) ? data.kbArticles : [];
    const kbSearchEl = document.getElementById("kbSearch");
    const kbSelectEl = document.getElementById("kbSelect");

    kbSearchEl.addEventListener("input", () => {
      const q = kbSearchEl.value.trim().toLowerCase();
      const matches = kbArticles.filter(kb =>
        !q ||
        (kb.title && kb.title.toLowerCase().includes(q)) ||
        (kb.category && kb.category.toLowerCase().includes(q)) ||
        (kb.solution && kb.solution.toLowerCase().includes(q))
      );
      kbSelectEl.innerHTML = matches.length
        ? `<option value="">-- Select a KB article --</option>` +
          matches.map(kb => `<option value="${escapeHtml(kb.id)}">${escapeHtml(kb.title)} (${escapeHtml(kb.category)})</option>`).join("")
        : `<option value="">-- No matching articles --</option>`;
    });

    kbSelectEl.addEventListener("change", () => {
      if (!kbSelectEl.value) return;
      const article = kbArticles.find(kb => kb.id === kbSelectEl.value);
      if (!article) return;
      const snippetParts = [`KB: ${article.title}`];
      if (article.url) snippetParts.push(article.url);
      else if (article.solution) snippetParts.push(article.solution);
      const snippet = snippetParts.join("\n");

      const noteEl = document.getElementById("agentNoteText");
      if (noteEl.value.trim()) {
        noteEl.value = `${noteEl.value.trimEnd()}\n\n${snippet}`;
      } else {
        noteEl.value = snippet;
      }
      kbSelectEl.value = "";
      noteEl.focus();
    });

    document.getElementById("agentCommentForm").addEventListener("submit", e => {
      e.preventDefault();
      addComment(ticket.id, {
        author: currentAgent.name,
        role: currentAgent.role,
        text: document.getElementById("agentNoteText").value,
        internal: document.getElementById("isInternalNote").checked
      });
      openWorkModal(ticket.id);
      render();
    });

    workModal.classList.add("open");
    updateDetailReadingProgress();
    const firstFocusable = document.getElementById("closeWorkModal") || getFocusableElements(workModalDialog)[0];
    if (firstFocusable && typeof firstFocusable.focus === "function") {
      firstFocusable.focus();
    }
  }

  function updateDetailReadingProgress() {
    const progressWrap = document.getElementById("detailReadingProgress");
    const progressBar = document.getElementById("detailReadingProgressBar");
    const bodyEl = document.getElementById("workModalBody");
    if (!progressWrap || !progressBar || !bodyEl) return;

    const maxScroll = bodyEl.scrollHeight - bodyEl.clientHeight;
    if (maxScroll <= 0) {
      progressWrap.style.display = "none";
      progressWrap.setAttribute("aria-valuenow", "0");
      progressBar.style.width = "0%";
      return;
    }

    const pct = Math.min(100, Math.max(0, Math.round((bodyEl.scrollTop / maxScroll) * 100)));
    progressWrap.style.display = "block";
    progressWrap.setAttribute("aria-valuenow", String(pct));
    progressBar.style.width = `${pct}%`;

    const scrollTopBtn = document.getElementById("detailScrollTopBtn");
    if (scrollTopBtn) {
      scrollTopBtn.style.display = bodyEl.scrollTop > 120 ? "inline-flex" : "none";
    }
  }

  function renderTabCounts(data) {
    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    const counts = {
      ALL: tickets.filter(t => t.status !== "Resolved").length,
      MINE: tickets.filter(t => t.assignedToId === activeAgentId && t.status !== "Resolved").length,
      UNASSIGNED: tickets.filter(t => !t.assignedToId && t.status !== "Resolved").length,
      RESOLVED: tickets.filter(t => t.status === "Resolved").length
    };

    Object.entries(counts).forEach(([tab, count]) => {
      const badge = document.querySelector(`[data-tab-count="${tab}"]`);
      if (badge) {
        badge.textContent = String(count);
      }
    });
  }

  function renderActiveFilterChips(data) {
    const container = document.getElementById("activeFilterChips");
    if (!container) return;

    const chips = [];
    const q = agentSearch.value.trim();
    if (q) chips.push({ key: "search", label: `Search: "${q}"` });
    if (statusFilter.value !== "ALL") chips.push({ key: "status", label: `Status: ${statusFilter.value}` });
    if (priorityFilter.value !== "ALL") chips.push({ key: "priority", label: `Priority: ${priorityFilter.value}` });
    if (categoryFilter.value !== "ALL") chips.push({ key: "category", label: `Category: ${categoryFilter.value}` });
    if (assigneeFilter.value !== "ALL") {
      let assigneeLabel = "Unassigned";
      if (assigneeFilter.value !== "UNASSIGNED") {
        const agent = (Array.isArray(data && data.users) ? data.users : []).find(u => u.id === assigneeFilter.value);
        assigneeLabel = agent ? agent.name : assigneeFilter.value;
      }
      chips.push({ key: "assignee", label: `Assignee: ${assigneeLabel}` });
    }

    if (!chips.length) {
      container.style.display = "none";
      container.innerHTML = "";
      return;
    }

    container.style.display = "flex";
    container.innerHTML = chips
      .map(c => `<button type="button" class="btn btn-secondary btn-sm" data-clear-filter="${c.key}" aria-label="Remove ${escapeHtml(c.label)} filter">${escapeHtml(c.label)} ✕</button>`)
      .join("");

    container.querySelectorAll("[data-clear-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.clearFilter;
        if (key === "search") agentSearch.value = "";
        else if (key === "status") statusFilter.value = "ALL";
        else if (key === "priority") priorityFilter.value = "ALL";
        else if (key === "category") categoryFilter.value = "ALL";
        else if (key === "assignee") assigneeFilter.value = "ALL";
        render();
      });
    });
  }

  function render() {
    const data = load();
    renderAgentSelect(data);
    renderKpis(data);
    renderTabCounts(data);
    renderFilterOptions(data);
    renderActiveFilterChips(data);
    renderQueueResultSummary(data);
    if (currentView === "kanban") {
      if (tableWrap) tableWrap.style.display = "none";
      if (kanbanBoard) kanbanBoard.style.display = "grid";
      renderKanban(data);
    } else {
      if (tableWrap) tableWrap.style.display = "";
      if (kanbanBoard) kanbanBoard.style.display = "none";
      renderTable(data);
    }
  }

  if (selectAllTickets) {
    selectAllTickets.addEventListener("change", () => {
      const visibleTickets = getFilteredSortedTickets(load());
      if (selectAllTickets.checked) {
        visibleTickets.forEach(t => selectedTicketIds.add(t.id));
      } else {
        visibleTickets.forEach(t => selectedTicketIds.delete(t.id));
      }
      render();
    });
  }

  if (clearBulkSelectionBtn) {
    clearBulkSelectionBtn.addEventListener("click", () => {
      selectedTicketIds.clear();
      render();
    });
  }

  if (applyBulkActionBtn) {
    applyBulkActionBtn.addEventListener("click", () => {
      if (isBulkUpdating || selectedTicketIds.size === 0) return;
      const newStatus = bulkStatusSelect ? bulkStatusSelect.value : "";
      const newAssignee = bulkAssigneeSelect ? bulkAssigneeSelect.value : "";
      if (!newStatus && !newAssignee) {
        showActionFeedback("Select a status or assignee to apply.", true);
        return;
      }

      const ids = Array.from(selectedTicketIds);
      if (ids.length > 1 && !window.confirm(`Apply bulk update to ${ids.length} selected tickets?`)) {
        return;
      }

      const patch = {};
      if (newStatus) patch.status = newStatus;
      if (newAssignee === "UNASSIGNED") patch.assignedToId = null;
      else if (newAssignee) patch.assignedToId = newAssignee;

      isBulkUpdating = true;
      applyBulkActionBtn.disabled = true;
      const data = load();
      const currentAgent = data.users.find(u => u.id === activeAgentId);
      const actorName = currentAgent ? currentAgent.name : "Support Agent";

      let succeeded = 0;
      let failed = 0;
      ids.forEach(id => {
        try {
          const updated = updateTicket(id, patch, actorName);
          if (updated) succeeded += 1;
          else failed += 1;
        } catch (err) {
          failed += 1;
        }
      });

      selectedTicketIds.clear();
      if (bulkStatusSelect) bulkStatusSelect.value = "";
      if (bulkAssigneeSelect) bulkAssigneeSelect.value = "";
      isBulkUpdating = false;
      applyBulkActionBtn.disabled = false;
      render();

      if (failed > 0 && succeeded === 0) {
        showActionFeedback(`Bulk update failed for all ${failed} ticket(s).`, true);
      } else if (failed > 0) {
        showActionFeedback(`Updated ${succeeded} ticket(s); ${failed} failed.`, true);
      } else {
        showActionFeedback(`Updated ${succeeded} ticket(s).`);
      }
    });
  }

  function escapeCsvValue(val) {
    const str = val == null ? "" : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportVisibleQueueCsv() {
    const tickets = getFilteredSortedTickets(load());
    if (!tickets.length) {
      showActionFeedback("No tickets in the current view to export.", true);
      return;
    }

    const headers = ["Ticket ID", "Title", "Requester", "Category", "Priority", "Status", "Assignee", "Created At"];
    const rows = tickets.map(t => [
      t.id,
      t.title,
      t.createdByName,
      t.category,
      t.priority,
      t.status,
      t.assignedToName || "Unassigned",
      t.createdAt
    ]);

    const csv = [headers, ...rows]
      .map(row => row.map(escapeCsvValue).join(","))
      .join("\r\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateTag = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `agent-queue-${dateTag}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showActionFeedback(`Exported ${tickets.length} ticket(s) to CSV.`);
  }

  const printQueueBtn = document.getElementById("printQueueBtn");
  if (printQueueBtn) {
    printQueueBtn.addEventListener("click", () => window.print());
  }
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  if (exportCsvBtn) {
    exportCsvBtn.addEventListener("click", exportVisibleQueueCsv);
  }

  document.querySelectorAll("#columnToggle [data-col-toggle]").forEach(cb => {
    cb.addEventListener("change", () => {
      const col = cb.dataset.colToggle;
      if (Object.prototype.hasOwnProperty.call(visibleColumns, col)) {
        visibleColumns[col] = cb.checked;
        applyColumnVisibility();
      }
    });
  });

  document.querySelectorAll("#densityToggle [data-density]").forEach(btn => {
    btn.addEventListener("click", () => {
      currentDensity = btn.dataset.density;
      document.querySelectorAll("#densityToggle [data-density]").forEach(b => {
        b.className = b.dataset.density === currentDensity ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
      });
      if (queueCard) {
        queueCard.classList.toggle("queue-compact", currentDensity === "compact");
      }
    });
  });

  document.querySelectorAll("#viewToggle [data-view]").forEach(btn => {
    btn.addEventListener("click", () => {
      currentView = btn.dataset.view;
      document.querySelectorAll("#viewToggle [data-view]").forEach(b => {
        b.className = b.dataset.view === currentView ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
      });
      render();
    });
  });

  document.querySelectorAll("#queueTabs .tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#queueTabs .tab-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentTab = btn.dataset.tab;
      render();
    });
  });

  agentSelect.addEventListener("change", () => {
    activeAgentId = agentSelect.value;
    render();
  });
  const agentTableBody = document.getElementById("agentTableBody");
  if (agentTableBody) {
    agentTableBody.addEventListener("keydown", e => {
      const tag = e.target && e.target.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        tag === "A" ||
        (e.target && e.target.isContentEditable)
      ) {
        return;
      }

      const row = e.target.closest("tr[data-ticket-id]");
      if (!row) return;
      const rows = Array.from(agentTableBody.querySelectorAll("tr[data-ticket-id]"));
      if (!rows.length) return;
      const idx = rows.indexOf(row);
      if (idx === -1) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        rows[Math.min(idx + 1, rows.length - 1)].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        rows[Math.max(idx - 1, 0)].focus();
      } else if (e.key === "Enter" && e.target === row) {
        e.preventDefault();
        openWorkModal(row.dataset.ticketId);
      }
    });
  }

  agentSearch.addEventListener("input", render);
  agentSearch.addEventListener("keydown", e => {
    if (e.key === "Escape" && agentSearch.value !== "") {
      agentSearch.value = "";
      render();
    }
  });
  function closeWorkModalDialog() {
    activeTicketId = null;
    updateActiveTicketHighlight();
    setReadingMode(false);
    setModalFullscreen(false);
    workModal.classList.remove("open");
    if (lastFocusedBeforeWorkModal && document.contains(lastFocusedBeforeWorkModal) && typeof lastFocusedBeforeWorkModal.focus === "function") {
      lastFocusedBeforeWorkModal.focus();
    }
    lastFocusedBeforeWorkModal = null;
  }

  if (workModal) {
    workModal.addEventListener("keydown", e => {
      if (e.key !== "Tab" || !workModal.classList.contains("open")) return;
      const focusable = getFocusableElements(workModalDialog);
      if (!focusable.length) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  document.addEventListener("keydown", e => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    const tag = active && active.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (active && active.isContentEditable)) {
      return;
    }
    e.preventDefault();
    agentSearch.focus();
  });
  statusFilter.addEventListener("change", render);
  priorityFilter.addEventListener("change", render);
  categoryFilter.addEventListener("change", render);
  assigneeFilter.addEventListener("change", render);
  if (sortOrderFilter) {
    sortOrderFilter.addEventListener("change", render);
  }
  resetFiltersBtn.addEventListener("click", () => {
    agentSearch.value = "";
    statusFilter.value = "ALL";
    priorityFilter.value = "ALL";
    categoryFilter.value = "ALL";
    assigneeFilter.value = "ALL";
    render();
  });
  const toggleModalFullscreenBtn = document.getElementById("toggleModalFullscreen");
  const workModalDialog = workModal ? workModal.querySelector(".modal") : null;

  function setModalFullscreen(expanded) {
    if (!workModalDialog || !toggleModalFullscreenBtn) return;
    workModalDialog.classList.toggle("modal-fullscreen", expanded);
    toggleModalFullscreenBtn.textContent = expanded ? "Exit Full Screen" : "Expand";
    toggleModalFullscreenBtn.setAttribute(
      "aria-label",
      expanded ? "Exit full screen ticket details" : "Expand ticket details to full screen"
    );
  }

  const workModalBodyEl = document.getElementById("workModalBody");
  if (workModalBodyEl) {
    workModalBodyEl.addEventListener("scroll", updateDetailReadingProgress);
  }
  window.addEventListener("resize", () => {
    if (workModal && workModal.classList.contains("open")) {
      updateDetailReadingProgress();
    }
  });

  const detailScrollTopBtn = document.getElementById("detailScrollTopBtn");
  if (detailScrollTopBtn && workModalBodyEl) {
    detailScrollTopBtn.addEventListener("click", () => {
      const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      workModalBodyEl.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
    });
  }

  const printTicketDetailsBtn = document.getElementById("printTicketDetails");
  if (printTicketDetailsBtn) {
    printTicketDetailsBtn.addEventListener("click", () => {
      document.body.classList.add("printing-ticket");
      const cleanup = () => {
        document.body.classList.remove("printing-ticket");
        window.removeEventListener("afterprint", cleanup);
      };
      window.addEventListener("afterprint", cleanup);
      window.print();
      setTimeout(cleanup, 500);
    });
  }

  if (toggleModalFullscreenBtn) {
    toggleModalFullscreenBtn.addEventListener("click", () => {
      const isExpanded = workModalDialog && workModalDialog.classList.contains("modal-fullscreen");
      setModalFullscreen(!isExpanded);
    });
  }

  document.getElementById("closeWorkModal").addEventListener("click", () => {
    setModalFullscreen(false);
    workModal.classList.remove("open");
  });

  const shortcutsModal = document.getElementById("shortcutsModal");
  const shortcutsHelpBtn = document.getElementById("shortcutsHelpBtn");
  const closeShortcutsModal = document.getElementById("closeShortcutsModal");

  if (shortcutsHelpBtn && shortcutsModal) {
    shortcutsHelpBtn.addEventListener("click", () => {
      shortcutsModal.classList.add("open");
    });
  }

  if (closeShortcutsModal && shortcutsModal) {
    closeShortcutsModal.addEventListener("click", () => {
      shortcutsModal.classList.remove("open");
    });
  }

  function closeWorkModalDialog() {
    activeTicketId = null;
    updateActiveTicketHighlight();
    setReadingMode(false);
    setModalFullscreen(false);
    workModal.classList.remove("open");
    if (lastFocusedBeforeWorkModal && document.contains(lastFocusedBeforeWorkModal) && typeof lastFocusedBeforeWorkModal.focus === "function") {
      lastFocusedBeforeWorkModal.focus();
    }
    lastFocusedBeforeWorkModal = null;
  }

  if (workModal) {
    workModal.addEventListener("keydown", e => {
      if (e.key !== "Tab" || !workModal.classList.contains("open")) return;
      const focusable = getFocusableElements(workModalDialog);
      if (!focusable.length) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && shortcutsModal && shortcutsModal.classList.contains("open")) {
      e.preventDefault();
      shortcutsModal.classList.remove("open");
      return;
    }
    if (e.key !== "Escape" || !workModal || !workModal.classList.contains("open")) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) {
      return;
    }
    e.preventDefault();
    closeWorkModalDialog();
  });
  let lastCrossTabAlertAt = 0;
  window.addEventListener("storage", e => {
    if (e && e.key && e.key !== "it_helpdesk_system_v1") return;
    render();
    const now = Date.now();
    if (now - lastCrossTabAlertAt > 1500) {
      lastCrossTabAlertAt = now;
      showActionFeedback("Ticket data updated in another tab. Queue refreshed.");
    }
  });

  render();
  setInterval(updateSlaCountdowns, 30000);
})();