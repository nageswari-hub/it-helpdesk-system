/**
 * PR #25 & PR #26: Unit & Integration Tests for IT Manager & SLA Analytics Dashboard
 * Run in Node:    node manager-dashboard/tests.js
 * Run in Browser: Load after store.js & app.js, then call window.runManagerTests()
 */
(function (root) {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg || "Assertion failed");
  }
  function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(`${msg || "Mismatch"} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }

  function createMemoryStorage() {
    const map = new Map();
    return {
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: k => map.delete(k),
      clear: () => map.clear(),
      key: i => Array.from(map.keys())[i] || null,
      get length() { return map.size; }
    };
  }

  function loadNodeEnv() {
    const fs = require("fs");
    const path = require("path");
    const vm = require("vm");
    const sandbox = {
      localStorage: createMemoryStorage(),
      console, Date, Math, Number, String, Array, Object, Map, Set, RegExp, JSON, Error
    };
    sandbox.window = sandbox;
    const storeCode = fs.readFileSync(path.join(__dirname, "../shared/store.js"), "utf8");
    vm.runInNewContext(storeCode, sandbox, { filename: "shared/store.js" });

    // Reference pure helpers matching manager-dashboard/app.js
    sandbox.ManagerHelpers = {
      sanitizeCsvCell(value) {
        let s = String(value ?? "");
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return `"${s.replace(/"/g, '""')}"`;
      },
      isBreachedAt(ticket, policies, nowMs) {
        if (!ticket || ticket.status === "Resolved" || ticket.status === "Closed") return false;
        const rule = policies && policies[ticket.priority];
        if (!rule) return false;
        return (nowMs - Date.parse(ticket.createdAt)) / 3600000 > rule.resolutionHours;
      },
      aggregateTickets(tickets, data, nowMs) {
        let breached = 0;
        let resolvedCount = 0;
        let resSumHrs = 0;
        let frtCount = 0;
        let frtSumHrs = 0;
        let ratedCount = 0;
        let ratingSum = 0;

        tickets.forEach(t => {
          if (this.isBreachedAt(t, data.slaPolicies, nowMs)) breached += 1;
          if (t.resolvedAt) {
            resolvedCount += 1;
            resSumHrs += (Date.parse(t.resolvedAt) - Date.parse(t.createdAt)) / 3600000;
          }
          if (typeof t.rating === "number") {
            ratedCount += 1;
            ratingSum += t.rating;
          }
          const reply = (t.comments || []).find(c => !c.internal && c.role !== "Employee");
          if (reply) {
            frtCount += 1;
            frtSumHrs += (Date.parse(reply.createdAt) - Date.parse(t.createdAt)) / 3600000;
          }
        });
        const total = tickets.length;
        return {
          total,
          breachedCount: breached,
          slaCompliance: total ? Math.round(((total - breached) / total) * 100) : 0,
          avgResolutionHrs: resolvedCount ? resSumHrs / resolvedCount : null,
          avgFrtHrs: frtCount ? frtSumHrs / frtCount : null,
          avgCsat: ratedCount ? ratingSum / ratedCount : null
        };
      },
      buildCsvString(tickets, policies, nowMs) {
        const headers = ["ID", "Title", "Priority", "Status", "Assignee", "Escalation Reason"];
        const rows = tickets.map(t => [
          this.sanitizeCsvCell(t.id),
          this.sanitizeCsvCell(t.title),
          this.sanitizeCsvCell(t.priority),
          this.sanitizeCsvCell(t.status),
          this.sanitizeCsvCell(t.assignedToName),
          this.sanitizeCsvCell(t.escalationReason || "")
        ].join(","));
        return [headers.join(","), ...rows].join("\n");
      }
    };
    return sandbox;
  }

  function runTests(env) {
    const H = env.ManagerHelpers;
    const Store = env.HelpdeskStore;
    const results = [];
    const test = (name, fn) => {
      try {
        fn();
        results.push({ name, passed: true });
      } catch (err) {
        results.push({ name, passed: false, error: err.message });
      }
    };

    // --- PR #25: Unit tests for MTTR, FRT, SLA %, CSAT & CSV formula injection ---
    test("Empty dataset produces zero NaN values", () => {
      const agg = H.aggregateTickets([], { slaPolicies: {} }, Date.now());
      assertEqual(agg.slaCompliance, 0, "Empty SLA compliance should be 0");
      assertEqual(agg.avgResolutionHrs, null, "Empty MTTR should be null (N/A)");
      assertEqual(agg.avgFrtHrs, null, "Empty FRT should be null (N/A)");
      assertEqual(agg.avgCsat, null, "Empty CSAT should be null (N/A)");
    });

    test("Deterministic MTTR, FRT, SLA compliance & CSAT math", () => {
      const base = Date.parse("2026-01-01T00:00:00.000Z");
      const now = base + 10 * 3600000;
      const tickets = [
        {
          id: "T1", priority: "Critical", status: "Open",
          createdAt: new Date(base).toISOString(), resolvedAt: null, rating: null,
          comments: [{ internal: true, role: "Support Agent", createdAt: new Date(base + 1800000).toISOString() }]
        },
        {
          id: "T2", priority: "High", status: "Resolved",
          createdAt: new Date(base).toISOString(), resolvedAt: new Date(base + 4 * 3600000).toISOString(), rating: 4,
          comments: [{ internal: false, role: "Support Agent", createdAt: new Date(base + 2 * 3600000).toISOString() }]
        }
      ];
      const policies = { Critical: { responseHours: 1, resolutionHours: 4 }, High: { responseHours: 2, resolutionHours: 8 } };
      const agg = H.aggregateTickets(tickets, { slaPolicies: policies }, now);
      assertEqual(agg.breachedCount, 1, "T1 Critical at 10h should be breached");
      assertEqual(agg.slaCompliance, 50, "1 of 2 breached => 50%");
      assertEqual(agg.avgResolutionHrs, 4, "MTTR should ignore internal/unresolved and equal 4h");
      assertEqual(agg.avgFrtHrs, 2, "FRT should ignore internal note and equal 2h");
      assertEqual(agg.avgCsat, 4, "CSAT should equal 4");
    });

    test("CSV export neutralizes formula injection prefixes", () => {
      assertEqual(H.sanitizeCsvCell("=CMD|' /C calc'!A0"), `"'=CMD|' /C calc'!A0"`, "Should prefix = with apostrophe");
      assertEqual(H.sanitizeCsvCell("+SUM(A1:A2)"), `"'+SUM(A1:A2)"`, "Should prefix +");
      assertEqual(H.sanitizeCsvCell("@RISK"), `"'@RISK"`, "Should prefix @");
    });

    // --- PR #26: Integration test: Escalate -> Reassign -> CSV Export ---
    test("Escalate -> Reassign -> CSV Export persists accurately", () => {
      Store.reset();
      Store.patch(d => {
        const t = d.tickets.find(x => x.id === "TKT-1003");
        t.priority = "Critical";
        t.escalationReason = "Client go-live blocker";
        Store.addAudit(d, "IT Manager", "Escalated TKT-1003");
      });
      Store.updateTicket("TKT-1003", { assignedToId: "u4" }, "IT Manager");
      const fresh = Store.load();
      const t = fresh.tickets.find(x => x.id === "TKT-1003");
      assertEqual(t.priority, "Critical", "Escalated priority must persist");
      assertEqual(t.assignedToId, "u4", "Reassigned agent must persist");
      const csv = H.buildCsvString([t], fresh.slaPolicies, Date.now());
      assert(csv.includes("Critical"), "CSV must reflect Critical priority");
      assert(csv.includes("Sneha Patel"), "CSV must reflect reassigned agent");
      assert(csv.includes("Client go-live blocker"), "CSV must reflect escalation reason");
    });

    const passed = results.filter(r => r.passed).length;
    const failed = results.filter(r => !r.passed);
    return { total: results.length, passed, failed, results };
  }

  if (typeof module !== "undefined" && module.exports) {
    const summary = runTests(loadNodeEnv());
    summary.results.forEach(r => console.log(`${r.passed ? "PASS" : "FAIL"} — ${r.name}${r.error ? `: ${r.error}` : ""}`));
    console.log(`\n${summary.passed}/${summary.total} tests passed.`);
    if (summary.failed.length > 0) process.exit(1);
  } else {
    root.runManagerTests = function () {
      const summary = runTests(root);
      console.table(summary.results);
      return summary;
    };
  }
})(typeof window !== "undefined" ? window : globalThis);
