/**
 * PR #17: Async analytics service wrapper for REST endpoints.
 * Falls back cleanly to HelpdeskStore when backend API is unavailable.
 */
(function (global) {
  function getStore() {
    if (!global.HelpdeskStore) throw new Error("HelpdeskStore is not loaded.");
    return global.HelpdeskStore;
  }

  async function tryFetchJson(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  const ManagerService = {
    async loadSnapshot() {
      try {
        const remote = await tryFetchJson("/api/state");
        if (remote && Array.isArray(remote.tickets)) {
          getStore().save(remote);
          return remote;
        }
      } catch {
        // Fallback to local HelpdeskStore
      }
      return getStore().load();
    },

    async reassignTicket(ticketId, agentId, actor = "IT Manager") {
      try {
        await tryFetchJson(`/api/tickets/${encodeURIComponent(ticketId)}`, {
          method: "PATCH",
          body: JSON.stringify({ assignedToId: agentId || null, actor })
        });
      } catch {
        // Local fallback handled below
      }
      return getStore().updateTicket(ticketId, { assignedToId: agentId || null }, actor);
    },

    async escalateTicket(ticketId, reason, actor = "IT Manager") {
      const cleanReason = String(reason || "").trim();
      try {
        await tryFetchJson(`/api/tickets/${encodeURIComponent(ticketId)}`, {
          method: "PATCH",
          body: JSON.stringify({ priority: "Critical", escalationReason: cleanReason, actor })
        });
      } catch {
        // Local fallback handled below
      }
      return getStore().patch(d => {
        const t = d.tickets.find(item => item.id === ticketId);
        if (!t) return;
        t.priority = "Critical";
        t.escalationReason = cleanReason;
        t.updatedAt = new Date().toISOString();
        getStore().addAudit(
          d,
          actor,
          `Escalated ${ticketId} to Critical — Reason: ${cleanReason || "No reason provided"}`
        );
      });
    },

    async autoBalanceUnassigned(actor = "IT Manager") {
      try {
        await tryFetchJson("/api/tickets/auto-balance", {
          method: "POST",
          body: JSON.stringify({ actor })
        });
      } catch {
        // Local fallback handled below
      }
      let balancedCount = 0;
      getStore().patch(d => {
        const agents = (d.users || []).filter(u => u.role === "Support Agent" && u.active);
        if (!agents.length) return;
        const loads = new Map(agents.map(a => [a.id, 0]));
        (d.tickets || []).forEach(t => {
          if (t.assignedToId && loads.has(t.assignedToId) && t.status !== "Resolved" && t.status !== "Closed") {
            loads.set(t.assignedToId, loads.get(t.assignedToId) + 1);
          }
        });
        const unassigned = (d.tickets || []).filter(t => !t.assignedToId && t.status !== "Resolved" && t.status !== "Closed");
        unassigned.forEach(t => {
          const leastAgent = agents.reduce((best, curr) =>
            loads.get(curr.id) < loads.get(best.id) ? curr : best
          );
          t.assignedToId = leastAgent.id;
          t.assignedToName = leastAgent.name;
          t.updatedAt = new Date().toISOString();
          loads.set(leastAgent.id, loads.get(leastAgent.id) + 1);
          balancedCount += 1;
        });
        if (balancedCount > 0) {
          getStore().addAudit(d, actor, `Auto-balanced ${balancedCount} unassigned ticket(s) across ${agents.length} agent(s)`);
        }
      });
      return balancedCount;
    },

    async getAnalyticsSummary() {
      try {
        return await tryFetchJson("/api/analytics/summary");
      } catch {
        return null;
      }
    }
  };

  global.ManagerService = ManagerService;
})(window);
