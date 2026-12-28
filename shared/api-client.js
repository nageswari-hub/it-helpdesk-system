/**
 * Optional MongoDB Atlas REST API client for all 4 dashboards.
 * Usage: load after shared/store.js and call HelpdeskApi.syncFromServer() / pushState().
 */
(function (global) {
  const BASE = "/api";

  async function request(path, options = {}) {
    const res = await fetch(`${BASE}${path}`, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `API request failed (${res.status})`);
    return body;
  }

  const HelpdeskApi = {
    health: () => request("/health"),
    getState: () => request("/state"),
    putState: state => request("/state", { method: "PUT", body: JSON.stringify(state) }),
    reset: () => request("/reset", { method: "POST" }),
    getTickets: (params = "") => request(`/tickets${params ? `?${params}` : ""}`),
    createTicket: payload => request("/tickets", { method: "POST", body: JSON.stringify(payload) }),
    updateTicket: (id, payload) => request(`/tickets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }),
    addComment: (id, payload) => request(`/tickets/${encodeURIComponent(id)}/comments`, { method: "POST", body: JSON.stringify(payload) }),
    autoBalanceTickets: actor => request("/tickets/auto-balance", { method: "POST", body: JSON.stringify({ actor }) }),
    getAnalyticsSummary: () => request("/analytics/summary"),
    async syncFromServer() {
      const state = await this.getState();
      if (global.HelpdeskStore && global.HelpdeskStore.save) {
        global.HelpdeskStore.save(state);
      }
      return state;
    },
    async pushLocalToServer() {
      if (!global.HelpdeskStore) throw new Error("HelpdeskStore not available");
      return this.putState(global.HelpdeskStore.load());
    }
  };

  global.HelpdeskApi = HelpdeskApi;
})(window);
