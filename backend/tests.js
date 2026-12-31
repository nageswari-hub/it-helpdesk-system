const assert = require("assert");
const { createDefaultData } = require("./defaultData");
const {
  PRIORITY_ORDER,
  sanitizeText,
  sanitizeUrl,
  isValidEmail,
  escapeRegExp,
  validateSlaPolicies,
  validateTicketPayload,
  validateUserPayload,
  sanitizeAttachment,
  computeSlaMetrics
} = require("./validators");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, pass: true });
  } catch (err) {
    results.push({ name, pass: false, error: err.message });
  }
}

test("sanitizeText strips script/style tags and control chars", () => {
  const dirty = '<script>alert(1)</script><style>body{}</style>Hello <b>World</b>\u0007!';
  assert.strictEqual(sanitizeText(dirty, 50), "Hello World !");
  assert.strictEqual(sanitizeText("a".repeat(300), 20).length, 20);
});

test("sanitizeUrl allows http/https and rejects javascript/data protocols", () => {
  assert.strictEqual(sanitizeUrl("https://hooks.slack.com/services/a/b"), "https://hooks.slack.com/services/a/b");
  assert.strictEqual(sanitizeUrl("http://localhost:3000/hook"), "http://localhost:3000/hook");
  assert.strictEqual(sanitizeUrl("javascript:alert(1)"), "");
  assert.strictEqual(sanitizeUrl("data:text/html,hi"), "");
  assert.strictEqual(sanitizeUrl(""), "");
});

test("isValidEmail validates normal emails and rejects malformed values", () => {
  assert.strictEqual(isValidEmail("aarav@company.com"), true);
  assert.strictEqual(isValidEmail("bad-email"), false);
  assert.strictEqual(isValidEmail("user@domain"), false);
  assert.strictEqual(isValidEmail(""), false);
});

test("escapeRegExp escapes special regex metacharacters", () => {
  assert.strictEqual(escapeRegExp("VPN (1.0)+? [test]"), "VPN \\(1\\.0\\)\\+\\? \\[test\\]");
});

test("validateSlaPolicies enforces monotonic bounds", () => {
  const seed = createDefaultData();
  assert.strictEqual(validateSlaPolicies(seed.slaPolicies), null);
  const badResp = JSON.parse(JSON.stringify(seed.slaPolicies));
  badResp.Critical.responseHours = 10;
  assert.ok(validateSlaPolicies(badResp));
  const badOrder = JSON.parse(JSON.stringify(seed.slaPolicies));
  badOrder.High.resolutionHours = 2;
  assert.ok(validateSlaPolicies(badOrder));
});

test("validateTicketPayload checks lengths and defaults priority", () => {
  const bad = validateTicketPayload({ title: "Hi", description: "No", category: "" });
  assert.strictEqual(bad.valid, false);
  assert.strictEqual(bad.errors.length, 3);
  const ok = validateTicketPayload({ title: "Printer jammed", description: "Floor 3 printer error", category: "Hardware" });
  assert.strictEqual(ok.valid, true);
  assert.strictEqual(ok.data.priority, "Medium");
});

test("validateUserPayload rejects invalid role and availability", () => {
  const bad = validateUserPayload({ name: "Test", email: "bad", department: "IT", role: "Root", availability: "Sleep" });
  assert.strictEqual(bad.valid, false);
  assert.ok(bad.errors.length >= 3);
  const ok = validateUserPayload({ name: "Maya", email: "maya@company.com", department: "Ops", role: "Support Agent", availability: "Busy" });
  assert.strictEqual(ok.valid, true);
  assert.strictEqual(ok.data.availability, "Busy");
});

test("sanitizeAttachment keeps safe image data URLs and drops unsafe payloads", () => {
  assert.strictEqual(sanitizeAttachment(null), null);
  assert.strictEqual(sanitizeAttachment({ name: "big.png", size: 9999999, type: "image/png" }), null);
  const safe = sanitizeAttachment({
    name: "error.png",
    size: 1024,
    type: "image/png",
    dataUrl: "data:image/png;base64,iVBORw0KGgo="
  });
  assert.strictEqual(safe.name, "error.png");
  assert.ok(safe.dataUrl.startsWith("data:image/png;base64,"));
  const stripped = sanitizeAttachment({
    name: "xss.png",
    size: 100,
    type: "image/png",
    dataUrl: "javascript:alert(1)"
  });
  assert.strictEqual(stripped.dataUrl, "");
});

test("createDefaultData produces valid unique IDs and valid SLA policies", () => {
  const seed = createDefaultData();
  const userIds = new Set(seed.users.map(u => u.id));
  const ticketIds = new Set(seed.tickets.map(t => t.id));
  assert.strictEqual(userIds.size, seed.users.length);
  assert.strictEqual(ticketIds.size, seed.tickets.length);
  assert.strictEqual(PRIORITY_ORDER.every(p => Boolean(seed.slaPolicies[p])), true);
  assert.strictEqual(validateSlaPolicies(seed.slaPolicies), null);
});

test("computeSlaMetrics handles default seed and empty ticket list cleanly", () => {
  const empty = computeSlaMetrics([], {});
  assert.strictEqual(empty.totalTickets, 0);
  assert.strictEqual(empty.slaCompliancePct, 100);
  assert.strictEqual(empty.avgCsat, null);
  assert.strictEqual(empty.avgFrtHours, null);
  const seed = createDefaultData();
  const stats = computeSlaMetrics(seed.tickets, seed.slaPolicies);
  assert.strictEqual(stats.totalTickets, seed.tickets.length);
  assert.strictEqual(stats.resolvedCount, 1);
  assert.strictEqual(stats.avgCsat, 5);
  assert.ok(stats.byStatus.Open >= 1);
});

const passed = results.filter(r => r.pass).length;
const failed = results.length - passed;
results.forEach(r => console.log(`${r.pass ? "PASS" : "FAIL"} — ${r.name}${r.error ? `: ${r.error}` : ""}`));
console.log(`\nBackend Validator Tests: ${passed}/${results.length} passed.`);
if (failed > 0) process.exit(1);
