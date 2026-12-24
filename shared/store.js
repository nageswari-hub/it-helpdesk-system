(function (global) {
  const STORAGE_KEY = "it_helpdesk_system_v1";

  const DEFAULT_DATA = {
    users: [
      { id: "u1", name: "Aarav Sharma", email: "aarav@company.com", role: "Employee", department: "Finance", active: true },
      { id: "u2", name: "Priya Nair", email: "priya@company.com", role: "Employee", department: "Marketing", active: true },
      { id: "u3", name: "Rohan Verma", email: "rohan@company.com", role: "Support Agent", department: "IT Support", active: true },
      { id: "u4", name: "Sneha Patel", email: "sneha@company.com", role: "Support Agent", department: "Network & Infra", active: true },
      { id: "u5", name: "Vikram Rao", email: "vikram@company.com", role: "IT Manager", department: "IT Operations", active: true },
      { id: "u6", name: "Ananya Iyer", email: "ananya@company.com", role: "System Admin", department: "IT Security", active: true }
    ],
    categories: ["Hardware", "Software", "Network / VPN", "Access & Passwords", "Email & Collaboration"],
    slaPolicies: {
      Critical: { responseHours: 1, resolutionHours: 4 },
      High: { responseHours: 2, resolutionHours: 8 },
      Medium: { responseHours: 4, resolutionHours: 24 },
      Low: { responseHours: 8, resolutionHours: 48 }
    },
    kbArticles: [
      { id: "kb1", title: "How to reset your VPN connection", category: "Network / VPN", solution: "Disconnect Cisco AnyConnect, clear cached credentials, and sign in again with MFA.", helpfulCount: 0 },
      { id: "kb2", title: "Outlook keeps asking for password", category: "Email & Collaboration", solution: "Open Windows Credential Manager, remove old Office entries, and restart Outlook.", helpfulCount: 0 },
      { id: "kb3", title: "Requesting new software installation", category: "Software", solution: "Raise a ticket under Software with manager approval attached.", helpfulCount: 0 }
    ],
    cannedResponses: [
      "We have reviewed your issue and are investigating it now.",
      "Could you please restart your system and confirm if the issue persists?",
      "This has been resolved. Please verify and rate your support experience."
    ],
    routingRules: {},
    settings: {
      ticketPrefix: "TKT-",
      slaMode: "24/7",
      auditRetention: 50
    },
    tickets: [
      {
        id: "TKT-1001",
        title: "VPN disconnects every 10 minutes on Windows 11",
        description: "Since this morning's update, corporate VPN drops repeatedly while accessing internal ERP.",
        category: "Network / VPN",
        priority: "High",
        status: "In Progress",
        createdById: "u1",
        createdByName: "Aarav Sharma",
        assignedToId: "u4",
        assignedToName: "Sneha Patel",
        createdAt: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 1 * 3600 * 1000).toISOString(),
        resolvedAt: null,
        rating: null,
        comments: [
          { id: "c1", author: "Aarav Sharma", role: "Employee", text: "Happens on both home Wi-Fi and mobile hotspot.", internal: false, createdAt: new Date(Date.now() - 4 * 3600 * 1000).toISOString() },
          { id: "c2", author: "Sneha Patel", role: "Support Agent", text: "Checking gateway session timeout logs for Aarav's profile.", internal: true, createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }
        ]
      },
      {
        id: "TKT-1002",
        title: "Laptop battery swelling & overheating",
        description: "Trackpad is lifting slightly and laptop gets very warm during video calls.",
        category: "Hardware",
        priority: "Critical",
        status: "Open",
        createdById: "u2",
        createdByName: "Priya Nair",
        assignedToId: null,
        assignedToName: "Unassigned",
        createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        resolvedAt: null,
        rating: null,
        comments: []
      },
      {
        id: "TKT-1003",
        title: "Need Figma Pro license access",
        description: "Joined the Q1 campaign redesign team and need editor permissions.",
        category: "Access & Passwords",
        priority: "Medium",
        status: "Waiting on User",
        createdById: "u1",
        createdByName: "Aarav Sharma",
        assignedToId: "u3",
        assignedToName: "Rohan Verma",
        createdAt: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
        resolvedAt: null,
        rating: null,
        comments: [
          { id: "c3", author: "Rohan Verma", role: "Support Agent", text: "Please reply with your reporting manager's approval email.", internal: false, createdAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString() }
        ]
      },
      {
        id: "TKT-1004",
        title: "Shared drive permission error on Finance folder",
        description: "Getting 'Access Denied' when opening FY26 budget workbook.",
        category: "Access & Passwords",
        priority: "Low",
        status: "Resolved",
        createdById: "u1",
        createdByName: "Aarav Sharma",
        assignedToId: "u3",
        assignedToName: "Rohan Verma",
        createdAt: new Date(Date.now() - 30 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 18 * 3600 * 1000).toISOString(),
        resolvedAt: new Date(Date.now() - 18 * 3600 * 1000).toISOString(),
        rating: 5,
        comments: [
          { id: "c4", author: "Rohan Verma", role: "Support Agent", text: "Added you to the Finance-ReadWrite AD group. Please test now.", internal: false, createdAt: new Date(Date.now() - 18 * 3600 * 1000).toISOString() }
        ]
      }
    ],
    auditLogs: [
      { id: "a1", actor: "Ananya Iyer", action: "Initialized SLA policies and 5 default ticket categories", timestamp: new Date(Date.now() - 48 * 3600 * 1000).toISOString() },
      { id: "a2", actor: "Rohan Verma", action: "Resolved ticket TKT-1004", timestamp: new Date(Date.now() - 18 * 3600 * 1000).toISOString() },
      { id: "a3", actor: "Priya Nair", action: "Created Critical ticket TKT-1002", timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }
    ]
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = clone(DEFAULT_DATA);
        save(seed);
        return seed;
      }
      return JSON.parse(raw);
    } catch (e) {
      return clone(DEFAULT_DATA);
    }
  }

  function save(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function reset() {
    const seed = clone(DEFAULT_DATA);
    save(seed);
    return seed;
  }

  function addAudit(data, actor, action) {
    data.auditLogs.unshift({
      id: "a" + Date.now(),
      actor: actor || "System",
      action,
      timestamp: new Date().toISOString()
    });
    const maxLogs = (data.settings && data.settings.auditRetention) || 50;
    if (data.auditLogs.length > maxLogs) data.auditLogs.length = maxLogs;
  }

  function patch(mutatorFn, actor, auditAction) {
    const data = load();
    mutatorFn(data);
    if (auditAction) addAudit(data, actor, auditAction);
    save(data);
    return data;
  }

  function createTicket({ title, description, category, priority, createdById }) {
    const data = load();
    const user = data.users.find(u => u.id === createdById) || data.users[0];
    const nextNum = 1001 + data.tickets.length + Math.floor(Math.random() * 10);
    const id = "TKT-" + nextNum;
    const now = new Date().toISOString();
    const ticket = {
      id,
      title: title.trim(),
      description: description.trim(),
      category,
      priority,
      status: "Open",
      createdById: user.id,
      createdByName: user.name,
      assignedToId: null,
      assignedToName: "Unassigned",
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
      rating: null,
      comments: []
    };
    data.tickets.unshift(ticket);
    addAudit(data, user.name, `Created ${priority} ticket ${id}`);
    save(data);
    return ticket;
  }

  function updateTicket(ticketId, updates, actorName) {
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    if (!ticket) return null;

    if (updates.assignedToId !== undefined) {
      if (!updates.assignedToId) {
        ticket.assignedToId = null;
        ticket.assignedToName = "Unassigned";
      } else {
        const agent = data.users.find(u => u.id === updates.assignedToId);
        if (agent) {
          ticket.assignedToId = agent.id;
          ticket.assignedToName = agent.name;
        }
      }
    }

    if (updates.status !== undefined) {
      ticket.status = updates.status;
      if (updates.status === "Resolved" && !ticket.resolvedAt) {
        ticket.resolvedAt = new Date().toISOString();
      } else if (updates.status !== "Resolved" && updates.status !== "Closed") {
        ticket.resolvedAt = null;
      }
    }

    if (updates.priority !== undefined) ticket.priority = updates.priority;
    if (updates.rating !== undefined) ticket.rating = updates.rating;
    ticket.updatedAt = new Date().toISOString();

    addAudit(data, actorName || "Staff", `Updated ${ticketId} (${Object.keys(updates).join(", ")})`);
    save(data);
    return ticket;
  }

  function addComment(ticketId, { author, role, text, internal }) {
    const data = load();
    const ticket = data.tickets.find(t => t.id === ticketId);
    if (!ticket || !text.trim()) return null;
    ticket.comments.push({
      id: "c" + Date.now(),
      author,
      role,
      text: text.trim(),
      internal: !!internal,
      createdAt: new Date().toISOString()
    });
    ticket.updatedAt = new Date().toISOString();
    addAudit(data, author, `Added ${internal ? "internal note" : "reply"} on ${ticketId}`);
    save(data);
    return ticket;
  }

  function statusBadgeClass(status) {
    if (status === "Open") return "badge-open";
    if (status === "In Progress") return "badge-progress";
    if (status === "Waiting on User") return "badge-waiting";
    if (status === "Resolved") return "badge-resolved";
    return "badge-closed";
  }

  function priorityBadgeClass(priority) {
    if (priority === "Critical") return "prio-critical";
    if (priority === "High") return "prio-high";
    if (priority === "Medium") return "prio-medium";
    return "prio-low";
  }

  function formatTimeAgo(iso) {
    const diffMins = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    if (diffMins < 60) return `${diffMins}m ago`;
    const hrs = Math.floor(diffMins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  function isSlaBreached(ticket, policies) {
    if (ticket.status === "Resolved" || ticket.status === "Closed") return false;
    const rule = policies[ticket.priority];
    if (!rule) return false;
    const ageHours = (Date.now() - new Date(ticket.createdAt).getTime()) / 3600000;
    return ageHours > rule.resolutionHours;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  global.HelpdeskStore = {
    load,
    save,
    reset,
    patch,
    addAudit,
    createTicket,
    updateTicket,
    addComment,
    statusBadgeClass,
    priorityBadgeClass,
    formatTimeAgo,
    isSlaBreached,
    escapeHtml
  };
})(window);
