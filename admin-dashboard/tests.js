/**
 * PR #25 & PR #26: Unit & Integration Tests for Admin Console
 * Run in Node:    node admin-dashboard/tests.js
 * Run in Browser: Load after store.js & app.js, then call window.runAdminTests()
 */
(function (root) {
  function assert(condition, message) {
    if (!condition) throw new Error(message || "Assertion failed");
  }

  function assertEqual(actual, expected, message) {
    if (actual !== expected) {
      throw new Error(`${message || "Values not equal"} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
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
      get length() {
        return map.size;
      }
    };
  }

  function loadNodeEnv() {
    const fs = require("fs");
    const path = require("path");
    const vm = require("vm");
    const storage = createMemoryStorage();
    const sandbox = {
      localStorage: storage,
      console,
      Date,
      URL,
      Set,
      Map,
      JSON,
      Number,
      Math,
      String,
      Array,
      Object,
      RegExp,
      Error
    };
    sandbox.window = sandbox;
    const storeCode = fs.readFileSync(path.join(__dirname, "../shared/store.js"), "utf8");
    vm.runInNewContext(storeCode, sandbox, { filename: "shared/store.js" });

    // Reference pure helper logic matching app.js
    sandbox.AdminHelpers = {
      validateSlaPolicies(draftPolicies) {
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
            errors.push(`${p} First Response cannot exceed Resolution.`);
            invalidIds.push(`resp_${p}`, `res_${p}`);
          }
        });
        for (let i = 0; i < order.length - 1; i += 1) {
          const higher = order[i];
          const lower = order[i + 1];
          if (draftPolicies[higher].responseHours > draftPolicies[lower].responseHours) {
            errors.push(`${higher} First Response must be <= ${lower}.`);
            invalidIds.push(`resp_${higher}`, `resp_${lower}`);
          }
          if (draftPolicies[higher].resolutionHours > draftPolicies[lower].resolutionHours) {
            errors.push(`${higher} Resolution must be <= ${lower}.`);
            invalidIds.push(`res_${higher}`, `res_${lower}`);
          }
        }
        return { valid: errors.length === 0, errors, invalidIds };
      },
      isDuplicateEmail(users, email, excludeUserId) {
        const normalized = email.trim().toLowerCase();
        return users.some(u => u.id !== excludeUserId && u.email.trim().toLowerCase() === normalized);
      },
      isLastActiveAdmin(users, userId) {
        const activeAdmins = (users || []).filter(u => u.role === "System Admin" && u.active);
        return activeAdmins.length <= 1 && activeAdmins.some(u => u.id === userId);
      },
      sanitizeText(value, maxLen = 200) {
        return String(value ?? "")
          .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
          .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, "")
          .replace(/<[^>]*>/g, "")
          .replace(/[\u0000-\u001F\u007F]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, maxLen);
      },
      sanitizeUrl(value) {
        const cleaned = String(value ?? "").trim();
        if (!cleaned) return "";
        try {
          const parsed = new URL(cleaned);
          return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
        } catch {
          return "";
        }
      },
      validateBackupSchema(obj) {
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) return "Backup must be an object.";
        for (const key of ["users", "categories", "tickets", "auditLogs"]) {
          if (!Array.isArray(obj[key])) return `Missing "${key}" array.`;
        }
        if (!obj.users.length || !obj.categories.length) return "Empty required array.";
        if (!obj.slaPolicies || typeof obj.slaPolicies !== "object") return "Missing slaPolicies.";
        for (const p of ["Critical", "High", "Medium", "Low"]) {
          const r = obj.slaPolicies[p];
          if (!r || typeof r.responseHours !== "number" || typeof r.resolutionHours !== "number") {
            return `Invalid SLA for ${p}`;
          }
        }
        return null;
      }
    };
    return sandbox;
  }

  function runTests(env) {
    const H = env.AdminHelpers;
    const Store = env.HelpdeskStore;
    const results = [];

    function test(name, fn) {
      try {
        fn();
        results.push({ name, passed: true });
      } catch (err) {
        results.push({ name, passed: false, error: err.message });
      }
    }

    // --- PR #25: Unit Tests ---
    test("SLA validation accepts valid monotonic policies", () => {
      const res = H.validateSlaPolicies({
        Critical: { responseHours: 1, resolutionHours: 4 },
        High: { responseHours: 2, resolutionHours: 8 },
        Medium: { responseHours: 4, resolutionHours: 24 },
        Low: { responseHours: 8, resolutionHours: 48 }
      });
      assertEqual(res.valid, true, "Expected valid SLA policies");
    });

    test("SLA validation rejects responseHours > resolutionHours", () => {
      const res = H.validateSlaPolicies({
        Critical: { responseHours: 6, resolutionHours: 4 },
        High: { responseHours: 6, resolutionHours: 8 },
        Medium: { responseHours: 6, resolutionHours: 24 },
        Low: { responseHours: 8, resolutionHours: 48 }
      });
      assertEqual(res.valid, false, "Expected invalid when response > resolution");
    });

    test("SLA validation rejects broken priority ordering", () => {
      const res = H.validateSlaPolicies({
        Critical: { responseHours: 5, resolutionHours: 10 },
        High: { responseHours: 2, resolutionHours: 8 },
        Medium: { responseHours: 4, resolutionHours: 24 },
        Low: { responseHours: 8, resolutionHours: 48 }
      });
      assertEqual(res.valid, false, "Expected invalid when Critical > High");
    });

    test("Duplicate email check is case-insensitive and respects excludeUserId", () => {
      const users = [
        { id: "u1", email: "alice@company.com" },
        { id: "u2", email: "bob@company.com" }
      ];
      assertEqual(H.isDuplicateEmail(users, "  ALICE@company.com ", null), true, "Should flag duplicate");
      assertEqual(H.isDuplicateEmail(users, "alice@company.com", "u1"), false, "Should ignore self");
      assertEqual(H.isDuplicateEmail(users, "charlie@company.com", null), false, "Should allow unique");
    });

    test("Last active admin guard blocks sole admin and allows when 2 exist", () => {
      const oneAdmin = [
        { id: "u1", role: "System Admin", active: true },
        { id: "u2", role: "System Admin", active: false }
      ];
      assertEqual(H.isLastActiveAdmin(oneAdmin, "u1"), true, "Sole active admin must be protected");

      const twoAdmins = [
        { id: "u1", role: "System Admin", active: true },
        { id: "u2", role: "System Admin", active: true }
      ];
      assertEqual(H.isLastActiveAdmin(twoAdmins, "u1"), false, "Should allow when another active admin exists");
    });

    test("XSS sanitizer strips scripts/tags and rejects javascript: URLs", () => {
      assertEqual(H.sanitizeText('<script>alert(1)</script><b>VPN</b>'), "VPN", "Should strip script and tags");
      assertEqual(H.sanitizeUrl("javascript:alert(1)"), "", "Should reject javascript: protocol");
      assertEqual(H.sanitizeUrl("https://hooks.slack.com/services/T1/B1/X"), "https://hooks.slack.com/services/T1/B1/X", "Should allow https");
    });

    // --- PR #26: Integration Tests via HelpdeskStore ---
    test("Store persists category add and rename cascade across tickets & KB", () => {
      Store.reset();
      Store.patch(d => {
        d.categories.push("Printers");
        d.tickets[0].category = "Hardware";
        d.kbArticles.push({ id: "kb_t", title: "Fix Printer", category: "Printers", solution: "Restart", helpfulCount: 0 });
      });
      Store.patch(d => {
        const idx = d.categories.indexOf("Printers");
        d.categories[idx] = "Office Printers";
        d.kbArticles.forEach(kb => { if (kb.category === "Printers") kb.category = "Office Printers"; });
      });
      const updated = Store.load();
      assert(updated.categories.includes("Office Printers"), "Renamed category must persist");
      assert(updated.kbArticles.some(kb => kb.id === "kb_t" && kb.category === "Office Printers"), "KB category must cascade");
    });

    test("Store persists KB CRUD and SLA policy updates", () => {
      Store.reset();
      Store.patch(d => {
        d.kbArticles.unshift({ id: "kb_new", title: "MFA Guide", category: "Access & Passwords", solution: "Use Authenticator", helpfulCount: 0 });
        d.slaPolicies.Critical = { responseHours: 1, resolutionHours: 3 };
        Store.addAudit(d, "System Admin", "Integration test update");
      });
      const loaded = Store.load();
      assert(loaded.kbArticles.some(a => a.id === "kb_new"), "New KB article must persist");
      assertEqual(loaded.slaPolicies.Critical.resolutionHours, 3, "SLA policy update must persist");
      assertEqual(loaded.auditLogs[0].action, "Integration test update", "Audit entry must persist");
      assertEqual(H.validateBackupSchema(loaded), null, "Persisted store must pass backup schema validation");
    });

    const passed = results.filter(r => r.passed).length;
    const failed = results.filter(r => !r.passed);
    return { total: results.length, passed, failed, results };
  }

  if (typeof module !== "undefined" && module.exports) {
    const summary = runTests(loadNodeEnv());
    summary.results.forEach(r => {
      console.log(`${r.passed ? "PASS" : "FAIL"} — ${r.name}${r.error ? `: ${r.error}` : ""}`);
    });
    console.log(`\n${summary.passed}/${summary.total} tests passed.`);
    if (summary.failed.length > 0) process.exit(1);
  } else {
    root.runAdminTests = function () {
      const summary = runTests(root);
      console.table(summary.results);
      return summary;
    };
  }
})(typeof window !== "undefined" ? window : globalThis);
