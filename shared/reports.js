(function (global) {
  function safeCsvCell(val) {
    const str = val == null ? "" : String(val);
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return /[",\n\r]/.test(neutralized) ? `"${neutralized.replace(/"/g, '""')}"` : neutralized;
  }
  function triggerDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
  function exportCsv(filename, headers, rows) {
    const csv = [headers, ...rows].map(r => r.map(safeCsvCell).join(",")).join("\r\n");
    triggerDownload(filename, csv, "text/csv;charset=utf-8;");
  }
  function exportFullJson() {
    if (!global.HelpdeskStore) return;
    const snapshot = global.HelpdeskStore.load();
    const dateTag = new Date().toISOString().slice(0, 10);
    triggerDownload(`helpdesk-snapshot-${dateTag}.json`, JSON.stringify(snapshot, null, 2), "application/json");
  }
  function analyzeDataIntegrity(data) {
    const issues = [];
    const warnings = [];
    const users = Array.isArray(data && data.users) ? data.users : [];
    const tickets = Array.isArray(data && data.tickets) ? data.tickets : [];
    const categories = Array.isArray(data && data.categories) ? data.categories : [];
    const policies = (data && data.slaPolicies) || {};
    const userIds = new Set();
    const emails = new Set();
    users.forEach(u => {
      if (userIds.has(u.id)) issues.push(`Duplicate user ID: ${u.id}`);
      userIds.add(u.id);
      const em = String(u.email || "").toLowerCase();
      if (emails.has(em)) issues.push(`Duplicate user email: ${em}`);
      emails.add(em);
    });
    const activeAdmins = users.filter(u => u.role === "System Admin" && u.active).length;
    if (activeAdmins === 0) issues.push("No active System Admin account exists.");
    const ticketIds = new Set();
    const categorySet = new Set(categories);
    tickets.forEach(t => {
      if (ticketIds.has(t.id)) issues.push(`Duplicate ticket ID: ${t.id}`);
      ticketIds.add(t.id);
      if (t.assignedToId && !userIds.has(t.assignedToId)) {
        warnings.push(`Ticket ${t.id} references missing assignee ID ${t.assignedToId}.`);
      }
      if (t.category && !categorySet.has(t.category)) {
        warnings.push(`Ticket ${t.id} uses unlisted category "${t.category}".`);
      }
      if (!Number.isFinite(Date.parse(t.createdAt))) {
        issues.push(`Ticket ${t.id} has an invalid createdAt timestamp.`);
      }
    });
    ["Critical", "High", "Medium", "Low"].forEach(p => {
      const rule = policies[p];
      if (!rule) issues.push(`Missing SLA policy for ${p}.`);
      else if (rule.responseHours > rule.resolutionHours) {
        issues.push(`SLA ${p} responseHours (${rule.responseHours}) exceeds resolutionHours (${rule.resolutionHours}).`);
      }
    });
    return {
      ok: issues.length === 0,
      checkedAt: new Date().toISOString(),
      counts: { users: users.length, tickets: tickets.length, categories: categories.length },
      issues,
      warnings
    };
  }
  function buildSvgBars(entries, width = 520) {
    if (!entries.length) return `<p style="color:#64748b;">No data available.</p>`;
    const maxVal = Math.max(1, ...entries.map(e => e.count));
    const rowH = 28;
    const height = entries.length * rowH + 10;
    const bars = entries.map((e, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(6, Math.round((e.count / maxVal) * (width - 210)));
      return `
        <text x="0" y="${y + 16}" font-size="12" fill="#0f172a" font-family="system-ui, sans-serif">${String(e.label).replace(/[<>&]/g, "")}</text>
        <rect x="160" y="${y + 3}" width="${barW}" height="17" rx="4" fill="#2563eb"></rect>
        <text x="${168 + barW}" y="${y + 16}" font-size="12" font-weight="600" fill="#1e293b" font-family="system-ui, sans-serif">${e.count}</text>
      `;
    }).join("");
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
  }
  function openExecutiveSummary() {
    if (!global.HelpdeskStore) return;
    const data = global.HelpdeskStore.load();
    const tickets = data.tickets || [];
    const policies = data.slaPolicies || {};
    const nowMs = Date.now();
    let breached = 0;
    let resolved = 0;
    let ratingSum = 0;
    let ratedCount = 0;
    const catMap = {};
    const prioMap = {};
    tickets.forEach(t => {
      catMap[t.category] = (catMap[t.category] || 0) + 1;
      prioMap[t.priority] = (prioMap[t.priority] || 0) + 1;
      const rule = policies[t.priority];
      if (rule && t.status !== "Resolved" && t.status !== "Closed") {
        if ((nowMs - Date.parse(t.createdAt)) / 3600000 > rule.resolutionHours) breached += 1;
      }
      if (t.status === "Resolved") resolved += 1;
      if (typeof t.rating === "number") { ratingSum += t.rating; ratedCount += 1; }
    });
    const compliance = tickets.length ? Math.round(((tickets.length - breached) / tickets.length) * 100) : 100;
    const csat = ratedCount ? (ratingSum / ratedCount).toFixed(1) : "N/A";
    const catEntries = Object.entries(catMap).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
    const prioEntries = ["Critical", "High", "Medium", "Low"].map(label => ({ label, count: prioMap[label] || 0 }));
    const win = window.open("", "_blank", "width=900,height=720");
    if (!win) return;
    win.document.write(`
      <!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Executive Summary Report</title>
      <style>
        body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; }
        h1 { margin: 0 0 4px; font-size: 22px; }
        .meta { color: #64748b; font-size: 13px; margin-bottom: 18px; }
        .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 22px; }
        .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
        .box span { display: block; font-size: 12px; color: #64748b; }
        .box strong { font-size: 22px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
        th, td { border: 1px solid #e2e8f0; padding: 7px 10px; text-align: left; }
        th { background: #f8fafc; }
        @media print { button { display: none; } }
      </style></head><body>
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div><h1>IT Helpdesk — Executive Summary Report</h1><div class="meta">Generated ${new Date().toLocaleString()}</div></div>
        <button onclick="window.print()" style="padding:8px 14px;cursor:pointer;">Print / Save PDF</button>
      </div>
      <div class="grid">
        <div class="box"><span>Total Tickets</span><strong>${tickets.length}</strong></div>
        <div class="box"><span>SLA Compliance</span><strong>${compliance}%</strong></div>
        <div class="box"><span>Resolved Tickets</span><strong>${resolved}</strong></div>
        <div class="box"><span>Avg CSAT</span><strong>${csat}</strong></div>
      </div>
      <h3>Tickets by Category</h3>${buildSvgBars(catEntries)}
      <h3>Tickets by Priority</h3>${buildSvgBars(prioEntries)}
      <h3>Ticket Register</h3>
      <table><thead><tr><th>ID</th><th>Title</th><th>Category</th><th>Priority</th><th>Status</th><th>Assignee</th></tr></thead>
      <tbody>${tickets.map(t => `<tr><td>${global.HelpdeskStore.escapeHtml(t.id)}</td><td>${global.HelpdeskStore.escapeHtml(t.title)}</td><td>${global.HelpdeskStore.escapeHtml(t.category)}</td><td>${global.HelpdeskStore.escapeHtml(t.priority)}</td><td>${global.HelpdeskStore.escapeHtml(t.status)}</td><td>${global.HelpdeskStore.escapeHtml(t.assignedToName || "Unassigned")}</td></tr>`).join("")}</tbody></table>
      </body></html>
    `);
    win.document.close();
  }
  function showIntegrityReportModal() {
    if (!global.HelpdeskStore) return;
    const report = analyzeDataIntegrity(global.HelpdeskStore.load());
    const lines = [
      `Status: ${report.ok ? "HEALTHY" : "ISSUES FOUND"}`,
      `Users: ${report.counts.users} | Tickets: ${report.counts.tickets} | Categories: ${report.counts.categories}`,
      report.issues.length ? `\nIssues:\n- ${report.issues.join("\n- ")}` : "\nIssues: None",
      report.warnings.length ? `\nWarnings:\n- ${report.warnings.join("\n- ")}` : "Warnings: None"
    ];
    window.alert(lines.join("\n"));
  }
  global.HelpdeskReports = {
    safeCsvCell,
    exportCsv,
    exportFullJson,
    analyzeDataIntegrity,
    openExecutiveSummary,
    showIntegrityReportModal
  };
})(window);
