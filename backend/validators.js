const PRIORITY_ORDER = ["Critical", "High", "Medium", "Low"];
const VALID_ROLES = ["Employee", "Support Agent", "IT Manager", "System Admin"];
const VALID_STATUSES = ["Open", "In Progress", "Waiting on User", "Resolved", "Closed"];
const VALID_AVAILABILITIES = ["Online", "Busy", "Away"];
const VALID_SLA_MODES = ["business", "24x7", "24/7"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function isValidEmail(email) {
  const normalized = String(email ?? "").trim().toLowerCase();
  return normalized.length <= 120 && EMAIL_REGEX.test(normalized);
}

function escapeRegExp(input) {
  return String(input ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validateSlaPolicies(policies) {
  if (!policies || typeof policies !== "object") {
    return "SLA policies object is required.";
  }
  for (const priority of PRIORITY_ORDER) {
    const rule = policies[priority];
    if (!rule || !Number.isFinite(Number(rule.responseHours)) || !Number.isFinite(Number(rule.resolutionHours))) {
      return `Invalid SLA entry for "${priority}".`;
    }
    const resp = Number(rule.responseHours);
    const res = Number(rule.resolutionHours);
    if (resp < 1 || res < 1) {
      return `${priority} hours must be at least 1.`;
    }
    if (resp > res) {
      return `${priority} First Response (${resp}h) cannot exceed Resolution (${res}h).`;
    }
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

function validateTicketPayload(body) {
  const errors = [];
  const title = sanitizeText(body && body.title, 200);
  const description = sanitizeText(body && body.description, 4000);
  const category = sanitizeText(body && body.category, 60);
  const priority = body && PRIORITY_ORDER.includes(body.priority) ? body.priority : "Medium";
  if (title.length < 3) errors.push("Title must be at least 3 characters.");
  if (description.length < 5) errors.push("Description must be at least 5 characters.");
  if (!category) errors.push("Category is required.");
  if (body && body.priority && !PRIORITY_ORDER.includes(body.priority)) {
    errors.push(`Invalid priority "${body.priority}".`);
  }
  return { valid: errors.length === 0, errors, data: { title, description, category, priority } };
}

function validateUserPayload(body, options = {}) {
  const { requireAll = true } = options;
  const errors = [];
  const out = {};
  if (requireAll || (body && body.name !== undefined)) {
    out.name = sanitizeText(body && body.name, 100);
    if (!out.name) errors.push("Name is required.");
  }
  if (requireAll || (body && body.email !== undefined)) {
    out.email = sanitizeText(body && body.email, 120).toLowerCase();
    if (!isValidEmail(out.email)) errors.push("A valid email address is required.");
  }
  if (requireAll || (body && body.department !== undefined)) {
    out.department = sanitizeText(body && body.department, 80);
    if (!out.department) errors.push("Department is required.");
  }
  if (body && body.role !== undefined) {
    if (!VALID_ROLES.includes(body.role)) errors.push(`Invalid role "${body.role}".`);
    else out.role = body.role;
  } else if (requireAll) {
    out.role = "Employee";
  }
  if (body && body.availability !== undefined) {
    if (!VALID_AVAILABILITIES.includes(body.availability)) {
      errors.push(`Invalid availability "${body.availability}".`);
    } else {
      out.availability = body.availability;
    }
  }
  if (body && body.supportGroup !== undefined) {
    out.supportGroup = body.supportGroup ? sanitizeText(body.supportGroup, 40) : null;
  }
  return { valid: errors.length === 0, errors, data: out };
}

function sanitizeAttachment(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = sanitizeText(raw.name, 200);
  const size = Number(raw.size);
  const type = sanitizeText(raw.type, 100);
  if (!name || !Number.isFinite(size) || size < 0 || size > 1024 * 1024) return null;
  const dataUrl = typeof raw.dataUrl === "string" && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(raw.dataUrl.trim())
    ? raw.dataUrl.trim()
    : "";
  const textPreview = typeof raw.textPreview === "string" ? raw.textPreview.slice(0, 8000) : "";
  return { name, size, type, dataUrl, textPreview };
}

function computeSlaMetrics(tickets, policies, nowMs = Date.now()) {
  const list = Array.isArray(tickets) ? tickets : [];
  let breached = 0;
  let atRisk = 0;
  let resolvedCount = 0;
  let resolutionSumHrs = 0;
  let ratedCount = 0;
  let ratingSum = 0;
  let frtCount = 0;
  let frtSumHrs = 0;
  const byStatus = {};
  const byPriority = {};
  list.forEach(ticket => {
    byStatus[ticket.status] = (byStatus[ticket.status] || 0) + 1;
    byPriority[ticket.priority] = (byPriority[ticket.priority] || 0) + 1;
    const rule = policies && policies[ticket.priority];
    if (rule && ticket.status !== "Resolved" && ticket.status !== "Closed") {
      const ageHrs = (nowMs - Date.parse(ticket.createdAt)) / 3600000;
      const remainingHrs = rule.resolutionHours - ageHrs;
      if (remainingHrs < 0) breached += 1;
      else if (remainingHrs <= 2) atRisk += 1;
    }
    if (ticket.resolvedAt) {
      resolvedCount += 1;
      resolutionSumHrs += Math.max(0, (Date.parse(ticket.resolvedAt) - Date.parse(ticket.createdAt)) / 3600000);
    }
    if (typeof ticket.rating === "number") {
      ratedCount += 1;
      ratingSum += ticket.rating;
    }
    const firstPublic = (ticket.comments || []).find(c => !c.internal && c.role !== "Employee");
    if (firstPublic) {
      frtCount += 1;
      frtSumHrs += Math.max(0, (Date.parse(firstPublic.createdAt) - Date.parse(ticket.createdAt)) / 3600000);
    }
  });
  const total = list.length;
  return {
    totalTickets: total,
    slaBreached: breached,
    slaAtRisk: atRisk,
    slaCompliancePct: total ? Math.round(((total - breached) / total) * 100) : 100,
    avgResolutionHours: resolvedCount ? Number((resolutionSumHrs / resolvedCount).toFixed(1)) : 0,
    avgFrtHours: frtCount ? Number((frtSumHrs / frtCount).toFixed(1)) : null,
    avgCsat: ratedCount ? Number((ratingSum / ratedCount).toFixed(1)) : null,
    ratedCount,
    resolvedCount,
    byStatus,
    byPriority
  };
}

module.exports = {
  PRIORITY_ORDER,
  VALID_ROLES,
  VALID_STATUSES,
  VALID_AVAILABILITIES,
  VALID_SLA_MODES,
  sanitizeText,
  sanitizeUrl,
  isValidEmail,
  escapeRegExp,
  validateSlaPolicies,
  validateTicketPayload,
  validateUserPayload,
  sanitizeAttachment,
  computeSlaMetrics
};
