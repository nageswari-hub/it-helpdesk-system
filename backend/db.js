const mongoose = require("mongoose");

let isConnected = false;

async function connectDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn("[db] MONGODB_URI is not set. Static dashboards will run, and /api/* routes will return 503 until configured.");
    return false;
  }
  if (isConnected) return true;

  try {
    await mongoose.connect(uri, {
      dbName: process.env.DB_NAME || "it_helpdesk",
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000
    });
    isConnected = true;
    console.log(`[db] Connected to MongoDB Atlas (database: ${mongoose.connection.name})`);
    return true;
  } catch (err) {
    isConnected = false;
    console.error("[db] Failed to connect to MongoDB Atlas:", err.message);
    return false;
  }
}

function getDbStatus() {
  return {
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    database: mongoose.connection.name || process.env.DB_NAME || "it_helpdesk",
    configured: Boolean(process.env.MONGODB_URI)
  };
}

async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}

module.exports = {
  connectDatabase,
  disconnectDatabase,
  getDbStatus
};
