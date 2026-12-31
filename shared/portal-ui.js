/**
 * Shared Demo Login Gate + Role Feature Sidebar for all 4 dashboards.
 * Runs standalone without altering HelpdeskStore or breaking existing tests.
 */
(function (global) {
  const DASHBOARD_CONFIG = {
    employee: {
      badge: "Role 1 • Employee Portal",
      shortTitle: "Employee Portal",
      subtitle: "Self-Service & Knowledge Base",
      code: "EM",
      userSelectId: "employeeSelect",
      demoAccounts: [
        { id: "u1", name: "Aarav Sharma", dept: "Finance", email: "aarav@company.com", password: "emp123" },
        { id: "u2", name: "Priya Nair", dept: "Marketing", email: "priya@company.com", password: "emp123" }
      ],
      features: [
        { icon: "📊", label: "Overview & KPIs", selector: "#employeeKpis, main .kpi-grid" },
        { icon: "🎫", label: "My Tickets", selector: "#ticketsTableBody" },
        { icon: "➕", label: "Raise New Ticket", click: "#newTicketBtn" },
        { icon: "📚", label: "Knowledge Base FAQs", selector: "#kbList" },
        { icon: "🔔", label: "Notifications", click: "#notifBellBtn", scrollTop: true },
        { icon: "⬇️", label: "Export / Print", selector: "#exportJsonBtn, #printTicketsBtn, #ticketsTableBody" }
      ]
    },
    agent: {
      badge: "Role 2 • Support Operations",
      shortTitle: "Support Agent",
      subtitle: "Triage, Assign & Resolve",
      code: "SA",
      userSelectId: "agentSelect",
      demoAccounts: [
        { id: "u3", name: "Rohan Verma", dept: "IT Support", email: "rohan@company.com", password: "agent123" },
        { id: "u4", name: "Sneha Patel", dept: "Network & Infra", email: "sneha@company.com", password: "agent123" }
      ],
      features: [
        { icon: "📊", label: "Queue KPIs", selector: "#agentKpis" },
        { icon: "📥", label: "All Active Queue", click: '#queueTabs [data-tab="ALL"]', scrollTo: "#queueTabs" },
        { icon: "👤", label: "Assigned to Me", click: '#queueTabs [data-tab="MINE"]', scrollTo: "#queueTabs" },
        { icon: "🆕", label: "Unassigned Queue", click: '#queueTabs [data-tab="UNASSIGNED"]', scrollTo: "#queueTabs" },
        { icon: "✅", label: "Resolved Tickets", click: '#queueTabs [data-tab="RESOLVED"]', scrollTo: "#queueTabs" },
        { icon: "📋", label: "Kanban Board", click: '#viewToggle [data-view="kanban"]', scrollTo: "#agentKanbanBoard" },
        { icon: "📑", label: "Table View", click: '#viewToggle [data-view="table"]', scrollTo: ".table-wrap" },
        { icon: "💬", label: "Canned Snippets", click: "#manageCannedBtn" },
        { icon: "⌨️", label: "Shortcuts (?)", click: "#shortcutsHelpBtn" },
        { icon: "⬇️", label: "Export Queue CSV", click: "#exportCsvBtn" }
      ]
    },
    manager: {
      badge: "Role 3 • Analytics & Leads",
      shortTitle: "IT Manager",
      subtitle: "SLAs, Workload & Trends",
      code: "IM",
      userSelectId: null,
      demoAccounts: [
        { id: "u5", name: "Vikram Rao", dept: "IT Operations", email: "vikram@company.com", password: "mgr123" }
      ],
      features: [
        { icon: "🚨", label: "SLA Alert Banner", selector: "#slaAlertBanner" },
        { icon: "📊", label: "Executive KPIs", selector: "#managerKpis" },
        { icon: "⏳", label: "Aging Unassigned", selector: "#agingSpotlightCard" },
        { icon: "📈", label: "Status Distribution", selector: "#statusDistribution" },
        { icon: "📉", label: "Daily Volume Trend", selector: "#volumeTrendHeading" },
        { icon: "🏢", label: "Department Breakdown", selector: "#departmentChart" },
        { icon: "👥", label: "Agent Scorecard", selector: "#workloadBody" },
        { icon: "⚖️", label: "Auto-Balance Tickets", click: "#autoBalanceBtn", scrollTo: "#workloadBody" },
        { icon: "📺", label: "Wallboard / TV Mode", click: "#wallboardToggleBtn" },
        { icon: "⬇️", label: "Export CSV Report", click: "#exportCsvBtn" },
        { icon: "🖨️", label: "Print / PDF Summary", click: "#printSummaryBtn" }
      ]
    },
    admin: {
      badge: "Role 4 • Configuration",
      shortTitle: "System Admin",
      subtitle: "Users, SLAs & Governance",
      code: "AD",
      userSelectId: null,
      demoAccounts: [
        { id: "u6", name: "Ananya Iyer", dept: "IT Security", email: "ananya@company.com", password: "admin123" }
      ],
      features: [
        { icon: "🏷️", label: "Ticket Categories", selector: "#categoryForm" },
        { icon: "⏱️", label: "SLA Target Hours", selector: "#slaForm" },
        { icon: "👥", label: "User & Role Directory", selector: "#userForm" },
        { icon: "📤", label: "Bulk CSV User Import", click: "#openCsvImportBtn" },
        { icon: "🔀", label: "Auto-Routing Rules", selector: "#routingRulesBody" },
        { icon: "🔐", label: "Permissions Matrix", selector: "#permissionsMatrixBody" },
        { icon: "📚", label: "Knowledge Base CRUD", selector: "#kbForm" },
        { icon: "💬", label: "Canned Responses", heading: "Global Canned Responses" },
        { icon: "🔔", label: "Webhooks & Alerts", heading: "Notification Webhooks & Email" },
        { icon: "📜", label: "Audit Trail Logs", heading: "Recent Audit Trail" },
        { icon: "💾", label: "Export JSON Backup", click: "#backupJsonBtn" }
      ]
    }
  };

  function detectDashboard() {
    const attr = document.body && document.body.getAttribute("data-dashboard");
    if (attr && DASHBOARD_CONFIG[attr]) return attr;
    const p = (location.pathname || "").toLowerCase();
    if (p.includes("employee-dashboard")) return "employee";
    if (p.includes("agent-dashboard")) return "agent";
    if (p.includes("manager-dashboard")) return "manager";
    if (p.includes("admin-dashboard")) return "admin";
    return null;
  }

  function sessionKey(role) {
    return `helpdesk_demo_session_${role}`;
  }

  function getSession(role) {
    try {
      const raw = sessionStorage.getItem(sessionKey(role));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSession(role, account) {
    sessionStorage.setItem(sessionKey(role), JSON.stringify(account));
  }

  function clearSession(role) {
    sessionStorage.removeItem(sessionKey(role));
  }

  function syncActiveUserDropdown(cfg, account) {
    if (!cfg.userSelectId || !account) return;
    const select = document.getElementById(cfg.userSelectId);
    if (!select) return;
    const opt = Array.from(select.options || []).find(o => o.value === account.id);
    if (opt && select.value !== account.id) {
      select.value = account.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function findByHeading(text) {
    const headings = Array.from(document.querySelectorAll("h2, h3, h4"));
    return headings.find(h => (h.textContent || "").trim().toLowerCase().includes(text.toLowerCase()));
  }

  function getTopbarOffset() {
    const topbar = document.querySelector(".topbar");
    const h = topbar ? topbar.getBoundingClientRect().height : 64;
    return Math.ceil(h) + 16;
  }

  function resolveFeatureTarget(feature) {
    if (!feature) return null;
    if (feature.scrollTo) {
      const el = document.querySelector(feature.scrollTo);
      if (el && el.offsetParent !== null) return el;
    }
    if (feature.heading) return findByHeading(feature.heading);
    if (feature.selector) return document.querySelector(feature.selector);
    return null;
  }

  function jumpToTarget(el) {
    if (!el) return;
    const card = el.closest("section.card, .card, .kpi-grid, .sla-alert-banner") || el;
    const top = Math.max(0, card.getBoundingClientRect().top + window.scrollY - getTopbarOffset());
    window.scrollTo({ top, behavior: "smooth" });
    card.classList.remove("sidebar-jump-highlight");
    void card.offsetWidth;
    card.classList.add("sidebar-jump-highlight");
    setTimeout(() => card.classList.remove("sidebar-jump-highlight"), 1250);
  }

  function buildSidebar(role, cfg, session) {
    if (document.getElementById("portalSidebar")) return;
    document.body.classList.add("has-portal-sidebar");

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "sidebar-mobile-toggle";
    toggle.setAttribute("aria-label", "Toggle dashboard sidebar");
    toggle.textContent = "☰";

    const aside = document.createElement("aside");
    aside.id = "portalSidebar";
    aside.className = "portal-sidebar";
    aside.setAttribute("aria-label", `${cfg.shortTitle} features navigation`);

    const featureButtons = cfg.features
      .map(
        (f, i) => `
          <button type="button" class="sidebar-item${i === 0 ? " active" : ""}" data-sidebar-idx="${i}">
            <span class="sidebar-item-icon">${f.icon}</span>
            <span>${f.label}</span>
          </button>`
      )
      .join("");

    aside.innerHTML = `
      <div class="portal-sidebar-brand">
        <div class="portal-sidebar-logo">${cfg.code}</div>
        <div>
          <strong>${cfg.shortTitle}</strong>
          <span>${cfg.subtitle}</span>
        </div>
      </div>
      <nav class="portal-sidebar-nav">
        <div class="sidebar-section-label">Dashboard Features</div>
        ${featureButtons}
      </nav>
      <div class="portal-sidebar-user">
        <div class="portal-user-name">${session.name}</div>
        <div class="portal-user-meta">${session.email} • ${session.dept}</div>
        <div class="portal-user-actions">
          <a href="../index.html">Portal Login</a>
          <button type="button" id="portalSignOutBtn">Sign Out</button>
        </div>
      </div>
    `;

    document.body.prepend(aside);
    document.body.prepend(toggle);

    toggle.addEventListener("click", () => aside.classList.toggle("open"));

    let userClickedAt = 0;
    const navButtons = Array.from(aside.querySelectorAll("[data-sidebar-idx]"));

    navButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        userClickedAt = Date.now();
        navButtons.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        const feature = cfg.features[Number(btn.dataset.sidebarIdx)];
        if (!feature) return;
        if (feature.scrollTop) {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
        if (feature.click) {
          const targetBtn = document.querySelector(feature.click);
          if (targetBtn) targetBtn.click();
          if (feature.scrollTo) {
            requestAnimationFrame(() => jumpToTarget(resolveFeatureTarget(feature)));
          }
        } else {
          jumpToTarget(resolveFeatureTarget(feature));
        }
        aside.classList.remove("open");
      });
    });

    // Keep active sidebar highlight synced when manually scrolling
    const scrollTargets = cfg.features
      .map((f, idx) => ({ idx, el: f.click ? null : resolveFeatureTarget(f) }))
      .filter(item => item.el);

    if (scrollTargets.length) {
      let ticking = false;
      window.addEventListener("scroll", () => {
        if (ticking || Date.now() - userClickedAt < 800) return;
        ticking = true;
        requestAnimationFrame(() => {
          const marker = window.scrollY + getTopbarOffset() + 36;
          let activeIdx = scrollTargets[0].idx;
          scrollTargets.forEach(item => {
            const card = item.el.closest("section.card, .card, .kpi-grid, .sla-alert-banner") || item.el;
            if (card.offsetParent === null) return;
            const cardTop = card.getBoundingClientRect().top + window.scrollY;
            if (cardTop <= marker) activeIdx = item.idx;
          });
          navButtons.forEach(b => {
            b.classList.toggle("active", Number(b.dataset.sidebarIdx) === activeIdx);
          });
          ticking = false;
        });
      }, { passive: true });
    }

    document.getElementById("portalSignOutBtn").addEventListener("click", () => {
      clearSession(role);
      window.location.href = "../index.html";
    });
  }

  function showLoginOverlay(role, cfg) {
    const existing = document.getElementById("demoLoginOverlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "demoLoginOverlay";
    overlay.className = "demo-login-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", `${cfg.shortTitle} Demo Login`);

    const chipsHtml = cfg.demoAccounts
      .map(
        (acc, idx) => `
        <button type="button" class="demo-account-chip" data-demo-idx="${idx}">
          <span>
            <strong>${acc.name} (${acc.dept})</strong>
            <span>${acc.email}</span>
          </span>
          <code>${acc.password}</code>
        </button>`
      )
      .join("");

    overlay.innerHTML = `
      <div class="demo-login-card">
        <span class="demo-login-badge">${cfg.badge}</span>
        <h2>Sign in to ${cfg.shortTitle}</h2>
        <p class="demo-login-sub">Use a demo account below or click one to sign in instantly.</p>
        <div id="demoLoginError" class="demo-login-error" role="alert"></div>
        <form id="demoLoginForm">
          <div class="demo-login-field">
            <label for="demoEmailInput">Demo Email</label>
            <input type="email" id="demoEmailInput" required value="${cfg.demoAccounts[0].email}" autocomplete="username" />
          </div>
          <div class="demo-login-field">
            <label for="demoPasswordInput">Password</label>
            <input type="password" id="demoPasswordInput" required value="${cfg.demoAccounts[0].password}" autocomplete="current-password" />
          </div>
          <button type="submit" class="demo-login-submit">Sign In to Dashboard →</button>
        </form>
        <div class="demo-accounts-box">
          <div class="demo-accounts-title">1-Click Demo Credentials</div>
          ${chipsHtml}
        </div>
        <div class="demo-login-footer">
          <a href="../index.html">← Back to Portal Home</a>
          <span class="muted">Demo presentation mode</span>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const completeLogin = account => {
      saveSession(role, account);
      overlay.remove();
      buildSidebar(role, cfg, account);
      syncActiveUserDropdown(cfg, account);
    };

    overlay.querySelectorAll("[data-demo-idx]").forEach(btn => {
      btn.addEventListener("click", () => {
        const acc = cfg.demoAccounts[Number(btn.dataset.demoIdx)];
        if (acc) completeLogin(acc);
      });
    });

    document.getElementById("demoLoginForm").addEventListener("submit", e => {
      e.preventDefault();
      const email = document.getElementById("demoEmailInput").value.trim().toLowerCase();
      const password = document.getElementById("demoPasswordInput").value;
      const errEl = document.getElementById("demoLoginError");
      const match = cfg.demoAccounts.find(a => a.email.toLowerCase() === email && a.password === password);
      if (!match) {
        errEl.textContent = "Invalid demo email or password. Click a demo account below to sign in.";
        errEl.style.display = "block";
        return;
      }
      completeLogin(match);
    });
  }

  function showHomeLoginOverlay() {
    const existing = document.getElementById("demoLoginOverlay");
    if (existing) existing.remove();

    const allAccounts = [
      { role: "employee", roleLabel: "Employee", path: "employee-dashboard/index.html", ...DASHBOARD_CONFIG.employee.demoAccounts[0] },
      { role: "employee", roleLabel: "Employee", path: "employee-dashboard/index.html", ...DASHBOARD_CONFIG.employee.demoAccounts[1] },
      { role: "agent", roleLabel: "Support Agent", path: "agent-dashboard/index.html", ...DASHBOARD_CONFIG.agent.demoAccounts[0] },
      { role: "agent", roleLabel: "Support Agent", path: "agent-dashboard/index.html", ...DASHBOARD_CONFIG.agent.demoAccounts[1] },
      { role: "manager", roleLabel: "IT Manager", path: "manager-dashboard/index.html", ...DASHBOARD_CONFIG.manager.demoAccounts[0] },
      { role: "admin", roleLabel: "System Admin", path: "admin-dashboard/index.html", ...DASHBOARD_CONFIG.admin.demoAccounts[0] }
    ];

    const overlay = document.createElement("div");
    overlay.id = "demoLoginOverlay";
    overlay.className = "demo-login-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "IT Helpdesk Demo Login");

    const chipsHtml = allAccounts
      .map(
        (acc, idx) => `
        <button type="button" class="demo-account-chip" data-home-demo-idx="${idx}">
          <span>
            <strong>${acc.roleLabel} — ${acc.name}</strong>
            <span>${acc.email}</span>
          </span>
          <code>${acc.password}</code>
        </button>`
      )
      .join("");

    overlay.innerHTML = `
      <div class="demo-login-card" style="max-width:480px; max-height:92vh; overflow-y:auto;">
        <span class="demo-login-badge">IT Helpdesk &amp; Ticket System</span>
        <h2>Sign in to Your Dashboard</h2>
        <p class="demo-login-sub">Enter a demo email &amp; password or click any role account below.</p>
        <div id="demoLoginError" class="demo-login-error" role="alert"></div>
        <form id="demoLoginForm">
          <div class="demo-login-field">
            <label for="demoEmailInput">Demo Email</label>
            <input type="email" id="demoEmailInput" required value="${allAccounts[0].email}" autocomplete="username" />
          </div>
          <div class="demo-login-field">
            <label for="demoPasswordInput">Password</label>
            <input type="password" id="demoPasswordInput" required value="${allAccounts[0].password}" autocomplete="current-password" />
          </div>
          <button type="submit" class="demo-login-submit">Sign In →</button>
        </form>
        <div class="demo-accounts-box">
          <div class="demo-accounts-title">1-Click Demo Logins (All 4 Roles)</div>
          ${chipsHtml}
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const goToAccount = acc => {
      saveSession(acc.role, { id: acc.id, name: acc.name, dept: acc.dept, email: acc.email, password: acc.password });
      window.location.href = `${acc.path}?demo=${encodeURIComponent(acc.id)}`;
    };

    overlay.querySelectorAll("[data-home-demo-idx]").forEach(btn => {
      btn.addEventListener("click", () => {
        const acc = allAccounts[Number(btn.dataset.homeDemoIdx)];
        if (acc) goToAccount(acc);
      });
    });

    document.getElementById("demoLoginForm").addEventListener("submit", e => {
      e.preventDefault();
      const email = document.getElementById("demoEmailInput").value.trim().toLowerCase();
      const password = document.getElementById("demoPasswordInput").value;
      const errEl = document.getElementById("demoLoginError");
      const match = allAccounts.find(a => a.email.toLowerCase() === email && a.password === password);
      if (!match) {
        errEl.textContent = "Invalid demo email or password. Click one of the role accounts below.";
        errEl.style.display = "block";
        return;
      }
      goToAccount(match);
    });
  }

  function init() {
    if (document.body && document.body.getAttribute("data-dashboard") === "home") {
      showHomeLoginOverlay();
      return;
    }
    const role = detectDashboard();
    if (!role) return;
    const cfg = DASHBOARD_CONFIG[role];

    // Support 1-click jump from Portal Home (?demo=<id>)
    const params = new URLSearchParams(location.search);
    const demoId = params.get("demo");
    if (demoId) {
      const matched = cfg.demoAccounts.find(a => a.id === demoId);
      if (matched) saveSession(role, matched);
    }

    const session = getSession(role);
    if (session) {
      buildSidebar(role, cfg, session);
      syncActiveUserDropdown(cfg, session);
    } else {
      showLoginOverlay(role, cfg);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  global.HelpdeskPortalUI = { DASHBOARD_CONFIG };
})(window);
