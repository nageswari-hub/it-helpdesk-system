(function () {
  const {
    load,
    patch,
    statusBadgeClass,
    priorityBadgeClass,
    formatTimeAgo,
    escapeHtml
  } = window.HelpdeskStore;
  const Service = window.AgentService;

  const PERSONAL_SNIPPETS_KEY = "agent_personal_snippets_v1";
  const DEFAULT_CANNED = [
    "We have reviewed your issue and are investigating it now.",
    "Could you please restart your system and confirm if the issue persists?",
    "This has been resolved. Please verify and rate your support experience."
  ];
  const PRIORITY_RANK = { Critical: 0, Urgent: 0, High: 1, Medium: 2, Low: 3 };
  const UNKNOWN_PRIORITY_RANK = Number.MAX_SAFE_INTEGER;
  const SUPPORTED_STATUSES = ["Open", "In Progress", "Waiting on User", "Resolved"];

  function getPriorityRank(priority) {
    return Object.prototype.hasOwnProperty.call(PRIORITY_RANK, priority)
      ? PRIORITY_RANK[priority]
      : UNKNOWN_PRIORITY_RANK;
  }

  function safeImageDataUrl(url) {
    if (typeof url !== "string") return "";
    const trimmed = url.trim();
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed) ? trimmed : "";
  }

  function getDescriptionStats(text) {
    const raw = typeof text === "string" ? text : "";
    const trimmed = raw.trim();
    return {
      words: trimmed ? trimmed.split(/\s+/).length : 0,
      chars: Array.from(raw).length
    };
  }

  function renderRelativeTimestamp(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "";
    const exact = date.toLocaleString();
    return `<span class="muted" style="font-size:0.78rem; margin-left:4px;" title="${escapeHtml(exact)}" aria-label="Created ${escapeHtml(exact)}">• ${escapeHtml(formatTimeAgo(iso))}</span>`;
  }

  function getSlaState(ticket, policies, nowMs = Date.now()) {
    if (!ticket || ticket.status === "Resolved" || ticket.status === "Closed") {
      return { text: "SLA Met", cls: "badge-resolved", breached: false, remainingMs: 0 };
    }
    const rule = policies && policies[ticket.priority];
    const createdMs = new Date(ticket.createdAt).getTime();
    if (!rule || !Number.isFinite(createdMs) || !Number.isFinite(rule.resolutionHours)) {
      return { text: "SLA N/A", cls: "prio-low", breached: false, remainingMs: null };
    }

    const deadlineMs = createdMs + rule.resolutionHours * 3600000;
    const remainingMs = deadlineMs - nowMs;
    if (remainingMs <= 0) {
      return { text: "SLA Breached", cls: "prio-critical", breached: true, remainingMs };
    }
    const totalMins = Math.ceil(remainingMs / 60000);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    const label = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    return {
      text: `SLA ${label}`,
      cls: totalMins <= 60 ? "prio-high" : "badge-resolved",
      breached: false,
      remainingMs
    };
  }

  function filterAndSortTickets(tickets, options) {
    const {
      tab = "ALL",
      activeAgentId = "u3",
      search = "",
      status = "ALL",
      priority = "ALL",
      category = "ALL",
      assignee = "ALL",
      preset = "NONE",
      sortBy = "priority",
      nowMs = Date.now()
    } = options || {};
    const q = String(search).trim().toLowerCase();
    const list = Array.isArray(tickets) ? tickets : [];

    const filtered = list.filter(t => {
      if (tab === "ALL" && t.status === "Resolved") return false;
      if (tab === "MINE" && (t.assignedToId !== activeAgentId || t.status === "Resolved")) return false;
      if (tab === "UNASSIGNED" && (t.assignedToId !== null || t.status === "Resolved")) return false;
      if (tab === "RESOLVED" && t.status !== "Resolved") return false;
      if (status !== "ALL" && t.status !== status) return false;
      if (priority !== "ALL" && t.priority !== priority) return false;
      if (category !== "ALL" && t.category !== category) return false;
      if (assignee === "UNASSIGNED" && t.assignedToId) return false;
      if (assignee !== "ALL" && assignee !== "UNASSIGNED" && t.assignedToId !== assignee) return false;
      if (preset === "MY_CRITICALS") {
        if (t.assignedToId !== activeAgentId || t.priority !== "Critical" || t.status === "Resolved") return false;
      } else if (preset === "STALE_24H") {
        const ageMs = nowMs - new Date(t.updatedAt || t.createdAt).getTime();
        if (t.status === "Resolved" || !Number.isFinite(ageMs) || ageMs < 24 * 3600000) return false;
      }
      if (q) {
        const hay = `${t.id || ""} ${t.title || ""} ${t.createdByName || ""} ${t.category || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a && a.createdAt).getTime();
      const bTime = new Date(b && b.createdAt).getTime();
      const aValid = Number.isFinite(aTime);
      const bValid = Number.isFinite(bTime);
      if (sortBy === "newest" || sortBy === "oldest") {
        if (!aValid && !bValid) return 0;
        if (!aValid) return 1;
        if (!bValid) return -1;
        return sortBy === "newest" ? bTime - aTime : aTime - bTime;
      }
      if (sortBy === "title") {
        return String((a && a.title) || "").localeCompare(String((b && b.title) || ""), undefined, { sensitivity: "base" });
      }
      // PR #03: Priority severity first, then oldest SLA creation time
      const rankDiff = getPriorityRank(a && a.priority) - getPriorityRank(b && b.priority);
      if (rankDiff !== 0) return rankDiff;
      if (!aValid && !bValid) return 0;
      if (!aValid) return 1;
      if (!bValid) return -1;
      return aTime - bTime;
    });
  }

  function computeTabCounts(tickets, activeAgentId) {
    const list = Array.isArray(tickets) ? tickets : [];
    return {
      ALL: list.filter(t => t.status !== "Resolved").length,
      MINE: list.filter(t => t.assignedToId === activeAgentId && t.status !== "Resolved").length,
      UNASSIGNED: list.filter(t => !t.assignedToId && t.status !== "Resolved").length,
      RESOLVED: list.filter(t => t.status === "Resolved").length
    };
  }

  function getTicketAuditEvents(auditLogs, ticketId) {
    if (!Array.isArray(auditLogs) || !ticketId) return [];
    return auditLogs.filter(entry => entry && String(entry.action || "").includes(ticketId));
  }

  function loadPersonalSnippets() {
    try {
      const raw = localStorage.getItem(PERSONAL_SNIPPETS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(s => typeof s === "string" && s.trim()) : [];
    } catch {
      return [];
    }
  }

  function savePersonalSnippets(list) {
    try {
      localStorage.setItem(PERSONAL_SNIPPETS_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getGlobalCanned(data) {
    return Array.isArray(data && data.cannedResponses) && data.cannedResponses.length
      ? data.cannedResponses
      : DEFAULT_CANNED;
  }

  // Expose pure helpers for tests (PR #25 / #26)
  window.AgentDashboardHelpers = {
    getPriorityRank,
    getSlaState,
    filterAndSortTickets,
    computeTabCounts,
    getTicketAuditEvents,
    safeImageDataUrl
  };

  if (!document.getElementById("agentTableBody")) {
    return;
  }

  // UI state
  let activeAgentId = "u3";
  let activeTicketId = null;
  let lastFocusedBeforeWorkModal = null;
  let currentTab = "ALL";
  let currentView = "table";
  let currentDensity = "comfortable";
  let currentPreset = "NONE";
  let currentPage = 1;
  let pageSize = 25;
  let detailTextScale = 100;
  let modalActivityTab = "comments";
  let replyModeInternal = false;
  let editingSnippet = null; // { scope: "global" | "personal", index: number }
  let pendingResolve = null; // { ticketId, extraUpdates }
  const detailSectionsOpen = { activity: true, reply: true };
  const visibleColumns = { requester: true, category: true, priority: true, status: true, assignee: true };
  let isDragUpdating = false;
  let isBulkUpdating = false;
  const selectedTicketIds = new Set();
  const pendingActions = new Set();
  let knownTicketIds = new Set();
  let searchDebounceTimer = null;

  // DOM references
  const agentSelect = document.getElementById("agentSelect");
  const agentAvailabilitySelect = document.getElementById("agentAvailabilitySelect");
  const availabilityBadge = document.getElementById("availabilityBadge");
  const manageCannedBtn = document.getElementById("manageCannedBtn");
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
  const bulkClaimBtn = document.getElementById("bulkClaimBtn");
  const bulkStatusSelect = document.getElementById("bulkStatusSelect");
  const bulkAssigneeSelect = document.getElementById("bulkAssigneeSelect");
  const applyBulkActionBtn = document.getElementById("applyBulkActionBtn");
  const clearBulkSelectionBtn = document.getElementById("clearBulkSelectionBtn");
  const selectAllTickets = document.getElementById("selectAllTickets");
  const pageSizeSelect = document.getElementById("pageSizeSelect");
  const prevPageBtn = document.getElementById("prevPageBtn");
  const nextPageBtn = document.getElementById("nextPageBtn");
  const pageIndicator = document.getElementById("pageIndicator");
  const tableWrap = document.querySelector(".table-wrap");
  const queueCard = tableWrap ? tableWrap.closest(".card") : null;
  const kanbanBoard = document.getElementById("agentKanbanBoard");
  const workModal = document.getElementById("workModal");
  const workModalDialog = workModal ? workModal.querySelector(".modal") : null;
  const toggleReadingModeBtn = document.getElementById("toggleReadingMode");
  const toggleModalFullscreenBtn = document.getElementById("toggleModalFullscreen");
  const shortcutsModal = document.getElementById("shortcutsModal");
  const shortcutsHelpBtn = document.getElementById("shortcutsHelpBtn");
  const closeShortcutsModal = document.getElementById("closeShortcutsModal");
  const cannedModal = document.getElementById("cannedModal");
  const closeCannedModal = document.getElementById("closeCannedModal");
  const resolveModal = document.getElementById("resolveModal");
  const closeResolveModal = document.getElementById("closeResolveModal");
  const cancelResolveBtn = document.getElementById("cancelResolveBtn");
  const resolveForm = document.getElementById("resolveForm");
  const toastContainer = document.getElementById("agentToastContainer");

  function showToast(message, variant = "info", durationMs = 4000) {
    if (!toastContainer) return;
    const el = document.createElement("div");
    el.className = `toast-banner ${variant === "error" ? "toast-error" : variant === "alert" ? "toast-alert" : variant === "success" ? "toast-success" : ""}`;
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, durationMs);
  }

  let feedbackTimer = null;
  function showActionFeedback(message, isError = false) {
    if (queueActionFeedback) {
      queueActionFeedback.textContent = message;
      queueActionFeedback.style.display = "block";
      queueActionFeedback.style.color = isError ? "var(--danger, #dc2626)" : "var(--success, #16a34a)";
      if (feedbackTimer) clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => {
        queueActionFeedback.style.display = "none";
      }, 3500);
    }
    showToast(message, isError ? "error" : "success", 3200);
  }

  async function runAsyncAction(key, actionFn, { onSuccess, onError } = {}) {
    if (pendingActions.has(key)) return;
    pendingActions.add(key);
    try {
      const result = await Promise.resolve().then(actionFn);
      if (!result) {
        throw new Error("Operation returned no result.");
      }
      if (onSuccess) onSuccess(result);
    } catch (err) {
      if (onError) onError(err);
      else showActionFeedback(err && err.message ? err.message : "Operation failed.", true);
    } finally {
      pendingActions.delete(key);
    }
  }

  function updateSlaCountdowns() {
    const data = load();
    const byId = new Map((data.tickets || []).map(t => [t.id, t]));
    document.querySelectorAll("[data-sla-ticket]").forEach(el => {
      const ticket = byId.get(el.dataset.slaTicket);
      if (!ticket) return;
      const sla = getSlaState(ticket, data.slaPolicies);
      el.textContent = sla.text;
      el.className = `badge ${sla.cls}`;
    });
  }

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

  function renderAvailabilityBadge(state) {
    const val = state === "Busy" || state === "Away" ? state : "Online";
    if (agentAvailabilitySelect) agentAvailabilitySelect.value = val;
    if (availabilityBadge) {
      availabilityBadge.textContent = val;
      availabilityBadge.className = `badge ${
        val === "Busy" ? "badge-avail-busy" : val === "Away" ? "badge-avail-away" : "badge-avail-online"
      }`;
    }
  }

  function renderAgentSelect(data) {
    const agents = data.users.filter(u => u.role === "Support Agent" && u.active);
    if (!agents.find(a => a.id === activeAgentId) && agents.length) {
      activeAgentId = agents[0].id;
    }
    agentSelect.innerHTML = agents
      .map(a => `<option value="${escapeHtml(a.id)}" ${a.id === activeAgentId ? "selected" : ""}>${escapeHtml(a.name)} (${escapeHtml(a.department)})</option>`)
      .join("");
    const current = agents.find(a => a.id === activeAgentId);
    renderAvailabilityBadge(current && current.availability ? current.availability : "Online");
  }

  function getCurrentAgentName(data) {
    const agent = (data.users || []).find(u => u.id === activeAgentId);
    return agent ? agent.name : "Support Agent";
  }

  function renderKpis(data) {
    const tickets = data.tickets || [];
    const mine = tickets.filter(t => t.assignedToId === activeAgentId && t.status !== "Resolved").length;
    const unassigned = tickets.filter(t => !t.assignedToId && t.status !== "Resolved").length;
    const urgent = tickets.filter(t => (t.priority === "Critical" || t.priority === "High") && t.status !== "Resolved").length;
    const resolved = tickets.filter(t => t.status === "Resolved").length;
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
    categoryFilter.innerHTML = `<option value="ALL">All Categories</option>` +
      categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    categoryFilter.value = categories.includes(currentCategory) ? currentCategory : "ALL";

    const agents = (data.users || []).filter(u => u.role === "Support Agent" && u.active);
    const currentAssignee = assigneeFilter.value || "ALL";
    assigneeFilter.innerHTML = `<option value="ALL">All Assignees</option><option value="UNASSIGNED">Unassigned</option>` +
      agents.map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join("");
    const validAssignees = new Set(["ALL", "UNASSIGNED", ...agents.map(a => a.id)]);
    assigneeFilter.value = validAssignees.has(currentAssignee) ? currentAssignee : "ALL";

    if (bulkAssigneeSelect) {
      const curBulk = bulkAssigneeSelect.value || "";
      bulkAssigneeSelect.innerHTML = `<option value="">-- Assign To --</option><option value="UNASSIGNED">Unassigned</option>` +
        agents.map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join("");
      bulkAssigneeSelect.value = curBulk;
    }
  }

  function getFilteredSortedTickets(data) {
    return filterAndSortTickets(data.tickets, {
      tab: currentTab,
      activeAgentId,
      search: agentSearch.value,
      status: statusFilter.value,
      priority: priorityFilter.value,
      category: categoryFilter.value,
      assignee: assigneeFilter.value,
      preset: currentPreset,
      sortBy: sortOrderFilter ? sortOrderFilter.value : "priority"
    });
  }

  function getPagedTickets(sorted) {
    const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;
    const start = (currentPage - 1) * pageSize;
    return {
      pageItems: sorted.slice(start, start + pageSize),
      totalPages,
      start,
      end: Math.min(sorted.length, start + pageSize)
    };
  }

  function updatePaginationUi(totalCount, pageInfo) {
    if (pageIndicator) {
      pageIndicator.textContent = totalCount
        ? `Page ${currentPage} of ${pageInfo.totalPages} (${pageInfo.start + 1}–${pageInfo.end} of ${totalCount})`
        : "Page 1 of 1";
    }
    if (prevPageBtn) prevPageBtn.disabled = currentPage <= 1;
    if (nextPageBtn) nextPageBtn.disabled = currentPage >= pageInfo.totalPages;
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
        if (cb.checked) selectedTicketIds.add(cb.dataset.selectTicket);
        else selectedTicketIds.delete(cb.dataset.selectTicket);
        updateBulkBar(visibleTickets);
      });
    });
    updateBulkBar(visibleTickets);
  }

  function hasActiveFilters() {
    return (
      agentSearch.value.trim() !== "" ||
      statusFilter.value !== "ALL" ||
      priorityFilter.value !== "ALL" ||
      categoryFilter.value !== "ALL" ||
      assigneeFilter.value !== "ALL" ||
      currentPreset !== "NONE"
    );
  }

  function openResolvePrompt(ticketId, extraUpdates = {}) {
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    if (!ticket) return;
    pendingResolve = { ticketId, extraUpdates };
    const labelEl = document.getElementById("resolveModalTicketLabel");
    const inputEl = document.getElementById("resolutionSummaryInput");
    if (labelEl) labelEl.textContent = `${ticket.id} — ${ticket.title}`;
    if (inputEl) inputEl.value = ticket.resolutionSummary || "";
    if (resolveModal) {
      resolveModal.classList.add("open");
      if (inputEl) inputEl.focus();
    }
  }

  function closeResolveDialog() {
    pendingResolve = null;
    if (resolveModal) resolveModal.classList.remove("open");
  }

  function applyResolveWithSummary(ticketId, summary, extraUpdates = {}) {
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    if (!ticket) return;
    const actorName = getCurrentAgentName(data);
    // PR #22: Auto-assign current agent if resolving an unassigned ticket
    const updates = {
      ...extraUpdates,
      status: "Resolved",
      assignedToId: extraUpdates.assignedToId || ticket.assignedToId || activeAgentId,
      resolutionSummary: summary
    };
    runAsyncAction(
      `resolve:${ticketId}`,
      () => Service.updateTicket(ticketId, updates, actorName),
      {
        onSuccess: () => {
          showActionFeedback(`Resolved ${ticketId}.`);
          if (activeTicketId === ticketId && workModal.classList.contains("open")) {
            openWorkModal(ticketId);
          }
          render();
        },
        onError: err => {
          showActionFeedback(err && err.message ? err.message : `Failed to resolve ${ticketId}.`, true);
          render();
        }
      }
    );
  }

  function claimTicketAction(ticketId, host) {
    const controls = host ? host.querySelectorAll("button, select") : [];
    controls.forEach(el => { el.disabled = true; });
    const data = load();
    const actorName = getCurrentAgentName(data);
    runAsyncAction(
      `claim:${ticketId}`,
      () => Service.claimTicket(ticketId, activeAgentId, actorName),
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
  }

  function bindRowActionHandlers(container, data) {
    container.querySelectorAll("[data-claim]").forEach(btn => {
      btn.addEventListener("click", () => claimTicketAction(btn.dataset.claim, btn.closest("tr, .kanban-card")));
    });
    container.querySelectorAll("[data-start]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.start;
        runAsyncAction(
          `start:${id}`,
          () => Service.updateTicket(id, { status: "In Progress" }, getCurrentAgentName(data)),
          { onSuccess: () => { showActionFeedback(`Started ${id}.`); render(); } }
        );
      });
    });
    container.querySelectorAll("[data-quick-resolve]").forEach(btn => {
      btn.addEventListener("click", () => openResolvePrompt(btn.dataset.quickResolve));
    });
    container.querySelectorAll("[data-row-status]").forEach(select => {
      select.addEventListener("change", () => {
        const ticketId = select.dataset.rowStatus;
        const newStatus = select.value;
        if (newStatus === "Resolved") {
          openResolvePrompt(ticketId);
          render();
          return;
        }
        const host = select.closest("tr, .kanban-card");
        const controls = host ? host.querySelectorAll("button, select") : [select];
        controls.forEach(el => { el.disabled = true; });
        runAsyncAction(
          `status:${ticketId}`,
          () => Service.updateTicket(ticketId, { status: newStatus }, getCurrentAgentName(data)),
          {
            onSuccess: () => { showActionFeedback(`Updated ${ticketId} status to ${newStatus}.`); render(); },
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

  function renderTable(data, sorted) {
    const tbody = document.getElementById("agentTableBody");
    const pageInfo = getPagedTickets(sorted);
    updatePaginationUi(sorted.length, pageInfo);

    if (!sorted.length) {
      const colCount = 3 + Object.values(visibleColumns).filter(Boolean).length;
      tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state">${
        hasActiveFilters()
          ? `No tickets match your current search or filters. <button type="button" class="btn btn-secondary btn-sm" data-empty-reset style="margin-left:0.5rem;">Reset Filters</button>`
          : "No tickets in this queue view."
      }</td></tr>`;
      const resetBtn = tbody.querySelector("[data-empty-reset]");
      if (resetBtn && resetFiltersBtn) resetBtn.addEventListener("click", () => resetFiltersBtn.click());
      updateBulkBar([]);
      return;
    }

    // PR #27: Batched DOM rendering using DocumentFragment
    const frag = document.createDocumentFragment();
    pageInfo.pageItems.forEach(t => {
      const sla = getSlaState(t, data.slaPolicies);
      const tr = document.createElement("tr");
      tr.tabIndex = 0;
      tr.dataset.ticketId = t.id;
      const dupBadge = t.duplicateOf ? `<span class="badge badge-waiting" style="margin-left:4px;">Dup: ${escapeHtml(t.duplicateOf)}</span>` : "";
      const attachBadge = t.attachment ? `<span class="badge" style="margin-left:4px;" title="Has attachment">📎</span>` : "";
      tr.innerHTML = `
        <td><input type="checkbox" class="ticket-select-cb" data-select-ticket="${escapeHtml(t.id)}" ${selectedTicketIds.has(t.id) ? "checked" : ""} aria-label="Select ${escapeHtml(t.id)}" /></td>
        <td>
          <strong>${escapeHtml(t.id)}</strong>
          <span class="badge ${sla.cls}" data-sla-ticket="${escapeHtml(t.id)}" style="margin-left:4px;">${escapeHtml(sla.text)}</span>
          ${dupBadge}${attachBadge}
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
            ${t.status === "Open" && t.assignedToId ? `<button class="btn btn-secondary btn-sm" data-start="${escapeHtml(t.id)}">Start</button>` : ""}
            ${t.status !== "Resolved" ? `<button class="btn btn-success btn-sm" data-quick-resolve="${escapeHtml(t.id)}">Resolve</button>` : ""}
            <select class="row-status-select" data-row-status="${escapeHtml(t.id)}" aria-label="Status for ${escapeHtml(t.id)}" style="padding:0.25rem 0.4rem; font-size:0.8rem;">
              ${SUPPORTED_STATUSES.map(s => `<option value="${s}" ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
            <button class="btn btn-secondary btn-sm" data-work="${escapeHtml(t.id)}">Manage</button>
          </div>
        </td>
      `;
      frag.appendChild(tr);
    });
    tbody.innerHTML = "";
    tbody.appendChild(frag);

    bindRowActionHandlers(tbody, data);
    bindSelectionHandlers(tbody, pageInfo.pageItems);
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

  function renderKanban(data, sorted) {
    if (!kanbanBoard) return;
    updatePaginationUi(sorted.length, { totalPages: 1, start: 0, end: sorted.length });
    const frag = document.createDocumentFragment();
    SUPPORTED_STATUSES.forEach(status => {
      const colTickets = sorted.filter(t => t.status === status);
      const col = document.createElement("div");
      col.className = "kanban-column";
      col.dataset.statusCol = status;
      col.innerHTML = `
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
                  ${SUPPORTED_STATUSES.map(s => `<option value="${s}" ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}
                </select>
                <button class="btn btn-secondary btn-sm" data-work="${escapeHtml(t.id)}">Manage</button>
              </div>
            </div>
          `;
        }).join("") : `<div class="kanban-empty">No tickets</div>`}
      `;
      frag.appendChild(col);
    });
    kanbanBoard.innerHTML = "";
    kanbanBoard.appendChild(frag);
    bindRowActionHandlers(kanbanBoard, data);
    bindKanbanDragAndDrop(kanbanBoard, data);
    bindSelectionHandlers(kanbanBoard, sorted);
    updateActiveTicketHighlight();
  }

  function bindKanbanDragAndDrop(board, data) {
    board.querySelectorAll(".kanban-card[draggable='true']").forEach(card => {
      card.addEventListener("dragstart", e => {
        if (isDragUpdating) { e.preventDefault(); return; }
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
        if (!col.contains(e.relatedTarget)) col.classList.remove("drag-over");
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
        const ticket = (data.tickets || []).find(t => t.id === ticketId);
        if (!ticket || ticket.status === targetStatus) return;
        if (targetStatus === "Resolved") {
          openResolvePrompt(ticketId);
          return;
        }
        isDragUpdating = true;
        runAsyncAction(
          `drop:${ticketId}`,
          () => Service.updateTicket(ticketId, { status: targetStatus }, getCurrentAgentName(data)),
          {
            onSuccess: () => { showActionFeedback(`Moved ${ticketId} to ${targetStatus}.`); render(); },
            onError: () => showActionFeedback(`Error moving ${ticketId} to ${targetStatus}.`, true)
          }
        ).finally(() => { isDragUpdating = false; });
      });
    });
  }

  function updateActiveTicketHighlight() {
    document.querySelectorAll("[data-ticket-id]").forEach(el => {
      const isMatch = activeTicketId && el.dataset.ticketId === activeTicketId;
      el.classList.toggle("is-active-ticket", Boolean(isMatch));
      if (isMatch) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
    });
  }

  function getFocusableElements(container) {
    if (!container) return [];
    return Array.from(
      container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter(el => !el.disabled && el.offsetParent !== null);
  }

  // Bug fix: Reading mode was previously called without being defined
  function setReadingMode(enabled) {
    if (!workModalDialog || !toggleReadingModeBtn) return;
    workModalDialog.classList.toggle("reading-mode", Boolean(enabled));
    toggleReadingModeBtn.setAttribute("aria-pressed", String(Boolean(enabled)));
    toggleReadingModeBtn.textContent = enabled ? "Exit Reading" : "Reading Mode";
  }

  function setModalFullscreen(expanded) {
    if (!workModalDialog || !toggleModalFullscreenBtn) return;
    workModalDialog.classList.toggle("modal-fullscreen", expanded);
    toggleModalFullscreenBtn.textContent = expanded ? "Exit Full Screen" : "Expand";
    toggleModalFullscreenBtn.setAttribute(
      "aria-label",
      expanded ? "Exit full screen ticket details" : "Expand ticket details to full screen"
    );
  }

  function closeWorkModalDialog() {
    activeTicketId = null;
    updateActiveTicketHighlight();
    setReadingMode(false);
    setModalFullscreen(false);
    if (workModal) workModal.classList.remove("open");
    if (lastFocusedBeforeWorkModal && document.contains(lastFocusedBeforeWorkModal) && typeof lastFocusedBeforeWorkModal.focus === "function") {
      lastFocusedBeforeWorkModal.focus();
    }
    lastFocusedBeforeWorkModal = null;
  }

  function openWorkModal(ticketId) {
    if (workModal && !workModal.classList.contains("open")) {
      lastFocusedBeforeWorkModal = document.activeElement;
    }
    activeTicketId = ticketId;
    updateActiveTicketHighlight();
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    if (!ticket) return;
    const currentAgent = data.users.find(u => u.id === activeAgentId);
    const agents = data.users.filter(u => u.role === "Support Agent" && u.active);
    const otherTickets = data.tickets.filter(t => t.id !== ticket.id);
    const auditEvents = getTicketAuditEvents(data.auditLogs, ticket.id);
    const globalCanned = getGlobalCanned(data);
    const personalCanned = loadPersonalSnippets();
    const allCanned = [
      ...globalCanned.map(text => ({ scope: "Team", text })),
      ...personalCanned.map(text => ({ scope: "Personal", text }))
    ];
    const descStats = getDescriptionStats(ticket.description);

    // PR #13: Employee-uploaded attachment preview
    const attachmentHtml = ticket.attachment ? `
      <div class="attachment-preview-box">
        <div style="display:flex; justify-content:space-between; font-size:0.84rem;">
          <strong>📎 ${escapeHtml(ticket.attachment.name || "Attachment")}</strong>
          <span class="muted">${Math.max(1, Math.round((ticket.attachment.size || 0) / 1024))} KB</span>
        </div>
        ${ticket.attachment.type && ticket.attachment.type.startsWith("image/") && safeImageDataUrl(ticket.attachment.dataUrl)
          ? `<img src="${safeImageDataUrl(ticket.attachment.dataUrl)}" alt="Employee uploaded screenshot" />`
          : ticket.attachment.textPreview
            ? `<pre>${escapeHtml(ticket.attachment.textPreview)}</pre>`
            : `<p class="muted" style="margin-top:0.4rem; font-size:0.8rem;">Preview unavailable for this file type.</p>`}
      </div>
    ` : "";

    document.getElementById("workModalTitle").textContent = `${ticket.id} — ${ticket.title}`;
    const modalBody = document.getElementById("workModalBody");
    modalBody.innerHTML = `
      <nav class="toolbar" aria-label="Ticket detail sections" style="margin-bottom:0.85rem; flex-wrap:wrap; gap:0.4rem;">
        <button type="button" class="btn btn-secondary btn-sm" data-scroll-section="detailSectionSummary">Summary</button>
        <button type="button" class="btn btn-secondary btn-sm" data-scroll-section="detailSectionActivity">Activity &amp; Timeline</button>
        <button type="button" class="btn btn-secondary btn-sm" data-scroll-section="agentCommentForm">Reply</button>
      </nav>
      <div id="detailSectionSummary"></div>
      <p class="muted" style="margin-bottom:0.6rem;">Reported by <strong>${escapeHtml(ticket.createdByName)}</strong> • ${formatTimeAgo(ticket.createdAt)}</p>
      ${ticket.duplicateOf ? `<div class="reply-mode-banner is-internal">Linked as duplicate of <strong>${escapeHtml(ticket.duplicateOf)}</strong></div>` : ""}
      ${ticket.resolutionSummary ? `<div class="reply-mode-banner is-public"><strong>Resolution Summary:</strong> ${escapeHtml(ticket.resolutionSummary)}</div>` : ""}
      <p style="margin-bottom:0.5rem;">${escapeHtml(ticket.description)}</p>
      <div class="muted" style="font-size:0.78rem; margin-bottom:0.85rem;" aria-label="Description length">${descStats.words} word(s) • ${descStats.chars} character(s)</div>
      ${attachmentHtml}

      <div class="form-row">
        <div class="form-group">
          <label for="editStatus">Status</label>
          <select id="editStatus">
            ${SUPPORTED_STATUSES.map(s => `<option value="${s}" ${ticket.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="editPriority">Priority</label>
          <select id="editPriority">
            ${["Critical", "High", "Medium", "Low"].map(p => `<option value="${p}" ${ticket.priority === p ? "selected" : ""}>${p}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label for="editAssignee">Assign To</label>
          <select id="editAssignee">
            <option value="">Unassigned</option>
            ${agents.map(a => `<option value="${escapeHtml(a.id)}" ${ticket.assignedToId === a.id ? "selected" : ""}>${escapeHtml(a.name)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="duplicateSelect">Mark Duplicate Of (PR #12)</label>
          <div style="display:flex; gap:0.35rem;">
            <select id="duplicateSelect" style="flex:1;">
              <option value="">-- Not a duplicate --</option>
              ${otherTickets.map(o => `<option value="${escapeHtml(o.id)}" ${ticket.duplicateOf === o.id ? "selected" : ""}>${escapeHtml(o.id)}: ${escapeHtml(o.title.slice(0, 42))}</option>`).join("")}
            </select>
            <button type="button" id="linkDuplicateBtn" class="btn btn-secondary btn-sm">Link</button>
          </div>
        </div>
      </div>

      <div class="toolbar" style="margin:0.85rem 0 1.1rem;">
        <button id="saveTicketChanges" class="btn btn-primary btn-sm">Save Ticket Updates</button>
        <button id="quickResolve" class="btn btn-success btn-sm">Mark Resolved</button>
        <button type="button" id="copyTicketDetails" class="btn btn-secondary btn-sm">Copy Details</button>
        <button type="button" id="detailTextSmaller" class="btn btn-secondary btn-sm" aria-label="Decrease ticket detail text size">A−</button>
        <button type="button" id="detailTextLarger" class="btn btn-secondary btn-sm" aria-label="Increase ticket detail text size">A+</button>
      </div>

      <hr style="border:none; border-top:1px solid var(--border); margin:1rem 0;" />

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
        <div class="modal-subtabs" role="tablist" aria-label="Activity view tabs">
          <button type="button" class="btn ${modalActivityTab === "comments" ? "btn-primary" : "btn-secondary"} btn-sm" data-activity-tab="comments" role="tab" aria-selected="${modalActivityTab === "comments"}">Comments (${ticket.comments.length})</button>
          <button type="button" class="btn ${modalActivityTab === "timeline" ? "btn-primary" : "btn-secondary"} btn-sm" data-activity-tab="timeline" role="tab" aria-selected="${modalActivityTab === "timeline"}">Audit Timeline (${auditEvents.length})</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-toggle-section="activity" aria-expanded="${detailSectionsOpen.activity}" aria-controls="detailSectionActivity">${detailSectionsOpen.activity ? "Collapse" : "Expand"}</button>
      </div>
      <div id="detailSectionActivity" style="margin-bottom:0.85rem; ${detailSectionsOpen.activity ? "" : "display:none;"}">
        ${modalActivityTab === "timeline"
          ? (auditEvents.length
              ? `<ul class="timeline-list">${auditEvents.map(ev => `<li class="timeline-item"><strong>${escapeHtml(ev.actor)}</strong> — ${escapeHtml(ev.action)} <span class="muted">(${formatTimeAgo(ev.timestamp)})</span></li>`).join("")}</ul>`
              : `<p class="muted">No audit events recorded for ${escapeHtml(ticket.id)} yet.</p>`)
          : (ticket.comments.length
              ? ticket.comments.map(c => `
                <div class="comment-item ${c.internal ? "internal" : ""}">
                  <div class="comment-meta">
                    <strong>${escapeHtml(c.author)} ${c.internal ? "(🔒 Internal Note)" : `(${escapeHtml(c.role)})`}</strong>
                    <span>${formatTimeAgo(c.createdAt)}</span>
                  </div>
                  <div>${escapeHtml(c.text)}</div>
                </div>
              `).join("")
              : `<p class="muted">No comments or notes yet.</p>`)}
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
        <h4 style="font-size:0.9rem; margin:0;">Add Reply or Internal Note</h4>
        <button type="button" class="btn btn-secondary btn-sm" data-toggle-section="reply" aria-expanded="${detailSectionsOpen.reply}" aria-controls="agentCommentForm">${detailSectionsOpen.reply ? "Collapse" : "Expand"}</button>
      </div>
      <form id="agentCommentForm" class="${replyModeInternal ? "internal-mode" : "public-mode"}" style="${detailSectionsOpen.reply ? "" : "display:none;"}">
        <div class="reply-mode-bar">
          <button type="button" class="btn ${!replyModeInternal ? "btn-primary" : "btn-secondary"} btn-sm" id="modePublicBtn">Public Reply</button>
          <button type="button" class="btn ${replyModeInternal ? "btn-primary" : "btn-secondary"} btn-sm" id="modeInternalBtn">🔒 Internal Note</button>
        </div>
        <div id="replyModeBanner" class="reply-mode-banner ${replyModeInternal ? "is-internal" : "is-public"}">
          ${replyModeInternal
            ? "🔒 INTERNAL NOTE MODE — Hidden from the employee. Visible to support staff only."
            : "PUBLIC REPLY MODE — This message will be visible to the employee."}
        </div>
        <div class="form-group">
          <label for="cannedSelect">Quick Canned Response</label>
          <select id="cannedSelect">
            <option value="">-- Insert a template --</option>
            ${allCanned.map((item, i) => `<option value="${i}">[${item.scope}] ${escapeHtml(item.text)}</option>`).join("")}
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
          <label for="agentNoteText">Message</label>
          <textarea id="agentNoteText" rows="3" required placeholder="${replyModeInternal ? "Type internal troubleshooting note..." : "Type public response to employee..."}"></textarea>
        </div>
        <div class="toolbar" style="justify-content:flex-end;">
          <button type="submit" id="postCommentBtn" class="btn btn-primary btn-sm">${replyModeInternal ? "Post Internal Note" : "Post Public Reply"}</button>
        </div>
      </form>
    `;

    modalBody.style.fontSize = `${detailTextScale}%`;

    const applyReplyMode = isInternal => {
      replyModeInternal = Boolean(isInternal);
      const form = document.getElementById("agentCommentForm");
      const banner = document.getElementById("replyModeBanner");
      const pubBtn = document.getElementById("modePublicBtn");
      const intBtn = document.getElementById("modeInternalBtn");
      const postBtn = document.getElementById("postCommentBtn");
      const ta = document.getElementById("agentNoteText");
      if (form) form.className = replyModeInternal ? "internal-mode" : "public-mode";
      if (banner) {
        banner.className = `reply-mode-banner ${replyModeInternal ? "is-internal" : "is-public"}`;
        banner.textContent = replyModeInternal
          ? "🔒 INTERNAL NOTE MODE — Hidden from the employee. Visible to support staff only."
          : "PUBLIC REPLY MODE — This message will be visible to the employee.";
      }
      if (pubBtn) pubBtn.className = `btn ${!replyModeInternal ? "btn-primary" : "btn-secondary"} btn-sm`;
      if (intBtn) intBtn.className = `btn ${replyModeInternal ? "btn-primary" : "btn-secondary"} btn-sm`;
      if (postBtn) postBtn.textContent = replyModeInternal ? "Post Internal Note" : "Post Public Reply";
      if (ta) ta.placeholder = replyModeInternal ? "Type internal troubleshooting note..." : "Type public response to employee...";
    };

    document.getElementById("modePublicBtn").addEventListener("click", () => applyReplyMode(false));
    document.getElementById("modeInternalBtn").addEventListener("click", () => applyReplyMode(true));

    modalBody.querySelectorAll("[data-activity-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        modalActivityTab = btn.dataset.activityTab;
        openWorkModal(ticket.id);
      });
    });

    document.getElementById("saveTicketChanges").addEventListener("click", () => {
      const nextStatus = document.getElementById("editStatus").value;
      const updates = {
        status: nextStatus,
        priority: document.getElementById("editPriority").value,
        assignedToId: document.getElementById("editAssignee").value || null
      };
      if (nextStatus === "Resolved" && ticket.status !== "Resolved") {
        openResolvePrompt(ticket.id, updates);
        return;
      }
      runAsyncAction(
        `save:${ticket.id}`,
        () => Service.updateTicket(ticket.id, updates, currentAgent ? currentAgent.name : "Support Agent"),
        { onSuccess: () => { showActionFeedback(`Saved updates for ${ticket.id}.`); openWorkModal(ticket.id); render(); } }
      );
    });

    document.getElementById("quickResolve").addEventListener("click", () => openResolvePrompt(ticket.id));

    document.getElementById("linkDuplicateBtn").addEventListener("click", () => {
      const targetId = document.getElementById("duplicateSelect").value;
      if (!targetId) {
        patch(d => {
          const t = d.tickets.find(x => x.id === ticket.id);
          if (t) t.duplicateOf = null;
        }, currentAgent ? currentAgent.name : "Support Agent", `Cleared duplicate link on ${ticket.id}`);
        showActionFeedback(`Cleared duplicate link on ${ticket.id}.`);
        openWorkModal(ticket.id);
        render();
        return;
      }
      const target = data.tickets.find(x => x.id === targetId);
      if (!target) return;
      patch(d => {
        const t = d.tickets.find(x => x.id === ticket.id);
        if (t) t.duplicateOf = targetId;
      }, currentAgent ? currentAgent.name : "Support Agent", `Linked ${ticket.id} as duplicate of ${targetId}`);
      Service.addComment(ticket.id, {
        author: currentAgent ? currentAgent.name : "Support Agent",
        role: currentAgent ? currentAgent.role : "Support Agent",
        text: `Merged context from duplicate target ${targetId} (${target.title}) — Status: ${target.status}, Assignee: ${target.assignedToName || "Unassigned"}.`,
        internal: true
      }).then(() => {
        showActionFeedback(`Linked ${ticket.id} as duplicate of ${targetId} and added merge note.`);
        openWorkModal(ticket.id);
        render();
      });
    });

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
        if (target) target.style.display = isOpen ? "" : "none";
      });
    });

    modalBody.querySelectorAll("[data-scroll-section]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.scrollSection);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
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
        `ID: ${ticket.id}`, `Title: ${ticket.title}`, `Requester: ${ticket.createdByName}`,
        `Category: ${ticket.category}`, `Priority: ${ticket.priority}`, `Status: ${ticket.status}`,
        `Assignee: ${ticket.assignedToName || "Unassigned"}`, `Created: ${ticket.createdAt}`,
        `Description: ${ticket.description}`
      ].join("\n");
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(summary);
        } else {
          const ta = document.createElement("textarea");
          ta.value = summary;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          if (!document.execCommand("copy")) throw new Error("Copy failed");
          document.body.removeChild(ta);
        }
        showActionFeedback(`Copied details for ${ticket.id} to clipboard.`);
      } catch {
        showActionFeedback(`Failed to copy details for ${ticket.id}.`, true);
      }
    });

    document.getElementById("cannedSelect").addEventListener("change", e => {
      if (e.target.value === "") return;
      const item = allCanned[Number(e.target.value)];
      if (!item) return;
      const noteEl = document.getElementById("agentNoteText");
      if (noteEl.value.trim()) {
        noteEl.value = window.confirm("Replace existing reply text with the selected template? Click Cancel to append instead.")
          ? item.text
          : `${noteEl.value.trimEnd()}\n\n${item.text}`;
      } else {
        noteEl.value = item.text;
      }
      e.target.value = "";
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
        ? `<option value="">-- Select a KB article --</option>` + matches.map(kb => `<option value="${escapeHtml(kb.id)}">${escapeHtml(kb.title)} (${escapeHtml(kb.category)})</option>`).join("")
        : `<option value="">-- No matching articles --</option>`;
    });
    kbSelectEl.addEventListener("change", () => {
      if (!kbSelectEl.value) return;
      const article = kbArticles.find(kb => kb.id === kbSelectEl.value);
      if (!article) return;
      const snippet = `KB: ${article.title}\n${article.url || article.solution || ""}`.trim();
      const noteEl = document.getElementById("agentNoteText");
      noteEl.value = noteEl.value.trim() ? `${noteEl.value.trimEnd()}\n\n${snippet}` : snippet;
      kbSelectEl.value = "";
      noteEl.focus();
    });

    document.getElementById("agentCommentForm").addEventListener("submit", e => {
      e.preventDefault();
      const text = document.getElementById("agentNoteText").value.trim();
      if (!text) return;
      if (replyModeInternal && !window.confirm("Post this as an INTERNAL note (hidden from the employee)?")) {
        return;
      }
      runAsyncAction(
        `comment:${ticket.id}`,
        () => Service.addComment(ticket.id, {
          author: currentAgent ? currentAgent.name : "Support Agent",
          role: currentAgent ? currentAgent.role : "Support Agent",
          text,
          internal: replyModeInternal
        }),
        {
          onSuccess: () => {
            showActionFeedback(replyModeInternal ? "Internal note added." : "Public reply posted.");
            openWorkModal(ticket.id);
            render();
          }
        }
      );
    });

    workModal.classList.add("open");
    updateDetailReadingProgress();
    const firstFocusable = document.getElementById("closeWorkModal") || getFocusableElements(workModalDialog)[0];
    if (firstFocusable && typeof firstFocusable.focus === "function") firstFocusable.focus();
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
    if (scrollTopBtn) scrollTopBtn.style.display = bodyEl.scrollTop > 120 ? "inline-flex" : "none";
  }

  function renderTabCounts(data) {
    const counts = computeTabCounts(data.tickets, activeAgentId);
    Object.entries(counts).forEach(([tab, count]) => {
      const badge = document.querySelector(`[data-tab-count="${tab}"]`);
      if (badge) badge.textContent = String(count);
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
      let label = "Unassigned";
      if (assigneeFilter.value !== "UNASSIGNED") {
        const agent = (data.users || []).find(u => u.id === assigneeFilter.value);
        label = agent ? agent.name : assigneeFilter.value;
      }
      chips.push({ key: "assignee", label: `Assignee: ${label}` });
    }
    if (currentPreset !== "NONE") chips.push({ key: "preset", label: `Preset: ${currentPreset === "MY_CRITICALS" ? "My Criticals" : "Stale >24h"}` });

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
        else if (key === "preset") setPreset("NONE");
        currentPage = 1;
        render();
      });
    });
  }

  function setPreset(preset) {
    currentPreset = preset;
    document.querySelectorAll("#presetFilterBar [data-preset]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.preset === preset));
    });
  }

  function renderCannedManager() {
    const listEl = document.getElementById("cannedManagerList");
    if (!listEl) return;
    const data = load();
    const globalList = getGlobalCanned(data);
    const personalList = loadPersonalSnippets();
    const renderSection = (title, items, scope) => `
      <h4 style="font-size:0.88rem; margin:0.75rem 0 0.45rem;">${title} (${items.length})</h4>
      ${items.length ? items.map((text, idx) => `
        <div class="snippet-item">
          <div style="font-size:0.86rem; flex:1;">${escapeHtml(text)}</div>
          <div class="toolbar" style="gap:0.25rem;">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-snippet="${scope}:${idx}">Edit</button>
            <button type="button" class="btn btn-secondary btn-sm" data-del-snippet="${scope}:${idx}">Delete</button>
          </div>
        </div>
      `).join("") : `<p class="muted" style="font-size:0.84rem;">No snippets saved.</p>`}
    `;
    listEl.innerHTML = renderSection("Team Templates (Shared)", globalList, "global") + renderSection("Personal Snippets (Local)", personalList, "personal");

    listEl.querySelectorAll("[data-edit-snippet]").forEach(btn => {
      btn.addEventListener("click", () => {
        const [scope, idxStr] = btn.dataset.editSnippet.split(":");
        const idx = Number(idxStr);
        editingSnippet = { scope, index: idx };
        document.getElementById("cannedTextInput").value = scope === "global" ? globalList[idx] : personalList[idx];
        document.getElementById("cannedPersonalFlag").checked = scope === "personal";
        document.getElementById("cannedPersonalFlag").disabled = true;
        document.getElementById("cannedSaveBtn").textContent = "Save Changes";
        document.getElementById("cannedCancelEdit").style.display = "inline-flex";
      });
    });

    listEl.querySelectorAll("[data-del-snippet]").forEach(btn => {
      btn.addEventListener("click", () => {
        const [scope, idxStr] = btn.dataset.delSnippet.split(":");
        const idx = Number(idxStr);
        if (scope === "personal") {
          const next = personalList.filter((_, i) => i !== idx);
          savePersonalSnippets(next);
          renderCannedManager();
          showActionFeedback("Deleted personal snippet.");
        } else {
          const next = globalList.filter((_, i) => i !== idx);
          Service.saveCannedResponses(next, getCurrentAgentName(data)).then(() => {
            renderCannedManager();
            showActionFeedback("Deleted team canned response.");
          });
        }
      });
    });
  }

  function resetCannedForm() {
    editingSnippet = null;
    document.getElementById("cannedTextInput").value = "";
    const flag = document.getElementById("cannedPersonalFlag");
    flag.checked = false;
    flag.disabled = false;
    document.getElementById("cannedSaveBtn").textContent = "Add Snippet";
    document.getElementById("cannedCancelEdit").style.display = "none";
  }

  function render() {
    const data = load();
    knownTicketIds = new Set((data.tickets || []).map(t => t.id));
    renderAgentSelect(data);
    renderKpis(data);
    renderTabCounts(data);
    renderFilterOptions(data);
    renderActiveFilterChips(data);
    const sorted = getFilteredSortedTickets(data);
    const summaryEl = document.getElementById("queueResultSummary");
    if (summaryEl) {
      const tabTotal = computeTabCounts(data.tickets, activeAgentId)[currentTab] || 0;
      summaryEl.textContent = `Showing ${sorted.length} of ${tabTotal} ticket${tabTotal === 1 ? "" : "s"}`;
    }
    if (currentView === "kanban") {
      if (tableWrap) tableWrap.style.display = "none";
      if (kanbanBoard) kanbanBoard.style.display = "grid";
      renderKanban(data, sorted);
    } else {
      if (tableWrap) tableWrap.style.display = "";
      if (kanbanBoard) kanbanBoard.style.display = "none";
      renderTable(data, sorted);
    }
  }

  // Event bindings
  if (agentAvailabilitySelect) {
    agentAvailabilitySelect.addEventListener("change", () => {
      const val = agentAvailabilitySelect.value;
      const data = load();
      Service.setAvailability(activeAgentId, val, getCurrentAgentName(data)).then(() => {
        renderAvailabilityBadge(val);
        showActionFeedback(`Availability set to ${val}.`);
      });
    });
  }

  if (manageCannedBtn && cannedModal) {
    manageCannedBtn.addEventListener("click", () => {
      resetCannedForm();
      renderCannedManager();
      cannedModal.classList.add("open");
    });
  }
  if (closeCannedModal && cannedModal) {
    closeCannedModal.addEventListener("click", () => cannedModal.classList.remove("open"));
  }
  const cannedCancelEdit = document.getElementById("cannedCancelEdit");
  if (cannedCancelEdit) cannedCancelEdit.addEventListener("click", resetCannedForm);

  const cannedForm = document.getElementById("cannedForm");
  if (cannedForm) {
    cannedForm.addEventListener("submit", e => {
      e.preventDefault();
      const text = document.getElementById("cannedTextInput").value.trim();
      if (!text) return;
      const isPersonal = document.getElementById("cannedPersonalFlag").checked;
      const data = load();
      if (editingSnippet) {
        if (editingSnippet.scope === "personal") {
          const list = loadPersonalSnippets();
          list[editingSnippet.index] = text;
          savePersonalSnippets(list);
          resetCannedForm();
          renderCannedManager();
          showActionFeedback("Updated personal snippet.");
        } else {
          const list = [...getGlobalCanned(data)];
          list[editingSnippet.index] = text;
          Service.saveCannedResponses(list, getCurrentAgentName(data)).then(() => {
            resetCannedForm();
            renderCannedManager();
            showActionFeedback("Updated team canned response.");
          });
        }
        return;
      }
      if (isPersonal) {
        savePersonalSnippets([...loadPersonalSnippets(), text]);
        resetCannedForm();
        renderCannedManager();
        showActionFeedback("Added personal snippet.");
      } else {
        const list = [...getGlobalCanned(data), text];
        Service.saveCannedResponses(list, getCurrentAgentName(data)).then(() => {
          resetCannedForm();
          renderCannedManager();
          showActionFeedback("Added team canned response.");
        });
      }
    });
  }

  if (closeResolveModal) closeResolveModal.addEventListener("click", closeResolveDialog);
  if (cancelResolveBtn) cancelResolveBtn.addEventListener("click", closeResolveDialog);
  if (resolveForm) {
    resolveForm.addEventListener("submit", e => {
      e.preventDefault();
      if (!pendingResolve) return;
      const summary = document.getElementById("resolutionSummaryInput").value.trim();
      if (!summary) return;
      const { ticketId, extraUpdates } = pendingResolve;
      closeResolveDialog();
      applyResolveWithSummary(ticketId, summary, extraUpdates);
    });
  }

  document.querySelectorAll("#presetFilterBar [data-preset]").forEach(btn => {
    btn.addEventListener("click", () => {
      setPreset(btn.dataset.preset);
      currentPage = 1;
      render();
    });
  });

  if (pageSizeSelect) {
    pageSizeSelect.addEventListener("change", () => {
      pageSize = Number(pageSizeSelect.value) || 25;
      currentPage = 1;
      render();
    });
  }
  if (prevPageBtn) {
    prevPageBtn.addEventListener("click", () => { currentPage = Math.max(1, currentPage - 1); render(); });
  }
  if (nextPageBtn) {
    nextPageBtn.addEventListener("click", () => { currentPage += 1; render(); });
  }

  if (selectAllTickets) {
    selectAllTickets.addEventListener("change", () => {
      const visible = getPagedTickets(getFilteredSortedTickets(load())).pageItems;
      visible.forEach(t => {
        if (selectAllTickets.checked) selectedTicketIds.add(t.id);
        else selectedTicketIds.delete(t.id);
      });
      render();
    });
  }
  if (clearBulkSelectionBtn) {
    clearBulkSelectionBtn.addEventListener("click", () => { selectedTicketIds.clear(); render(); });
  }
  if (bulkClaimBtn) {
    bulkClaimBtn.addEventListener("click", () => {
      const data = load();
      const actorName = getCurrentAgentName(data);
      const ids = Array.from(selectedTicketIds);
      Promise.allSettled(ids.map(id => Service.claimTicket(id, activeAgentId, actorName))).then(results => {
        const ok = results.filter(r => r.status === "fulfilled").length;
        const fail = results.length - ok;
        selectedTicketIds.clear();
        render();
        showActionFeedback(`Claimed ${ok} ticket(s)${fail ? `; ${fail} skipped (already owned)` : ""}.`, ok === 0 && fail > 0);
      });
    });
  }
  if (applyBulkActionBtn) {
    applyBulkActionBtn.addEventListener("click", () => {
      if (isBulkUpdating || !selectedTicketIds.size) return;
      const newStatus = bulkStatusSelect ? bulkStatusSelect.value : "";
      const newAssignee = bulkAssigneeSelect ? bulkAssigneeSelect.value : "";
      if (!newStatus && !newAssignee) {
        showActionFeedback("Select a status or assignee to apply.", true);
        return;
      }
      const ids = Array.from(selectedTicketIds);
      if (ids.length > 1 && !window.confirm(`Apply bulk update to ${ids.length} selected tickets?`)) return;
      isBulkUpdating = true;
      applyBulkActionBtn.disabled = true;
      const data = load();
      const actorName = getCurrentAgentName(data);
      Promise.allSettled(ids.map(id => {
        const ticket = data.tickets.find(t => t.id === id);
        const updates = {};
        if (newStatus) updates.status = newStatus;
        if (newAssignee === "UNASSIGNED") updates.assignedToId = null;
        else if (newAssignee) updates.assignedToId = newAssignee;
        // PR #22: Auto-assign current agent if resolving unassigned ticket in bulk
        if (newStatus === "Resolved" && !updates.assignedToId && (!ticket || !ticket.assignedToId)) {
          updates.assignedToId = activeAgentId;
        }
        return Service.updateTicket(id, updates, actorName);
      })).then(results => {
        const ok = results.filter(r => r.status === "fulfilled").length;
        const fail = results.length - ok;
        selectedTicketIds.clear();
        if (bulkStatusSelect) bulkStatusSelect.value = "";
        if (bulkAssigneeSelect) bulkAssigneeSelect.value = "";
        isBulkUpdating = false;
        applyBulkActionBtn.disabled = false;
        render();
        showActionFeedback(`Updated ${ok} ticket(s)${fail ? `; ${fail} failed` : ""}.`, fail > 0 && ok === 0);
      });
    });
  }

  function escapeCsvValue(val) {
    const str = val == null ? "" : String(val);
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  }

  function exportVisibleQueueCsv() {
    const tickets = getFilteredSortedTickets(load());
    if (!tickets.length) { showActionFeedback("No tickets in the current view to export.", true); return; }
    const headers = ["Ticket ID", "Title", "Requester", "Category", "Priority", "Status", "Assignee", "Created At"];
    const rows = tickets.map(t => [t.id, t.title, t.createdByName, t.category, t.priority, t.status, t.assignedToName || "Unassigned", t.createdAt]);
    const csv = [headers, ...rows].map(row => row.map(escapeCsvValue).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `agent-queue-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showActionFeedback(`Exported ${tickets.length} ticket(s) to CSV.`);
  }

  const printQueueBtn = document.getElementById("printQueueBtn");
  if (printQueueBtn) printQueueBtn.addEventListener("click", () => window.print());
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  if (exportCsvBtn) exportCsvBtn.addEventListener("click", exportVisibleQueueCsv);

  document.querySelectorAll("#columnToggle [data-col-toggle]").forEach(cb => {
    cb.addEventListener("change", () => {
      if (Object.prototype.hasOwnProperty.call(visibleColumns, cb.dataset.colToggle)) {
        visibleColumns[cb.dataset.colToggle] = cb.checked;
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
      if (queueCard) queueCard.classList.toggle("queue-compact", currentDensity === "compact");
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
      document.querySelectorAll("#queueTabs .tab-btn").forEach(b => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      currentTab = btn.dataset.tab;
      currentPage = 1;
      render();
    });
  });

  agentSelect.addEventListener("change", () => { activeAgentId = agentSelect.value; currentPage = 1; render(); });

  const agentTableBody = document.getElementById("agentTableBody");
  if (agentTableBody) {
    agentTableBody.addEventListener("keydown", e => {
      const tag = e.target && e.target.tagName;
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(tag) || (e.target && e.target.isContentEditable)) return;
      const row = e.target.closest("tr[data-ticket-id]");
      if (!row) return;
      const rows = Array.from(agentTableBody.querySelectorAll("tr[data-ticket-id]"));
      const idx = rows.indexOf(row);
      if (idx === -1) return;
      if (e.key === "ArrowDown") { e.preventDefault(); rows[Math.min(idx + 1, rows.length - 1)].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); rows[Math.max(idx - 1, 0)].focus(); }
      else if (e.key === "Enter" && e.target === row) { e.preventDefault(); openWorkModal(row.dataset.ticketId); }
    });
  }

  // PR #27: 150ms debounced search input
  agentSearch.addEventListener("input", () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => { currentPage = 1; render(); }, 150);
  });
  agentSearch.addEventListener("keydown", e => {
    if (e.key === "Escape" && agentSearch.value !== "") { agentSearch.value = ""; currentPage = 1; render(); }
  });

  [statusFilter, priorityFilter, categoryFilter, assigneeFilter].forEach(el => {
    if (el) el.addEventListener("change", () => { currentPage = 1; render(); });
  });
  if (sortOrderFilter) sortOrderFilter.addEventListener("change", render);

  resetFiltersBtn.addEventListener("click", () => {
    agentSearch.value = "";
    statusFilter.value = "ALL";
    priorityFilter.value = "ALL";
    categoryFilter.value = "ALL";
    assigneeFilter.value = "ALL";
    setPreset("NONE");
    currentPage = 1;
    render();
  });

  const workModalBodyEl = document.getElementById("workModalBody");
  if (workModalBodyEl) workModalBodyEl.addEventListener("scroll", updateDetailReadingProgress);
  window.addEventListener("resize", () => {
    if (workModal && workModal.classList.contains("open")) updateDetailReadingProgress();
  });
  const detailScrollTopBtn = document.getElementById("detailScrollTopBtn");
  if (detailScrollTopBtn && workModalBodyEl) {
    detailScrollTopBtn.addEventListener("click", () => {
      const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      workModalBodyEl.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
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
  if (toggleReadingModeBtn) {
    toggleReadingModeBtn.addEventListener("click", () => {
      const active = workModalDialog && workModalDialog.classList.contains("reading-mode");
      setReadingMode(!active);
    });
  }
  if (toggleModalFullscreenBtn) {
    toggleModalFullscreenBtn.addEventListener("click", () => {
      const isExpanded = workModalDialog && workModalDialog.classList.contains("modal-fullscreen");
      setModalFullscreen(!isExpanded);
    });
  }
  document.getElementById("closeWorkModal").addEventListener("click", closeWorkModalDialog);

  if (shortcutsHelpBtn && shortcutsModal) {
    shortcutsHelpBtn.addEventListener("click", () => shortcutsModal.classList.add("open"));
  }
  if (closeShortcutsModal && shortcutsModal) {
    closeShortcutsModal.addEventListener("click", () => shortcutsModal.classList.remove("open"));
  }

  // Single Tab focus trap inside work modal (PR #21)
  if (workModal) {
    workModal.addEventListener("keydown", e => {
      if (e.key !== "Tab" || !workModal.classList.contains("open")) return;
      const focusable = getFocusableElements(workModalDialog);
      if (!focusable.length) { e.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  // PR #20: Technician keyboard shortcuts (/, c, r, e, ?, Esc)
  document.addEventListener("keydown", e => {
    const active = document.activeElement;
    const tag = active && active.tagName;
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (active && active.isContentEditable);

    if (e.key === "Escape") {
      if (resolveModal && resolveModal.classList.contains("open")) { e.preventDefault(); closeResolveDialog(); return; }
      if (cannedModal && cannedModal.classList.contains("open")) { e.preventDefault(); cannedModal.classList.remove("open"); return; }
      if (shortcutsModal && shortcutsModal.classList.contains("open")) { e.preventDefault(); shortcutsModal.classList.remove("open"); return; }
      if (workModal && workModal.classList.contains("open") && !isTyping) { e.preventDefault(); closeWorkModalDialog(); return; }
      return;
    }

    if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === "/") {
      e.preventDefault();
      agentSearch.focus();
    } else if (e.key === "?") {
      e.preventDefault();
      if (shortcutsModal) shortcutsModal.classList.toggle("open");
    } else if (e.key === "c") {
      const targetRow = active && active.closest && active.closest("[data-ticket-id]");
      const id = activeTicketId || (targetRow && targetRow.dataset.ticketId);
      if (id) { e.preventDefault(); claimTicketAction(id, targetRow); }
    } else if (e.key === "r") {
      const targetRow = active && active.closest && active.closest("[data-ticket-id]");
      const id = activeTicketId || (targetRow && targetRow.dataset.ticketId);
      if (id) {
        e.preventDefault();
        if (!workModal.classList.contains("open")) openWorkModal(id);
        const noteEl = document.getElementById("agentNoteText");
        if (noteEl) noteEl.focus();
      }
    } else if (e.key === "e") {
      const targetRow = active && active.closest && active.closest("[data-ticket-id]");
      if (targetRow && !workModal.classList.contains("open")) {
        e.preventDefault();
        openWorkModal(targetRow.dataset.ticketId);
      }
    }
  });

  // PR #16: Cross-tab alert toast for new Critical / Unassigned tickets
  window.addEventListener("storage", e => {
    if (e && e.key && e.key !== "it_helpdesk_system_v1") return;
    const prevIds = new Set(knownTicketIds);
    const data = load();
    const incoming = (data.tickets || []).filter(t => !prevIds.has(t.id));
    render();
    const urgentNew = incoming.filter(t => t.priority === "Critical" || !t.assignedToId);
    if (urgentNew.length) {
      const sample = urgentNew[0];
      showToast(`New ${sample.priority} ticket ${sample.id}: ${sample.title}`, "alert", 6000);
    } else if (incoming.length) {
      showToast(`${incoming.length} new ticket(s) arrived. Queue refreshed.`, "info", 3500);
    }
  });

  render();
  if (Service && typeof Service.loadSnapshot === "function") {
    Service.loadSnapshot().then(() => render()).catch(() => {});
  }
  setInterval(updateSlaCountdowns, 30000);
})();
