(function () {
  const { load, save, reset, patch, addAudit, formatTimeAgo, escapeHtml } = window.HelpdeskStore;
  const SUPPORT_GROUPS = ["L1 Desk", "Network", "Hardware", "Security"];
  const USERS_PER_PAGE = 8;
  const AUDIT_PER_PAGE = 10;
  let userCurrentPage = 1;
  let auditCurrentPage = 1;

  function sanitizeText(value, maxLen = 200) {
    return String(value ?? "")
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]*>/g, "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLen);
  }

  function sanitizeUrl(value) {
    const cleaned = String(value ?? "").trim();
    if (!cleaned) return "";
    try {
      const parsed = new URL(cleaned);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
    } catch {
      return "";
    }
  }

  function setAccessibleError(errorEl, message, inputIds = []) {
    if (!errorEl) return;
    if (message) {
      errorEl.textContent = message;
      errorEl.style.display = "block";
      errorEl.setAttribute("role", "alert");
      errorEl.setAttribute("aria-live", "polite");
      inputIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.setAttribute("aria-invalid", "true");
        if (errorEl.id) el.setAttribute("aria-describedby", errorEl.id);
      });
    } else {
      errorEl.textContent = "";
      errorEl.style.display = "none";
      inputIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.removeAttribute("aria-invalid");
      });
    }
  }

  function renderPagination(container, currentPage, totalItems, pageSize, onPageChange) {
    if (!container) return;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (totalItems <= pageSize) {
      container.innerHTML = "";
      container.style.display = "none";
      return;
    }
    const start = (currentPage - 1) * pageSize + 1;
    const end = Math.min(totalItems, currentPage * pageSize);
    container.style.display = "flex";
    container.innerHTML = `
      <span class="muted">Showing ${start}–${end} of ${totalItems}</span>
      <div class="toolbar">
        <button type="button" class="btn btn-secondary btn-sm" data-pg-prev ${currentPage <= 1 ? "disabled" : ""}>Prev</button>
        <span class="muted">Page ${currentPage} / ${totalPages}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-pg-next ${currentPage >= totalPages ? "disabled" : ""}>Next</button>
      </div>
    `;
    const prevBtn = container.querySelector("[data-pg-prev]");
    const nextBtn = container.querySelector("[data-pg-next]");
    if (prevBtn) prevBtn.addEventListener("click", () => onPageChange(Math.max(1, currentPage - 1)));
    if (nextBtn) nextBtn.addEventListener("click", () => onPageChange(Math.min(totalPages, currentPage + 1)));
  }

  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    document.querySelectorAll(".modal-backdrop.open").forEach(m => m.classList.remove("open"));
  });

  function getAdminService() {
    if (window.AdminService) return Promise.resolve(window.AdminService);
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-admin-service="true"]');
      if (existing) {
        existing.addEventListener("load", () => resolve(window.AdminService), { once: true });
        existing.addEventListener("error", reject, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "service.js";
      script.dataset.adminService = "true";
      script.onload = () => resolve(window.AdminService);
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  getAdminService().catch(() => {});

  const toastContainer = document.createElement("div");
  toastContainer.className = "admin-toast-container";
  toastContainer.setAttribute("aria-live", "polite");
  document.body.appendChild(toastContainer);

  function showToast(message, isError = false) {
    const el = document.createElement("div");
    el.className = `admin-toast${isError ? " admin-toast-error" : ""}`;
    el.setAttribute("role", isError ? "alert" : "status");
    el.textContent = message;
    toastContainer.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 220);
    }, 2800);
  }

  const dirtyForms = new Set();
  const TRACKED_FORM_IDS = ["slaForm", "slaModeForm", "ticketIdForm", "notificationsForm", "kbForm", "cannedForm"];

  function setFormDirty(formId, isDirty) {
    const form = document.getElementById(formId);
    if (!form) return;
    if (isDirty) dirtyForms.add(formId);
    else dirtyForms.delete(formId);

    const card = form.closest("section.card");
    const heading = card ? card.querySelector(".card-header h3") : null;
    if (!heading) return;
    const badgeId = `unsaved-${formId}`;
    let badge = document.getElementById(badgeId);
    const anyDirtyInCard = Array.from(dirtyForms).some(id => {
      const f = document.getElementById(id);
      return f && f.closest("section.card") === card;
    });
    if (anyDirtyInCard && !badge) {
      badge = document.createElement("span");
      badge.id = badgeId;
      badge.className = "unsaved-badge";
      badge.textContent = "Unsaved";
      heading.appendChild(badge);
    } else if (!anyDirtyInCard && badge) {
      badge.remove();
    }
  }

  function bindDirtyTracking() {
    TRACKED_FORM_IDS.forEach(id => {
      const form = document.getElementById(id);
      if (!form || form.dataset.dirtyBound) return;
      form.dataset.dirtyBound = "true";
      form.addEventListener("input", () => setFormDirty(id, true));
      form.addEventListener("change", () => setFormDirty(id, true));
    });
  }

  window.addEventListener("beforeunload", e => {
    if (dirtyForms.size > 0) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  function renderKpis(data) {
    const activeUsers = data.users.filter(u => u.active).length;
    const agents = data.users.filter(u => u.role === "Support Agent" && u.active).length;

    document.getElementById("adminKpis").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Users</div><div class="kpi-value">${data.users.length}</div><div class="kpi-sub">${activeUsers} active accounts</div></div>
      <div class="kpi-card"><div class="kpi-label">Support Agents</div><div class="kpi-value">${agents}</div><div class="kpi-sub">Available technicians</div></div>
      <div class="kpi-card"><div class="kpi-label">Ticket Categories</div><div class="kpi-value">${data.categories.length}</div><div class="kpi-sub">Synced with Employee Portal</div></div>
      <div class="kpi-card"><div class="kpi-label">Audit Events</div><div class="kpi-value">${data.auditLogs.length}</div><div class="kpi-sub">Tracked system changes</div></div>
    `;
  }

  function renderCategories(data) {
    const container = document.getElementById("categoryList");
    container.innerHTML = data.categories.map((cat, idx) => `
      <div class="comment-item" style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
        <span>${escapeHtml(cat)}</span>
        <div class="toolbar">
          <button type="button" class="btn btn-secondary btn-sm" data-rename-cat="${idx}">Rename</button>
          <button type="button" class="btn btn-danger btn-sm" data-del-cat="${idx}" ${data.categories.length <= 1 ? "disabled" : ""}>Remove</button>
        </div>
      </div>
    `).join("");

    container.querySelectorAll("[data-rename-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.renameCat);
        const fresh = load();
        const oldName = fresh.categories[idx];
        if (!oldName) return;
        const entered = window.prompt(`Rename category "${oldName}" to:`, oldName);
        if (entered === null) return;
        const nextName = sanitizeText(entered, 60);
        if (!nextName || nextName === oldName) return;
        if (fresh.categories.some((c, i) => i !== idx && c.toLowerCase() === nextName.toLowerCase())) {
          window.alert(`Category "${nextName}" already exists.`);
          return;
        }
        getAdminService()
          .then(svc => svc.renameCategory(idx, nextName))
          .then(render);
      });
    });

    container.querySelectorAll("[data-del-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        getAdminService()
          .then(svc => svc.removeCategory(Number(btn.dataset.delCat)))
          .then(render);
      });
    });
  }

  function renderSla(data) {
    const priorities = ["Critical", "High", "Medium", "Low"];
    document.getElementById("slaRows").innerHTML = priorities.map(p => {
      const rule = data.slaPolicies[p] || { responseHours: 1, resolutionHours: 4 };
      return `
        <div class="form-row" style="margin-bottom:0.65rem; align-items:end;">
          <div class="form-group" style="margin:0;">
            <label>${p} — First Response (hrs)</label>
            <input type="number" min="1" id="resp_${p}" value="${rule.responseHours}" required />
          </div>
          <div class="form-group" style="margin:0;">
            <label>${p} — Resolution (hrs)</label>
            <input type="number" min="1" id="res_${p}" value="${rule.resolutionHours}" required />
          </div>
        </div>
      `;
    }).join("");
  }

  const userSearchInput = document.getElementById("userSearchInput");
  const userRoleFilter = document.getElementById("userRoleFilter");
  const userStatusFilter = document.getElementById("userStatusFilter");
  const userFilterCount = document.getElementById("userFilterCount");

  function isLastActiveAdmin(users, userId) {
    const activeAdmins = (users || []).filter(u => u.role === "System Admin" && u.active);
    return activeAdmins.length <= 1 && activeAdmins.some(u => u.id === userId);
  }

  function renderUsers(data) {
    const query = (userSearchInput.value || "").trim().toLowerCase();
    const roleFilter = userRoleFilter.value;
    const statusFilter = userStatusFilter.value;

    const filteredUsers = data.users.filter(u => {
      const matchesRole = roleFilter === "ALL" || u.role === roleFilter;
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && u.active) ||
        (statusFilter === "DISABLED" && !u.active);
      const matchesQuery =
        !query ||
        u.name.toLowerCase().includes(query) ||
        u.email.toLowerCase().includes(query) ||
        u.department.toLowerCase().includes(query) ||
        (u.supportGroup || "").toLowerCase().includes(query);
      return matchesRole && matchesStatus && matchesQuery;
    });

    if (userFilterCount) {
      userFilterCount.textContent = `Showing ${filteredUsers.length} of ${data.users.length}`;
    }

    const tbody = document.getElementById("usersTableBody");
    const usersTableWrap = tbody.closest(".table-wrap");
    let usersPagination = document.getElementById("usersPagination");
    if (!usersPagination && usersTableWrap) {
      usersPagination = document.createElement("div");
      usersPagination.id = "usersPagination";
      usersPagination.className = "pagination-bar";
      usersTableWrap.parentNode.insertBefore(usersPagination, usersTableWrap.nextSibling);
    }

    if (!filteredUsers.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No users match your search or role filters.</td></tr>`;
      renderPagination(usersPagination, 1, 0, USERS_PER_PAGE, () => {});
      return;
    }

    const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PER_PAGE));
    if (userCurrentPage > totalUserPages) userCurrentPage = totalUserPages;
    const pagedUsers = filteredUsers.slice((userCurrentPage - 1) * USERS_PER_PAGE, userCurrentPage * USERS_PER_PAGE);

    renderPagination(usersPagination, userCurrentPage, filteredUsers.length, USERS_PER_PAGE, nextPage => {
      userCurrentPage = nextPage;
      renderUsers(load());
    });

    tbody.innerHTML = pagedUsers.map(u => {
      const openCount = data.tickets.filter(t => t.assignedToId === u.id && t.status !== "Resolved" && t.status !== "Closed").length;
      return `
      <tr>
        <td><strong>${escapeHtml(u.name)}</strong>${openCount ? ` <span class="badge prio-medium">${openCount} open</span>` : ""}</td>
        <td class="muted">${escapeHtml(u.email)}</td>
        <td>
          <select data-role-user="${u.id}">
            ${["Employee", "Support Agent", "IT Manager", "System Admin"].map(r => `<option value="${r}" ${u.role === r ? "selected" : ""}>${r}</option>`).join("")}
          </select>
        </td>
        <td>
          <div>${escapeHtml(u.department)}</div>
          ${u.role === "Support Agent" ? `
            <select data-group-user="${u.id}" aria-label="Support group for ${escapeHtml(u.name)}" style="margin-top:0.3rem; font-size:0.78rem; padding:0.2rem 0.45rem;">
              <option value="">No Group</option>
              ${SUPPORT_GROUPS.map(g => `<option value="${g}" ${u.supportGroup === g ? "selected" : ""}>${g}</option>`).join("")}
            </select>
          ` : ""}
        </td>
        <td>${u.active ? `<span class="badge badge-resolved">Active</span>` : `<span class="badge badge-closed">Disabled</span>`}</td>
        <td>
          <div class="toolbar">
            <button class="btn btn-secondary btn-sm" data-edit-user="${u.id}">Edit</button>
            <button class="btn btn-secondary btn-sm" data-toggle-user="${u.id}">
              ${u.active ? "Disable" : "Enable"}
            </button>
          </div>
        </td>
      </tr>
    `;
    }).join("");

    tbody.querySelectorAll("[data-role-user]").forEach(sel => {
      sel.addEventListener("change", () => {
        const fresh = load();
        const user = fresh.users.find(u => u.id === sel.dataset.roleUser);
        if (user && sel.value !== "System Admin" && isLastActiveAdmin(fresh.users, user.id)) {
          showToast("Blocked: Cannot downgrade the last active System Admin.", true);
          sel.value = "System Admin";
          return;
        }
        getAdminService()
          .then(svc => svc.setUserRole(sel.dataset.roleUser, sel.value))
          .then(render);
      });
    });

    tbody.querySelectorAll("[data-group-user]").forEach(sel => {
      sel.addEventListener("change", () => {
        const groupVal = sel.value;
        patch(d => {
          const user = d.users.find(u => u.id === sel.dataset.groupUser);
          if (user) {
            user.supportGroup = groupVal || null;
            addAudit(d, "System Admin", `Assigned ${user.name} to ${groupVal || "No Support Group"}`);
          }
        });
        render();
      });
    });

    tbody.querySelectorAll("[data-edit-user]").forEach(btn => {
      btn.addEventListener("click", () => openEditUserModal(btn.dataset.editUser));
    });

    tbody.querySelectorAll("[data-toggle-user]").forEach(btn => {
      btn.addEventListener("click", () => {
        const fresh = load();
        const user = fresh.users.find(u => u.id === btn.dataset.toggleUser);
        if (!user) return;
        if (user.active) {
          if (isLastActiveAdmin(fresh.users, user.id)) {
            showToast("Blocked: Cannot disable the last active System Admin.", true);
            return;
          }
          const openAssigned = fresh.tickets.filter(
            t => t.assignedToId === user.id && t.status !== "Resolved" && t.status !== "Closed"
          );
          if (openAssigned.length > 0) {
            const ids = openAssigned.slice(0, 5).map(t => t.id).join(", ");
            const ok = window.confirm(
              `${user.name} still has ${openAssigned.length} open ticket(s) (${ids}). Disable account anyway?`
            );
            if (!ok) return;
          }
        }
        getAdminService()
          .then(svc => svc.toggleUserActive(user.id))
          .then(render);
      });
    });
  }

  const ROLE_MATRIX = [
    ["Raise & Track Own Tickets", true, true, true, true],
    ["View Self-Help Knowledge Base", true, true, true, true],
    ["Claim & Resolve Support Queue", false, true, true, false],
    ["Post Internal Agent Notes", false, true, true, false],
    ["Reassign & Escalate Tickets", false, false, true, false],
    ["Export SLA & Workload Reports", false, false, true, true],
    ["Manage Users, Categories & SLAs", false, false, false, true]
  ];

  function renderPermissionsMatrix() {
    const tbody = document.getElementById("permissionsMatrixBody");
    if (!tbody) return;
    const cell = allowed => allowed
      ? `<span class="perm-yes" aria-label="Allowed">✓ Allowed</span>`
      : `<span class="perm-no" aria-label="Not allowed">—</span>`;
    tbody.innerHTML = ROLE_MATRIX.map(([cap, emp, ag, mgr, adm]) => `
      <tr>
        <td><strong>${escapeHtml(cap)}</strong></td>
        <td>${cell(emp)}</td>
        <td>${cell(ag)}</td>
        <td>${cell(mgr)}</td>
        <td>${cell(adm)}</td>
      </tr>
    `).join("");
  }

  function renderRoutingRules(data) {
    const tbody = document.getElementById("routingRulesBody");
    if (!tbody) return;
    const agents = (data.users || []).filter(u => u.role === "Support Agent" && u.active);
    const rules = data.routingRules || {};

    tbody.innerHTML = (data.categories || []).map(cat => {
      const assignedId = rules[cat] || "";
      const assignedAgent = agents.find(a => a.id === assignedId);
      return `
        <tr>
          <td><strong>${escapeHtml(cat)}</strong></td>
          <td>
            <select data-route-cat="${escapeHtml(cat)}" aria-label="Default assignee for ${escapeHtml(cat)}">
              <option value="">Manual / Unassigned Queue</option>
              ${agents.map(a => `<option value="${a.id}" ${assignedId === a.id ? "selected" : ""}>${escapeHtml(a.name)}${a.supportGroup ? ` (${escapeHtml(a.supportGroup)})` : ""}</option>`).join("")}
            </select>
          </td>
          <td>
            ${assignedAgent
              ? `<span class="badge badge-resolved">Auto → ${escapeHtml(assignedAgent.name)}</span>`
              : `<span class="badge badge-closed">Manual Queue</span>`}
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-route-cat]").forEach(sel => {
      sel.addEventListener("change", () => {
        const category = sel.dataset.routeCat;
        const agentId = sel.value || null;
        patch(d => {
          if (!d.routingRules) d.routingRules = {};
          if (agentId) d.routingRules[category] = agentId;
          else delete d.routingRules[category];
          const agent = (d.users || []).find(u => u.id === agentId);
          addAudit(d, "System Admin", `Updated auto-routing for "${category}" to ${agent ? agent.name : "Manual Queue"}`);
        });
        render();
      });
    });
  }

  function renderKbArticles(data) {
    const catSelect = document.getElementById("kbCategory");
    const listEl = document.getElementById("kbList");
    if (!catSelect || !listEl) return;

    const currentCat = catSelect.value;
    catSelect.innerHTML = (data.categories || []).map(c =>
      `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`
    ).join("");
    if (currentCat && (data.categories || []).includes(currentCat)) {
      catSelect.value = currentCat;
    }

    const articles = data.kbArticles || [];
    if (!articles.length) {
      listEl.innerHTML = `<div class="empty-state">No knowledge base articles yet.</div>`;
      return;
    }

    listEl.innerHTML = articles.map(kb => `
      <div class="comment-item" style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem;">
        <div style="flex:1;">
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap; margin-bottom:0.25rem;">
            <strong>${escapeHtml(kb.title)}</strong>
            <span class="badge badge-resolved">${escapeHtml(kb.category)}</span>
            <span class="muted" style="font-size:0.78rem;">${kb.helpfulCount || 0} helpful</span>
          </div>
          <div style="font-size:0.86rem;">${escapeHtml(kb.solution)}</div>
        </div>
        <div class="toolbar">
          <button type="button" class="btn btn-secondary btn-sm" data-edit-kb="${escapeHtml(kb.id)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-del-kb="${escapeHtml(kb.id)}">Delete</button>
        </div>
      </div>
    `).join("");

    listEl.querySelectorAll("[data-edit-kb]").forEach(btn => {
      btn.addEventListener("click", () => {
        const fresh = load();
        const kb = (fresh.kbArticles || []).find(a => a.id === btn.dataset.editKb);
        if (!kb) return;
        document.getElementById("kbId").value = kb.id;
        document.getElementById("kbTitle").value = kb.title;
        document.getElementById("kbCategory").value = kb.category;
        document.getElementById("kbSolution").value = kb.solution;
        document.getElementById("kbSubmitBtn").textContent = "Save Changes";
        document.getElementById("kbCancelBtn").style.display = "";
      });
    });

    listEl.querySelectorAll("[data-del-kb]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.delKb;
        patch(d => {
          d.kbArticles = d.kbArticles || [];
          const idx = d.kbArticles.findIndex(a => a.id === id);
          if (idx === -1) return;
          const [removed] = d.kbArticles.splice(idx, 1);
          addAudit(d, "System Admin", `Deleted KB article "${removed.title}"`);
        });
        resetKbForm();
        render();
      });
    });
  }

  function resetKbForm() {
    const form = document.getElementById("kbForm");
    if (!form) return;
    form.reset();
    document.getElementById("kbId").value = "";
    document.getElementById("kbSubmitBtn").textContent = "Add Article";
    document.getElementById("kbCancelBtn").style.display = "none";
  }

  document.getElementById("kbCancelBtn").addEventListener("click", resetKbForm);

  document.getElementById("kbForm").addEventListener("submit", e => {
    e.preventDefault();
    const id = document.getElementById("kbId").value;
    const title = sanitizeText(document.getElementById("kbTitle").value, 140);
    const category = document.getElementById("kbCategory").value;
    const solution = sanitizeText(document.getElementById("kbSolution").value, 2000);
    if (!title || !category || !solution) return;

    patch(d => {
      d.kbArticles = d.kbArticles || [];
      if (id) {
        const target = d.kbArticles.find(a => a.id === id);
        if (target) {
          target.title = title;
          target.category = category;
          target.solution = solution;
          addAudit(d, "System Admin", `Updated KB article "${title}"`);
        }
      } else {
        d.kbArticles.unshift({
          id: "kb" + Date.now(),
          title,
          category,
          solution,
          helpfulCount: 0
        });
        addAudit(d, "System Admin", `Added KB article "${title}"`);
      }
    });
    resetKbForm();
    render();
  });

  function renderCannedResponses(data) {
    const listEl = document.getElementById("cannedList");
    if (!listEl) return;
    const templates = data.cannedResponses || [];
    if (!templates.length) {
      listEl.innerHTML = `<div class="empty-state">No canned response templates yet.</div>`;
      return;
    }
    listEl.innerHTML = templates.map((text, idx) => `
      <div class="comment-item" style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem;">
        <div style="flex:1; font-size:0.86rem;">${escapeHtml(text)}</div>
        <div class="toolbar">
          <button type="button" class="btn btn-secondary btn-sm" data-edit-canned="${idx}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-del-canned="${idx}">Delete</button>
        </div>
      </div>
    `).join("");

    listEl.querySelectorAll("[data-edit-canned]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.editCanned);
        const fresh = load();
        const text = (fresh.cannedResponses || [])[idx];
        if (text === undefined) return;
        document.getElementById("cannedIndex").value = String(idx);
        document.getElementById("cannedText").value = text;
        document.getElementById("cannedSubmitBtn").textContent = "Save Changes";
        document.getElementById("cannedCancelBtn").style.display = "";
      });
    });

    listEl.querySelectorAll("[data-del-canned]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.delCanned);
        patch(d => {
          d.cannedResponses = d.cannedResponses || [];
          if (idx < 0 || idx >= d.cannedResponses.length) return;
          d.cannedResponses.splice(idx, 1);
          addAudit(d, "System Admin", `Deleted canned response template #${idx + 1}`);
        });
        resetCannedForm();
        render();
      });
    });
  }

  function resetCannedForm() {
    const form = document.getElementById("cannedForm");
    if (!form) return;
    form.reset();
    document.getElementById("cannedIndex").value = "";
    document.getElementById("cannedSubmitBtn").textContent = "Add Template";
    document.getElementById("cannedCancelBtn").style.display = "none";
  }

  document.getElementById("cannedCancelBtn").addEventListener("click", resetCannedForm);

  document.getElementById("cannedForm").addEventListener("submit", e => {
    e.preventDefault();
    const idxRaw = document.getElementById("cannedIndex").value;
    const text = sanitizeText(document.getElementById("cannedText").value, 600);
    if (!text) return;

    patch(d => {
      d.cannedResponses = d.cannedResponses || [];
      if (idxRaw !== "") {
        const idx = Number(idxRaw);
        if (idx >= 0 && idx < d.cannedResponses.length) {
          d.cannedResponses[idx] = text;
          addAudit(d, "System Admin", `Updated canned response template #${idx + 1}`);
        }
      } else {
        d.cannedResponses.push(text);
        addAudit(d, "System Admin", "Added global canned response template");
      }
    });
    resetCannedForm();
    render();
  });

  const auditKeywordInput = document.getElementById("auditKeywordInput");
  const auditActorFilter = document.getElementById("auditActorFilter");
  const auditFilterCount = document.getElementById("auditFilterCount");

  function getFilteredAuditLogs(data) {
    const logs = data.auditLogs || [];
    const keyword = (auditKeywordInput ? auditKeywordInput.value : "").trim().toLowerCase();
    const actor = auditActorFilter ? auditActorFilter.value : "ALL";
    return logs.filter(a => {
      const matchesActor = actor === "ALL" || a.actor === actor;
      const matchesKeyword =
        !keyword ||
        (a.action || "").toLowerCase().includes(keyword) ||
        (a.actor || "").toLowerCase().includes(keyword);
      return matchesActor && matchesKeyword;
    });
  }

  const auditCardEl = document.getElementById("auditList").closest("section.card");
  const ticketIdCard = document.createElement("section");
  ticketIdCard.className = "card";
  ticketIdCard.id = "ticketIdSettingsCard";
  ticketIdCard.innerHTML = `
    <div class="card-header">
      <h3>Ticket ID Prefix &amp; Sequence</h3>
      <span class="muted">Customize ticket identifier format (e.g., TKT-1001 vs IT-2001)</span>
    </div>
    <div class="card-body">
      <form id="ticketIdForm">
        <div class="form-row" style="margin-bottom:0.65rem; align-items:end;">
          <div class="form-group" style="margin:0;">
            <label for="ticketPrefixInput">Ticket ID Prefix</label>
            <input type="text" id="ticketPrefixInput" maxlength="12" required placeholder="TKT-" />
          </div>
          <div class="form-group" style="margin:0;">
            <label for="ticketSeqInput">Sequence Start</label>
            <input type="number" id="ticketSeqInput" min="1" step="1" required placeholder="1001" />
          </div>
        </div>
        <div class="toolbar" style="justify-content:space-between;">
          <span class="muted" style="font-size:0.84rem;">Preview: <strong id="ticketIdPreview">TKT-1001</strong></span>
          <button type="submit" class="btn btn-primary btn-sm">Save Format</button>
        </div>
        <small id="ticketIdError" style="color:var(--danger); display:none; margin-top:0.4rem;"></small>
      </form>
    </div>
  `;
  auditCardEl.parentNode.insertBefore(ticketIdCard, auditCardEl);

  const ticketPrefixInput = document.getElementById("ticketPrefixInput");
  const ticketSeqInput = document.getElementById("ticketSeqInput");
  const ticketIdPreview = document.getElementById("ticketIdPreview");
  const ticketIdError = document.getElementById("ticketIdError");

  function updateTicketIdPreview() {
    const prefix = (ticketPrefixInput.value || "TKT-").trim() || "TKT-";
    const seq = Math.max(1, Number(ticketSeqInput.value) || 1001);
    ticketIdPreview.textContent = `${prefix}${seq}`;
  }

  function renderTicketIdSettings(data) {
    const settings = data.settings || {};
    ticketPrefixInput.value = settings.ticketPrefix || "TKT-";
    ticketSeqInput.value = settings.ticketSequenceStart || 1001;
    ticketIdError.style.display = "none";
    updateTicketIdPreview();
  }

  ticketPrefixInput.addEventListener("input", updateTicketIdPreview);
  ticketSeqInput.addEventListener("input", updateTicketIdPreview);

  document.getElementById("ticketIdForm").addEventListener("submit", e => {
    e.preventDefault();
    const prefix = ticketPrefixInput.value.trim().toUpperCase();
    const seq = Number(ticketSeqInput.value);

    if (!/^[A-Z0-9]+[-_]?$/.test(prefix)) {
      ticketIdError.textContent = "Prefix must use letters/numbers and optional trailing - or _ (e.g., TKT-, IT-).";
      ticketIdError.style.display = "block";
      return;
    }
    if (!Number.isInteger(seq) || seq < 1) {
      ticketIdError.textContent = "Sequence start must be a positive whole number.";
      ticketIdError.style.display = "block";
      return;
    }

    ticketIdError.style.display = "none";
    patch(d => {
      d.settings = {
        ...(d.settings || {}),
        ticketPrefix: prefix,
        ticketSequenceStart: seq
      };
      addAudit(d, "System Admin", `Updated ticket ID format to "${prefix}${seq}"`);
    });
    setFormDirty("ticketIdForm", false);
    showToast(`Ticket ID format saved (${prefix}${seq}).`);
    render();
  });

  const notificationsForm = document.getElementById("notificationsForm");
  const slackWebhookInput = document.getElementById("slackWebhookInput");
  const teamsWebhookInput = document.getElementById("teamsWebhookInput");
  const notifyEmailInput = document.getElementById("notifyEmailInput");
  const trigCritical = document.getElementById("trigCritical");
  const trigSlaBreach = document.getElementById("trigSlaBreach");
  const trigNewTicket = document.getElementById("trigNewTicket");
  const trigResolved = document.getElementById("trigResolved");
  const notificationsError = document.getElementById("notificationsError");

  function isValidHttpUrl(value) {
    if (!value) return true;
    try {
      const u = new URL(value);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }

  function renderNotificationsSettings(data) {
    if (!notificationsForm) return;
    const notif = (data.settings && data.settings.notifications) || {};
    const triggers = notif.triggers || {};
    slackWebhookInput.value = notif.slackWebhookUrl || "";
    teamsWebhookInput.value = notif.teamsWebhookUrl || "";
    notifyEmailInput.value = notif.alertEmail || "";
    trigCritical.checked = triggers.onCritical !== false;
    trigSlaBreach.checked = triggers.onSlaBreach !== false;
    trigNewTicket.checked = Boolean(triggers.onNewTicket);
    trigResolved.checked = Boolean(triggers.onResolved);
    notificationsError.style.display = "none";
  }

  if (notificationsForm) {
    notificationsForm.addEventListener("submit", e => {
      e.preventDefault();
      const slackWebhookUrl = sanitizeUrl(slackWebhookInput.value);
      const teamsWebhookUrl = sanitizeUrl(teamsWebhookInput.value);
      const alertEmail = sanitizeText(notifyEmailInput.value, 120);

      if (slackWebhookInput.value.trim() && !slackWebhookUrl) {
        setAccessibleError(notificationsError, "Slack webhook URL must start with https:// or http://.", ["slackWebhookInput"]);
        return;
      }
      if (teamsWebhookInput.value.trim() && !teamsWebhookUrl) {
        setAccessibleError(notificationsError, "Teams webhook URL must start with https:// or http://.", ["teamsWebhookInput"]);
        return;
      }

      setAccessibleError(notificationsError, "", ["slackWebhookInput", "teamsWebhookInput"]);
      patch(d => {
        d.settings = {
          ...(d.settings || {}),
          notifications: {
            slackWebhookUrl,
            teamsWebhookUrl,
            alertEmail,
            triggers: {
              onCritical: trigCritical.checked,
              onSlaBreach: trigSlaBreach.checked,
              onNewTicket: trigNewTicket.checked,
              onResolved: trigResolved.checked
            }
          }
        };
        addAudit(d, "System Admin", "Updated notification webhook and email integration settings");
      });
      setFormDirty("notificationsForm", false);
      showToast("Notification settings saved.");
      render();
    });
  }

  function renderAudit(data) {
    const container = document.getElementById("auditList");
    const logs = data.auditLogs || [];
    if (auditActorFilter) {
      const prev = auditActorFilter.value || "ALL";
      const actors = Array.from(new Set(logs.map(a => a.actor).filter(Boolean))).sort();
      auditActorFilter.innerHTML = `<option value="ALL">All Actors</option>` +
        actors.map(a => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join("");
      auditActorFilter.value = actors.includes(prev) ? prev : "ALL";
    }

    const filtered = getFilteredAuditLogs(data);
    if (auditFilterCount) {
      auditFilterCount.textContent = `${filtered.length} of ${logs.length}`;
    }

    if (!filtered.length) {
      container.innerHTML = `<div class="empty-state">No audit events match your filters.</div>`;
      const emptyPg = document.getElementById("auditPagination");
      if (emptyPg) renderPagination(emptyPg, 1, 0, AUDIT_PER_PAGE, () => {});
      return;
    }

    const totalAuditPages = Math.max(1, Math.ceil(filtered.length / AUDIT_PER_PAGE));
    if (auditCurrentPage > totalAuditPages) auditCurrentPage = totalAuditPages;
    const pagedLogs = filtered.slice((auditCurrentPage - 1) * AUDIT_PER_PAGE, auditCurrentPage * AUDIT_PER_PAGE);

    container.innerHTML = pagedLogs.map(a => `
      <div class="comment-item">
        <div class="comment-meta">
          <strong>${escapeHtml(a.actor)}</strong>
          <span>${formatTimeAgo(a.timestamp)}</span>
        </div>
        <div style="font-size:0.86rem;">${escapeHtml(a.action)}</div>
      </div>
    `).join("");

    let auditPagination = document.getElementById("auditPagination");
    if (!auditPagination) {
      auditPagination = document.createElement("div");
      auditPagination.id = "auditPagination";
      auditPagination.className = "pagination-bar";
      container.parentNode.appendChild(auditPagination);
    }
    renderPagination(auditPagination, auditCurrentPage, filtered.length, AUDIT_PER_PAGE, nextPage => {
      auditCurrentPage = nextPage;
      renderAudit(load());
    });
  }

  // PR #23: Audit log retention policy & manual prune
  const auditHeaderToolbar = auditActorFilter ? auditActorFilter.closest(".toolbar") : null;
  if (auditHeaderToolbar && !document.getElementById("auditRetentionSelect")) {
    const retentionSelect = document.createElement("select");
    retentionSelect.id = "auditRetentionSelect";
    retentionSelect.setAttribute("aria-label", "Audit log retention limit");
    retentionSelect.innerHTML = `
      <option value="50">Keep 50</option>
      <option value="200">Keep 200</option>
      <option value="500">Keep 500</option>
    `;
    const pruneBtn = document.createElement("button");
    pruneBtn.type = "button";
    pruneBtn.id = "pruneAuditBtn";
    pruneBtn.className = "btn btn-secondary btn-sm";
    pruneBtn.textContent = "Prune Now";
    auditHeaderToolbar.appendChild(retentionSelect);
    auditHeaderToolbar.appendChild(pruneBtn);

    retentionSelect.addEventListener("change", () => {
      const limit = Number(retentionSelect.value) || 50;
      patch(d => {
        d.settings = { ...(d.settings || {}), auditRetention: limit };
        if (d.auditLogs.length > limit) d.auditLogs.length = limit;
        addAudit(d, "System Admin", `Set audit retention policy to ${limit} records`);
      });
      auditCurrentPage = 1;
      showToast(`Audit retention set to ${limit} entries.`);
      render();
    });

    pruneBtn.addEventListener("click", () => {
      const fresh = load();
      const limit = Number((fresh.settings && fresh.settings.auditRetention) || 50);
      const before = (fresh.auditLogs || []).length;
      if (before <= limit) {
        showToast(`Audit log already within retention limit (${before}/${limit}).`);
        return;
      }
      patch(d => {
        d.auditLogs = (d.auditLogs || []).slice(0, limit);
        addAudit(d, "System Admin", `Pruned audit logs from ${before} down to ${limit} records`);
      });
      auditCurrentPage = 1;
      showToast(`Pruned ${before - limit} older audit entry(s).`);
      render();
    });
  }

  // PR #24: System health & localStorage usage diagnostics card
  const kpiGridEl = document.getElementById("adminKpis");
  let healthCard = document.getElementById("systemHealthCard");
  if (!healthCard && kpiGridEl) {
    healthCard = document.createElement("section");
    healthCard.className = "card";
    healthCard.id = "systemHealthCard";
    healthCard.innerHTML = `
      <div class="card-header">
        <h3>System Health &amp; Storage Diagnostics</h3>
        <span class="muted">Live localStorage usage, schema version &amp; seed integrity</span>
      </div>
      <div class="card-body" id="systemHealthBody"></div>
    `;
    kpiGridEl.parentNode.insertBefore(healthCard, kpiGridEl.nextSibling);
  }

  function renderSystemHealth(data) {
    const body = document.getElementById("systemHealthBody");
    if (!body) return;
    let bytesUsed = 0;
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || "";
        bytesUsed += (k.length + v.length) * 2;
      }
    } catch {
      bytesUsed = 0;
    }
    const kbUsed = (bytesUsed / 1024).toFixed(1);
    const quotaBytes = 5 * 1024 * 1024;
    const pct = Math.min(100, (bytesUsed / quotaBytes) * 100).toFixed(1);
    const schemaErr = validateBackupSchema(data);
    const retention = (data.settings && data.settings.auditRetention) || 50;
    const retentionSelect = document.getElementById("auditRetentionSelect");
    if (retentionSelect) retentionSelect.value = String([50, 200, 500].includes(Number(retention)) ? retention : 50);

    body.innerHTML = `
      <div class="health-grid">
        <div class="health-stat">
          <div class="health-label">Storage Used</div>
          <div class="health-value ${Number(pct) > 80 ? "health-warn" : ""}">${kbUsed} KB (${pct}%)</div>
        </div>
        <div class="health-stat">
          <div class="health-label">Schema Version</div>
          <div class="health-value">it_helpdesk_system_v1</div>
        </div>
        <div class="health-stat">
          <div class="health-label">Seed Integrity</div>
          <div class="health-value ${schemaErr ? "health-warn" : "health-ok"}">${schemaErr ? "Issue Detected" : "Healthy ✓"}</div>
        </div>
        <div class="health-stat">
          <div class="health-label">Records</div>
          <div class="health-value">${(data.tickets || []).length} Tickets · ${(data.kbArticles || []).length} KB</div>
        </div>
      </div>
      ${schemaErr ? `<p class="muted" style="color:var(--danger); margin-top:0.5rem;">Integrity detail: ${escapeHtml(schemaErr)}</p>` : ""}
    `;
  }

  function csvCell(val) {
    const s = String(val ?? "");
    return `"${s.replace(/"/g, '""')}"`;
  }

  if (auditKeywordInput) {
    auditKeywordInput.addEventListener("input", () => {
      auditCurrentPage = 1;
      renderAudit(load());
    });
  }
  if (auditActorFilter) {
    auditActorFilter.addEventListener("change", () => {
      auditCurrentPage = 1;
      renderAudit(load());
    });
  }
  const exportAuditCsvBtn = document.getElementById("exportAuditCsvBtn");
  if (exportAuditCsvBtn) {
    exportAuditCsvBtn.addEventListener("click", () => {
      const filtered = getFilteredAuditLogs(load());
      const rows = [["ID", "Timestamp", "Actor", "Action"]];
      filtered.forEach(a => rows.push([a.id, a.timestamp, a.actor, a.action]));
      const csv = rows.map(r => r.map(csvCell).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    });
  }

  function render() {
    const data = load();
    renderKpis(data);
    renderCategories(data);
    renderSla(data);
    renderSlaMode(data);
    renderUsers(data);
    renderRoutingRules(data);
    renderPermissionsMatrix();
    renderKbArticles(data);
    renderCannedResponses(data);
    renderTicketIdSettings(data);
    renderNotificationsSettings(data);
    renderAudit(data);
    renderSystemHealth(data);
    bindDirtyTracking();
  }

  document.getElementById("categoryForm").addEventListener("submit", e => {
    e.preventDefault();
    const input = document.getElementById("newCategoryInput");
    const val = sanitizeText(input.value, 60);
    if (!val) return;
    input.value = "";
    getAdminService()
      .then(svc => svc.addCategory(val))
      .then(render);
  });

  const slaFormEl = document.getElementById("slaForm");
  const slaErrorBox = document.createElement("div");
  slaErrorBox.id = "slaErrorBox";
  slaErrorBox.className = "sla-error-box";
  slaErrorBox.setAttribute("role", "alert");
  slaFormEl.insertBefore(slaErrorBox, slaFormEl.querySelector("button[type='submit']"));

  function validateSlaPolicies(draftPolicies) {
    const order = ["Critical", "High", "Medium", "Low"];
    const invalidIds = [];
    const errors = [];

    order.forEach(p => {
      const rule = draftPolicies[p];
      if (!Number.isFinite(rule.responseHours) || rule.responseHours < 1) {
        errors.push(`${p} First Response must be at least 1 hour.`);
        invalidIds.push(`resp_${p}`);
      }
      if (!Number.isFinite(rule.resolutionHours) || rule.resolutionHours < 1) {
        errors.push(`${p} Resolution must be at least 1 hour.`);
        invalidIds.push(`res_${p}`);
      }
      if (rule.responseHours > rule.resolutionHours) {
        errors.push(`${p} First Response (${rule.responseHours}h) cannot exceed Resolution (${rule.resolutionHours}h).`);
        invalidIds.push(`resp_${p}`, `res_${p}`);
      }
    });

    for (let i = 0; i < order.length - 1; i += 1) {
      const higher = order[i];
      const lower = order[i + 1];
      if (draftPolicies[higher].responseHours > draftPolicies[lower].responseHours) {
        errors.push(`${higher} First Response (${draftPolicies[higher].responseHours}h) must be <= ${lower} (${draftPolicies[lower].responseHours}h).`);
        invalidIds.push(`resp_${higher}`, `resp_${lower}`);
      }
      if (draftPolicies[higher].resolutionHours > draftPolicies[lower].resolutionHours) {
        errors.push(`${higher} Resolution (${draftPolicies[higher].resolutionHours}h) must be <= ${lower} (${draftPolicies[lower].resolutionHours}h).`);
        invalidIds.push(`res_${higher}`, `res_${lower}`);
      }
    }

    return { valid: errors.length === 0, errors, invalidIds };
  }

  slaFormEl.addEventListener("submit", e => {
    e.preventDefault();
    const order = ["Critical", "High", "Medium", "Low"];
    order.forEach(p => {
      document.getElementById(`resp_${p}`).classList.remove("sla-input-error");
      document.getElementById(`res_${p}`).classList.remove("sla-input-error");
    });

    const draft = {};
    order.forEach(p => {
      draft[p] = {
        responseHours: Number(document.getElementById(`resp_${p}`).value),
        resolutionHours: Number(document.getElementById(`res_${p}`).value)
      };
    });

    const check = validateSlaPolicies(draft);
    if (!check.valid) {
      check.invalidIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.classList.add("sla-input-error");
          el.setAttribute("aria-invalid", "true");
          el.setAttribute("aria-describedby", "slaErrorBox");
        }
      });
      slaErrorBox.textContent = check.errors[0];
      slaErrorBox.style.display = "block";
      return;
    }
    order.forEach(p => {
      document.getElementById(`resp_${p}`).removeAttribute("aria-invalid");
      document.getElementById(`res_${p}`).removeAttribute("aria-invalid");
    });

    slaErrorBox.style.display = "none";
    getAdminService()
      .then(svc => svc.updateSlaPolicies(draft))
      .then(() => {
        setFormDirty("slaForm", false);
        showToast("SLA target policies saved.");
        render();
      });
  });

  const slaModeForm = document.getElementById("slaModeForm");
  const slaModeSelect = document.getElementById("slaModeSelect");
  const workDaysGroup = document.getElementById("workDaysGroup");
  const workDaysSelect = document.getElementById("workDaysSelect");
  const businessHoursFields = document.getElementById("businessHoursFields");
  const workStartInput = document.getElementById("workStartInput");
  const workEndInput = document.getElementById("workEndInput");
  const slaModeError = document.getElementById("slaModeError");

  function toggleBusinessHoursInputs() {
    const isBusiness = slaModeSelect.value === "business";
    businessHoursFields.style.display = isBusiness ? "" : "none";
    workDaysGroup.style.display = isBusiness ? "" : "none";
    workStartInput.disabled = !isBusiness;
    workEndInput.disabled = !isBusiness;
    workDaysSelect.disabled = !isBusiness;
  }

  function renderSlaMode(data) {
    const settings = data.settings || {};
    const bh = settings.businessHours || {};
    slaModeSelect.value = settings.slaMode === "24x7" ? "24x7" : "business";
    workDaysSelect.value = bh.days || "Mon-Fri";
    workStartInput.value = bh.start || "09:00";
    workEndInput.value = bh.end || "18:00";
    slaModeError.style.display = "none";
    toggleBusinessHoursInputs();
  }

  slaModeSelect.addEventListener("change", toggleBusinessHoursInputs);

  slaModeForm.addEventListener("submit", e => {
    e.preventDefault();
    const slaMode = slaModeSelect.value === "24x7" ? "24x7" : "business";
    const start = workStartInput.value;
    const end = workEndInput.value;
    const days = workDaysSelect.value;

    if (slaMode === "business" && (!start || !end || start >= end)) {
      slaModeError.textContent = "Working hours end time must be after start time.";
      slaModeError.style.display = "block";
      return;
    }

    slaModeError.style.display = "none";
    patch(d => {
      d.settings = {
        ...(d.settings || {}),
        slaMode,
        businessHours: { start, end, days }
      };
      const summary = slaMode === "24x7"
        ? "Set SLA mode to 24/7 Continuous"
        : `Set SLA mode to Business Hours (${days}, ${start}–${end})`;
      addAudit(d, "System Admin", summary);
    });
    setFormDirty("slaModeForm", false);
    showToast("SLA calculation mode saved.");
    render();
  });

  const userFormError = document.getElementById("userFormError");
  const editUserModal = document.getElementById("editUserModal");
  const editUserError = document.getElementById("editUserError");

  function isDuplicateEmail(users, email, excludeUserId) {
    const normalized = email.trim().toLowerCase();
    return users.some(u => u.id !== excludeUserId && u.email.trim().toLowerCase() === normalized);
  }

  function openEditUserModal(userId) {
    const data = load();
    const user = data.users.find(u => u.id === userId);
    if (!user) return;
    document.getElementById("editUserId").value = user.id;
    document.getElementById("editUserName").value = user.name;
    document.getElementById("editUserEmail").value = user.email;
    document.getElementById("editUserRole").value = user.role;
    document.getElementById("editUserDept").value = user.department;
    editUserError.style.display = "none";
    editUserModal.classList.add("open");
  }

  document.getElementById("closeEditUserModal").addEventListener("click", () => {
    editUserModal.classList.remove("open");
  });

  document.getElementById("editUserForm").addEventListener("submit", e => {
    e.preventDefault();
    const data = load();
    const userId = document.getElementById("editUserId").value;
    const name = sanitizeText(document.getElementById("editUserName").value, 100);
    const email = sanitizeText(document.getElementById("editUserEmail").value, 120);
    const role = document.getElementById("editUserRole").value;
    const department = sanitizeText(document.getElementById("editUserDept").value, 80);

    if (!name || !email || !department) {
      setAccessibleError(editUserError, "Name, email, and department are required.", ["editUserName", "editUserEmail", "editUserDept"]);
      return;
    }
    if (isDuplicateEmail(data.users, email, userId)) {
      setAccessibleError(editUserError, `Another user already uses "${email}".`, ["editUserEmail"]);
      return;
    }
    if (role !== "System Admin" && isLastActiveAdmin(data.users, userId)) {
      setAccessibleError(editUserError, "Cannot downgrade the last active System Admin.", ["editUserRole"]);
      return;
    }
    setAccessibleError(editUserError, "", ["editUserName", "editUserEmail", "editUserRole", "editUserDept"]);

    const user = data.users.find(u => u.id === userId);
    if (user) {
      user.name = name;
      user.email = email;
      user.role = role;
      user.department = department;
      addAudit(data, "System Admin", `Updated profile for ${name} (${email})`);
      save(data);
    }
    editUserModal.classList.remove("open");
    render();
  });

  document.getElementById("userForm").addEventListener("submit", e => {
    e.preventDefault();
    const data = load();
    const name = sanitizeText(document.getElementById("userName").value, 100);
    const email = sanitizeText(document.getElementById("userEmail").value, 120);
    const role = document.getElementById("userRole").value;
    const department = sanitizeText(document.getElementById("userDept").value, 80);
    if (!name || !email || !department) {
      setAccessibleError(userFormError, "Name, email, and department are required.", ["userName", "userEmail", "userDept"]);
      return;
    }
    if (isDuplicateEmail(data.users, email, null)) {
      setAccessibleError(userFormError, `Cannot add user: "${email}" is already registered.`, ["userEmail"]);
      return;
    }
    setAccessibleError(userFormError, "", ["userName", "userEmail", "userDept"]);
    data.users.push({
      id: "u" + Date.now(),
      name,
      email,
      role,
      department,
      active: true
    });
    addAudit(data, "System Admin", `Created ${role} account for ${name}`);
    save(data);
    e.target.reset();
    render();
  });

  const backupJsonBtn = document.getElementById("backupJsonBtn");
  const restoreJsonBtn = document.getElementById("restoreJsonBtn");
  const restoreJsonInput = document.getElementById("restoreJsonInput");
  const backupStatusMsg = document.getElementById("backupStatusMsg");

  function showBackupStatus(message, isError) {
    if (!backupStatusMsg) return;
    backupStatusMsg.textContent = message;
    backupStatusMsg.style.display = "block";
    backupStatusMsg.style.background = isError ? "var(--danger-soft)" : "#ecfdf5";
    backupStatusMsg.style.color = isError ? "var(--danger)" : "var(--success)";
    backupStatusMsg.style.border = isError ? "1px solid #fecaca" : "1px solid #a7f3d0";
  }

  function validateBackupSchema(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return "Backup file must contain a JSON object.";
    }
    const requiredArrays = ["users", "categories", "tickets", "auditLogs"];
    for (const key of requiredArrays) {
      if (!Array.isArray(obj[key])) return `Missing or invalid "${key}" array.`;
    }
    if (!obj.users.length) return "Backup must contain at least one user.";
    if (!obj.categories.length) return "Backup must contain at least one category.";
    if (!obj.slaPolicies || typeof obj.slaPolicies !== "object") {
      return 'Missing or invalid "slaPolicies" object.';
    }
    for (const prio of ["Critical", "High", "Medium", "Low"]) {
      const rule = obj.slaPolicies[prio];
      if (!rule || typeof rule.responseHours !== "number" || typeof rule.resolutionHours !== "number") {
        return `Invalid SLA policy entry for "${prio}".`;
      }
    }
    for (const optArr of ["kbArticles", "cannedResponses"]) {
      if (obj[optArr] !== undefined && !Array.isArray(obj[optArr])) {
        return `Optional field "${optArr}" must be an array.`;
      }
    }
    return null;
  }

  if (backupJsonBtn) {
    backupJsonBtn.addEventListener("click", () => {
      const snapshot = load();
      const json = JSON.stringify(snapshot, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `helpdesk-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showBackupStatus("Downloaded full system JSON backup snapshot.", false);
    });
  }

  if (restoreJsonBtn && restoreJsonInput) {
    restoreJsonBtn.addEventListener("click", () => {
      restoreJsonInput.value = "";
      restoreJsonInput.click();
    });

    restoreJsonInput.addEventListener("change", () => {
      const file = restoreJsonInput.files && restoreJsonInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          const err = validateBackupSchema(parsed);
          if (err) {
            showBackupStatus(`Restore rejected: ${err}`, true);
            return;
          }
          addAudit(parsed, "System Admin", `Restored full system backup from "${file.name}"`);
          save(parsed);
          render();
          showBackupStatus(`Backup "${file.name}" validated and restored successfully.`, false);
        } catch (ex) {
          showBackupStatus("Restore rejected: File is not valid JSON.", true);
        }
      };
      reader.readAsText(file);
    });
  }

  // PR #21: Two-step confirmation modal for Reset All Demo Data
  const resetConfirmModal = document.getElementById("resetConfirmModal");
  const resetConfirmInput = document.getElementById("resetConfirmInput");
  const confirmResetBtn = document.getElementById("confirmResetBtn");
  const closeResetConfirmModal = document.getElementById("closeResetConfirmModal");
  const cancelResetConfirmBtn = document.getElementById("cancelResetConfirmBtn");

  function closeResetModal() {
    if (resetConfirmModal) resetConfirmModal.classList.remove("open");
  }

  document.getElementById("resetDemoBtn").addEventListener("click", () => {
    if (!resetConfirmModal) {
      if (window.confirm("Reset all demo data? This cannot be undone.")) {
        reset();
        render();
      }
      return;
    }
    resetConfirmInput.value = "";
    confirmResetBtn.disabled = true;
    resetConfirmModal.classList.add("open");
    resetConfirmInput.focus();
  });

  if (resetConfirmInput && confirmResetBtn) {
    resetConfirmInput.addEventListener("input", () => {
      confirmResetBtn.disabled = resetConfirmInput.value !== "RESET";
    });
    confirmResetBtn.addEventListener("click", () => {
      if (resetConfirmInput.value !== "RESET") return;
      reset();
      dirtyForms.clear();
      document.querySelectorAll(".unsaved-badge").forEach(b => b.remove());
      closeResetModal();
      userCurrentPage = 1;
      auditCurrentPage = 1;
      showToast("All demo data has been reset and reseeded.");
      render();
    });
  }
  if (closeResetConfirmModal) closeResetConfirmModal.addEventListener("click", closeResetModal);
  if (cancelResetConfirmBtn) cancelResetConfirmBtn.addEventListener("click", closeResetModal);

  userSearchInput.addEventListener("input", () => {
    userCurrentPage = 1;
    renderUsers(load());
  });
  userRoleFilter.addEventListener("change", () => {
    userCurrentPage = 1;
    renderUsers(load());
  });
  userStatusFilter.addEventListener("change", () => {
    userCurrentPage = 1;
    renderUsers(load());
  });

  const csvImportModal = document.getElementById("csvImportModal");
  const csvFileInput = document.getElementById("csvFileInput");
  const csvTextInput = document.getElementById("csvTextInput");
  const csvPreviewBox = document.getElementById("csvPreviewBox");
  const confirmCsvImportBtn = document.getElementById("confirmCsvImportBtn");
  const VALID_ROLES = ["Employee", "Support Agent", "IT Manager", "System Admin"];
  let pendingCsvUsers = [];

  function parseAndPreviewCsv(rawText) {
    const lines = String(rawText || "")
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      pendingCsvUsers = [];
      csvPreviewBox.innerHTML = "";
      confirmCsvImportBtn.disabled = true;
      return;
    }

    const data = load();
    const seenEmails = new Set(data.users.map(u => u.email.trim().toLowerCase()));
    const rows = [];
    pendingCsvUsers = [];

    lines.forEach((line, idx) => {
      const cols = line.split(",").map(c => c.trim());
      if (idx === 0 && cols[0].toLowerCase() === "name" && (cols[1] || "").toLowerCase() === "email") {
        return;
      }
      const name = sanitizeText(cols[0] || "", 100);
      const email = sanitizeText(cols[1] || "", 120);
      const role = sanitizeText(cols[2] || "", 40);
      const department = sanitizeText(cols[3] || "", 80);
      const emailKey = email.toLowerCase();
      let error = "";
      if (!name || !email || !department) error = "Missing required fields";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = "Invalid email format";
      else if (!VALID_ROLES.includes(role)) error = "Invalid role";
      else if (seenEmails.has(emailKey)) error = "Duplicate email";

      if (!error) {
        seenEmails.add(emailKey);
        pendingCsvUsers.push({ name, email, role, department });
      }
      rows.push({ name, email, role, department, error });
    });

    confirmCsvImportBtn.disabled = pendingCsvUsers.length === 0;
    confirmCsvImportBtn.textContent = `Import Valid Users (${pendingCsvUsers.length})`;
    csvPreviewBox.innerHTML = `
      <div class="table-wrap" style="max-height:190px; overflow-y:auto; border:1px solid var(--border); border-radius:8px;">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Dept</th><th>Validation</th></tr></thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td>${escapeHtml(r.name || "-")}</td>
                <td class="muted">${escapeHtml(r.email || "-")}</td>
                <td>${escapeHtml(r.role || "-")}</td>
                <td>${escapeHtml(r.department || "-")}</td>
                <td>${r.error
                  ? `<span class="badge prio-critical">${escapeHtml(r.error)}</span>`
                  : `<span class="badge badge-resolved">Valid</span>`}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  document.getElementById("openCsvImportBtn").addEventListener("click", () => {
    csvFileInput.value = "";
    csvTextInput.value = "";
    pendingCsvUsers = [];
    csvPreviewBox.innerHTML = "";
    confirmCsvImportBtn.disabled = true;
    confirmCsvImportBtn.textContent = "Import Valid Users";
    csvImportModal.classList.add("open");
  });

  document.getElementById("closeCsvImportModal").addEventListener("click", () => {
    csvImportModal.classList.remove("open");
  });

  document.getElementById("loadSampleCsvBtn").addEventListener("click", () => {
    csvTextInput.value = "name,email,role,department\nKiran Rao,kiran@company.com,Employee,Sales\nMeera Das,meera@company.com,Support Agent,IT Support";
    parseAndPreviewCsv(csvTextInput.value);
  });

  csvFileInput.addEventListener("change", () => {
    const file = csvFileInput.files && csvFileInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      csvTextInput.value = String(reader.result || "");
      parseAndPreviewCsv(csvTextInput.value);
    };
    reader.readAsText(file);
  });

  csvTextInput.addEventListener("input", () => parseAndPreviewCsv(csvTextInput.value));

  confirmCsvImportBtn.addEventListener("click", () => {
    if (!pendingCsvUsers.length) return;
    const toImport = [...pendingCsvUsers];
    const baseTime = Date.now();
    patch(d => {
      toImport.forEach((u, idx) => {
        d.users.push({
          id: `u${baseTime}_${idx}`,
          name: u.name,
          email: u.email,
          role: u.role,
          department: u.department,
          active: true
        });
      });
      addAudit(d, "System Admin", `Bulk imported ${toImport.length} user(s) via CSV`);
    });
    csvImportModal.classList.remove("open");
    render();
  });

  window.AdminHelpers = {
    validateSlaPolicies,
    isDuplicateEmail,
    isLastActiveAdmin,
    sanitizeText,
    sanitizeUrl,
    validateBackupSchema
  };

  window.addEventListener("storage", render);
  render();
})();
