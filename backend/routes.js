const express = require("express");
const { getDbStatus } = require("./db");
const { seedDatabase } = require("./seed");
const {
  User,
  Category,
  SlaPolicy,
  KbArticle,
  CannedResponse,
  RoutingRule,
  Settings,
  Ticket,
  AuditLog
} = require("./models");

const router = express.Router();

const PRIORITY_ORDER = ["Critical", "High", "Medium", "Low"];
const VALID_ROLES = ["Employee", "Support Agent", "IT Manager", "System Admin"];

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

function validateSlaPolicies(policies) {
  for (const p of PRIORITY_ORDER) {
    const r = policies && policies[p];
    if (!r || !Number.isFinite(Number(r.responseHours)) || !Number.isFinite(Number(r.resolutionHours))) {
      return `Invalid SLA entry for "${p}".`;
    }
    const resp = Number(r.responseHours);
    const res = Number(r.resolutionHours);
    if (resp < 1 || res < 1) return `${p} hours must be at least 1.`;
    if (resp > res) return `${p} First Response (${resp}h) cannot exceed Resolution (${res}h).`;
  }
  for (let i = 0; i < PRIORITY_ORDER.length - 1; i += 1) {
    const hi = PRIORITY_ORDER[i];
    const lo = PRIORITY_ORDER[i + 1];
    if (Number(policies[hi].responseHours) > Number(policies[lo].responseHours)) {
      return `${hi} First Response must be <= ${lo}.`;
    }
    if (Number(policies[hi].resolutionHours) > Number(policies[lo].resolutionHours)) {
      return `${hi} Resolution must be <= ${lo}.`;
    }
  }
  return null;
}

async function getGlobalSettings() {
  let doc = await Settings.findOne({ key: "global" }).lean();
  if (!doc) {
    doc = await Settings.create({ key: "global" });
    doc = doc.toObject();
  }
  delete doc._id;
  delete doc.key;
  delete doc.createdAt;
  delete doc.updatedAt;
  return doc;
}

async function logAudit(actor, action) {
  const entry = await AuditLog.create({
    id: `a${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    actor: sanitizeText(actor || "System", 80),
    action: sanitizeText(action, 500),
    timestamp: new Date().toISOString()
  });
  const settings = await getGlobalSettings();
  const limit = Number(settings.auditRetention) || 50;
  const total = await AuditLog.countDocuments();
  if (total > limit) {
    const toKeep = await AuditLog.find({}, { _id: 1 }).sort({ timestamp: -1 }).limit(limit).lean();
    await AuditLog.deleteMany({ _id: { $nin: toKeep.map(x => x._id) } });
  }
  return entry;
}

async function buildFullState() {
  const [users, categories, slaDocs, kbArticles, cannedDocs, routingDocs, settings, tickets, auditLogs] =
    await Promise.all([
      User.find({}, { _id: 0, createdAt: 0, updatedAt: 0 }).sort({ id: 1 }).lean(),
      Category.find({}, { _id: 0 }).sort({ name: 1 }).lean(),
      SlaPolicy.find({}, { _id: 0 }).lean(),
      KbArticle.find({}, { _id: 0, createdAt: 0, updatedAt: 0 }).lean(),
      CannedResponse.find({}, { _id: 0 }).sort({ order: 1 }).lean(),
      RoutingRule.find({}, { _id: 0 }).lean(),
      getGlobalSettings(),
      Ticket.find({}, { _id: 0 }).sort({ createdAt: -1 }).lean(),
      AuditLog.find({}, { _id: 0 }).sort({ timestamp: -1 }).lean()
    ]);

  const slaPolicies = {};
  slaDocs.forEach(s => {
    slaPolicies[s.priority] = {
      responseHours: s.responseHours,
      resolutionHours: s.resolutionHours
    };
  });

  const routingRules = {};
  routingDocs.forEach(r => {
    routingRules[r.category] = r.agentId;
  });

  return {
    users,
    categories: categories.map(c => c.name),
    slaPolicies,
    kbArticles,
    cannedResponses: cannedDocs.map(c => c.text),
    routingRules,
    settings,
    tickets,
    auditLogs
  };
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

// Health check does NOT require DB connection
router.get("/health", asyncHandler(async (req, res) => {
  const db = getDbStatus();
  let counts = null;
  if (db.connected) {
    const [users, tickets, categories, kbArticles, auditLogs] = await Promise.all([
      User.countDocuments(),
      Ticket.countDocuments(),
      Category.countDocuments(),
      KbArticle.countDocuments(),
      AuditLog.countDocuments()
    ]);
    counts = { users, tickets, categories, kbArticles, auditLogs };
  }
  res.json({
    ok: true,
    db,
    counts,
    timestamp: new Date().toISOString()
  });
}));

// Require active MongoDB Atlas connection for all data endpoints
router.use((req, res, next) => {
  if (!getDbStatus().connected) {
    return res.status(503).json({
      error: "MongoDB Atlas is not connected. Set MONGODB_URI in .env and restart the server."
    });
  }
  next();
});

// --- Full State Snapshot & Backup/Restore ---
router.get("/state", asyncHandler(async (req, res) => {
  res.json(await buildFullState());
}));

router.put("/state", asyncHandler(async (req, res) => {
  const obj = req.body;
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.users) || !Array.isArray(obj.categories) || !Array.isArray(obj.tickets)) {
    return res.status(400).json({ error: "Invalid snapshot payload." });
  }
  const slaErr = validateSlaPolicies(obj.slaPolicies);
  if (slaErr) return res.status(400).json({ error: slaErr });

  await Promise.all([
    User.deleteMany({}),
    Category.deleteMany({}),
    SlaPolicy.deleteMany({}),
    KbArticle.deleteMany({}),
    CannedResponse.deleteMany({}),
    RoutingRule.deleteMany({}),
    Ticket.deleteMany({}),
    AuditLog.deleteMany({})
  ]);

  if (obj.users.length) await User.insertMany(obj.users);
  if (obj.categories.length) await Category.insertMany([...new Set(obj.categories)].map(name => ({ name })));
  await SlaPolicy.insertMany(
    PRIORITY_ORDER.map(priority => ({
      priority,
      responseHours: Number(obj.slaPolicies[priority].responseHours),
      resolutionHours: Number(obj.slaPolicies[priority].resolutionHours)
    }))
  );
  if (Array.isArray(obj.kbArticles) && obj.kbArticles.length) await KbArticle.insertMany(obj.kbArticles);
  if (Array.isArray(obj.cannedResponses) && obj.cannedResponses.length) {
    await CannedResponse.insertMany(obj.cannedResponses.map((text, order) => ({ order, text })));
  }
  const rrEntries = Object.entries(obj.routingRules || {}).map(([category, agentId]) => ({ category, agentId }));
  if (rrEntries.length) await RoutingRule.insertMany(rrEntries);
  if (obj.settings && typeof obj.settings === "object") {
    await Settings.findOneAndUpdate({ key: "global" }, { $set: { key: "global", ...obj.settings } }, { upsert: true });
  }
  if (obj.tickets.length) await Ticket.insertMany(obj.tickets);
  if (Array.isArray(obj.auditLogs) && obj.auditLogs.length) await AuditLog.insertMany(obj.auditLogs);

  await logAudit(req.body.actor || "System Admin", "Restored full system snapshot via API");
  res.json(await buildFullState());
}));

router.post("/reset", asyncHandler(async (req, res) => {
  await seedDatabase({ reset: true });
  await logAudit("System Admin", "Reset and reseeded database to defaults");
  res.json(await buildFullState());
}));

// --- Users ---
router.get("/users", asyncHandler(async (req, res) => {
  const { search = "", role = "ALL", status = "ALL" } = req.query;
  const filter = {};
  if (role && role !== "ALL") filter.role = role;
  if (status === "ACTIVE") filter.active = true;
  if (status === "DISABLED") filter.active = false;
  if (search) {
    const rx = new RegExp(sanitizeText(search, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: rx }, { email: rx }, { department: rx }, { supportGroup: rx }];
  }
  const users = await User.find(filter, { _id: 0, createdAt: 0, updatedAt: 0 }).sort({ id: 1 }).lean();
  res.json(users);
}));

router.post("/users", asyncHandler(async (req, res) => {
  const name = sanitizeText(req.body.name, 100);
  const email = sanitizeText(req.body.email, 120).toLowerCase();
  const role = VALID_ROLES.includes(req.body.role) ? req.body.role : "Employee";
  const department = sanitizeText(req.body.department, 80);
  const supportGroup = req.body.supportGroup ? sanitizeText(req.body.supportGroup, 40) : null;

  if (!name || !email || !department) return res.status(400).json({ error: "Name, email, and department are required." });
  const existing = await User.findOne({ email }).lean();
  if (existing) return res.status(409).json({ error: `Email "${email}" is already registered.` });

  const user = await User.create({
    id: `u${Date.now()}`,
    name,
    email,
    role,
    department,
    supportGroup,
    active: true
  });
  await logAudit(req.body.actor || "System Admin", `Created ${role} account for ${name}`);
  res.status(201).json(user);
}));

router.post("/users/bulk", asyncHandler(async (req, res) => {
  const rows = Array.isArray(req.body.users) ? req.body.users : [];
  if (!rows.length) return res.status(400).json({ error: "No users provided." });

  const existingEmails = new Set((await User.find({}, { email: 1, _id: 0 }).lean()).map(u => u.email.toLowerCase()));
  const toInsert = [];
  const skipped = [];

  rows.forEach((r, idx) => {
    const name = sanitizeText(r.name, 100);
    const email = sanitizeText(r.email, 120).toLowerCase();
    const role = sanitizeText(r.role, 40);
    const department = sanitizeText(r.department, 80);
    if (!name || !email || !department || !VALID_ROLES.includes(role) || existingEmails.has(email)) {
      skipped.push({ row: idx + 1, email, reason: "Invalid or duplicate" });
      return;
    }
    existingEmails.add(email);
    toInsert.push({ id: `u${Date.now()}_${idx}`, name, email, role, department, supportGroup: null, active: true });
  });

  if (toInsert.length) {
    await User.insertMany(toInsert);
    await logAudit(req.body.actor || "System Admin", `Bulk imported ${toInsert.length} user(s) via API`);
  }
  res.status(201).json({ createdCount: toInsert.length, skipped, users: toInsert });
}));

router.patch("/users/:id", asyncHandler(async (req, res) => {
  const user = await User.findOne({ id: req.params.id });
  if (!user) return res.status(404).json({ error: "User not found." });

  if (req.body.email !== undefined) {
    const nextEmail = sanitizeText(req.body.email, 120).toLowerCase();
    const dup = await User.findOne({ id: { $ne: user.id }, email: nextEmail }).lean();
    if (dup) return res.status(409).json({ error: `Another user already uses "${nextEmail}".` });
    user.email = nextEmail;
  }

  // Last active System Admin guard
  const nextRole = req.body.role !== undefined ? req.body.role : user.role;
  const nextActive = req.body.active !== undefined ? Boolean(req.body.active) : user.active;
  if (user.role === "System Admin" && user.active && (nextRole !== "System Admin" || !nextActive)) {
    const activeAdminCount = await User.countDocuments({ role: "System Admin", active: true });
    if (activeAdminCount <= 1) {
      return res.status(400).json({ error: "Cannot disable or downgrade the last active System Admin." });
    }
  }

  if (req.body.name !== undefined) user.name = sanitizeText(req.body.name, 100);
  if (req.body.department !== undefined) user.department = sanitizeText(req.body.department, 80);
  if (req.body.role !== undefined && VALID_ROLES.includes(req.body.role)) user.role = req.body.role;
  if (req.body.supportGroup !== undefined) user.supportGroup = req.body.supportGroup || null;
  if (req.body.active !== undefined) user.active = nextActive;

  await user.save();
  await logAudit(req.body.actor || "System Admin", `Updated user ${user.name} (${user.email})`);
  res.json(user);
}));

// --- Categories (with cascade rename) ---
router.get("/categories", asyncHandler(async (req, res) => {
  const cats = await Category.find({}, { _id: 0 }).sort({ name: 1 }).lean();
  res.json(cats.map(c => c.name));
}));

router.post("/categories", asyncHandler(async (req, res) => {
  const name = sanitizeText(req.body.name, 60);
  if (!name) return res.status(400).json({ error: "Category name is required." });
  const existing = await Category.findOne({ name }).lean();
  if (existing) return res.status(409).json({ error: `Category "${name}" already exists.` });
  await Category.create({ name });
  await logAudit(req.body.actor || "System Admin", `Added ticket category "${name}"`);
  res.status(201).json({ name });
}));

router.patch("/categories/:name", asyncHandler(async (req, res) => {
  const oldName = decodeURIComponent(req.params.name);
  const nextName = sanitizeText(req.body.name, 60);
  if (!nextName) return res.status(400).json({ error: "New category name is required." });
  const cat = await Category.findOne({ name: oldName });
  if (!cat) return res.status(404).json({ error: "Category not found." });
  const dup = await Category.findOne({ name: nextName }).lean();
  if (dup && nextName !== oldName) return res.status(409).json({ error: `Category "${nextName}" already exists.` });

  cat.name = nextName;
  await cat.save();
  const [ticketRes, kbRes] = await Promise.all([
    Ticket.updateMany({ category: oldName }, { $set: { category: nextName } }),
    KbArticle.updateMany({ category: oldName }, { $set: { category: nextName } }),
    RoutingRule.updateMany({ category: oldName }, { $set: { category: nextName } })
  ]);
  await logAudit(
    req.body.actor || "System Admin",
    `Renamed category "${oldName}" to "${nextName}" (updated ${ticketRes.modifiedCount} tickets, ${kbRes.modifiedCount} KB articles)`
  );
  res.json({ oldName, name: nextName, updatedTickets: ticketRes.modifiedCount, updatedKb: kbRes.modifiedCount });
}));

router.delete("/categories/:name", asyncHandler(async (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const count = await Category.countDocuments();
  if (count <= 1) return res.status(400).json({ error: "At least one category must remain." });
  const deleted = await Category.findOneAndDelete({ name });
  if (!deleted) return res.status(404).json({ error: "Category not found." });
  await RoutingRule.deleteOne({ category: name });
  await logAudit(req.body.actor || "System Admin", `Removed ticket category "${name}"`);
  res.json({ deleted: name });
}));

// --- SLA Policies ---
router.get("/sla-policies", asyncHandler(async (req, res) => {
  const docs = await SlaPolicy.find({}, { _id: 0 }).lean();
  const policies = {};
  docs.forEach(d => { policies[d.priority] = { responseHours: d.responseHours, resolutionHours: d.resolutionHours }; });
  res.json(policies);
}));

router.put("/sla-policies", asyncHandler(async (req, res) => {
  const err = validateSlaPolicies(req.body);
  if (err) return res.status(400).json({ error: err });
  await Promise.all(
    PRIORITY_ORDER.map(priority =>
      SlaPolicy.findOneAndUpdate(
        { priority },
        {
          $set: {
            priority,
            responseHours: Number(req.body[priority].responseHours),
            resolutionHours: Number(req.body[priority].resolutionHours)
          }
        },
        { upsert: true }
      )
    )
  );
  await logAudit(req.body.actor || "System Admin", "Updated SLA target response and resolution hours");
  res.json(req.body);
}));

// --- Knowledge Base ---
router.get("/kb", asyncHandler(async (req, res) => {
  const filter = req.query.category ? { category: req.query.category } : {};
  const articles = await KbArticle.find(filter, { _id: 0, createdAt: 0, updatedAt: 0 }).lean();
  res.json(articles);
}));

router.post("/kb", asyncHandler(async (req, res) => {
  const title = sanitizeText(req.body.title, 140);
  const category = sanitizeText(req.body.category, 60);
  const solution = sanitizeText(req.body.solution, 2000);
  if (!title || !category || !solution) return res.status(400).json({ error: "Title, category, and solution are required." });
  const article = await KbArticle.create({ id: `kb${Date.now()}`, title, category, solution, helpfulCount: 0 });
  await logAudit(req.body.actor || "System Admin", `Added KB article "${title}"`);
  res.status(201).json(article);
}));

router.patch("/kb/:id", asyncHandler(async (req, res) => {
  const article = await KbArticle.findOne({ id: req.params.id });
  if (!article) return res.status(404).json({ error: "KB article not found." });
  if (req.body.title !== undefined) article.title = sanitizeText(req.body.title, 140);
  if (req.body.category !== undefined) article.category = sanitizeText(req.body.category, 60);
  if (req.body.solution !== undefined) article.solution = sanitizeText(req.body.solution, 2000);
  if (req.body.incrementHelpful) article.helpfulCount += 1;
  await article.save();
  await logAudit(req.body.actor || "System Admin", `Updated KB article "${article.title}"`);
  res.json(article);
}));

router.delete("/kb/:id", asyncHandler(async (req, res) => {
  const deleted = await KbArticle.findOneAndDelete({ id: req.params.id });
  if (!deleted) return res.status(404).json({ error: "KB article not found." });
  await logAudit(req.body.actor || "System Admin", `Deleted KB article "${deleted.title}"`);
  res.json({ deleted: deleted.id });
}));

// --- Canned Responses ---
router.get("/canned-responses", asyncHandler(async (req, res) => {
  const docs = await CannedResponse.find({}, { _id: 0 }).sort({ order: 1 }).lean();
  res.json(docs.map(d => d.text));
}));

router.put("/canned-responses", asyncHandler(async (req, res) => {
  const list = Array.isArray(req.body.cannedResponses) ? req.body.cannedResponses : [];
  const cleaned = list.map(t => sanitizeText(t, 600)).filter(Boolean);
  await CannedResponse.deleteMany({});
  if (cleaned.length) await CannedResponse.insertMany(cleaned.map((text, order) => ({ order, text })));
  await logAudit(req.body.actor || "System Admin", "Updated global canned response templates");
  res.json(cleaned);
}));

// --- Routing Rules ---
router.get("/routing-rules", asyncHandler(async (req, res) => {
  const docs = await RoutingRule.find({}, { _id: 0 }).lean();
  const rules = {};
  docs.forEach(d => { rules[d.category] = d.agentId; });
  res.json(rules);
}));

router.put("/routing-rules", asyncHandler(async (req, res) => {
  const rules = req.body.routingRules || req.body || {};
  await RoutingRule.deleteMany({});
  const entries = Object.entries(rules)
    .filter(([, agentId]) => Boolean(agentId))
    .map(([category, agentId]) => ({ category, agentId }));
  if (entries.length) await RoutingRule.insertMany(entries);
  await logAudit(req.body.actor || "System Admin", "Updated category-to-agent auto-routing rules");
  res.json(rules);
}));

// --- Settings ---
router.get("/settings", asyncHandler(async (req, res) => {
  res.json(await getGlobalSettings());
}));

router.patch("/settings", asyncHandler(async (req, res) => {
  const updates = { ...req.body };
  delete updates.actor;
  if (updates.notifications) {
    updates.notifications = {
      ...updates.notifications,
      slackWebhookUrl: sanitizeUrl(updates.notifications.slackWebhookUrl),
      teamsWebhookUrl: sanitizeUrl(updates.notifications.teamsWebhookUrl),
      alertEmail: sanitizeText(updates.notifications.alertEmail, 120)
    };
  }
  const current = await getGlobalSettings();
  const merged = { ...current, ...updates };
  await Settings.findOneAndUpdate(
    { key: "global" },
    { $set: { key: "global", ...merged } },
    { upsert: true, new: true }
  );
  await logAudit(req.body.actor || "System Admin", "Updated system configuration settings");
  res.json(await getGlobalSettings());
}));

// --- Tickets ---
router.get("/tickets", asyncHandler(async (req, res) => {
  const { status, priority, category, assignedToId, createdById, search } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (category) filter.category = category;
  if (assignedToId) filter.assignedToId = assignedToId;
  if (createdById) filter.createdById = createdById;
  if (search) {
    const rx = new RegExp(sanitizeText(search, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ id: rx }, { title: rx }, { description: rx }];
  }
  const tickets = await Ticket.find(filter, { _id: 0 }).sort({ createdAt: -1 }).lean();
  res.json(tickets);
}));

router.post("/tickets", asyncHandler(async (req, res) => {
  const title = sanitizeText(req.body.title, 200);
  const description = sanitizeText(req.body.description, 4000);
  const category = sanitizeText(req.body.category, 60);
  const priority = PRIORITY_ORDER.includes(req.body.priority) ? req.body.priority : "Medium";
  if (!title || !description || !category) {
    return res.status(400).json({ error: "Title, description, and category are required." });
  }

  const creator = (await User.findOne({ id: req.body.createdById }).lean()) || (await User.findOne({}).lean());
  const settings = await getGlobalSettings();
  const prefix = settings.ticketPrefix || "TKT-";
  const seqStart = Number(settings.ticketSequenceStart) || 1001;
  const count = await Ticket.countDocuments();
  const id = `${prefix}${seqStart + count}`;

  // Apply category auto-routing rule if configured
  const rule = await RoutingRule.findOne({ category }).lean();
  let assignedToId = null;
  let assignedToName = "Unassigned";
  if (rule) {
    const agent = await User.findOne({ id: rule.agentId, active: true }).lean();
    if (agent) {
      assignedToId = agent.id;
      assignedToName = agent.name;
    }
  }

  const now = new Date().toISOString();
  const ticket = await Ticket.create({
    id,
    title,
    description,
    category,
    priority,
    status: "Open",
    createdById: creator ? creator.id : "u1",
    createdByName: creator ? creator.name : "Employee",
    assignedToId,
    assignedToName,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    rating: null,
    escalationReason: null,
    comments: []
  });
  await logAudit(creator ? creator.name : "Employee", `Created ${priority} ticket ${id}`);
  res.status(201).json(ticket);
}));

router.post("/tickets/auto-balance", asyncHandler(async (req, res) => {
  const [agents, tickets] = await Promise.all([
    User.find({ role: "Support Agent", active: true }).lean(),
    Ticket.find({}).lean()
  ]);
  if (!agents.length) return res.status(400).json({ error: "No active support agents available." });

  const loads = new Map(agents.map(a => [a.id, 0]));
  tickets.forEach(t => {
    if (t.assignedToId && loads.has(t.assignedToId) && t.status !== "Resolved" && t.status !== "Closed") {
      loads.set(t.assignedToId, loads.get(t.assignedToId) + 1);
    }
  });

  const unassigned = tickets.filter(t => !t.assignedToId && t.status !== "Resolved" && t.status !== "Closed");
  const updates = [];
  for (const t of unassigned) {
    const leastAgent = agents.reduce((best, curr) =>
      loads.get(curr.id) < loads.get(best.id) ? curr : best
    );
    t.assignedToId = leastAgent.id;
    t.assignedToName = leastAgent.name;
    t.updatedAt = new Date().toISOString();
    loads.set(leastAgent.id, loads.get(leastAgent.id) + 1);
    updates.push(t.save());
  }
  await Promise.all(updates);
  await logAudit(req.body.actor || "IT Manager", `Auto-balanced ${unassigned.length} unassigned ticket(s) across ${agents.length} agents`);
  res.json({ balancedCount: unassigned.length });
}));

router.patch("/tickets/:id", asyncHandler(async (req, res) => {
  const ticket = await Ticket.findOne({ id: req.params.id });
  if (!ticket) return res.status(404).json({ error: "Ticket not found." });

  const changed = [];
  if (req.body.assignedToId !== undefined) {
    if (!req.body.assignedToId) {
      ticket.assignedToId = null;
      ticket.assignedToName = "Unassigned";
    } else {
      const agent = await User.findOne({ id: req.body.assignedToId }).lean();
      if (!agent) return res.status(400).json({ error: "Assigned agent not found." });
      ticket.assignedToId = agent.id;
      ticket.assignedToName = agent.name;
    }
    changed.push("assignee");
  }
  if (req.body.status !== undefined) {
    ticket.status = req.body.status;
    if (req.body.status === "Resolved" && !ticket.resolvedAt) ticket.resolvedAt = new Date().toISOString();
    else if (req.body.status !== "Resolved" && req.body.status !== "Closed") ticket.resolvedAt = null;
    changed.push("status");
  }
  if (req.body.priority !== undefined && PRIORITY_ORDER.includes(req.body.priority)) {
    ticket.priority = req.body.priority;
    changed.push("priority");
  }
  if (req.body.rating !== undefined) {
    ticket.rating = req.body.rating;
    changed.push("rating");
  }
  if (req.body.escalationReason !== undefined) {
    ticket.escalationReason = sanitizeText(req.body.escalationReason, 300);
    changed.push("escalationReason");
  }
  ticket.updatedAt = new Date().toISOString();
  await ticket.save();

  const reasonSuffix = req.body.escalationReason ? ` — reason: ${sanitizeText(req.body.escalationReason, 160)}` : "";
  await logAudit(req.body.actor || "IT Manager", `Updated ${ticket.id} (${changed.join(", ")})${reasonSuffix}`);
  res.json(ticket);
}));

router.post("/tickets/:id/comments", asyncHandler(async (req, res) => {
  const ticket = await Ticket.findOne({ id: req.params.id });
  if (!ticket) return res.status(404).json({ error: "Ticket not found." });
  const text = sanitizeText(req.body.text, 2000);
  if (!text) return res.status(400).json({ error: "Comment text is required." });

  ticket.comments.push({
    id: `c${Date.now()}`,
    author: sanitizeText(req.body.author || "Staff", 80),
    role: sanitizeText(req.body.role || "Support Agent", 40),
    text,
    internal: Boolean(req.body.internal),
    createdAt: new Date().toISOString()
  });
  ticket.updatedAt = new Date().toISOString();
  await ticket.save();
  await logAudit(req.body.author || "Staff", `Added ${req.body.internal ? "internal note" : "reply"} on ${ticket.id}`);
  res.status(201).json(ticket);
}));

// --- Audit Logs ---
router.get("/audit-logs", asyncHandler(async (req, res) => {
  const { actor, keyword, limit = 200 } = req.query;
  const filter = {};
  if (actor && actor !== "ALL") filter.actor = actor;
  if (keyword) {
    const rx = new RegExp(sanitizeText(keyword, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ action: rx }, { actor: rx }];
  }
  const logs = await AuditLog.find(filter, { _id: 0 })
    .sort({ timestamp: -1 })
    .limit(Math.min(500, Math.max(1, Number(limit) || 200)))
    .lean();
  res.json(logs);
}));

router.post("/audit-logs/prune", asyncHandler(async (req, res) => {
  const settings = await getGlobalSettings();
  const limit = Number(req.body.limit || settings.auditRetention) || 50;
  const before = await AuditLog.countDocuments();
  if (before > limit) {
    const toKeep = await AuditLog.find({}, { _id: 1 }).sort({ timestamp: -1 }).limit(limit).lean();
    await AuditLog.deleteMany({ _id: { $nin: toKeep.map(x => x._id) } });
    await logAudit(req.body.actor || "System Admin", `Pruned audit logs from ${before} down to ${limit} records`);
  }
  const after = await AuditLog.countDocuments();
  res.json({ before, after, pruned: Math.max(0, before - after), limit });
}));

// --- Manager Analytics Summary ---
router.get("/analytics/summary", asyncHandler(async (req, res) => {
  const state = await buildFullState();
  const tickets = state.tickets;
  const policies = state.slaPolicies;
  const nowMs = Date.now();

  let breached = 0;
  let resolvedCount = 0;
  let resolutionSumHrs = 0;
  let ratedCount = 0;
  let ratingSum = 0;
  let frtCount = 0;
  let frtSumHrs = 0;

  tickets.forEach(t => {
    const rule = policies[t.priority];
    if (rule && t.status !== "Resolved" && t.status !== "Closed") {
      if ((nowMs - Date.parse(t.createdAt)) / 3600000 > rule.resolutionHours) breached += 1;
    }
    if (t.resolvedAt) {
      resolvedCount += 1;
      resolutionSumHrs += (Date.parse(t.resolvedAt) - Date.parse(t.createdAt)) / 3600000;
    }
    if (typeof t.rating === "number") {
      ratedCount += 1;
      ratingSum += t.rating;
    }
    const firstPublicReply = (t.comments || []).find(c => !c.internal && c.role !== "Employee");
    if (firstPublicReply) {
      frtCount += 1;
      frtSumHrs += Math.max(0, (Date.parse(firstPublicReply.createdAt) - Date.parse(t.createdAt)) / 3600000);
    }
  });

  const total = tickets.length;
  res.json({
    totalTickets: total,
    slaBreached: breached,
    slaCompliancePct: total ? Math.round(((total - breached) / total) * 100) : 100,
    avgResolutionHours: resolvedCount ? Number((resolutionSumHrs / resolvedCount).toFixed(1)) : 0,
    avgFrtHours: frtCount ? Number((frtSumHrs / frtCount).toFixed(1)) : null,
    avgCsat: ratedCount ? Number((ratingSum / ratedCount).toFixed(1)) : null,
    ratedCount,
    resolvedCount
  });
}));

// Error handler
router.use((err, req, res, _next) => {
  console.error("[api] Error:", err);
  res.status(500).json({ error: err.message || "Internal server error." });
});

module.exports = router;
