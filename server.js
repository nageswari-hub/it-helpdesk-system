require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");
const { connectDatabase } = require("./backend/db");
const apiRoutes = require("./backend/routes");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Mount MongoDB Atlas REST API
app.use("/api", apiRoutes);

// Serve static frontend files (all 4 role-based dashboards)
app.use(express.static(ROOT));

app.get("/", (req, res) => {
  res.sendFile(path.join(ROOT, "index.html"));
});

async function startServer() {
  await connectDatabase();
  app.listen(PORT, () => {
    console.log(`IT Helpdesk running at http://localhost:${PORT}`);
    console.log(`API health endpoint:  http://localhost:${PORT}/api/health`);
  });
}

startServer();
