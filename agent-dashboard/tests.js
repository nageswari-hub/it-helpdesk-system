/**
 * PR #25 & PR #26: Support Agent Dashboard Unit & Integration Tests.
 * Run with: node agent-dashboard/tests.js
 * Or in browser DevTools on agent-dashboard/index.html: window.runAgentTests()
 */
(function () {
  const isNode = typeof module !== "undefined" && typeof window === "undefined";

  function createMemoryStore(seed) {
    let db = JSON.parse(JSON.stringify(seed));
    return {
      load: () => JSON.parse(JSON.stringify(db)),
      save: next => { db = JSON.parse(JSON.stringify(next)); },
      reset: () => { db = JSON.parse(JSON.stringify(seed)); return JSON.parse(JSON.stringify(db)); },
      patch: (mutatorFn, actor, auditAction) => {
        const copy = JSON.parse(JSON.stringify(db));
        mutatorFn(copy);
        if (auditAction) {
          copy.auditLogs.unshift({
            id: `a${Date.now()}`,
            actor: actor || "System",
            action: auditAction,
            timestamp: new Date().toISOString()
          });
        }
        db = copy;
        return copy;
      },
      updateTicket: (id, updates, actor) => {
        const t = db.tickets.find(x => x.id === id);
        if (!t) return null;
        if (updates.assignedToId !== undefined) {
          if (!updates.assignedToId) { t.assignedToId = null; t.assignedToName = "Unassigned"; }
          else {
            const u = db.users.find(x => x.id === updates.assignedToId);
            if (u) { t.assignedToId = u.id; t.assignedToName = u.name; }
          }
        }
        if (updates.status !== undefined) {
          t.status = updates.status;
          if (updates.status === "Resolved" && !t.resolvedAt) t.resolvedAt = new Date().toISOString();
        }
        if (updates.priority !== undefined) t.priority = updates.priority;
        t.updatedAt = new Date().toISOString();
        db.auditLogs.unshift({ id: `a${Date.now()}`, actor, action: `Updated ${id}`, timestamp: new Date().toISOString() });
        return t;
      },
      addComment: (id, comment) => {
        const t = db.tickets.find(x => x.id === id);
        if (!t) return null;
        t.comments.push({ id: `c${Date.now()}`, ...comment, createdAt: new Date().toISOString() });
        db.auditLogs.unshift({ id: `a${Date.now()}`, actor: comment.author, action: `Added ${comment.internal ? "internal note" : "reply"} on ${id}`, timestamp: new Date().toISOString() });
        return t;
      },
      statusBadgeClass: () => "badge",
      priorityBadgeClass: () => "badge",
      formatTimeAgo: () => "1m ago",
      isSlaBreached: () => false,
      escapeHtml: s => String(s)
    };
  }

  function loadHelpersNode() {
    const fs = require("fs");
    const path = require("path");
    const vm = require("vm");
    const now = Date.now();
    const seed = {
      users: [
        { id: "u1", name: "Aarav Sharma", role: "Employee", department: "Finance", active: true },
        { id: "u3", name: "Rohan Verma", role: "Support Agent", department: "IT Support", active: true },
        { id: "u4", name: "Sneha Patel", role: "Support Agent", department: "Network", active: true }
      ],
      slaPolicies: {
        Critical: { responseHours: 1, resolutionHours: 4 },
        High: { responseHours: 2, resolutionHours: 8 },
        Medium: { responseHours: 4, resolutionHours: 24 },
        Low: { responseHours: 8, resolutionHours: 48 }
      },
      tickets: [
        {
          id: "TKT-1",
          title: "Critical Server Down",
          category: "Hardware",
          priority: "Critical",
          status: "Open",
          createdByName: "Aarav Sharma",
          assignedToId: null,
          assignedToName: "Unassigned",
          createdAt: new Date(now - 5 * 3600000).toISOString(),
          updatedAt: new Date(now - 5 * 3600000).toISOString(),
          comments: []
        },
        {
          id: "TKT-2",
          title: "Critical Older Issue",
          category: "Network / VPN",
          priority: "Critical",
          status: "Open",
          createdByName: "Aarav Sharma",
          assignedToId: "u3",
          assignedToName: "Rohan Verma",
          createdAt: new Date(now - 30 * 3600000).toISOString(),
          updatedAt: new Date(now - 26 * 3600000).toISOString(),
          comments: []
        },
        {
          id: "TKT-3",
          title: "Low Priority Request",
          category: "Software",
          priority: "Low",
          status: "Resolved",
          createdByName: "Aarav Sharma",
          assignedToId: "u3",
          assignedToName: "Rohan Verma",
          createdAt: new Date(now - 10 * 3600000).toISOString(),
          updatedAt: new Date(now - 2 * 3600000).toISOString(),
          comments: []
        }
      ],
      auditLogs: []
    };
    const store = createMemoryStore(seed);
    const sandbox = {
      window: { HelpdeskStore: store },
      document: { getElementById: () => null },
      console
    };
    const code = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
    vm.runInNewContext(code, sandbox, { filename: "agent-dashboard/app.js" });
    return { helpers: sandbox.window.AgentDashboardHelpers, store, seed };
  }

  function runTests() {
    const results = [];
    function test(name, fn) {
      try {
        fn();
        results.push({ name, pass: true });
      } catch (err) {
        results.push({ name, pass: false, error: err.message });
      }
    }
    function assert(cond, msg) {
      if (!cond) throw new Error(msg);
    }

    const { helpers, store, seed } = isNode
      ? loadHelpersNode()
      : { helpers: window.AgentDashboardHelpers, store: window.HelpdeskStore, seed: window.HelpdeskStore.load() };
    const nowMs = Date.now();

    // PR #25: Unit tests
    test("SLA state detects breached active tickets", () => {
      const sla = helpers.getSlaState(seed.tickets[0], seed.slaPolicies, nowMs);
      assert(sla.breached === true && sla.text === "SLA Breached", `Expected breached SLA, got ${sla.text}`);
    });

    test("SLA state marks resolved tickets as SLA Met", () => {
      const sla = helpers.getSlaState(seed.tickets[2], seed.slaPolicies, nowMs);
      assert(sla.text === "SLA Met", `Expected SLA Met, got ${sla.text}`);
    });

    test("Priority sort orders Critical before Low and oldest first on ties", () => {
      const sorted = helpers.filterAndSortTickets(seed.tickets, { tab: "ALL", activeAgentId: "u3", sortBy: "priority", nowMs });
      assert(sorted.length === 2, `Expected 2 active tickets, got ${sorted.length}`);
      assert(sorted[0].id === "TKT-2", `Expected oldest Critical TKT-2 first, got ${sorted[0].id}`);
    });

    test("Tab counts accurately split ALL / MINE / UNASSIGNED / RESOLVED", () => {
      const counts = helpers.computeTabCounts(seed.tickets, "u3");
      assert(counts.ALL === 2 && counts.MINE === 1 && counts.UNASSIGNED === 1 && counts.RESOLVED === 1, JSON.stringify(counts));
    });

    test("Preset filters isolate My Criticals and Stale >24h", () => {
      const crit = helpers.filterAndSortTickets(seed.tickets, { tab: "ALL", activeAgentId: "u3", preset: "MY_CRITICALS", nowMs });
      assert(crit.length === 1 && crit[0].id === "TKT-2", "My Criticals mismatch");
      const stale = helpers.filterAndSortTickets(seed.tickets, { tab: "ALL", activeAgentId: "u3", preset: "STALE_24H", nowMs });
      assert(stale.length === 1 && stale[0].id === "TKT-2", "Stale >24h mismatch");
    });

    test("safeImageDataUrl rejects javascript: URLs and accepts data:image/png", () => {
      assert(helpers.safeImageDataUrl("javascript:alert(1)") === "", "Rejected javascript URL");
      assert(helpers.safeImageDataUrl("data:image/png;base64,AAAA") !== "", "Accepted PNG data URL");
    });

    // PR #26: Integration test — Claim -> Internal Note -> Reply -> Resolve
    test("Integration: Claim -> Internal Note -> Public Reply -> Resolve keeps notes isolated", () => {
      const targetId = "TKT-1";
      store.updateTicket(targetId, { assignedToId: "u3", status: "In Progress" }, "Rohan Verma");
      store.addComment(targetId, { author: "Rohan Verma", role: "Support Agent", text: "Checking server PSU.", internal: true });
      store.addComment(targetId, { author: "Rohan Verma", role: "Support Agent", text: "Technician dispatched.", internal: false });
      store.updateTicket(targetId, { status: "Resolved" }, "Rohan Verma");
      store.patch(d => {
        const t = d.tickets.find(x => x.id === targetId);
        if (t) t.resolutionSummary = "Replaced faulty PSU unit.";
      });

      const after = store.load();
      const ticket = after.tickets.find(t => t.id === targetId);
      assert(ticket.status === "Resolved", "Ticket should be Resolved");
      assert(ticket.assignedToId === "u3", "Ticket should stay assigned to Rohan");
      assert(ticket.resolutionSummary === "Replaced faulty PSU unit.", "Resolution summary should persist");
      const internalNotes = ticket.comments.filter(c => c.internal);
      const publicReplies = ticket.comments.filter(c => !c.internal);
      assert(internalNotes.length === 1 && publicReplies.length === 1, "Internal notes must stay isolated from public replies");
      const audit = helpers.getTicketAuditEvents(after.auditLogs, targetId);
      assert(audit.length >= 4, `Expected >=4 audit events, got ${audit.length}`);
    });

    const passed = results.filter(r => r.pass).length;
    const failed = results.length - passed;
    if (isNode) {
      results.forEach(r => console.log(`${r.pass ? "PASS" : "FAIL"} — ${r.name}${r.error ? `: ${r.error}` : ""}`));
      console.log(`\nAgent Dashboard Tests: ${passed}/${results.length} passed.`);
      if (failed > 0) process.exit(1);
    }
    return { total: results.length, passed, failed, results };
  }

  if (isNode) runTests();
  else window.runAgentTests = runTests;
})();
