const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function createStorageMock() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val)),
    removeItem: key => map.delete(key),
    clear: () => map.clear()
  };
}

function loadStoreSandbox() {
  const sandbox = {
    window: {},
    localStorage: createStorageMock(),
    Date,
    Math,
    JSON,
    console
  };
  sandbox.window = sandbox;
  const storeCode = fs.readFileSync(path.join(__dirname, "..", "shared", "store.js"), "utf8");
  vm.runInNewContext(storeCode, sandbox);
  return sandbox.window.HelpdeskStore;
}

const PRIORITY_WEIGHT = { Critical: 4, High: 3, Medium: 2, Low: 1 };
const STATUS_ORDER = { Open: 1, "In Progress": 2, "Waiting on User": 3, Resolved: 4, Closed: 5 };

function filterTickets(tickets, status, query) {
  const q = (query || "").trim().toLowerCase();
  return tickets.filter(t => {
    const matchesStatus = status === "ALL" || t.status === status;
    const matchesQuery = !q || t.title.toLowerCase().includes(q) || t.id.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });
}

function sortTickets(list, field, dir) {
  const sign = dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    if (field === "priority") return ((PRIORITY_WEIGHT[a.priority] || 0) - (PRIORITY_WEIGHT[b.priority] || 0)) * sign;
    if (field === "status") return ((STATUS_ORDER[a.status] || 99) - (STATUS_ORDER[b.status] || 99)) * sign;
    if (field === "created") return (new Date(a.createdAt) - new Date(b.createdAt)) * sign;
    return (new Date(a.updatedAt) - new Date(b.updatedAt)) * sign;
  });
}

function getSlaPreviewText(slaPolicies, priority) {
  const rule = (slaPolicies || {})[priority];
  if (!rule) return "";
  return `SLA Target: ${Number(rule.responseHours) || 0}h response / ${Number(rule.resolutionHours) || 0}h resolution`;
}

function validateTicketInput(title, description) {
  return (title || "").trim().length >= 5 && (description || "").trim().length >= 15;
}

function isEmployeeActive(data, userId) {
  const user = (data.users || []).find(u => u.id === userId);
  return Boolean(user && user.role === "Employee" && user.active !== false);
}

function runUnitTests() {
  const Store = loadStoreSandbox();
  const data = Store.load();
  const u1Tickets = data.tickets.filter(t => t.createdById === "u1");

  // 1. Filter tests
  assert.strictEqual(filterTickets(u1Tickets, "ALL", "").length, 3, "u1 should have 3 seeded tickets");
  assert.strictEqual(filterTickets(u1Tickets, "Resolved", "").length, 1, "u1 should have 1 resolved ticket");
  assert.strictEqual(filterTickets(u1Tickets, "ALL", "vpn").length, 1, "search 'vpn' should match 1 ticket");
  assert.strictEqual(filterTickets(u1Tickets, "ALL", "TKT-1003").length, 1, "search by ticket ID should match");

  // 2. Sorting tests
  const byPrioDesc = sortTickets(data.tickets, "priority", "desc");
  assert.strictEqual(byPrioDesc[0].priority, "Critical", "Critical should sort first when descending");
  assert.strictEqual(byPrioDesc[byPrioDesc.length - 1].priority, "Low", "Low should sort last when descending");

  const byStatusAsc = sortTickets(data.tickets, "status", "asc");
  assert.strictEqual(byStatusAsc[0].status, "Open", "Open should sort first when status ascending");
  assert.strictEqual(byStatusAsc[byStatusAsc.length - 1].status, "Resolved", "Resolved should sort last when status ascending");

  // 3. SLA preview tests
  assert.strictEqual(getSlaPreviewText(data.slaPolicies, "Critical"), "SLA Target: 1h response / 4h resolution");
  assert.strictEqual(getSlaPreviewText(data.slaPolicies, "Medium"), "SLA Target: 4h response / 24h resolution");
  assert.strictEqual(getSlaPreviewText(data.slaPolicies, "Unknown"), "");

  // 4. Form validation tests
  assert.strictEqual(validateTicketInput("   ", "Valid description longer than 15 chars"), false);
  assert.strictEqual(validateTicketInput("VPN", "Too short"), false);
  assert.strictEqual(validateTicketInput("VPN drops", "Connects then disconnects after ten minutes"), true);

  // 5. Disabled employee guard tests
  assert.strictEqual(isEmployeeActive(data, "u1"), true);
  assert.strictEqual(isEmployeeActive(data, "u3"), false, "Support Agent should not pass employee guard");
  Store.patch(d => {
    const u = d.users.find(x => x.id === "u1");
    if (u) u.active = false;
  });
  assert.strictEqual(isEmployeeActive(Store.load(), "u1"), false, "Disabled employee should be blocked");

  console.log("PR #25 Unit Tests PASSED (5/5 suites).");
}

runUnitTests();
