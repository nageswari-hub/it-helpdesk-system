require("dotenv").config();
const { connectDatabase, disconnectDatabase } = require("./db");
const { createDefaultData } = require("./defaultData");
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

async function seedDatabase(options = {}) {
  const { reset = false } = options;
  const seed = createDefaultData();

  if (reset) {
    await Promise.all([
      User.deleteMany({}),
      Category.deleteMany({}),
      SlaPolicy.deleteMany({}),
      KbArticle.deleteMany({}),
      CannedResponse.deleteMany({}),
      RoutingRule.deleteMany({}),
      Settings.deleteMany({}),
      Ticket.deleteMany({}),
      AuditLog.deleteMany({})
    ]);
  }

  const existingUsers = await User.countDocuments();
  if (existingUsers > 0 && !reset) {
    return { seeded: false, message: "Database already has data. Pass --reset to wipe and reseed." };
  }

  await User.insertMany(seed.users);
  await Category.insertMany(seed.categories.map(name => ({ name })));
  await SlaPolicy.insertMany(
    Object.entries(seed.slaPolicies).map(([priority, rule]) => ({
      priority,
      responseHours: rule.responseHours,
      resolutionHours: rule.resolutionHours
    }))
  );
  await KbArticle.insertMany(seed.kbArticles);
  await CannedResponse.insertMany(seed.cannedResponses.map((text, order) => ({ order, text })));
  const routingEntries = Object.entries(seed.routingRules || {}).map(([category, agentId]) => ({ category, agentId }));
  if (routingEntries.length) await RoutingRule.insertMany(routingEntries);
  await Settings.findOneAndUpdate(
    { key: "global" },
    { $set: { key: "global", ...seed.settings } },
    { upsert: true, new: true }
  );
  await Ticket.insertMany(seed.tickets);
  await AuditLog.insertMany(seed.auditLogs);

  return { seeded: true, message: "Seeded IT Helpdesk MongoDB Atlas database successfully." };
}

if (require.main === module) {
  const reset = process.argv.includes("--reset");
  connectDatabase()
    .then(ok => {
      if (!ok) process.exit(1);
      return seedDatabase({ reset });
    })
    .then(result => {
      console.log(`[seed] ${result.message}`);
      return disconnectDatabase();
    })
    .then(() => process.exit(0))
    .catch(err => {
      console.error("[seed] Error:", err);
      disconnectDatabase().finally(() => process.exit(1));
    });
}

module.exports = { seedDatabase };
