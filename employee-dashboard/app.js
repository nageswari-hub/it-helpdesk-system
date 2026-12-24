(function () {
  const {
    load,
    statusBadgeClass,
    priorityBadgeClass,
    formatTimeAgo,
    escapeHtml
  } = window.HelpdeskStore;
  const Service = window.EmployeeService;
  const patch = (...args) => Service.patch(...args);
  const createTicket = (...args) => Service.createTicket(...args);
  const updateTicket = (...args) => Service.updateTicket(...args);
  const addComment = (...args) => Service.addComment(...args);

  const toastStack = document.createElement("div");
  toastStack.className = "toast-stack";
  toastStack.setAttribute("role", "status");
  toastStack.setAttribute("aria-live", "polite");
  document.body.appendChild(toastStack);

  function showToast(message, type = "success") {
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = message;
    toastStack.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  const safeHtml = str =>
    escapeHtml(str == null ? "" : str).replace(/'/g, "&#39;");

  function safeImageDataUrl(url) {
    if (typeof url !== "string") return "";
    return /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(url) ? url : "";
  }

  let lastTriggerEl = null;

  function openModal(modal, focusTarget) {
    lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    if (focusTarget) setTimeout(() => focusTarget.focus(), 0);
  }

  function syncTicketQueryParam(ticketId) {
    if (!window.history || typeof window.history.replaceState !== "function") return;
    const url = new URL(window.location.href);
    if (ticketId) url.searchParams.set("ticket", ticketId);
    else url.searchParams.delete("ticket");
    window.history.replaceState(null, "", url.toString());
  }

  function closeModal(modal) {
    if (!modal.classList.contains("open")) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    if (modal === detailModal) syncTicketQueryParam(null);
    if (lastTriggerEl && document.contains(lastTriggerEl)) {
      lastTriggerEl.focus();
      lastTriggerEl = null;
    }
  }

  function debounce(fn, delayMs = 150) {
    let timerId = null;
    return function (...args) {
      clearTimeout(timerId);
      timerId = setTimeout(() => fn.apply(this, args), delayMs);
    };
  }

  let currentUserId = "u1";
  let selectedTicketId = null;

  const employeeSelect = document.getElementById("employeeSelect");
  const searchInput = document.getElementById("searchInput");
  const statusFilter = document.getElementById("statusFilter");
  const kbSearch = document.getElementById("kbSearch");

  const createModal = document.getElementById("createModal");
  const detailModal = document.getElementById("detailModal");

  const CATEGORY_ICONS = {
    "Hardware": "💻",
    "Software": "📦",
    "Network / VPN": "🌐",
    "Access & Passwords": "🔑",
    "Email & Collaboration": "✉️"
  };

  function renderCategoryPill(category) {
    const icon = CATEGORY_ICONS[category] || "🏷️";
    return `<span class="cat-pill">${icon} ${escapeHtml(category)}</span>`;
  }

  function isEmployeeActive(data, userId) {
    const user = (data.users || []).find(u => u.id === userId);
    return Boolean(user && user.role === "Employee" && user.active !== false);
  }

  function renderDisabledBanner(data) {
    const active = isEmployeeActive(data, currentUserId);
    const newBtn = document.getElementById("newTicketBtn");
    newBtn.disabled = !active;

    let banner = document.getElementById("disabledAccountBanner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "disabledAccountBanner";
      banner.setAttribute("role", "alert");
      banner.style.cssText = "display:none; margin-bottom:1rem; padding:0.75rem 1rem; border-radius:8px; background:var(--danger-soft); color:var(--danger); border:1px solid #fecaca; font-weight:600; font-size:0.86rem;";
      const kpiEl = document.getElementById("employeeKpis");
      kpiEl.parentElement.insertBefore(banner, kpiEl);
    }

    if (!active) {
      banner.textContent = "Account disabled: You cannot create new tickets or post replies while this employee account is inactive. Contact your System Admin.";
      banner.style.display = "block";
    } else {
      banner.style.display = "none";
    }
  }

  function renderUserDropdown(data) {
    const allEmployees = data.users.filter(u => u.role === "Employee");
    const activeEmployees = allEmployees.filter(u => u.active);
    if (!allEmployees.find(u => u.id === currentUserId) && activeEmployees.length) {
      currentUserId = activeEmployees[0].id;
    } else if (!allEmployees.find(u => u.id === currentUserId) && allEmployees.length) {
      currentUserId = allEmployees[0].id;
    }
    employeeSelect.innerHTML = allEmployees
      .map(u => `<option value="${safeHtml(u.id)}" ${u.id === currentUserId ? "selected" : ""}>${safeHtml(u.name)} (${safeHtml(u.department)})${u.active ? "" : " [Disabled]"}</option>`)
      .join("");

    const activeUser = allEmployees.find(u => u.id === currentUserId);
    let deptBadge = document.getElementById("employeeDeptBadge");
    if (!deptBadge) {
      deptBadge = document.createElement("span");
      deptBadge.id = "employeeDeptBadge";
      deptBadge.className = "dept-badge";
      employeeSelect.parentElement.insertBefore(deptBadge, employeeSelect);
    }
    deptBadge.textContent = activeUser ? `Dept: ${activeUser.department}` : "";
    renderDisabledBanner(data);
  }

  function renderCategories(data) {
    document.getElementById("ticketCategory").innerHTML = data.categories
      .map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
      .join("");
  }

  function renderKpis(myTickets) {
    const open = myTickets.filter(t => t.status === "Open" || t.status === "In Progress").length;
    const waiting = myTickets.filter(t => t.status === "Waiting on User").length;
    const resolved = myTickets.filter(t => t.status === "Resolved").length;

    document.getElementById("employeeKpis").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">My Total Tickets</div><div class="kpi-value">${myTickets.length}</div><div class="kpi-sub">Submitted by you</div></div>
      <div class="kpi-card"><div class="kpi-label">Open / Active</div><div class="kpi-value">${open}</div><div class="kpi-sub">Being worked on by IT</div></div>
      <div class="kpi-card"><div class="kpi-label">Pending My Reply</div><div class="kpi-value">${waiting}</div><div class="kpi-sub">Agent needs info</div></div>
      <div class="kpi-card"><div class="kpi-label">Resolved</div><div class="kpi-value">${resolved}</div><div class="kpi-sub">Completed requests</div></div>
    `;
  }

  const PRIORITY_WEIGHT = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  const STATUS_ORDER = { Open: 1, "In Progress": 2, "Waiting on User": 3, Resolved: 4, Closed: 5 };

  let sortState = { field: "updated", dir: "desc" };
  const sortSelect = document.getElementById("sortSelect");

  function sortTickets(list) {
    const dir = sortState.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortState.field === "priority") {
        return ((PRIORITY_WEIGHT[a.priority] || 0) - (PRIORITY_WEIGHT[b.priority] || 0)) * dir;
      }
      if (sortState.field === "status") {
        return ((STATUS_ORDER[a.status] || 99) - (STATUS_ORDER[b.status] || 99)) * dir;
      }
      if (sortState.field === "created") {
        return (new Date(a.createdAt) - new Date(b.createdAt)) * dir;
      }
      return (new Date(a.updatedAt) - new Date(b.updatedAt)) * dir;
    });
  }

  let currentPage = 1;
  let pageSize = 10;
  const pageSizeSelect = document.getElementById("pageSizeSelect");
  const paginationBar = document.getElementById("paginationBar");
  const paginationInfo = document.getElementById("paginationInfo");
  const prevPageBtn = document.getElementById("prevPageBtn");
  const nextPageBtn = document.getElementById("nextPageBtn");

  function renderTable(myTickets) {
    const query = searchInput.value.trim().toLowerCase();
    const status = statusFilter.value;

    const filtered = sortTickets(myTickets.filter(t => {
      const matchesStatus = status === "ALL" || t.status === status;
      const matchesQuery = !query || t.title.toLowerCase().includes(query) || t.id.toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    }));

    const tbody = document.getElementById("ticketsTableBody");
    if (!filtered.length) {
      const hasFilters = Boolean(query || status !== "ALL");
      tbody.innerHTML = `
        <tr>
          <td colspan="7">
            <div class="empty-card">
              <div class="empty-card-icon">${hasFilters ? "🔍" : "🎫"}</div>
              <strong>${hasFilters ? "No tickets match your current filters" : "You have no support tickets yet"}</strong>
              <span class="muted">${hasFilters ? "Clear your search or status filter, or submit a new issue." : "Need IT assistance? Raise your first ticket in seconds."}</span>
              <div class="toolbar">
                ${hasFilters ? `<button type="button" class="btn btn-secondary btn-sm" id="clearTicketFiltersBtn">Reset Filters</button>` : ""}
                <button type="button" class="btn btn-primary btn-sm" id="emptyRaiseTicketBtn">+ Raise New Ticket</button>
              </div>
            </div>
          </td>
        </tr>`;
      const clearBtn = document.getElementById("clearTicketFiltersBtn");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          searchInput.value = "";
          statusFilter.value = "ALL";
          render();
        });
      }
      document.getElementById("emptyRaiseTicketBtn").addEventListener("click", () => {
        resetCreateFormState();
        createModal.classList.add("open");
      });
      paginationBar.style.display = "none";
      return;
    }

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;
    const startIdx = (currentPage - 1) * pageSize;
    const pageItems = filtered.slice(startIdx, startIdx + pageSize);

    paginationBar.style.display = "flex";
    paginationInfo.textContent = `Showing ${startIdx + 1}–${Math.min(startIdx + pageSize, totalItems)} of ${totalItems} (Page ${currentPage}/${totalPages})`;
    prevPageBtn.disabled = currentPage <= 1;
    nextPageBtn.disabled = currentPage >= totalPages;

    const seen = loadLastSeen();
    tbody.innerHTML = pageItems.map(t => {
      const publicReplies = t.comments.filter(c => !c.internal);
      const latestPublic = publicReplies[publicReplies.length - 1];
      const lastSeen = seen[`${currentUserId}:${t.id}`] || 0;
      const hasUnreadReply = Boolean(
        latestPublic &&
        latestPublic.role !== "Employee" &&
        new Date(latestPublic.createdAt).getTime() > lastSeen
      );
      return `
      <tr class="${hasUnreadReply ? "row-unread" : ""}">
        <td>
          <strong>${escapeHtml(t.id)}</strong>${hasUnreadReply ? `<span class="unread-pill">● New Reply</span>` : ""}<br />
          <span class="muted">${escapeHtml(t.title)}</span>
        </td>
        <td>${renderCategoryPill(t.category)}</td>
        <td><span class="badge ${priorityBadgeClass(t.priority)}">${escapeHtml(t.priority)}</span></td>
        <td><span class="badge ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
        <td>${escapeHtml(t.assignedToName)}</td>
        <td class="muted">${formatTimeAgo(t.updatedAt)}</td>
        <td><button class="btn btn-secondary btn-sm" data-open-id="${safeHtml(t.id)}">View</button></td>
      </tr>
    `;
    }).join("");

    tbody.querySelectorAll("[data-open-id]").forEach(btn => {
      btn.addEventListener("click", () => openTicketDetail(btn.dataset.openId));
    });
  }

  const KB_VOTES_KEY = "employee_kb_votes_v1";

  function loadKbVotes() {
    try {
      return JSON.parse(localStorage.getItem(KB_VOTES_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }

  function renderKb(data) {
    const q = kbSearch.value.trim().toLowerCase();
    const items = data.kbArticles.filter(a =>
      !q || a.title.toLowerCase().includes(q) || a.solution.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
    );
    const container = document.getElementById("kbList");
    if (!items.length) {
      container.innerHTML = `<div class="empty-state">No matching articles found.</div>`;
      return;
    }
    const votes = loadKbVotes();
    container.innerHTML = items.map(a => {
      const voteKey = `${currentUserId}:${a.id}`;
      const voted = Boolean(votes[voteKey]);
      const count = a.helpfulCount || 0;
      return `
        <div class="comment-item">
          <div class="comment-meta">
            <strong>${escapeHtml(a.title)}</strong>
            <span>${escapeHtml(a.category)}</span>
          </div>
          <p style="font-size:0.84rem; margin-bottom:0.45rem;">${escapeHtml(a.solution)}</p>
          <button type="button" class="btn btn-sm ${voted ? "btn-primary" : "btn-secondary"}" data-kb-vote="${safeHtml(a.id)}">
            👍 Helpful (${Number(count) || 0})
          </button>
        </div>
      `;
    }).join("");

    container.querySelectorAll("[data-kb-vote]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const kbId = btn.dataset.kbVote;
        const freshVotes = loadKbVotes();
        const voteKey = `${currentUserId}:${kbId}`;
        const nextVoted = !freshVotes[voteKey];
        if (nextVoted) freshVotes[voteKey] = true;
        else delete freshVotes[voteKey];
        localStorage.setItem(KB_VOTES_KEY, JSON.stringify(freshVotes));

        await patch(d => {
          const art = d.kbArticles.find(x => x.id === kbId);
          if (art) {
            art.helpfulCount = Math.max(0, (art.helpfulCount || 0) + (nextVoted ? 1 : -1));
          }
        });
        renderKb(load());
      });
    });
  }

  function renderStatusStepper(status) {
    const steps = ["Open", "In Progress", "Waiting on User", "Resolved"];
    const currentIdx = Math.max(0, steps.indexOf(status === "Closed" ? "Resolved" : status));
    return `
      <div class="stepper" aria-label="Ticket progress">
        ${steps.map((label, idx) => {
          const cls = idx < currentIdx ? "done" : idx === currentIdx ? "active" : "";
          const marker = idx < currentIdx ? "✓" : idx + 1;
          return `<div class="step-item ${cls}"><span class="step-dot">${marker}</span><span>${label}</span></div>`;
        }).join("")}
      </div>
    `;
  }

  const LAST_SEEN_KEY = "employee_last_seen_v1";
  const notifBellBtn = document.getElementById("notifBellBtn");
  const notifPanel = document.getElementById("notifPanel");
  const notifCountEl = document.getElementById("notifCount");
  const notifListEl = document.getElementById("notifList");

  function loadLastSeen() {
    try {
      return JSON.parse(localStorage.getItem(LAST_SEEN_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }

  function markTicketSeen(ticketId) {
    const seen = loadLastSeen();
    seen[`${currentUserId}:${ticketId}`] = Date.now();
    localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(seen));
  }

  function getUnreadUpdates(myTickets) {
    const seen = loadLastSeen();
    return myTickets.filter(t => {
      const lastSeen = seen[`${currentUserId}:${t.id}`] || 0;
      const publicReplies = t.comments.filter(c => !c.internal && c.role !== "Employee");
      const latestAgentReply = publicReplies[publicReplies.length - 1];
      const latestAgentTime = latestAgentReply ? new Date(latestAgentReply.createdAt).getTime() : 0;
      const statusUpdatedTime = t.status !== "Open" ? new Date(t.updatedAt).getTime() : 0;
      return Math.max(latestAgentTime, statusUpdatedTime) > lastSeen;
    });
  }

  function renderNotifications(myTickets) {
    const unread = getUnreadUpdates(myTickets);
    notifCountEl.textContent = String(unread.length);
    notifBellBtn.className = `btn btn-sm ${unread.length ? "btn-primary" : "btn-secondary"}`;

    if (!unread.length) {
      notifListEl.innerHTML = `<div class="muted">You're all caught up!</div>`;
      return;
    }

    notifListEl.innerHTML = unread.map(t => {
      const publicReplies = t.comments.filter(c => !c.internal && c.role !== "Employee");
      const lastReply = publicReplies[publicReplies.length - 1];
      const msg = lastReply ? `${lastReply.author}: "${lastReply.text.slice(0, 55)}"` : `Status updated to ${t.status}`;
      return `
        <div class="comment-item" style="cursor:pointer;" data-notif-ticket="${safeHtml(t.id)}">
          <div class="comment-meta">
            <strong>${escapeHtml(t.id)}</strong>
            <span>${formatTimeAgo(t.updatedAt)}</span>
          </div>
          <div style="font-size:0.8rem;">${escapeHtml(msg)}</div>
        </div>
      `;
    }).join("");

    notifListEl.querySelectorAll("[data-notif-ticket]").forEach(item => {
      item.addEventListener("click", () => {
        notifPanel.style.display = "none";
        openTicketDetail(item.dataset.notifTicket);
      });
    });
  }

  function openTicketDetail(ticketId) {
    markTicketSeen(ticketId);
    render();
    selectedTicketId = ticketId;
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    if (!ticket) return;
    syncTicketQueryParam(ticket.id);

    const publicComments = ticket.comments.filter(c => !c.internal);
    document.getElementById("detailTitle").textContent = `${ticket.id} — ${ticket.title}`;

    const ratingHtml = ticket.status === "Resolved" ? `
      <div class="comment-item" style="margin-top:0.8rem; background:#f0fdf4; border-color:#bbf7d0;">
        <strong>Rate Support Experience:</strong>
        <div class="toolbar" style="margin-top:0.4rem;">
          ${[1, 2, 3, 4, 5].map(n => `
            <button class="btn btn-sm ${ticket.rating === n ? "btn-primary" : "btn-secondary"}" data-rate="${n}">${n} ★</button>
          `).join("")}
          <button class="btn btn-sm btn-danger" id="reopenBtn" style="margin-left:auto;">Reopen Ticket</button>
        </div>
        <div class="toolbar" style="margin-top:0.55rem;">
          <input type="text" id="ratingCommentInput" value="${escapeHtml(ticket.ratingComment || "")}" placeholder="Optional feedback on resolution quality..." style="flex:1;" maxlength="250" />
          <button type="button" id="saveRatingCommentBtn" class="btn btn-secondary btn-sm">Save Feedback</button>
        </div>
      </div>
    ` : "";

    document.getElementById("detailBody").innerHTML = `
      <div class="toolbar" style="margin-bottom:0.85rem;">
        <span class="badge ${priorityBadgeClass(ticket.priority)}">${escapeHtml(ticket.priority)}</span>
        <span class="badge ${statusBadgeClass(ticket.status)}">${escapeHtml(ticket.status)}</span>
        <span class="muted">Category: ${escapeHtml(ticket.category)}</span>
        <span class="muted">Assigned: ${escapeHtml(ticket.assignedToName)}</span>
        <button type="button" class="btn btn-secondary btn-sm" id="cloneTicketBtn" style="margin-left:auto;">Clone / Follow-Up</button>
      </div>
      ${renderStatusStepper(ticket.status)}
      <p style="margin-bottom:1rem; font-size:0.92rem;">${escapeHtml(ticket.description)}</p>
      ${ticket.attachment ? `
        <div class="comment-item" style="margin-bottom:1rem;">
          <div class="comment-meta">
            <strong>📎 ${escapeHtml(ticket.attachment.name)}</strong>
            <span>${Math.max(1, Math.round(ticket.attachment.size / 1024))} KB</span>
          </div>
          ${ticket.attachment.type.startsWith("image/") && safeImageDataUrl(ticket.attachment.dataUrl)
            ? `<img src="${safeImageDataUrl(ticket.attachment.dataUrl)}" alt="Ticket attachment" style="max-width:100%; max-height:180px; border-radius:6px; border:1px solid var(--border);" />`
            : ticket.attachment.textPreview
              ? `<pre style="font-size:0.76rem; white-space:pre-wrap; background:#fff; padding:0.5rem; border-radius:6px; border:1px solid var(--border);">${escapeHtml(ticket.attachment.textPreview)}</pre>`
              : ""}
        </div>
      ` : ""}
      ${ratingHtml}
      <h4 style="margin:1rem 0 0.5rem; font-size:0.9rem;">Conversation (${publicComments.length})</h4>
      <div>
        ${publicComments.length ? publicComments.map(c => `
          <div class="comment-item">
            <div class="comment-meta">
              <strong>${escapeHtml(c.author)} (${escapeHtml(c.role)})</strong>
              <span>${formatTimeAgo(c.createdAt)}</span>
            </div>
            <div>${escapeHtml(c.text)}</div>
          </div>
        `).join("") : `<p class="muted">No replies yet. A support agent will respond shortly.</p>`}
      </div>
      <form id="replyForm" style="margin-top:1rem;">
        <div class="form-group">
          <label for="replyText">Add a Reply</label>
          <textarea id="replyText" rows="3" required placeholder="Share more details or reply to the agent..."></textarea>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Send Reply</button>
      </form>
    `;

    document.getElementById("replyForm").addEventListener("submit", async e => {
      e.preventDefault();
      const user = data.users.find(u => u.id === currentUserId);
      const text = document.getElementById("replyText").value;
      try {
        await addComment(ticket.id, { author: user.name, role: user.role, text, internal: false });
        if (ticket.status === "Waiting on User") {
          await updateTicket(ticket.id, { status: "In Progress" }, user.name);
        }
        openTicketDetail(ticket.id);
        render();
        showToast("Reply sent.");
      } catch (err) {
        showToast("Failed to send reply.", "error");
      }
    });

    document.querySelectorAll("[data-rate]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const user = data.users.find(u => u.id === currentUserId);
        try {
          await updateTicket(ticket.id, { rating: Number(btn.dataset.rate) }, user.name);
          openTicketDetail(ticket.id);
          render();
          showToast(`Rated ${btn.dataset.rate} ★.`);
        } catch (err) {
          showToast("Could not save rating.", "error");
        }
      });
    });

    const saveCommentBtn = document.getElementById("saveRatingCommentBtn");
    if (saveCommentBtn) {
      saveCommentBtn.addEventListener("click", async () => {
        const user = data.users.find(u => u.id === currentUserId);
        const commentVal = document.getElementById("ratingCommentInput").value.trim();
        try {
          await patch(d => {
            const t = d.tickets.find(x => x.id === ticket.id);
            if (t) t.ratingComment = commentVal;
          }, user.name, `Submitted CSAT feedback on ${ticket.id}`);
          openTicketDetail(ticket.id);
          render();
          showToast("Feedback saved.");
        } catch (err) {
          showToast("Could not save feedback.", "error");
        }
      });
    }

    const reopenBtn = document.getElementById("reopenBtn");
    if (reopenBtn) {
      reopenBtn.addEventListener("click", async () => {
        const user = data.users.find(u => u.id === currentUserId);
        try {
          await updateTicket(ticket.id, { status: "Open" }, user.name);
          openTicketDetail(ticket.id);
          render();
          showToast(`${ticket.id} reopened.`);
        } catch (err) {
          showToast("Failed to reopen ticket.", "error");
        }
      });
    }

    document.getElementById("cloneTicketBtn").addEventListener("click", () => {
      detailModal.classList.remove("open");
      document.getElementById("createTicketForm").reset();
      resetCreateFormState();
      titleInput.value = `Follow-up (${ticket.id}): ${ticket.title}`.slice(0, 100);
      if ([...categorySelect.options].some(o => o.value === ticket.category)) {
        categorySelect.value = ticket.category;
      }
      prioritySelect.value = ticket.priority;
      descInput.value = `[Follow-up to ${ticket.id}]\n${ticket.description}`.slice(0, 1000);
      updateCounters();
      updateKbSuggestions();
      updateSlaPreview();
      saveDraft();
      createModal.classList.add("open");
    });

    openModal(detailModal, document.getElementById("closeDetailModal"));
  }

  function render() {
    const data = load();
    renderUserDropdown(data);
    renderCategories(data);
    const myTickets = data.tickets.filter(t => t.createdById === currentUserId);
    renderKpis(myTickets);
    renderTable(myTickets);
    renderKb(data);
    renderNotifications(myTickets);
  }

  employeeSelect.addEventListener("change", () => {
    currentUserId = employeeSelect.value;
    currentPage = 1;
    render();
  });
  const debouncedTicketSearch = debounce(() => {
    currentPage = 1;
    const myTickets = load().tickets.filter(t => t.createdById === currentUserId);
    renderTable(myTickets);
  }, 150);

  const debouncedKbSearch = debounce(() => renderKb(load()), 150);

  searchInput.addEventListener("input", debouncedTicketSearch);
  statusFilter.addEventListener("change", () => {
    currentPage = 1;
    render();
  });
  pageSizeSelect.addEventListener("change", () => {
    pageSize = Number(pageSizeSelect.value) || 10;
    currentPage = 1;
    render();
  });
  prevPageBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      render();
    }
  });
  nextPageBtn.addEventListener("click", () => {
    currentPage += 1;
    render();
  });
  sortSelect.addEventListener("change", () => {
    const [field, dir] = sortSelect.value.split("-");
    sortState = { field, dir };
    render();
  });
  document.querySelectorAll("[data-sort-col]").forEach(th => {
    th.addEventListener("click", () => {
      const col = th.dataset.sortCol;
      sortState = sortState.field === col
        ? { field: col, dir: sortState.dir === "desc" ? "asc" : "desc" }
        : { field: col, dir: col === "status" ? "asc" : "desc" };
      render();
    });
  });
  kbSearch.addEventListener("input", debouncedKbSearch);

  const titleInput = document.getElementById("ticketTitle");
  const descInput = document.getElementById("ticketDescription");
  const prioritySelect = document.getElementById("ticketPriority");
  const slaPreviewBadge = document.getElementById("slaPreviewBadge");
  const titleCounter = document.getElementById("titleCounter");
  const descCounter = document.getElementById("descCounter");
  const titleError = document.getElementById("titleError");
  const descError = document.getElementById("descError");
  const attachmentInput = document.getElementById("ticketAttachment");
  const attachmentPreview = document.getElementById("attachmentPreview");
  let pendingAttachment = null;

  attachmentInput.addEventListener("change", () => {
    const file = attachmentInput.files && attachmentInput.files[0];
    pendingAttachment = null;
    attachmentPreview.innerHTML = "";
    if (!file) return;
    if (file.size > 300 * 1024) {
      attachmentPreview.innerHTML = `<small class="muted" style="color:var(--danger);">File exceeds 300 KB limit.</small>`;
      attachmentInput.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const isImg = file.type.startsWith("image/");
      const safePreviewUrl = isImg ? safeImageDataUrl(reader.result) : "";
      if (isImg && !safePreviewUrl) {
        pendingAttachment = null;
        attachmentPreview.innerHTML = `<small class="muted" style="color:var(--danger);">Only PNG/JPG images are allowed.</small>`;
        attachmentInput.value = "";
        return;
      }
      pendingAttachment = {
        name: file.name,
        size: file.size,
        type: file.type || "text/plain",
        dataUrl: isImg ? safePreviewUrl : null,
        textPreview: isImg ? null : String(reader.result || "").slice(0, 600)
      };
      attachmentPreview.innerHTML = isImg
        ? `<img src="${safePreviewUrl}" alt="Preview" style="max-height:90px; border-radius:6px; border:1px solid var(--border);" />`
        : `<div class="muted">Attached log: ${safeHtml(file.name)} (${Math.max(1, Math.round(file.size / 1024))} KB)</div>`;
    };
    if (file.type.startsWith("image/")) reader.readAsDataURL(file);
    else reader.readAsText(file);
  });

  const kbSuggestionsBox = document.createElement("div");
  kbSuggestionsBox.id = "kbSuggestionsBox";
  kbSuggestionsBox.style.marginTop = "0.45rem";
  titleError.insertAdjacentElement("afterend", kbSuggestionsBox);

  function updateKbSuggestions() {
    const terms = titleInput.value.trim().toLowerCase().split(/\s+/).filter(w => w.length >= 3);
    if (!terms.length) {
      kbSuggestionsBox.innerHTML = "";
      return;
    }
    const articles = load().kbArticles || [];
    const matches = articles.filter(a => {
      const hay = `${a.title} ${a.solution} ${a.category}`.toLowerCase();
      return terms.some(term => hay.includes(term));
    }).slice(0, 2);

    if (!matches.length) {
      kbSuggestionsBox.innerHTML = "";
      return;
    }

    kbSuggestionsBox.innerHTML = `
      <div class="comment-item" style="background:#eff6ff; border-color:#bfdbfe; margin:0;">
        <div class="comment-meta">
          <strong>💡 Quick Self-Help Suggestions</strong>
          <span>Try before submitting</span>
        </div>
        ${matches.map(m => `
          <div style="font-size:0.82rem; margin-top:0.35rem;">
            <strong>${escapeHtml(m.title)}:</strong> ${escapeHtml(m.solution)}
          </div>
        `).join("")}
      </div>
    `;
  }

  function updateSlaPreview() {
    const policies = load().slaPolicies || {};
    const prio = prioritySelect.value;
    const rule = policies[prio];
    if (!rule) {
      slaPreviewBadge.innerHTML = "";
      return;
    }
    slaPreviewBadge.innerHTML = `<span class="badge ${priorityBadgeClass(prio)}">SLA Target: ${Number(rule.responseHours) || 0}h response / ${Number(rule.resolutionHours) || 0}h resolution</span>`;
  }

  function updateCounters() {
    titleCounter.textContent = `${titleInput.value.length} / 100`;
    descCounter.textContent = `${descInput.value.length} / 1000`;
  }

  function validateTicketForm() {
    const title = titleInput.value.trim();
    const desc = descInput.value.trim();
    let valid = true;

    if (title.length < 5) {
      titleError.textContent = "Issue title must be at least 5 characters (excluding spaces).";
      titleError.style.display = "block";
      valid = false;
    } else {
      titleError.style.display = "none";
    }

    if (desc.length < 15) {
      descError.textContent = "Description must be at least 15 characters with issue details.";
      descError.style.display = "block";
      valid = false;
    } else {
      descError.style.display = "none";
    }

    return valid;
  }

  const categorySelect = document.getElementById("ticketCategory");

  function getDraftKey() {
    return `employee_ticket_draft_${currentUserId}`;
  }

  function saveDraft() {
    const draft = {
      title: titleInput.value,
      category: categorySelect.value,
      priority: prioritySelect.value,
      description: descInput.value
    };
    if (!draft.title && !draft.description) {
      localStorage.removeItem(getDraftKey());
      return;
    }
    localStorage.setItem(getDraftKey(), JSON.stringify(draft));
  }

  function clearDraft() {
    localStorage.removeItem(getDraftKey());
  }

  function restoreDraft() {
    try {
      const raw = localStorage.getItem(getDraftKey());
      if (!raw) return false;
      const draft = JSON.parse(raw);
      if (draft.title) titleInput.value = draft.title;
      if (draft.description) descInput.value = draft.description;
      if (draft.category && [...categorySelect.options].some(o => o.value === draft.category)) {
        categorySelect.value = draft.category;
      }
      if (draft.priority) prioritySelect.value = draft.priority;
      updateCounters();
      updateKbSuggestions();
      updateSlaPreview();
      return Boolean(draft.title || draft.description);
    } catch (e) {
      return false;
    }
  }

  function resetCreateFormState() {
    titleError.style.display = "none";
    descError.style.display = "none";
    kbSuggestionsBox.innerHTML = "";
    pendingAttachment = null;
    attachmentInput.value = "";
    attachmentPreview.innerHTML = "";
    updateCounters();
    updateSlaPreview();
  }

  categorySelect.addEventListener("change", saveDraft);
  prioritySelect.addEventListener("change", () => {
    updateSlaPreview();
    saveDraft();
  });

  const debouncedKbSuggestions = debounce(updateKbSuggestions, 150);

  titleInput.addEventListener("input", () => {
    updateCounters();
    debouncedKbSuggestions();
    saveDraft();
    if (titleInput.value.trim().length >= 5) titleError.style.display = "none";
  });

  descInput.addEventListener("input", () => {
    updateCounters();
    saveDraft();
    if (descInput.value.trim().length >= 15) descError.style.display = "none";
  });

  document.getElementById("newTicketBtn").addEventListener("click", () => {
    if (!isEmployeeActive(load(), currentUserId)) {
      render();
      showToast("Disabled account cannot raise tickets.", "error");
      return;
    }
    document.getElementById("createTicketForm").reset();
    resetCreateFormState();
    restoreDraft();
    openModal(createModal, titleInput);
  });
  document.getElementById("closeCreateModal").addEventListener("click", () => closeModal(createModal));
  document.getElementById("closeDetailModal").addEventListener("click", () => closeModal(detailModal));

  [createModal, detailModal].forEach(modal => {
    modal.addEventListener("click", e => {
      if (e.target === modal) closeModal(modal);
    });
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (createModal.classList.contains("open")) closeModal(createModal);
      else if (detailModal.classList.contains("open")) closeModal(detailModal);
      else if (notifPanel.style.display !== "none") {
        notifPanel.style.display = "none";
        notifBellBtn.focus();
      }
      return;
    }

    const tag = (document.activeElement && document.activeElement.tagName) || "";
    const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
    if (isTyping || createModal.classList.contains("open") || detailModal.classList.contains("open")) return;

    if (e.key === "/") {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (e.key === "n" || e.key === "N") {
      e.preventDefault();
      document.getElementById("newTicketBtn").click();
    }
  });

  document.getElementById("createTicketForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (!isEmployeeActive(load(), currentUserId)) {
      closeModal(createModal);
      render();
      showToast("Ticket blocked: employee account is disabled.", "error");
      return;
    }
    if (!validateTicketForm()) return;

    try {
      const created = await createTicket({
        title: titleInput.value.trim(),
        category: categorySelect.value,
        priority: prioritySelect.value,
        description: descInput.value.trim(),
        createdById: currentUserId
      });
      if (pendingAttachment && created) {
        const attachmentCopy = pendingAttachment;
        await patch(d => {
          const target = d.tickets.find(t => t.id === created.id);
          if (target) target.attachment = attachmentCopy;
        });
      }
      clearDraft();
      e.target.reset();
      resetCreateFormState();
      closeModal(createModal);
      render();
      showToast(`Ticket ${created.id} submitted.`);
    } catch (err) {
      showToast("Failed to submit ticket.", "error");
    }
  });

  notifBellBtn.addEventListener("click", () => {
    notifPanel.style.display = notifPanel.style.display === "none" ? "block" : "none";
  });

  document.getElementById("markAllReadBtn").addEventListener("click", () => {
    const myTickets = load().tickets.filter(t => t.createdById === currentUserId);
    myTickets.forEach(t => markTicketSeen(t.id));
    render();
  });

  document.addEventListener("click", e => {
    if (!notifPanel.contains(e.target) && !notifBellBtn.contains(e.target)) {
      notifPanel.style.display = "none";
    }
  });

  const ticketsToolbar = statusFilter.parentElement;
  const exportJsonBtn = document.createElement("button");
  exportJsonBtn.type = "button";
  exportJsonBtn.className = "btn btn-secondary btn-sm";
  exportJsonBtn.textContent = "Export JSON";
  exportJsonBtn.addEventListener("click", () => {
    const myTickets = load().tickets.filter(t => t.createdById === currentUserId);
    const blob = new Blob([JSON.stringify(myTickets, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `my-tickets-${currentUserId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  const printTicketsBtn = document.createElement("button");
  printTicketsBtn.type = "button";
  printTicketsBtn.className = "btn btn-secondary btn-sm";
  printTicketsBtn.textContent = "Print";
  printTicketsBtn.addEventListener("click", () => window.print());

  ticketsToolbar.appendChild(exportJsonBtn);
  ticketsToolbar.appendChild(printTicketsBtn);

  function handleDeepLinkFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const ticketParam = (params.get("ticket") || "").trim();
    if (!ticketParam) return;
    const data = load();
    const target = data.tickets.find(t => t.id.toLowerCase() === ticketParam.toLowerCase());
    if (!target) {
      showToast(`Ticket "${ticketParam}" not found.`, "error");
      return;
    }
    if (target.createdById && target.createdById !== currentUserId) {
      currentUserId = target.createdById;
      render();
    }
    openTicketDetail(target.id);
  }

  window.addEventListener("storage", render);
  render();
  handleDeepLinkFromUrl();
})();
