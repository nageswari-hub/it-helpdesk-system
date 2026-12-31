/**
 * PR #17: Async API service wrapper for Support Agent queue mutations.
 * Calls MongoDB Atlas REST endpoints when reachable and falls back cleanly
 * to the frozen HelpdeskStore API for offline / static mode.
 */
(function (global) {
  function getStore() {
    if (!global.HelpdeskStore) {
      throw new Error("HelpdeskStore is not loaded.");
    }
    return global.HelpdeskStore;
  }

  async function tryFetchJson(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const err = new Error(body.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  const AgentService = {
    async loadSnapshot() {
      try {
        const remote = await tryFetchJson("/api/state");
        if (remote && Array.isArray(remote.tickets)) {
          getStore().save(remote);
          return remote;
        }
      } catch {
        // Offline / static mode fallback
      }
      return getStore().load();
    },

    async claimTicket(ticketId, agentId, actorName) {
      const store = getStore();
      const latestData = store.load();
      const latestTicket = (latestData.tickets || []).find(t => t.id === ticketId);
      if (!latestTicket) {
        throw new Error(`Ticket ${ticketId} is no longer available.`);
      }
      if (latestTicket.assignedToId && latestTicket.assignedToId !== agentId) {
        throw new Error(`${ticketId} is already assigned to ${latestTicket.assignedToName || "another agent"}.`);
      }
      try {
        await tryFetchJson(`/api/tickets/${encodeURIComponent(ticketId)}`, {
          method: "PATCH",
          body: JSON.stringify({ assignedToId: agentId, status: "In Progress", actor: actorName })
        });
      } catch {
        // Fallback to local store
      }
      return store.updateTicket(ticketId, { assignedToId: agentId, status: "In Progress" }, actorName);
    },

    async updateTicket(ticketId, updates, actorName) {
      const store = getStore();
      try {
        await tryFetchJson(`/api/tickets/${encodeURIComponent(ticketId)}`, {
          method: "PATCH",
          body: JSON.stringify({ ...updates, actor: actorName })
        });
      } catch {
        // Fallback to local store
      }
      const updated = store.updateTicket(ticketId, updates, actorName);
      if (updated && (updates.resolutionSummary !== undefined || updates.duplicateOf !== undefined)) {
        store.patch(d => {
          const t = d.tickets.find(item => item.id === ticketId);
          if (!t) return;
          if (updates.resolutionSummary !== undefined) t.resolutionSummary = updates.resolutionSummary;
          if (updates.duplicateOf !== undefined) t.duplicateOf = updates.duplicateOf;
        });
      }
      return updated;
    },

    async addComment(ticketId, comment) {
      const store = getStore();
      try {
        await tryFetchJson(`/api/tickets/${encodeURIComponent(ticketId)}/comments`, {
          method: "POST",
          body: JSON.stringify(comment)
        });
      } catch {
        // Fallback to local store
      }
      return store.addComment(ticketId, comment);
    },

    async setAvailability(agentId, availability, actorName) {
      const store = getStore();
      try {
        await tryFetchJson(`/api/users/${encodeURIComponent(agentId)}`, {
          method: "PATCH",
          body: JSON.stringify({ availability, actor: actorName })
        });
      } catch {
        // Fallback to local store
      }
      return store.patch(
        d => {
          const user = d.users.find(u => u.id === agentId);
          if (user) user.availability = availability;
        },
        actorName,
        `Set availability status to ${availability}`
      );
    },

    async saveCannedResponses(list, actorName) {
      const store = getStore();
      try {
        await tryFetchJson("/api/canned-responses", {
          method: "PUT",
          body: JSON.stringify({ cannedResponses: list, actor: actorName })
        });
      } catch {
        // Fallback to local store
      }
      return store.patch(
        d => {
          d.cannedResponses = list;
        },
        actorName,
        "Updated canned response templates"
      );
    },

    async patch(mutatorFn, actorName, auditAction) {
      return Promise.resolve(getStore().patch(mutatorFn, actorName, auditAction));
    }
  };

  global.AgentService = AgentService;
})(window);
