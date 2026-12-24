(function () {
  const { load, save, reset, patch, addAudit, formatTimeAgo, escapeHtml } = window.HelpdeskStore;
  const SUPPORT_GROUPS = ["L1 Desk", "Network", "Hardware", "Security"];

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
      <div class="comment-item" style="display:flex; justify-content:space-between; align-items:center;">
        <span>${escapeHtml(cat)}</span>
        <button class="btn btn-danger btn-sm" data-del-cat="${idx}" ${data.categories.length <= 1 ? "disabled" : ""}>Remove</button>
      </div>
    `).join("");

    container.querySelectorAll("[data-del-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        const fresh = load();
        const removed = fresh.categories.splice(Number(btn.dataset.delCat), 1);
        addAudit(fresh, "System Admin", `Removed ticket category "${removed[0]}"`);
        save(fresh);
        render();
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
    if (!filteredUsers.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No users match your search or role filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = filteredUsers.map(u => {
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
        if (user) {
          user.role = sel.value;
          addAudit(fresh, "System Admin", `Changed ${user.name}'s role to ${sel.value}`);
          save(fresh);
          render();
        }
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
        user.active = !user.active;
        addAudit(fresh, "System Admin", `${user.active ? "Enabled" : "Disabled"} user ${user.name}`);
        save(fresh);
        render();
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

  function renderAudit(data) {
    const container = document.getElementById("auditList");
    container.innerHTML = data.auditLogs.slice(0, 15).map(a => `
      <div class="comment-item">
        <div class="comment-meta">
          <strong>${escapeHtml(a.actor)}</strong>
          <span>${formatTimeAgo(a.timestamp)}</span>
        </div>
        <div style="font-size:0.86rem;">${escapeHtml(a.action)}</div>
      </div>
    `).join("");
  }

  function render() {
    const data = load();
    renderKpis(data);
    renderCategories(data);
    renderSla(data);
    renderUsers(data);
    renderPermissionsMatrix();
    renderAudit(data);
  }

  document.getElementById("categoryForm").addEventListener("submit", e => {
    e.preventDefault();
    const input = document.getElementById("newCategoryInput");
    const val = input.value.trim();
    if (!val) return;
    const data = load();
    if (!data.categories.includes(val)) {
      data.categories.push(val);
      addAudit(data, "System Admin", `Added ticket category "${val}"`);
      save(data);
    }
    input.value = "";
    render();
  });

  document.getElementById("slaForm").addEventListener("submit", e => {
    e.preventDefault();
    const data = load();
    ["Critical", "High", "Medium", "Low"].forEach(p => {
      data.slaPolicies[p] = {
        responseHours: Math.max(1, Number(document.getElementById(`resp_${p}`).value)),
        resolutionHours: Math.max(1, Number(document.getElementById(`res_${p}`).value))
      };
    });
    addAudit(data, "System Admin", "Updated SLA target response and resolution hours");
    save(data);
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
    const name = document.getElementById("editUserName").value.trim();
    const email = document.getElementById("editUserEmail").value.trim();
    const role = document.getElementById("editUserRole").value;
    const department = document.getElementById("editUserDept").value.trim();

    if (!name || !email || !department) {
      editUserError.textContent = "Name, email, and department are required.";
      editUserError.style.display = "block";
      return;
    }
    if (isDuplicateEmail(data.users, email, userId)) {
      editUserError.textContent = `Another user already uses "${email}".`;
      editUserError.style.display = "block";
      return;
    }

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
    const name = document.getElementById("userName").value.trim();
    const email = document.getElementById("userEmail").value.trim();
    const role = document.getElementById("userRole").value;
    const department = document.getElementById("userDept").value.trim();
    if (isDuplicateEmail(data.users, email, null)) {
      userFormError.textContent = `Cannot add user: "${email}" is already registered.`;
      userFormError.style.display = "block";
      return;
    }
    userFormError.style.display = "none";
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

  document.getElementById("resetDemoBtn").addEventListener("click", () => {
    reset();
    render();
  });

  userSearchInput.addEventListener("input", () => renderUsers(load()));
  userRoleFilter.addEventListener("change", () => renderUsers(load()));
  userStatusFilter.addEventListener("change", () => renderUsers(load()));

  window.addEventListener("storage", render);
  render();
})();
